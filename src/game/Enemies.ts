import * as THREE from 'three';
import { ARENA, BOSS, CHAPTER1, CHARGER, DEATH, ELITE, ENEMIES, ENEMY_ROLL_ORDER, FROST, SPAWN, SPITTER, STRIKE, ZONES, zoneIndexAt, type EnemyDef, type EnemyKind, PRACTICE_TARGET, YARD } from './data';
import { terrainHeight, terrainNormal } from './Forest';
import { createCreature, type CreatureModel } from './models';
import type { Game } from './Game';
import { growth } from './Endless';
import { sfx } from './audio';

export interface Enemy {
  kind: EnemyKind;
  name: string;
  model: CreatureModel;
  /** Same object as model.root.position. */
  pos: THREE.Vector3;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  /** Everything it does to her (touch, blows, rocks, spikes, bursts, lightning) × this. 1, but more in Endless. */
  power: number;
  xp: number;
  /** Its monster level: its group's in Chapter 1 (CHAPTER1.tiers), Endless's as it came; 0 for those that have none (Thornmaw, the free mode's). */
  level: number;
  isBoss: boolean;
  elite: boolean;
  flying: boolean;
  contactRadius: number;
  bodyRadius: number;
  touchCooldown: number;
  /** Seconds since its blow began (-1: not striking), how long the blow lasts, and whether it has landed yet. */
  strike: number;
  strikeFor: number;
  struck: boolean;
  /** Per-enemy cooldown for orbit wisp hits. */
  orbitCooldown: number;
  /** Seconds of Frost Pop slow left. */
  slow: number;
  /** Seconds it is frozen where it stands (a route Ultimate, Ice Rune): it does not move. */
  frozen: number;
  behavior: 'chase' | 'ranged' | 'charge' | 'swarm' | 'burst' | 'ram';
  /** Swarm: seconds of flight left before it begins to shrink away (negative: how far into that it is). -1 for the rest. */
  life: number;
  /** Its size, as set at spawn. */
  size: number;
  /** Small slimes released on death. */
  splits: number;
  /** Ranged: seconds to next shot. Charger: seconds left in the current phase. */
  aiTimer: number;
  aiState: 'walk' | 'windup' | 'dash' | 'turn';
  /** Ram: which way it faced as it began to turn round (radians). */
  turnFrom?: number;
  dashX: number;
  dashZ: number;
  wobble: number;
  dead: boolean;
  /** Seconds of fade-in left. While it is fading in it does not move, touch or get hit. */
  spawnIn: number;
  /** Seconds of Burning Mark left, and the time to its next tick. */
  burn: number;
  burnTick: number;
  /** Fire hits its armour still needs before normal damage gets through (Thornmaw's vine shell). 0 = no armour. */
  shell: number;
  /** Driven by its own script (Thornmaw in Chapter 1): the shared chase AI leaves it alone. */
  scripted: boolean;
  /** The practice target (PRACTICE_TARGET): it stands where it is put, and nothing pushes it. */
  still?: boolean;
  /** Spawn point or wave this enemy belongs to. */
  group: string;
  /** It stands guard until the player comes this close (or hits it), then chases for good. 0 = always chasing. */
  aggro: number;
  /** A flier that is never two alike (EnemyDef.hover): its own height, rise and fall, little path and pace. */
  hover?: Hover;
  /** A little boss's moves (EnemyDef.skills): which it is in the middle of, and the seconds until each is ready. */
  doing?: '' | 'sweep' | 'storm' | 'lance';
  cool?: { sweep: number; storm: number; lance: number };
  /** A little boss past its `overcharge` (EnemyDef.skills): its moves come round faster; `crackle` counts to its next spark. */
  overcharged?: boolean;
  crackle?: number;
  /** A guard (SpawnPointDef.guard): where it stands, how far it follows her, and its watch (aggro) to stand again with. */
  home?: { x: number; z: number; leash: number; aggro: number };
  /** On its way back to its post: it does nothing else till it is there. */
  returning?: boolean;
}

interface Hover {
  base: number;
  amp: number;
  /** Rise and fall: radians a second, and where in it this one began. */
  bob: number;
  bobPhase: number;
  /** Its little path: how wide, radians a second round it (the sign is which way round), where on it it began,
   *  which shape (0 circle, 1 figure of eight, 2 a wandering curve), how the shape is turned, and the wandering
   *  curve's own second rhythm. */
  radius: number;
  turn: number;
  phase: number;
  shape: number;
  tilt: number;
  wander: number;
  /** The path's offset last frame (it is added as a change, so the rest of its moving is its own). */
  ox: number;
  oz: number;
}

/** Where on its little path a hovering flier is at time t, as an offset (x, z) from where it is going. */
function hoverOffset(h: Hover, t: number): [number, number] {
  const a = h.turn * t + h.phase;
  let x: number;
  let z: number;
  if (h.shape === 0) {
    x = Math.cos(a);
    z = Math.sin(a);
  } else if (h.shape === 1) {
    x = Math.sin(a);
    z = Math.sin(a) * Math.cos(a) * 1.4;
  } else {
    x = 0.6 * Math.sin(a) + 0.4 * Math.sin(a * h.wander + h.phase * 1.7);
    z = 0.6 * Math.cos(a * 0.83) + 0.4 * Math.sin(a * h.wander * 1.31 + 1.7);
  }
  const c = Math.cos(h.tilt);
  const s = Math.sin(h.tilt);
  return [(x * c - z * s) * h.radius, (x * s + z * c) * h.radius];
}

/** How high over the ground a creature rests when nothing else says (fading in, standing guard). */
function restHeight(e: Enemy): number {
  return e.hover ? e.hover.base : e.flying ? 0.35 : 0;
}

/** A monster dying (DEATH): its own copies of its materials, coming apart from the outside in. */
interface Dying {
  e: Enemy;
  t: number;
  uniforms: { uDieP: { value: number }; uDieCenter: { value: THREE.Vector3 }; uDieRadius: { value: number }; uDieWind: { value: THREE.Vector3 } };
  own: THREE.Material[];
  gone: () => void;
}

/**
 * The death, written into a material's own shaders: each point's place in the coming apart is how far out it lies
 * from the middle (outermost first) give or take some noise (so the edge it goes from is ragged); the parts about to
 * go are pushed off on the wind and soften into see-through; and the whole of it fades with the time.
 */
const DIE_COMMON = /* glsl */ `
uniform float uDieP;
uniform vec3 uDieCenter;
uniform float uDieRadius;
uniform vec3 uDieWind;
varying vec3 vDieWorld;
float dieHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dieNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dieHash(i), dieHash(i + vec3(1, 0, 0)), f.x), mix(dieHash(i + vec3(0, 1, 0)), dieHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(dieHash(i + vec3(0, 0, 1)), dieHash(i + vec3(1, 0, 1)), f.x), mix(dieHash(i + vec3(0, 1, 1)), dieHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float dieAt(vec3 w) {
  float s = 2.2 / max(uDieRadius * 0.5, 0.35);
  return length(w - uDieCenter) / uDieRadius * 0.75 + (dieNoise(w * s) * 0.65 + dieNoise(w * s * 2.7) * 0.35) * 0.42;
}
float dieCut() { return 1.25 - uDieP * 1.15; }
`;

function dieMaterial(m: THREE.Material, uniforms: Dying['uniforms']): THREE.Material {
  const c = m.clone();
  c.transparent = true;
  c.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + DIE_COMMON)
      .replace(
        '#include <skinning_vertex>',
        `#include <skinning_vertex>
        {
          vec4 dieW = modelMatrix * vec4(transformed, 1.0);
          vDieWorld = dieW.xyz;
          float loose = smoothstep(dieCut() - 0.12, dieCut() + 0.3, dieAt(dieW.xyz));
          vec3 push = (uDieWind + vec3(0.0, 0.55, 0.0)) * loose * uDieRadius;
          transformed += inverse(mat3(modelMatrix)) * push;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + DIE_COMMON)
      .replace(
        '#include <opaque_fragment>',
        `{
          float dieT = dieAt(vDieWorld);
          float dieC = dieCut();
          float keep = 1.0 - smoothstep(dieC - 0.16, dieC, dieT);
          float rim = keep * (1.0 - smoothstep(dieC - 0.26, dieC - 0.12, dieT));
          outgoingLight = mix(outgoingLight, outgoingLight * 0.6 + vec3(0.92, 0.96, 1.0) * 0.4, rim * 0.3);
          diffuseColor.a *= keep * (1.0 - uDieP * uDieP);
          if (diffuseColor.a < 0.01) discard;
        }
        #include <opaque_fragment>`,
      );
  };
  c.customProgramCacheKey = () => 'die:' + m.type;
  return c;
}

interface Fade {
  e: Enemy;
  /** Each faded mesh with its own see-through copy of the material, and the shared material to put back. */
  parts: { mesh: THREE.Mesh; shared: THREE.Material | THREE.Material[]; own: THREE.Material[] }[];
  total: number;
}

interface Shot {
  mesh: THREE.Mesh;
  vx: number;
  vz: number;
  life: number;
  /** A thrown rock: lobbed from one point to another instead of flying level (see EnemyDef.ranged). */
  rock?: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; t: number; T: number; peak: number; radius: number; damage: number };
  /** A wasp's spike: flies dead straight, up or down as well (vy), and hurts what it passes close to. */
  spike?: { vy: number; radius: number; damage: number };
}

/** A pool of poison a blast jelly leaves where it burst (EnemyDef.burst.pool). */
interface Pool {
  mesh: THREE.Mesh;
  bubbles: THREE.Mesh[];
  x: number;
  z: number;
  radius: number;
  life: number;
  total: number;
  tick: number;
  next: number;
  damage: number;
}

/** The pool's look: a ragged green-violet stain, brightest at the middle, see-through at the rim. */
const poolMat = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(150,255,120,0.85)');
  grad.addColorStop(0.45, 'rgba(110,210,90,0.7)');
  grad.addColorStop(0.8, 'rgba(120,70,190,0.45)');
  grad.addColorStop(1, 'rgba(120,70,190,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  // blotches, so it is a stain and not a disc
  for (let i = 0; i < 22; i++) {
    const a = i * 2.39996;
    const r = 18 + ((i * 37) % 30);
    g.fillStyle = `rgba(${i % 3 ? 70 : 170},${i % 3 ? 150 : 255},${i % 3 ? 60 : 140},0.35)`;
    g.beginPath();
    g.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 5 + (i % 5) * 2, 0, Math.PI * 2);
    g.fill();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
})();
const bubbleGeo = new THREE.SphereGeometry(1, 8, 6);
const bubbleMat = new THREE.MeshBasicMaterial({ color: 0xb6ff8a, transparent: true, opacity: 0.8, depthWrite: false });

/** Lightning a storm lizard has called down (EnemyDef.ranged, projectile 'thunder'): first a ring on the ground, then the bolt. */
interface Bolt {
  /**
   * Lightning from the sky, the reach of a tail sweep (it hurts her if she is inside it as the tail comes round), or
   * the Storm Lance's lane (from x, z to `to`, `width` wide).
   */
  kind: 'bolt' | 'sweep' | 'lance';
  to?: { x: number; z: number };
  width?: number;
  /** Where it falls, the storm field stays a while (EnemyDef.skills.storm.field). */
  field?: { radius: number; seconds: number; tick: number; damage: number; size: number };
  owner: Enemy;
  x: number;
  z: number;
  ground: number;
  radius: number;
  damage: number;
  /** Seconds until it falls, of how many; then (negative) how long since it fell. */
  t: number;
  total: number;
  mark: THREE.Group;
  flash: THREE.Group | null;
}
/** A storm field standing on the ground (the sandbox's stormfield): it hurts her every `tick` while she is in it. */
interface Field {
  owner: Enemy;
  x: number;
  z: number;
  radius: number;
  left: number;
  tick: number;
  next: number;
  damage: number;
}
const boltCore = new THREE.MeshBasicMaterial({ color: 0xf2fbff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const boltGlow = new THREE.MeshBasicMaterial({ color: 0x6fb8ff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
const boxGeo = new THREE.BoxGeometry(1, 1, 1);

/** The crystal wasp's spike: a thin black cone, point first (made along +y, turned to its flight). */
const spikeGeo = new THREE.ConeGeometry(0.055, 1, 6);
const spikeMat = new THREE.MeshStandardMaterial({ color: 0x15131a, roughness: 0.3, metalness: 0, emissive: 0x1a0d24, emissiveIntensity: 0.6 });

/** The rock a thrower throws: one rough stone, sized per throw. */
const rockGeo = (() => {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const k = 0.82 + 0.3 * Math.abs(Math.sin(p.getX(i) * 12.9898 + p.getY(i) * 78.233 + p.getZ(i) * 37.719) * 43758.5453 % 1);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
})();
const rockMat = new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 1, metalness: 0, flatShading: true });

const shotGeo = new THREE.SphereGeometry(0.3, 10, 8);
const shotMat = new THREE.MeshStandardMaterial({ color: 0xc084fc, emissive: 0x9333ea, emissiveIntensity: 1, roughness: 0.3 });

/**
 * Enemy AI (chase / ranged / charge), contact damage and spawning.
 * The timed horde and the timed Thornmaw only run in free mode; Chapter 1 spawns from its own spawn points.
 */
export class Enemies {
  readonly list: Enemy[] = [];
  boss: Enemy | null = null;
  bossTimer = 0;
  private spawnTimer = 0;
  private readonly shots: Shot[] = [];
  private readonly pools: Pool[] = [];
  private readonly bolts: Bolt[] = [];
  private readonly fields: Field[] = [];
  private readonly fades: Fade[] = [];
  private readonly dying: Dying[] = [];
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly game: Game) {}

  /** Seconds until the next Thornmaw. */
  get bossCountdown(): number {
    return Math.max(0, BOSS.interval - this.bossTimer);
  }

  reset(): void {
    for (const e of this.list) e.model.dispose();
    for (const s of this.shots) s.mesh.removeFromParent();
    for (const p of this.pools) this.dropPool(p);
    for (const b of this.bolts) this.dropBolt(b);
    this.bolts.length = 0;
    this.fields.length = 0;
    for (const d of this.dying) this.endDying(d, false);
    this.dying.length = 0;
    this.list.length = 0;
    this.shots.length = 0;
    this.pools.length = 0;
    this.fades.length = 0;
    this.boss = null;
    this.bossTimer = 0;
    this.spawnTimer = 0;
  }

  spawnInitial(): void {
    for (let i = 0; i < SPAWN.initial; i++) this.spawn();
  }

  /** `timed` = free mode: the endless horde and a Thornmaw every BOSS.interval seconds. Never true in Chapter 1. */
  update(dt: number, elapsed: number, time: number, timed: boolean): void {
    const player = this.game.player!;
    const forest = this.game.onForest ? this.game.arena.forest : null;

    if (timed) {
      this.bossTimer += dt;
      if (this.bossTimer >= BOSS.interval) {
        this.bossTimer = 0;
        this.spawnBoss(elapsed);
      }

      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = Math.max(SPAWN.intervalMin, SPAWN.intervalStart - elapsed * SPAWN.intervalDecayPerSecond);
        const batch = 1 + Math.floor(elapsed / SPAWN.batchEvery);
        for (let i = 0; i < batch && this.list.length < SPAWN.maxEnemies; i++) this.spawn();
      }
    }
    this.updateFades(dt);
    this.updateDying(dt);

    this.frameDt = dt;
    // (swarm fliers that are spent or gone by, taken away once the loop is done)
    const spent: Enemy[] = [];
    for (const e of this.list) {
      const ground = this.game.groundAt(e.pos.x, e.pos.z);
      if (e.spawnIn > 0 || e.scripted) {
        // Fading in, or run by its own script: no chase, no touch damage from here.
        e.spawnIn = Math.max(0, e.spawnIn - dt);
        if (!e.scripted) {
          e.pos.y = ground + restHeight(e);
          e.model.update(dt, time, false);
        }
        continue;
      }
      if (e.still) {
        e.pos.y = ground + restHeight(e);
        e.model.update(dt, time, false);
        continue;
      }
      const prevX = e.pos.x;
      const prevZ = e.pos.z;
      const dx = player.pos.x - e.pos.x;
      const dz = player.pos.z - e.pos.z;
      const dist = Math.hypot(dx, dz) || 1;
      if (e.home) {
        // A guard (SpawnPointDef.guard): drawn too far from its post, it turns back; there it stands guard again, whole.
        const hx = e.home.x - e.pos.x;
        const hz = e.home.z - e.pos.z;
        const hd = Math.hypot(hx, hz);
        if (!e.returning && e.aggro <= 0 && hd > e.home.leash) {
          e.returning = true;
          e.doing = '';
        }
        if (e.returning) {
          if (hd < 1.5) {
            e.returning = false;
            e.aggro = e.home.aggro;
            e.hp = e.maxHp;
            e.overcharged = false;
          } else {
            const k = Math.min(hd, e.speed * 1.3 * dt) / hd;
            e.pos.x += hx * k;
            e.pos.z += hz * k;
            if (forest) forest.constrain(prevX, prevZ, e.pos);
            e.model.root.rotation.y = Math.atan2(hx, hz);
            e.pos.y = ground + restHeight(e);
            e.model.update(dt, time, true);
            continue;
          }
        }
      }
      if (e.aggro > 0) {
        // Standing guard on its path: it has not noticed her yet.
        if (dist > e.aggro) {
          e.pos.y = ground + restHeight(e);
          e.model.update(dt, time, false);
          continue;
        }
        // (one of them has seen her: the whole group comes)
        this.wake(e);
      }
      const nx = dx / dist;
      const nz = dz / dist;
      const speed = e.frozen > 0 ? 0 : e.slow > 0 ? e.speed * FROST.slowFactor : e.speed;
      e.slow = Math.max(0, e.slow - dt);
      e.frozen = Math.max(0, e.frozen - dt);
      let moving = true;
      let faceX = nx;
      let faceZ = nz;

      if (e.behavior === 'ram') {
        const M = (ENEMIES as Record<string, EnemyDef>)[e.kind]!.ram!;
        const k = e.frozen > 0 ? 0 : e.slow > 0 ? FROST.slowFactor : 1;
        if (e.aiState === 'walk') {
          // just come: it paws the ground with its right forefoot, facing her (as it does before every charge)
          e.aiState = 'windup';
          e.aiTimer = M.paw;
          e.model.playOnce('Paw');
        }
        if (e.aiState === 'windup') {
          moving = false;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) this.ramAt(e, M, player.pos, dist);
        } else if (e.aiState === 'dash') {
          // straight on, through her and beyond
          e.pos.x += e.dashX * M.speed * k * dt;
          e.pos.z += e.dashZ * M.speed * k * dt;
          faceX = e.dashX;
          faceZ = e.dashZ;
          if (!e.struck && dist < e.contactRadius && !player.invulnerable) {
            e.struck = true;
            const lost = player.takeDamage(M.damage * e.power);
            if (lost > 0) this.game.onPlayerHurt(lost);
            if (!player.alive) return;
          }
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 'turn';
            e.aiTimer = M.skid + M.turn;
            e.turnFrom = Math.atan2(e.dashX, e.dashZ);
          }
        } else {
          // it skids to a stop, then turns round to her (trotting on the spot), then paws, and charges again
          e.aiTimer -= dt;
          const gone = M.skid + M.turn - e.aiTimer;
          if (gone < M.skid) {
            const slide = 1 - gone / M.skid;
            e.pos.x += e.dashX * M.speed * 0.45 * slide * slide * k * dt;
            e.pos.z += e.dashZ * M.speed * 0.45 * slide * slide * k * dt;
            faceX = e.dashX;
            faceZ = e.dashZ;
            moving = false;
          } else {
            const u = Math.min(1, (gone - M.skid) / M.turn);
            let d = Math.atan2(nx, nz) - e.turnFrom!;
            d = Math.atan2(Math.sin(d), Math.cos(d));
            const yaw = e.turnFrom! + d * u * u * (3 - 2 * u);
            faceX = Math.sin(yaw);
            faceZ = Math.cos(yaw);
          }
          if (e.aiTimer <= 0) {
            e.aiState = 'windup';
            e.aiTimer = M.paw;
            e.model.playOnce('Paw');
          }
        }
      } else if (e.behavior === 'burst') {
        const B = (ENEMIES as Record<string, EnemyDef>)[e.kind]!.burst!;
        if (e.aiState !== 'windup') {
          // floating after her
          e.pos.x += nx * speed * dt;
          e.pos.z += nz * speed * dt;
          if (dist < B.trigger) {
            e.aiState = 'windup';
            e.aiTimer = B.windup;
          }
        } else {
          // it has reached her: it stops, swells, flickers, and bursts
          moving = false;
          e.aiTimer -= dt;
          const k = Math.min(1, 1 - e.aiTimer / B.windup);
          e.model.setScale(e.size * (1 + B.swell * k * k));
          if (k > 0.5 && Math.floor(e.aiTimer * 14) % 2 === 0) e.model.pulseHit();
          if (e.aiTimer <= 0) {
            this.burstJelly(e, B, dist);
            spent.push(e);
            if (!player.alive) return;
          }
        }
      } else if (e.behavior === 'swarm') {
        // Flying its straight line, where it was aimed when the swarm set off; nothing turns it.
        e.pos.x += e.dashX * speed * dt;
        e.pos.z += e.dashZ * speed * dt;
        faceX = e.dashX;
        faceZ = e.dashZ;
        e.life -= dt;
      } else if (e.strike >= 0) {
        // In the middle of its blow: it stands where it is.
        moving = false;
      } else if (e.behavior === 'ranged' && e.cool && (this.overcharge(e), this.bossMove(e, dist))) {
        // (a little boss began one of its own moves: it stands for it)
        moving = false;
      } else if (e.behavior === 'ranged') {
        // Hold a firing distance: close in when far, back off when the player gets near, and spit (or throw).
        const R = (ENEMIES as Record<string, EnemyDef>)[e.kind]?.ranged;
        const keep = R ?? SPITTER;
        const move = dist > keep.keepMax ? 1 : dist < keep.keepMin ? -0.7 : 0;
        e.pos.x += nx * speed * move * dt;
        e.pos.z += nz * speed * move * dt;
        moving = move !== 0;
        e.aiTimer -= dt * this.quickness(e);
        if (e.aiTimer <= 0 && dist < keep.range) {
          e.aiTimer = keep.cooldown;
          const K = (ENEMIES as Record<string, EnemyDef>)[e.kind]?.skills;
          if (!R) this.fireShot(e, nx, nz);
          else if (e.model.canStrike && e.cool && e.cool.storm <= 0 && K?.storm) {
            // its storm, in place of the one bolt
            const St = K.storm;
            e.cool.storm = St.every;
            e.doing = 'storm';
            this.callStorm(e, R, St);
            e.strike = 0;
            e.struck = false;
            e.strikeFor = e.model.strike();
          } else if (e.model.canStrike && e.cool && e.cool.lance <= 0 && K?.lance && dist >= K.lance.min) {
            // its Storm Lance, down a lane marked from its snout through her
            e.cool.lance = K.lance.every;
            e.doing = 'lance';
            this.callLance(e, K.lance);
            e.strike = 0;
            e.struck = false;
            e.strikeFor = e.model.strike();
          } else if (e.model.canStrike) {
            // (lightning is marked where she stands now, and falls when the attack comes down)
            if (R.projectile === 'thunder') this.callLightning(e, R);
            // it stops and throws: the rock leaves its hand part-way through (below)
            e.strike = 0;
            e.struck = false;
            e.strikeFor = e.model.strike();
          } else this.throwRock(e, R);
        }
      } else if (e.behavior === 'charge') {
        // (its own rush where the kind has one, else the boar's)
        const C = (ENEMIES as Record<string, EnemyDef>)[e.kind]?.charge ?? CHARGER;
        e.aiTimer -= dt;
        if (e.aiState === 'walk') {
          e.pos.x += nx * speed * dt;
          e.pos.z += nz * speed * dt;
          // (not from close up: there it strikes, if it has a blow)
          if (e.aiTimer <= 0 && dist < C.triggerRange && (!e.model.canStrike || dist > e.contactRadius * 2)) {
            e.aiState = 'windup';
            e.aiTimer = C.windup;
          }
        } else if (e.aiState === 'windup') {
          // Plants its feet and locks a direction: the tell to dodge sideways.
          moving = false;
          e.dashX = nx;
          e.dashZ = nz;
          e.model.pulseHit();
          if (e.aiTimer <= 0) {
            e.aiState = 'dash';
            e.aiTimer = C.dashTime;
          }
        } else {
          const k = e.frozen > 0 ? 0 : e.slow > 0 ? FROST.slowFactor : 1;
          e.pos.x += e.dashX * C.dashSpeed * k * dt;
          e.pos.z += e.dashZ * C.dashSpeed * k * dt;
          faceX = e.dashX;
          faceZ = e.dashZ;
          if (e.aiTimer <= 0) {
            e.aiState = 'walk';
            e.aiTimer = C.rest;
          }
        }
      } else {
        e.pos.x += nx * speed * dt;
        e.pos.z += nz * speed * dt;
      }

      // In the forest, trees, rocks, the creek and shut gates stop enemies exactly as they stop the player.
      const H = e.hover;
      if (H) {
        // it flies its own little path as it goes
        const [ox, oz] = hoverOffset(H, time);
        e.pos.x += ox - H.ox;
        e.pos.z += oz - H.oz;
        H.ox = ox;
        H.oz = oz;
      }
      // (a swarm flies over all of it)
      if (forest && e.behavior !== 'swarm') forest.constrain(prevX, prevZ, e.pos);
      e.model.root.rotation.y = Math.atan2(faceX, faceZ);
      if (e.doing === 'sweep' && e.strike >= 0) {
        // the tail sweep: once round, quick in the middle
        const W = (ENEMIES as Record<string, EnemyDef>)[e.kind]!.skills!.sweep!;
        const k = Math.min(1, Math.max(0, (e.strike - W.windup) / W.spin));
        e.model.root.rotation.y -= Math.PI * 2 * k * k * (3 - 2 * k);
      }
      const S = e.behavior === 'swarm' ? (ENEMIES as Record<string, EnemyDef>)[e.kind]?.swarm : undefined;
      e.pos.y = ground + (S ? S.height + Math.sin(time * 6 + e.wobble) * 0.1 : H ? Math.max(0.25, H.base + H.amp * Math.sin(H.bob * time + H.bobPhase)) : e.flying ? 0.35 + Math.sin(time * 8 + e.wobble) * 0.22 : 0);
      e.touchCooldown = Math.max(0, e.touchCooldown - dt);
      e.orbitCooldown = Math.max(0, e.orbitCooldown - dt);
      // Ground creatures lean with the slope they are on, like Meshy (no leg correction for them).
      if (forest && !e.flying) e.model.setGround(terrainNormal(e.pos.x, e.pos.z, this.tmp), dt);
      e.model.setRushing((e.behavior === 'charge' || e.behavior === 'ram') && e.aiState === 'dash' && e.strike < 0);
      e.model.update(dt, time, moving);

      if (S) {
        if (e.life <= 0) {
          // past her: it shrinks away, and is gone
          const k = 1 + e.life / S.fade;
          if (k <= 0) spent.push(e);
          else e.model.setScale(e.size * k);
        } else if (dist < e.contactRadius && !player.invulnerable) {
          // it flies into her: it hurts, and is spent
          const lost = player.takeDamage(e.damage);
          if (lost > 0) this.game.onPlayerHurt(lost);
          this.game.combat.burst(e.pos.clone().setY(e.pos.y + 0.4), 0x9cc46a, 8, 4);
          spent.push(e);
          if (!player.alive) return;
        }
      } else if (e.strike >= 0) {
        e.strike += dt;
        const R = e.behavior === 'ranged' ? (ENEMIES as Record<string, EnemyDef>)[e.kind]?.ranged : undefined;
        if (R) {
          // a throw: the rock leaves its hand
          if (!e.struck && e.strike >= R.release) {
            e.struck = true;
            if (R.projectile !== 'thunder') this.throwRock(e, R);
          }
        } else if (!e.struck && e.strike >= (e.model.strikeLands ?? STRIKE.lands)) {
          // the blow lands (when its own clip says, else STRIKE.lands): it hurts only if she is still there
          e.struck = true;
          if (dist < e.contactRadius * STRIKE.reach && !player.invulnerable) {
            const lost = player.takeDamage(e.damage);
            if (lost > 0) this.game.onPlayerHurt(lost);
            if (!player.alive) return;
          }
        }
        if (e.strike >= e.strikeFor) {
          e.strike = -1;
          if (e.doing) e.doing = '';
          if (!R) e.touchCooldown = STRIKE.rest;
        }
      } else if (e.behavior !== 'burst' && e.behavior !== 'ram' && dist < e.contactRadius && e.touchCooldown <= 0 && !player.invulnerable) {
        if (e.model.canStrike && e.aiState !== 'dash' && e.behavior !== 'ranged') {
          // a creature with a blow of its own stops and strikes, and the hurt comes when the blow lands
          e.strike = 0;
          e.struck = false;
          e.strikeFor = e.model.strike();
        } else {
          e.touchCooldown = SPAWN.touchCooldown;
          const lost = player.takeDamage(e.damage);
          if (lost > 0) this.game.onPlayerHurt(lost);
          if (!player.alive) return;
        }
      }
    }

    for (const e of spent) this.remove(e);
    this.updatePools(dt, time);
    this.updateBolts(dt, time);
    this.updateFields(dt);
    if (!player.alive) return;
    this.updateShots(dt);
    this.separate();
    if (forest) return;
    // Keep everyone (chargers especially) inside the arena.
    for (const e of this.list) {
      const r = Math.hypot(e.pos.x, e.pos.z);
      if (r > ARENA.radius && e.behavior !== 'swarm') {
        e.pos.x *= ARENA.radius / r;
        e.pos.z *= ARENA.radius / r;
      }
    }
  }

  private fireShot(e: Enemy, nx: number, nz: number): void {
    const mesh = new THREE.Mesh(shotGeo, shotMat);
    mesh.position.set(e.pos.x + nx * 0.8, 1.0, e.pos.z + nz * 0.8);
    this.game.scene.add(mesh);
    this.shots.push({ mesh, vx: nx * SPITTER.shotSpeed, vz: nz * SPITTER.shotSpeed, life: SPITTER.shotLife });
  }

  /** A blast jelly bursts: it hurts her if she is near, and leaves a pool of poison where it was. */
  private burstJelly(e: Enemy, B: NonNullable<EnemyDef['burst']>, dist: number): void {
    const player = this.game.player!;
    if (dist < B.radius && !player.invulnerable) {
      const lost = player.takeDamage(B.damage * e.power);
      if (lost > 0) this.game.onPlayerHurt(lost);
    }
    const at = e.pos.clone().setY(e.pos.y + 0.9);
    this.game.combat.burst(at, 0xb69cff, 16, 8);
    this.game.combat.burst(at, 0x9dff7a, 12, 6);
    this.game.rig.addShake(0.18);
    this.addPool(e.pos.x, e.pos.z, B.pool, e.power);
  }

  /** A pool of poison on the ground at (x, z): laid over the ground's rise and fall, with bubbles coming up in it. */
  private addPool(x: number, z: number, P: NonNullable<EnemyDef['burst']>['pool'], power = 1): void {
    const geo = new THREE.CircleGeometry(P.radius, 36, 0, Math.PI * 2);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      // a ragged rim, and every point on the ground under it
      const px = pos.getX(i);
      const pz = pos.getZ(i);
      const a = Math.atan2(pz, px);
      const k = Math.hypot(px, pz) > P.radius * 0.99 ? 0.82 + 0.18 * Math.abs(Math.sin(a * 3.7 + x) * Math.cos(a * 2.3 + z)) : 1;
      const wx = x + px * k;
      const wz = z + pz * k;
      pos.setXYZ(i, wx, this.game.groundAt(wx, wz) + 0.05, wz);
    }
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, poolMat.clone());
    mesh.renderOrder = 2;
    mesh.name = 'poison:pool';
    this.game.scene.add(mesh);
    const bubbles: THREE.Mesh[] = [];
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(bubbleGeo, bubbleMat);
      b.userData.phase = Math.random();
      b.userData.at = [x + (Math.random() - 0.5) * P.radius * 1.2, z + (Math.random() - 0.5) * P.radius * 1.2];
      this.game.scene.add(b);
      bubbles.push(b);
    }
    this.pools.push({ mesh, bubbles, x, z, radius: P.radius * 0.9, life: P.seconds, total: P.seconds, tick: P.tick, next: 0, damage: P.damage * power });
  }

  /** Pools of poison: they hurt her while she stands in them, bubble, and fade away when their time is up. */
  private updatePools(dt: number, time: number): void {
    const player = this.game.player!;
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const p = this.pools[i];
      p.life -= dt;
      const fade = Math.min(1, p.life / 1, (p.total - p.life) / 0.25);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, fade) * (0.85 + 0.15 * Math.sin(time * 5 + p.x));
      for (const b of p.bubbles) {
        // each bubble rises a little way, swells, and pops, then starts again somewhere else
        const u = (time * 0.9 + b.userData.phase) % 1;
        if (u < 0.04) b.userData.at = [p.x + (Math.random() - 0.5) * p.radius * 1.3, p.z + (Math.random() - 0.5) * p.radius * 1.3];
        const [bx, bz] = b.userData.at as [number, number];
        b.position.set(bx, this.game.groundAt(bx, bz) + 0.05 + u * 0.35, bz);
        b.scale.setScalar((0.04 + u * 0.09) * Math.max(0, fade));
      }
      if (Math.hypot(player.pos.x - p.x, player.pos.z - p.z) < p.radius) {
        p.next -= dt;
        if (p.next <= 0) {
          p.next = p.tick;
          if (!player.invulnerable) {
            const lost = player.takeDamage(p.damage);
            if (lost > 0) this.game.onPlayerHurt(lost);
            if (!player.alive) return;
          }
        }
      } else p.next = 0;
      if (p.life <= 0) {
        this.dropPool(p);
        this.pools.splice(i, 1);
      }
    }
  }

  private dropPool(p: Pool): void {
    p.mesh.removeFromParent();
    p.mesh.geometry.dispose();
    (p.mesh.material as THREE.Material).dispose();
    for (const b of p.bubbles) b.removeFromParent();
  }

  /**
   * A little boss's own moves (EnemyDef.skills), ticked while it is not in the middle of one. The tail sweep when
   * she has come close: true when it began one (it stands for it). Its storm is begun where its lightning would be.
   */
  private bossMove(e: Enemy, dist: number): boolean {
    const K = (ENEMIES as Record<string, EnemyDef>)[e.kind]?.skills;
    const c = e.cool!;
    const dt = this.frameDt * this.quickness(e);
    c.sweep -= dt;
    c.storm -= dt;
    c.lance -= dt;
    const W = K?.sweep;
    if (!W || c.sweep > 0 || dist > W.reach || !e.model.canPlay('Sweep')) return false;
    c.sweep = W.cooldown;
    e.doing = 'sweep';
    e.strike = 0;
    e.struck = true;
    e.strikeFor = e.model.playOnce('Sweep');
    // the ring of its reach, round where it stands; the tail comes round half way through the spin
    this.markRing(e, 'sweep', e.pos.x, e.pos.z, W.radius, W.damage, W.windup + W.spin * 0.5);
    return true;
  }
  private frameDt = 0;

  /** A boar charges: straight at where she is now, on through her and `passBy` beyond. */
  private ramAt(e: Enemy, M: NonNullable<EnemyDef['ram']>, at: THREE.Vector3, dist: number): void {
    const dx = at.x - e.pos.x;
    const dz = at.z - e.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    e.dashX = dx / d;
    e.dashZ = dz / d;
    e.aiState = 'dash';
    e.aiTimer = Math.min(M.most, dist + M.passBy) / M.speed;
    e.struck = false;
  }

  /**
   * A storm lizard calls the lightning: a ring on the ground where she stands now; it falls there after `release`.
   * With `lead`, a second ring where she will be by then at the pace she is going (when that is somewhere else).
   */
  private callLightning(e: Enemy, R: NonNullable<EnemyDef['ranged']>): void {
    const player = this.game.player!;
    this.markRing(e, 'bolt', player.pos.x, player.pos.z, R.radius, R.damage, R.release);
    if (!R.lead) return;
    const ax = player.pos.x + player.vel.x * R.lead;
    const az = player.pos.z + player.vel.z * R.lead;
    if (Math.hypot(ax - player.pos.x, az - player.pos.z) > R.radius * 1.2) this.markRing(e, 'bolt', ax, az, R.radius, R.damage, R.release + 0.12);
  }

  /** How much faster its moves come round: `quicker` once a little boss is overcharged (EnemyDef.skills.overcharge). */
  private quickness(e: Enemy): number {
    const O = (ENEMIES as Record<string, EnemyDef>)[e.kind]?.skills?.overcharge;
    return O && e.overcharged ? O.quicker : 1;
  }

  /** Once a frame: a little boss is overcharged as its health falls below `below`, and crackles while it is. */
  private overcharge(e: Enemy): void {
    const O = (ENEMIES as Record<string, EnemyDef>)[e.kind]?.skills?.overcharge;
    if (!O) return;
    if (!e.overcharged && e.hp < e.maxHp * O.below && !e.dead) {
      e.overcharged = true;
      e.crackle = 0;
      this.game.hud.toast(`⚡ The ${e.name} is overcharged — its storm comes faster`, true);
      this.game.rig.addShake(0.3);
      sfx.shockwave();
    }
    if (!e.overcharged) return;
    // (it crackles with lightning while it is)
    e.crackle = (e.crackle ?? 0) - this.frameDt;
    if (e.crackle <= 0) {
      e.crackle = O.crackle;
      const at = e.pos.clone();
      at.x += (Math.random() - 0.5) * e.size * 1.6;
      at.z += (Math.random() - 0.5) * e.size * 1.6;
      at.y += e.size * (0.4 + Math.random() * 0.8);
      this.game.combat.burst(at, 0x9fd8ff, 10, 6);
    }
  }

  /** The Storm Lance (EnemyDef.skills.lance): a lane marked from its snout through her and on past her; it flashes down it. */
  private callLance(e: Enemy, L: NonNullable<NonNullable<EnemyDef['skills']>['lance']>): void {
    const player = this.game.player!;
    const dx = player.pos.x - e.pos.x;
    const dz = player.pos.z - e.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d;
    const uz = dz / d;
    // (from its snout: the lizard is long; its middle is well back)
    const snout = Math.min(d * 0.5, e.bodyRadius * 1.2);
    const from = { x: e.pos.x + ux * snout, z: e.pos.z + uz * snout };
    const to = { x: player.pos.x + ux * L.beyond, z: player.pos.z + uz * L.beyond };
    this.markLane(e, from, to, L.width, L.damage, L.windup);
  }

  /** A lane marked on the ground, from `from` to `to`, `width` wide: it fills from its start, then the lance comes down it. */
  private markLane(e: Enemy, from: { x: number; z: number }, to: { x: number; z: number }, width: number, damage: number, delay: number): void {
    const len = Math.hypot(to.x - from.x, to.z - from.z);
    const ground = this.game.groundAt(from.x, from.z);
    const mark = new THREE.Group();
    mark.name = 'lance:mark';
    const make = (w: number, colour: number, opacity: number) => {
      const g = new THREE.PlaneGeometry(len, w, Math.max(2, Math.ceil(len / 1.5)), 1);
      g.rotateX(-Math.PI / 2);
      // along +x from the start; laid over the ground's rise and fall
      g.translate(len / 2, 0, 0);
      const yaw = Math.atan2(to.z - from.z, to.x - from.x);
      const p = g.getAttribute('position');
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      for (let i = 0; i < p.count; i++) {
        const lx = p.getX(i);
        const lz = p.getZ(i);
        p.setY(i, this.game.groundAt(from.x + lx * cos - lz * sin, from.z + lx * sin + lz * cos) - ground);
      }
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.rotation.y = -yaw;
      return m;
    };
    const edge = make(width, 0x9fd8ff, 0.35);
    const fill = make(width * 0.92, 0x5aa8ff, 0.3);
    fill.name = 'fill';
    fill.scale.set(0.01, 1, 1);
    mark.add(edge, fill);
    mark.position.set(from.x, ground + 0.07, from.z);
    mark.renderOrder = 3;
    this.game.scene.add(mark);
    this.bolts.push({ kind: 'lance', owner: e, x: from.x, z: from.z, to, width, ground, radius: width / 2, damage: damage * e.power, t: delay, total: delay, mark, flash: null });
  }

  /** A little boss's storm: rings where she stands and round her, the lightning falling in each in turn. */
  private callStorm(e: Enemy, R: NonNullable<EnemyDef['ranged']>, S: NonNullable<NonNullable<EnemyDef['skills']>['storm']>): void {
    const player = this.game.player!;
    if (S.centre) {
      // the thunder cage: a circle of rings round her with gaps between them, falling together; then the middle
      const turn = Math.random() * Math.PI * 2;
      const cx = player.pos.x;
      const cz = player.pos.z;
      for (let i = 0; i < S.bolts; i++) {
        const a = turn + (i / S.bolts) * Math.PI * 2;
        this.markRing(e, 'bolt', cx + Math.cos(a) * S.spread, cz + Math.sin(a) * S.spread, S.radius, S.damage, R.release + 0.45 + i * S.gap);
      }
      this.markRing(e, 'bolt', cx, cz, S.centre.radius, S.centre.damage, R.release + 0.45 + S.bolts * S.gap + S.centre.after, S.field);
      return;
    }
    for (let i = 0; i < S.bolts; i++) {
      // the first on her; the rest round her, each a different way
      const a = (i / Math.max(1, S.bolts - 1)) * Math.PI * 2 + Math.random() * 0.8;
      const d = i === 0 ? 0 : 2.5 + Math.random() * (S.spread - 2.5);
      this.markRing(e, 'bolt', player.pos.x + Math.cos(a) * d, player.pos.z + Math.sin(a) * d, S.radius, S.damage, R.release + i * S.gap);
    }
  }

  /** A ring marked on the ground: it fills over `delay` seconds, then lightning falls in it, or a tail sweeps it. */
  private markRing(e: Enemy, kind: Bolt['kind'], x: number, z: number, radius: number, damage: number, delay: number, field?: Bolt['field']): void {
    const R = { radius, damage: damage * e.power, release: delay };
    const ground = this.game.groundAt(x, z);
    const tint = kind === 'sweep' ? 0xffd27a : 0x9fd8ff;
    const fillTint = kind === 'sweep' ? 0xffa94a : 0x5aa8ff;
    const mark = new THREE.Group();
    mark.name = 'lightning:mark';
    const ring = new THREE.Mesh(new THREE.RingGeometry(R.radius * 0.94, R.radius, 64), new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    const fill = new THREE.Mesh(new THREE.CircleGeometry(R.radius, 64), new THREE.MeshBasicMaterial({ color: fillTint, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    // laid over the ground's rise and fall (a wide ring on a slope would sink into it)
    for (const m of [ring, fill]) {
      const g = m.geometry;
      g.rotateX(-Math.PI / 2);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setY(i, this.game.groundAt(x + p.getX(i), z + p.getZ(i)) - ground);
      g.computeBoundingSphere();
    }
    fill.scale.set(0.01, 1, 0.01);
    fill.name = 'fill';
    mark.add(ring, fill);
    mark.position.set(x, ground + 0.07, z);
    mark.renderOrder = 3;
    this.game.scene.add(mark);
    this.bolts.push({ kind, owner: e, x, z, ground, radius: R.radius, damage: R.damage, t: R.release, total: R.release, mark, flash: null, field });
  }

  /** The marks fill as the lightning comes; it falls, hurts her if she is in the ring, flashes and is gone. */
  private updateBolts(dt: number, time: number): void {
    const player = this.game.player!;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t -= dt;
      if (b.t > 0) {
        // (one whose caller died before it fell never falls)
        if (b.owner.dead) {
          this.dropBolt(b);
          this.bolts.splice(i, 1);
          continue;
        }
        const k = 1 - b.t / b.total;
        const f = Math.max(0.01, k);
        if (b.kind === 'lance') b.mark.getObjectByName('fill')!.scale.set(f, 1, 1);
        else b.mark.getObjectByName('fill')!.scale.set(f, 1, f);
        ((b.mark.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.4 * Math.abs(Math.sin(time * 14));
        continue;
      }
      if (!b.flash && b.kind === 'sweep') {
        // the tail comes round: a ring of dust and sparks at its reach
        b.flash = new THREE.Group();
        const wave = new THREE.Mesh(new THREE.RingGeometry(b.radius * 0.8, b.radius * 1.02, 64), boltGlow.clone());
        (wave.material as THREE.MeshBasicMaterial).color.set(0xffd9a0);
        (wave.material as THREE.MeshBasicMaterial).userData.base = 0.8;
        (wave.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
        wave.rotation.x = -Math.PI / 2;
        wave.position.set(b.x, b.ground + 0.1, b.z);
        b.flash.add(wave);
        this.game.scene.add(b.flash);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          this.game.combat.burst(new THREE.Vector3(b.x + Math.cos(a) * b.radius * 0.85, b.ground + 0.4, b.z + Math.sin(a) * b.radius * 0.85), 0xcdb48a, 4, 4);
        }
        this.game.rig.addShake(0.3);
        sfx.shockwave();
        if (Math.hypot(player.pos.x - b.x, player.pos.z - b.z) < b.radius && !player.invulnerable) {
          const lost = player.takeDamage(b.damage);
          if (lost > 0) this.game.onPlayerHurt(lost);
        }
        if (!player.alive) return;
      }
      if (!b.flash && b.kind === 'lance' && b.to) {
        // the Storm Lance flashes down the lane (the sandbox's `thunder`, from its snout)
        b.flash = new THREE.Group();
        this.game.scene.add(b.flash);
        const dx = b.to.x - b.x;
        const dz = b.to.z - b.z;
        const len = Math.hypot(dx, dz) || 1;
        this.game.castFx.cast('thunder', { x: b.x, z: b.z }, { x: dx / len, z: dz / len }, len, b.ground);
        this.game.rig.addShake(0.25);
        sfx.shockwave();
        // in the lane: within half its width of the line, between its ends
        const px = player.pos.x - b.x;
        const pz = player.pos.z - b.z;
        const along = (px * dx + pz * dz) / len;
        const across = Math.abs(px * dz - pz * dx) / len;
        if (along > -0.5 && along < len + 0.5 && across < (b.width ?? 2) / 2 && !player.invulnerable) {
          const lost = player.takeDamage(b.damage);
          if (lost > 0) this.game.onPlayerHurt(lost);
        }
        if (!player.alive) return;
      }
      if (!b.flash) {
        // it falls
        b.flash = this.boltMesh(b.x, b.ground, b.z);
        if (b.field) {
          // the storm field stays where the middle fell (the sandbox's `stormfield`), hurting her while she is in it
          const o = b.owner;
          const dx = b.x - o.pos.x;
          const dz = b.z - o.pos.z;
          const d = Math.hypot(dx, dz) || 1;
          this.game.castFx.cast('stormfield', { x: o.pos.x, z: o.pos.z }, { x: dx / d, z: dz / d }, d, b.ground, b.field.size);
          this.fields.push({ owner: o, x: b.x, z: b.z, radius: b.field.radius, left: b.field.seconds, tick: b.field.tick, next: b.field.tick, damage: b.field.damage * o.power });
        }
        this.game.scene.add(b.flash);
        const at = new THREE.Vector3(b.x, b.ground, b.z);
        // (no 2D pixel splash here since 2026-12-20, "remove 2d piexl skill from lizard": the 3D bolt, its flash on the
        // ground and the sparks are its strike)
        this.game.combat.burst(at.clone().setY(b.ground + 0.3), 0xcfeeff, 14, 7);
        this.game.rig.addShake(0.22);
        sfx.shockwave();
        if (Math.hypot(player.pos.x - b.x, player.pos.z - b.z) < b.radius && !player.invulnerable) {
          const lost = player.takeDamage(b.damage);
          if (lost > 0) this.game.onPlayerHurt(lost);
        }
        if (!player.alive) return;
      }
      // the flash and the mark fade
      const fade = Math.max(0, 1 + b.t / 0.35);
      b.flash.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (m) m.opacity = (m.userData.base ?? 1) * fade;
      });
      b.mark.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (m) m.opacity *= fade > 0 ? 0.9 : 0;
      });
      if (fade <= 0) {
        this.dropBolt(b);
        this.bolts.splice(i, 1);
      }
    }
  }

  /** The storm fields on the ground: every `tick` she is in one, it hurts her; gone after their seconds. */
  private updateFields(dt: number): void {
    const player = this.game.player!;
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const f = this.fields[i];
      f.left -= dt;
      f.next -= dt;
      if (f.left <= 0) {
        this.fields.splice(i, 1);
        continue;
      }
      if (f.next > 0) continue;
      f.next = f.tick;
      if (Math.hypot(player.pos.x - f.x, player.pos.z - f.z) < f.radius && !player.invulnerable && player.alive) {
        const lost = player.takeDamage(f.damage);
        if (lost > 0) this.game.onPlayerHurt(lost);
      }
    }
  }

  /** A jagged bolt from high up down to (x, ground, z): a bright core and a blue glow round it. */
  private boltMesh(x: number, ground: number, z: number): THREE.Group {
    const g = new THREE.Group();
    g.name = 'lightning:bolt';
    const core = boltCore.clone();
    const glow = boltGlow.clone();
    core.userData.base = 1;
    glow.userData.base = 0.45;
    const pts: THREE.Vector3[] = [];
    const steps = 11;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const wobble = i === steps ? 0 : (1 - u * 0.7) * 0.9;
      pts.push(new THREE.Vector3(x + (Math.random() - 0.5) * wobble * 2, ground + 16 * (1 - u), z + (Math.random() - 0.5) * wobble * 2));
    }
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < steps; i++) {
      const a = pts[i];
      const c = pts[i + 1];
      const d = c.clone().sub(a);
      const len = d.length();
      const q = new THREE.Quaternion().setFromUnitVectors(up, d.normalize());
      for (const [mat, w] of [[core, 0.09], [glow, 0.42]] as [THREE.Material, number][]) {
        const seg = new THREE.Mesh(boxGeo, mat);
        seg.scale.set(w, len, w);
        seg.quaternion.copy(q);
        seg.position.copy(a).add(c).multiplyScalar(0.5);
        g.add(seg);
      }
    }
    // a flash on the ground where it strikes
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.3, 32), glow.clone());
    (disc.material as THREE.MeshBasicMaterial).userData.base = 0.7;
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(x, ground + 0.09, z);
    g.add(disc);
    return g;
  }

  private dropBolt(b: Bolt): void {
    for (const grp of [b.mark, b.flash]) {
      if (!grp) continue;
      grp.removeFromParent();
      grp.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.geometry !== boxGeo) m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      });
    }
  }

  /** A spike from the wasp's sting, straight at where the player is now (at the middle of her). */
  private fireSpike(e: Enemy, R: NonNullable<EnemyDef['ranged']>): void {
    const player = this.game.player!;
    const def = (ENEMIES as Record<string, EnemyDef>)[e.kind];
    const k = def ? e.bodyRadius / def.bodyRadius : 1;
    const face = e.model.root.rotation.y;
    const x0 = e.pos.x + Math.sin(face) * R.hand[0] * k;
    const z0 = e.pos.z + Math.cos(face) * R.hand[0] * k;
    const y0 = e.pos.y + R.hand[1] * k;
    const dir = new THREE.Vector3(player.pos.x - x0, this.game.groundAt(player.pos.x, player.pos.z) + 0.9 - y0, player.pos.z - z0);
    const d = dir.length() || 1;
    dir.divideScalar(d);
    const mesh = new THREE.Mesh(spikeGeo, spikeMat);
    mesh.scale.set(1, R.rock * k, 1);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    mesh.position.set(x0, y0, z0);
    mesh.castShadow = true;
    this.game.scene.add(mesh);
    this.shots.push({ mesh, vx: dir.x * R.speed, vz: dir.z * R.speed, life: (R.range + 6) / R.speed, spike: { vy: dir.y * R.speed, radius: R.radius, damage: R.damage * e.power } });
  }

  /** A rock from the thrower's hand, lobbed at where the player stands now. */
  private throwRock(e: Enemy, R: NonNullable<EnemyDef['ranged']>): void {
    if (R.projectile === 'spike') return this.fireSpike(e, R);
    if (R.projectile === 'thunder') return this.callLightning(e, R);
    const player = this.game.player!;
    const def = (ENEMIES as Record<string, EnemyDef>)[e.kind];
    // (its hand is where it is at full size, times how big this one is)
    const k = def ? e.bodyRadius / def.bodyRadius : 1;
    const face = e.model.root.rotation.y;
    const x0 = e.pos.x + Math.sin(face) * R.hand[0] * k;
    const z0 = e.pos.z + Math.cos(face) * R.hand[0] * k;
    const y0 = e.pos.y + R.hand[1] * k;
    const x1 = player.pos.x;
    const z1 = player.pos.z;
    const y1 = this.game.groundAt(x1, z1) + R.rock * k * 0.5;
    const mesh = new THREE.Mesh(rockGeo, rockMat);
    mesh.scale.setScalar(R.rock * k);
    mesh.position.set(x0, y0, z0);
    mesh.castShadow = true;
    this.game.scene.add(mesh);
    const T = Math.max(0.45, Math.hypot(x1 - x0, z1 - z0) / R.speed);
    this.shots.push({ mesh, vx: 0, vz: 0, life: T + 1, rock: { x0, y0, z0, x1, y1, z1, t: 0, T, peak: R.peak, radius: R.radius, damage: R.damage * e.power } });
  }

  private updateShots(dt: number): void {
    const player = this.game.player!;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      if (s.rock) {
        // a thrown rock: up and over, down where she stood when it was thrown
        const r = s.rock;
        r.t += dt;
        const u = Math.min(1, r.t / r.T);
        s.mesh.position.set(r.x0 + (r.x1 - r.x0) * u, r.y0 + (r.y1 - r.y0) * u + r.peak * 4 * u * (1 - u), r.z0 + (r.z1 - r.z0) * u);
        s.mesh.rotation.x += dt * 9;
        s.mesh.rotation.z += dt * 5;
        if (u >= 1) {
          if (Math.hypot(r.x1 - player.pos.x, r.z1 - player.pos.z) < r.radius && !player.invulnerable) {
            const lost = player.takeDamage(r.damage);
            if (lost > 0) this.game.onPlayerHurt(lost);
          }
          this.game.combat.burst(s.mesh.position, 0x9a958a, 7, 4);
          s.mesh.removeFromParent();
          this.shots.splice(i, 1);
        }
        if (!player.alive) return;
        continue;
      }
      if (s.spike) {
        // a spike: straight on; it hurts her if its path this frame passed within its reach of her middle
        const m = s.mesh.position;
        const x0 = m.x;
        const z0 = m.z;
        m.x += s.vx * dt;
        m.y += s.spike.vy * dt;
        m.z += s.vz * dt;
        s.life -= dt;
        const sx = m.x - x0;
        const sz = m.z - z0;
        const len2 = sx * sx + sz * sz || 1;
        const u = Math.max(0, Math.min(1, ((player.pos.x - x0) * sx + (player.pos.z - z0) * sz) / len2));
        const near = Math.hypot(x0 + sx * u - player.pos.x, z0 + sz * u - player.pos.z);
        const ground = this.game.groundAt(m.x, m.z);
        let gone = s.life <= 0 || m.y < ground;
        if (!gone && near < s.spike.radius && Math.abs(m.y - (this.game.groundAt(player.pos.x, player.pos.z) + 0.9)) < 1.1 && !player.invulnerable) {
          gone = true;
          const lost = player.takeDamage(s.spike.damage);
          if (lost > 0) this.game.onPlayerHurt(lost);
        }
        if (gone) {
          if (s.life > 0) this.game.combat.burst(m.clone().setY(Math.max(m.y, ground + 0.1)), 0x2a2433, 5, 3);
          s.mesh.removeFromParent();
          this.shots.splice(i, 1);
        }
        if (!player.alive) return;
        continue;
      }
      s.life -= dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.z += s.vz * dt;
      let gone = s.life <= 0;
      if (!gone && Math.hypot(s.mesh.position.x - player.pos.x, s.mesh.position.z - player.pos.z) < SPITTER.shotRadius && !player.invulnerable) {
        gone = true;
        const lost = player.takeDamage(SPITTER.shotDamage);
        if (lost > 0) this.game.onPlayerHurt(lost);
      }
      if (gone) {
        s.mesh.removeFromParent();
        this.shots.splice(i, 1);
      }
      if (!player.alive) return;
    }
  }

  /** Soft push-apart so the horde does not collapse into one blob. */
  private separate(): void {
    const n = this.list.length;
    for (let i = 0; i < n; i++) {
      const a = this.list[i];
      for (let j = i + 1; j < n; j++) {
        const b = this.list[j];
        // (a swarm flies its line over the rest: nothing pushes it aside)
        if (a.behavior === 'swarm' || b.behavior === 'swarm') continue;
        const min = (a.bodyRadius + b.bodyRadius) * 0.85;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) * 0.5;
        const nx = dx / d;
        const nz = dz / d;
        // The boss is heavy: it shoves, it does not get shoved. The practice target is not moved at all.
        const wa = a.still ? 0 : b.still ? 1 : a.isBoss ? 0 : b.isBoss ? 1 : 0.5;
        const wb = 1 - wa;
        a.pos.x -= nx * push * wa * 2;
        a.pos.z -= nz * push * wa * 2;
        b.pos.x += nx * push * wb * 2;
        b.pos.z += nz * push * wb * 2;
      }
    }
  }

  /** Which enemy the spawner sends in at run time `t`. */
  private rollDef(t: number): EnemyDef {
    for (const kind of ENEMY_ROLL_ORDER) {
      const def = ENEMIES[kind];
      if (t > def.appearsAt && Math.random() < def.chance) return def;
    }
    return ENEMIES.slime;
  }

  /** Spawn one enemy. With no arguments the spawner picks the kind and a spot around the player. */
  spawn(forced?: EnemyDef, at?: THREE.Vector3, tune?: { hpMult?: number; scale?: number; xp?: number; group?: string; fadeIn?: number; aggro?: number; elite?: boolean; level?: number; home?: { leash: number } }): Enemy {
    // Chapter 1 enemies never grow with the clock: the chapter can take half an hour. Endless ones grow with the
    // monster level instead (Endless.ts).
    const mode = this.game.mode;
    const t = mode === 'chapter1' || mode === 'endless' ? 0 : this.game.elapsed;
    // (a Chapter 1 group has its own monster level: its path's, CHAPTER1.tiers; it grows as Endless's monsters do)
    const grow = mode === 'endless' ? growth(this.game.endless.level) : tune?.level && tune.level > 1 ? growth(tune.level, CHAPTER1.levelGrowth) : null;
    const def = forced ?? this.rollDef(t);
    // a swarm comes as a group, all at once (the first of it is returned)
    if (!forced && def.swarm) return this.spawnSwarm(def)[0];
    const zone = ZONES[zoneIndexAt(t)];
    let hp = (def.hp + def.hpPerSecond * t) * zone.hpMult * (tune?.hpMult ?? 1) * (grow?.hp ?? 1);
    let scale = def.scale * (tune?.scale ?? 1);
    let xp = Math.round(((tune?.xp ?? def.xp) + (grow?.xp ?? 0)) * (grow?.xpMult ?? 1));
    const power = grow?.power ?? 1;
    const elite = tune?.elite ?? (!forced && !def.miniBoss && t > ELITE.after && Math.random() < ELITE.chance);
    if (elite) {
      hp *= ELITE.hpMult;
      scale *= ELITE.scale;
      xp = Math.max(xp, ELITE.xp);
    }
    const model = createCreature(def.kind);
    model.setScale(scale);
    const e: Enemy = {
      kind: def.kind,
      name: def.name,
      model,
      pos: model.root.position,
      hp,
      maxHp: hp,
      speed: def.speed + Math.random() * def.speedJitter + t * def.speedPerSecond + (grow?.speed ?? 0),
      damage: def.contactDamage * power,
      power,
      xp,
      level: mode === 'endless' ? this.game.endless.level : mode === 'chapter1' ? Math.max(1, tune?.level ?? 1) : 0,
      isBoss: false,
      elite,
      flying: def.flying,
      contactRadius: def.contactRadius * (elite ? 1.15 : 1),
      bodyRadius: def.bodyRadius * (scale / def.scale),
      touchCooldown: 0,
      strike: -1,
      strikeFor: 0,
      struck: false,
      life: -1,
      size: scale,
      orbitCooldown: 0,
      slow: 0,
      frozen: 0,
      behavior: def.behavior ?? 'chase',
      splits: forced ? 0 : def.splits ?? 0,
      aiTimer: 1 + Math.random() * 1.5,
      aiState: 'walk',
      dashX: 0,
      dashZ: 0,
      wobble: Math.random() * 10,
      dead: false,
      spawnIn: tune?.fadeIn ?? 0,
      burn: 0,
      burnTick: 0,
      shell: 0,
      scripted: false,
      group: tune?.group ?? '',
      aggro: tune?.aggro ?? 0,
    };
    if (def.pace) model.setPace(def.pace);
    // (a guard keeps to where it was set down: SpawnPointDef.guard)
    if (tune?.home && at) e.home = { x: at.x, z: at.z, leash: tune.home.leash, aggro: tune.aggro ?? 0 };
    if (def.skills) {
      e.doing = '';
      e.cool = { sweep: 0, storm: def.skills.storm?.first ?? 0, lance: def.skills.lance?.first ?? 0 };
    }
    // (a little boss does not swell when it is hit)
    if (def.miniBoss) model.hitSwell = false;
    if (def.hover) {
      // no two alike: its own height, rise and fall, little path, wing beat and flying speed
      const D = def.hover;
      const pick = (r: [number, number]) => r[0] + Math.random() * (r[1] - r[0]);
      const vary = () => 1 + (Math.random() * 2 - 1) * D.vary;
      const amp = pick(D.amp);
      // (a deep rise and fall from low down would take it into the ground: it flies that much higher)
      const base = Math.max(pick(D.base), amp + 0.3);
      e.hover = {
        base,
        amp,
        bob: pick(D.bob) * Math.PI * 2,
        bobPhase: Math.random() * Math.PI * 2,
        radius: pick(D.radius),
        turn: pick(D.turn) * Math.PI * 2 * (Math.random() < 0.5 ? -1 : 1),
        phase: Math.random() * Math.PI * 2,
        shape: Math.floor(Math.random() * 3),
        tilt: Math.random() * Math.PI,
        wander: 1.3 + Math.random() * 1.4,
        ox: 0,
        oz: 0,
      };
      e.speed = (def.speed + t * def.speedPerSecond + (grow?.speed ?? 0)) * vary();
      model.setPace(vary());
    }
    if (at) e.pos.set(at.x, 0, at.z);
    else this.place(e, SPAWN.distanceMin + Math.random() * (SPAWN.distanceMax - SPAWN.distanceMin));
    if (e.hover) {
      // (its path's offset starts from where it is on the path now, not from the path's middle)
      [e.hover.ox, e.hover.oz] = hoverOffset(e.hover, this.game.simTime ?? 0);
    }
    this.list.push(e);
    this.game.scene.add(model.root);
    if (e.spawnIn > 0) this.fadeIn(e);
    return e;
  }

  /** Enemies fade in over a moment instead of popping up in the player's face. */
  private fadeIn(e: Enemy): void {
    const fade: Fade = { e, parts: [], total: e.spawnIn };
    e.model.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const shared = mesh.material;
      const own = (Array.isArray(shared) ? shared : [shared]).map((m) => {
        const c = m.clone();
        c.transparent = true;
        c.userData.fullOpacity = m.opacity;
        c.opacity = 0;
        return c;
      });
      mesh.material = Array.isArray(shared) ? own : own[0];
      fade.parts.push({ mesh, shared, own });
    });
    this.fades.push(fade);
  }

  private updateFades(dt: number): void {
    for (let i = this.fades.length - 1; i >= 0; i--) {
      const f = this.fades[i];
      const k = f.e.dead ? 1 : 1 - Math.max(0, f.e.spawnIn - dt) / f.total;
      for (const p of f.parts) for (const m of p.own) m.opacity = (m.userData.fullOpacity as number) * k;
      if (k >= 1) {
        for (const p of f.parts) {
          p.mesh.material = p.shared;
          p.own.forEach((m) => m.dispose());
        }
        this.fades.splice(i, 1);
      }
    }
  }

  /** Living enemies of one spawn point or wave. */
  countGroup(group: string): number {
    let n = 0;
    for (const e of this.list) if (e.group === group) n++;
    return n;
  }

  /** Remove enemies without kills, XP or effects (a roaming group resetting, the clearing emptying for the playback). */
  clear(group?: string): void {
    for (const e of [...this.list]) if (group === undefined || e.group === group) this.remove(e);
  }

  /**
   * Is she in a fight: a monster that has noticed her (not one still standing guard unaware, nor the practice target),
   * alive, within `range` of her?
   */
  engaged(from: { x: number; z: number }, range: number): boolean {
    for (const e of this.list) {
      if (e.dead || e.still || e.aggro > 0 || e.spawnIn > 0) continue;
      if ((e.pos.x - from.x) ** 2 + (e.pos.z - from.z) ** 2 <= range * range) return true;
    }
    return false;
  }

  /** It has noticed her (seen her, or been hit): it chases for good, and so does every other of its group. */
  wake(e: Enemy): void {
    e.aggro = 0;
    if (!e.group) return;
    for (const o of this.list) if (o.group === e.group) o.aggro = 0;
  }

  /**
   * Chapter 1's Thornmaw: placed by the story, moved by its own script (Boss.ts), armoured by its vine shell.
   * It is an ordinary entry in the enemy list, so auto-attacks, the boss bar and the minimap all see it.
   */
  spawnGuardian(x: number, z: number): Enemy {
    const B = CHAPTER1.boss;
    const model = createCreature('boss');
    const e: Enemy = {
      kind: 'boss',
      name: BOSS.name,
      model,
      pos: model.root.position,
      hp: B.hp,
      maxHp: B.hp,
      speed: B.speed,
      damage: B.contactDamage,
      power: 1,
      xp: 0,
      isBoss: true,
      elite: false,
      flying: false,
      contactRadius: B.contactRadius,
      bodyRadius: B.bodyRadius,
      touchCooldown: 0,
      strike: -1,
      strikeFor: 0,
      struck: false,
      life: -1,
      size: 1,
      orbitCooldown: 0,
      slow: 0,
      frozen: 0,
      behavior: 'chase',
      splits: 0,
      aiTimer: 0,
      aiState: 'walk',
      dashX: 0,
      dashZ: 0,
      wobble: 0,
      dead: false,
      spawnIn: 0,
      burn: 0,
      burnTick: 0,
      shell: B.shellHits,
      scripted: true,
      group: 'guardian',
      aggro: 0,
      level: 0,
    };
    e.pos.set(x, terrainHeight(x, z), z);
    this.list.push(e);
    this.game.scene.add(model.root);
    this.boss = e;
    return e;
  }

  /** Twin Jelly: bursts into small slimes where it died. */
  releaseSplits(e: Enemy, at: THREE.Vector3): void {
    for (let i = 0; i < e.splits; i++) {
      const a = Math.random() * Math.PI * 2;
      this.tmp.set(at.x + Math.cos(a) * 0.9, 0, at.z + Math.sin(a) * 0.9);
      this.spawn(ENEMIES.slime, this.tmp, { hpMult: 0.5, scale: 0.65, xp: 1 }).speed *= 1.25;
    }
  }

  /**
   * Free mode's Thornmaw (BOSS): around the player by the clock, or at `at` in `group` (the monsters list, Y, outside
   * Chapter 1, so its clear key takes it away too).
   */
  spawnBoss(elapsed: number, at?: THREE.Vector3, group = ''): void {
    const model = createCreature('boss');
    const hp = BOSS.hp + BOSS.hpPerSecond * elapsed;
    const e: Enemy = {
      kind: 'boss',
      name: BOSS.name,
      model,
      pos: model.root.position,
      hp,
      maxHp: hp,
      speed: BOSS.speed,
      damage: BOSS.contactDamage,
      power: 1,
      xp: 0,
      isBoss: true,
      elite: false,
      flying: false,
      contactRadius: BOSS.contactRadius,
      bodyRadius: BOSS.bodyRadius,
      touchCooldown: 0,
      strike: -1,
      strikeFor: 0,
      struck: false,
      life: -1,
      size: 1,
      orbitCooldown: 0,
      slow: 0,
      frozen: 0,
      behavior: 'chase',
      splits: 0,
      aiTimer: 0,
      aiState: 'walk',
      dashX: 0,
      dashZ: 0,
      wobble: 0,
      dead: false,
      spawnIn: 0,
      burn: 0,
      burnTick: 0,
      shell: 0,
      scripted: false,
      group,
      aggro: 0,
      level: 0,
    };
    if (at) e.pos.set(at.x, 0, at.z);
    else this.place(e, BOSS.spawnDistance);
    this.list.push(e);
    this.game.scene.add(model.root);
    // If an older Thornmaw is still alive the bar tracks the newest one.
    this.boss = e;
    this.game.onBossSpawned(e);
  }

  /** Random point around the player, kept inside the arena. */
  /**
   * A swarm (EnemyDef.swarm): a loose wedge of them set off at `centre` (or `from` metres off in a direction at
   * random), all flying one straight line toward where the player stands now. Returns them all.
   */
  spawnSwarm(def: EnemyDef, centre?: THREE.Vector3, tune?: { group?: string }): Enemy[] {
    const S = def.swarm!;
    const p = this.game.player!.pos;
    let cx: number;
    let cz: number;
    if (centre) {
      cx = centre.x;
      cz = centre.z;
    } else {
      const a = Math.random() * Math.PI * 2;
      cx = p.x + Math.cos(a) * S.from;
      cz = p.z + Math.sin(a) * S.from;
    }
    const d = Math.hypot(p.x - cx, p.z - cz) || 1;
    const hx = (p.x - cx) / d;
    const hz = (p.z - cz) / d;
    const n = S.group[0] + Math.floor(Math.random() * (S.group[1] - S.group[0] + 1));
    const out: Enemy[] = [];
    for (let i = 0; i < n; i++) {
      // a loose wedge: the ones out at the sides a little behind the ones in the middle
      const side = (i - (n - 1) / 2) * S.spread * (0.8 + Math.random() * 0.4);
      const back = Math.abs(side) * 0.45 + Math.random() * S.spread * 0.6;
      const x = cx - hz * side - hx * back;
      const z = cz + hx * side - hz * back;
      const e = this.spawn(def, this.tmp.set(x, 0, z), { group: tune?.group, fadeIn: 0.35 });
      e.dashX = hx;
      e.dashZ = hz;
      e.speed = S.speed * (0.98 + Math.random() * 0.04);
      // it flies until it is `passBy` past the line across her path, then shrinks away
      const along = (p.x - x) * hx + (p.z - z) * hz;
      e.life = Math.max(0.5, (along + S.passBy) / e.speed);
      e.model.root.rotation.y = Math.atan2(hx, hz);
      out.push(e);
    }
    return out;
  }

  private place(e: Enemy, distance: number): void {
    const p = this.game.player!.pos;
    const forest = this.game.onForest ? this.game.arena.forest : null;
    let x = p.x;
    let z = p.z;
    for (let tries = 0; tries < 16; tries++) {
      // (in the forest only on ground it could stand on, never in a tree, a rock or the lake; a little nearer in
      // each time the ring keeps landing in them)
      const a = Math.random() * Math.PI * 2;
      const d = forest ? distance * (1 - tries * 0.03) : distance;
      x = p.x + Math.cos(a) * d;
      z = p.z + Math.sin(a) * d;
      if (!forest || forest.standable(x, z, Math.max(0.6, e.bodyRadius))) break;
    }
    const r = Math.hypot(x, z);
    if (!forest && r > ARENA.spawnBound) {
      x *= ARENA.spawnBound / r;
      z *= ARENA.spawnBound / r;
    }
    e.pos.set(x, forest ? terrainHeight(x, z) : 0, z);
    e.model.root.rotation.y = Math.atan2(p.x - x, p.z - z);
  }

  /**
   * A monster dies (DEATH, the same for every one): it is out of the fight at once (nothing hits it, it hits
   * nothing, it no longer counts), stops where it stands, and comes apart from the outside in; `gone` is called
   * once it is quite gone (its gems are dropped then).
   */
  dissolve(e: Enemy, gone: () => void): void {
    if (e.dead) return;
    e.dead = true;
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    if (this.boss === e) this.boss = this.list.find((x) => x.isBoss) ?? null;
    e.model.settle();
    e.model.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(e.model.root);
    const size = box.getSize(new THREE.Vector3());
    const wind = new THREE.Vector3(DEATH.wind[0], 0, DEATH.wind[1]).normalize().multiplyScalar(DEATH.blow / 0.35);
    const uniforms: Dying['uniforms'] = {
      uDieP: { value: 0 },
      uDieCenter: { value: box.getCenter(new THREE.Vector3()) },
      uDieRadius: { value: Math.max(0.4, Math.max(size.x, size.y, size.z) * 0.55) },
      uDieWind: { value: wind.multiplyScalar(0.35) },
    };
    const own: THREE.Material[] = [];
    e.model.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const shared = mesh.material;
      const mine = (Array.isArray(shared) ? shared : [shared]).map((m) => dieMaterial(m, uniforms));
      own.push(...mine);
      mesh.material = Array.isArray(shared) ? mine : mine[0];
    });
    this.dying.push({ e, t: 0, uniforms, own, gone });
  }

  private updateDying(dt: number): void {
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      d.t += dt;
      d.uniforms.uDieP.value = Math.min(1, d.t / DEATH.seconds);
      if (d.t >= DEATH.seconds) {
        this.dying.splice(i, 1);
        this.endDying(d, true);
      }
    }
  }

  private endDying(d: Dying, drop: boolean): void {
    d.e.model.dispose();
    for (const m of d.own) m.dispose();
    if (drop) d.gone();
  }

  remove(e: Enemy): void {
    if (e.dead) return;
    e.dead = true;
    e.model.dispose();
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    if (this.boss === e) this.boss = this.list.find((x) => x.isBoss) ?? null;
  }

  /** The little boss nearest to `from` within `within` metres (EnemyDef.miniBoss), for the boss bar. */
  nearestMiniBoss(from: THREE.Vector3, within: number): Enemy | null {
    let best: Enemy | null = null;
    let bd = within * within;
    for (const e of this.list) {
      if (e.dead || !(ENEMIES as Record<string, EnemyDef>)[e.kind]?.miniBoss) continue;
      const d = (e.pos.x - from.x) ** 2 + (e.pos.z - from.z) ** 2;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  /**
   * Can aiming from `from` pick this one? The practice target only from within PRACTICE_TARGET.reach (and never when
   * only threats are wanted); everything else, yes.
   */
  aimable(e: Enemy, from: { x: number; z: number }, threatsOnly = false): boolean {
    if (!e.still) return true;
    return !threatsOnly && (e.pos.x - from.x) ** 2 + (e.pos.z - from.z) ** 2 <= PRACTICE_TARGET.reach ** 2;
  }

  /** Put the practice target in the courtyard, if it is not there (PRACTICE_TARGET). */
  ensurePracticeTarget(): void {
    if (this.list.some((e) => e.still)) return;
    const T = PRACTICE_TARGET;
    // (from the fountain, the middle of the court)
    const cx = CHAPTER1.cabin.x;
    const cz = CHAPTER1.cabin.z - YARD.court.north;
    const e = this.spawn(ENEMIES.target, new THREE.Vector3(cx + T.at.dx, 0, cz + T.at.dz), { group: T.group });
    e.still = true;
    // facing the fountain
    e.model.root.rotation.y = Math.atan2(-T.at.dx, -T.at.dz);
  }

  /** Nearest living enemy within `maxDist`, or null. `threatsOnly`: not the practice target. */
  nearest(from: THREE.Vector3, maxDist = Infinity, threatsOnly = false): Enemy | null {
    let best: Enemy | null = null;
    let bd = maxDist * maxDist;
    for (const e of this.list) {
      if (e.spawnIn > 0 || !this.aimable(e, from, threatsOnly)) continue;
      const d = this.tmp.subVectors(e.pos, from).setY(0).lengthSq();
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  /** The `n` nearest enemies, closest first. */
  nearestN(from: THREE.Vector3, n: number): Enemy[] {
    return this.list
      .filter((e) => e.spawnIn <= 0 && this.aimable(e, from))
      .map((e) => ({ e, d: (e.pos.x - from.x) ** 2 + (e.pos.z - from.z) ** 2 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, n)
      .map((x) => x.e);
  }
}

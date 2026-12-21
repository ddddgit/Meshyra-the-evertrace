import * as THREE from 'three';
import {
  BASIC_ATTACK,
  BURN,
  CAST,
  DEFENSE,
  FIREBALL,
  FIRE_RING,
  TORRENT_BEAM,
  MESHY,
  FLARE,
  VENOM,
  PLASMA,
  WATER_SHIELD,
  NECRO_VORTEX,
  DEATHFROST,
  PROJECTILE,
  FROST,
  MIST,
  MOVE_ORDER,
  SPIKE,
  THUNDER,
  MOVES,
  MOVE_LEVEL_SCALING,
  ORBIT,
  SEEKER,
  ULTIMATE,
  type MoveId,
  type RouteId,
  PATHS,
  type PathId,
} from './data';
import type { Enemy } from './Enemies';
import type { Game } from './Game';
import { sfx } from './audio';
import { ELEMENTS, type ElementName, type FireballHandle } from '../vfx/elemental/index.js';
import type { Bullet } from './PixelFx';

interface Projectile {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  damage: number;
  life: number;
  radius: number;
  /** Seeker sparks steer toward this enemy. */
  target: Enemy | null;
  homing: boolean;
  /** Enemies it may still pass through, and the ones already hit. */
  pierce: number;
  struck: Enemy[];
  /** The pixel-art sprite drawn for a basic shot (the 3D mesh is hidden). */
  sprite: Bullet | null;
  /** A Fireball: bursts over this radius on its first hit and counts as fire. */
  blast: number;
  trail: number;
  /** The flame-and-explosion effect that shows a Fireball (levels 1 and 2). */
  fx?: FireballHandle | null;
  /** Looks only (a monster skill's Seeker Sparks): steers to this point, hits nothing, and goes out on reaching it. */
  toward?: THREE.Vector3;
}

/** Something that is not an enemy but can be shot: the cracked wall. */
export interface Attackable {
  x: number;
  z: number;
  radius: number;
  /** Basic bolts only aim at it from this close, and only when no enemy is in range. */
  range: number;
  alive: boolean;
  onHit(): void;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
}

interface RingFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  radius: number;
}

export interface DamageOptions {
  /** Can this hit roll a crit (Focus Tonic)? */
  canCrit?: boolean;
  /** Does this hit charge the Ultimate? */
  chargesUlt?: boolean;
  /** Fire: breaks vine armour and leaves a Burning Mark (when that skill is learned). */
  fire?: boolean;
}

const sphereGeo = new THREE.SphereGeometry(1, 10, 8);
const sparkGeo = new THREE.OctahedronGeometry(1, 0);
const ringGeo = new THREE.RingGeometry(0.86, 1, 48);
const glowMats = new Map<number, THREE.MeshStandardMaterial>();
const wispMat = new THREE.MeshStandardMaterial({ color: 0xd8b4fe, emissive: 0x9333ea, emissiveIntensity: 0.9, roughness: 0.3 });
const flatMats = new Map<number, THREE.MeshBasicMaterial>();

function glowMat(color: number): THREE.MeshStandardMaterial {
  let m = glowMats.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8, roughness: 0.3 });
    glowMats.set(color, m);
  }
  return m;
}

function flatMat(color: number): THREE.MeshBasicMaterial {
  let m = flatMats.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color });
    flatMats.set(color, m);
  }
  return m;
}

/** Auto-attack, learned moves, projectiles, damage + crits, ultimate and hit effects. */
export class Combat {
  /** Seconds until the next basic volley. */
  fireCooldown = 0;
  /** Seconds until each learned move fires again. */
  readonly moveTimers = Object.fromEntries(MOVE_ORDER.map((id) => [id, 0])) as Record<MoveId, number>;
  /** Delayed hits, timed to land with their pixel effect. */
  private pending: { t: number; run: () => void }[] = [];
  /** Lingering damage clouds (Toxic Mist). */
  /** Ground zones that hurt what stands in them every MIST.tick (Necro Vortex, Deathfrost Rune); `slow`: and slow it. */
  private zones: { at: THREE.Vector3; radius: number; life: number; tick: number; damage: number; slow?: number; fire?: boolean }[] = [];

  /**
   * A patch of ground that keeps hurting: everything within `radius` of `at` takes `perTick` every MIST.tick seconds
   * from `delay` on, until `delay + seconds`; `slow` seconds slowed at each tick. Route magic (fire: breaks vine armour).
   */
  addZone(at: THREE.Vector3, radius: number, perTick: number, seconds: number, delay = 0, slow = 0): void {
    // (a hair short of the last half second: `seconds` / MIST.tick ticks, not one more)
    this.zones.push({ at: at.clone(), radius, life: delay + seconds - 0.05, tick: delay, damage: perTick, slow, fire: true });
  }
  private readonly projectiles: Projectile[] = [];
  private readonly particles: Particle[] = [];
  private readonly rings: RingFx[] = [];
  private wisps: THREE.Mesh[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly tmp2 = new THREE.Vector3();
  /** Set while a rune channel has her hands: cooldowns keep running but nothing fires. */
  holdFire = false;
  /** The skill test list's switch: false stops Fire Bolt and the learned moves firing on their own (keys still cast). */
  autoAttack = true;
  /** Seconds until Torrent Beam (key 4) can be cast again. */
  private beamTimer = 0;
  /** Torrent Beams playing: the sandbox's ability, its damage a tick, the way it fires (set as it fires), the next tick. */
  private beams: { shot: { phase?: string; isActive?: boolean }; damage: number; from: THREE.Vector3; dir: THREE.Vector3; fired: boolean; tick: number }[] = [];
  /** Walls and the like that basic bolts can break. */
  readonly attackables: Attackable[] = [];
  /** Projectiles that ended on the ground (kept for the dev readout and verification). */
  groundHits = 0;

  // Bare-hand casting: a glow in the palm, a small circle around the hand, a gold circle underfoot on a full cast.
  private readonly palmGlow: THREE.Mesh;
  private readonly palmCircle: THREE.Mesh;
  private readonly feetCircle: THREE.Mesh;
  private palm = { left: 0, total: 1, release: 0.2, full: false, open: 0 };
  private readonly hand = new THREE.Vector3();

  /** Ground height under a point: the forest's height function in Chapter 1, flat zero in the free-mode arena. */
  groundAt(x: number, z: number): number {
    return this.game.groundAt(x, z);
  }

  /** Where on a target a spell is aimed: the middle of its body, wherever the ground puts it. */
  private aimPoint(target: { x: number; z: number }, out: THREE.Vector3): THREE.Vector3 {
    return out.set(target.x, this.groundAt(target.x, target.z) + PROJECTILE.aimHeight, target.z);
  }

  /** Does a projectile at height `y` overlap this enemy's body, from its feet to its head? */
  private bodyOverlaps(e: Enemy, y: number, slack: number): boolean {
    const feet = this.groundAt(e.pos.x, e.pos.z);
    const head = Math.max(feet, e.pos.y) + (e.isBoss ? PROJECTILE.bossHeight : PROJECTILE.bodyHeight);
    return y >= feet - slack && y <= head + slack;
  }

  constructor(private readonly game: Game) {
    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
    this.palmGlow = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: CAST.colors.bolt, ...additive }));
    const tex = magicCircleTexture();
    this.palmCircle = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, color: CAST.colors.bolt, side: THREE.DoubleSide, ...additive }));
    this.feetCircle = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, color: 0xffd166, side: THREE.DoubleSide, ...additive }));
    this.feetCircle.rotation.x = -Math.PI / 2;
    for (const m of [this.palmGlow, this.palmCircle, this.feetCircle]) {
      m.visible = false;
      m.renderOrder = 5;
      game.scene.add(m);
    }
  }

  reset(): void {
    this.game.routeSkills.reset();
    for (const p of this.projectiles) p.mesh.removeFromParent();
    for (const p of this.particles) p.mesh.removeFromParent();
    for (const r of this.rings) {
      r.mesh.removeFromParent();
      r.mat.dispose();
    }
    for (const w of this.wisps) w.removeFromParent();
    this.projectiles.length = this.particles.length = this.rings.length = 0;
    this.wisps = [];
    this.fireCooldown = 0.3;
    for (const id of MOVE_ORDER) this.moveTimers[id] = 0;
    this.pending = [];
    this.zones = [];
    this.attackables.length = 0;
    this.holdFire = false;
    this.palm.left = 0;
    this.palmGlow.visible = this.palmCircle.visible = this.feetCircle.visible = false;
  }

  // ------------------------------------------------------------ bare-hand casting

  /**
   * Start a cast: plays a cast clip on Meshy's upper body and lights her palm in `color`.
   * `full` = Fireball or a rune activation (whole clip, gold circle underfoot); otherwise a quick basic bolt.
   * Returns the seconds until her hand is thrust out, which is when the spell should leave it.
   */
  castFrom(color: number, full: boolean, gesture?: string | string[], whole = false, aim: { x: number; z: number } | null = null): number {
    const player = this.game.player!;
    // aimed at something: her upper body turns to it while the cast plays, and a one-handed cast uses the nearer hand
    player.model.aimAt(aim);
    // standing still with the target well round to one side or behind: she steps round to face it
    if (aim) player.faceToward(aim.x, aim.z);
    const release = player.model.cast(!full, gesture, whole);
    const total = Math.max(release + 0.25, full ? 0.9 : 0.5);
    // The glow waits for the fingers: it lights only once the casting hand has opened.
    this.palm = { left: total, total, release, full, open: Math.min(release, player.model.castOpenAt) };
    (this.palmGlow.material as THREE.MeshBasicMaterial).color.setHex(color);
    (this.palmCircle.material as THREE.MeshBasicMaterial).color.setHex(color);
    return release;
  }

  /** The palm of her casting hand, pushed a little way out along where her chest faces (turned to cast, CAST.twist). */
  palmPoint(out: THREE.Vector3): THREE.Vector3 {
    const player = this.game.player!;
    player.model.handPosition(out);
    const yaw = player.model.castYaw;
    out.x += Math.sin(yaw) * CAST.palmForward;
    out.z += Math.cos(yaw) * CAST.palmForward;
    return out;
  }

  /** Glow colour for a route in use; plain gold-white when it is just the basic bolt. */
  castColor(route?: RouteId): number {
    return route ? CAST.colors[route] : CAST.colors.bolt;
  }

  private updatePalm(dt: number, time: number): void {
    const p = this.palm;
    if (p.left <= 0) {
      if (this.palmGlow.visible || this.feetCircle.visible) this.palmGlow.visible = this.palmCircle.visible = this.feetCircle.visible = false;
      return;
    }
    p.left -= dt;
    const player = this.game.player!;
    const t = p.total - p.left;
    // Builds up to the release, flares, then fades.
    if (t < p.open) {
      this.palmGlow.visible = this.palmCircle.visible = false;
      return;
    }
    const k = t < p.release ? 0.25 + 0.75 * ((t - p.open) / Math.max(1e-3, p.release - p.open)) : Math.max(0, 1 - (t - p.release) / (p.total - p.release));
    const at = this.palmPoint(this.hand);
    const yaw = player.model.castYaw;
    this.palmGlow.visible = this.palmCircle.visible = CAST.show.palm;
    this.palmGlow.position.copy(at);
    this.palmGlow.scale.setScalar(CAST.glowSize * (0.5 + k * 0.8) * (p.full ? 1.35 : 1));
    (this.palmGlow.material as THREE.MeshBasicMaterial).opacity = 0.35 + k * 0.55;
    this.palmCircle.position.copy(at);
    this.palmCircle.rotation.set(0, yaw, time * 3);
    this.palmCircle.scale.setScalar(CAST.circleSize * (0.6 + k * 0.7) * (p.full ? 1.4 : 1));
    (this.palmCircle.material as THREE.MeshBasicMaterial).opacity = k;
    this.feetCircle.visible = p.full && CAST.show.feet;
    if (p.full) {
      this.feetCircle.position.set(player.pos.x, player.pos.y + 0.09, player.pos.z);
      this.feetCircle.rotation.z = time * 0.9;
      this.feetCircle.scale.setScalar(CAST.feetCircleRadius * 2 * (0.75 + k * 0.25));
      (this.feetCircle.material as THREE.MeshBasicMaterial).opacity = 0.25 + k * 0.6;
    }
  }

  /** Hold the gold circle under her feet and the glow in her palm for a channel (rune activation). */
  holdCast(seconds: number): void {
    const release = this.castFrom(CAST.colors.bolt, true, MESHY.gestures.rune);
    this.palm.total = this.palm.left = Math.max(seconds, release + 0.3);
    this.palm.release = Math.max(release, seconds * 0.8);
  }

  cancelCast(): void {
    this.palm.left = Math.min(this.palm.left, 0.12);
  }

  // ------------------------------------------------------------ stats used by HUD + cards

  moveCooldown(id: MoveId, level = this.game.player!.moves[id]): number {
    const m = MOVES[id];
    return m.cooldown ? Math.max(0.6, m.cooldown + (Math.max(1, level) - 1) * m.cooldownPerLevel) : 0;
  }

  moveDamage(id: MoveId, level = this.game.player!.moves[id]): number {
    const p = this.game.player!;
    return MOVES[id].damagePerLevel * level * (1 + p.level * MOVE_LEVEL_SCALING) * p.skillDamageMult;
  }

  /** 0..1 of the cooldown remaining (1 = just fired). */
  moveCooldownFraction(id: MoveId): number {
    const cd = this.moveCooldown(id);
    return cd > 0 ? THREE.MathUtils.clamp(this.moveTimers[id] / cd, 0, 1) : 0;
  }

  basicCooldownFraction(): number {
    return THREE.MathUtils.clamp(this.fireCooldown / this.basicInterval(), 0, 1);
  }

  /**
   * Seconds between her first attacks: Fire Bolt's fire rate, or in Chapter 1 her route's starting skill's cooldown,
   * quickened as Rapid Bond quickens the bolt (by her fire rate against where it starts).
   */
  basicInterval(): number {
    const player = this.game.player!;
    const path = this.game.path;
    if (!path) return player.fireRate;
    const s = PATHS[path].starter;
    return Math.max(0.5, s.cooldown - s.cdStep * (this.game.routeSkills.starterLevel - 1)) * (player.fireRate / player.def.fireRate);
  }

  /** She has just taken her route's flame (RouteChoice): its starting skill is ready at once. */
  onPathTaken(): void {
    this.fireCooldown = Math.min(this.fireCooldown, 0.6);
  }

  /** Call when a move is learned or levelled. */
  onMoveLearned(id: MoveId): void {
    if (id === 'orbit') this.rebuildWisps();
    else this.moveTimers[id] = 0.4;
  }

  // ------------------------------------------------------------ frame

  update(dt: number, time: number): void {
    const player = this.game.player!;

    this.beamTimer = Math.max(0, this.beamTimer - dt);
    this.updateBeams(dt);
    // Basic attack: fires on its own at the nearest enemy.
    this.fireCooldown -= dt;
    if (this.fireCooldown <= 0 && !this.holdFire && this.autoAttack) {
      this.fireCooldown = this.fireBasic() ? this.basicInterval() : 0.05;
    }

    // Learned moves fire on cooldown.
    for (const id of MOVE_ORDER) {
      if (!player.moves[id] || !MOVES[id].cooldown) continue;
      this.moveTimers[id] -= dt;
      // Fireball is thrown by hand (key 3): its timer still counts down, but nothing casts it for her.
      if (id === 'fireball') continue;
      // A move with nothing to hit waits and retries instead of wasting its cooldown.
      if (this.moveTimers[id] <= 0 && !this.holdFire && this.autoAttack) this.moveTimers[id] = this.cast(id) ? this.moveCooldown(id) : 0.2;
    }
    if (player.moves.orbit) this.updateWisps(time);
    // Chapter 1: her route's skills, on their cooldowns
    this.game.routeSkills.update(dt);

    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.t -= dt;
      if (p.t <= 0) {
        this.pending.splice(i, 1);
        p.run();
      }
    }
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.life -= dt;
      z.tick -= dt;
      if (z.tick <= 0) {
        z.tick += MIST.tick;
        this.damageArea(z.at, z.radius, z.damage, z.slow ?? 0, z.fire ?? false);
      }
      if (z.life <= 0) this.zones.splice(i, 1);
    }

    // Burning Mark: marked enemies keep taking fire damage for a few seconds.
    if (player.moves.burn) {
      const perTick = this.moveDamage('burn') * BURN.tick;
      for (const e of [...this.game.enemies.list]) {
        if (e.burn <= 0) continue;
        e.burn -= dt;
        e.burnTick -= dt;
        if (e.burnTick <= 0) {
          e.burnTick += BURN.tick;
          this.burst(this.tmp.copy(e.pos), 0xff7a2e, 3, 2.5);
          this.damageEnemy(e, perTick, { chargesUlt: false });
        }
      }
    }

    this.updateProjectiles(dt);
    this.updateEffects(dt);
    this.updatePalm(dt, time);
  }

  /** Effects keep animating through cutscenes and channels, when nothing fires. */
  updateFxOnly(dt: number, time: number): void {
    this.updateEffects(dt);
    this.updatePalm(dt, time);
  }

  // ------------------------------------------------------------ basic attack

  /**
   * Basic bolt: cast bare-handed at the nearest enemy (or at a breakable wall when nothing else is near). In Chapter
   * 1 it is her route's starting skill instead (releaseStarter), and nothing at all before she takes a flame.
   */
  private fireBasic(): boolean {
    const player = this.game.player!;
    const path = this.game.path;
    if (this.game.mode === 'chapter1' && !path) return false;
    const reach = path ? Math.min(BASIC_ATTACK.maxRange, this.game.castFx.range(PATHS[path].starter.element)) : BASIC_ATTACK.maxRange;
    const enemy = this.game.enemies.nearest(player.pos, reach);
    let aim: { x: number; z: number } | null = enemy ? enemy.pos : null;
    if (!aim) {
      for (const a of this.attackables) {
        if (a.alive && Math.hypot(a.x - player.pos.x, a.z - player.pos.z) < a.range) aim = a;
      }
    }
    if (!aim) return false;
    const target = aim;
    // Standing still, she turns to face what she is shooting; on the run she keeps her heading and turns her upper
    // body to it instead (CAST.twist), casting with the nearer hand.
    if (!player.moving) player.facing = Math.atan2(target.x - player.pos.x, target.z - player.pos.z);
    // A skill's full gesture is not cut short by a bolt: the bolt still leaves, from the hand as it is.
    const color = path ? new THREE.Color(PATHS[path].color).getHex() : this.castColor('fire');
    const release = player.model.castingFull ? 0.05 : this.castFrom(color, false, MESHY.gestures.bolt, false, target);
    if (path) {
      const wall = enemy ? null : (target as Attackable);
      this.after(release, () => this.releaseStarter(path, enemy, wall));
    } else this.after(release, () => this.releaseBolts(target));
    return true;
  }

  /**
   * Chapter 1: her route's starting skill (PATHS[path].starter), in Fire Bolt's place. The sandbox's skill leaves her
   * hand for the nearest enemy (and, one bolt each, the next nearest: the starter's own `bolts` plus Split Shot's
   * extra ones); where each lands, everything within its `splash` of where it was aimed takes the hit. It grows as
   * the bolt grew: its damage with her bolt damage (Power Fang, the bolt's own levels, evolutions), against where
   * the bolt starts. It is her route's magic: it breaks vine armour, and cracks the wall when that is what it is
   * aimed at.
   */
  private releaseStarter(path: PathId, enemy: Enemy | null, wall: Attackable | null): void {
    const player = this.game.player;
    if (!player || !player.alive) return;
    const s = PATHS[path].starter;
    const fx = this.game.castFx;
    const reach = Math.min(BASIC_ATTACK.maxRange, fx.range(s.element));
    // (its level, raised by its card as any route skill's: damage × level, and Lv 3's wider splash)
    const level = this.game.routeSkills.starterLevel;
    const damage = s.damage * level * (player.basicDamage / player.def.damage);
    const splash = s.splash * (level >= 3 ? s.lv3 : 1);
    const count = s.bolts + Math.max(0, player.projectiles - player.def.projectiles);
    const aims: THREE.Vector3[] = [];
    if (wall) aims.push(new THREE.Vector3(wall.x, 0, wall.z));
    else if (enemy && !enemy.dead) aims.push(enemy.pos.clone().setY(0));
    for (const e of this.game.enemies.nearestN(player.pos, count + 1)) {
      if (aims.length >= count) break;
      if (e === enemy || Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) > reach) continue;
      aims.push(e.pos.clone().setY(0));
    }
    // (fewer foes than bolts: the rest go round them again, so one foe takes them all)
    for (let i = 0, n = aims.length; aims.length < count && n > 0; i++) aims.push(aims[i % n].clone());
    aims.forEach((at, i) => {
      const fire = () => {
        const p = this.game.player;
        if (!p || !p.alive) return;
        const dx = at.x - p.pos.x;
        const dz = at.z - p.pos.z;
        const shot = fx.cast(s.element, p.pos, { x: dx, z: dz }, Math.max(Math.hypot(dx, dz), 1), this.groundAt(p.pos.x, p.pos.z));
        this.onLanding(shot as { phase?: string } | null, () => {
          this.damageArea(at, splash, damage, 0, true);
          if (wall && i === 0 && wall.alive) wall.onHit();
        });
      };
      if (i === 0) fire();
      else this.after(i * PLASMA.stagger, fire);
    });
  }

  /** The moment the bolt leaves her palm. */
  private releaseBolts(aim: { x: number; z: number }): void {
    const player = this.game.player;
    if (!player || !player.alive) return;
    const b = player.def.basic;
    const size = b.size * (1 + (player.basicLevel - 1) * BASIC_ATTACK.sizePerLevel);
    const from = this.palmPoint(new THREE.Vector3());
    // Aimed at the middle of the target, so the bolt pitches up a slope or down one instead of flying level.
    const dir = this.aimPoint(aim, this.tmp).sub(from);
    if (dir.lengthSq() < 0.01) dir.set(Math.sin(player.facing), 0, Math.cos(player.facing));
    dir.normalize();
    // What you see is a small fireball on each shot; the hit is still a bolt's (one enemy, no burst, not fire).
    for (let i = 0; i < player.projectiles; i++) {
      const spread = (i - (player.projectiles - 1) / 2) * BASIC_ATTACK.spread;
      const c = Math.cos(spread);
      const s = Math.sin(spread);
      const vel = new THREE.Vector3(dir.x * c - dir.z * s, dir.y, dir.x * s + dir.z * c).multiplyScalar(b.speed);
      const mesh = new THREE.Mesh(sphereGeo, glowMat(b.color));
      mesh.scale.setScalar(size);
      mesh.position.copy(from);
      mesh.visible = false;
      this.game.scene.add(mesh);
      const flame = this.game.castFx.fireball(BASIC_ATTACK.flameSize * (size / b.size));
      flame.moveTo(from, vel);
      this.projectiles.push({
        mesh,
        sprite: null,
        vel,
        fx: flame,
        damage: player.basicDamage,
        life: BASIC_ATTACK.life,
        // Matches the reference feel: a slime (body 0.65) is hit within 1.15 units.
        radius: size + (BASIC_ATTACK.hitRadius - 0.65 - player.def.basic.size),
        target: null,
        homing: false,
        pierce: player.pierce,
        struck: [],
        blast: 0,
        trail: 0,
      });
    }
    sfx.shoot();
  }

  /**
   * Direction for a spell with no target: along where she faces, pitched to follow the ground a few units
   * ahead, so it runs up a slope or down one rather than flying dead level.
   */
  private slopeAhead(from: THREE.Vector3, yaw: number, out: THREE.Vector3): THREE.Vector3 {
    const ax = from.x + Math.sin(yaw) * PROJECTILE.lookAhead;
    const az = from.z + Math.cos(yaw) * PROJECTILE.lookAhead;
    const rise = this.groundAt(ax, az) - this.groundAt(from.x, from.z);
    return out.set(Math.sin(yaw) * PROJECTILE.lookAhead, rise, Math.cos(yaw) * PROJECTILE.lookAhead).normalize();
  }

  /** Dev / verification: fire one basic bolt straight ahead with no target. Returns the projectile's live position. */
  debugShot(yaw: number): THREE.Vector3 {
    const player = this.game.player!;
    const b = player.def.basic;
    const from = this.palmPoint(new THREE.Vector3());
    const vel = this.slopeAhead(from, yaw, new THREE.Vector3()).multiplyScalar(b.speed);
    const mesh = new THREE.Mesh(sphereGeo, glowMat(b.color));
    mesh.scale.setScalar(b.size);
    mesh.position.copy(from);
    mesh.visible = false;
    this.game.scene.add(mesh);
    this.projectiles.push({ mesh, sprite: this.game.pixelFx.addBullet(mesh.position, vel, b.bullet.scale), vel, damage: player.basicDamage, life: BASIC_ATTACK.life, radius: b.size + 0.26, target: null, homing: false, pierce: 0, struck: [], blast: 0, trail: 0 });
    return mesh.position;
  }

  /**
   * Key 3: throw a Fireball now. Returns 'cast', or how many seconds of cooldown are left.
   * It needs no target — with nothing in reach it flies straight ahead.
   */
  castFireball(): 'cast' | number {
    const player = this.game.player;
    if (!player || !player.alive || this.game.pathKit) return 0;
    if (!player.moves.fireball) player.moves.fireball = 1;
    if (this.moveTimers.fireball > 0) return this.moveTimers.fireball;
    this.fireball();
    this.moveTimers.fireball = this.moveCooldown('fireball');
    return 'cast';
  }

  /**
   * Key 4: Torrent Beam (TORRENT_BEAM). Returns 'cast', or how many seconds of cooldown are left.
   * A full two-handed cast; as her hands part, a circle of fire runs out along the ground from her feet.
   */
  castTorrentBeam(): 'cast' | number {
    const player = this.game.player;
    if (!player || !player.alive) return 0;
    if (this.beamTimer > 0) return this.beamTimer;
    this.beamTimer = TORRENT_BEAM.cooldown;
    const aim = this.beamAim(player);
    const release = this.castFrom(this.castColor('water'), true, MESHY.gestures.ring, false, aim.target);
    this.after(release, () => {
      const p = this.game.player;
      if (!p || !p.alive) return;
      const way = this.beamAim(p).dir;
      const shot = this.game.castFx.cast('torrent', p.pos, { x: way.x, z: way.z }, this.game.castFx.range('torrent'), this.groundAt(p.pos.x, p.pos.z));
      if (!shot) return;
      const B = TORRENT_BEAM;
      const damage = (B.damage + B.damagePerLevel * (p.level - 1)) * p.skillDamageMult * B.tickShare;
      this.beams.push({ shot: shot as { phase?: string }, damage, from: new THREE.Vector3(), dir: way.clone(), fired: false, tick: 0 });
      sfx.pick();
    });
    return 'cast';
  }

  /**
   * The sandbox skill list (G): one of the sandbox's skills, cast from her toward the nearest enemy in its reach, else
   * straight ahead. Looks only, no damage (Torrent Beam's water still goes with her while it charges).
   */
  castSandboxSkill(element: ElementName): void {
    const p = this.game.player;
    if (!p || !p.alive) return;
    p.model.cast(true);
    if (element !== 'torrent') {
      this.elemental(element);
      return;
    }
    const way = this.beamAim(p).dir;
    const shot = this.game.castFx.cast('torrent', p.pos, { x: way.x, z: way.z }, this.game.castFx.range('torrent'), this.groundAt(p.pos.x, p.pos.z));
    if (shot) this.beams.push({ shot: shot as { phase?: string }, damage: 0, from: new THREE.Vector3(), dir: way.clone(), fired: false, tick: 0 });
  }

  /** Which way Torrent Beam goes from her: at the nearest enemy in its reach, else the way she faces. */
  private beamAim(p: { pos: THREE.Vector3; facing: number }): { dir: THREE.Vector3; target: THREE.Vector3 | null } {
    const t = this.game.enemies.nearest(p.pos, this.game.castFx.range('torrent'));
    const dir = t ? new THREE.Vector3(t.pos.x - p.pos.x, 0, t.pos.z - p.pos.z) : new THREE.Vector3(Math.sin(p.facing), 0, Math.cos(p.facing));
    if (dir.lengthSq() < 1e-6) dir.set(Math.sin(p.facing), 0, Math.cos(p.facing));
    return { dir: dir.normalize(), target: t ? t.pos.clone().setY(0) : null };
  }

  /**
   * Torrent Beams: while one charges its water goes with her, turned to her aim; when it fires it stays, and every
   * TORRENT_BEAM.tick everything near its line takes its damage, until it stops.
   */
  private updateBeams(dt: number): void {
    const p = this.game.player;
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      const phase = b.shot.phase;
      if (b.shot.isActive === false || phase === 'fade' || phase === 'done' || phase === 'idle') {
        this.beams.splice(i, 1);
        continue;
      }
      if (phase === 'travel') {
        if (p && p.alive) {
          b.dir.copy(this.beamAim(p).dir);
          this.game.castFx.steer(b.shot, p.pos, b.dir);
          b.from.set(p.pos.x + b.dir.x * 0.6, 0, p.pos.z + b.dir.z * 0.6);
        }
        continue;
      }
      // firing ('impact')
      if (!b.fired) {
        b.fired = true;
        b.tick = 0;
      }
      b.tick -= dt;
      // (looks only: the sandbox skill list's)
      if (b.tick > 0 || b.damage <= 0) continue;
      b.tick += TORRENT_BEAM.tick;
      const B = TORRENT_BEAM;
      for (const e of [...this.game.enemies.list]) {
        const rx = e.pos.x - b.from.x;
        const rz = e.pos.z - b.from.z;
        const along = rx * b.dir.x + rz * b.dir.z;
        if (along < 0 || along > B.length) continue;
        const across = Math.abs(rx * b.dir.z - rz * b.dir.x);
        if (across < B.halfWidth + e.bodyRadius * 0.5) this.damageEnemy(e, b.damage, { canCrit: true, fire: true });
      }
    }
  }

  /**
   * Fire Ring's look, now a monster skill (the monster skill list, H): its ring of fire round `at`, as it ran out
   * round her. Looks only, no damage.
   */
  fireRingLook(at: THREE.Vector3): void {
    this.game.castFx.fireRing(new THREE.Vector3(at.x, this.groundAt(at.x, at.z) + 0.05, at.z), FIRE_RING.radius);
    this.game.rig.addShake(0.12);
    sfx.shockwave();
  }

  /**
   * Skill test: cast a level-up move now, whatever its cooldown, learning it at Lv.1 if she does not have it.
   * Orbit Wisps and Burning Mark are not cast — they switch on and off. Returns a line saying what happened.
   */
  testMove(id: MoveId): string {
    const p = this.game.player;
    if (!p || !p.alive) return '';
    const m = MOVES[id];
    if (id === 'orbit' || !m.cooldown) {
      p.moves[id] = p.moves[id] ? 0 : Math.max(1, this.testLevel);
      this.onMoveLearned(id);
      return `${m.name} ${p.moves[id] ? `on (Lv.${p.moves[id]})` : 'off'}`;
    }
    if (!p.moves[id]) p.moves[id] = Math.max(1, this.testLevel);
    const ok = this.cast(id);
    this.moveTimers[id] = ok ? this.moveCooldown(id) : 0.2;
    return ok ? `${m.name} Lv.${p.moves[id]}` : `${m.name} — nothing in range (P brings enemies)`;
  }

  /** Skill test: set every move she has (and those tried from now on) to the next level, 1 → 2 → 3 → 1. */
  cycleTestLevel(): number {
    const p = this.game.player;
    this.testLevel = (this.testLevel % 3) + 1;
    if (p) {
      for (const id of MOVE_ORDER) if (p.moves[id]) p.moves[id] = Math.min(this.testLevel, MOVES[id].maxLevel);
      this.rebuildWisps();
    }
    return this.testLevel;
  }
  private testLevel = 1;

  /** 0..1 of Torrent Beam's cooldown remaining, and the seconds left. */
  beamCooldown(): { fraction: number; seconds: number } {
    return { fraction: THREE.MathUtils.clamp(this.beamTimer / TORRENT_BEAM.cooldown, 0, 1), seconds: Math.max(0, this.beamTimer) };
  }

  /**
   * Fireball, by level (FIREBALL.levels): 1 a small ball thrown straight, 2 a large one with a wide burst,
   * 3 Cinder Fall — a burning rock that craters where it lands.
   */
  private fireball(): boolean {
    const player = this.game.player!;
    // Thornmaw first — its shell is what Fireball is for — otherwise whatever is nearest.
    const boss = this.game.enemies.boss;
    const target = boss && Math.hypot(boss.pos.x - player.pos.x, boss.pos.z - player.pos.z) < FIREBALL.range ? boss : this.game.enemies.nearest(player.pos, FIREBALL.range);
    if (target && !player.moving) player.facing = Math.atan2(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
    const level = Math.min(FIREBALL.levels.length, Math.max(1, player.moves.fireball));
    const form = FIREBALL.levels[level - 1];
    const damage = this.moveDamage('fireball');
    // Levels 1 and 2 are thrown one-handed like a bolt; Cinder Fall is a full two-handed cast.
    const release = this.castFrom(this.castColor('fire'), form.meteor, form.meteor ? MESHY.gestures.cinder : MESHY.gestures.fireball, false, target ? target.pos : null);
    this.after(release, () => {
      const p = this.game.player;
      if (!p || !p.alive) return;
      const from = this.palmPoint(new THREE.Vector3());
      const aim = !target || target.dead ? this.game.enemies.nearest(p.pos, FIREBALL.range) : target;
      const dir = aim ? this.aimPoint(aim.pos, this.tmp).sub(from) : this.slopeAhead(from, p.facing, this.tmp);
      dir.normalize();
      const mesh = new THREE.Mesh(sphereGeo, glowMat(CAST.colors.fire));
      mesh.scale.setScalar(FIREBALL.size * form.size);
      mesh.position.copy(from);
      // Levels 1 and 2 are the ball itself, flying straight; at level 3 the burning rock of Cinder Fall is what is seen.
      mesh.visible = false;
      this.game.scene.add(mesh);
      const flame = form.meteor ? null : this.game.castFx.fireball(form.size);
      flame?.moveTo(from, dir);
      if (form.meteor) this.elemental('meteor', aim ? aim.pos : null);
      this.projectiles.push({
        mesh,
        sprite: null,
        vel: dir.clone().multiplyScalar(FIREBALL.speed * form.speed),
        damage,
        life: FIREBALL.life,
        radius: FIREBALL.hitRadius * form.size,
        target: null,
        homing: false,
        pierce: 0,
        struck: [],
        blast: form.blast,
        trail: 0,
        fx: flame,
      });
      sfx.shockwave();
    });
    return true;
  }

  // ------------------------------------------------------------ moves

  /** Fire a cooldown move. Returns false when there was nothing in range. */
  /** Which elemental effect a cooldown move is shown with (the rest keep their own). */
  private static readonly MOVE_FX: Partial<Record<MoveId, ElementName>> = { frost: 'ice', thunder: 'snare' };

  /** Where the move castMove just cast is aimed (spike, star fall, toxic pool, thunder), for her turn to cast it. */
  private moveAim: { x: number; z: number } | null = null;

  private cast(id: MoveId): boolean {
    this.moveAim = null;
    const ok = this.castMove(id);
    // Each level-up move has its own gesture (Fireball plays its own inside castMove).
    if (ok && id !== 'fireball' && MESHY.gestures[id]) this.castFrom(this.castColor(MOVES[id].route), true, MESHY.gestures[id], false, this.moveAim);
    const element = Combat.MOVE_FX[id];
    if (ok && element) this.elemental(element);
    return ok;
  }

  /**
   * Play one of the elemental casting effects (src/vfx/elemental) from Meshy toward a point — the given one, else
   * the nearest enemy in that effect's reach, else straight ahead.
   */
  /** Test keys (1-6, then 7 8 9 0 - =): play one of the twelve effects from Meshy, toward the nearest enemy or straight ahead. Looks only, no damage. */
  testEffect(index: number): ElementName | null {
    const element = ELEMENTS[index];
    if (!element || !this.game.player) return null;
    this.game.player.model.cast(!['beam', 'snare', 'glacier', 'rain', 'wall', 'vortex', 'sigil', 'stormSigil', 'tideRune'].includes(element));
    this.elemental(element);
    return element;
  }

  private elemental(element: ElementName, to?: { x: number; z: number } | null): void {
    const p = this.game.player;
    if (!p) return;
    const fx = this.game.castFx;
    const reach = fx.range(element);
    const target = to ?? this.game.enemies.nearest(p.pos, reach)?.pos ?? null;
    const dx = target ? target.x - p.pos.x : Math.sin(p.facing);
    const dz = target ? target.z - p.pos.z : Math.cos(p.facing);
    const distance = target ? Math.min(Math.max(Math.hypot(dx, dz), 3), reach) : reach * 0.7;
    fx.cast(element, p.pos, { x: dx, z: dz }, distance, this.groundAt(p.pos.x, p.pos.z));
  }

  private castMove(id: MoveId): boolean {
    const player = this.game.player!;
    const enemies = this.game.enemies;
    const fx = this.game.pixelFx;
    const level = player.moves[id];
    const dmg = this.moveDamage(id);
    switch (id) {
      case 'fireball':
        return this.fireball();
      case 'venom':
        return this.venomShot();
      case 'plasma':
        return this.plasmaBolts();
      case 'waterShield':
        return this.waterShield();
      case 'frost': {
        const radius = FROST.radius + level * FROST.radiusPerLevel;
        if (!enemies.nearest(player.pos, radius)) return false;
        const at = player.pos.clone();
        fx.spawn('frost', at);
        this.after(FROST.hitDelay, () => this.damageArea(at, radius, dmg, FROST.slowSeconds));
        sfx.seeker();
        return true;
      }
      case 'necroVortex':
        return this.necroVortex();
      case 'bloom':
        player.heal(dmg);
        fx.spawn('bloom', player.pos, { follow: player.pos });
        sfx.pick();
        return true;
      case 'frostRune':
        return this.deathfrostRune();
      case 'thunder': {
        // The toughest enemy in range: bosses first, then whatever has the most HP left.
        let target: Enemy | null = null;
        for (const e of enemies.list) {
          if (Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) > THUNDER.range || !enemies.aimable(e, player.pos)) continue;
          if (!target || (e.isBoss && !target.isBoss) || (e.isBoss === target.isBoss && e.hp > target.hp)) target = e;
        }
        if (!target) return false;
        const at = target.pos.clone().setY(0);
        this.moveAim = at;
        fx.spawn('thunder', at);
        this.after(THUNDER.hitDelay, () => {
          this.damageArea(at, THUNDER.radius, dmg);
          this.game.rig.addShake(0.3);
          sfx.ultimate();
        });
        return true;
      }
      default:
        return false;
    }
  }

  after(seconds: number, run: () => void): void {
    this.pending.push({ t: seconds, run });
  }

  /** Damage (and optionally slow) every enemy within `radius` of a point. */
  damageArea(at: THREE.Vector3, radius: number, damage: number, slow = 0, fire = false): void {
    for (const e of [...this.game.enemies.list]) {
      if (Math.hypot(e.pos.x - at.x, e.pos.z - at.z) < radius + e.bodyRadius * 0.5) {
        if (slow) e.slow = slow;
        this.damageEnemy(e, damage, { canCrit: true, fire });
      }
    }
  }

  /**
   * Venom Shot: the sandbox's ability (src/vfx/elemental, `venom`) flies from her hand to the nearest enemy in its
   * reach; when it hits, everything within VENOM.splash of where it was aimed takes the damage. False with nobody in
   * reach (the move waits).
   */
  private venomShot(): boolean {
    const player = this.game.player!;
    const fx = this.game.castFx;
    const target = this.game.enemies.nearest(player.pos, fx.range('venom'));
    if (!target) return false;
    const at = target.pos.clone().setY(0);
    this.moveAim = at;
    const dx = at.x - player.pos.x;
    const dz = at.z - player.pos.z;
    const shot = fx.cast('venom', player.pos, { x: dx, z: dz }, Math.max(Math.hypot(dx, dz), 1), this.groundAt(player.pos.x, player.pos.z));
    const dmg = this.moveDamage('venom');
    this.onLanding(shot as { phase?: string } | null, () => this.damageArea(at, VENOM.splash, dmg, 0, true));
    sfx.seeker();
    return true;
  }

  /** Run `run` when a sandbox ability's travel ends (its hit), checking each frame; at once if there is none. */
  onLanding(shot: { phase?: string } | null, run: () => void, limit = 4): void {
    if (!shot || shot.phase !== 'travel' || limit <= 0) run();
    else this.after(1 / 120, () => this.onLanding(shot, run, limit - 1 / 60));
  }

  /**
   * Flare Shockwave's look, now a monster skill (the monster skill list, H): its ring and shockwave round `at`, and
   * Voltaic Snare's lightning from there toward `toward`, as it was shown when it was hers. Looks only, no damage.
   */
  flareShockwaveLook(at: THREE.Vector3, toward: THREE.Vector3): void {
    const ground = at.clone().setY(this.groundAt(at.x, at.z));
    this.ring(ground, FLARE.radius, 0xff8a3d, 0.35);
    this.game.pixelFx.spawn('shockwave', ground);
    sfx.shockwave();
    const fx = this.game.castFx;
    const dx = toward.x - at.x;
    const dz = toward.z - at.z;
    fx.cast('snare', at, { x: dx, z: dz }, Math.min(Math.max(Math.hypot(dx, dz), 3), fx.range('snare')), ground.y);
  }

  /**
   * Plasma Bolt: the sandbox's ability (src/vfx/elemental, `plasma`), one bolt at each of the PLASMA.boltsBase + level
   * nearest enemies in its reach, PLASMA.stagger seconds apart; where each hits, everything within PLASMA.hitRadius of
   * where it was aimed takes the damage. False with nobody in reach (the move waits).
   */
  private plasmaBolts(): boolean {
    const player = this.game.player!;
    const fx = this.game.castFx;
    const reach = fx.range('plasma');
    const targets = this.game.enemies
      .nearestN(player.pos, PLASMA.boltsBase + player.moves.plasma)
      .filter((t) => Math.hypot(t.pos.x - player.pos.x, t.pos.z - player.pos.z) <= reach);
    if (!targets.length) return false;
    this.moveAim = targets[0].pos.clone().setY(0);
    const dmg = this.moveDamage('plasma');
    targets.forEach((t, i) => {
      const fire = () => {
        const p = this.game.player;
        if (!p) return;
        // aimed where its enemy is as it leaves (the rest leave a moment after the first)
        const at = t.pos.clone().setY(0);
        const dx = at.x - p.pos.x;
        const dz = at.z - p.pos.z;
        const shot = fx.cast('plasma', p.pos, { x: dx, z: dz }, Math.max(Math.hypot(dx, dz), 1), this.groundAt(p.pos.x, p.pos.z));
        this.onLanding(shot as { phase?: string } | null, () => this.damageArea(at, PLASMA.hitRadius, dmg));
        sfx.seeker();
      };
      if (i === 0) fire();
      else this.after(i * PLASMA.stagger, fire);
    });
    return true;
  }

  /**
   * Water Shield: the sandbox's ability (src/vfx/elemental, `shield`, a self cast that follows her), raised when a
   * monster is within WATER_SHIELD.threat and none stands; while it stands it soaks up the move's damage (Player.ward).
   * False otherwise (the move waits).
   */
  private waterShield(): boolean {
    const player = this.game.player!;
    if (player.wardTime > 0 || !this.game.enemies.nearest(player.pos, WATER_SHIELD.threat)) return false;
    const fx = this.game.castFx;
    fx.cast('shield', player.pos, { x: Math.sin(player.facing), z: Math.cos(player.facing) }, 0, this.groundAt(player.pos.x, player.pos.z));
    player.ward = this.moveDamage('waterShield');
    player.wardTime = WATER_SHIELD.seconds;
    sfx.pick();
    return true;
  }

  /**
   * Necro Vortex: the sandbox's ability (src/vfx/elemental, `vortex`), a whirlpool under the nearest enemy within its
   * reach; while it turns, a zone ticking as Toxic Pool's does damages everything inside (NECRO_VORTEX). False with
   * nobody in reach (the move waits).
   */
  private necroVortex(): boolean {
    const player = this.game.player!;
    const fx = this.game.castFx;
    const reach = fx.range('necroVortex');
    const t = this.game.enemies.nearest(player.pos, reach);
    if (!t) return false;
    const at = t.pos.clone().setY(0);
    this.moveAim = at;
    const dx = at.x - player.pos.x;
    const dz = at.z - player.pos.z;
    fx.cast('necroVortex', player.pos, { x: dx, z: dz }, Math.min(Math.max(Math.hypot(dx, dz), 0.5), reach), this.groundAt(player.pos.x, player.pos.z));
    const V = NECRO_VORTEX;
    this.zones.push({ at, radius: V.radius, life: V.openAt + V.seconds, tick: V.openAt, damage: this.moveDamage('necroVortex') * V.tickShare });
    sfx.seeker();
    return true;
  }

  /**
   * Deathfrost Rune: the sandbox's ability (src/vfx/elemental, `frostrune`), its runes under the nearest enemy within
   * its reach; from the burst, a zone that hurts and slows what stands in the frozen circle (DEATHFROST). False with
   * nobody in reach (the move waits).
   */
  private deathfrostRune(): boolean {
    const player = this.game.player!;
    const fx = this.game.castFx;
    const reach = fx.range('frostrune');
    const t = this.game.enemies.nearest(player.pos, reach);
    if (!t) return false;
    const at = t.pos.clone().setY(0);
    this.moveAim = at;
    const dx = at.x - player.pos.x;
    const dz = at.z - player.pos.z;
    fx.cast('frostrune', player.pos, { x: dx, z: dz }, Math.min(Math.max(Math.hypot(dx, dz), 0.5), reach), this.groundAt(player.pos.x, player.pos.z));
    const D = DEATHFROST;
    this.zones.push({ at, radius: D.radius, life: D.burstAt + D.seconds, tick: D.burstAt, damage: this.moveDamage('frostRune'), slow: D.slow });
    sfx.seeker();
    return true;
  }

  /**
   * Toxic Pool's look, now a monster skill (the monster skill list, H): its bubbling pool opens under `toward` (her),
   * as it opened under the monsters. Looks only, no damage.
   */
  toxicPoolLook(toward: THREE.Vector3): void {
    this.game.pixelFx.spawn('mist', toward.clone().setY(this.groundAt(toward.x, toward.z)), { life: MIST.duration });
  }

  /**
   * Star Fall's look, now a monster skill (the monster skill list, H): its stars rain on `toward` (her), with Cinder
   * Fall's meteor from `at`, as it was shown when it was hers. Looks only, no damage.
   */
  starFallLook(at: THREE.Vector3, toward: THREE.Vector3): void {
    this.game.pixelFx.spawn('starfall', toward.clone().setY(this.groundAt(toward.x, toward.z)));
    sfx.seeker();
    const fx = this.game.castFx;
    const dx = toward.x - at.x;
    const dz = toward.z - at.z;
    fx.cast('meteor', at, { x: dx, z: dz }, Math.min(Math.max(Math.hypot(dx, dz), 3), fx.range('meteor')), this.groundAt(at.x, at.z));
  }

  /**
   * Earth Spike's look, now a monster skill (the monster skill list, H): its spike rams up under `toward` (her), and
   * Glacial Crown's ice from `at` toward her, as it was shown when it was hers. Looks only, no damage.
   */
  earthSpikeLook(at: THREE.Vector3, toward: THREE.Vector3): void {
    this.game.pixelFx.spawn('spike', toward.clone().setY(this.groundAt(toward.x, toward.z)));
    this.after(SPIKE.hitDelay, () => this.game.rig.addShake(0.15));
    sfx.shockwave();
    const fx = this.game.castFx;
    const dx = toward.x - at.x;
    const dz = toward.z - at.z;
    fx.cast('glacier', at, { x: dx, z: dz }, Math.min(Math.max(Math.hypot(dx, dz), 3), fx.range('glacier')), this.groundAt(at.x, at.z));
  }

  /**
   * Seeker Sparks' look, now a monster skill (the monster skill list, H): its sparks leap out of `at` in a fan and
   * curve onto `toward` (her), as they did out of her onto the monsters. Looks only, no damage.
   */
  seekerSparksLook(at: THREE.Vector3, toward: THREE.Vector3, count = 3): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const mesh = new THREE.Mesh(sparkGeo, glowMat(0x7dd3fc));
      mesh.scale.setScalar(0.28);
      mesh.position.set(at.x, this.groundAt(at.x, at.z) + 1.4, at.z);
      this.game.scene.add(mesh);
      this.projectiles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(SEEKER.speed * 0.6),
        damage: 0,
        life: SEEKER.life,
        radius: SEEKER.hitRadius,
        target: null,
        homing: true,
        sprite: null,
        pierce: 0,
        struck: [],
        blast: 0,
        trail: 0,
        toward,
      });
    }
    sfx.seeker();
  }

  // ------------------------------------------------------------ her retired moves, as monster skills (H)
  // (Chapter 1 gave her the five routes; these are the moves she had before, cast by a monster, looks only)

  /** Fireball, looks only: the old fireball flies from `at` (the monster) to her and goes out there. */
  fireballLook(at: THREE.Vector3, toward: THREE.Vector3): void {
    const from = new THREE.Vector3(at.x, this.groundAt(at.x, at.z) + 1.4, at.z);
    const dir = this.aimPoint(toward, this.tmp).sub(from).normalize();
    const mesh = new THREE.Mesh(sphereGeo, glowMat(CAST.colors.fire));
    mesh.scale.setScalar(FIREBALL.size);
    mesh.position.copy(from);
    mesh.visible = false;
    this.game.scene.add(mesh);
    const flame = this.game.castFx.fireball(1);
    flame.moveTo(from, dir);
    this.projectiles.push({ mesh, sprite: null, vel: dir.clone().multiplyScalar(SEEKER.speed), damage: 0, life: FIREBALL.life, radius: 1, target: null, homing: true, pierce: 0, struck: [], blast: 0, trail: 0, fx: flame, toward });
    sfx.shockwave();
  }

  /** Burning Mark, looks only: she burns for its seconds, little bursts of fire on her as a marked enemy did. */
  burningMarkLook(): void {
    for (let t = 0; t < BURN.seconds; t += BURN.tick) {
      this.after(t, () => {
        const p = this.game.player;
        if (p) this.burst(this.tmp.copy(p.pos), 0xff7a2e, 3, 2.5);
      });
    }
  }

  /** Frost Pop, looks only: its cold burst round `at` (the monster). */
  frostPopLook(at: THREE.Vector3): void {
    this.game.pixelFx.spawn('frost', at.clone().setY(this.groundAt(at.x, at.z)));
    sfx.seeker();
  }

  /** Thunder Strike, looks only: the bolt slams down where she stands. */
  thunderStrikeLook(at: THREE.Vector3): void {
    const where = at.clone().setY(0);
    this.game.pixelFx.spawn('thunder', where);
    this.after(THUNDER.hitDelay, () => {
      this.game.rig.addShake(0.3);
      sfx.ultimate();
    });
  }

  /** Mending Ring, looks only: its ring of green light on the monster, following it. */
  mendingRingLook(on: THREE.Vector3): void {
    this.game.pixelFx.spawn('bloom', on, { follow: on });
    sfx.pick();
  }

  /** Orbit Wisps, looks only: the old wisps circle the monster for a few seconds. */
  orbitWispsLook(on: THREE.Vector3, seconds = 6): void {
    const wisps: THREE.Mesh[] = [];
    for (let i = 0; i < ORBIT.wispsBase + 2; i++) {
      const m = new THREE.Mesh(sphereGeo, wispMat);
      m.scale.setScalar(0.3);
      this.game.scene.add(m);
      wisps.push(m);
    }
    let t = 0;
    const step = () => {
      t += 1 / 60;
      wisps.forEach((w, i) => {
        const a = t * ORBIT.spinSpeed + (i * Math.PI * 2) / wisps.length;
        w.position.set(on.x + Math.cos(a) * ORBIT.orbitRadius, this.groundAt(on.x, on.z) + 1.0 + Math.sin(t * 5 + i) * 0.15, on.z + Math.sin(a) * ORBIT.orbitRadius);
      });
      if (t < seconds) this.after(1 / 60, step);
      else for (const w of wisps) w.removeFromParent();
    };
    step();
  }

  rebuildWisps(): void {
    for (const w of this.wisps) w.removeFromParent();
    this.wisps = [];
    const level = this.game.player?.moves.orbit ?? 0;
    if (!level) return;
    for (let i = 0; i < ORBIT.wispsBase + level; i++) {
      const m = new THREE.Mesh(sphereGeo, wispMat);
      m.scale.setScalar(0.3);
      m.castShadow = true;
      this.game.scene.add(m);
      this.wisps.push(m);
    }
  }

  private updateWisps(time: number): void {
    const player = this.game.player!;
    const n = this.wisps.length;
    const dmg = this.moveDamage('orbit');
    for (let i = 0; i < n; i++) {
      const a = time * ORBIT.spinSpeed + (i * Math.PI * 2) / n;
      const w = this.wisps[i];
      w.position.set(player.pos.x + Math.cos(a) * ORBIT.orbitRadius, 1.0 + Math.sin(time * 5 + i) * 0.15, player.pos.z + Math.sin(a) * ORBIT.orbitRadius);
      for (const e of [...this.game.enemies.list]) {
        if (e.orbitCooldown > 0) continue;
        if (Math.hypot(w.position.x - e.pos.x, w.position.z - e.pos.z) < ORBIT.hitRadius + e.bodyRadius * 0.4) {
          e.orbitCooldown = ORBIT.hitCooldown;
          if (this.damageEnemy(e, dmg, { canCrit: true })) this.game.pixelFx.spawn('crit', e.pos);
        }
      }
    }
  }

  // ------------------------------------------------------------ ultimate

  /** R / Ultimate button. Returns false if not charged. */
  ultimate(): boolean {
    const player = this.game.player;
    if (!player || !player.ultReady) return false;
    player.ult = 0;
    // Chapter 1, a route taken: the route's own Ultimate (RouteSkills, PATH_ULTS)
    if (this.game.path) {
      this.game.routeSkills.ultimate();
      return true;
    }
    const radius = player.ultRadius;
    const dmg = player.ultDamage;
    // Inferno Burst once the Fire route is hers; before that, a plain burst of gold magic.
    const fire = this.game.fireUnlocked;
    this.castFrom(this.castColor(fire ? 'fire' : undefined), true, MESHY.gestures.ultimate);
    this.elemental('beam');
    this.ring(player.pos, radius, fire ? 0xff6a2a : 0xffd166, 0.5);
    this.ring(player.pos, radius * 0.6, fire ? 0xffc27a : 0xfff3b0, 0.35);
    this.game.pixelFx.spawn(fire ? 'shockwave' : 'ultimate', player.pos);
    this.game.rig.addShake(0.45);
    sfx.ultimate();
    for (const e of [...this.game.enemies.list]) {
      if (Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < radius + e.bodyRadius * 0.5) {
        this.damageEnemy(e, dmg, { chargesUlt: false, fire });
      }
    }
    return true;
  }

  // ------------------------------------------------------------ damage

  /** Returns true when the hit was a crit (callers pick the matching pixel effect). */
  damageEnemy(e: Enemy, amount: number, opts: DamageOptions = {}): boolean {
    if (e.dead || e.spawnIn > 0) return false;
    const player = this.game.player!;
    this.game.enemies.wake(e);
    if (e.shell > 0) {
      // Vine armour: nothing but fire gets through, and the hit that breaks it is spent on the breaking.
      if (opts.fire) {
        e.shell--;
        e.model.pulseHit();
        this.game.onShellHit(e);
      } else {
        this.game.onShellBlocked(e);
      }
      return false;
    }
    if (opts.fire && player.moves.burn) {
      if (e.burn <= 0) e.burnTick = BURN.tick;
      e.burn = BURN.seconds;
    }
    const crit = !!opts.canCrit && player.crit > 0 && Math.random() < player.crit;
    const dmg = crit ? amount * DEFENSE.critMultiplier : amount;
    e.hp -= dmg;
    e.model.pulseHit();
    if (opts.chargesUlt !== false) player.chargeUlt(ULTIMATE.perHit);
    // (the practice target never dies: its health fills again)
    if (e.hp <= 0 && e.still) e.hp += e.maxHp;
    if (e.hp <= 0) this.game.onEnemyKilled(e);
    else sfx.hit();
    return crit;
  }

  // ------------------------------------------------------------ projectiles

  private updateProjectiles(dt: number): void {
    const enemies = this.game.enemies;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.homing) {
        if (!p.toward && (!p.target || p.target.dead)) p.target = enemies.nearest(p.mesh.position, 40);
        const steer = p.toward ?? p.target?.pos;
        if (steer) {
          const desired = this.aimPoint(steer, this.tmp2).sub(p.mesh.position).normalize().multiplyScalar(SEEKER.speed);
          p.vel.lerp(desired, 1 - Math.exp(-SEEKER.turnRate * dt));
        }
        p.mesh.rotation.y += dt * 12;
      }
      p.mesh.position.addScaledVector(p.vel, dt);
      // A Fireball's flame follows it; without one (Cinder Fall) it leaves the old ember trail.
      p.fx?.moveTo(p.mesh.position, p.vel);
      if (p.blast && !p.fx) {
        p.trail -= dt;
        if (p.trail <= 0) {
          p.trail = 0.035;
          this.ember(p.mesh.position);
        }
      }

      let hit = false;
      // It never passes through the ground: if it comes down to within a hand of the surface it hits there and ends.
      const floor = this.groundAt(p.mesh.position.x, p.mesh.position.z) + PROJECTILE.groundClearance;
      if (p.mesh.position.y < floor) {
        p.mesh.position.y = floor;
        this.groundHits++;
        this.burst(this.tmp.set(p.mesh.position.x, floor - 0.9, p.mesh.position.z), p.blast ? 0xff7a2e : 0xcdbf8a, 6, 3);
        // No explosion is shown any more; a Fireball still burns everything within its reach where it lands.
        if (p.blast) this.damageArea(p.mesh.position, p.blast, p.damage, 0, true);
        if (p.sprite) this.game.pixelFx.removeBullet(p.sprite);
        p.fx?.explode(p.mesh.position, 0, 'none');
        // (a shot that ends over the lake sends a ring across it)
        this.game.arena.forest?.splash(p.mesh.position.x, p.mesh.position.z, p.blast ? 1.4 : 1);
        p.mesh.removeFromParent();
        this.projectiles.splice(i, 1);
        continue;
      }
      if (p.toward) {
        // (looks only: it goes out where it reaches her, with the spark's zap)
        if (Math.hypot(p.toward.x - p.mesh.position.x, p.toward.z - p.mesh.position.z) < p.radius) {
          this.game.pixelFx.spawn('zap', p.toward.clone());
          hit = true;
        }
      } else if (p.homing) {
        const t = p.target;
        if (t && !t.dead && Math.hypot(t.pos.x - p.mesh.position.x, t.pos.z - p.mesh.position.z) < p.radius + t.bodyRadius * 0.6 && this.bodyOverlaps(t, p.mesh.position.y, p.radius)) {
          const at = t.pos.clone();
          if (this.damageEnemy(t, p.damage, { canCrit: true })) this.game.pixelFx.spawn('crit', at);
          else this.game.pixelFx.spawn('zap', at);
          hit = true;
        }
      } else {
        for (const e of enemies.list) {
          if (p.struck.includes(e) || e.spawnIn > 0) continue;
          // A hit needs both: close in plan view AND at a height inside the body. Over the head is a miss.
          if (Math.hypot(e.pos.x - p.mesh.position.x, e.pos.z - p.mesh.position.z) < p.radius + e.bodyRadius && this.bodyOverlaps(e, p.mesh.position.y, p.radius * 0.5)) {
            const at = e.pos.clone();
            if (p.blast) {
              // Fireball: everything within its reach takes the fire (no explosion is drawn).
              this.damageArea(at, p.blast, p.damage, 0, true);
              hit = true;
              break;
            }
            this.game.pixelFx.hit(at, p.vel, this.damageEnemy(e, p.damage, { canCrit: true }));
            if (p.pierce > 0) {
              p.pierce--;
              p.struck.push(e);
            } else hit = true;
            break;
          }
        }
      }
      if (!hit && !p.homing) {
        for (const a of this.attackables) {
          if (a.alive && Math.hypot(a.x - p.mesh.position.x, a.z - p.mesh.position.z) < p.radius + a.radius) {
            this.burst(p.mesh.position, 0xcfc8b4, 6, 4);
            // Only the basic bolt cracks stone: the design is "three basic attacks".
            if (!p.blast) a.onHit();
            hit = true;
            break;
          }
        }
      }
      if (hit || p.life <= 0) {
        if (p.sprite) this.game.pixelFx.removeBullet(p.sprite);
        p.fx?.explode(p.mesh.position, 0, 'none');
        // (a shot that ends over the lake sends a ring across it)
        this.game.arena.forest?.splash(p.mesh.position.x, p.mesh.position.z, p.blast ? 1.4 : 1);
        p.mesh.removeFromParent();
        this.projectiles.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------ effects

  /** One falling ember behind a Fireball. */
  private ember(at: THREE.Vector3): void {
    if (this.particles.length > 420) return;
    const mesh = new THREE.Mesh(sphereGeo, flatMat(Math.random() < 0.5 ? 0xffb347 : 0xff5a26));
    const size = 0.1 + Math.random() * 0.08;
    mesh.scale.setScalar(size);
    mesh.position.copy(at);
    this.game.scene.add(mesh);
    this.particles.push({ mesh, vel: new THREE.Vector3((Math.random() - 0.5) * 1.5, 1.5 + Math.random() * 1.5, (Math.random() - 0.5) * 1.5), life: 0.3, maxLife: 0.3, size });
  }

  burst(at: THREE.Vector3, color: number, count = 8, speed = 6): void {
    if (this.particles.length > 420) return;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(sphereGeo, flatMat(color));
      const size = 0.08 + Math.random() * 0.06;
      mesh.scale.setScalar(size);
      mesh.position.set(at.x, at.y + 0.9, at.z);
      this.game.scene.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.6 + Math.random() * 0.8);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * s, 3 + Math.random() * 4, Math.sin(a) * s),
        life: 0.45,
        maxLife: 0.45,
        size,
      });
    }
  }

  /** Expanding ground ring (shockwave / ultimate). */
  ring(at: THREE.Vector3, radius: number, color: number, duration: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(at.x, at.y + 0.2, at.z);
    mesh.scale.setScalar(0.5);
    this.game.scene.add(mesh);
    this.rings.push({ mesh, mat, life: duration, maxLife: duration, radius });
  }

  private updateEffects(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= 14 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.setScalar(p.size * Math.max(0, p.life / p.maxLife));
      if (p.life <= 0) {
        p.mesh.removeFromParent();
        this.particles.splice(i, 1);
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const k = 1 - Math.max(0, r.life / r.maxLife);
      r.mesh.scale.setScalar(0.5 + (r.radius - 0.5) * Math.sqrt(k));
      r.mat.opacity = 0.85 * (1 - k);
      if (r.life <= 0) {
        r.mesh.removeFromParent();
        r.mat.dispose();
        this.rings.splice(i, 1);
      }
    }
  }
}

/** A small rune circle: two rings, a star and tick marks. White on clear, tinted by the material. */
function magicCircleTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!;
  x.translate(128, 128);
  x.strokeStyle = '#fff';
  x.lineWidth = 5;
  x.beginPath();
  x.arc(0, 0, 118, 0, Math.PI * 2);
  x.stroke();
  x.lineWidth = 2.5;
  x.beginPath();
  x.arc(0, 0, 96, 0, Math.PI * 2);
  x.stroke();
  x.beginPath();
  for (let i = 0; i <= 6; i++) {
    const a = (i * 2 * Math.PI * 2) / 6 + Math.PI / 2;
    x[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 94, Math.sin(a) * 94);
  }
  x.stroke();
  x.beginPath();
  x.arc(0, 0, 44, 0, Math.PI * 2);
  x.stroke();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    x.beginPath();
    x.moveTo(Math.cos(a) * 100, Math.sin(a) * 100);
    x.lineTo(Math.cos(a) * (i % 2 ? 108 : 114), Math.sin(a) * (i % 2 ? 108 : 114));
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

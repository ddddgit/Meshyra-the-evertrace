import * as THREE from 'three';
import { everyday } from './everyday';
import { BOSS_MODEL, CHAPTER1, ELEMENT_COLORS, type ElementKey } from './data';
import type { Enemy } from './Enemies';
import { terrainNormal } from './Forest';
import type { Game } from './Game';
import { sfx } from './audio';
import type { BossFxHandle } from '../vfx/elemental/index.js';

export interface BossHost {
  /** Phase 1 at the start of the fight, 2 at 70% HP, 3 at 40%. */
  onPhase(phase: 1 | 2 | 3): void;
  /** It has settled back into the thorn ring. */
  onSettled(): void;
}

const B = CHAPTER1.boss;
/** The thorn beast's chest: its ember fissures are Thornmaw's core (BOSS_MODEL.core). */
const CORE_MATERIAL = 'Chest_Ember_Fissures';
/** Everything Thornmaw does happens in its own ring in the north, never at the rune circle. */
const R = { x: CHAPTER1.arena.x, z: CHAPTER1.arena.z, thornRadius: CHAPTER1.arena.radius };
const PHASE_ELEMENT: Record<1 | 2 | 3, ElementKey> = { 1: 'fire', 2: 'water', 3: 'electric' };

type Step =
  | { kind: 'forming'; t: number }
  | { kind: 'idle'; t: number }
  | { kind: 'sweep'; t: number; hitsLeft: number; windup: number; radius: number; damage: number; gap: number; fx?: BossFxHandle | null }
  | { kind: 'breath'; t: number; yaw: number; tick: number; fx?: BossFxHandle | null }
  | { kind: 'charge'; t: number; left: number; dashing: boolean; dx: number; dz: number; struck: boolean; fx?: BossFxHandle | null }
  | { kind: 'settling'; t: number; fromX: number; fromZ: number };

interface Puddle {
  fx: BossFxHandle;
  x: number;
  z: number;
  age: number;
}

interface Strike {
  fx: BossFxHandle;
  x: number;
  z: number;
  t: number;
}

/**
 * Thornmaw, the circle's guardian — the last test of the first lesson. It only ever uses three
 * kinds of attack, one per phase, in the order the teacher taught:
 *
 *   100–70%  Fire      vine sweep, spark breath — read the wind-up, then move
 *   70–40%   Water     spreading puddles that drain and slow — fight from dry ground
 *   40–0%    Electric  triple charge, lightning marked on the ground a second ahead
 *
 * Every attack is drawn on the ground before it lands. Nothing else spawns during the fight,
 * and it never leaves the middle of the ring, so it cannot push the player into the thorns.
 */
export class Thornmaw {
  enemy: Enemy | null = null;
  phase: 1 | 2 | 3 = 1;
  private step: Step = { kind: 'idle', t: 0 };
  private touch = 0;
  private readonly normal = new THREE.Vector3();
  private puddleTimer = 0;
  private strikeTimer = 0;
  private drain = 0;
  private attackCount = 0;
  private readonly puddles: Puddle[] = [];
  private readonly strikes: Strike[] = [];
  /** Every attack effect now on screen (src/vfx/elemental/forms.js, BOSS_FX), so they can all be put out at once. */
  private readonly fx: BossFxHandle[] = [];

  constructor(private readonly game: Game, private readonly host: BossHost) {}

  /** The middle it fights round and is held to (B.leash): its ring's, or where the monsters list set it down. */
  private centre = { x: R.x, z: R.z };
  /** Brought by the monsters list (Y): it fights where it was set down, sinks there when beaten, and the story takes no notice. */
  test = false;

  /** Just above the ground at (x, z): where an attack's marks are drawn. */
  private floor(x: number, z: number): number {
    return this.game.groundAt(x, z) + 0.03;
  }

  private keep(fx: BossFxHandle): BossFxHandle {
    this.fx.push(fx);
    if (this.fx.length > 40) this.fx.splice(0, this.fx.length - 40);
    return fx;
  }

  get active(): boolean {
    return this.enemy !== null;
  }

  /**
   * It winds itself together in the north half of its ring, facing the player. `at` (the monsters list, Y): it forms
   * there instead, fights round that spot and sinks into the ground there when beaten (`test`).
   */
  spawn(at?: { x: number; z: number }): void {
    this.clear();
    this.test = !!at;
    this.centre = at ? { x: at.x, z: at.z } : { x: R.x, z: R.z };
    const e = (this.enemy = this.game.enemies.spawnGuardian(this.centre.x, this.centre.z - (at ? 0 : B.offsetNorth)));
    // A shell broken once never grows back, even if the fight is started over (the list's Thornmaw always has its own).
    if (!at && this.game.chapter.data.fireRouteUnlocked && this.shellBroken) e.shell = 0;
    // (the thorn beast's chest core is its own, so its glow can change without changing another's)
    e.model.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
      if (mat?.name === CORE_MATERIAL) mesh.material = mat.clone();
    });
    e.model.setPart('shell', e.shell > 0);
    e.model.setScale(0.02);
    e.spawnIn = B.formSeconds;
    this.phase = 1;
    this.step = { kind: 'forming', t: 0 };
    this.tintCore();
    this.pace(e);
  }

  /** Remembered for the rest of the session: broken is broken. */
  shellBroken = false;

  onShellBroken(): void {
    // (one from the monsters list breaking does not count for the story's)
    if (!this.test) this.shellBroken = true;
    this.enemy?.model.setPart('shell', false);
    // the thorn beast's core blazes up once its vines are broken open
    this.tintCore();
  }

  /** The player fell: back to full HP and phase 1, hazards gone. The broken shell stays broken. */
  restart(): void {
    const e = this.enemy;
    if (!e) return;
    // (a fight started over: not yet hurt in it, for the album's "Not a Scratch", src/game/everyday.ts)
    everyday.fightStarted(e);
    this.clearHazards();
    e.hp = e.maxHp;
    const startZ = this.centre.z - (this.test ? 0 : B.offsetNorth);
    e.pos.set(this.centre.x, this.game.groundAt(this.centre.x, startZ), startZ);
    e.speed = B.speed;
    this.phase = 1;
    this.attackCount = 0;
    this.step = { kind: 'idle', t: B.restAfterAttack + 1 };
    this.tintCore();
    this.pace(e);
    this.host.onPhase(1);
  }

  /** Beaten, but it does not die: it settles back into the rim as a quiet ring of thorns. */
  defeat(): void {
    const e = this.enemy;
    if (!e || this.step.kind === 'settling') return;
    this.clearHazards();
    e.spawnIn = 999; // out of the fight: nothing targets or damages it from here
    e.hp = 0;
    this.step = { kind: 'settling', t: 0, fromX: e.pos.x, fromZ: e.pos.z };
    this.game.rig.addShake(0.4);
    sfx.bossDown();
  }

  /** Straight to the end of its settling (a video has just shown its fall): gone on its next frame. */
  settleNow(): void {
    if (this.step.kind === 'settling') this.step.t = B.settleSeconds;
  }

  /** Take everything down (chapter restart, leaving for the menu). */
  clear(): void {
    this.clearHazards();
    if (this.enemy) this.game.enemies.remove(this.enemy);
    this.enemy = null;
    this.test = false;
  }

  private clearHazards(): void {
    for (const f of this.fx) f.cancel();
    this.fx.length = 0;
    this.puddles.length = this.strikes.length = 0;
    this.drain = 0;
    if (this.game.player) this.game.player.slow = 1;
  }

  /** The thorn beast plays its own blow and charge (BOSS_MODEL); the stand-in model spins and slides instead. */
  private beast(e: Enemy): boolean {
    return e.model.fromGlb && e.model.canPlay(BOSS_MODEL.slam.clip);
  }

  /** How fast it prowls: its walk quickens as it does (the lightning phase). */
  private pace(e: Enemy): void {
    e.model.setPace(BOSS_MODEL.prowlPace * (e.speed / B.speed));
  }

  private tintCore(): void {
    const e = this.enemy;
    if (!e) return;
    // The thorn beast: its chest's ember fissures glow in the phase's colour, dim under the vine shell, blazing bare.
    if (e.model.fromGlb) {
      e.model.root.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (mat?.name !== CORE_MATERIAL || !mat.emissive) return;
        mat.emissive.setHex(ELEMENT_COLORS[PHASE_ELEMENT[this.phase]]);
        mat.emissiveIntensity = e.shell > 0 ? BOSS_MODEL.core.sealed : BOSS_MODEL.core.bare;
      });
      return;
    }
    const core = e.model.root.getObjectByName('core');
    core?.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!m || !m.emissive) return;
      m.color.setHex(ELEMENT_COLORS[PHASE_ELEMENT[this.phase]]);
      m.emissive.setHex(ELEMENT_COLORS[PHASE_ELEMENT[this.phase]]);
    });
  }

  private hurt(amount: number): void {
    const player = this.game.player!;
    const lost = player.takeDamage(amount);
    if (lost > 0) this.game.onPlayerHurt(lost);
  }

  update(dt: number, time: number): void {
    const e = this.enemy;
    const player = this.game.player;
    if (!e || !player) return;
    const s = this.step;
    s.t += dt;

    if (s.kind === 'forming') {
      const k = Math.min(1, s.t / B.formSeconds);
      e.model.setScale(0.02 + 0.98 * k * k * (3 - 2 * k));
      e.model.root.rotation.y = Math.atan2(player.pos.x - e.pos.x, player.pos.z - e.pos.z);
      e.model.update(dt, time, false);
      if (k >= 1) {
        e.spawnIn = 0;
        this.step = { kind: 'idle', t: 0 };
        this.host.onPhase(1);
      }
      return;
    }
    if (s.kind === 'settling') {
      // Walks back to the north rim and sinks into the thorns (brought by the list: sinks where it stands).
      const k = Math.min(1, s.t / B.settleSeconds);
      const tx = this.test ? s.fromX : this.centre.x;
      const tz = this.test ? s.fromZ : this.centre.z - (R.thornRadius - 1.5);
      e.pos.x = s.fromX + (tx - s.fromX) * k;
      e.pos.z = s.fromZ + (tz - s.fromZ) * k;
      e.pos.y = this.game.groundAt(e.pos.x, e.pos.z);
      e.model.setScale(1 - 0.92 * k * k);
      e.model.update(dt, time, true);
      if (k >= 1) {
        this.game.enemies.remove(e);
        this.enemy = null;
        this.host.onSettled();
      }
      return;
    }

    // Phase by HP.
    const frac = e.hp / e.maxHp;
    const phase: 1 | 2 | 3 = frac <= B.phases[1] ? 3 : frac <= B.phases[0] ? 2 : 1;
    if (phase !== this.phase) {
      this.phase = phase;
      this.attackCount = 0;
      e.speed = phase === 3 ? B.speedElectric : B.speed;
      this.tintCore();
      this.pace(e);
      this.game.rig.addShake(0.3);
      sfx.boss();
      this.host.onPhase(phase);
    }

    const dx = player.pos.x - e.pos.x;
    const dz = player.pos.z - e.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    let moving = false;

    if (s.kind === 'idle') {
      e.model.root.rotation.y = turnToward(e.model.root.rotation.y, Math.atan2(dx, dz), dt * 3);
      // A negative clock means it is winded after a charge: it stands and pants.
      if (s.t >= 0 && dist > B.contactRadius + 0.6) {
        e.pos.x += (dx / dist) * e.speed * dt;
        e.pos.z += (dz / dist) * e.speed * dt;
        moving = true;
      }
      if (s.t >= B.restAfterAttack) this.chooseAttack(dist, dx / dist, dz / dist);
    } else if (s.kind === 'sweep') {
      // A ring on the ground fills in during the wind-up; when it is full the vines come round at that reach.
      const k = Math.min(1, s.t / s.windup);
      // The thorn beast rears and slams both forepaws down: started so the paws strike as the ring fills.
      if (!s.fx && this.beast(e)) {
        const S = BOSS_MODEL.slam;
        e.model.playOnceAt(S.clip, Math.max(0, S.impact - s.windup), S.impact >= s.windup ? 1 : S.impact / s.windup);
      }
      s.fx ??= this.keep(this.game.castFx.boss('sweep', { x: e.pos.x, y: this.floor(e.pos.x, e.pos.z), z: e.pos.z, tint: ELEMENT_COLORS[PHASE_ELEMENT[this.phase]], radius: s.radius, windup: s.windup }));
      if (this.beast(e)) e.model.root.rotation.y = turnToward(e.model.root.rotation.y, Math.atan2(dx, dz), dt * 4);
      else e.model.root.rotation.y += dt * (2 + k * 9);
      if (k >= 1) {
        if (dist < s.radius + 0.4) this.hurt(s.damage);
        this.game.rig.addShake(0.2);
        sfx.shockwave();
        s.hitsLeft--;
        s.fx = null;
        if (s.hitsLeft > 0) {
          s.t = 0;
          s.windup = s.gap;
        } else {
          this.step = { kind: 'idle', t: 0 };
        }
      }
    } else if (s.kind === 'breath') {
      // A lit wedge shows where the sparks will go; it does not follow the player once shown.
      const br = B.breath;
      s.fx ??= this.keep(this.game.castFx.boss('breath', { x: e.pos.x, y: this.floor(e.pos.x, e.pos.z), z: e.pos.z, tint: ELEMENT_COLORS.fire, yaw: s.yaw, range: br.range, halfAngle: rad(br.halfAngleDeg), windup: br.windup, seconds: br.seconds }));
      e.model.root.rotation.y = turnToward(e.model.root.rotation.y, s.yaw, dt * 6);
      const firing = s.t >= br.windup;
      if (firing) {
        s.tick -= dt;
        if (s.tick <= 0) {
          s.tick = br.tick;
          const a = Math.atan2(dx, dz);
          const off = Math.abs(Math.atan2(Math.sin(a - s.yaw), Math.cos(a - s.yaw)));
          if (dist < br.range && off < rad(br.halfAngleDeg)) this.hurt(br.damage);
        }
        if (s.t >= br.windup + br.seconds) {
          this.step = { kind: 'idle', t: 0 };
        }
      }
    } else if (s.kind === 'charge') {
      const c = B.charge;
      if (!s.dashing) {
        // Wind-up: it plants itself and a strip of light shows the line it will take.
        const k = Math.min(1, s.t / c.windup);
        if (k < 0.75) {
          s.dx = dx / dist;
          s.dz = dz / dist;
        }
        const yaw = Math.atan2(s.dx, s.dz);
        e.model.root.rotation.y = turnToward(e.model.root.rotation.y, yaw, dt * 10);
        // The thorn beast gathers itself, gallops and lunges: its run-charge, timed so the lunge ends the dash.
        if (!s.fx && this.beast(e)) {
          const C = BOSS_MODEL.charge;
          e.model.playOnceAt(C.clip, C.from, (C.lunge - C.from) / (c.windup + c.dashTime));
        }
        // The strip of light is the line it will take; it turns with its aim until the aim locks.
        s.fx ??= this.keep(
          this.game.castFx.boss('charge', { x: e.pos.x, y: this.floor(e.pos.x, e.pos.z), z: e.pos.z, tint: ELEMENT_COLORS.electric, dx: s.dx, dz: s.dz, length: c.speed * c.dashTime, width: c.hitRadius * 1.6, windup: c.windup, dashTime: c.dashTime }),
        );
        if (k < 0.75) s.fx.aim?.(s.dx, s.dz);
        if (k >= 1) {
          s.dashing = true;
          s.struck = false;
          s.t = 0;
          s.fx = null;
          sfx.dash();
        }
      } else {
        e.pos.x += s.dx * c.speed * dt;
        e.pos.z += s.dz * c.speed * dt;
        moving = true;
        if (!s.struck && dist < c.hitRadius) {
          s.struck = true;
          this.hurt(c.damage);
        }
        if (s.t >= c.dashTime) {
          s.left--;
          if (s.left > 0) {
            s.dashing = false;
            s.t = 0;
          } else {
            // After the third charge it is winded: this is the opening the lesson promised.
            this.step = { kind: 'idle', t: B.restAfterAttack - c.rest };
          }
        }
      }
    }

    // It stays in the middle of the ring (or round where the list set it down) whatever it is doing.
    const cx = e.pos.x - this.centre.x;
    const cz = e.pos.z - this.centre.z;
    const cr = Math.hypot(cx, cz);
    if (cr > B.leash) {
      e.pos.x = this.centre.x + (cx / cr) * B.leash;
      e.pos.z = this.centre.z + (cz / cr) * B.leash;
    }
    e.pos.y = this.game.groundAt(e.pos.x, e.pos.z);
    e.model.setGround(terrainNormal(e.pos.x, e.pos.z, this.normal), dt);
    e.model.update(dt, time, moving);

    // Body contact.
    this.touch = Math.max(0, this.touch - dt);
    if (dist < B.contactRadius && this.touch <= 0 && !player.invulnerable && s.kind !== 'charge') {
      this.touch = 0.9;
      this.hurt(B.contactDamage);
    }

    this.updatePuddles(dt);
    this.updateStrikes(dt);
  }

  private chooseAttack(dist: number, nx: number, nz: number): void {
    this.attackCount++;
    if (this.phase === 1) {
      // Fire: sweep when the player is close, spark breath when they keep their distance.
      if (dist < B.sweep.radius + 1 && this.attackCount % 3 !== 0) {
        this.step = { kind: 'sweep', t: 0, hitsLeft: 1, windup: B.sweep.windup, radius: B.sweep.radius, damage: B.sweep.damage, gap: 0 };
      } else {
        this.step = { kind: 'breath', t: 0, yaw: Math.atan2(nx, nz), tick: 0 };
      }
    } else if (this.phase === 2) {
      // Water: a double lash up close. The puddles spread on their own timer.
      if (dist < B.lash.radius + 2.5) {
        this.step = { kind: 'sweep', t: 0, hitsLeft: 2, windup: B.lash.windup, radius: B.lash.radius, damage: B.lash.damage, gap: B.lash.gap };
      } else {
        this.step = { kind: 'idle', t: B.restAfterAttack * 0.5 };
      }
    } else {
      this.step = { kind: 'charge', t: 0, left: B.charge.count, dashing: false, dx: nx, dz: nz, struck: false };
    }
  }

  /** Phase 2: blue pools open under the player and spread. Standing in one drains HP and slows; dry ground is safe. */
  private updatePuddles(dt: number): void {
    const P = B.puddle;
    const player = this.game.player!;
    if (this.phase === 2) {
      this.puddleTimer -= dt;
      if (this.puddleTimer <= 0 && this.puddles.length < P.max) {
        this.puddleTimer = P.every;
        const x = player.pos.x;
        const z = player.pos.z;
        const fx = this.keep(this.game.castFx.boss('puddle', { x, y: this.floor(x, z), z, tint: ELEMENT_COLORS.water, startRadius: P.startRadius, maxRadius: P.maxRadius, growSeconds: P.growSeconds, life: P.life }));
        this.puddles.push({ fx, x, z, age: 0 });
      }
    }
    let inWater = false;
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      const p = this.puddles[i];
      p.age += dt;
      const radius = P.startRadius + (P.maxRadius - P.startRadius) * Math.min(1, p.age / P.growSeconds);
      // A puddle only bites once it has had a moment to be seen.
      if (p.age > 0.6 && Math.hypot(player.pos.x - p.x, player.pos.z - p.z) < radius) inWater = true;
      if (p.age >= P.life) this.puddles.splice(i, 1);
    }
    player.slow = inWater ? P.slow : 1;
    if (inWater) {
      this.drain += P.damagePerSecond * dt;
      if (this.drain >= P.damagePerSecond * 0.5) {
        this.hurt(this.drain);
        this.drain = 0;
      }
    } else this.drain = 0;
  }

  /** Phase 3: a circle is drawn on the ground a full second before the bolt lands in it. */
  private updateStrikes(dt: number): void {
    const L = B.lightning;
    const player = this.game.player!;
    if (this.phase === 3) {
      this.strikeTimer -= dt;
      if (this.strikeTimer <= 0) {
        this.strikeTimer = L.every;
        const x = player.pos.x;
        const z = player.pos.z;
        const fx = this.keep(this.game.castFx.boss('strike', { x, y: this.floor(x, z), z, tint: ELEMENT_COLORS.electric, radius: L.radius, warn: L.warn }));
        this.strikes.push({ fx, x, z, t: 0 });
      }
    }
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      s.t += dt;
      // The ring and the bolt are one effect, timed to the same second: it lands as the damage does.
      if (s.t >= L.warn) {
        if (Math.hypot(player.pos.x - s.x, player.pos.z - s.z) < L.radius) this.hurt(L.damage);
        this.game.rig.addShake(0.2);
        sfx.ultimate();
        this.strikes.splice(i, 1);
      }
    }
  }
}

function rad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function turnToward(from: number, to: number, maxStep: number): number {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + Math.sign(d) * Math.min(Math.abs(d), maxStep);
}

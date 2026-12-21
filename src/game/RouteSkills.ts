import * as THREE from 'three';
import { MESHY, MIST, MOVE_LEVEL_SCALING, PATHS, PATH_CARDS, PATH_SLOTS, PATH_ULTS, PATH_ULT_SCALE, type PathCardDef, type PathId } from './data';
import type { Enemy } from './Enemies';
import type { Game } from './Game';
import type { ElementName } from '../vfx/elemental/index.js';

/** A level-up offer for her route: a new skill, an upgrade of one she holds, or a swap for the one named. */
export interface RouteOffer {
  id: string;
  /** A swap: the skill it takes the place of (and whose level it takes). */
  replace?: string;
}

/**
 * Chapter 1: the skills of her route (PATH_CARDS, the Sandbox Skills Plan doc). She holds at most PATH_SLOTS, the
 * starting skill in the first slot (it is her first attack, fired by Combat.fireBasic). The rest fire on their own on
 * their cooldowns, each with its sandbox skill and its sounds, and hurt where the skill lands: when its effect leaves
 * its travel (its authored beat) or at the card's `hitAt`. Damage as every move's: Lv 1's base × level × the
 * player-level bonus. Every hit is her route's magic (it breaks vine armour).
 */
export class RouteSkills {
  private readonly timers = new Map<string, number>();
  private readonly dir = new THREE.Vector3();

  constructor(private readonly game: Game) {}

  /** A new run: every timer starts again. */
  reset(): void {
    this.timers.clear();
  }

  /** She has taken her route (or Continue brought it back): its starting skill holds the first slot. */
  ensureStarter(path: PathId): void {
    const p = this.game.player;
    if (!p) return;
    const id = PATHS[path].starter.element;
    if (!p.routeSkills.some((s) => s.id === id)) p.routeSkills.unshift({ id, level: 1 });
  }

  /** The card of her route with this id; null for the starting skill (or anything else). */
  card(id: string): PathCardDef | null {
    const path = this.game.path;
    return path ? (PATH_CARDS[path].find((c) => c.id === id) ?? null) : null;
  }

  isStarter(id: string): boolean {
    const path = this.game.path;
    return !!path && PATHS[path].starter.element === id;
  }

  nameOf(id: string): string {
    const path = this.game.path;
    if (path && PATHS[path].starter.element === id) return PATHS[path].starter.name;
    return this.card(id)?.name ?? id;
  }

  level(id: string): number {
    return this.game.player?.routeSkills.find((s) => s.id === id)?.level ?? 0;
  }

  /** The starting skill's level (1 before any card raised it). */
  get starterLevel(): number {
    const path = this.game.path;
    return path ? Math.max(1, this.level(PATHS[path].starter.element)) : 1;
  }

  /**
   * `base` at `level`, with the player-level bonus (as every move's damage) and the shared passives: Power Fang (and
   * the evolutions) as they raise her bolt's damage, against where it starts. Passives are every route's.
   */
  scaled(base: number, level: number): number {
    const p = this.game.player!;
    return base * level * (1 + p.level * MOVE_LEVEL_SCALING) * p.skillDamageMult * (p.damage / p.def.damage);
  }

  /** A card's cooldown at `level`, quickened by Rapid Bond as it quickens her bolt (a shared passive). */
  cooldown(c: PathCardDef, level: number): number {
    const p = this.game.player!;
    return Math.max(0.6, (c.cooldown - c.cdStep * (level - 1)) * (p.fireRate / p.def.fireRate));
  }

  /** Lv 3's size: the card's `lv3`, 1 below it. */
  size(c: PathCardDef, level: number): number {
    return level >= 3 ? c.lv3 : 1;
  }

  /** 0..1 of a held skill's cooldown remaining (1 = just cast). */
  cooldownFraction(id: string): number {
    const c = this.card(id);
    const lvl = this.level(id);
    if (!c || !lvl) return 0;
    return THREE.MathUtils.clamp((this.timers.get(id) ?? 0) / this.cooldown(c, lvl), 0, 1);
  }

  /** What a level-up can offer: an upgrade of each skill below Lv 3, each unheld skill her level reaches (a swap once the slots are full). */
  offers(): RouteOffer[] {
    const path = this.game.path;
    const p = this.game.player;
    if (!path || !p) return [];
    const out: RouteOffer[] = [];
    for (const s of p.routeSkills) if (s.level < 3) out.push({ id: s.id });
    const held = new Set(p.routeSkills.map((s) => s.id));
    const full = p.routeSkills.length >= PATH_SLOTS;
    // a swap takes the place of the lowest-level skill she holds (the first taken among equals), never the starting one
    let weakest: { id: string; level: number } | null = null;
    for (const s of p.routeSkills) if (!this.isStarter(s.id) && (!weakest || s.level < weakest.level)) weakest = s;
    for (const c of PATH_CARDS[path]) {
      if (held.has(c.id) || p.level < c.unlock) continue;
      if (!full) out.push({ id: c.id });
      else if (weakest) out.push({ id: c.id, replace: weakest.id });
    }
    return out;
  }

  /** Take an offer. Returns the line for the toast. */
  learn(offer: RouteOffer): string {
    const p = this.game.player!;
    const name = this.nameOf(offer.id);
    if (offer.replace) {
      const i = p.routeSkills.findIndex((s) => s.id === offer.replace);
      if (i < 0) return name;
      const level = p.routeSkills[i].level;
      const was = this.nameOf(offer.replace);
      p.routeSkills[i] = { id: offer.id, level };
      this.timers.delete(offer.replace);
      this.timers.set(offer.id, 0.4);
      return `✦ ${name} takes ${was}'s place — Lv.${level}`;
    }
    const held = p.routeSkills.find((s) => s.id === offer.id);
    if (held) {
      held.level = Math.min(3, held.level + 1);
      return `✦ ${name} Lv.${held.level}`;
    }
    p.routeSkills.push({ id: offer.id, level: 1 });
    this.timers.set(offer.id, 0.4);
    return `✦ New skill in your bar: ${name}`;
  }

  /** Each held skill (the starting one apart) fires when its cooldown is out and it has something to hit. */
  update(dt: number): void {
    const g = this.game;
    const p = g.player;
    if (!g.path || !p || !p.alive) return;
    for (const s of p.routeSkills) {
      const c = this.card(s.id);
      if (!c) continue;
      const t = (this.timers.get(s.id) ?? 0) - dt;
      if (t > 0) {
        this.timers.set(s.id, t);
        continue;
      }
      if (g.combat.holdFire || !g.combat.autoAttack) {
        this.timers.set(s.id, 0);
        continue;
      }
      // (nothing to hit: it waits and tries again, instead of spending its cooldown)
      this.timers.set(s.id, this.cast(c, s.level) ? this.cooldown(c, s.level) : 0.25);
    }
  }

  private cast(c: PathCardDef, level: number): boolean {
    const g = this.game;
    const p = g.player!;
    const fx = g.castFx;
    const combat = g.combat;
    const element = c.id as ElementName;
    const dmg = this.scaled(c.damage, level);
    const k = this.size(c, level);
    const ground = combat.groundAt(p.pos.x, p.pos.z);
    const facing = { x: Math.sin(p.facing), z: Math.cos(p.facing) };
    const color = new THREE.Color(PATHS[g.path!].color).getHex();

    if (c.shape === 'shield') {
      if (p.wardTime > 0 || !g.enemies.nearest(p.pos, c.threat ?? 8)) return false;
      fx.cast(element, p.pos, facing, 1, ground);
      p.ward = (c.absorb ?? 0) * level * k;
      p.wardTime = c.lasts ?? 6;
      // a shell that bursts where it breaks (Shield Break), round her as she is then
      if (c.damage) combat.after(1, () => g.player && combat.damageArea(g.player.pos.clone().setY(0), (c.radius ?? 3) * k, dmg, 0, true));
      return true;
    }
    if (c.shape === 'nova') {
      const r = (c.radius ?? 3) * k;
      if (!g.enemies.nearest(p.pos, r * 0.9)) return false;
      const at = p.pos.clone().setY(0);
      const shot = fx.cast(element, p.pos, facing, 1, ground, k);
      combat.castFrom(color, false, undefined, false, null);
      this.land(c, shot, () => combat.damageArea(at, r, dmg, 0, true));
      return true;
    }

    // aimed: the nearest foe within its reach
    const length = (c.length ?? 16) * (c.lv3Width ? 1 : k);
    // (what it reaches: ahead of her by its reach; a beam its length; a zone set ahead of her (Fire Portal) its own circle there)
    const reach =
      c.shape === 'front' ? (c.ahead ?? 0) + (c.radius ?? 8) * k : c.shape === 'beam' ? length : c.shape === 'zone' && c.ahead ? c.ahead + (c.radius ?? 2.5) * k : fx.range(element);
    const target = g.enemies.nearest(p.pos, reach);
    if (!target) return false;
    const from = p.pos.clone().setY(0);
    const at = target.pos.clone().setY(0);
    const dir = this.dir.set(at.x - from.x, 0, at.z - from.z);
    const dist = Math.max(dir.length(), 0.5);
    dir.normalize();
    const aim = dir.clone();
    const shot = fx.cast(element, p.pos, { x: aim.x, z: aim.z }, Math.min(dist, fx.range(element) || dist), ground, k);
    combat.castFrom(color, false, undefined, false, at);
    const r = (c.radius ?? 2.5) * k;
    switch (c.shape) {
      case 'burst':
        this.land(c, shot, () => combat.damageArea(at, r, dmg, 0, true));
        break;
      case 'darts': {
        // they strike at most the skill's reach ahead, on the line to their foe
        const hit = from.clone().addScaledVector(aim, Math.min(dist, fx.range(element)));
        this.land(c, shot, () => combat.damageArea(hit, r, dmg, 0, true));
        break;
      }
      case 'zone': {
        const centre = c.ahead ? from.clone().addScaledVector(aim, c.ahead) : at;
        const seconds = c.seconds ?? 3;
        const perTick = dmg / Math.max(1, Math.round(seconds / MIST.tick));
        if (c.zoneFromCast) combat.addZone(centre, r, perTick, seconds, 0.25, c.slow ?? 0);
        else this.land(c, shot, () => combat.addZone(centre, r, perTick, seconds, 0, c.slow ?? 0));
        if (c.burst) {
          const burst = this.scaled(c.burst, level);
          this.land(c, shot, () => combat.damageArea(centre, r, burst, 0, true));
        }
        break;
      }
      case 'front': {
        const origin = from.clone().addScaledVector(aim, c.ahead ?? 0);
        this.land(c, shot, () => this.sector(origin, aim, (c.radius ?? 8) * k, c.angle ?? 0.5, dmg));
        break;
      }
      case 'beam': {
        const half = (c.halfWidth ?? 1.2) * (c.lv3Width ? k : 1);
        this.land(c, shot, () => this.beam(from, aim, length, half, c.seconds ?? 2.5, dmg));
        break;
      }
    }
    return true;
  }

  /**
   * R with the meter full, her route taken (Chapter 1): the route's Ultimate (PATH_ULTS), cast where the most foes
   * are within its reach (a beam: along the line through the most), ahead of her when none is. Its damage is the
   * old Ultimate's × PATH_ULT_SCALE to each foe it reaches, shared out the way it lands. It does not charge the meter.
   */
  ultimate(): void {
    const g = this.game;
    const p = g.player!;
    const path = g.path!;
    const u = PATH_ULTS[path];
    const fx = g.castFx;
    const combat = g.combat;
    const element = u.id as ElementName;
    const total = p.ultDamage * PATH_ULT_SCALE;
    const from = p.pos.clone().setY(0);
    const beam = u.shape === 'beam';
    const reach = beam ? (u.length ?? 12) : fx.range(element);
    const foes = g.enemies.list.filter((e) => !e.dead && Math.hypot(e.pos.x - from.x, e.pos.z - from.z) <= reach && g.enemies.aimable(e, p.pos));
    // where: the foe with the most others round it (in its circle, or along the line to it)
    let best: Enemy | null = null;
    let bestCount = -1;
    for (const e of foes) {
      const n = beam ? this.alongLine(from, e, foes, u.halfWidth ?? 1.2) : foes.filter((o) => Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) <= (u.radius ?? 3)).length;
      if (n > bestCount) {
        bestCount = n;
        best = e;
      }
    }
    const aim = best ? new THREE.Vector3(best.pos.x - from.x, 0, best.pos.z - from.z) : new THREE.Vector3(Math.sin(p.facing), 0, Math.cos(p.facing));
    const dist = best ? Math.max(aim.length(), 0.5) : 6;
    aim.normalize();
    const at = best ? best.pos.clone().setY(0) : from.clone().addScaledVector(aim, dist);
    const shot = fx.cast(element, p.pos, { x: aim.x, z: aim.z }, Math.min(dist, reach), combat.groundAt(p.pos.x, p.pos.z), beam ? 1 : p.ultSize);
    combat.castFrom(new THREE.Color(PATHS[path].color).getHex(), true, MESHY.gestures.ultimate, false, at);
    g.rig.addShake(0.45);
    // (Star Charge, a shared passive, makes it bigger as it made the old blast: its circle, a beam's width)
    const grow = p.ultSize;
    const r = (u.radius ?? 3) * grow;
    const slow = (e: Enemy) => {
      if (u.slow) e.slow = Math.max(e.slow, u.slow);
    };
    switch (u.shape) {
      case 'zone': {
        const ticks = Math.max(1, Math.round((u.seconds ?? 6) / MIST.tick));
        const perTick = total / ticks;
        this.land({ hitAt: undefined } as PathCardDef, shot, () => {
          for (let i = 0; i < ticks; i++) combat.after(i * MIST.tick, () => this.hitArea(at, r, perTick, slow));
        });
        break;
      }
      case 'beam': {
        // Torrent Beam's water follows her hand while it charges (as it does on key 4); the beam then fires from her
        if (u.id === 'torrent') this.steerWhileCharging(shot, aim);
        const poisoned = new Set<Enemy>();
        const onHit = (e: Enemy) => {
          slow(e);
          if (u.poison && !poisoned.has(e)) {
            poisoned.add(e);
            const tick = 0.5;
            for (let t = tick; t <= u.poison.seconds + 1e-6; t += tick) combat.after(t, () => !e.dead && combat.damageEnemy(e, u.poison!.perSecond * tick, { chargesUlt: false, fire: true }));
          }
        };
        this.land({ hitAt: undefined } as PathCardDef, shot, () => {
          const start = g.player ? g.player.pos.clone().setY(0) : from;
          this.beam(start, aim, u.length ?? 12, (u.halfWidth ?? 1.2) * grow, u.seconds ?? 2.5, total, onHit, false);
        });
        break;
      }
      case 'orbs': {
        // the pentagon slows what stands on it while it waits, then its orbs burst one by one and the ground explodes
        for (let t = 0; t < (u.waitSlow ?? 0); t += MIST.tick) {
          combat.after(t, () => {
            for (const e of g.enemies.list) if (Math.hypot(e.pos.x - at.x, e.pos.z - at.z) <= r + e.bodyRadius * 0.5) e.slow = Math.max(e.slow, 0.6);
          });
        }
        const lastShare = u.last?.share ?? 0;
        const orbShare = (1 - lastShare) / Math.max(1, u.orbs?.length ?? 1);
        for (const t of u.orbs ?? []) combat.after(t, () => this.hitArea(at, r, total * orbShare));
        if (u.last) combat.after(u.last.at, () => this.hitArea(at, r, total * lastShare));
        break;
      }
      case 'burst':
        this.land({ hitAt: undefined } as PathCardDef, shot, () =>
          this.hitArea(at, r, total, (e) => {
            if (u.freeze) e.frozen = Math.max(e.frozen, u.freeze);
          }),
        );
        break;
    }
  }

  /** How many of `foes` stand within `half` of the line from `from` through `to` (no further than it reaches). */
  private alongLine(from: THREE.Vector3, to: Enemy, foes: Enemy[], half: number): number {
    const dx = to.pos.x - from.x;
    const dz = to.pos.z - from.z;
    const len = Math.hypot(dx, dz) || 1;
    const ax = dx / len;
    const az = dz / len;
    let n = 0;
    for (const o of foes) {
      const ox = o.pos.x - from.x;
      const oz = o.pos.z - from.z;
      if (ox * ax + oz * az >= 0 && Math.abs(ox * az - oz * ax) <= half + o.bodyRadius * 0.5) n++;
    }
    return n;
  }

  /** Keep a charging beam at her hand, along `aim`, each frame until it fires. */
  private steerWhileCharging(shot: unknown, aim: THREE.Vector3): void {
    const s = shot as { phase?: string } | null;
    if (!s || s.phase !== 'travel' || !this.game.player) return;
    this.game.castFx.steer(s as never, this.game.player.pos, { x: aim.x, z: aim.z });
    this.game.combat.after(1 / 60, () => this.steerWhileCharging(shot, aim));
  }

  /** An Ultimate's hit on everything within `radius` of `at` (it does not charge the meter). */
  private hitArea(at: THREE.Vector3, radius: number, damage: number, each?: (e: Enemy) => void): void {
    for (const e of [...this.game.enemies.list]) {
      if (Math.hypot(e.pos.x - at.x, e.pos.z - at.z) > radius + e.bodyRadius * 0.5) continue;
      each?.(e);
      this.game.combat.damageEnemy(e, damage, { canCrit: true, fire: true, chargesUlt: false });
    }
  }

  /** When the card lands: at its `hitAt`, or when its skill's effect leaves its travel (its own beat). */
  private land(c: PathCardDef, shot: unknown, run: () => void): void {
    if (c.hitAt !== undefined) this.game.combat.after(c.hitAt, run);
    else this.game.combat.onLanding(shot as { phase?: string } | null, run, 8);
  }

  /** One hit on everything within `range` ahead of `origin`, `angle` either side of `aim` (and anything at her feet). */
  private sector(origin: THREE.Vector3, aim: THREE.Vector3, range: number, angle: number, damage: number): void {
    const combat = this.game.combat;
    const cos = Math.cos(angle);
    for (const e of [...this.game.enemies.list]) {
      const dx = e.pos.x - origin.x;
      const dz = e.pos.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > range + e.bodyRadius * 0.5) continue;
      if (d > 1.2 && (dx * aim.x + dz * aim.z) / d < cos) continue;
      combat.damageEnemy(e, damage, { canCrit: true, fire: true });
    }
  }

  /** `damage` in all to each foe that stays in the beam, in quarter-second ticks over `seconds`. */
  private beam(from: THREE.Vector3, aim: THREE.Vector3, length: number, half: number, seconds: number, damage: number, onHit?: (e: import('./Enemies').Enemy) => void, chargesUlt = true): void {
    const combat = this.game.combat;
    const ticks = Math.max(1, Math.round(seconds / 0.25));
    const perTick = damage / ticks;
    for (let i = 0; i < ticks; i++) {
      combat.after(i * 0.25, () => {
        for (const e of [...this.game.enemies.list]) {
          const dx = e.pos.x - from.x;
          const dz = e.pos.z - from.z;
          const along = dx * aim.x + dz * aim.z;
          if (along < 0 || along > length) continue;
          if (Math.abs(dx * aim.z - dz * aim.x) > half + e.bodyRadius * 0.5) continue;
          onHit?.(e);
          combat.damageEnemy(e, perTick, { canCrit: true, fire: true, chargesUlt });
        }
      });
    }
  }
}

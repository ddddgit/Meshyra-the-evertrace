import { CHAPTER1, ENDLESS, ENEMIES, type EndlessKind } from './data';
import type { Game } from './Game';

/** What monster level `level` adds to a monster as it is made (ENDLESS.grow). Level 1 adds nothing. */
export interface Growth {
  /** Health × this. */
  hp: number;
  /** Everything it does to her × this. */
  power: number;
  /** Metres a second more. */
  speed: number;
  /** Its gems are worth this much more. */
  xp: number;
  /** And then × this (Chapter 1's levels: CHAPTER1.levelGrowth). */
  xpMult: number;
}

/** How a monster level grows a monster: Endless's own (ENDLESS.grow), or Chapter 1's steeper one (CHAPTER1.levelGrowth). */
export interface GrowthTable {
  hp: number;
  hp2: number;
  power: number;
  speed: number;
  speedMax: number;
  xpEvery: number;
  xpMult?: number;
}

export function growth(level: number, G: GrowthTable = ENDLESS.grow): Growth {
  const lv = Math.max(0, level - 1);
  return {
    hp: 1 + G.hp * lv + G.hp2 * lv * lv,
    power: 1 + G.power * lv,
    speed: Math.min(G.speedMax, G.speed * lv),
    xp: Math.floor(lv / G.xpEvery),
    xpMult: 1 + (G.xpMult ?? 0) * lv,
  };
}

/**
 * Endless mode's spawner. The monster level follows hers (and the clock, so it never stands still); every level the
 * monsters still to come are tougher and come thicker, and new kinds join the hunt (ENDLESS). It is played on
 * Chapter 1's forest with the story off.
 */
export class Endless {
  level = 1;
  private timer = 0;

  constructor(private readonly game: Game) {}

  reset(): void {
    this.level = 1;
    this.timer = 0;
  }

  /** A new run: the forest made ready, Meshy by the rune circle, level 1, and the first few already on their way. */
  begin(): void {
    this.reset();
    const g = this.game;
    const forest = g.arena.forest!;
    const player = g.player!;
    // The forest as open ground: the cabin gate open, the way out still behind its fog, Thornmaw's thorns down, and
    // the story's own things (the diary pages, the fire stone) put away. The story itself does not run.
    forest.resetGates();
    forest.setGate('cabinGate', true);
    forest.setThornRing(false);
    for (const d of CHAPTER1.diaries) forest.setDiaryVisible(d.n, false);
    const stone = forest.group.getObjectByName('burntTree:fireStone');
    if (stone) stone.visible = false;
    player.world = forest;
    // (where the story stands her up again near the rune circle: open ground in the middle of the map, facing north)
    const at = CHAPTER1.respawn.rune;
    player.respawnAt(at.x, at.z, ENDLESS.startFacing, 0);
    g.rig.yaw = ENDLESS.startFacing + Math.PI;
    for (let i = 0; i < ENDLESS.spawn.initial; i++) this.spawnOne();
    this.timer = ENDLESS.spawn.start;
  }

  /** The monster level now: hers, or the clock's if that is higher. */
  private target(): number {
    const p = this.game.player;
    const hers = p ? Math.round(p.level * ENDLESS.perPlayerLevel) : 1;
    const clock = 1 + Math.floor(this.game.elapsed / ENDLESS.secondsPerLevel);
    return Math.max(1, hers, clock);
  }

  update(dt: number): void {
    const next = this.target();
    if (next > this.level) {
      const was = this.level;
      this.level = next;
      this.announce(was);
    }
    this.timer -= dt;
    if (this.timer > 0) return;
    const S = ENDLESS.spawn;
    const lv = this.level - 1;
    this.timer = Math.max(S.min, S.start * Math.pow(S.decay, lv));
    const batch = 1 + Math.floor(lv / S.batchEvery);
    for (let i = 0; i < batch && this.game.enemies.list.length < this.cap; i++) this.spawnOne();
  }

  /** How many may be about at once at this level. */
  get cap(): number {
    const S = ENDLESS.spawn;
    return Math.min(S.maxCap, S.maxAlive + S.maxPerLevel * (this.level - 1));
  }

  /** Which of ZONES the arena wears (its colours, and the danger tag on the HUD). */
  get zone(): number {
    let i = 0;
    ENDLESS.zoneFrom.forEach((from, k) => {
      if (this.level >= from) i = k;
    });
    return i;
  }

  /** The next kind still to come, if any. */
  get nextKind(): EndlessKind | null {
    return ENDLESS.kinds.filter((k) => k.from > this.level).sort((a, b) => a.from - b.from)[0] ?? null;
  }

  private spawnOne(): void {
    const k = this.roll();
    const def = ENEMIES[k.kind];
    const enemies = this.game.enemies;
    if (def.swarm) {
      enemies.spawnSwarm(def);
      return;
    }
    const E = ENDLESS.elite;
    const elite = !def.miniBoss && this.level >= E.from && Math.random() < Math.min(E.max, E.chance * (this.level - E.from + 1));
    enemies.spawn(def, undefined, { fadeIn: ENDLESS.spawn.fadeIn, elite });
  }

  /** A weighted pick among the kinds that may come now. */
  private roll(): EndlessKind {
    const list = this.game.enemies.list;
    const open = ENDLESS.kinds.filter((k) => k.from <= this.level && (k.most === undefined || list.filter((e) => e.kind === k.kind).length < k.most));
    let r = Math.random() * open.reduce((sum, k) => sum + k.weight, 0);
    for (const k of open) {
      r -= k.weight;
      if (r <= 0) return k;
    }
    return open[0];
  }

  /** Tell her the monsters grew, and who joins the hunt. */
  private announce(was: number): void {
    const joined = ENDLESS.kinds.filter((k) => k.from > was && k.from <= this.level).map((k) => k.plural);
    const names = joined.length > 1 ? `${joined.slice(0, -1).join(', ')} and ${joined[joined.length - 1]}` : joined[0];
    this.game.hud.toast(names ? `⚔ Monsters Lv.${this.level} — ${names} join the hunt` : `⚔ Monsters Lv.${this.level}`, !!names);
  }
}

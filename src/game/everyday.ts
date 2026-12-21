/**
 * The Evertrace Album's Everyday memories (2026-12-20, "in everyday, design 40 unlocks (i'll prepare 40 pictures),
 * like select elements, kill monsters, pickup, levelup, dead times, kill boss without reduce health"): forty
 * memories she earns by playing, in Chapter 1 and in Endless alike. Written in five groups (below):
 *
 *   1. the five paths, and her Ultimate;
 *   2. monsters;
 *   3. bosses, close calls and falls;
 *   4. growing stronger, and what she picks up;
 *   5. Endless, and quiet days in the forest.
 *
 * The album shows them as eight series of five, a pendant each on its tree (2026-12-20, the Star Album:
 * EVERYDAY_SERIES in src/game/album.ts, which has every id here once).
 *
 * What counts toward them (`Everyday.n`: how many monsters, which kinds, falls, gems, the best Endless run, ...) and
 * which are found (`got`, when) are kept in this browser under a key of their own (`KEY`), apart from the chapter's
 * save: starting Chapter 1 over keeps them. A memory once found stays found.
 *
 * The pictures are the user's (one each, tools/album/everyday_pictures.py; until a memory has one, the album shows its
 * medallion in the frame). The words are written in Meshyra's voice, to be changed freely; `note` is what finds it.
 */
import type { MemoryGlyph } from './album';
import type { PathId } from './data';

/**
 * What finds a memory: `keys`' count reaches `of` (one key: its number; several: how many of them are done).
 * `time`: the number is seconds, shown in minutes.
 */
export interface Goal {
  keys: string[];
  of: number;
  time?: boolean;
}

export interface EverydayDef {
  id: string;
  title: string;
  lines: [string, string];
  glyph: MemoryGlyph;
  /** The deed beside the medallion: its name, and what finds it. */
  name: string;
  note: string;
  goal: Goal;
}

const count = (key: string, of: number, time = false): Goal => ({ keys: [key], of, time });
const once = (key: string): Goal => ({ keys: [key], of: 1 });
const all = (keys: string[]): Goal => ({ keys, of: keys.length });

const PATH_IDS: PathId[] = ['thunder', 'water', 'poison', 'fire', 'frost'];
/** Every kind of monster she can meet (not the practice target, not Thornmaw). */
export const MONSTER_KINDS = ['slime', 'vine', 'spark', 'jelly', 'beetle', 'wasp', 'charger', 'rockthrower', 'golem', 'rockgolem', 'spitter'];

/** The forty, in the album's order. */
export const EVERYDAY: EverydayDef[] = [
  // ---- 1. the five paths, and her Ultimate
  {
    id: 'pathThunder',
    title: 'Night Rain',
    lines: ['The city hid from the storm.', 'I went out to meet it.'],
    glyph: 'bolt',
    name: 'Thunder Path',
    note: 'Choose the Thunder path',
    goal: once('path.thunder'),
  },
  {
    id: 'pathWater',
    title: 'Grand Staircase',
    lines: ['I looked back once, halfway up,', 'in case he was at the bottom.'],
    glyph: 'drop',
    name: 'Water Path',
    note: 'Choose the Water path',
    goal: once('path.water'),
  },
  {
    id: 'pathPoison',
    title: 'Turning the Page',
    lines: ['I play the songs he left half-written', 'and finish them a little differently.'],
    glyph: 'venom',
    name: 'Poison Path',
    note: 'Choose the Poison path',
    goal: once('path.poison'),
  },
  {
    id: 'pathFire',
    title: 'The Sun Can Wait',
    lines: ['I buckled my sandals slowly,', 'so the sun would wait for me.'],
    glyph: 'flame',
    name: 'Fire Path',
    note: 'Choose the Fire path',
    goal: once('path.fire'),
  },
  {
    id: 'pathFrost',
    title: 'Arriving Late',
    lines: ['Late again, he would have said.', 'I stepped out slowly all the same.'],
    glyph: 'frost',
    name: 'Frost Path',
    note: 'Choose the Frost path',
    goal: once('path.frost'),
  },
  {
    id: 'allPaths',
    title: 'Feet in the Water',
    lines: ['The water was warm from the sun.', 'I let my feet forget the road.'],
    glyph: 'paths',
    name: 'All Five Paths',
    note: 'Choose each of the five paths',
    goal: all(PATH_IDS.map((p) => `path.${p}`)),
  },
  {
    id: 'firstUltimate',
    title: 'Footprints',
    lines: ['The wind took my footprints', 'as fast as I could leave them.'],
    glyph: 'burst',
    name: 'First Ultimate',
    note: 'Cast your Ultimate',
    goal: count('ults', 1),
  },
  {
    id: 'ultimates50',
    title: 'After the Party',
    lines: ['At the door, the heels come off', 'and the long evening is over.'],
    glyph: 'burst',
    name: 'Fifty Ultimates',
    note: 'Cast your Ultimate 50 times',
    goal: count('ults', 50),
  },

  // ---- 2. monsters
  {
    id: 'kill1',
    title: 'At the Barre',
    lines: ['First position, every morning,', 'until standing still felt like flying.'],
    glyph: 'claw',
    name: 'First Foe',
    note: 'Defeat a monster',
    goal: count('kills', 1),
  },
  {
    id: 'kill100',
    title: 'Morning Tea',
    lines: ['Steam from my cup, mist on the grass,', 'and nowhere I had to be.'],
    glyph: 'claw',
    name: 'A Hundred Foes',
    note: 'Defeat 100 monsters',
    goal: count('kills', 100),
  },
  {
    id: 'kill1000',
    title: 'Dressed Up',
    lines: ['Rain against the glass all day.', 'I dressed up anyway, just for me.'],
    glyph: 'claw',
    name: 'A Thousand Foes',
    note: 'Defeat 1,000 monsters',
    goal: count('kills', 1000),
  },
  {
    id: 'kill5000',
    title: 'Last Call',
    lines: ['One glass, the way he took his,', "and I still don't like the taste."],
    glyph: 'crown',
    name: 'Five Thousand Foes',
    note: 'Defeat 5,000 monsters',
    goal: count('kills', 5000),
  },
  {
    id: 'slimes200',
    title: 'Golden Hour',
    lines: ['The wind pulled at my coat,', 'and the whole city turned gold.'],
    glyph: 'drop',
    name: 'Slime Sweeper',
    note: 'Defeat 200 Gloom Slimes',
    goal: count('kill.slime', 200),
  },
  {
    id: 'elite',
    title: 'The White Rose',
    lines: ['The florist let me choose one.', 'I chose the one that looked lonely.'],
    glyph: 'crown',
    name: 'Elite Hunter',
    note: 'Defeat an elite monster',
    goal: count('elites', 1),
  },
  {
    id: 'bestiary',
    title: 'Backstage',
    lines: ['Five minutes to the curtain,', "and the mirror pretends I'm calm."],
    glyph: 'book',
    name: 'Every Kind',
    note: 'Defeat every kind of monster',
    goal: all(MONSTER_KINDS.map((k) => `kill.${k}`)),
  },
  {
    id: 'stormLizard',
    title: 'Opening Night',
    lines: ['I stopped at the theater door', 'to hear the music start without me.'],
    glyph: 'bolt',
    name: 'Storm Lizard',
    note: 'Defeat a Storm Lizard',
    goal: count('kill.spitter', 1),
  },

  // ---- 3. bosses, close calls and falls
  {
    id: 'flawlessThornmaw',
    title: 'Caught in the Rain',
    lines: ['Out in the rain again,', 'and not a thing hurt but my hair.'],
    glyph: 'shield',
    name: 'Untouched by Thorns',
    note: 'Beat Thornmaw without losing health',
    goal: once('flawless.thornmaw'),
  },
  {
    id: 'flawlessLizard',
    title: 'From Memory',
    lines: ['I painted the valley from memory', 'and hung it where the light falls.'],
    glyph: 'shield',
    name: 'Untouched by Storms',
    note: 'Beat a Storm Lizard without losing health',
    goal: once('flawless.lizard'),
  },
  {
    id: 'comeback',
    title: 'One More Dance',
    lines: ['I said no the first time I was asked.', 'The second time, I danced.'],
    glyph: 'heart',
    name: 'The Comeback',
    note: 'Fall to Thornmaw, then beat it',
    goal: once('comeback'),
  },
  {
    id: 'closeCall',
    title: 'Fog in the Harbor',
    lines: ['The rope slipped once in the fog.', 'I caught it just in time.'],
    glyph: 'heart',
    name: 'Close Call',
    note: 'Take a hit and live on under 10% health',
    goal: once('closeCall'),
  },
  {
    id: 'fall1',
    title: 'The Night Train',
    lines: ["I didn't ask where it was going,", 'only if he had ever taken it.'],
    glyph: 'feather',
    name: 'First Fall',
    note: 'Fall in battle',
    goal: count('falls', 1),
  },
  {
    id: 'falls10',
    title: 'The Marble Hall',
    lines: ['The statues have stood here for ages.', 'I only stopped for an afternoon.'],
    glyph: 'feather',
    name: 'Ten Falls',
    note: 'Fall in battle 10 times',
    goal: count('falls', 10),
  },
  {
    id: 'falls50',
    title: 'Spin Cycle',
    lines: ['Midnight laundry, neon light,', 'and nothing to do but wait.'],
    glyph: 'feather',
    name: 'Fifty Falls',
    note: 'Fall in battle 50 times',
    goal: count('falls', 50),
  },
  {
    id: 'dashes500',
    title: 'Desert Wind',
    lines: ['The curtains ran ahead of me', 'every time the wind came in.'],
    glyph: 'wing',
    name: 'Quick Step',
    note: 'Dash 500 times',
    goal: count('dashes', 500),
  },

  // ---- 4. growing stronger, and what she picks up
  {
    id: 'level5',
    title: 'Match Point',
    lines: ['I ran for every ball,', "even the ones I couldn't reach."],
    glyph: 'rise',
    name: 'Level 5',
    note: 'Reach level 5',
    goal: count('level', 5),
  },
  {
    id: 'evolve1',
    title: 'Moonflowers',
    lines: ['I stopped to tie my shoe,', 'and the moonflowers opened.'],
    glyph: 'star',
    name: 'Evolution',
    note: 'Evolve for the first time (level 6)',
    goal: once('evolve.1'),
  },
  {
    id: 'evolve2',
    title: 'At the Wheel',
    lines: ['The clay goes where my hands go,', 'once I stop forcing it.'],
    glyph: 'star',
    name: 'Final Evolution',
    note: 'Reach your final evolution (level 11)',
    goal: once('evolve.2'),
  },
  {
    id: 'level20',
    title: 'The Lighthouse',
    lines: ['Up here, even the storm looks small,', 'and the light keeps its promise.'],
    glyph: 'rise',
    name: 'Level 20',
    note: 'Reach level 20',
    goal: count('level', 20),
  },
  {
    id: 'skillMax',
    title: 'The Tea House',
    lines: ['Shoes at the door, tea on the tray,', 'and rain on the blossoms outside.'],
    glyph: 'rune',
    name: 'Mastery',
    note: 'Raise a skill to its highest level',
    goal: once('skillMax'),
  },
  {
    id: 'gems1000',
    title: 'Rooftop Garden',
    lines: ['I planted seeds above the city,', 'just to see what would grow.'],
    glyph: 'gem',
    name: 'Gem Gatherer',
    note: 'Pick up 1,000 gems',
    goal: count('gems', 1000),
  },
  {
    id: 'dumpling',
    title: 'A Little Sparkle',
    lines: ['I tried it on, just to see.', 'Then I put it back, smiling.'],
    glyph: 'dumpling',
    name: 'First Bite',
    note: 'Eat a dumpling',
    goal: count('dumplings', 1),
  },
  {
    id: 'dumplingBoth',
    title: 'Under the Dome',
    lines: ['I held the star chart to the light', 'and found the ones he named for me.'],
    glyph: 'dumpling',
    name: 'Both Flavours',
    note: 'Eat a Rainbow Dumpling and a Sea Sphere',
    goal: all(['dumpling.0', 'dumpling.1']),
  },

  // ---- 5. Endless, and quiet days in the forest
  {
    id: 'endless5',
    title: 'The Record Shop',
    lines: ['I flipped through every record', 'until one cover felt like autumn.'],
    glyph: 'hourglass',
    name: 'Holding On',
    note: 'Last 5 minutes in one Endless run',
    goal: count('endless.seconds', 5 * 60, true),
  },
  {
    id: 'endless15',
    title: 'Above the Snow',
    lines: ['I wiped the fog from the glass', 'to see how far we had climbed.'],
    glyph: 'hourglass',
    name: 'The Long Night',
    note: 'Last 15 minutes in one Endless run',
    goal: count('endless.seconds', 15 * 60, true),
  },
  {
    id: 'endless30',
    title: 'The Flower Market',
    lines: ['I came for one bunch of flowers', 'and stayed until the stalls closed.'],
    glyph: 'moon',
    name: 'Until Dawn',
    note: 'Last 30 minutes in one Endless run',
    goal: count('endless.seconds', 30 * 60, true),
  },
  {
    id: 'endlessKills500',
    title: 'The Fitting',
    lines: ['Three mirrors, three of me,', 'and all of us agreed on this one.'],
    glyph: 'claw',
    name: 'One Long Fight',
    note: 'Defeat 500 monsters in one Endless run',
    goal: count('endless.kills', 500),
  },
  {
    id: 'mapReader',
    title: 'The Top Shelf',
    lines: ['The book I wanted was the highest one.', 'Of course it was.'],
    glyph: 'scroll',
    name: 'Map Reader',
    note: 'Read his map 10 times',
    goal: count('map', 10),
  },
  {
    id: 'elder',
    title: 'Lantern Light',
    lines: ['I drew the lantern back to shore,', "slowly, so the light wouldn't spill."],
    glyph: 'lantern',
    name: 'A Kind Word',
    note: 'Talk with the village elder',
    goal: count('elder', 1),
  },
  {
    id: 'hour1',
    title: 'Going Up',
    lines: ['The city lit up floor by floor', 'while I rose above it.'],
    glyph: 'hourglass',
    name: 'One Hour',
    note: 'Spend an hour in the forest',
    goal: count('played', 60 * 60, true),
  },
  {
    id: 'hours5',
    title: 'Washing Day',
    lines: ['Sun on the line, wind in the sheets.', 'An ordinary day, and a good one.'],
    glyph: 'leaf',
    name: 'Five Hours',
    note: 'Spend 5 hours in the forest',
    goal: count('played', 5 * 60 * 60, true),
  },
];

/** A monster as the tracker sees it (Enemies' Enemy). */
interface Foe {
  kind: string;
  isBoss: boolean;
  elite: boolean;
}

const KEY = 'meshyra.everyday';
/** The tracker writes itself down at most this often (seconds of play), and at once when a memory is found. */
const SAVE_EVERY = 3;

/** What counts toward the forty, and which are found. One for the whole game: `everyday`. */
export class Everyday {
  /** The counts: totals (kills, falls, gems, ...), bests (level, the best Endless run) and one-offs (1 = done). */
  private n: Record<string, number> = {};
  /** The memories found, and when (ms since 1970). */
  private got: Record<string, number> = {};
  private dirty = false;
  /** Seconds to the next once-a-second look, and looks to the next writing down. */
  private clock = 0;
  private saveIn = SAVE_EVERY;
  /** A boss fight she lost health in (since it started or was started over). */
  private flawed = new WeakSet<object>();
  /** A boss fight she fell in (since it started). */
  private fellIn = new WeakSet<object>();
  /** Told when a memory is found (the album's note). */
  onFound: ((def: EverydayDef) => void) | null = null;

  constructor() {
    this.load();
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.flush());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.flush();
      });
    }
  }

  has(id: string): boolean {
    return id in this.got;
  }

  /** How far along (have, of): capped at `of`. */
  progress(def: EverydayDef): [number, number] {
    return [Math.min(def.goal.of, this.have(def.goal)), def.goal.of];
  }

  private have(goal: Goal): number {
    if (goal.keys.length === 1) return this.n[goal.keys[0]] ?? 0;
    return goal.keys.filter((k) => (this.n[k] ?? 0) > 0).length;
  }

  // ------------------------------------------------------------ what she does (Game, Story, Boss)

  add(key: string, by = 1): void {
    this.n[key] = (this.n[key] ?? 0) + by;
    this.changed();
  }

  /** Kept only if it beats the last best. */
  best(key: string, value: number): void {
    if (value <= (this.n[key] ?? 0)) return;
    this.n[key] = value;
    this.changed();
  }

  mark(key: string): void {
    if (this.n[key]) return;
    this.n[key] = 1;
    this.changed();
  }

  /** A monster beaten. A boss (Thornmaw, or a Storm Lizard) not hurt by in its fight: flawless. */
  killed(e: Foe): void {
    if (e.kind === 'target') return;
    this.n.kills = (this.n.kills ?? 0) + 1;
    this.n[`kill.${e.kind}`] = (this.n[`kill.${e.kind}`] ?? 0) + 1;
    if (e.elite) this.n.elites = (this.n.elites ?? 0) + 1;
    if (e.isBoss || e.kind === 'spitter') {
      if (!this.flawed.has(e)) this.n[e.isBoss ? 'flawless.thornmaw' : 'flawless.lizard'] = 1;
      if (e.isBoss && this.fellIn.has(e)) this.n.comeback = 1;
    }
    this.changed();
  }

  /** A boss's fight starts, or starts over after she fell (Boss.spawn, Boss.restart): not hurt in it yet. */
  fightStarted(e: object): void {
    this.flawed.delete(e);
  }

  /**
   * She lost health (Game.onPlayerHurt). `bosses`: the bosses about, whose fights this spoils; `left`: her health
   * left, 0 … 1 (0: she fell).
   */
  hurt(bosses: object[], left: number): void {
    for (const b of bosses) this.flawed.add(b);
    if (left <= 0) {
      for (const b of bosses) this.fellIn.add(b);
      this.add('falls');
    } else if (left <= 0.1) this.mark('closeCall');
  }

  /**
   * Live play (Game.simulate): time in the forest; once a second, the path she is on and how far this Endless run
   * has gone; written down now and then.
   */
  tick(dt: number, path: PathId | null, endless: { seconds: number; kills: number } | null): void {
    this.n.played = (this.n.played ?? 0) + dt;
    this.dirty = true;
    this.clock += dt;
    if (this.clock < 1) return;
    this.clock = 0;
    if (path) this.n[`path.${path}`] = 1;
    if (endless) this.endlessRun(endless.seconds, endless.kills, false);
    this.check();
    if (--this.saveIn > 0) return;
    this.saveIn = SAVE_EVERY;
    if (this.dirty) this.save();
  }

  /** How far this Endless run has gone (also as it ends, Game.gameOver: the last second's kills count too). */
  endlessRun(seconds: number, kills: number, now = true): void {
    this.n['endless.seconds'] = Math.max(this.n['endless.seconds'] ?? 0, Math.floor(seconds));
    this.n['endless.kills'] = Math.max(this.n['endless.kills'] ?? 0, kills);
    this.dirty = true;
    if (!now) return;
    this.check();
    this.flush();
  }

  // ------------------------------------------------------------ found, and kept

  private changed(): void {
    this.dirty = true;
    this.check();
  }

  private check(): void {
    for (const d of EVERYDAY) {
      if (d.id in this.got || this.have(d.goal) < d.goal.of) continue;
      this.got[d.id] = Date.now();
      this.save();
      this.onFound?.(d);
    }
  }

  private flush(): void {
    if (this.dirty) this.save();
  }

  private save(): void {
    this.dirty = false;
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: 1, n: this.n, got: this.got }));
    } catch {
      /* private mode, or full: it is only kept for this visit */
    }
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const file = JSON.parse(raw) as { n?: Record<string, number>; got?: Record<string, number> };
      this.n = { ...(file.n ?? {}) };
      this.got = { ...(file.got ?? {}) };
    } catch {
      this.n = {};
      this.got = {};
    }
  }

  /** (tests) Everything back to nothing. */
  reset(): void {
    this.n = {};
    this.got = {};
    this.save();
  }
}

export const everyday = new Everyday();

/**
 * All balance data lives here: starters, enemies, boss, moves, upgrades,
 * spawning, camera and run economy. Change numbers here — game logic reads
 * them and never hard-codes balance.
 */

// ---------------------------------------------------------------- types

/** The protagonist. One id today; a later skin GLB swaps in through the models manifest, not through new ids. */
export type CreatureId = 'meshy';
export type EnemyKind = 'slime' | 'beetle' | 'wasp' | 'jelly' | 'spitter' | 'charger' | 'golem' | 'rockgolem' | 'rockthrower' | 'vine' | 'spark' | 'target' | 'boss';
export type ModelId = CreatureId | EnemyKind;
export type ElementType = 'ARCANE' | 'FIRE' | 'WATER' | 'GRASS' | 'ELECTRIC' | 'ROCK' | 'SHADOW';
export type RouteId = 'fire' | 'water' | 'electric';
export type MoveId = 'fireball' | 'burn' | 'venom' | 'orbit' | 'plasma' | 'waterShield' | 'frost' | 'necroVortex' | 'bloom' | 'frostRune' | 'thunder';
export type UpgradeId =
  | 'dmg'
  | 'rate'
  | 'speed'
  | 'hp'
  | 'proj'
  | 'magnet'
  | 'regen'
  | 'ult'
  | 'armor'
  | 'crit'
  | 'overheal';

export type BulletFx = 'fireball' | 'plasma' | 'disc' | 'laser' | 'lance' | 'tracer';
export type BulletPalette = 'gold' | 'water' | 'leaf' | 'electric' | 'earth' | 'arcane';

export interface StarterDef {
  id: CreatureId;
  name: string;
  species: string;
  type: ElementType;
  typeColor: string;
  /** Emoji used for the portrait and start-screen avatar. */
  face: string;
  avatarBg: string;
  blurb: string;
  chips: string[];
  hp: number;
  damage: number;
  /** Seconds between basic-attack volleys. */
  fireRate: number;
  speed: number;
  projectiles: number;
  magnet: number;
  basic: {
    name: string;
    icon: string;
    color: number;
    speed: number;
    size: number;
    /** The pixel-art effect drawn for each shot: which effect, its colour ramp, and its size on screen. */
    bullet: { fx: BulletFx; palette?: BulletPalette; scale: number };
  };
  /** Procedural fallback colours. */
  color: number;
  accent: number;
  /** Innate traits (optional). */
  crit?: number;
  armor?: number;
  /** Enemies each basic shot passes through before stopping. */
  pierce?: number;
}

export interface EnemyDef {
  kind: Exclude<EnemyKind, 'boss'>;
  name: string;
  hp: number;
  hpPerSecond: number;
  speed: number;
  speedJitter: number;
  speedPerSecond: number;
  contactDamage: number;
  xp: number;
  /** Seconds into the run before this enemy can spawn. */
  appearsAt: number;
  /** Roll chance once unlocked (slime is the default when no roll succeeds). */
  chance: number;
  scale: number;
  flying: boolean;
  /** Distance at which it touches the player. */
  contactRadius: number;
  /** Radius used for projectile hits and separation. */
  bodyRadius: number;
  /** Default 'chase'. 'ranged' keeps its distance and spits; 'charge' winds up and dashes. */
  behavior?: 'chase' | 'ranged' | 'charge' | 'swarm' | 'burst' | 'ram';
  /**
   * For `ram` (the crystal boar): before every charge it paws the ground with its right forefoot for `paw` seconds,
   * facing her, then charges straight at where Meshy is, at `speed` m/s, on through her and `passBy` metres beyond (never more
   * than `most` in all); passing through her it hurts `damage`, once a charge. Then it skids for `skid` seconds,
   * turns round to her over `turn` seconds, paws again, and charges again; and so on until it dies.
   */
  ram?: { paw: number; speed: number; passBy: number; most: number; skid: number; turn: number; damage: number };
  /** A little boss (the storm lizard): its health shows in the boss bar while it is near and no real boss is, it is never made an elite, and it does not swell when hit. */
  miniBoss?: boolean;
  /** Its level tag says "Lv ???" (in a colour of its own) instead of its level, which is kept as it is (LevelTags). */
  levelHidden?: boolean;
  /**
   * A little boss's two moves besides its own attack (the storm lizard):
   *  sweep  when Meshy comes within `reach` metres it crouches, a ring `radius` wide is marked round it, and after
   *         `windup` seconds it spins round once in `spin` seconds, its tail lashing out: `damage` to her if she is
   *         inside the ring when the tail comes round (half way through the spin). Not again for `cooldown`.
   *  storm  every `every` seconds (the first `first` seconds after it comes), in place of its lightning, it calls a
   *         storm: `bolts` rings, one where she stands and the rest round her up to `spread` metres off, falling one
   *         after another `gap` seconds apart from when its attack comes down; each `radius` wide, `damage` each.
   *         With `centre` it is a thunder cage instead (2026-12-20): the `bolts` rings stand in a circle `spread`
   *         metres round her, with gaps between them, and fall together (`gap` apart, a flicker); `centre.after`
   *         seconds later a wider one (`centre.radius`, `centre.damage`) falls on the middle. She gets out through a
   *         gap, or stands in the band between the circle and the middle.
   *         `field`: where the middle one falls, the sandbox's storm field (雷暴·落雷领域, `stormfield`, which she does
   *         not use) stands `seconds`, `radius` round, `damage` to her every `tick` seconds she is in it; drawn at
   *         `size` (its dark middle then matches `radius`: at full size its swirl spreads to about 7 m).
   *  lance  (2026-12-20, "you can use the skill that main char not using, like frost lance": the sandbox's Storm
   *         Lance, `thunder`, not one of hers) every `every` seconds (the first `first` after it comes), when she is at
   *         least `min` metres off, in place of its lightning: it rears up, a lane `width` wide is marked from its
   *         snout through where she stands to `beyond` metres past her, and `windup` seconds later the lance flashes
   *         down it: `damage` to her if she is in the lane. She steps out of it sideways.
   *  overcharge  below `below` of its health (once): its moves and its lightning come round `quicker` times as fast,
   *         and it crackles with lightning every `crackle` seconds.
   */
  skills?: {
    sweep?: { reach: number; radius: number; windup: number; spin: number; damage: number; cooldown: number };
    storm?: {
      every: number; first: number; bolts: number; spread: number; gap: number; radius: number; damage: number;
      centre?: { radius: number; after: number; damage: number };
      field?: { radius: number; seconds: number; tick: number; damage: number; size: number };
    };
    lance?: { every: number; first: number; min: number; windup: number; width: number; beyond: number; damage: number };
    overcharge?: { below: number; quicker: number; crackle: number };
  };
  /** How fast its clips play against their own pace (a big beast's stride is slow): 1 is as made. */
  pace?: number;
  /**
   * For `burst`: it floats after the player, and within `trigger` metres it stops and swells for `windup` seconds
   * (to `1 + swell` times its size), then bursts: `damage` to her if she is within `radius`, and it leaves a pool
   * of poison on the ground (`pool`: how wide, how many seconds it lasts, and `damage` every `tick` seconds she
   * stands in it). It is spent in the bursting (no XP); shot down first, it only dies.
   */
  burst?: { trigger: number; windup: number; swell: number; radius: number; damage: number; pool: { radius: number; seconds: number; tick: number; damage: number } };
  /**
   * For `swarm`: it comes as a group of `group[0]` to `group[1]`, set off `from` metres away and up to `spread`
   * metres apart, and the whole group flies a straight line at `speed` m/s toward where the player stood when it
   * set off, `height` metres above the ground. One that touches her hurts her and is spent (it bursts); the rest
   * fly on by, and `passBy` metres past her they shrink away over `fade` seconds. They fly over everything.
   */
  swarm?: { group: [number, number]; from: number; spread: number; speed: number; height: number; passBy: number; fade: number };
  /**
   * For `ranged`: a thrown rock in place of the spitter's bolt. It keeps between `keepMin` and `keepMax` metres
   * off, and throws when Meshy is within `range`, every `cooldown` seconds. The rock leaves its hand `release`
   * seconds into the throw, from `hand` (metres in front of it and above the ground, at its full size), and is
   * lobbed at where she stands THEN: it flies at `speed` m/s, `peak` metres above a straight line at its highest,
   * and hurts `damage` if she is within `radius` of it when it comes down (so it is dodged by moving on).
   * With `projectile: 'spike'` it is a small black spike instead (`rock` its length): it flies dead straight at
   * `speed` toward where she is when it leaves, no arc, and hurts anything it passes within `radius` of.
   * With `projectile: 'thunder'` nothing is thrown: as the attack begins, a ring `radius` wide is marked on the
   * ground where she stands, and `release` seconds later lightning falls in it, hurting `damage` if she is still
   * inside (`speed`, `peak`, `hand` and `rock` are not used).
   */
  /** (`lead`, for 'thunder': a second ring where she will be in that many seconds at the pace she is going.) */
  ranged?: { keepMin: number; keepMax: number; range: number; cooldown: number; release: number; hand: [number, number]; speed: number; peak: number; radius: number; damage: number; rock: number; projectile?: 'rock' | 'spike' | 'thunder'; lead?: number };
  /**
   * A flier that is never two alike (the crystal wasp): each one, as it is made, draws its own height over the
   * ground (`base`, metres), how far it rises and falls about that (`amp`) and how often (`bob`, times a second),
   * and the little path it flies as it goes about its business (`radius` metres, `turn` laps a second): a circle,
   * a figure of eight or a wandering curve, turned any way, flown one way round or the other, from a point on it of
   * its own. Its wing beat and its flying speed are each its kind's give or take `vary` (0.3: 30%).
   */
  hover?: { base: [number, number]; amp: [number, number]; bob: [number, number]; radius: [number, number]; turn: [number, number]; vary: number };
  /** For `charge`: its own rush, where it differs from the boar's (CHARGER). */
  charge?: { triggerRange: number; windup: number; dashTime: number; dashSpeed: number; rest: number };
  /** Small slimes released on death. */
  splits?: number;
}

export interface MoveDef {
  id: MoveId;
  name: string;
  icon: string;
  /** e.g. "Special · Shockwave" */
  classText: string;
  shortName: string;
  desc: string;
  damagePerLevel: number;
  /** 0 = always on (orbit). */
  cooldown: number;
  cooldownPerLevel: number;
  maxLevel: number;
  /** Not offered before this player level. */
  minPlayerLevel: number;
  color: string;
  stripes: [string, string];
  /** Only offered once this cultivation route is unlocked. Unset = plain magic, always available. */
  route?: RouteId;
  /** Card label for the number ("Damage" unless set, e.g. "Heal"). */
  damageLabel?: string;
  /** Shown after the number on a new card, e.g. "per tick". */
  damageNote?: string;
}

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  icon: string;
  desc: string;
  category: UpgradeCategory;
  /** Card sub-line for a brand-new pick. */
  newSub: string;
  maxStacks: number;
}

export type UpgradeCategory =
  | 'Damage'
  | 'Speed'
  | 'Mobility'
  | 'Survival'
  | 'Build'
  | 'XP'
  | 'Ultimate'
  | 'Vitamin';

// ---------------------------------------------------------------- protagonist

/**
 * Free-mode switch. Chapter 1 has no timed boss: Thornmaw only wakes after the rune puzzle and
 * the memory playback. Turning this on brings back the old endless arena (timed spawns and a
 * boss every BOSS.interval seconds) as a second mode on the start screen. Off in this build.
 */
export const TIMED_BOSS_FREE_MODE = false;

export const STARTER_ORDER: CreatureId[] = ['meshy'];

export const STARTERS: Record<CreatureId, StarterDef> = {
  meshy: {
    id: 'meshy',
    // (the name shown, on the HUD; Meshy until 2026-12-20, "change main char name meshy to meshyra")
    name: 'Meshyra',
    species: 'Mage',
    type: 'ARCANE',
    typeColor: '#e9c46a',
    face: '🪄',
    avatarBg: '#3a3016',
    blurb: 'An apprentice mage who casts bare-handed. She starts with a small fire bolt; the Fire route answers her once the first seal is open.',
    chips: ['DMG 31', 'HP 100'],
    hp: 100,
    /** Per shot. With `fireRate` (seconds between shots) this is the same damage per second as the old bolt (16 every 0.72 s). */
    damage: 31,
    fireRate: 1.4,
    /** Units per second at a run. A person-sized stride for a 1.8-unit-tall character seen up close. */
    speed: 4.6,
    projectiles: 1,
    magnet: 3.2,
    basic: { name: 'Fire Bolt', icon: '🔥', color: 0xffb060, speed: 16, size: 0.24, bullet: { fx: 'plasma', palette: 'gold', scale: 0.62 } },
    color: 0xf4efe2,
    accent: 0xe9c46a,
  },
};

/**
 * Meshy's GLB (public/assets/meshy.glb), built from the Mixamo FBX files by tools/blender/build_meshy.py.
 * Each state lists the clip names it accepts, first match wins — the newer names from the build script
 * first, then the names inside the earlier "v2" file, so either GLB works with no code change.
 * A state with no matching clip is simply skipped (walk borrows the run clip, slowed down).
 */
/**
 * Which model plays the heroine: Meshyra. With more than one in `choices`, the player picks one in Settings or on the
 * pause screen (remembered in this browser); with one, those pickers are not shown. `?model=maiden`, `?model=meshy`
 * (or any key of `files`) in the address overrides it. All use Mixamo bone names; their clips differ, and MESHY.clips
 * lists the names for each state.
 */
export const HEROINE = {
  default: 'meshyra' as HeroineKey,
  /**
   * meshyra.glb is the heroine who was called Inkwash until 2026-12-20 ("move old meshyra to backup folder. and rename
   * inkwash to meshyra"): built by tools/blender/meshyra/build.py (the folder was tools/blender/inkwash until later that
   * day; the files in it keep their names) from her Auto-Rig Pro character file, with the old Meshyra's clips
   * retargeted onto her skeleton, and her Mixamo clips.
   * The old Meshyra (the black blossom gown), her hair and her build scripts: backups/old-meshyra-2026-12-20/.
   * maiden.glb and meshy.glb, never offered, are in backups/unused-assets-v1.0-2026-12-20/public/assets/ since v1.0 (2026-12-20); only
   * those in `choices` are played (models.ts), so they are not looked for.
   */
  files: {
    meshyra: './assets/meshyra.glb',
    maiden: './assets/maiden.glb',
    meshy: './assets/meshy.glb',
  },
  /** Old names still understood (an address's `?model=`, or a pick remembered in this browser): Inkwash is Meshyra now. */
  aliases: { inkwash: 'meshyra' } as Record<string, HeroineKey>,
  /**
   * Hair that moves strand by strand (strandHair.ts), for a heroine that has it. Off since 2026-12-08. (The old
   * Meshyra's groom, its strands and the model with only the scalp are in backups/old-meshyra-2026-12-20/.)
   */
  strands: {} as Partial<Record<HeroineKey, string>>,
  /** The ones offered in the game, in this order, with the name shown. (One: the pickers are not shown.) */
  choices: [{ key: 'meshyra', name: 'Meshyra', look: 'Ink-print jacket, sheer side ribbons' }] as { key: HeroineKey; name: string; look: string }[],
};
export type HeroineKey = 'meshyra' | 'maiden' | 'meshy';

/**
 * Hair that moves strand by strand (strandHair.ts; the strands come from tools/blender/meshyra/groom.py). Every strand
 * is a chain of points: its root rides on her head, the rest swing on their own (position-based, in world space, a
 * few steps a frame), each segment keeping its length, pulled back toward the strand's styled shape and kept out of
 * her body. After the way the any-hair WebGPU demo moves its strands (github.com/baitouwuya/any-hair, Apache-2.0).
 * Distances are metres in the game; per-point values go root to tip.
 */
export const STRAND_HAIR = {
  /** Steps a frame (a frame is cut to 1/30 s at most). */
  substeps: 2,
  /** m/s². The styled hair already hangs as it should with her head up: that much of gravity, turned with her head,
   *  is taken off (`balance`), so it sags only by the rest and falls fully as she tilts her head. */
  gravity: 9.81,
  balance: 0.85,
  /** Slowing in the air, per second: what makes it stream behind her as she runs. */
  air: 1.8,
  /** Each step, how far each point moves toward where its strand's shape puts it (`local`: the styled bend from the
   *  segment before, so a strand keeps its curve but swings as a whole; the first segment is held to her head), and
   *  toward its styled place on her head (`global`, slight: it keeps the volume). Root first. Looser (0.2 at the
   *  root, 0.04 to her head) and the hair blew out round her like a pom-pom as she ran. These (2026-12-07): the tips
   *  move 8 cm on average (23 at most) running, 11 (27) in a sharp turn, and settle in about a second. */
  local: [1, 0.45, 0.6, 0.5, 0.45, 0.4, 0.35, 0.3, 0.25, 0.2],
  global: [1, 0.12, 0.03, 0.01, 0.005, 0.003, 0.002, 0.0015, 0.001, 0.001],
  /** How much of each point's length fix is passed back as speed to the point before it (dynamic follow-the-leader:
   *  without it a strand is dragged stiffly from its root). */
  follow: 0.9,
  /** No point faster than this (m/s): a jolt (a dash, a teleport) cannot fling the hair. */
  maxSpeed: 14,
  /** Kept this far out of her body (m) beyond the colliders, but never pushed past where the strand lies at rest. */
  margin: 0.01,
  /** The colliders (hair.py's, made for chains of bones) at this size, by the bone that carries them: her arms are
   *  slimmer than her sleeves at the shoulder, where the hair lies (at full size her idle arms pushed it out 9 cm). */
  colliderScale: { Arm: 0.6 } as Record<string, number>,
  /** Her head moving further than this in one frame (m) is a jump cut: the hair is put back on her as styled. */
  resetJump: 0.6,
};

/**
 * Spring bones (see springBones.ts): skirt, train, hair and tassels that follow the body instead of being animated.
 * Lengths are metres on the model as authored (she is 1.9 tall there); they scale with her.
 *
 *   stiffness  pull back toward the modelled pose (higher = stiffer, settles sooner)
 *   drag       share of its motion a bone loses to the air each step (higher = trails further behind a runner)
 *   gravity    extra pull straight down
 *   radius     how thick the bone counts as when it meets a leg
 *   maxDeg     furthest it may swing from its pose
 */
export const SPRING = {
  /** The step the numbers below are given for; a frame is one step of its own length, at most `maxSteps` of these. */
  step: 1 / 60,
  maxSteps: 3,
  /** Hips to head on the model as authored, metres: measured again in the world to find how big she stands. */
  hipsToHead: 0.445,
  /** ...and on a rig that has this group (Meshyra: she is authored larger). It was taken as 0.445 for her too, so
   *  every pull on her cloth and hair was twice what its numbers said (ribbon and sleeve are doubled to stay as tuned). */
  hipsToHeadFor: { bob: 0.91 },
  /** Moved more than this in one frame = placed somewhere new: everything settles instead of whipping across. */
  teleport: 2.5,
  groups: {
    /** The long sheer skirt: loose and light. Lags a step behind at a walk, streams back at a run. */
    train: { stiffness: 3.0, drag: 0.16, gravity: 0.7, radius: 0.03, maxDeg: 62, collide: true },
    /** The dark dress and its slit panel: fitted, so it only gives a little, and the thighs push it. */
    hem: { stiffness: 10, drag: 0.3, gravity: 0, radius: 0.012, maxDeg: 26, collide: true },
    /** The jade ornament and tassels at her hip. */
    charm: { stiffness: 4.5, drag: 0.2, gravity: 1.2, radius: 0.02, maxDeg: 55, collide: true },
    /** The loose strands either side of her face. */
    hairL: { stiffness: 5.5, drag: 0.24, gravity: 0.5, radius: 0.01, maxDeg: 48, collide: false },
    hairR: { stiffness: 5.5, drag: 0.24, gravity: 0.5, radius: 0.01, maxDeg: 48, collide: false },
    /** The red tassel in her hair. */
    tassel: { stiffness: 3.2, drag: 0.18, gravity: 1.4, radius: 0.01, maxDeg: 60, collide: false },
    /** The bun: it only nods. */
    bun: { stiffness: 30, drag: 0.5, gravity: 0, radius: 0.02, maxDeg: 7, collide: false },
    /** Meshyra's sheer side ribbons (three chains a side, hung from her waist, one ribbon down the outside of each
     *  leg): light and trailing. */
    // (little gravity: they hang down the outside of her wide trousers, which lean out from her waist; pulled
    //  straight down they hung inside the cloth)
    // (solved as her hair is, with `damping`: as loose cloth on her sides they flailed a metre fore and aft at a walk)
    // Her legs push them (`collide`): one hangs down the outside of each leg, and a sidestep swung the leg out through
    // it. `capsules` gives her legs' size for this group: her wide trousers, not the bare leg the others are sized for.
    // `outside`: each stays on the outer side of its own leg (a leg swung far out left it hanging between her legs).
    ribbon: { stiffness: 0.23, drag: 0.004, gravity: 0, radius: 0.02, maxDeg: 40, collide: true, outside: true, capsules: { UpLeg: 0.125, Leg: 0.125 }, damping: 0.12, inertia: 0.5, calm: 0.1, vary: 0.25, smooth: 0.03 },
    /**
     * Meshyra's bob: seven chains round her head, two bones each (0 and 6 by her temples, 1 and 5 at her ears, 2 3 4
     * round the back). A group with `damping` is solved as hair (see springBones.ts): a damped spring about its
     * pose, moved by her speeding up, slowing and turning, not by each footfall.
     *   stiffness  the pull to its pose: this swings about 1.9 times a second (her run's bounce is nearer 5)
     *   damping    share of its swing lost each step: it goes past once and has settled within a second
     *   inertia    how far it lags when she speeds up or slows (0: none)
     *   calm       seconds: quicker body motion than this (a footfall) carries the hair with it instead of shaking it
     *   drag       seconds: at speed it leans back by what she covers in this long (0.002: 1.2 cm at a run)
     *   soft       chain by chain: how loose (stiffness is divided by it; drag and maxDeg multiplied, inertia by its
     *              square). Her temples move least, her ears more, the back most.
     *   vary       each bone's stiffness and damping differ by up to this share, so no two swing in step
     *   smooth     seconds: the swing is shown rounded off by this much, in her head's frame
     */
    bob: { stiffness: 0.22, drag: 0.002, gravity: 0, radius: 0.01, maxDeg: 14, collide: false, damping: 0.27, inertia: 0.14, calm: 0.2, soft: [0.65, 1, 1.3, 1.5, 1.3, 1, 0.65], vary: 0.2, smooth: 0.07 },
    /** Her jacket's full sleeves: one bone a forearm carrying the cloth that stands off the arm. A soft lag. */
    sleeve: { stiffness: 1.2, drag: 0.07, gravity: 0.4, radius: 0.01, maxDeg: 16, collide: false },
  },
  /** What cloth may not pass through: a capsule from one bone to the next, on each side named. */
  capsules: [
    { from: 'UpLeg', to: 'Leg', radius: 0.088, sides: ['Left', 'Right'] },
    { from: 'Leg', to: 'Foot', radius: 0.062, sides: ['Left', 'Right'] },
    // (a rig with no Spine1 uses the next bone up)
    { from: 'Hips', to: 'Spine1', or: 'Spine2', radius: 0.118, sides: [''] },
  ],
};

export const MESHY = {
  targetHeight: 1.8,
  clips: {
    idle: ['Idle', 'Idle_4'],
    /** Every one of these the model has is an idle: one is picked at random each time she comes to a stop. */
    idles: ['Idle', 'Idle_1', 'Idle_2', 'Idle_3'],
    /** `Walk` is baked from the run clip at 62% speed, with a walker's half-closed hands. */
    walk: ['Walk', 'Walking', 'Walking_Woman', 'Run_Slow'],
    run: ['Run', 'Running', 'Run_03'],
    /** Basic bolts alternate between these one-handed casts. */
    cast: ['Cast', 'Cast_Alt', 'mage_soell_cast_4', 'Attack_1H_01', 'Attack_1H_02', 'Attack_1H_03'],
    /** Full casts: Fireball, a rune activation, the Ultimate. Falls back to the first basic cast. */
    castArea: ['Cast_Area', 'Area_2H_01'],
    /**
     * Footwork from Mixamo's Locomotion Pack (FOOTWORK below says when each plays). A heroine without one of these
     * simply does not do that: she keeps her normal pace, turns as she always did, and has no jump.
     */
    stroll: ['Walk_Slow'],
    strafeLeft: ['Strafe_Left'],
    strafeRight: ['Strafe_Right'],
    strafeLeftWalk: ['Strafe_Left_Walk'],
    strafeRightWalk: ['Strafe_Right_Walk'],
    turnLeft90: ['Turn_Left_90'],
    turnRight90: ['Turn_Right_90'],
    turnLeft: ['Turn_Left'],
    turnRight: ['Turn_Right'],
    jump: ['Jump'],
    pickup: ['Pick_Up', 'Picking_Up', 'Picking Up'],
  },
  /**
   * Which cast gesture each skill plays (Meshyra's fifteen Mixamo gestures: four one-handed, eleven two-handed).
   * A skill whose clip the model does not have falls back to `clips.cast` / `clips.castArea` above, which is
   * what the earlier heroines use. The basic Fire Bolt takes the listed ones in turn.
   */
  gestures: {
    bolt: ['Attack_1H_01', 'Attack_1H_02', 'Attack_1H_03'],
    fireball: 'Attack_1H_09',
    cinder: 'Cast_2H_Spell_01',
    ring: 'Area_2H_01',
    ultimate: 'Area_2H_02',
    rune: 'Cast_2H_Spell_01',
    venom: 'Attack_2H_01',
    plasma: 'Attack_2H_02',
    waterShield: 'Attack_2H_03',
    frost: 'Attack_2H_04',
    necroVortex: 'Attack_2H_05',
    bloom: 'Attack_2H_06',
    mist: 'Attack_2H_07',
    thunder: 'Attack_2H_08',
  } as { bolt: string[] } & Record<string, string | string[]>,
  /**
   * Casts played as they were animated: on her whole body (hips and legs too, not only from the spine up) and from
   * first frame to last at their own speed (not the short part round the release, quickened). For a gesture that is
   * a whole-body move: Mixamo's Magic Heal turns her side-on and shifts her weight, and from the spine up alone, in
   * 1.1 s, it is a different pose. Her legs join in only if she is standing still when the cast begins, and let go
   * if she sets off; on the move it is her upper body only, as every other cast.
   */
  asAnimated: ['Attack_2H_06'],
  /**
   * Every cast on her whole body: standing still as a cast begins, her legs and hips play the clip too (the same
   * part of it, at the same speed, as her upper body), and let go if she sets off. False: only the casts in
   * `asAnimated` do. (A cast on the move is always from the spine up: her legs are running.)
   */
  castWholeBody: true,
  /**
   * Her fighting idle ("Idle 1" in the Idles list): in combat (a foe within `range` metres, and `linger` seconds after
   * the last one has gone) she stands in `clip` every time and stays in it; out of combat she never uses it, and takes
   * one of her other idles at random each time she stops. `range` is her attack's reach (BASIC_ATTACK.maxRange):
   * whenever there is a foe she can be firing at, she is in combat. (It was 18 until 2026-12-19, asked "when in combat
   * only make idle 1 available": firing at foes 18 to 32 m off, she still took her easy idles.)
   */
  combatIdle: { clip: 'Idle_1', range: 32, linger: 4 },
  /** Seconds her legs take to join a whole-body cast and to leave it. */
  asAnimatedBlend: 0.18,
  /** How a two-handed gesture's release moment is found: these by the hands flung widest apart, the rest by both hands thrust furthest forward. */
  spreadGestures: ['Cast_Area', 'Area_2H_01', 'Area_2H_02'],
  crossFade: 0.15,
  /** Below this fraction of full speed she walks instead of runs. */
  walkBelow: 0.6,
  /**
   * Stride clips (run, walk) are made to loop by the game (closeLoop in models.ts): if a clip's last frame is
   * more than `fineDeg` off its first on any bone, the clip is ended where it next matches its start, searched
   * from `searchFrom` of its length on; a match worse than `giveUpDeg` is not used.
   */
  loop: { fineDeg: 2, searchFrom: 0.35, giveUpDeg: 14 },
  /** …and only after moving that slowly for this many seconds, so setting off and turning round stay a run. */
  walkAfter: 0.4,
  /** Playback rate of the run clip when it stands in for a missing walk clip. */
  borrowedWalkRate: 0.62,
  /** Seconds one basic-bolt cast takes on screen, and how much of the clip around the hand thrust it shows. */
  castSeconds: 0.62,
  castWindow: [0.42, 0.48],
  /** The same for a full cast. */
  fullCastSeconds: 1.1,
  fullCastWindow: [0.95, 0.75],
  /** Evolution makes her aura and reach grow, not her body: these are gentle. */
  evolutionScales: [1, 1.06, 1.12],
  /**
   * Baked hair (the old Meshyra's hair.py Wuxia hair, or groom.py with MOTION 'baked', in backups/old-meshyra-2026-12-20/;
   * her own hair moved strand by strand
   * instead: STRAND_HAIR): its own bones in her skeleton, moved by baked clips played on
   * top of her body's. Walk and run loop in step with her legs; she stops and the hair falls back (`Stop`, once),
   * then hangs (`Idle`); `Jump` is played once by the jump test (she has no jump in the game). How long each
   * takes to blend in, seconds.
   */
  hair: {
    clips: { idle: 'Hair_Idle', walk: 'Hair_Walk', run: 'Hair_Run', stop: 'Hair_Stop', jump: 'Hair_Jump' },
    fade: { idle: 0.45, walk: 0.3, run: 0.3, stop: 0.12, jump: 0.08 },
    /**
     * The clips are baked without gravity: they hold the hair as it hangs from her head held up, and it turns with
     * her head. Her second idle looks down (55°) and the third up and to the side (up to 28°, rolling 38°): long hair
     * would swing up over her face. Each frame its chains are turned back toward hanging, by this much of her head's
     * tilt from upright (0: as baked; 1: straight down from where they leave her head, which kinks at the roots).
     */
    hang: 0.75,
  },
};

/** Bare-hand casting: the glow builds in the palm, a small circle flares, the spell leaves from in front of the hand. */
/**
 * Hands. The finger poses and the wrists' own motion are baked into every clip in Blender
 * (tools/blender/build_meshy.py); the game only blends them and adds a small spring at the wrist.
 */
export const HANDS = {
  /** Seconds over which wrists and fingers change to a new clip's pose — their own blend, apart from the body's. */
  blend: 0.15,
  /** In a cast clip, when the casting hand starts and finishes opening, in clip seconds from the release (as baked). */
  castOpenFrom: -0.3,
  castOpenDone: -0.08,
  /** Wrist spring on top of the clip: the hand arrives late when the forearm swings or stops, and overshoots a little. */
  spring: {
    enabled: true,
    /** How far the hand trails per unit of forearm speed (seconds); the spring's own response adds the delay and the overshoot. */
    trailSeconds: 0.022,
    maxDeg: 8,
    stiffness: 620,
    damping: 21,
    /** Forearm turning slower than this (radians a second) moves nothing — a quiet arm leaves the wrist still. */
    quietBelow: 1.2,
    fullAbove: 3,
  },
};

export const CAST = {
  /**
   * What is drawn on her as she casts, besides the skill's own effect and the flame on her hand: `palm` the glow in
   * her casting hand with the small circle round it, `feet` the gold circle under her (full casts: a rune activation).
   * Both are off for now (2026-12-18, a trial: "let me see how it work"); set them true to have them back. The cast's
   * timing does not depend on them.
   */
  show: { palm: false, feet: false },
  /** Seconds from the start of a cast to the spell leaving the palm. */
  release: 0.2,
  palmForward: 0.35,
  glowSize: 0.12,
  circleSize: 0.7,
  feetCircleRadius: 1.5,
  colors: { bolt: 0xfff1b8, fire: 0xff5a26, water: 0x3aa0ff, electric: 0xe8d44a } as Record<'bolt' | RouteId, number>,
  /**
   * Casting at something to her side or behind while she runs: her upper body turns toward it and her legs keep
   * running her way. The turn is shared out from her waist to her head (`share`, by the end of each bone's name; a
   * rig without one of them shares its part among the rest), never more than `maxDeg` in all: a target further round
   * is cast at over her shoulder. It comes in over `inSeconds`, is held `holdSeconds` after the cast (so quick bolts
   * one after another do not swing her to and fro) and goes back over `outSeconds`. A one-handed cast uses the hand
   * nearer the target when the clips offer one.
   */
  twist: { maxDeg: 95, share: { Spine: 0.2, Spine1: 0.15, Spine2: 0.25, Neck: 0.15, Head: 0.25 } as Record<string, number>, inSeconds: 0.12, holdSeconds: 0.35, outSeconds: 0.3 },
};

export interface RouteDef {
  id: RouteId;
  name: string;
  icon: string;
  color: string;
  ultimate: string;
  blurb: string;
  /** Playable in this build. Water and Electric are scaffolding for later chapters. */
  inBuild: boolean;
}

/** The three cultivation routes, in the order the teacher taught them. Grass and Wind are not in this build. */
export const ROUTE_ORDER: RouteId[] = ['fire', 'water', 'electric'];
export const ROUTES: Record<RouteId, RouteDef> = {
  fire: { id: 'fire', name: 'Flame', icon: '🔥', color: '#ff6a2a', ultimate: 'Inferno Burst', blurb: 'Burst, burn and area explosions.', inBuild: true },
  water: { id: 'water', name: 'Tide', icon: '💧', color: '#3aa0ff', ultimate: 'Abyss Tide', blurb: 'Control, slow and healing.', inBuild: false },
  electric: { id: 'electric', name: 'Volt', icon: '⚡', color: '#c9a2ff', ultimate: 'Storm Surge', blurb: 'Speed, chain lightning and crits.', inBuild: false },
};

/** The basic attack levels up on its own every N player levels. */
export const BASIC_ATTACK = {
  everyLevels: 4,
  damagePerLevel: 0.15,
  sizePerLevel: 0.12,
  maxRange: 32,
  /** Seconds a shot flies: with the shot's speed (16) this is its reach. */
  life: 2.0,
  /**
   * The basic shot is drawn as a small fireball (the key-3 Fireball's flame, at this size); like every fireball
   * it simply goes out when it lands. That is its look only: it still hits one enemy, can crit and pierce, cracks
   * stone, and does not count as fire — vine armour still needs the real Fireball.
   */
  flameSize: 0.45,
  hitRadius: 1.15,
  spread: 0.16,
};

// ---------------------------------------------------------------- enemies

export const ENEMIES: Record<Exclude<EnemyKind, 'boss'>, EnemyDef> = {
  /**
   * The practice target in the courtyard (PRACTICE_TARGET): the yard's training dummy, there to cast at. It never
   * moves, touches or hurts her, is never rolled by the spawner, gives nothing, and never dies (its health fills
   * again). Not a monster: see PRACTICE_TARGET for how the game leaves it out where that matters.
   */
  target: {
    kind: 'target',
    name: 'Practice Target',
    hp: 500,
    hpPerSecond: 0,
    speed: 0,
    speedJitter: 0,
    speedPerSecond: 0,
    contactDamage: 0,
    xp: 0,
    appearsAt: Infinity,
    chance: 0,
    scale: 1,
    flying: false,
    contactRadius: 0,
    bodyRadius: 0.45,
  },
  slime: {
    kind: 'slime',
    name: 'Gloom Slime',
    hp: 18,
    hpPerSecond: 1.1,
    speed: 3.4,
    speedJitter: 0.7,
    speedPerSecond: 0.012,
    contactDamage: 10,
    xp: 1,
    appearsAt: 0,
    chance: 1,
    scale: 1,
    flying: false,
    contactRadius: 1.25,
    bodyRadius: 0.65,
  },
  /**
   * The leafwing beetle (it took the Husk Beetle's place): a swarm of little leafy fliers that rushes past in a
   * straight line (`swarm`). Each that touches Meshy hurts her and is spent; the rest fly by and are gone.
   */
  beetle: {
    kind: 'beetle',
    name: 'Leafwing Beetle',
    hp: 12,
    hpPerSecond: 0.5,
    speed: 8.5,
    speedJitter: 0,
    speedPerSecond: 0,
    contactDamage: 7,
    xp: 1,
    appearsAt: 55,
    chance: 0.12,
    scale: 1,
    flying: true,
    contactRadius: 1.0,
    bodyRadius: 0.55,
    behavior: 'swarm',
    swarm: { group: [4, 6], from: 24, spread: 1.7, speed: 8.5, height: 0.9, passBy: 14, fade: 0.5 },
  },
  /**
   * The crystal wasp (it took the Spore Wasp's place): it hovers off at a distance, curls its abdomen under and
   * shoots small black spikes that fly fast and straight at Meshy (`ranged`, `projectile: 'spike'`).
   */
  wasp: {
    kind: 'wasp',
    name: 'Crystal Wasp',
    hp: 22,
    hpPerSecond: 0.9,
    speed: 4.6,
    speedJitter: 0.6,
    speedPerSecond: 0.01,
    contactDamage: 5,
    xp: 2,
    appearsAt: 105,
    chance: 0.28,
    scale: 1,
    flying: true,
    contactRadius: 1.1,
    bodyRadius: 0.6,
    behavior: 'ranged',
    ranged: { keepMin: 7, keepMax: 11, range: 16, cooldown: 2.4, release: 0.35, hand: [0.15, 0.15], speed: 24, peak: 0, radius: 0.7, damage: 8, rock: 0.45, projectile: 'spike' },
    hover: { base: [0.5, 2.0], amp: [0.3, 1.2], bob: [0.18, 0.45], radius: [0.6, 1.8], turn: [0.1, 0.28], vary: 0.3 },
  },
  /**
   * The blast jelly (it took the Twin Jelly's place): a crowned jellyfish that floats after Meshy, swells up when
   * it reaches her and bursts, leaving a pool of poison on the ground (`burst`).
   */
  jelly: {
    kind: 'jelly', name: 'Blast Jelly', hp: 26, hpPerSecond: 1.0, speed: 3.0, speedJitter: 0.4, speedPerSecond: 0.008,
    contactDamage: 0, xp: 2, appearsAt: 40, chance: 0.16, scale: 1, flying: false, contactRadius: 1.35, bodyRadius: 0.8, behavior: 'burst',
    burst: { trigger: 2.2, windup: 0.75, swell: 0.45, radius: 2.8, damage: 16, pool: { radius: 2.3, seconds: 6, tick: 0.5, damage: 3 } },
  },
  /**
   * The storm lizard (it took the Thorn Spitter's place): an antlered lizard that walks on four legs, keeps its
   * distance, and calls lightning down where Meshy stands (`ranged`, `projectile: 'thunder'`).
   */
  spitter: {
    // a little boss: three times the size it was made at (about 7.8 m from snout to tail, 4.5 m to its antlers),
    // twenty-four times the health, slow and heavy-footed, and it keeps further off
    // (reworked and stronger since 2026-12-20, "rework storm lizard skill. make it stronger": its lightning leads her
    // as well as falling where she stands, its storm is a thunder cage, its tail sweep hits harder and further, and at
    // half health it is overcharged. It was: contact 12; sweep 6 m reach, 6.5 wide, 16, every 4.5 s; storm every 11
    // s (first at 6), five rings round her one after another, 2.2 wide, 14 each; lightning every 3.2 s, one ring, 18.)
    kind: 'spitter', name: 'Storm Lizard', hp: 720, hpPerSecond: 6, speed: 3.0, speedJitter: 0.2, speedPerSecond: 0.004,
    contactDamage: 16, xp: 25, appearsAt: 120, chance: 0.04, scale: 3, flying: false, contactRadius: 3.6, bodyRadius: 2.7, behavior: 'ranged',
    // (its level shown as "???" since 2026-12-20, "make storm lizard level ???": at the Star Tree it is level 6)
    miniBoss: true, pace: 0.6, levelHidden: true,
    skills: {
      sweep: { reach: 6.5, radius: 7, windup: 0.45, spin: 0.6, damage: 24, cooldown: 4 },
      storm: { every: 8, first: 4, bolts: 7, spread: 5, gap: 0.04, radius: 1.7, damage: 20, centre: { radius: 2.6, after: 0.5, damage: 28 }, field: { radius: 3.4, seconds: 4, tick: 0.5, damage: 6, size: 0.75 } },
      lance: { every: 6, first: 2.5, min: 6, windup: 0.9, width: 2.4, beyond: 4, damage: 30 },
      overcharge: { below: 0.5, quicker: 1.5, crackle: 0.7 },
    },
    ranged: { keepMin: 12, keepMax: 18, range: 24, cooldown: 2.6, release: 0.73, hand: [0, 0], speed: 0, peak: 0, radius: 2.2, damage: 22, rock: 0, projectile: 'thunder', lead: 0.7 },
  },
  /**
   * The crystal boar (it took the Bramble Boar's place): it paws the ground for 2 s, then charges through Meshy,
   * turns round, paws again and charges again, over and over (`ram`).
   */
  charger: {
    kind: 'charger', name: 'Crystal Boar', hp: 44, hpPerSecond: 1.3, speed: 3.0, speedJitter: 0.3, speedPerSecond: 0.006,
    contactDamage: 16, xp: 3, appearsAt: 140, chance: 0.11, scale: 1, flying: false, contactRadius: 1.5, bodyRadius: 0.9, behavior: 'ram',
    ram: { paw: 2, speed: 15, passBy: 6, most: 32, skid: 0.3, turn: 0.55, damage: 16 },
  },
  // Chapter 1 creatures. They never scale with run time and the free-mode spawner never rolls them.
  // (the kind is still called `vine`: Chapter 1's spawn points and waves name it so; the Vine Creeper it was is gone)
  // (faster since 2026-12-20: "mossback guardian move faster", 3.2 m/s, was 2.2; then "move more faster", 4.4, twice
  // what it was. Her run is 5.98: with Chapter 1's level growth (at most 1.2 times) it is 5.3 at most, so she can still
  // get away, only just. Its clips 1.75 times their pace with it, so its feet keep up with the ground)
  vine: {
    kind: 'vine', name: 'Mossback Guardian', hp: 34, hpPerSecond: 0, speed: 4.4, speedJitter: 0.4, speedPerSecond: 0,
    contactDamage: 5, xp: 2, appearsAt: Infinity, chance: 0, scale: 1, flying: false, contactRadius: 1.0, bodyRadius: 0.4,
    pace: 1.75,
  },
  // (its model is the sunwing sprite, public/assets/spark.glb; the name stays Spark Wisp)
  spark: {
    kind: 'spark', name: 'Spark Wisp', hp: 18, hpPerSecond: 0, speed: 4.2, speedJitter: 0.5, speedPerSecond: 0,
    contactDamage: 4, xp: 2, appearsAt: Infinity, chance: 0, scale: 1, flying: true, contactRadius: 1.1, bodyRadius: 0.55,
  },
  golem: {
    kind: 'golem', name: 'Moss Golem', hp: 220, hpPerSecond: 2.4, speed: 1.9, speedJitter: 0.2, speedPerSecond: 0.003,
    contactDamage: 22, xp: 6, appearsAt: 200, chance: 0.05, scale: 1, flying: false, contactRadius: 2.0, bodyRadius: 1.3,
  },
  /**
   * The rock thrower: a slender golem that keeps its distance and throws rocks (`ranged`). It is weak up close.
   * It is not in free mode's roll; it comes from the monster list (key Y).
   */
  rockthrower: {
    kind: 'rockthrower', name: 'Rock Thrower', hp: 60, hpPerSecond: 0, speed: 2.6, speedJitter: 0.3, speedPerSecond: 0,
    contactDamage: 6, xp: 4, appearsAt: Infinity, chance: 0, scale: 1, flying: false, contactRadius: 1.1, bodyRadius: 0.6, behavior: 'ranged',
    ranged: { keepMin: 9, keepMax: 14, range: 19, cooldown: 3.4, release: 0.4, hand: [0.78, 1.74], speed: 13, peak: 2.4, radius: 1.3, damage: 14, rock: 0.28 },
  },
  /**
   * The rock golem: walks at you like the moss golem and strikes with both arms when it is close, and from further
   * off it lowers its head and rushes (`charge`): a tell first, then a straight dash that hurts on the way through.
   * It is not in free mode's roll; it comes from the monster list (key Y).
   */
  rockgolem: {
    kind: 'rockgolem', name: 'Rock Golem', hp: 170, hpPerSecond: 0, speed: 2.2, speedJitter: 0.2, speedPerSecond: 0,
    contactDamage: 20, xp: 6, appearsAt: Infinity, chance: 0, scale: 1, flying: false, contactRadius: 1.9, bodyRadius: 1.2, behavior: 'charge',
    charge: { triggerRange: 13, windup: 0.8, dashTime: 0.7, dashSpeed: 13, rest: 4.5 },
  },
};

/** The spawner rolls these in order; the first that succeeds spawns, otherwise a Gloom Slime. */
export const ENEMY_ROLL_ORDER: Exclude<EnemyKind, 'boss' | 'slime' | 'vine' | 'spark' | 'rockgolem' | 'rockthrower'>[] = ['golem', 'charger', 'spitter', 'wasp', 'beetle', 'jelly'];

export const SPITTER = { keepMin: 7, keepMax: 10, range: 15, cooldown: 2.6, shotSpeed: 9, shotLife: 2.6, shotRadius: 0.95, shotDamage: 8 };
export const CHARGER = { triggerRange: 11, windup: 0.65, dashTime: 0.75, dashSpeed: 17, rest: 3 };

/** Late-run tougher variants of any normal enemy. */
export const ELITE = { after: 180, chance: 0.18, scale: 1.35, hpMult: 1.7, xp: 3 };

/**
 * The "Lv" tag over each monster's head (src/ui/LevelTags.ts, asked 2026-12-19). Its colour is how the monster's level
 * stands against hers: `easy` levels below or more grey, `tough` levels above or more amber, `deadly` or more red,
 * ivory between. Shown within `distance` metres of the camera, fading over its last `fadeOver`; `lift` metres above
 * the top of the monster.
 */
export const LEVEL_TAGS = { show: true, easy: -3, tough: 2, deadly: 5, distance: 46, fadeOver: 8, lift: 0.35 };

export const BOSS = {
  name: 'Thornmaw',
  interval: 75,
  hp: 650,
  hpPerSecond: 2.2,
  speed: 2.6,
  contactDamage: 26,
  contactRadius: 2.9,
  bodyRadius: 2.3,
  spawnDistance: 30,
  gemCount: 10,
  gemValue: 3,
  ultBonus: 45,
  xpOnKill: 0,
};

export const SPAWN = {
  initial: 3,
  intervalStart: 1.15,
  intervalMin: 0.32,
  intervalDecayPerSecond: 0.0055,
  /** One more enemy per spawn tick every N seconds. */
  batchEvery: 55,
  maxEnemies: 85,
  distanceMin: 26,
  distanceMax: 34,
  waveLength: 28,
  /** Contact damage tick per enemy. */
  touchCooldown: 0.55,
};

/**
 * A creature whose model has a blow of its own (the golem: it heaves both arms up and brings them down) does not
 * hurt by touch. When Meshy is within its reach it stops and strikes: the blow lands `lands` seconds in, and hurts
 * only if she is still within `reach` times its contact distance then, so it can be stepped away from. It stands
 * through the rest of the blow, and waits `rest` seconds before it can strike again.
 */
export const STRIKE = { lands: 0.67, reach: 1.25, rest: 0.6 };

/**
 * Thornmaw's model (public/assets/boss.glb, since 2026-12-14): the thorn beast (荆棘兽), a four-legged beast of
 * woven thorny vines with an ember core glowing in its chest. Packed by tools/glb/pack.py (base=2048 normal=2048
 * mr=1024) from 荆棘兽-原地奔跑冲撞.glb (62 MB, now 8.6 MB): 25,000 triangles, 24 bones. Its clips as made:
 * Thorn_Run_Charge_In_Place (2.25 s: it stands, gathers, gallops two strides, lunges at 1.69 s and settles),
 * Double_Forepaw_Slam_Attack (2.75 s), Thorn_Walk_In_Place (half a step only: one forepaw goes forward and never
 * comes back, so it is not used) and two held poses. Both Thornmaws use it: the forest's guardian and free mode's.
 * The slam is the one from the slam file, 荆棘兽-双前掌砸地攻击动画-v2.glb (the wind-up with its elbows drawn in),
 * put in by tools/glb/merge_anims.py in place of the run-charge file's older one: it rears from 0.25 s, its paws
 * highest at 1.05 s and both down on the ground at 1.35 s, then it draws back.
 * `height`: how tall it stands to the tips of its back thorns (it is about one and a half times that long).
 * `stand`: the stretch of the run-charge where it stands still, held as its standing pose, and standing its body
 * swells `breathe` once every `breathePeriod` seconds. `prowl`: the stretch where it gallops, looped as its walk at
 * `prowlPace` of its own speed (a heavy prowl; quicker as Thornmaw quickens). `slam`: its blow, and the moment in it
 * when the paws strike the ground (the sweep's ring lands then). `charge`: the run-charge played once for each
 * charge of the lightning phase, from `from`, quick enough that the lunge (`lunge`) comes as the dash ends.
 */
export const BOSS_MODEL = {
  height: 4,
  stand: { clip: 'Thorn_Run_Charge_In_Place', from: 0, to: 0.2 },
  prowl: { clip: 'Thorn_Run_Charge_In_Place', from: 0.36, to: 1.45 },
  prowlPace: 0.55,
  breathe: 0.014,
  breathePeriod: 3.2,
  slam: { clip: 'Double_Forepaw_Slam_Attack', impact: 1.35 },
  charge: { clip: 'Thorn_Run_Charge_In_Place', from: 0.2, lunge: 1.69 },
  /** The chest core under the vine shell (dim) and bared (it blazes in the phase's colour). */
  core: { sealed: 0.25, bare: 2.4 },
};

// ---------------------------------------------------------------- arena & zones

/**
 * Chapter 1's size. The forest was first laid out 58 in radius ("the map is 116 across", docs 06 / 07 / 10); it
 * is now `LAYOUT.k` times that. Places keep their own size — the rune circle, Thornmaw's ring, the cabin, the
 * pool — only the distances between them grew: the open grassland reaches 123 from the middle, and the cabin
 * and the way out stand about 150 and 120 from it. The three clue sites are pushed out further than the
 * scaling alone would put them: the two trees to `clueRadius`, the creek pool (with its cliff and cave behind
 * it, which must stay inside the grassland) to `waterRadius`.
 */
export const LAYOUT = { k: 150 / 56, clueRadius: 110, waterRadius: 98 };
const K = LAYOUT.k;
const r2 = (v: number) => Math.round(v * 100) / 100;
/** The point on the same bearing from the middle as (x, z), `r` away. */
const outTo = (x: number, z: number, r: number) => ({ x: r2((x / Math.hypot(x, z)) * r), z: r2((z / Math.hypot(x, z)) * r) });
/** (x, z) moved out from the middle by the same share as its clue site was. */
const withSite = (x: number, z: number, oldSite: [number, number], r: number) => ({ x: r2((x * r) / Math.hypot(...oldSite)), z: r2((z * r) / Math.hypot(...oldSite)) });
/** Where the three clue sites stand now (they were at (-30, 4), (22.6, 3.4) and (-24, -24)). */
const SITE = { fire: outTo(-30, 4, LAYOUT.clueRadius), creek: outTo(22.6, 3.4, LAYOUT.waterRadius), electric: outTo(-24, -24, LAYOUT.clueRadius) };
const CABIN_Z = r2(55.4 * K);
const ARENA_Z = r2(-38 * K);
const MID_RADIUS = r2(46 * K);
/** The middle of the level clearing in the west where the lookout tower stood. */
const CLEARING_AT = { x: r2(-34 * K + 4.5), z: r2(26 * K) };
/**
 * The middle of the floating stone ring and of the Unshadow Stones in it: the clearing's middle, where the side path
 * ends (it stood 16 m north-north-west of it until 2026-12-13).
 */
const RING_AT = { ...CLEARING_AT };
// (PATH_IN = { x: 0.94, z: 0.34 }, the way the side path comes into the clearing, placed the elder there until 2026-12-16)

export const ARENA = {
  radius: r2(58 * K),
  groundRadius: r2(64 * K),
  playerBound: 150,
  spawnBound: r2(54 * K),
  trees: 28,
  rocks: 22,
};

export interface ZoneDef {
  name: string;
  difficulty: string;
  /** Run time (s) at which this zone ends. */
  until: number;
  hpMult: number;
  sky: number;
  ground: number;
  ring: number;
}

export const ZONES: ZoneDef[] = [
  { name: 'Wildbond Forest', difficulty: 'NORMAL', until: 150, hpMult: 1, sky: 0x87b06a, ground: 0xffffff, ring: 0xa7f833 },
  { name: 'Ember Hollow', difficulty: 'HARD', until: 300, hpMult: 1.15, sky: 0xc79a62, ground: 0xffd9b0, ring: 0xffa040 },
  { name: 'Thorn Deep', difficulty: 'BRUTAL', until: Infinity, hpMult: 1.35, sky: 0x5a4f73, ground: 0xb6a8d8, ring: 0xd16bff },
];

// ---------------------------------------------------------------- Endless mode

export interface EndlessKind {
  kind: Exclude<EnemyKind, 'boss'>;
  /** The monster level it first comes at. */
  from: number;
  /** How often it comes against the others that may (a weighted roll). */
  weight: number;
  /** Never more than this many at once. */
  most?: number;
  /** Its name in the plural, for "… join the hunt". */
  plural: string;
}

/**
 * Endless mode (the title screen's Endless): Chapter 1's forest with the story off, and monsters without end. She
 * starts where the story stands her up by the rune circle (CHAPTER1.respawn.rune), facing `startFacing`; monsters
 * come in only where they could stand (Forest.standable), and the forest stops them as it stops her. They start
 * at the bottom, Gloom Slimes and the forest's Mossback Guardians, and level up with her: the monster level is her
 * level (times `perPlayerLevel`), or one for every `secondsPerLevel` she has lasted if that is more, so holding back
 * never keeps them small. Every monster level makes the ones still to come tougher (`grow`) and thicker on the ground
 * (`spawn`), and new kinds join at the levels in `kinds`. The route picked for the run lights that route's skills.
 */
export const ENDLESS = {
  /** North, toward the rune circle and the open land beyond it. */
  startFacing: Math.PI,
  perPlayerLevel: 1,
  secondsPerLevel: 45,
  /**
   * At monster level L (lv = L − 1): health × (1 + hp·lv + hp2·lv²), everything it does to her × (1 + power·lv),
   * speed + speed·lv (at most `speedMax`), and its gems are worth 1 more every `xpEvery` levels.
   */
  grow: { hp: 0.2, hp2: 0.006, power: 0.05, speed: 0.04, speedMax: 1.2, xpEvery: 4 },
  /**
   * `initial` at the start; then one every `start` × `decay`^lv seconds (never quicker than `min`), one more at a
   * time every `batchEvery` levels, while fewer than `maxAlive` + `maxPerLevel`·lv are about (never more than
   * `maxCap`). Each fades in over `fadeIn` seconds.
   */
  spawn: { initial: 4, start: 1.4, decay: 0.94, min: 0.3, batchEvery: 6, maxAlive: 20, maxPerLevel: 4, maxCap: 90, fadeIn: 0.5 },
  /** Elites (ELITE's size, health and gems): from monster level `from`, `chance` more likely every level, at most `max`. */
  elite: { from: 8, chance: 0.025, max: 0.25 },
  kinds: [
    { kind: 'slime', from: 1, weight: 5, plural: 'Gloom Slimes' },
    { kind: 'vine', from: 1, weight: 3, plural: 'Mossback Guardians' },
    { kind: 'spark', from: 2, weight: 3, plural: 'Spark Wisps' },
    { kind: 'jelly', from: 4, weight: 2, plural: 'Blast Jellies' },
    { kind: 'beetle', from: 5, weight: 1.2, plural: 'Leafwing Beetles' },
    { kind: 'wasp', from: 7, weight: 2, plural: 'Crystal Wasps' },
    { kind: 'charger', from: 9, weight: 1.5, plural: 'Crystal Boars' },
    { kind: 'rockthrower', from: 11, weight: 1.5, plural: 'Rock Throwers' },
    { kind: 'golem', from: 13, weight: 0.8, plural: 'Moss Golems' },
    { kind: 'rockgolem', from: 15, weight: 0.8, plural: 'Rock Golems' },
    { kind: 'spitter', from: 18, weight: 0.3, most: 1, plural: 'Storm Lizards' },
  ] as EndlessKind[],
  /** The danger tag on the HUD (ZONES' difficulty) by monster level: ZONES[i] from level zoneFrom[i] on. */
  zoneFrom: [1, 8, 16],
};

/** Index into ZONES for a run time in seconds. */
export function zoneIndexAt(seconds: number): number {
  const i = ZONES.findIndex((z) => seconds < z.until);
  return i < 0 ? ZONES.length - 1 : i;
}

// ---------------------------------------------------------------- player systems

export const XP = {
  firstLevel: 12,
  /** XP needed to go from level l to l+1. */
  next(level: number): number {
    return Math.floor(10 + level * 4 + Math.pow(level, 1.55));
  },
  pickupRadius: 0.95,
  magnetPullSpeed: 13,
  maxGems: 350,
};

export const EVOLUTION = {
  levels: [6, 11],
  scales: [1, 1.28, 1.55],
  maxHpBonus: 30,
  heal: 40,
  damageMult: 1.28,
  speedMult: 1.05,
  /** Delay before the level-up cards open after an evolution, so it can be seen. */
  cardDelay: 0.9,
};

/**
 * How moving Meshy feels. Soft starts and stops, a body that swings round rather than snaps, and a
 * camera that trails her a little and glides when the mouse turns it.
 */
/**
 * Pace. She walks until a run key is pressed, then runs until it is pressed again (a switch, not a hold).
 * Walking is a share of her stat speed and running a boost on it; cutscenes move her at the stat speed itself.
 */
export const PACE = {
  runKeys: ['ShiftLeft', 'ShiftRight'],
  walkShare: 0.6,
  /** A stroll: a true walk, slower than her normal pace (which is a jog). One press switches it on, the next off. */
  strollKeys: ['KeyZ'],
  /** Mixamo's `walking` covers 1.41 m/s on her; her stat speed is 4.6. */
  strollShare: 0.307,
  /** Running is this much faster than her stat speed (which cutscenes still move her at). 1.3 until 2026-12-11:
   *  the whole run was slowed a tenth, ground and legs alike (the two below keep their 1.3 : 1.2). */
  runBoost: 1.17,
  /** The run clip is played this much faster while boosted, so her legs keep up with the ground. */
  runClipRate: 1.08,
};

/**
 * Footwork: the rest of the Locomotion Pack.
 *  - Sidestep: with only a sideways key held (no forward or back) she keeps facing the way the camera looks and steps
 *    sideways, at a stroll or at her normal pace. At a run she turns and runs as before.
 *  - Turn on the spot: standing still, when she has to face more than `fromDeg` away (a cast at something beside or
 *    behind her), her feet step her round: the quarter-turn clip, or the longer one past `halfAboveDeg`.
 *  - Jump: a hop on the spot or as she moves. It changes nothing in play (no height to clear, no dodge).
 */
export const FOOTWORK = {
  strafe: {
    /** How much of the input must be sideways, and how little forward or back, for a sidestep. */
    sideAbove: 0.5,
    forwardBelow: 0.3,
    /** Metres a second each sidestep clip covers on her at its own speed: the clip is played faster or slower to fit her pace. */
    natural: 3.83,
    naturalWalk: 1.48,
    rateRange: [0.55, 1.5] as [number, number],
  },
  turn: {
    fromDeg: 60,
    halfAboveDeg: 135,
    /** The turn clips are unhurried (0.9 s a quarter turn): played this much faster. */
    rate: 1.6,
    blend: 0.12,
  },
  jump: {
    keys: ['KeyF'],
    rate: 1.3,
    blendIn: 0.08,
    blendOut: 0.2,
  },
};

/**
 * Dash (Space): a quick roll the way she is being steered, or the way she faces when no key is held.
 * She cannot be hurt for most of it. The roll is one clip played in place; the game carries her forward.
 */
export const DASH = {
  keys: ['Space'],
  /** World units covered, and the seconds it takes. */
  distance: 5,
  seconds: 0.62,
  /** Seconds from the start of one dash until the next is allowed. */
  cooldown: 1.4,
  /** Seconds from the start during which nothing can hurt her. */
  invulnerable: 0.5,
  /** First clip present wins. */
  clips: ['Roll_Dash', 'Dash'],
  /** The part of a clip that is the dash itself, in clip seconds (the rest is standing up and settling). */
  windows: { Roll_Dash: [0.5, 1.78] } as Record<string, [number, number]>,
  /** Seconds to blend into the roll and back out to her gait. */
  blendIn: 0.07,
  blendOut: 0.14,
};

export const FEEL = {
  /** Time constant for speeding up: she is at about 95% of full speed after three of these. */
  accelSeconds: 0.13,
  /** Time constant for slowing to a stop once the keys are let go. */
  stopSeconds: 0.11,
  /** She still counts as moving (for her animation) above this speed. */
  movingAbove: 0.5,
  /** How quickly her body turns to a new heading. Higher is snappier; 9 takes about a third of a second. */
  turnRate: 9,
  /** Time constant of the camera following her. It lets her drift a little off centre and catches up. */
  cameraFollowSeconds: 0.28,
  /** Time constant of the camera easing to where the mouse points it. */
  cameraTurnSeconds: 0.07,
};


export const ULTIMATE = {
  damageBase: 120,
  damagePerLevel: 8,
  radius: 11,
  passivePerSecond: 2.1,
  perHit: 1.2,
  perKill: 0.6,
};

export const DEFENSE = {
  shieldMax: 60,
  shieldDecayPerSecond: 0.7,
  /** Overheal → shield conversion: extra × (1 + overheal × factor). */
  overhealFactor: 4,
  armorCap: 0.55,
  critCap: 0.9,
  critMultiplier: 2,
};

export const STREAK = { window: 3 };

export const LEVEL_UP = {
  choices: 3,
  refreshes: 2,
  skips: 2,
  banishes: 1,
  skipXp: 4,
};

// ---------------------------------------------------------------- moves

/** Damage scales a little with player level for every learned move. */
export const MOVE_LEVEL_SCALING = 0.04;

export const MOVE_ORDER: MoveId[] = ['fireball', 'burn', 'venom', 'orbit', 'plasma', 'waterShield', 'frost', 'necroVortex', 'bloom', 'frostRune', 'thunder'];

export const MOVES = {
  fireball: {
    id: 'fireball',
    name: 'Fireball',
    shortName: 'Fireball',
    icon: '🔥',
    classText: 'Fire · Burst',
    desc: 'Key 3. Lv 1 a small fireball thrown straight; Lv 2 a large one with a wide burst; Lv 3 Cinder Fall. Breaks vine armour.',
    damagePerLevel: 46,
    cooldown: 3.4,
    cooldownPerLevel: -0.35,
    maxLevel: 3,
    minPlayerLevel: 1,
    color: '#ff6a2a',
    stripes: ['#ff9a4d', '#ff6a2a'],
    route: 'fire',
  },
  burn: {
    id: 'burn',
    name: 'Burning Mark',
    shortName: 'Burn',
    icon: '♨️',
    classText: 'Fire · Damage over time',
    desc: 'Everything her fire touches is marked and keeps burning for 4 seconds.',
    damagePerLevel: 7,
    damageNote: 'per second',
    cooldown: 0,
    cooldownPerLevel: 0,
    maxLevel: 3,
    minPlayerLevel: 1,
    color: '#ff8a3d',
    stripes: ['#ffb36b', '#ff8a3d'],
    route: 'fire',
  },
  // (in Flare Shockwave's place since 2026-12-12: the sandbox's Venom Shot, on its slot, route and numbers; the
  // shockwave is now a monster skill, MONSTER_SKILLS.moves)
  venom: {
    id: 'venom',
    name: 'Venom Shot',
    shortName: 'Venom',
    icon: '🧪',
    classText: 'Special · Shot',
    desc: 'Fires a poison bullet at the nearest enemy; it bursts where it hits.',
    damagePerLevel: 39,
    cooldown: 4.6,
    cooldownPerLevel: -0.4,
    maxLevel: 3,
    minPlayerLevel: 1,
    color: '#8cd43c',
    stripes: ['#b4f06a', '#8cd43c'],
    route: 'fire',
  },
  orbit: {
    id: 'orbit',
    name: 'Orbit Wisps',
    shortName: 'Orbit',
    icon: '🪐',
    classText: 'Physical · Orbit',
    desc: 'Wisps circle Meshyra permanently and shred anything they touch.',
    damagePerLevel: 16,
    damageNote: 'per wisp hit',
    cooldown: 0,
    cooldownPerLevel: 0,
    maxLevel: 3,
    minPlayerLevel: 1,
    color: '#b78bff',
    stripes: ['#c9a6ff', '#b78bff'],
  },
  // (in Seeker Sparks' place since 2026-12-12: the sandbox's Plasma Bolt, on its slot and numbers; the sparks are
  // now a monster skill, MONSTER_SKILLS.moves)
  plasma: {
    id: 'plasma',
    name: 'Plasma Bolt',
    shortName: 'Plasma',
    icon: '💠',
    classText: 'Special · Volley',
    desc: 'Every few seconds, a bolt of plasma flies at the nearest foe; one more bolt, at the next nearest, at each level.',
    damagePerLevel: 22,
    cooldown: 3.8,
    cooldownPerLevel: -0.3,
    maxLevel: 3,
    minPlayerLevel: 4,
    color: '#3db9ff',
    stripes: ['#6cc9ff', '#3db9ff'],
  },
} as Record<MoveId, MoveDef>;

Object.assign(MOVES, {
  // (in Earth Spike's place since 2026-12-12: the sandbox's Water Shield, on its slot and numbers, its damage now how
  // much the shield soaks up; the spike is now a monster skill, MONSTER_SKILLS.moves)
  waterShield: {
    id: 'waterShield', name: 'Water Shield', shortName: 'Shield', icon: '💧', classText: 'Support · Shield',
    desc: 'When foes close in, a dome of water rises round her and soaks up damage while it stands.',
    damagePerLevel: 48, cooldown: 5, cooldownPerLevel: -0.4, maxLevel: 3, minPlayerLevel: 2,
    color: '#a8875a', stripes: ['#c9a877', '#b08f60'],
  },
  frost: {
    id: 'frost', name: 'Frost Pop', shortName: 'Frost', icon: '❄️', classText: 'Status · Chill',
    desc: 'A cold burst around you damages nearby foes and slows them to half speed.',
    damagePerLevel: 20, cooldown: 6, cooldownPerLevel: -0.5, maxLevel: 3, minPlayerLevel: 2,
    color: '#62c8f4', stripes: ['#9bdcff', '#62c8f4'], route: 'water',
  },
  necroVortex: {
    // (in Star Fall's place since 2026-12-12: the sandbox's Necro Vortex, on its slot and numbers; the stars are now
    // a monster skill, MONSTER_SKILLS.moves)
    id: 'necroVortex', name: 'Necro Vortex', shortName: 'Vortex', icon: '🌀', classText: 'Special · Zone',
    desc: 'A dark whirlpool opens under the nearest foes and grinds at everything inside it while it turns.',
    damagePerLevel: 14, damageNote: 'a quarter every ½ s, 8 s', cooldown: 6.5, cooldownPerLevel: -0.5, maxLevel: 3, minPlayerLevel: 3,
    color: '#9a48ec', stripes: ['#c684ff', '#9a48ec'],
  },
  bloom: {
    id: 'bloom', name: 'Mending Ring', shortName: 'Mend', icon: '💚', classText: 'Support · Heal',
    desc: 'A ring of green light restores your HP. With Glimmer Berry, extra healing becomes shield.',
    damagePerLevel: 10, damageLabel: 'Heal', cooldown: 9, cooldownPerLevel: -1, maxLevel: 3, minPlayerLevel: 3,
    color: '#3ec466', stripes: ['#7ee88a', '#3ec466'],
  },
  frostRune: {
    // (in Toxic Pool's place since 2026-12-12: the sandbox's Deathfrost Rune, on its slot and numbers; the pool is now
    // a monster skill, MONSTER_SKILLS.moves)
    id: 'frostRune', name: 'Deathfrost Rune', shortName: 'Rune', icon: '❄️', classText: 'Status · Frost',
    desc: 'A ring of ice runes writes itself under the nearest foes and bursts; the frozen circle bites and slows everything in it for 4 seconds.',
    damagePerLevel: 9, damageNote: 'per tick ×8', cooldown: 9, cooldownPerLevel: -0.7, maxLevel: 3, minPlayerLevel: 4,
    color: '#6cb82a', stripes: ['#a8e04a', '#6cb82a'], route: 'water',
  },
  thunder: {
    id: 'thunder', name: 'Thunder Strike', shortName: 'Thunder', icon: '⚡', classText: 'Special · Strike',
    desc: 'A bolt slams the toughest foe in range — your boss killer.',
    damagePerLevel: 90, cooldown: 7, cooldownPerLevel: -0.6, maxLevel: 3, minPlayerLevel: 5,
    color: '#3f8cff', stripes: ['#7cc8ff', '#3f8cff'], route: 'electric',
  },
} satisfies Partial<Record<MoveId, MoveDef>>);

export const SPIKE = { range: 18, radius: 3, radiusPerLevel: 0.4, hitDelay: 0.4 };
export const FROST = { radius: 5.5, radiusPerLevel: 0.6, hitDelay: 0.16, slowSeconds: 2.5, slowFactor: 0.5 };
export const STARFALL = { range: 22, radius: 4.5, radiusPerLevel: 0.5, strikes: [0.5, 0.8, 1.1, 1.4] };
export const MIST = { range: 20, radius: 4.5, radiusPerLevel: 0.5, duration: 4, tick: 0.5 };
export const THUNDER = { range: 26, radius: 2.5, hitDelay: 0.75 };

export const FIREBALL = {
  range: 26, speed: 14, life: 2.4, hitRadius: 1.2, blastRadius: 3.2, blastPerLevel: 0.4, size: 0.42,
  /**
   * What the Fireball is at each level (key 3). `size` scales the ball and its hit radius, `speed` its flight,
   * `blast` is the burst radius; `meteor` swaps the ball for the Cinder Fall effect.
   */
  levels: [
    { name: 'a small fireball, thrown straight', size: 0.6, speed: 1.15, blast: 1.5, meteor: false },
    { name: 'a large fireball with a wide burst', size: 1.25, speed: 1.0, blast: 3.4, meteor: false },
    { name: 'Cinder Fall — a burning rock that craters where it lands', size: 1.5, speed: 1.0, blast: 4.6, meteor: true },
  ],
};
/**
 * Torrent Beam (key 4), in Fire Ring's place since 2026-12-12: the sandbox's ability (`torrent`). Water gathers at
 * her hand for three seconds (it goes with her, turned to the nearest enemy within the ability's reach, else the way
 * she faces), then a beam `length` metres long fires and holds for the ability's own `beamTime`. Every `tick` seconds
 * of it, everything within `halfWidth` of its line takes `tickShare` of the damage Fire Ring did at once (`damage` +
 * `damagePerLevel` a level past the first), counting as fire as Fire Ring did. `cooldown` from the cast.
 */
export const TORRENT_BEAM = {
  keys: ['Digit4', 'Numpad4'],
  damage: 34,
  damagePerLevel: 5,
  cooldown: 7,
  length: 38,
  halfWidth: 1.0,
  tick: 0.25,
  tickShare: 0.25,
};
/** Fire Ring, now a monster skill (MONSTER_SKILLS.moves): its ring of fire, so many metres round the monster. */
export const FIRE_RING = { radius: 6.5 };
/**
 * Skill test list (key T): every skill and casting effect on screen with a key to fire it, for trying them out.
 * The move keys, the spawn / level / charge keys and the two bracket keys only work while the list is open.
 */
export const SKILL_TEST = {
  toggleKey: 'KeyT',
  /** Level-up moves: the key casts it now (learning it at Lv.1 first). Orbit and Burning Mark switch on and off. */
  moves: { KeyQ: 'venom', KeyF: 'orbit', KeyG: 'plasma', KeyZ: 'waterShield', KeyX: 'frost', KeyV: 'necroVortex', KeyB: 'bloom', KeyN: 'frostRune', KeyM: 'thunder', KeyH: 'burn' } as Record<string, MoveId>,
  spawnKey: 'KeyP',
  spawnCount: 4,
  spawnDistance: 8,
  levelKey: 'KeyL',
  // (was U: U now opens the rainbow dumpling list)
  chargeKey: 'KeyK',
  /** Switches her automatic attacks off and on: Fire Bolt, and the learned moves that fire on their cooldowns.
   *  Off, only what a key casts is cast, so one effect can be watched alone. (Every letter is taken: Backspace.) */
  autoKey: 'Backspace',
  /** Chapter 1: gives her route's flame back, so the five burn on the courtyard altar again to choose from (her
   *  route's skills and their levels go with it; her level and passives stay). Every letter is taken: Enter. */
  resetRouteKey: 'Enter',
};
/**
 * How every monster dies, the same for all of them (slimes, vines, stone monsters, the bosses): it stops where it is
 * and comes apart from the outside in. Its outermost parts go first, their edges soft and feathered, blown off on the
 * wind (`wind`, the way it blows, x and z; `blow` how far the loosened parts drift, as a share of its size), and the
 * whole of it fades from fully seen to gone over `seconds`. Only when it is quite gone do its gems pop out of where
 * it was: thrown up `pop` metres and out to where they land, over `popSeconds`.
 */
export const DEATH = { seconds: 0.65, wind: [0.83, 0.55] as [number, number], blow: 0.35, pop: 1.1, popSeconds: 0.32 };

/**
 * The dumpling collection (DUMPLING.kinds: the rainbow dumpling, the sea sphere): pickups. Touch one and Meshy gets one buff at random, one of
 * the level-up upgrades (UPGRADES) that she can still take, there and then and for the rest of the run.
 * It floats `hover` metres above the ground, `size` metres across, turning and bobbing, and is taken within
 * `reach` metres. `spots` are where Chapter 1 sets them out (map x, z), one each; they do not come back.
 */
export const DUMPLING = {
  /**
   * The collection: every kind does the same (a buff at random); they differ in look, the glow behind them, and the
   * colour of the plain ball that stands in until the model is loaded. Chapter 1's spots take them in turn.
   */
  kinds: [
    { name: 'Rainbow Dumpling', file: './assets/dumpling.glb', glow: 0xffc8f0, standIn: 0xffe3f6 },
    { name: 'Sea Sphere', file: './assets/seasphere.glb', glow: 0x8fd8ff, standIn: 0x9fd8ff },
  ],
  // (0.8 until 2026-12-20, "make dumpling smaller")
  size: 0.5,
  /**
   * How long a dumpling's buff lasts, seconds (2026-12-20, "all effect only last 8s"; they were for good, as level-up
   * upgrades are): then it is taken back (Player.applyTimedUpgrade). The game's own clock: a pause stops it.
   */
  lasts: 8,
  hover: 0.35,
  bob: 0.12,
  spin: 1.4,
  reach: 1.25,
  spots: [
    [1.5, 108], // on the way north from the court's gate
    [91, 31], // on the lake's shore, south of the dock and the chest
    [44, 16], // outside the circle of standing stones
    [-80, 64], // at the edge of the Green-Robed Elder's clearing, outside the stone ring
    [-58, -22], // in the north-west meadow
    [18, -48], // on the way to the rune circle
  ] as [number, number][],
  /**
   * The dumpling list (key U), for trying them out. The keys only work while the list is open (the number keys are
   * then the list's): `setKeys` set one of each kind down `ahead` metres in front of Meshy, `randomKey` gives a
   * buff at random at once (as touching one does), `buffKeys` give that one buff at once, in the order of UPGRADES,
   * and `clearKey` takes away every dumpling lying on the ground.
   */
  list: {
    toggleKey: 'KeyU',
    setKeys: ['BracketRight', 'Backslash'],
    randomKey: 'BracketLeft',
    buffKeys: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'],
    clearKey: 'Backspace',
    ahead: 4,
  },
};

/**
 * Monster list (key Y): every kind of monster with a key that brings it, for trying them out. The keys only work
 * while the list is open (the number keys are then the list's, not Fireball's and the test effects').
 * Each press brings `counts[n]` of that kind `distance` metres in front of Meshy, as the kind is by itself (a
 * golem here is full size, not the smaller one of Chapter 1's stone places). `countKey` steps through `counts`;
 * `clearKey` takes away every monster brought from the list.
 */
export const MONSTER_TEST = {
  toggleKey: 'KeyY',
  kinds: { Digit1: 'slime', Digit2: 'beetle', Digit3: 'wasp', Digit4: 'jelly', Digit5: 'spitter', Digit6: 'charger', Digit7: 'vine', Digit8: 'spark', Digit9: 'golem', Minus: 'rockgolem', Equal: 'rockthrower' } as Record<string, Exclude<EnemyKind, 'boss'>>,
  countKey: 'Digit0',
  counts: [1, 3, 5],
  clearKey: 'Backspace',
  distance: 7,
  group: 'monsterTest',
  /**
   * Thornmaw, `thornmawDistance` metres in front of her. In Chapter 1 it is the forest's guardian itself (Boss.ts): its
   * vine shell, which only her route magic cracks, then its three phases, fighting round where it formed and sinking
   * into the ground there when beaten, with no story lines and nothing saved. Elsewhere it is free mode's Thornmaw.
   * One at a time; the clear key takes it away too.
   */
  thornmawKey: 'BracketLeft',
  thornmawDistance: 12,
};
/**
 * Monster skill list (key H): the casting effects her own list gave up to the sandbox's (GAVE_WAY in
 * src/vfx/elemental/index.js: Star Rain, Skipping Orb, Whirlwind), kept as skills for the monsters. A key has the
 * nearest monster within the skill's reach cast it at Meshy; with none there, it is cast from `distance` metres in
 * front of her, where one would stand. Looks only, no damage, as the skill test's casting effects. The keys only work
 * while the list is open. (Every letter is some list's: H is the skill test's Burning Mark while that list is open.)
 */
export const MONSTER_SKILLS = {
  toggleKey: 'KeyH',
  /** Her level-up moves that gave way, after GAVE_WAY's effects in the list: played around the monster. */
  // (`reach`: the nearest monster within this many metres of her casts it)
  moves: [
    { id: 'flareShockwave', label: 'Flare Shockwave', to: 'Venom Shot', reach: 14 },
    { id: 'seekerSparks', label: 'Seeker Sparks', to: 'Plasma Bolt', reach: 20 },
    { id: 'earthSpike', label: 'Earth Spike', to: 'Water Shield', reach: 18 },
    { id: 'fireRing', label: 'Fire Ring', to: 'Torrent Beam', reach: 14 },
    { id: 'starFall', label: 'Star Fall', to: 'Necro Vortex', reach: 22 },
    { id: 'toxicPool', label: 'Toxic Pool', to: 'Deathfrost Rune', reach: 20 },
    // her moves that retired when Chapter 1 gave her the five routes (still hers in Endless)
    { id: 'fireball', label: 'Fireball', to: 'her route skills', reach: 22 },
    { id: 'burningMark', label: 'Burning Mark', to: 'her route skills', reach: 18 },
    { id: 'frostPop', label: 'Frost Pop', to: 'her route skills', reach: 14 },
    { id: 'thunderStrike', label: 'Thunder Strike', to: 'her route skills', reach: 24 },
    { id: 'mendingRing', label: 'Mending Ring', to: 'her route skills', reach: 20 },
    { id: 'orbitWisps', label: 'Orbit Wisps', to: 'her route skills', reach: 20 },
  ],
  keys: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Semicolon', 'Quote'],
  distance: 9,
};
/**
 * CHAPTER 1's FIVE ROUTES (the Sandbox Skills Plan doc). She starts with no attack; five hand flames burn on the
 * stone stage north-west of the courtyard's fountain, one per route in its colour (src/vfx/elemental/routeFlames.js). She picks one with the
 * interact key: her casting hand keeps that flame for as long as the route lasts, and the route's starting skill
 * becomes her first attack, in Fire Bolt's place (Fire Bolt retires in Chapter 1; Endless keeps its routes as they
 * are). Starting skills fire on their own at the nearest foe, as Fire Bolt did, and pay as Fire Bolt did: about 22
 * damage a second at Lv 1. `damage` a hit (×`bolts` foes), `cooldown` seconds, `splash` metres round where it
 * lands, `element` the sandbox skill (src/vfx/elemental).
 */
export type PathId = 'thunder' | 'water' | 'poison' | 'fire' | 'frost';
export interface PathStarterDef {
  element: 'astral' | 'plasma' | 'venom' | 'emberbolt' | 'icelance';
  name: string;
  /** What it does, as the plan describes it (docs/04-sandbox-skills-plan.md): shown when she walks up to its flame. */
  desc: string;
  /** Under its slot on the skill bar. */
  short: string;
  /** Seconds off its cooldown at each level past the first (its card raises it to Lv 3, as any route skill). */
  cdStep: number;
  /** Lv 3: its splash this many times as wide (1: nothing new). */
  lv3: number;
  lv3Text: string;
  damage: number;
  cooldown: number;
  bolts: number;
  splash: number;
}
/**
 * The five routes. `intro` is what the route is about, in a line (from the plan's route sections, docs/04-sandbox-
 * skills-plan.md): it heads the card that shows when she walks up to its flame on the altar (Hud.routeIntro).
 */
// (The starters were cut to about 40% on 2026-12-20, "the first skill for all route still overpowered, one shot monster
// most of time. and plasma bolt should only one bullet at default": they were Astral 34, Plasma 22 x 2 bolts, Venom 39,
// Ember 31, Lance 39, and a level-1 monster has 18-44 HP. Each still does about the same per second as the others,
// about 9: a level-1 slime or wasp now takes two hits, a Mossback Guardian three. Plasma Bolt fires one bolt; Split
// Shot still adds one each.)
export const PATHS: Record<PathId, { name: string; color: string; intro: string; starter: PathStarterDef }> = {
  thunder: { name: 'Thunder', color: '#8aa8ff', intro: 'Fast single hits and lightning that jumps, with one shield.', starter: { element: 'astral', name: 'Astral Bolt', desc: 'A star-bolt flashes at her hand and races 22 m along her aim, a comet tail behind it.', short: 'Astral', damage: 14, cooldown: 1.5, cdStep: 0.1, bolts: 1, splash: 0.9, lv3: 1.5, lv3Text: 'Bolt and its burst 50% larger' } },
  water: { name: 'Water', color: '#5fd8ff', intro: 'Control and protection: pushing foes back, slowing them and shielding her.', starter: { element: 'plasma', name: 'Plasma Bolt', desc: 'Every few seconds, a bolt of plasma flies at the nearest foe.', short: 'Plasma', damage: 17, cooldown: 2.0, cdStep: 0.2, bolts: 1, splash: 1.0, lv3: 1, lv3Text: 'Nothing new' } },
  poison: { name: 'Poison', color: '#b8e04a', intro: 'Damage that keeps working: pools, rays and splashes that hurt for a while.', starter: { element: 'venom', name: 'Venom Shot', desc: 'Fires a poison bullet at the nearest foe; it bursts where it hits.', short: 'Venom', damage: 16, cooldown: 1.8, cdStep: 0.1, bolts: 1, splash: 1.5, lv3: 1, lv3Text: 'Nothing new' } },
  fire: { name: 'Fire', color: '#ff7a3a', intro: 'Big bursts and area explosions.', starter: { element: 'emberbolt', name: 'Ember Bolt', desc: 'A small fireball flies at the nearest foe and bursts in a fan of fire.', short: 'Ember', damage: 13, cooldown: 1.4, cdStep: 0.1, bolts: 1, splash: 1.0, lv3: 1.5, lv3Text: 'Fireball and its burst 50% larger' } },
  frost: { name: 'Frost', color: '#d8f0ff', intro: 'Slowing and freezing foes so her other skills land.', starter: { element: 'icelance', name: 'Ice Lance', desc: 'A lance of ice flies at the nearest foe and shatters into a ring of ice spikes and a splash.', short: 'Lance', damage: 16, cooldown: 1.8, cdStep: 0.1, bolts: 1, splash: 1.2, lv3: 1.5, lv3Text: 'Lance and its shatter 50% larger' } },
};
export const PATH_ORDER: PathId[] = ['thunder', 'water', 'poison', 'fire', 'frost'];
/**
 * One green leaf on a branch of the Lightning-Split Tree (雷劈木), with a small green glow round it: the dead tree is
 * not all dead. `at` is where its stalk meets the branch, in metres from the tree's landmark spot (x east, y up from
 * the ground there, z south): the tip of the bare branch that reaches out north-north-east about 5.6 m up, as
 * measured from the Blender tree (LightningTree_Model). `out` is the way that branch points (radians, as a model's
 * `turn`: 0 south, pi/2 east), and the leaf hangs that way, `droop` radians below level, its blade turned `roll`
 * radians about its stalk so its face is to the eye coming up from the south-east, below it (worked out from the
 * camera's place there; seen edge-on it was a sliver). It is `length` m long and `width` m across (far bigger than a
 * real leaf, so it reads on a 9.5 m tree), folded `fold` along its midrib, on a `stalk` m stalk; it flutters
 * `flutter.angle` radians either way `flutter.speed` times a second (radians). The glow is a soft sprite `glow.size`
 * across at `glow.opacity`, breathing over `glow.period` seconds. (With the built-in tree, when the Blender scene is
 * not shown, it hangs from that tree's east branch tip instead, `fallback`.)
 */
/**
 * The Star Tree (星树, 低宽星云 v6, the game low-poly version): it stands where the Burnt Tree stood (the fire sign's
 * spot, `landmark('burntTree')`), in its place since 2026-12-13. public/assets/star-tree.glb, packed by
 * tools/glb/pack.py: a silver tree with a twisting trunk and roots spread over the ground, a low wide crown, a
 * silver-blue nebula drifting through it (see-through, unlit) and gold stardust that glows. `height` is how tall it
 * stands (the Burnt Tree was about 13 m); `turn` turns it about the upright (radians); `sink` sets its roots that far
 * into the ground. Meshy bumps into its trunk (`trunk` m round) and the camera keeps out of the trunk up to
 * `trunkHeight`.
 */
export const STAR_TREE = { file: './assets/star-tree.glb', height: 13, turn: 0, sink: 0.1, trunk: 1.1, trunkHeight: 7 };

export const LIGHTNING_LEAF = {
  // (the tip of the tree's lowest limb, 3.5 m up: since 2026-12-16; it hung from the limb above, at [3.04, 5.6, -3.5], out 2.5)
  at: [2.84, 3.48, -3.21] as [number, number, number],
  out: 2.42,
  droop: 0.5,
  roll: 0.49,
  length: 0.55,
  width: 0.27,
  fold: 0.22,
  stalk: 0.1,
  colour: 0x5ccf3c,
  emissive: 0x3cc22a,
  emissiveIntensity: 0.6,
  flutter: { angle: 0.14, speed: 1.7 },
  glow: { colour: 0x8cff6a, size: 1.5, opacity: 0.5, period: 3.2 },
  fallback: { at: [1.75, 6.9, 0] as [number, number, number], out: Math.PI / 2 },
};

/**
 * Things Meshy can pick up (the interact key, standing near): the Unshadow Stones' glass top stone, the Hanging
 * Lotus by the dock, and the Lightning-Split Tree's green leaf (it hangs out of reach: it comes down to her hand).
 * She turns to it and plays her pick-up clip (MESHY.clips.pickup; Mixamo's "Picking Up") over her whole body, `rate`
 * times as fast, eased in and out; the thing is taken at `grab` (a share of the clip). A heroine with no such clip
 * takes it after `noClip` seconds. `reach`: how near she must stand, from the thing's middle (the stones: from
 * their edge, they are solid). What is taken is gone until the chapter is entered again; nothing is saved.
 */
export const PICKUP = {
  // (the clip is 7.1 s: she bends, her hand is lowest at 2.1 s, then she stands and looks at what she holds)
  rate: 1.5,
  blendIn: 0.18,
  blendOut: 0.3,
  grab: 0.3,
  noClip: 0.35,
  items: {
    // (the Molten Stones' top piece: the crystal with the flame in it; the Flame Crystal until 2026-12-19). As she
    // takes a thing, a screen shows it (`reveal`, StoryUi.openReveal, src/ui/ItemView.ts): the thing itself turning in
    // a `glow` of its colour, its name and these lines, `delay` seconds after her hand reaches it; play holds while it
    // is up, and E puts it away (after `least` seconds, so a press meant for the pick-up does not). The Ember's lines
    // are the user's, in English: 一颗沉睡了很久的火种。即使没有燃料，它依然温暖。仿佛一直在等待某个人的到来。
    // The lotus's and the leaf's are written in the same voice (2026-12-19, asked for the same screen for them).
    stone: {
      name: 'First Ember',
      reach: 1.5,
      reveal: {
        title: 'The First Ember',
        lines: ['An ember that has slept for a very long time.', 'Even with nothing to burn, it is still warm —', 'as if it has been waiting for someone to come.'],
        glow: '255, 150, 60',
        delay: 1.1,
        least: 0.8,
      },
    },
    lotus: {
      name: 'Hanging Lotus',
      reach: 3,
      reveal: {
        title: 'The Hanging Lotus',
        lines: ['A lotus that hangs its head above still water.', 'Its light comes from within, soft and unhurried —', 'as if it has kept a lamp lit through the long night.'],
        glow: '255, 176, 120',
        delay: 1.1,
        least: 0.8,
      },
    },
    leaf: {
      name: 'Green Leaf',
      reach: 2.4,
      reveal: {
        title: 'The Green Leaf',
        lines: ['The last green leaf on a tree the lightning split.', 'The tree died long ago, yet this one leaf grew —', 'as if something in it would not let go.'],
        glow: '120, 230, 90',
        delay: 1.1,
        least: 0.8,
      },
    },
  },
} as const;

/**
 * The Molten Stones (Meshy's 四层熔火叠石-火焰微闪.glb; public/assets/molten-stones.glb, packed by tools/glb/pack.py
 * base=1024 normal=1024 mr=512): three lava-cracked river stones, a clear crystal on top, a small flame in it that
 * flickers. They belong to the fire altar. They stand in the middle of the floating stone ring, `atRing` metres
 * across (the model is `width` across and `height` high), where the Unshadow Stones stood until 2026-12-16; she
 * picks them up there (PICKUP.items.stone) and sets them on the fire altar (ALTARS.fire), which wakes.
 */
export const MOLTEN = {
  file: './assets/molten-stones.glb',
  width: 0.94,
  height: 0.83,
  atRing: 1.5,
  sink: 0.04,
  crystalOpacity: 0.55,
  /**
   * Its top piece (since 2026-12-16 the only part she takes: the three stones stay in the ring): the crystal and the
   * flame in it, by the model's node names; and the crystal's size in the model (`foot`: how high its underside is).
   */
  top: ['Clear_Crystal_Top', 'Inner_Flame'] as string[],
  crystal: { width: 0.45, height: 0.23, foot: 0.63 },
} as const;

/**
 * Three stone altars round the rune circle in the middle of the map, as a triangle, each on open grass between the
 * paths that meet there and clear of the three rune stones (Meshy's 花之祭坛, 火祭坛 and 水祭坛, each a round stone
 * stage 1.9 units across with a bowl and a carving; packed by tools/glb/pack.py base=2048 normal=1024 mr=1024 into
 * public/assets/altars/). Each stands `out` metres from the circle's middle on bearing `deg` (0 north, 90 east),
 * its front turned to the middle, `scale` times its size (5.7 m across), sunk `sink` into the ground. Solid.
 */
export const ALTARS = {
  /**
   * Standing within `hintWithin` metres of the edge of an altar that is still asleep, a line says what it waits for
   * and where that is (`hints`); once she carries it and is near enough, the prompt to set it down takes over.
   */
  hintWithin: 3.5,
  hints: {
    fire: 'The fire altar sleeps · it waits for the First Ember, on the Molten Stones in the stone ring to the south-west',
    water: 'The water altar sleeps · it waits for the Green Leaf, on the Lightning-Split Tree to the north-west',
    flower: 'The flower altar sleeps · it waits for the Hanging Lotus, by the dock on the lake to the east',
  },
  /** ...and carrying it already, but not yet near enough to set it down. */
  hintCarrying: { fire: 'The fire altar sleeps · step up to it with the First Ember', water: 'The water altar sleeps · step up to it with the Green Leaf', flower: 'The flower altar sleeps · step up to it with the Hanging Lotus' },
  scale: 3,
  sink: 0.12,
  /** Its solid round, as a share of its half width. */
  solid: 0.9,
  /**
   * The fire altar wakes when the Molten Stones (MOLTEN) are set on it: she must be carrying them and stand within
   * `reach` of its edge. They stand `stones` metres across at `bowl` (the altar's own units from its middle: its
   * bowl). Then what is painted as fire on it glows (`glow` strong), a light of this `colour` flickers over it, and
   * the game burns a flame on the stones; it all comes up over `wake` seconds and flickers by `flicker` (0 steady).
   */
  fire: {
    reach: 1.6,
    bowl: [0, -0.04, 0.2] as [number, number, number],
    /** The crystal on the altar: metres across (it is 0.72 m on the stones in the ring). */
    crystal: 0.6,
    glow: 2.6,
    wake: 1.2,
    flicker: 0.3,
    light: { colour: 0xff7a2a, intensity: 26, reach: 14, up: 1.0 },
    flame: 2.4,
  },
  /**
   * The water altar wakes when the Green Leaf (LIGHTNING_LEAF, picked up under the Lightning-Split Tree) is set on
   * it, as the fire altar does: the leaf lies in its `bowl`, `leaf` times its size and turned `leafTurn`; what is
   * painted as water on it (its wave, pools and falls) glows and starts to flow: bright bands slide down it, `bands`
   * to the metre, `speed` fast; a light of this `colour` stands over it. (`flicker` 0.08: water breathes, it does not
   * flicker.)
   */
  water: {
    reach: 1.6,
    bowl: [-0.08, 0.025, 0.3] as [number, number, number],
    leaf: 0.8,
    leafTurn: 0.6,
    glow: 2.2,
    wake: 1.6,
    flicker: 0.08,
    flow: { bands: 9, speed: 5 },
    light: { colour: 0x4fd8ff, intensity: 18, reach: 12, up: 1.2 },
  },
  /**
   * The flower altar wakes when the Hanging Lotus (POND.lotus, picked up by the dock) is set on it: the lotus stands
   * on the flowers in its `bowl`, `lotus` metres across, and opens (from `bud` of its size) as the altar wakes over
   * `wake` seconds; what is painted as flowers on it (the pink and white parts) swells open (`swell`, in its own
   * units, along the surface) and glows; petals fall round it (`petals`: how many, how big, from `top` down to `floor`
   * in its own units, within `spread` of its middle, `fall` seconds each); a pink light stands over it.
   */
  flower: {
    reach: 1.6,
    bowl: [-0.04, 0.03, 0.18] as [number, number, number],
    lotus: 1.1,
    bud: 0.12,
    swell: 0.007,
    glow: 0.3,
    /** The lotus's own halo on the altar (it was made to shine over dark water). */
    halo: 0.22,
    wake: 3,
    flicker: 0.05,
    // (40 petals at first; 140 since the user asked for more, a little bigger and deeper pink, falling from higher and wider)
    petals: { count: 140, size: 0.09, colour: 0xf06fa2, top: 0.85, floor: -0.26, spread: 1.05, fall: 5.5 },
    light: { colour: 0xff9ad0, intensity: 9, reach: 11, up: 1.3 },
  },
  list: [
    // (fire stood north, water south-east and flower west-south-west at first; swapped round on 2026-12-16)
    { id: 'water', file: './assets/altars/water.glb', deg: 8, out: 10.5 },
    { id: 'flower', file: './assets/altars/flower.glb', deg: 140, out: 11 },
    { id: 'fire', file: './assets/altars/fire.glb', deg: 250, out: 11 },
  ],
} as const;

/**
 * The treasure chest behind the cracked wall (the only one; another stood by the dock until 2026-12-16): the
 * bronze-bound oak chest, 古铜橡木宝箱-可开启低模-v2.glb (Meshy), about 1 m wide and 0.67 m high, packed by
 * tools/glb/pack.py (base=1024 normal=1024 mr=512) into public/assets/chest.glb. Its lid is on a hinge and the file
 * has a `Chest_Open` clip (1.15 s).
 */
export const CHEST = {
  file: './assets/chest.glb',
  scale: 1.15,
  sink: 0.02,
  /**
   * Shut, it stands in the sandbox's Mythic Chest aura (src/vfx/elemental/chestAura.js): `aura` times the sandbox's
   * size, `light` times its light. The interact key within `reach` opens it (the file's `clip`, played once and
   * held open) and the aura stops and fades. It holds nothing yet. Shut again when the chapter is entered again.
   */
  aura: 1.1,
  light: 0.6,
  reach: 2.2,
  clip: 'Chest_Open',
} as const;

/**
 * The route's flame on her hand: how far from her wrist toward the root of her middle finger it burns (0 the wrist,
 * where it was until 2026-12-18; 1 the knuckle; more than 1 goes on toward the fingers). About 0.75 is the middle
 * of her palm.
 */
// (1.05 since later the same day, asked "a little more toward the fingers": just past the knuckle. It was 0.75.)
export const HAND_FLAME = { along: 1.05 };
/**
 * Where the five flames burn: on the five-element altar in the courtyard (ELEMENT_ALTAR, since 2026-12-19), each in
 * front of its element, `lift` metres over the boards, at `scale` of the prefab. She walks up onto the boards and
 * takes a flame within `reach` metres of it (level distance; the nearest flame wins). (Until 2026-12-19 they burnt
 * in the gaps between the stone altar's rune pillars, and before 2026-12-13 in a ring round its crystal.) Within
 * `approach` metres of a flame, a card about its route shows on the HUD (Hud.routeIntro): the nearest flame's,
 * which keeps the card until another is `stick` metres nearer, so it does not flicker between two flames she stands
 * about level with.
 */
// `orbs`: whether the flames are drawn there at all. Not since 2026-12-19 ("remove 5 element glow balls"): the five
// elements burn, crackle, swirl, bubble and frost on their own (ELEMENT_ALTAR.fx), and she takes a route at its
// element, from the same place; the flame she takes still burns on her hand.
export const ROUTE_STAGE = { orbs: false, lift: 1.0, scale: 0.7, reach: 2.2, approach: 6, stick: 0.4 };

/**
 * EACH ROUTE'S LEVEL-UP CARDS (the Sandbox Skills Plan doc), after its starting skill and besides its Ultimate. A
 * card is offered from `unlock` (her level); taking it again raises it to Lv 2 and Lv 3. She holds five skills at
 * most, the starting skill among them (PATH_SLOTS); once they are full, another of the route's cards comes as a swap
 * for the one she holds at the lowest level. Each fires on its own on its cooldown, with the sandbox's skill (`id`,
 * src/vfx/elemental) and its sounds, and lands where the skill does (its beat, or `hitAt`):
 *   burst    one hit on everything within `radius` of where it lands;
 *   zone     keeps hitting everything within `radius` for `seconds` (every half second), `damage` in all;
 *   nova     one hit on everything within `radius` of her;
 *   front    one hit on everything ahead of her within `radius`, `angle` either side of her aim;
 *   beam     hits everything within `halfWidth` of a line `length` long from her, `damage` in all over `seconds`;
 *   darts    one hit within `radius` of where they strike, at most the skill's reach ahead;
 *   shield   raised when a foe comes within `threat`: soaks up `absorb` a level for `lasts` seconds (and, with
 *            `damage`, bursts round her where it breaks).
 * Damage is Lv 1's, before the player-level bonus (as every move's). `cooldown` at Lv 1, `cdStep` off it a level.
 * Lv 3 makes it bigger and nothing else: `lv3` times its radius (a beam's length, or its width with `lv3Width`), a
 * shield's absorb. Route magic: every hit breaks vine armour.
 */
export type PathCardShape = 'burst' | 'zone' | 'nova' | 'front' | 'beam' | 'darts' | 'shield';
export interface PathCardDef {
  id: string;
  name: string;
  short: string;
  desc: string;
  shape: PathCardShape;
  damage: number;
  cooldown: number;
  cdStep: number;
  unlock: number;
  radius?: number;
  angle?: number;
  length?: number;
  halfWidth?: number;
  seconds?: number;
  /** Seconds a zone leaves foes slowed each time it ticks (Frost Pop's slow). */
  slow?: number;
  /** Seconds after the cast when it lands, where the skill's own beat is not that moment. */
  hitAt?: number;
  /** A zone that starts at the cast (a pool before its burst) rather than where the skill lands. */
  zoneFromCast?: boolean;
  /** A burst too, where it lands (a zone's own pool before it, Toxic Bubble). */
  burst?: number;
  /** Front skills: how far ahead of her it starts (the skill's own `forward`). */
  ahead?: number;
  absorb?: number;
  lasts?: number;
  threat?: number;
  lv3: number;
  lv3Width?: boolean;
  lv3Text: string;
}
export const PATH_SLOTS = 5;

/**
 * THE SKILL ICONS (public/icons/, from the Wildbond 3D icon set, each cropped to its square picture without its name
 * strip, 256 px): every route skill, starting skill and Ultimate by its id, each route's hand flame as `hand:<route>`,
 * and the shared passives by their upgrade id. Paths under public/, without the .jpg.
 */
export const SKILL_ICONS: Record<string, string> = {
  'hand:thunder': 'icons/thunder/thunder-hand-flame', astral: 'icons/thunder/astral-bolt', voltring: 'icons/thunder/volt-ring', shatter: 'icons/thunder/shield-break',
  shockrift: 'icons/thunder/shock-rift', stormSigil: 'icons/thunder/storm-sigil', stormfield: 'icons/thunder/storm-field',
  'hand:water': 'icons/water/water-hand-flame', plasma: 'icons/water/plasma-bolt', shield: 'icons/water/water-shield', tideRune: 'icons/water/tide-rune',
  frostrune: 'icons/water/deathfrost-rune', rain: 'icons/water/icicle-rain', torrent: 'icons/water/torrent-beam',
  'hand:poison': 'icons/poison/poison-hand-flame', venom: 'icons/poison/venom-shot', venomdarts: 'icons/poison/venom-darts', necroVortex: 'icons/poison/necro-vortex',
  venombubble: 'icons/poison/toxic-bubble', venomburst: 'icons/poison/acid-eruption', venomnova: 'icons/poison/venom-nova', venomray: 'icons/poison/venom-ray',
  'hand:fire': 'icons/fire/fire-hand-flame', emberbolt: 'icons/fire/ember-bolt', conehit: 'icons/fire/cone-burst', firerune: 'icons/fire/fire-rune',
  fissure: 'icons/fire/fissure', flamethrower: 'icons/fire/flamethrower', fireslam: 'icons/fire/charged-slam', cone: 'icons/fire/flame-cone',
  firebeam: 'icons/fire/inferno-beam', fireportal: 'icons/fire/fire-portal', fireorbs: 'icons/fire/fire-orbs',
  'hand:frost': 'icons/frost/frost-hand-flame', icelance: 'icons/frost/ice-lance', icenova: 'icons/frost/ice-nova', iceslash: 'icons/frost/ice-slash',
  iceshield: 'icons/frost/ice-shield', frozenground: 'icons/frost/frozen-ground', frostorb: 'icons/frost/frost-orb', icebeam: 'icons/frost/ice-beam',
  icerune: 'icons/frost/ice-rune',
  dmg: 'icons/passives/power-fang', rate: 'icons/passives/rapid-bond', proj: 'icons/passives/split-shot', ult: 'icons/passives/star-charge',
  crit: 'icons/passives/focus-tonic', speed: 'icons/passives/swift-paws', hp: 'icons/passives/hearty-meal', magnet: 'icons/passives/gem-sniff',
  regen: 'icons/passives/photosynth', armor: 'icons/passives/thick-hide', overheal: 'icons/passives/glimmer-berry',
};

/**
 * EACH ROUTE'S ULTIMATE (the Sandbox Skills Plan doc), cast with R when the meter is full, as the Ultimate always was
 * (its charge is unchanged). Each deals half again the old Ultimate's damage to each foe it reaches (180 at level 0,
 * +12 a level: ULTIMATE × 1.5, Star Charge's growth included), because it covers a few metres, not 11 round her; it
 * lands where the most foes are within its reach (a beam: along the line through the most). Shares of that damage:
 *   zone   over `seconds` from where it lands, every half second (Storm Field: 12 strikes of 15);
 *   beam   along `length`, `halfWidth` either side, over `seconds` in quarter-second ticks (Torrent Beam, Venom Ray);
 *   orbs   five small bursts at `orbs` seconds after the cast (20 each), then the ground (`last`: 80 at 5.5 s);
 *   burst  all of it at once where it lands (Ice Rune).
 * Extras: `slow` (seconds slowed at each hit), `poison` (4 a second for 3 s after the hit, once a foe), `freeze`
 * (seconds it cannot move), `waitSlow` (Fire Orbs: foes on the pentagon are slowed while it waits to burst).
 */
export interface PathUltDef {
  id: string;
  name: string;
  desc: string;
  shape: 'zone' | 'beam' | 'orbs' | 'burst';
  radius?: number;
  length?: number;
  halfWidth?: number;
  seconds?: number;
  orbs?: number[];
  last?: { at: number; share: number };
  slow?: number;
  poison?: { perSecond: number; seconds: number };
  freeze?: number;
  waitSlow?: number;
}
export const PATH_ULT_SCALE = 1.5;
export const PATH_ULTS: Record<PathId, PathUltDef> = {
  thunder: { id: 'stormfield', name: 'Storm Field', desc: 'A storm cloud swirls over a 4 m circle for 6 s, striking the ground inside it three times a second; foes inside are slowed.', shape: 'zone', radius: 4, seconds: 6, slow: 0.6 },
  water: { id: 'torrent', name: 'Torrent Beam', desc: 'Water gathers at her hand for 3 s, then a beam about 40 m long blasts straight ahead for about 3 s; foes in it are slowed.', shape: 'beam', length: 40, halfWidth: 1.5, seconds: 3, slow: 0.6 },
  poison: { id: 'venomray', name: 'Venom Ray', desc: 'Venom gathers at her hand for 2 s, then a beam of poison fires 12 m ahead; foes hit keep taking poison for 3 s.', shape: 'beam', length: 12, halfWidth: 1.2, seconds: 2.5, poison: { perSecond: 4, seconds: 3 } },
  fire: { id: 'fireorbs', name: 'Fire Orbs', desc: 'A pentagon of fire marks the ground with five orbs and slows what stands on it; from 4 s they burst one by one, then the whole ground explodes.', shape: 'orbs', radius: 3, orbs: [4.0, 4.3, 4.6, 4.9, 5.2], last: { at: 5.5, share: 80 / 180 }, waitSlow: 4 },
  frost: { id: 'icerune', name: 'Ice Rune', desc: 'An ice rune charges on the ground for 3 s, then bursts across 3 m and freezes the foes in it for 1 s.', shape: 'burst', radius: 3, freeze: 1 },
};
export const PATH_CARDS: Record<PathId, PathCardDef[]> = {
  thunder: [
    { id: 'voltring', name: 'Volt Ring', short: 'Volt', desc: 'A ring of current tightens round her, collapses with a flash and throws 15 bolts of lightning outward.', shape: 'nova', damage: 36, cooldown: 6, cdStep: 0.5, unlock: 2, radius: 4.5, lv3: 1.25, lv3Text: 'Ring and bolts reach 25% further' },
    { id: 'shatter', name: 'Shield Break', short: 'Break', desc: 'A crackling shell of lightning wraps her and soaks up hits, then bursts and scatters sparks at foes nearby.', shape: 'shield', damage: 54, absorb: 30, lasts: 6, threat: 8, radius: 3, cooldown: 9, cdStep: 0.7, unlock: 3, lv3: 1.25, lv3Text: 'Absorbs 25% more; the burst reaches 25% further' },
    { id: 'shockrift', name: 'Shock Rift', short: 'Rift', desc: 'The ground under the nearest foes bursts open in a flash, and blue current crackles through the cracks.', shape: 'burst', damage: 40, radius: 2.5, cooldown: 4.5, cdStep: 0.4, unlock: 4, lv3: 1.25, lv3Text: 'Crack 25% wider' },
    { id: 'stormSigil', name: 'Storm Sigil', short: 'Sigil', desc: 'A blue warning circle 3 m across glows under the nearest foes; 3 s later lightning strikes inside it.', shape: 'burst', damage: 79, radius: 3, cooldown: 7, cdStep: 0.6, unlock: 5, lv3: 1.25, lv3Text: 'Circle 25% wider' },
  ],
  water: [
    { id: 'shield', name: 'Water Shield', short: 'Shield', desc: 'When foes close in, a dome of water rises round her and soaks up damage while it stands.', shape: 'shield', damage: 0, absorb: 48, lasts: 9.5, threat: 8, cooldown: 5, cdStep: 0.4, unlock: 2, lv3: 1, lv3Text: 'Nothing new' },
    { id: 'tideRune', name: 'Tide Rune', short: 'Rune', desc: 'A rune of water writes itself in a 3 m circle under the nearest foes and bursts in a ripple.', shape: 'burst', damage: 54, radius: 3, cooldown: 6, cdStep: 0.5, unlock: 3, lv3: 1.25, lv3Text: 'Circle 25% wider' },
    { id: 'frostrune', name: 'Deathfrost Rune', short: 'Frost', desc: 'A ring of ice runes writes itself under the nearest foes and bursts; the frozen circle bites and slows everything in it for 4 s.', shape: 'zone', damage: 72, radius: 2.66, seconds: 4, slow: 0.6, cooldown: 9, cdStep: 0.7, unlock: 4, lv3: 1, lv3Text: 'Nothing new' },
    { id: 'rain', name: 'Icicle Rain', short: 'Icicles', desc: 'Icicles rain into a 3.5 m circle, each shattering in frost where it lands.', shape: 'zone', damage: 64, radius: 3.5, seconds: 3, cooldown: 8, cdStep: 0.6, unlock: 6, lv3: 1.25, lv3Text: 'Circle 25% wider' },
  ],
  poison: [
    { id: 'venomdarts', name: 'Venom Darts', short: 'Darts', desc: 'Three venom darts curve out from her hand and strike 8 m ahead in a ring of poison.', shape: 'darts', damage: 33, radius: 1.5, cooldown: 3, cdStep: 0.2, unlock: 2, lv3: 1.5, lv3Text: 'Ring of poison 50% wider' },
    { id: 'necroVortex', name: 'Necro Vortex', short: 'Vortex', desc: 'A dark whirlpool opens under the nearest foes and grinds at everything inside it while it turns.', shape: 'zone', damage: 56, radius: 3, seconds: 8, cooldown: 6.5, cdStep: 0.5, unlock: 3, lv3: 1, lv3Text: 'Nothing new' },
    { id: 'venombubble', name: 'Toxic Bubble', short: 'Bubble', desc: 'A poison orb rises over a 3 m pool of swirling venom and bursts after 2 s in a splash of acid.', shape: 'zone', damage: 30, burst: 40, zoneFromCast: true, radius: 3, seconds: 2, cooldown: 7, cdStep: 0.6, unlock: 4, lv3: 1.25, lv3Text: 'Pool 25% wider' },
    { id: 'venomburst', name: 'Acid Eruption', short: 'Acid', desc: 'Venom erupts from the ground under the nearest foes in a 2.5 m splash.', shape: 'burst', damage: 40, radius: 2.5, cooldown: 4.5, cdStep: 0.4, unlock: 5, lv3: 1.25, lv3Text: 'Splash 25% wider' },
    { id: 'venomnova', name: 'Venom Nova', short: 'Nova', desc: 'A yellow-green glow gathers on her, then bursts into a ring of venom and dark smoke round her feet.', shape: 'nova', damage: 30, radius: 3, cooldown: 5, cdStep: 0.4, unlock: 7, lv3: 1.33, lv3Text: 'The ring is a third wider' },
  ],
  fire: [
    { id: 'conehit', name: 'Cone Burst', short: 'Burst', desc: 'A fan of fire bursts straight onto the nearest foe, with no flight time.', shape: 'burst', damage: 42, radius: 1.5, cooldown: 3.2, cdStep: 0.3, unlock: 2, lv3: 2.3, lv3Text: 'Fan of fire reaches 2 m further' },
    { id: 'firerune', name: 'Fire Rune', short: 'Rune', desc: 'A rune circle 2.5 m across glows under the nearest foes; after 2 s a pillar of fire roars up from it.', shape: 'burst', damage: 68, radius: 2.5, cooldown: 6, cdStep: 0.5, unlock: 3, lv3: 1.25, lv3Text: 'Circle 25% wider' },
    { id: 'fissure', name: 'Fissure', short: 'Fissure', desc: 'The ground splits ahead of her in a 10 m cone and molten spikes burst up.', shape: 'front', damage: 45, radius: 10, angle: 0.35, ahead: 0.5, cooldown: 5, cdStep: 0.4, unlock: 5, lv3: 1.3, lv3Text: 'Cone reaches 3 m further' },
    { id: 'flamethrower', name: 'Flamethrower', short: 'Flames', desc: 'A jet of fire pours from her hand at the foes ahead; after 2.5 s it turns into a hotter blue-white beam.', shape: 'beam', damage: 56, length: 16, halfWidth: 1.2, seconds: 2.5, cooldown: 7, cdStep: 0.6, unlock: 6, lv3: 1.25, lv3Text: 'The jet reaches 20 m instead of 16 m' },
    { id: 'fireslam', name: 'Charged Slam', short: 'Slam', desc: 'Wind and fire gather round her for 2.5 s, then she strikes: a nova of fire and a wall of flame ahead.', shape: 'front', damage: 90, radius: 6, angle: 0.9, ahead: 0, cooldown: 8, cdStep: 0.6, unlock: 7, lv3: 1.25, lv3Text: 'Nova and wall of flame 25% larger' },
    { id: 'cone', name: 'Flame Cone', short: 'Cone', desc: 'A blast of flame fans out ahead of her and leaves a scorched wedge full of embers.', shape: 'front', damage: 54, radius: 14, angle: 0.35, ahead: 0, cooldown: 6, cdStep: 0.5, unlock: 8, lv3: 1.25, lv3Text: 'Cone 25% longer' },
    { id: 'firebeam', name: 'Inferno Beam', short: 'Inferno', desc: 'A great beam of fire roars 24 m from her hand, a comet head and flaming streaks along it.', shape: 'beam', damage: 72, length: 24, halfWidth: 1.5, seconds: 3, cooldown: 9, cdStep: 0.7, unlock: 12, lv3: 1.5, lv3Width: true, lv3Text: 'Beam 50% wider' },
    { id: 'fireportal', name: 'Fire Portal', short: 'Portal', desc: 'Rocks burst from the ground ahead and a standing ring of fire opens, burning everything that comes near it.', shape: 'zone', damage: 88, radius: 2.5, seconds: 3, ahead: 3, cooldown: 11, cdStep: 0.9, unlock: 14, lv3: 1.25, lv3Text: 'Burns foes 25% further from it' },
  ],
  frost: [
    { id: 'icenova', name: 'Ice Nova', short: 'Nova', desc: 'Spikes of ice burst out of the ground all round her.', shape: 'nova', damage: 30, radius: 3.5, cooldown: 5, cdStep: 0.4, unlock: 2, lv3: 1.25, lv3Text: 'Spikes reach 25% further' },
    { id: 'iceslash', name: 'Ice Slash', short: 'Slash', desc: 'A crescent of ice cuts across the ground in front of her.', shape: 'front', damage: 32, radius: 5, angle: 1.0, ahead: 0.6, cooldown: 3.5, cdStep: 0.3, unlock: 3, lv3: 1.25, lv3Text: 'Crescent 25% wider' },
    { id: 'iceshield', name: 'Ice Shield', short: 'Wall', desc: 'A wall of ice rises round her and holds, taking the hits meant for her.', shape: 'shield', damage: 0, absorb: 40, lasts: 6, threat: 8, cooldown: 10, cdStep: 0.8, unlock: 5, lv3: 1.25, lv3Text: 'Absorbs 25% more' },
    { id: 'frozenground', name: 'Frozen Ground', short: 'Freeze', desc: 'The ground freezes over in a 3 m circle at once and stays frozen for 4 s.', shape: 'zone', damage: 32, radius: 3, seconds: 4, slow: 0.6, cooldown: 8, cdStep: 0.6, unlock: 7, lv3: 1.25, lv3Text: 'Circle 25% wider' },
    { id: 'frostorb', name: 'Frost Orb', short: 'Orb', desc: 'Shards gather over a 2.2 m circle, an orb of ice forms and hovers, then it bursts into crystal at 6.5 s.', shape: 'burst', damage: 101, radius: 2.2, hitAt: 6.5, cooldown: 9, cdStep: 0.7, unlock: 9, lv3: 1.25, lv3Text: 'Burst 25% wider' },
    { id: 'icebeam', name: 'Ice Beam', short: 'Beam', desc: 'Frost gathers at her hand for 3 s, then a beam of ice fires 24 m ahead.', shape: 'beam', damage: 100, length: 24, halfWidth: 1.2, seconds: 2.8, cooldown: 10, cdStep: 0.8, unlock: 11, lv3: 1.5, lv3Width: true, lv3Text: 'Beam 50% wider' },
  ],
};

/**
 * Sandbox skill list (key G): the casting sandbox's five skill rows, every skill in them, cast from Meshy toward the
 * nearest enemy in its reach (else straight ahead), each with the sounds it has there. Looks only, no damage, as the
 * skill test's casting effects. The keys only work while the list is open. The fire and frost rows keep the
 * sandbox's own keys (Alt/Option + 1…0 and J, Shift + 1…8); the thunder, water and poison rows' letters there are
 * the game's movement, jump, Ultimate and lists, so they take the number row and the keys beside it. (G is the skill
 * test's Plasma Bolt while that list is open: every letter is some list's.)
 * Each skill is [key, the game's name for it (src/vfx/elemental), its name in the sandbox].
 */
export const SANDBOX_ROWS = {
  toggleKey: 'KeyG',
  rows: [
    { name: 'Thunder', skills: [['Digit1', 'astral', 'Astral Bolt'], ['Digit2', 'stormSigil', 'Storm Sigil'], ['Digit3', 'shatter', 'Shield Break'], ['Digit4', 'voltring', 'Volt Ring'], ['Digit5', 'stormfield', 'Storm Field'], ['Backquote', 'shockrift', 'Shock Rift']] },
    { name: 'Water', skills: [['Digit6', 'plasma', 'Plasma Bolt'], ['Digit7', 'tideRune', 'Tide Rune'], ['Digit8', 'shield', 'Water Shield'], ['Digit9', 'torrent', 'Torrent Beam'], ['Digit0', 'rain', 'Icicle Rain']] },
    { name: 'Poison', skills: [['Minus', 'venom', 'Venom Shot'], ['Equal', 'venombubble', 'Toxic Bubble'], ['BracketLeft', 'venomnova', 'Venom Nova'], ['BracketRight', 'venomdarts', 'Venom Darts'], ['Semicolon', 'venomburst', 'Acid Eruption'], ['Quote', 'venomray', 'Venom Ray'], ['Backslash', 'necroVortex', 'Necro Vortex']] },
    { name: 'Fire', skills: [['Alt+Digit1', 'emberbolt', 'Ember Bolt'], ['Alt+Digit2', 'conehit', 'Cone Burst'], ['Alt+Digit3', 'firehand', 'Hand Flame'], ['Alt+Digit4', 'fireorbs', 'Fire Orbs'], ['Alt+Digit5', 'firebeam', 'Inferno Beam'], ['Alt+Digit6', 'fireslam', 'Charged Slam'], ['Alt+Digit7', 'flamethrower', 'Flamethrower'], ['Alt+Digit8', 'firerune', 'Fire Rune'], ['Alt+Digit9', 'fissure', 'Fissure'], ['Alt+Digit0', 'fireportal', 'Fire Portal'], ['KeyJ', 'cone', 'Flame Cone']] },
    { name: 'Frost', skills: [['Shift+Digit1', 'icelance', 'Ice Lance'], ['Shift+Digit2', 'frostorb', 'Frost Orb'], ['Shift+Digit3', 'icenova', 'Ice Nova'], ['Shift+Digit4', 'iceshield', 'Ice Shield'], ['Shift+Digit5', 'icebeam', 'Ice Beam'], ['Shift+Digit6', 'frozenground', 'Frozen Ground'], ['Shift+Digit7', 'iceslash', 'Ice Slash'], ['Shift+Digit8', 'icerune', 'Ice Rune']] },
  ] as { name: string; skills: [string, string, string][] }[],
};
/**
 * Cast animation list (key I): her 15 cast gestures, every clip MESHY.gestures names, one key each, played on
 * whichever heroine is playing, with her palm glow and the moment the spell would leave. The keys only work while the
 * list is open. `modeKey` switches between the gesture as the game plays it (the part around the release, at game
 * speed) and the whole clip at its own speed; `allKey` plays them all in turn, `gap` seconds apart (again to stop).
 * `uses` names the skill keys of MESHY.gestures that are not level-up moves (those take their name from MOVES).
 */
export const CAST_TEST = {
  toggleKey: 'KeyI',
  keys: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash'],
  // (M for mode: not O, which reads as the 0 key in the list)
  modeKey: 'KeyM',
  allKey: 'KeyJ',
  gap: 0.5,
  uses: { bolt: 'Fire Bolt', fireball: 'Fireball', cinder: 'Fireball, meteor', ring: 'Torrent Beam', ultimate: 'Ultimate', rune: 'Waking a rune' } as Record<string, string>,  /**
   * A clip shown in the list by the name of the animation it came from, where that is known (the clip keeps the
   * name the game looks for). Meshyra's: Mixamo's Magic Heal.
   */
  names: { Attack_2H_06: 'Magic Heal' } as Record<string, string>,
};

/**
 * Idle and footwork list (key O): her idles, and the rest of what her body does without a spell, each on a key,
 * played on her where she stands, for looking at one animation at a time (and against its Mixamo original). The keys
 * only work while the list is open. An idle stays until she moves; a stride plays on the spot until `standKey` or
 * she moves; a turn turns her that far; the jump is the jump. `from` says where a clip came from, where known.
 */
export const BODY_TEST = {
  toggleKey: 'KeyO',
  keys: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'Quote'],
  standKey: 'KeyK',
  rows: [
    { kind: 'idle', clip: 'Idle', name: 'Idle', from: 'Mixamo neutral idle' },
    { kind: 'idle', clip: 'Idle_1', name: 'Idle 1', from: '' },
    { kind: 'idle', clip: 'Idle_2', name: 'Idle 2', from: '' },
    { kind: 'idle', clip: 'Idle_3', name: 'Idle 3', from: '' },
    { kind: 'gait', gait: 'walk', name: 'Normal pace', from: 'Mixamo running, slowed' },
    { kind: 'gait', gait: 'run', name: 'Run', from: 'Mixamo running, quickened' },
    { kind: 'gait', gait: 'stroll', name: 'Stroll', from: 'Mixamo walking' },
    { kind: 'gait', gait: 'strafeL', name: 'Sidestep left', from: 'Mixamo left strafe' },
    { kind: 'gait', gait: 'strafeR', name: 'Sidestep right', from: 'Mixamo right strafe' },
    { kind: 'gait', gait: 'strafeLWalk', name: 'Slow sidestep left', from: 'Mixamo left strafe walking' },
    { kind: 'gait', gait: 'strafeRWalk', name: 'Slow sidestep right', from: 'Mixamo right strafe walking' },
    { kind: 'turn', deg: 90, name: 'Turn left 90°', from: 'Mixamo left turn 90' },
    { kind: 'turn', deg: -90, name: 'Turn right 90°', from: 'Mixamo right turn 90' },
    { kind: 'turn', deg: 170, name: 'Turn left, about face', from: 'Mixamo left turn' },
    { kind: 'turn', deg: -170, name: 'Turn right, about face', from: 'Mixamo right turn' },
    { kind: 'jump', name: 'Jump', from: 'Mixamo jump' },
  ] as ({ name: string; from: string } & ({ kind: 'idle'; clip: string } | { kind: 'gait'; gait: string } | { kind: 'turn'; deg: number } | { kind: 'jump' }))[],
};

/** Every cast clip the game uses, in the order of MESHY.gestures (each once): the cast animation list's rows. */
export function castClips(): { clip: string; uses: string[]; hands: 1 | 2 }[] {
  const out = new Map<string, string[]>();
  for (const [skill, clips] of Object.entries(MESHY.gestures)) {
    const name = CAST_TEST.uses[skill] ?? (MOVES as Record<string, { name: string } | undefined>)[skill]?.name ?? skill;
    for (const clip of [clips].flat()) out.set(clip, [...(out.get(clip) ?? []), name]);
  }
  return [...out].map(([clip, uses]) => ({ clip, uses: [...new Set(uses)], hands: /1H/.test(clip) ? 1 : 2 }));
}

export const BURN = { seconds: 4, tick: 0.5 };
/**
 * Venom Shot (her move): the sandbox's ability flies to the nearest enemy within its reach (its settings, `venom`);
 * where it hits, everything within `splash` metres takes the move's damage. It counts as fire, as Flare Shockwave in
 * its place did (Burning Mark, vine armour).
 */
export const VENOM = { splash: 1.5 };
/**
 * Plasma Bolt (her move): the sandbox's ability, one bolt at each of the `boltsBase` + level nearest enemies within
 * its reach (its settings, `plasma`), `stagger` seconds apart; where each hits, everything within `hitRadius` takes the
 * move's damage (as each of Seeker Sparks' sparks did, in its place).
 */
// (`boltsBase` 0 since 2026-12-20, "plasma bolt should only one bullet at default": its bolts are its level, one at Lv 1;
// they were 2 + its level, 3 to 5)
export const PLASMA = { boltsBase: 0, stagger: 0.12, hitRadius: 1.0 };
/**
 * Water Shield (her move): the sandbox's ability, a dome of water round her that goes where she goes. She raises it
 * when a monster comes within `threat` metres (the practice target, from close enough: PRACTICE_TARGET), and not
 * while one stands. While it stands (`seconds`, the dome's own: the sandbox's `shield.holdUntil`) it soaks up the
 * move's damage (its `damagePerLevel` x level, as the game's move damage grows) before her golden shield and her HP.
 */
export const WATER_SHIELD = { threat: 8, seconds: 9.5 };
/**
 * Necro Vortex (her move): the sandbox's ability, a whirlpool `radius` metres round under the nearest enemy within its
 * reach (its settings, `vortex`), opening `openAt` after the cast and turning `seconds`. Every `tick` (Toxic Pool's,
 * MIST.tick) everything inside takes `tickShare` of the move's damage: a monster that stays in it the whole time takes
 * what Star Fall's four strikes did, in its place.
 */
export const NECRO_VORTEX = { radius: 3, openAt: 0.1, seconds: 8, tickShare: 0.25 };
/**
 * Deathfrost Rune (her move): the sandbox's ability, a ring of ice runes under the nearest enemy within its reach (its
 * settings, `frostrune`), bursting `burstAt` after the cast. From then for `seconds` the frozen circle (`radius`, the
 * prefab's own) hurts everything in it every MIST.tick, as Toxic Pool did in its place, and slows it (FROST's slow,
 * `slow` seconds at a time, so while it stays in).
 */
export const DEATHFROST = { radius: 2.66, burstAt: 1.05, seconds: 4, slow: 0.6 };
/** Flare Shockwave, now a monster skill (the monster skill list): its ring, so many metres across the caster. */
export const FLARE = { radius: 4.6 };
export const ORBIT = { wispsBase: 1, orbitRadius: 2.1, spinSpeed: 2.6, hitRadius: 1.25, hitCooldown: 0.45 };
export const SEEKER = { sparksBase: 2, speed: 22, turnRate: 9, life: 2.2, hitRadius: 1.0 };

// ---------------------------------------------------------------- upgrades / vitamins

export const UPGRADES: UpgradeDef[] = [
  { id: 'dmg', icon: '🔥', name: 'Power Fang', desc: '+22% damage on every shot.', category: 'Damage', newSub: 'New upgrade', maxStacks: 99 },
  { id: 'rate', icon: '⚡', name: 'Rapid Bond', desc: 'Attack 18% faster.', category: 'Speed', newSub: 'New upgrade', maxStacks: 99 },
  { id: 'speed', icon: '💨', name: 'Swift Paws', desc: '+12% move speed. Dodge easier.', category: 'Mobility', newSub: 'New upgrade', maxStacks: 99 },
  { id: 'hp', icon: '❤️', name: 'Hearty Meal', desc: '+25 Max HP and heal 25 now.', category: 'Survival', newSub: 'New upgrade', maxStacks: 99 },
  { id: 'proj', icon: '✨', name: 'Split Shot', desc: '+1 projectile per volley.', category: 'Build', newSub: 'New upgrade', maxStacks: 6 },
  { id: 'magnet', icon: '🧲', name: 'Gem Sniff', desc: '+45% XP pickup radius.', category: 'XP', newSub: 'New upgrade', maxStacks: 99 },
  { id: 'regen', icon: '🌿', name: 'Photosynth', desc: 'Regenerate +0.7 HP every second.', category: 'Survival', newSub: 'New upgrade', maxStacks: 99 },
  { id: 'ult', icon: '🌟', name: 'Star Charge', desc: 'Ultimate charges 35% faster and its blast gets bigger.', category: 'Ultimate', newSub: 'New upgrade', maxStacks: 99 },
  { id: 'armor', icon: '🛡️', name: 'Thick Hide', desc: 'Take 12% less contact damage.', category: 'Survival', newSub: 'New upgrade', maxStacks: 4 },
  { id: 'crit', icon: '🎯', name: 'Focus Tonic', desc: '+18% crit/status chance — crits deal double damage.', category: 'Vitamin', newSub: 'New vitamin', maxStacks: 5 },
  {
    id: 'overheal',
    icon: '🫐',
    name: 'Glimmer Berry',
    desc: 'Healing past full HP is stored as a golden shield (max 60) that absorbs damage and slowly wears off.',
    category: 'Vitamin',
    newSub: 'New vitamin',
    maxStacks: 99,
  },
];

/** Numeric effect of each upgrade stack. */
export const UPGRADE_EFFECTS = {
  dmgMult: 1.22,
  rateMult: 1 / 1.18,
  speedMult: 1.12,
  hpBonus: 25,
  hpHeal: 25,
  projBonus: 1,
  magnetMult: 1.45,
  regenBonus: 0.7,
  ultRateMult: 1.35,
  ultSizeMult: 1.18,
  armorBonus: 0.12,
  critBonus: 0.18,
  overhealBonus: 0.05,
  overhealSeedHeal: 10,
};

export const CATEGORY_STRIPES: Record<UpgradeCategory | 'Move', [string, string]> = {
  Damage: ['#ffb03d', '#ff9a3d'],
  Speed: ['#ffe066', '#ffd43b'],
  Mobility: ['#8ce8c3', '#63d6a8'],
  Survival: ['#8be08b', '#66cc66'],
  Build: ['#c9a6ff', '#b78bff'],
  XP: ['#7dd3fc', '#4fc3f7'],
  Ultimate: ['#ffd166', '#f5b942'],
  Vitamin: ['#a9e29a', '#8fd07e'],
  Move: ['#ffb03d', '#ff9a3d'],
};

// ---------------------------------------------------------------- camera

export const CAMERA = {
  /** Pitch = elevation of the camera above the ground plane. */
  pitchDefaultDeg: 35,
  pitchMinDeg: 10,
  pitchMaxDeg: 90,
  /** Close third-person follow: at 7 units Meshy is about a quarter of the screen tall. */
  distance: 7,
  distanceMin: 4.5,
  /** Zoomed all the way out she is still more than a tenth of the screen. */
  distanceMax: 16,
  fov: 50,
  /** Radians per pixel of mouse movement. */
  yawPerPixel: 0.0048,
  pitchPerPixel: 0.0035,
  /** Units of distance per wheel delta unit. */
  zoomPerWheel: 0.03,
  lookHeight: 1.15,
};

// =====================================================================================
// Chapter 1 — Wildbond Forest (scene layout). North = −Z, south = +Z, east = +X.
// Everything the forest builder, triggers and (later) the rune puzzle read lives here.
// =====================================================================================

/**
 * The falls (src/game/Waterfall.ts): a rock wall first, then the water hung on it, then the mist; the pool under
 * it is the lake's own surface. Nothing is a model.
 */
export const FALLS = {
  /**
   * Whether the great falls are there. Off since 2026-12-14: the canyon mountain (CANYON) stands across the lake in
   * their place. Off, they are still made (and thrown away), so their dice are thrown and nothing placed after
   * them moves; no water lands in the lake and nothing is heard.
   */
  shown: false,
  /**
   * Where the great falls stand: on the big lake's east shore, facing west across it. `north` is how far north of
   * the lake's middle; `back` how far behind the shore line the wall's foot stands; and since they are seen from
   * the far shore, everything about them (rock, water, mist) is built `scale` times the sizes given below.
   */
  place: { north: 24, back: 1.2, scale: 1.5 },
  /**
   * The rock wall, standing on the cliff's line behind the pool, facing west over it: how wide, high and thick; how
   * far it stands forward of the cliff's line (so its foot is in the water's edge); how far its face steps back
   * between foot and top; its rock and moss colours, and how mossy (0 none, 1 all that faces the sky).
   */
  // (since 2026-12-14 the rock is the canyon mountain's tan, so wall and mountain read as one; it was grey, 0xa39a8c,
  // and mossier, 0.85)
  wall: { width: 9, height: 15, depth: 2.8, forward: 1.0, lean: 0.9, rock: 0xdbbb88, moss: 0x4d6a2f, mossy: 0.5 },
  /**
   * Rock either side of it, standing a little forward so the falls are in a recess, and stepping down to the shore
   * beyond: north (negative) and south. Each: how far along the cliff from the wall's middle, how wide,
   * how high, how far forward of the wall.
   */
  wings: [
    { along: -7.3, width: 8, height: 11.5, forward: 1.3 },
    { along: 7.4, width: 8, height: 10.5, forward: 1.1 },
    // lower shoulders beyond them, stepping the rock down to the shore: `low`, not built since 2026-12-14 (the canyon
    // mountain behind (CANYON) comes down to the shore there now; see `lowShoulders`)
    { along: -14.2, width: 8, height: 7.2, forward: 0.6, low: true },
    { along: 14.4, width: 8, height: 6.2, forward: 0.4, low: true },
    { along: -20.5, width: 7, height: 3.8, forward: 0.1, low: true },
    { along: 20.6, width: 7, height: 3.2, forward: 0, low: true },
  ],
  /** Whether the `low` shoulders are built. Off, their dice are still thrown, so nothing placed after them moves. */
  lowShoulders: false,

  /** Vines down its face either side of the water: how many, how long (least, most), how wide, and their greens. */
  vines: { count: 12, length: [3, 9] as [number, number], width: 0.55, colours: [0x1f3a20, 0x6f9a44] as [number, number] },
  /**
   * The water, in three tiers: off the top of the wall onto a rock, off that rock onto a larger one lower down and
   * further out, and off that into the pool. Each tier is ONE curved sheet: how wide, the height it leaves from and
   * lands at (above the water), how far out from the wall's foot it leaves (negative: back against the leaning
   * face), and how it stands off, bows and is thrown clear. `rock` is the ledge it lands on: how far out, how
   * long across, how thick.
   */
  tiers: [
    { width: 4.8, from: 14.5, to: 9.6, out: -0.8, off: 0.1, bow: 0.25, throw: 0.9, rock: { out: 0.45, across: 6.4, thick: 1.5 } },
    { width: 5.5, from: 9.6, to: 4.5, out: 1.0, off: 0.05, bow: 0.3, throw: 1.1, rock: { out: 2.2, across: 7.4, thick: 1.7 } },
    { width: 6.0, from: 4.5, to: 0, out: 3.0, off: 0.05, bow: 0.35, throw: 1.3 },
  ] as { width: number; from: number; to: number; out: number; off: number; bow: number; throw: number; rock?: { out: number; across: number; thick: number } }[],
  /** The curtain's look: how fast its picture runs down (m/s), how many streaks to the metre, how solid. */
  curtain: { width: 6.0, below: 0.5, speed: 1.05, dense: 1.5, off: 0.1, bow: 0.28, throw: 1.75, opacity: 0.96 },
  /** The mist at its foot: eight soft sheets, each this big (least, most), spread this far out from the fall and up from the water, each rising `rise` metres as it thins, `riseRate` times a second. */
  mist: { sheets: 8, size: [4, 5.2] as [number, number], out: 3.2, up: 1.6, opacity: 0.42, rise: 4.5, riseRate: 0.11 },
  /** A rainbow in the mist, seen with the sun behind you: its sheet's size, how high over the water its middle is, how strong, and the distance inside which it has faded out. */
  rainbow: { width: 9, height: 5.5, up: 3.2, out: 2.2, strength: 0.2, nearest: 6 },
  /** Where the water lands: foam boils over a round this wide, and a ring leaves it this often (seconds). */
  churn: { radius: 3.2, ringEvery: 0.4 },
  /** Big rocks half buried either side of the wall: how many each side and their size (least, most). */
  flank: { perSide: 4, size: [1.5, 3.2] as [number, number] },
  /** On top of the wall: small pines (not over the water), bushes and ferns. */
  top: { pines: 3, pineHeight: [3, 5] as [number, number], bushes: 5, ferns: 9 },
  /** The sound of it: heard within `within` metres of where it lands, loudest (`loud`, 0..1) right beside it. */
  sound: { within: 10, loud: 0.5 },
  // (the great falls are across the lake, further than that from anywhere Meshy can stand, and the small fall that was
  // nearer is gone: as things are she never hears them)
} as const;

/**
 * The canyon mountain across the big lake (峡谷山地-带贴图.glb, Meshy), where the great falls were: its middle
 * valley opens on the lake's east shore and looks straight down the water at the boat, so from the dock's end you
 * see into it, its tall ridge on the left and its highest peaks on the right. public/assets/canyon.glb: the
 * delivered tile (2 million triangles, a square of mountains and plain 1.9 units across with a slab under it)
 * thinned in Blender to about 100,000, its slab, its plain and a strip along one side cut away (see README).
 * - `scale`: metres to one of its units (1.9 units across: ~300 m; its highest peak ~66 m over its plain).
 * - `mouth`: the point of it (its own units, x and z) on the floor of its middle valley where it opens between the
 *   feet of its lowest ridges; it stands `at` (world x, z), on the lake's east shore, and the valley runs from
 *   there away from `faces` (the boat off the dock's end), so it looks at it. Its ridges either side of the mouth
 *   run down into the lake; their tips stand in it as rocks. (Until 2026-12-16 it stood ~40 m further back, a strip
 *   of meadow between it and the water.)
 * - `under`: how far under the water it is still drawn; below that nothing of it is (it stands in the lake now,
 *   and its lowest parts showed through the water as dark shapes).
 * - `flood`: how high the lake stands over its (cut away) plain, in its own units: it is sunk so that its valley
 *   floor and the feet of its ridges are under the lake, and the lake runs up into them, as if fed by the snow
 *   water off the mountain (since 2026-12-16; its plain was 5 m down before, and dry meadow filled its valley).
 *   Which ground that floods was read off the mountain by tools/glb/canyon_lake.py, into
 *   src/game/canyonLakeMask.ts: run it again whenever `flood` or the model changes. (`plainAt`: where that plain
 *   is in its own units.)
 * - `fog`: how much of the scene's haze it takes (1 all, like everything else). It stands 200-300 m off, where
 *   the haze is near full: at half its ridges and gullies still show.
 */
export const CANYON = {
  file: './assets/canyon.glb',
  scale: 160,
  mouth: { x: 0.12, z: 0.72 },
  at: { x: 170, z: 18.5 },
  faces: { x: 111.5, z: 22 },
  flood: 0.04,
  /** Its water is a cold mountain lake, deep right from its rocky edge: POND.deepest within this many metres. */
  shelf: 5,
  plainAt: -0.2,
  under: 0.2,
  fog: 0.5,
  /**
   * It is a snowy mountain (since 2026-12-16; src/game/CanyonSnow.ts). Heights are metres over the lake; its highest
   * peak is about 60.
   * - `from`: the snowline, which wanders `wander` up and down the mountainside (and lies lower on level ground);
   *   `band`: over how many metres snow breaks up into patches and chunks where it meets the rock.
   * - `steep`: faces steeper than the first (how far their normal points up, 0..1) shed all snow, flatter than the
   *   second hold it all. `colour` and `glow`: the snow's white, and how much of it shows even in shade.
   * - `rock`: how dark the rock is taken (1 as the model), how grey (0 all brown, 1 grey with brown patches), how
   *   mossy.
   * - `foot`: small snow patches on level ground up to `to` metres over the lake, over `share` of it; and `piles`
   *   snow piles there, this big (least, most), a few chunks beside each, every fourth crossed by footprints.
   * - `mist`: mist from `from` up, full `depth` higher, this strong at most; and `banks` soft cloud banks at the
   *   peaks, this opaque. `cool`: the light on the mountain, red, green and blue (colder and whiter than the land's).
   */
  snow: {
    from: 33,
    wander: 9,
    band: 5,
    steep: [0.3, 0.6] as [number, number],
    colour: 0xf1f6ff,
    glow: 0.1,
    rock: { dark: 0.36, grey: 0.75, moss: 0.75 },
    foot: { to: 5, share: 0.3, piles: 110, size: [0.5, 1.5] as [number, number] },
    mist: { from: 40, depth: 22, strength: 0.6, colour: 0xe4ebf4, banks: 14, opacity: 0.34 },
    cool: [0.9, 0.98, 1.1] as [number, number, number],
  },
} as const;

/**
 * The small lake under the falls (its middle is CHAPTER1.water.pond; its surface is src/game/PondWater.ts).
 *
 * It is not a circle. `shore` is ten points round it, each a bearing in degrees (0 east, 90 south, 180 west,
 * 270 north) and a distance from the middle; the shoreline runs smoothly through them, so it has bays where a
 * point stands in and headlands where one stands out. Then the land has its say: where the ground round the lake
 * lies lower than the rest the water reaches `follow` metres further for every metre lower, and less far where it
 * lies higher (never nearer than `reach[0]` nor further than `reach[1]`). The east point is the foot of the cliff,
 * where the fall lands, and the west point is where the stream leaves: those two are `fixed`.
 */
export const POND = {
  shore: [
    { at: 0, r: 6.4, fixed: true },
    { at: 38, r: 5.3 },
    { at: 74, r: 3.5 },
    { at: 118, r: 5.7 },
    { at: 158, r: 4.2 },
    { at: 182, r: 5.7, fixed: true },
    { at: 221, r: 3.2 },
    { at: 263, r: 6.0 },
    { at: 304, r: 4.3 },
    { at: 337, r: 6.1 },
  ] as { at: number; r: number; fixed?: boolean }[],
  follow: 1.8,
  reach: [3, 6.8] as [number, number],
  /**
   * The big lake: all the east side of the map, as marked on the map view (docs/34-big-lake/asked.png). Its shore
   * is drawn the same way, round its own middle (x, z): bearings and distances, taken off the marked outline. It
   * runs from the old pool (which is now its western bay) out to `eastEdge`, a little inside the edge of the
   * ground. (A headland of rock with a hidden chamber stood in it once, on a square of dry ground; both were taken out.)
   */
  lake: {
    x: 139,
    z: 6,
    shore: [
      { at: 7.6, r: 30.3 },
      { at: 30, r: 34.6 },
      { at: 45, r: 42.4 },
      { at: 60.9, r: 61.8 },
      { at: 76.6, r: 90.5 },
      { at: 89.3, r: 82 },
      { at: 104.4, r: 68.2 },
      { at: 125.2, r: 53.8 },
      { at: 146.3, r: 43.3 },
      { at: 176.9, r: 37.1 },
      { at: 208.6, r: 37.6 },
      { at: 242.9, r: 46.1 },
      { at: 266.5, r: 66.1 },
      { at: 283.1, r: 92.4 },
      { at: 290.2, r: 81 },
      { at: 303.1, r: 54.9 },
      { at: 315, r: 42.4 },
      { at: 330, r: 34.6 },
    ],
    eastEdge: 168,
    /** Bays and points worked into the outline: the shore stands up to this far in or out of it. */
    ragged: 4.5,
    /** Meshy can wade water this deep and no deeper. */
    wade: 0.75,
  },
  /** The bed: `depth` in the middle, shelving up to nothing at the shore over the first `shelf` metres in. */
  depth: 1.3,
  shelf: 3.4,
  /** ...and the big lake goes on down to this, over `deepShelf` metres from its shore. */
  deepest: 2.6,
  deepShelf: 14,
  /** Meshy can wade the shallows; the deep middle (this far across) is walked round. */
  deepCore: 2.2,
  /** The water's own colour over the shallows and over the deep, and how opaque it is at the edge and in the middle. */
  shallow: 0x8fb9a8,
  deep: 0x12466b,
  opacity: [0.3, 0.8] as [number, number],
  /** What it reflects: the sky overhead and at the horizon, and the sun. */
  sky: [0x7d86c9, 0xf2c9b4] as [number, number],
  sun: 0xfff1cf,
  /** Ripples: how high they stand in a calm and in a blow, and how often the wind comes round (radians a second). */
  ripple: { calm: 0.012, windy: 0.05, gustEvery: 0.17 },
  /** How strong the foam at the edge is (0 none). */
  foam: 0.85,
  /** A ring from a splash: how fast it spreads (m/s), how long it lasts (s), how high it stands. Meshy starts one every `stride` metres she wades. */
  ring: { speed: 2.4, life: 1.6, height: 0.05, stride: 0.55 },
  /** Round the shore: rocks on the north side, reeds on the south, a small wooden dock south of the bay, run out east over the lake (`south`: how far south of the bay's middle). */
  rocks: { count: 11, from: 205, to: 335, size: [0.3, 0.95] as [number, number] },
  reeds: { count: 80, from: 48, to: 150, height: [1.1, 2.1] as [number, number], inFromShore: [-0.3, 1.1] as [number, number], heads: 0.4 },
  /** No tree stands in this ground round the pool and the rock behind it (map x from, x to, z from, z to): marked on the map view, docs/37-pool-cleared/asked.png. */
  open: [86, 135, 2, 32] as [number, number, number, number],
  /**
   * Water lilies (public/assets/yard/lilies.glb: one raft of pads and flowers 3.6 m across): a few rafts close
   * together in the quiet south-west of the old pool, between the willow and the reeds. Each: metres east and
   * south of the pool's middle, its turn, its size against the model. They lie `sunk` below the water's level (the
   * model's pads stand a little above its foot) and rise and fall `bob` metres with the water.
   */
  lilies: {
    file: './assets/yard/lilies.glb',
    rafts: [
      { east: -2.9, south: 1.1, turn: 0.4, size: 1 },
      { east: -1.0, south: 2.9, turn: 2.3, size: 0.8 },
      { east: -3.6, south: -1.3, turn: 4.1, size: 0.7 },
    ],
    sunk: 0.09,
    bob: 0.012,
    /**
     * More of them round the dock and the boat: `perSide` rafts down each side of the dock, `rows` deep, and
     * `roundBoat` in a ring round the boat (open toward the dock), `boatRows` rings deep (each ring out has more), sizes from `size[0]` to `size[1]`
     * of the model, `clear` metres of open water kept between a raft and the boards or the hull. (Until 2026-12-13
     * the boat had two rings of 8 and 13; now three of 12, 19 and 26.)
     */
    // (`rows`: how many rafts deep the lilies lie out from the boards; 2 is twice the water of 1)
    byDock: { perSide: 6, roundBoat: 12, rows: 2, boatRows: 3, size: [0.6, 1] as [number, number], clear: 0.1 },
  },
  // (`walledFrom`: from this far past the water's edge out to its end, the dock's long sides are edges: it is walked on and off at its land end)
  dock: { south: 8.8, onLand: 1.1, length: 12, width: 1.5, above: 0.38, walledFrom: 0.8 },
  /**
   * The boat moored off the dock's end (public/assets/yard/boat.glb: 6 m long, an awning amidships, one oar). It
   * lies across the end of the dock, `off` metres of water between them, turned `skew` from square, its keel
   * `draught` below the water. It rides the water slowly: it rises and falls `heave` metres, rolls `roll` and
   * pitches `pitch` (radians) from side to side and end to end, and swings `swing` on its mooring; `slow` is how
   * fast all of that goes (1 = a roll every six seconds or so).
   */
  boat: { file: './assets/yard/boat.glb', beam: 2.12, off: 0.35, skew: 0.12, draught: 0.34, heave: 0.045, roll: 0.05, pitch: 0.018, swing: 0.03, slow: 1 },
  /**
   * The Hanging Lotus (倒垂荷花, since 2026-12-13): one great lotus whose full pink bloom hangs head-down from a
   * curved stalk over its own pad, glowing warm gold from inside. public/assets/yard/hanging-lotus.glb, packed by
   * tools/glb/pack.py (base=2048 normal=1024 mr=512) from 倒垂荷花-游戏低模-v4.glb. It floats right beside the dock,
   * `fromEnd` metres in from the dock's end, on its south side (`side` 1; -1 the north), its nearest edge `gap` metres
   * off the boards, turned so its bloom leans toward them (and `turnMore` beyond that), within reach of Meshy on the
   * deck. `scale` times the model (about 0.94 m across: so its pad is about 2.4 m across and it stands about 2.2 m,
   * far bigger than the lilies' flowers), its pad `sunk` into the water; it rides the water `bob` metres like the
   * lilies. No lily raft lies within `clear` metres of it. (It floated past the boat's south end at first.)
   * `glow`: the petals round the flower's heart are lit from within in `colour`, `petals` strong, fading out to
   * `reach` (in the model's own metres) from the heart; the heart itself glows `heart` strong; a soft halo of that
   * light `halo` metres across hangs round the bloom at `haloOpacity`, and a pool of it `water` metres across lies on
   * the water under it at `waterOpacity`. All of it breathes slowly, once every `period` seconds, by `breathe`.
   */
  lotus: {
    file: './assets/yard/hanging-lotus.glb',
    fromEnd: 3.4,
    side: 1,
    gap: 0.12,
    turnMore: 0.35,
    scale: 2.6,
    sunk: 0.04,
    bob: 0.015,
    clear: 1.7,
    glow: { colour: 0xffb870, petals: 2.6, reach: 0.46, heart: 5, halo: 4.4, haloOpacity: 0.72, water: 5.2, waterOpacity: 0.42, period: 5, breathe: 0.2 },
  },
};

/**
 * Butterflies over the flower patches (src/game/Butterflies.ts). Two flat wings each, no model.
 */
export const BUTTERFLIES = {
  /**
   * No more than this many on the whole map, over at most `patches` flower patches, three to five to a patch (15, two
   * or three to a patch over 6, until 2026-12-18: "more butterflies").
   */
  most: 28,
  patches: 7,
  perPatch: [3, 5] as [number, number],
  /** A patch has butterflies only if it holds at least this many flowers, lies within `within` metres of one of the places they are wanted, and is `apart` from every other patch that has them. */
  minFlowers: 7,
  within: 22,
  apart: 14,
  /** Each flies a circle or a figure of eight this wide (radius) over its patch, this high, at this pace (radians a second), beating its wings this many times a second. */
  radius: [0.5, 1] as [number, number],
  height: [0.5, 1.5] as [number, number],
  speed: [0.55, 0.95] as [number, number],
  beats: [8, 12] as [number, number],
  /** One wing is this long and wide, in metres. */
  wing: 0.085,
  /** Light blue, light yellow, light pink, and (since 2026-12-18) white, pale orange and lilac. */
  colours: [0xa9d8ff, 0xfff0a0, 0xffc2dc, 0xf6f3ea, 0xffc994, 0xd9bcff] as number[],
  opacity: 0.78,
  /** How much brighter a wing is when it stands to the sun. */
  glow: 0.45,
  /** When Meshy is within `near` metres a butterfly rises `up` and draws `away`; it goes at rate `quick` and comes back at rate `slow` (per second). */
  flee: { near: 2, up: 1.3, away: 2.2, quick: 3.2, slow: 0.7 },
  /** A patch further from Meshy than this is switched off altogether. */
  seen: 70,
};

/**
 * Thornmaw's lair: public/assets/thorn-cave.glb, made from the delivered model by tools/blender/arena/cave.py.
 * A mound of thorns and roots 26 m across and 13 m high with a cave mouth, set against the north side of
 * Thornmaw's ring: the mouth opens on the ring, and the way out behind the ring runs into it.
 *   back    the model's origin (the foot of the mouth) stands this far north of the ring's middle
 *   sink    how far it is let into the ground
 *   mound   the round of ground it covers, for keeping trees and rocks off it: its middle this far north of the
 *           origin, and its radius
 *   glow    a dull red light in the mouth: colour, strength, reach, how far in and how high
 */
/**
 * How Thornmaw's ring lies in the meadow (since 2026-12-14). It was a clean disc of bare earth inside one hard line,
 * ringed by 110 black arcs all the same size, spacing and turn: a circle drawn on the grass. Now:
 * `ground`: the worn earth's edge wanders `wander` metres in and out of the ring's ground radius in long bays and
 * tongues, and over `band` metres the grass gives way to it, thinning as the earth comes through. Inside, grass
 * holds out in islands (noise `islandSize` metres across, where it is above `islandFrom`; the earth there is cut by
 * `islandGrass`), the earth is worn from `trodden[0]` at its edge to `trodden[1]` in the middle (never bare all
 * over: grass grows in it as thin as the earth is worn), gravel shows in patches (`gravel` at most) and leaves blow in
 * (`leaves`, least to most).
 * `heart`: in the middle a low dais of worn stone, `radius` across and `height` high: a round slab (`inner`) in a
 * ring of blocks and an outer ring of blocks (`rings`, how many in each), `missing` of the outer ones gone, grass in
 * their places. Thornmaw's three runes (fire, water, lightning) are cut into it on the bearings of the rune
 * circle's stones, glowing faintly in their colours (`runes`: size, glow, one slow breath every `period` s).
 * `stones` standing stones lean round it between `stoneAt` metres, `stoneHeight` tall, one fallen; `rubble`
 * small stones lie about it. Meshy can walk up onto it; the standing stones are solid.
 * `flowers`: wildflower patches through the ring and round its edge (their own scatter, src/grass/Scatter.ts).
 * `vines`: thorn vines in place of the black arcs, about `count` of them round the rim at uneven spacing (some
 * crowded, then a gap), `spread` metres in or out of it. Each arches `span` long and `height` high, `thick` at its
 * foot and thinning, its line turned up to `turn` radians from the rim's and leaning up to `lean`; `buried` of them
 * are half sunk in the earth, `broken` end in the air. Thorns every `thornEvery` metres, leaves every `leafEvery`,
 * small wild roses on `flowerShare` of them. Within `gate` radians of the ways in (south) and out (north) they are
 * fewer, lower and lying down. They still rise into the fight's wall.
 */
export const RING_LOOK = {
  ground: { wander: 2.4, band: 4, islandSize: 3.4, islandFrom: 0.56, islandGrass: 0.75, trodden: [0.5, 0.8] as [number, number], gravel: 0.65, leaves: [0.15, 0.5] as [number, number] },
  heart: {
    radius: 2.9,
    height: 0.22,
    inner: 1.1,
    rings: [10, 15] as [number, number],
    missing: 3,
    runes: { size: 0.82, glow: 0.7, period: 6 },
    stones: 6,
    stoneAt: [3.4, 4.6] as [number, number],
    stoneHeight: [0.8, 1.6] as [number, number],
    rubble: 16,
  },
  flowers: 30,
  vines: {
    count: 72,
    spread: 2.2,
    span: [0.7, 2.6] as [number, number],
    height: [0.35, 1.25] as [number, number],
    thick: [0.05, 0.16] as [number, number],
    turn: 0.75,
    lean: 0.6,
    buried: 0.35,
    broken: 0.25,
    thornEvery: [0.07, 0.15] as [number, number],
    leafEvery: [0.13, 0.3] as [number, number],
    flowerShare: 0.55,
    gate: 0.28,
  },
};

export const LAIR = {
  file: './assets/thorn-cave.glb',
  back: 16.5,
  sink: 0.12,
  mound: { north: 5.5, radius: 14 },
  glow: { colour: 0xff5a2a, intensity: 26, reach: 20, inside: 3.5, height: 2.6 },
} as const;

/**
 * The trees of Chapter 1 (planted by `plantWoods` in src/game/Forest.ts; the broadleaf shapes are in
 * src/game/Borrowed.ts, pines and dead trees are the Blender models in public/scenery).
 *
 * Six kinds, each where it belongs, in clumps of a few with open ground between the clumps, no two trees of a
 * clump the same height, and each tree its own shade of green.
 */
export const WOODS = {
  seed: 7719,
  /**
   * Heights in metres: a tree is big, middling or small (pines `pine.tall` times that). Even a small one is about
   * three times Meshy's 1.8 m, its crown starting above her head: until 2026-12-13 they were 2.8-3.6 (small) and
   * 5-6.5 (middling), and the small ones forked at her hip and read as trees her own size.
   */
  sizes: { big: [9, 13] as [number, number], medium: [6.8, 8.5] as [number, number], small: [5.2, 6.2] as [number, number] },
  /** A clump: how many trees, how far they stand from its middle, how close two trunks may be, and the mix of sizes. */
  clump: { trees: [3, 5] as [number, number], spread: [2.5, 7] as [number, number], apart: 2.6, mix: { big: 0.3, medium: 0.4, small: 0.3 } },
  /** Leaf colours, deep inside the crown and where the light gets in. */
  leaf: {
    oak: [0x24402a, 0x86a052] as [number, number],
    birch: [0x4d6e2c, 0xc3d672] as [number, number],
    willow: [0x4a6a34, 0xa8c264] as [number, number],
  },
  /**
   * Each tree's own shade, multiplied onto its leaves: dark green, plain, light green, yellow-green. The share of
   * each differs by kind (`shades`: dark, plain, light, yellow).
   */
  tints: [
    [0.62, 0.74, 0.6],
    [1, 1, 1],
    [1.14, 1.2, 0.98],
    [1.32, 1.22, 0.7],
  ] as [number, number, number][],
  shades: {
    giant: [0.2, 0.8, 0, 0],
    oak: [0.3, 0.34, 0.2, 0.16],
    pine: [0.7, 0.3, 0, 0],
    birch: [0, 0.25, 0.45, 0.3],
    willow: [0, 0.4, 0.35, 0.25],
  } as Record<string, [number, number, number, number]>,
  /** The great umbrella tree: a landmark north of the middle. Where each stands (map x, z) and how tall. */
  giants: [
    { x: 5, z: -37, height: 16 },
    { x: 39, z: -71, height: 13.5 },
  ],
  /** Oaks, the commonest: clumps within `nearPath` metres of a footpath's edge (least, most), round the courtyard, and a few out in the open. */
  oak: { byPaths: 34, nearPath: [5, 17] as [number, number], byCourt: 7, courtWithin: 26, open: 9, between: 21 },
  /**
   * Trees hard by the courtyard's fence, outside it: `byFence` clumps of oak within `near` metres of the fence all
   * round, and `behind` more (pine and oak by turns, so there is a tall dark back to the house) in the strip
   * `behindDeep` metres deep along the south fence behind the house. Clumps here stand as close as `between`.
   * The front is kept open: no more than `front` clumps of any kind within `frontDeep` metres of the north fence
   * (the gate's side), so the gate and the fence are seen from the trail.
   */
  court: { byFence: 16, near: [3.2, 10] as [number, number], behind: 12, behindDeep: [3.2, 17] as [number, number], between: 7.5, front: 2, frontDeep: 16 },
  /** Pines: round Thornmaw's ring (within these distances of its middle), and filling the groves of the outer forest (a clump about every `ringStep` metres there). */
  pine: { byRing: 13, ringNear: [22, 52] as [number, number], between: 13, ringStep: 9.5, tall: 1.25, mixed: 0.14 },
  /** Birches: by the pool and the stream. */
  birch: { clumps: 10, byPool: [9, 36] as [number, number], between: 11 },
  /** Willows: single trees on the pool's shore and the stream's bank, their branches hanging to the ground. */
  willow: { count: 4, fromWater: [1.6, 3.2] as [number, number], between: 9, height: [6.5, 8] as [number, number], strands: 70, width: 0.55, clearance: [0.15, 1.4] as [number, number] },
  /** Dead, burnt trees: a few near the puzzle sites (the two clue trees and the rune circle), this far from them. */
  dead: { perSite: [2, 3] as [number, number], near: [7, 16] as [number, number], height: [5.5, 9] as [number, number] },
  /** No tree stands on ground steeper than this. */
  maxSlopeDeg: 15,
};

/** One broadleaf tree's shape for src/game/Canopy.ts (see CANOPY). Lengths are in the model's own metres. */
export interface CanopySpec {
  seed: number;
  /** Whole height, and the height of the bole below the lowest tier of leaves. */
  height: number;
  trunk: number;
  /** The bole's radius at the ground, and how far up the trunk runs on as a leader (a share of the height). */
  girth: number;
  leader: number;
  /** The crown's radius, and its tiers of leaves: how many, and each tier's reach as a share of `radius`, from the lowest up. */
  radius: number;
  profile: number[];
  /** Limbs to a tier (fewer on the top one), and how much fuller the crown is on one side (0 even). */
  limbs: [number, number];
  asym: number;
  /** How far the trunk leans (a share of its height). */
  lean: number;
  /** A pad of leaves at a limb's end: its radius, how flat it is (height over width), how many sprigs it holds. */
  pad: number;
  flat: number;
  cards: number;
  /** A sprig's size; which row of the leaf picture it is cut from (0 broad leaves, 1 birch leaves); 0 sprigs reach up and out, 1 they hang. */
  card: number;
  leaf: 0 | 1;
  droop: number;
}

/**
 * The broadleaf trees' crowns (src/game/Canopy.ts, since 2026-12-13). A crown is not one mass: it is three to five
 * tiers of leaf pads at the ends of the limbs, with open air between the tiers and between the pads of a tier, so
 * sky and trunk show through. Each pad is a few loose bunches of sprigs; each sprig is a twig of separate leaves
 * with pointed, toothed edges (painted in code), every leaf its own size and shade. A sprig is lit from its own
 * face, both sides: the side to the sun is bright, the back dark, and against the sun light comes through it
 * (`through`). Inner and lower sprigs are darker than the outer and upper ones. Each kind has its own shapes:
 * oaks broad and spreading in three or four tiers, birches tall and narrow with small hanging sprigs, the great
 * umbrella tree flat-topped and wide. (Pines are the spruce models.) Leaf colours are WOODS.leaf.
 */
export const CANOPY = {
  oak: [
    // a dome in four tiers
    { seed: 71, height: 8, trunk: 2.3, girth: 0.5, leader: 0.86, radius: 3.7, profile: [0.86, 1, 0.82, 0.46], limbs: [5, 6], asym: 0.12, lean: 0.03, pad: 1.2, flat: 0.3, cards: 46, card: 0.81, leaf: 0, droop: 0.1 },
    // low and spreading, three tiers
    { seed: 83, height: 7.4, trunk: 1.9, girth: 0.58, leader: 0.8, radius: 4.2, profile: [1, 0.9, 0.55], limbs: [5, 7], asym: 0.18, lean: 0.04, pad: 1.35, flat: 0.28, cards: 53, card: 0.87, leaf: 0, droop: 0.12 },
    // taller, narrower, four tiers
    { seed: 97, height: 8.8, trunk: 2.8, girth: 0.46, leader: 0.88, radius: 3.0, profile: [0.8, 0.95, 0.85, 0.5], limbs: [4, 6], asym: 0.1, lean: 0.02, pad: 1.1, flat: 0.32, cards: 43, card: 0.78, leaf: 0, droop: 0.08 },
    // lopsided, leaning, three tiers
    { seed: 109, height: 7.8, trunk: 2.2, girth: 0.52, leader: 0.82, radius: 3.8, profile: [0.95, 1, 0.6], limbs: [4, 6], asym: 0.35, lean: 0.07, pad: 1.25, flat: 0.3, cards: 46, card: 0.83, leaf: 0, droop: 0.1 },
    // a vase: narrow low, widest high
    { seed: 131, height: 8.4, trunk: 2.6, girth: 0.48, leader: 0.84, radius: 3.5, profile: [0.6, 0.85, 1, 0.66], limbs: [4, 6], asym: 0.15, lean: 0.03, pad: 1.15, flat: 0.3, cards: 43, card: 0.81, leaf: 0, droop: 0.06 },
  ] as CanopySpec[],
  birch: [
    { seed: 113, height: 9, trunk: 3.4, girth: 0.17, leader: 0.97, radius: 1.9, profile: [0.8, 1, 0.9, 0.7, 0.4], limbs: [3, 5], asym: 0.15, lean: 0.03, pad: 0.72, flat: 0.5, cards: 25, card: 0.56, leaf: 1, droop: 0.75 },
    { seed: 127, height: 8.4, trunk: 2.9, girth: 0.19, leader: 0.96, radius: 2.2, profile: [0.9, 1, 0.75, 0.45], limbs: [3, 5], asym: 0.2, lean: 0.05, pad: 0.8, flat: 0.48, cards: 28, card: 0.58, leaf: 1, droop: 0.65 },
    { seed: 151, height: 9.6, trunk: 4.0, girth: 0.16, leader: 0.97, radius: 1.6, profile: [0.7, 0.95, 1, 0.8, 0.5], limbs: [3, 4], asym: 0.12, lean: 0.02, pad: 0.68, flat: 0.55, cards: 23, card: 0.54, leaf: 1, droop: 0.85 },
    { seed: 167, height: 8.2, trunk: 3.0, girth: 0.18, leader: 0.95, radius: 2.4, profile: [1, 0.9, 0.7, 0.4], limbs: [3, 5], asym: 0.25, lean: 0.08, pad: 0.82, flat: 0.45, cards: 28, card: 0.58, leaf: 1, droop: 0.6 },
  ] as CanopySpec[],
  giant: [
    // the great umbrella tree: flat-topped and wide, its tiers widest at the top
    { seed: 11, height: 16, trunk: 6, girth: 0.95, leader: 0.82, radius: 8.2, profile: [0.7, 0.92, 1], limbs: [8, 10], asym: 0.12, lean: 0.03, pad: 2.1, flat: 0.26, cards: 96, card: 1.12, leaf: 0, droop: 0.08 },
  ] as CanopySpec[],
  willow: [
    { seed: 139, height: 7.6, trunk: 2.4, girth: 0.5, leader: 0.8, radius: 4.4, profile: [1, 0.95, 0.6], limbs: [5, 7], asym: 0.1, lean: 0.03, pad: 1.2, flat: 0.34, cards: 40, card: 0.69, leaf: 1, droop: 0.7 },
  ] as CanopySpec[],
  /** How much of the open middle of each tier's height is left as air between tiers (0 none). */
  gap: 0.45,
  /** How much sun comes through a leaf seen from its shaded side. */
  through: 0.55,
  /** Far off a sprig's picture blurs and its leaves would thin away: the cut-out eases from `cut[0]` near to `cut[1]` by `cutFar` metres. */
  cut: [0.5, 0.24] as [number, number],
  cutFar: [18, 90] as [number, number],
  /** Each tree is made this much wider or narrower than its model, by where it stands. */
  width: [0.86, 1.16] as [number, number],
};

/**
 * Shapes borrowed from Chapter 2's painted valley and re-dressed for Chapter 1 (src/game/Borrowed.ts): its
 * broadleaf trees, its cut boulders, and the way its tarn is painted, used for the creek pool and its stream.
 */
export const BORROWED = {
  /** Broadleaf trees standing in the open grassland, their size against the valley's (which are 9 to 16 tall), and how many are the great old one. */
  // (none now: the forest's trees are all planted by WOODS; the numbers that follow are kept for the shapes)
  trees: 0,
  treeScale: [0.5, 0.72] as [number, number],
  greatTrees: 0,
  greatScale: [0.46, 0.56] as [number, number],
  /** Share of the valley's leaf sprays kept on each tree (they are drawn by the thousand). */
  cards: 1,
  /** No two closer than this; none this close to a path or a landmark's clear ground. */
  treeGap: 13,
  /** The forest's greens, not the valley's: deep in the crown, and where the light gets in. */
  leafDeep: 0x24402a,
  leafLit: 0x8aa35a,
  bark: 0x9a7560,
  /** Boulders lie in loose groups: how many groups, stones to a group, and the size of the one or two big ones and of the rest. */
  stoneGroups: 60,
  stonesPerGroup: [3, 8] as [number, number],
  stoneBig: [0.7, 1.5] as [number, number],
  stoneSmall: [0.2, 0.6] as [number, number],
  moss: 0x6f8a4a,
  /** The pool's bed where it is shallow and where it is deep, the dark line at its bank, and how much of the sky's brightness the water gives back. */
  water: { bedShallow: 0x4b7c78, bedDeep: 0x153f47, bank: 0x16241c, sheen: 0.6 },
};

/**
 * Footpaths (src/game/trails.ts lays them, src/game/Forest.ts says where). No two bend alike, and none is a
 * regular wave: each path has a style of its own below, and within it the gaps between bends, the size of each
 * swing and the side it goes to are thrown afresh. Each is a worn bed in the ground, not a strip laid on it.
 */
export const TRAILS = {
  rules: {
    step: 0.5,
    /** Differently-bent paths tried for each; the one that stays clear of everything and climbs least is kept. */
    tries: 96,
    maxSlopeDeg: 25,
  },
  /**
   * Every path by name, each decided on its own:
   *   route     places it makes for in turn (map x, z): the lie of the path, round a wood or past a tree, so it is
   *             not a wiggle on a straight line. `legBends` fixes how many bends a leg has (null: as they fall).
   *   gap       metres from one bend to the next (least, most), short and long mixed
   *   offset    how far a bend swings off the leg's line (least, most), mostly small, now and then large
   *   sameSide  chance a bend goes the same way as the one before
   *   sharp     how fast the swing may change per metre: low is a lazy path, high a twisting one
   *   bends     for a path of one leg, exactly how many
   *   width     full width in metres (least, most), wandering along the way
   *   wear      how trodden it is (least, most; 1 bare earth, 0 nothing): it comes and goes along the way, and
   *             a faint path is shallower, narrower and half grown over
   *   breaks    stretches (as shares of its length) where it all but disappears and picks up again
   */
  paths: {
    // the main way, gate to rune circle: broad and bare. It leaves the gate, swings out west round the wood in the
    // south-west of the grassland, and comes in to the circle from the south-west. Few bends, gentle ones.
    trail: { gap: [8, 22], offset: [1.2, 4], sameSide: 0.5, sharp: 0.3, width: [2.7, 3.4], wear: [0.85, 1], route: [[-4, 112], [-25, 90], [-32, 58], [-15, 27]] },
    // west to the burnt tree: north of the straight line first, then down to pass right beside the tree
    fire: { gap: [4, 14], offset: [0.5, 4], sameSide: 0.45, sharp: 0.45, width: [1.6, 2.3], wear: [0.55, 0.95], route: [[-38, -12], [-82, 1]] },
    // north-west to the lightning-split tree: one big bend first (out north, no small ones on it), then two small bends
    electric: { gap: [3, 9], offset: [3.5, 7], sameSide: 0.3, sharp: 0.5, width: [1.3, 1.9], wear: [0.6, 0.92], route: [[-13, -43]], legBends: [0, 2] },
    // east to the pool: it breaks in the middle, goes round south of the bare patch there, then along the stream's bank
    creek: { gap: [5, 13], offset: [0.5, 3.2], sameSide: 0.55, sharp: 0.4, width: [1.8, 2.6], wear: [0.6, 1], route: [[36, -8], [54, 14], [73, 18]], breaks: [[0.4, 0.47]] },
    // north to Thornmaw's ring: out east first, round the wood, then back north to the ring's mouth
    north: { gap: [5, 16], offset: [1, 3.5], sameSide: 0.35, sharp: 0.42, width: [2.0, 2.8], wear: [0.7, 1], route: [[18, -20], [32, -47], [23, -72]] },
    // the way out behind the ring, a forest trail: short, close, sharp
    exit: { gap: [2, 4], offset: [0.5, 1.6], sameSide: 0.3, sharp: 1.0, bends: 2, width: [1.3, 1.6], wear: [0.5, 0.8] },
    // inside the court
    'court-gate': { gap: [2, 8], offset: [0.5, 2.2], sameSide: 0.5, sharp: 0.5, bends: 2, width: [2.2, 2.8], wear: [0.9, 1] },
    'court-door': { gap: [2, 8], offset: [1.2, 2.6], sameSide: 0.5, sharp: 0.6, bends: 1, width: [1.8, 2.3], wear: [0.85, 1] },
    'court-altar': { gap: [2, 8], offset: [0.5, 1.4], sameSide: 0.7, sharp: 0.45, bends: 4, width: [1.3, 1.8], wear: [0.6, 0.9] },
    'court-fire': { gap: [2, 8], offset: [0.8, 3], sameSide: 0.5, sharp: 0.7, bends: 2, width: [1.4, 1.9], wear: [0.7, 0.95] },
  },
  /**
   * Side paths. Each leaves `off` another path at `at` (a share of that path's length) and is narrow and faint.
   *   elder     a fork off the main way into the elder's clearing (it led to the lookout tower's foot before)
   *   round     leaves the pool path and joins it again further on (`rejoin`), passing `aside` metres to one side
   *   spur      a fork off the lightning-tree path that runs `reach` metres toward `toward` and peters out
   */
  branches: {
    elder: { off: 'trail', at: 0.3, gap: [3, 10], offset: [0.5, 3], sameSide: 0.45, sharp: 0.5, width: [1.1, 1.5], wear: [0.5, 0.8] },
    round: { off: 'creek', at: 0.62, rejoin: 0.8, aside: -7, gap: [3, 8], offset: [0.4, 1.5], sameSide: 0.5, sharp: 0.5, width: [1.0, 1.4], wear: [0.45, 0.75] },
    spur: { off: 'electric', at: 0.6, toward: [-78, -38] as [number, number], reach: 24, gap: [3, 8], offset: [0.5, 2.5], sameSide: 0.5, sharp: 0.6, width: [1.0, 1.4], wear: [0.5, 0.8], fade: true },
  },
  /** The riverside path keeps this far from the middle of the stream. */
  bank: 2.8,
  /**
   * Width (full, in metres), besides each path's own: at least `wide` within `wideWithin` of the fountain's round
   * and the rune circle's apron, where paths meet; no more than `forest` under the trees outside the grassland.
   */
  width: { wide: 3.0, forest: 1.5, wideWithin: 7, wanderEvery: 9 },
  /**
   * The bed: its two worn lines lie `ruts` (least, most) below the grass, at `rutAt` of the way from the middle to
   * the edge; the middle stands `crown` higher than they do; the bank climbs back to the grass over `bank` metres.
   */
  bed: { ruts: [0.2, 0.25] as [number, number], crown: 0.05, rutAt: 0.7, bank: 0.8 },
  /** Grass and flowers grow this far in over each edge (least, most), so the edge is never a line. */
  verge: [0.3, 0.5] as [number, number],
  /** Share of the map's flower patches that are set along the paths' edges. */
  vergeFlowers: 0.3,
  /** Nothing from the forest stands closer to a path's edge than this. */
  clear: 1.2,
} as const;

/**
 * The courtyard round the cottage, laid out after the top-down design drawing (docs/26-courtyard/design.webp)
 * turned half round: the drawing's way out is in its south, ours leaves north down the trail. So the house (the
 * drawing's north-west) stands in the south-east, the herb garden south-west, the fire pit north-east and the
 * rune stones north-west, with the fountain in the middle where the paths meet (the paths themselves are TRAILS).
 * Since 2026-12-13 the route altar (the stone stage) stands north-west of the fountain, and the rune-stone bench and
 * the practice dummy that stood there are on the south-west lawn.
 *
 * Models are public/assets/yard/<model>.glb, made by tools/blender/yard/build.py. Places are metres from the
 * fountain (dx east, dz south). A model's front looks south at turn 0; `turn` is radians about the upright, pi
 * looking north. `r` is how wide it is to bump into (with `half`, a bar that long each way along its width),
 * `bare` how far round it nothing grows.
 */
/**
 * The five-element altar (五元素祭坛, 2026-12-19, "use these 5 standalone element to replace current altar"): where
 * the five route flames burn in the courtyard, in place of the round stone altar with its floating crystal. A round
 * floor of boards laid out from a round middle, mossy, with a low rim (public/assets/yard/altar-deck.glb: the wooden
 * altar Meshy made, `altar-wood.glb`, packed, its own five small pieces cut away above the boards at load,
 * src/game/ElementAltar.ts), and at five places round its edge the five elements, each a Meshy model standing alone:
 * twisted driftwood for water, a charred stump still burning for fire, a purple-veined shard of wood for thunder, ice
 * crystals for frost, a purple thornwood grown with mushrooms for poison. It is a floor: she walks up onto the boards
 * and takes a flame from in front of its element. Its open side, between poison and water, faces the fountain.
 *   scale, tall  the deck drawn this wide (its model is 1.9 units across) and this high (flattened a little, so the
 *                boards lie nearer the lawn)
 *   boards       the boards' top, in the deck model's own units; `lift` how high above the lawn they stand (m);
 *                `radius` how far out they reach (model units), which is the floor she walks on
 *   cutAbove     the deck's own small pieces are cut away where they stand higher than this over the boards; where
 *                that leaves a hole, boards are copied in from the clear part at `donor` degrees round the deck (its
 *                entrance, the deck model's own angle) and turned round its middle to the place
 *   glow         a soft pool of its route's colour (PATHS) on the boards round each element, breathing slowly
 *   elements     each route's: its model (public/assets/yard), where it stands (the deck model's own small piece
 *                there, model units), how far round that the deck is cut (model units), how tall it is drawn (m),
 *                a turn of its own after facing the middle (radians), what she bumps into (m), and how far in front
 *                of it, toward the middle, its flame burns (m; ROUTE_STAGE.lift over the boards); without the deck,
 *                `clear` is the round at its foot (m) where no grass grows and the earth shows, its pool, rime or
 *                coals lying on it
 */
export const ELEMENT_ALTAR = {
  /**
   * Whether the wooden deck is there at all. Not since 2026-12-19 ("lets try put all five altar to the grass ground
   * without the wooden stage"): the five stand straight on the lawn where they stood on it, grass between them and a
   * round of bare earth at each one's foot (`clear`, below); true brings the deck back, a floor 0.25 m up. (Its
   * model, altar-deck.glb, is in backups/unused-assets-v1.0-2026-12-20/public/assets/yard/ since v1.0: put it back first.)
   */
  stage: false,
  /** Without the deck, each element stands this many times as far from the middle as it would on it ("spread them out more"). */
  spread: 1.5,
  deck: 'altar-deck' as const,
  scale: 6,
  tall: 4,
  boards: -0.305,
  lift: 0.25,
  radius: 0.89,
  cutAbove: 0.02,
  donor: 57,
  /**
   * A pool of each route's colour on the boards round its element: radius (m), its middle `inward` metres toward the
   * deck's (so it stays on the boards), strength, and how it breathes. `show` false since 2026-12-19 ("remove glow
   * circle on bottom"): neither these nor the lightning's flash on the ground are drawn.
   */
  glow: { show: false, radius: 1.6, inward: 0.6, strength: 0.42, pulse: 0.25, period: 3.2 },
  /**
   * The elements alive (src/game/AltarFx.ts, 2026-12-19: "add water ring and lightning effects like the picture,
   * and flame for fire, live poison bubble"). Heights are shares of the element's own height; the rest in metres.
   *   water    rings of water swirling round the driftwood (each: radius, height, tilt, how thick, how fast round and
   *            which way, how many arcs chase round it), drops flung off them, streams pouring down it into a pool
   *   fire     tongues of flame in the charred stump (x, z, width, height), sparks, the glow of its coals, firelight
   *   thunder  lightning crackling over the shard: `bolts` at once at most, each lasting `last` seconds and waiting
   *            `wait` between, between points `radius` out from its middle (outside it: the shard drawn 3.2 m tall
   *            is about 1.2 m round), from `from` to `to` of its height; every `strike` seconds a burst of them all
   *            and a flash on the boards
   *   poison   bubbles rising out of its pool and bursting (`rise` how high, `size` how big), and a low green mist
   *   frost    (2026-12-19, later: "add frost sparkle and mist to the ice crystals") glints flashing over the crystals
   *            (`sparkles`, within `radius` of their middle, from `from` to `to` of their height), specks of ice
   *            drifting round them (`flecks`), cold mist spilling from their foot and rolling out `spread` metres
   *            over the boards as it sinks, and white rime on the boards `rime` metres round
   */
  fx: {
    water: {
      rings: [
        { radius: 1.05, height: 0.66, tilt: 0.38, thick: 0.08, speed: 0.3, arcs: 2 },
        { radius: 0.78, height: 0.8, tilt: -0.55, thick: 0.055, speed: -0.42, arcs: 1 },
      ],
      drops: 80,
      // (the two streams pouring down the driftwood and the pool they filled, taken away 2026-12-19: "remove water pool
      // on ground and its two small waterfalls"; they were [0.3, 0.5, 0.7] and [-0.34, 0.42, 0.62], the pool 1.15)
      streams: [] as [number, number, number][],
      pool: 0,
      /** The pool's middle, this far toward the deck's middle (so it stays on the boards). */
      poolIn: 0.5,
      /** Its shore pulled in by up to this share of `pool` here and there: a natural pool, not a round. */
      ragged: 0.45,
    },
    fire: {
      // (tall enough that their tips lick up out of the charred spikes, one in front of them: the stump is 2.9 m)
      flames: [
        [0, 0.1, 1.3, 3.4],
        [0.36, 0.28, 0.85, 2.5],
        [-0.36, 0.2, 0.8, 2.4],
        [0.08, -0.32, 0.75, 2.8],
        [-0.15, 0.62, 0.7, 1.7],
      ] as [number, number, number, number][],
      embers: 90,
      coals: 1.0,
      light: { colour: 0xff8a3c, strength: 10, reach: 10, height: 1.2, flicker: 0.3 },
    },
    thunder: { bolts: 12, last: [0.06, 0.2] as [number, number], wait: [0.02, 0.5] as [number, number], strike: [2.5, 5.0] as [number, number], radius: [0.95, 1.45] as [number, number], from: 0.1, to: 0.95, colour: 0xa866ff, core: 0xf4ecff, width: 0.16, coreWidth: 0.035 },
    poison: { bubbles: 60, pool: 1.2, rise: [0.05, 1.4] as [number, number], size: [0.06, 0.18] as [number, number], mist: 10 },
    // (`rime` 0: no white frost on the ground since 2026-12-19, "remove the white frost on ground"; it was 1.55)
    frost: { sparkles: 110, radius: [0.2, 1.0] as [number, number], from: 0.08, to: 0.98, flecks: 60, mist: 26, spread: 2.0, rime: 0 },
  },
  elements: {
    poison: { model: 'element-poison', at: [0.759, -0.009], cut: 0.2, height: 3.0, turn: 0, r: 0.6, flame: 1.4, clear: 1.5 },
    water: { model: 'element-water', at: [-0.327, 0.743], cut: 0.24, height: 3.4, turn: 0, r: 0.75, flame: 1.5, clear: 1.45 },
    fire: { model: 'element-fire', at: [-0.697, 0.099], cut: 0.14, height: 2.9, turn: 0, r: 1.05, flame: 1.8, clear: 1.45 },
    thunder: { model: 'element-thunder', at: [-0.383, -0.638], cut: 0.14, height: 3.2, turn: 0, r: 0.85, flame: 1.55, clear: 1.45 },
    // (its pool of colour half as strong: the white rime round it shows white, not blue)
    frost: { model: 'element-frost', at: [0.335, -0.573], cut: 0.17, height: 3.0, turn: 0, r: 0.7, flame: 1.4, glow: 0.5, clear: 1.45 },
  } as Record<PathId, { model: string; at: [number, number]; cut: number; height: number; turn: number; r: number; flame: number; glow?: number; clear: number }>,
};

/**
 * The map on the rune stone table (2026-12-19, "put this paper on the table, and make it flash white every 2s to draw
 * players attention, and press E to full screen the map"): an old torn sheet with three places drawn on it in rings
 * (a ring of stone pillars, a lotus on water, a tree with a drop falling from it), cut out of the picture given
 * (public/assets/ui/rune-map.webp, 1347 by 767), lying on the table top (src/game/RunePaper.ts).
 *   width, turn   how wide it lies (m) and its turn on the table, after the table's own
 *   flash         every `every` seconds it flashes white: up in `rise` seconds, fading over `fall`, its own light from
 *                 `rest` to `peak`, a soft glow round it on the table `halo` times its size; `untilRead`: only until
 *                 she has looked at it once (in this visit)
 *   reach         within this far of the table's middle (level, m) she can look at it ([E]); a step further and an
 *                 open map closes as she walks away
 */
export const RUNE_MAP = {
  image: './assets/ui/rune-map.webp',
  /**
   * Its back (2026-12-19, "draw a mini map with three locations and middle altar on back of it"): the same sheet turned
   * over, the front's drawings showing faintly through, and a small map inked on it, north up, to scale: the rune
   * circle with its three altars in the middle, and the three places where they really lie, each drawn as on the
   * front: the Lightning-Split Tree north-west, the stone ring south-west, the lake with the lotus east; and the
   * courtyard to the south (its fence and gate, the five elements' round, the fountain, the herb beds and the
   * glasshouse, the house), its path north to the circle; dotted paths, a few trees, a compass (made by
   * tools/ui/rune_map_back.py; north-south drawn a little shorter than east-west, so the courtyard fits). Full
   * screen, E turns the sheet over and E again puts it down.
   */
  back: './assets/ui/rune-map-back.webp',
  width: 0.95,
  turn: 0.25,
  flash: { every: 2, rise: 0.08, fall: 0.55, rest: 0.08, peak: 2.0, halo: 1.55, untilRead: true },
  reach: 2.7,
  prompt: 'Look at the map',
};

export interface YardItem {
  model: 'lantern' | 'dummy' | 'bench' | 'fence' | 'rack' | 'fountain' | 'campfire' | 'altar' | 'altar-deck' | 'well' | 'gateframe' | 'greenhouse' | 'runetable';
  dx: number;
  dz: number;
  turn: number;
  sink?: number;
  r?: number;
  half?: number;
  bare?: number;
  /** With `bare`: grass is kept off it but the ground round it stays lawn, not worn earth. */
  turf?: boolean;
  scale?: number;
  /**
   * A building: what she bumps into is this rectangle (half its width, half its depth, metres; along the model's
   * own width and depth, turned with it), filled with short bars, in place of `r` and `half`. `r` still says how
   * wide it is for the paths to go round and the forest to keep off.
   */
  box?: [number, number];
  /** And the camera keeps out of that rectangle up to this height (metres), as it does out of the house. */
  camera?: number;
  /** Drawn this many times as high as `scale` says (flattened below 1). */
  tall?: number;
  /** A floor she walks on, not a thing she bumps into (`r` still keeps the paths and the forest off it). */
  walk?: boolean;
}
export const YARD = {
  files: './assets/yard/',
  /** Sunk this far unless the item says otherwise, so a base meets the ground. */
  sink: 0.06,
  /**
   * The court: its middle (the fountain) this far north of CHAPTER1.cabin, half its width and depth to the
   * fence, half the width of the gate in the north side, and how far outside the fence the ground is eased
   * from level back to the land's own shape.
   */
  court: { north: 3.85, halfX: 26, halfZ: 18, gate: 1.75, level: 0, blend: 5 },
  items: [
    // well over its modelled size: it is the middle of the court, on a round of trodden earth where the paths meet
    { model: 'fountain', dx: 0, dz: 0, turn: 0, sink: 0.03, r: 2.6, bare: 4.4, scale: 1.7 },
    // lantern posts: three corners (the house fills the fourth) and one by the house door, its lamp toward the door
    { model: 'lantern', dx: 24.3, dz: -16.4, turn: Math.PI / 2, r: 0.22 },
    { model: 'lantern', dx: -24.3, dz: -16.4, turn: 0, r: 0.22 },
    { model: 'lantern', dx: -24.3, dz: 16.4, turn: -Math.PI / 2, r: 0.22 },
    { model: 'lantern', dx: 15.2, dz: 6.6, turn: 0, r: 0.22 },
    // north-east lawn: the fire pit, and the stone bench beside it (off the line of the path from the fountain)
    { model: 'campfire', dx: 13.4, dz: -9.6, turn: 0.5, sink: 0.1, r: 1.25, bare: 2.1 },
    { model: 'bench', dx: 10.2, dz: -11.6, turn: 1.06, r: 0.6, half: 0.75, bare: 1.4 },
    // the second bench: by the fire pit too, across the fire from the first (east-north-east of it), looking at it,
    // so the two frame the fire and leave the side the path comes in by open (it stood on the lawn south-west of the
    // fountain for an hour on 2026-12-18; on the south-west lawn before that, and on the north-west lawn before 2026-12-13)
    { model: 'bench', dx: 16.5, dz: -11.3, turn: -1.07, r: 0.6, half: 0.75, bare: 1.6 },
    // the yard's training dummy, facing into the court: on the open north-west lawn, west of the altar (it stood on
    // the south-west lawn, at -21, 2, until 2026-12-18). (The dummy to practise on is another: PRACTICE_TARGET.)
    { model: 'dummy', dx: -20.5, dz: -12.0, turn: Math.PI / 2, r: 0.45, bare: 1.0 },
    // the sunny flower shed (阳光花棚, 2026-12-18): a glasshouse in the south-west corner (the lower left, looking
    // north to the gate), along the west fence, its door and steps to the north lawn and its long glass side to the
    // fountain. As exported it is in metres, its middle the building's own: 5.0 m by 6.0 m, 5.5 m to its finials, steps
    // 0.7 m out, its door about 2.5 m (it was 1.98 m at first, then for a while as tall as the main house's big door,
    // 3.75 m, then 30% smaller than that, then 10% smaller again: asked "too big", "10% smaller").
    { model: 'greenhouse', dx: -21.3, dz: 12.8, turn: Math.PI, sink: 0.07, r: 3.15, bare: 4.0, turf: true, box: [2.56, 3.06], camera: 5.5 },
    // north-west of the fountain (the upper left, facing the gate), close in toward the middle with about 4 m of
    // lawn between its slab and the fountain's round: the altar where the five route flames burn, its steps toward
    // the fountain. (It stood on the south-west lawn, by the house, until 2026-12-13, then for a while in the
    // north-west corner.) Its slab of earth is sunk so its turf meets the lawn; the stone ring stands as one obstacle.
    // (`turf`: the lawn runs right up to the slab's edge, with no ring of bare earth round it)
    // The five-element altar (ELEMENT_ALTAR) since 2026-12-19, where the round stone altar stood, its open side to the
    // fountain (the stone altar: { model: 'altar', dx: -11, dz: -7, turn: 1.0, sink: 0.62, r: 3.7, bare: 4.3, turf: true }).
    // Its deck is 11.3 m across, the boards 0.25 m over the lawn (sunk below zero: lifted, as its model's middle is
    // its own middle).
    {
      model: 'altar-deck',
      dx: -11.0,
      dz: -7.0,
      turn: 0.42,
      scale: ELEMENT_ALTAR.scale,
      tall: ELEMENT_ALTAR.tall / ELEMENT_ALTAR.scale,
      sink: ELEMENT_ALTAR.boards * ELEMENT_ALTAR.tall - ELEMENT_ALTAR.lift,
      // (without the deck the grass grows here, kept off only at the foot of each element, ELEMENT_ALTAR `clear`;
      // the path from the fountain runs in between them to the middle, through the open side)
      r: ELEMENT_ALTAR.stage ? 5.7 : 0,
      bare: ELEMENT_ALTAR.stage ? 5.9 : 0,
      turf: true,
      walk: true,
    },
    // The rune stone table and its four stools (符文石桌四凳, 2026-12-19, "put this table set near garden"): on the lawn
    // just north of the herb garden, a step from its edging stones, turned a little off true. As modelled it is 1.9
    // across and 0.72 high, its middle its own: drawn 1.35 times that (1.15 at first; "a bit bigger"), the table 0.95 m
    // high and about 1.3 m across, the set 3.2 m from stool to stool, lifted so its mossy feet sit on the lawn. One
    // round to bump into covers table and stools.
    { model: 'runetable', dx: -14.8, dz: 7.2, turn: 0.3, scale: 1.35, sink: -0.36 * 1.35 + 0.03, r: 1.35, bare: 1.7, turf: true },
    // the well, a few steps off the west end of the house, its front to the fountain
    { model: 'well', dx: -9.8, dz: 12.6, turn: 2.6, sink: 0.05, r: 1.15, bare: 1.25, turf: true },
    // the gateway in the north fence: two posts and a lintel, standing where the fence stops either side of the way in
    { model: 'gateframe', dx: 0, dz: -18, turn: 0, sink: 0.12 },
  ] as YardItem[],
  /**
   * The fence along the court's four sides, put together from five kinds of fence the way a real one is: built a
   * stretch at a time, each stretch one kind, mended and added to over the years.
   *   length, thick   one piece as modelled, and how thick the fence is to bump into
   *   overlap         neighbouring pieces run into each other by at least this, so there is no gap between them
   *   tall            every piece is drawn this many times its modelled height (`height` below is as modelled)
   *   seed            the same fence every time the game starts; change it for another
   *   kinds           each with its height, how often a stretch is of that kind (`weight`), and how many pieces a
   *                   stretch runs to (`run`: fewest, most)
   *   step            two stretches side by side never differ in height by more than this
   *   gate            the kind that stands either side of the gate
   *   yaw, lean, roll each piece is turned, tipped and tilted by up to this (radians); `sink` is how deep its foot
   *                   goes (least, most); about half the pieces are turned back to front
   */
  fence: {
    length: 2.4,
    thick: 0.22,
    overlap: 0.34,
    tall: 1.45,
    seed: 20261125,
    kinds: [
      { model: 'fence_low', height: 1.09, weight: 2, run: [2, 4] },
      { model: 'fence_rail', height: 1.7, weight: 3, run: [2, 5] },
      { model: 'fence_staggered', height: 1.78, weight: 2, run: [1, 3] },
      { model: 'fence_braced', height: 1.98, weight: 2, run: [1, 2] },
      { model: 'fence_palisade', height: 2.4, weight: 2, run: [2, 4] },
    ],
    step: 0.95,
    gate: 'fence_palisade',
    yaw: 0.02,
    lean: 0.05,
    roll: 0.018,
    sink: [0.04, 0.13] as [number, number],
  },
  /** Nothing from the forest (trees, rocks, bushes) stands this close outside the fence. */
  clear: 2.5,
} as const;

/**
 * The herb garden (2026-12-18, asked for after a painting of raised wooden beds full of lavender and leafy herbs): a
 * small field of the two wooden planters (方木盆, a square box, and 长木槽, a long trough, both Meshy models) on the
 * lawn between the glasshouse and the well, set out in rows with walkways between, edged with stones, every bed
 * planted with one herb. The plants are made in code (src/game/HerbGarden.ts): leaves, sprigs and flower spikes
 * painted on one picture, each clump its own, and they sway in the grass's wind and part round Meshy as she walks
 * through.
 */
export const HERB_GARDEN = {
  files: { square: 'planter-square', long: 'planter-long' },
  /** Its middle, from the fountain (dx east, dz south), and the ground the beds are set out on (x, z), metres. */
  at: [-15.0, 12.9] as [number, number],
  size: [5.3, 5.5] as [number, number],
  /** The boxes are drawn this many times their modelled size, their feet sunk this far. */
  scale: 1.25,
  sink: 0.03,
  /**
   * The two boxes as modelled (metres, before `scale`): half their width and depth outside, half the soil's width
   * and depth, and how high the soil and the rim are.
   */
  boxes: {
    square: { half: [0.319, 0.317] as [number, number], soil: [0.275, 0.275] as [number, number], top: 0.33, rim: 0.39 },
    long: { half: [0.71, 0.21] as [number, number], soil: [0.682, 0.182] as [number, number], top: 0.195, rim: 0.235 },
  },
  /**
   * How the beds are set out: `rows` rows running east to west, a walkway `walk` wide between rows. Along a row two
   * beds stand `pair` apart, or `cross` apart where a walkway crosses the row (her way through); `longShare` of the
   * beds are troughs. Each bed is moved up to `jitter` metres and turned up to `yaw` radians off true, as beds set
   * out by hand are. `seed`: the same beds every time; change it for others.
   * What is planted is drawn by its own lot (`plants`; change it to replant the same beds): `greens` of the beds get a
   * leafy herb, the rest flowers; a kind already planted is `again` times as likely to be drawn a second time; `mixed`
   * of the troughs planted with a flower get a second flower in their middle (one, the other, the one again).
   */
  layout: { seed: 11, rows: 4, walk: 0.8, pair: 0.3, cross: 0.82, crossShare: 0.45, longShare: 0.55, jitter: 0.04, yaw: 0.035, plants: 18, greens: 0.3, again: 0.12, mixed: 0.6 },
  /**
   * What grows, and each one's share among its own kind (leafy herbs, or flowers: see `layout.greens`); a bed holds
   * one, and two beds side by side never the same. Since 2026-12-18 ("more flower type") calendula, borage,
   * coneflower, chives in flower, foxglove, poppy, cornflower and pink yarrow as well.
   */
  herbs: {
    lavender: 0.12,
    rosemary: 0.05,
    basil: 0.06,
    mint: 0.05,
    sage: 0.05,
    parsley: 0.06,
    chamomile: 0.06,
    tansy: 0.05,
    calendula: 0.07,
    borage: 0.06,
    coneflower: 0.07,
    chives: 0.06,
    foxglove: 0.06,
    poppy: 0.07,
    cornflower: 0.06,
    yarrow: 0.05,
  },
  /** How far the herbs' tops sway in the wind and how much each leaf trembles (metres), and how fast. */
  wind: { sway: 0.06, flutter: 0.012, speed: 1 },
  /** They part round whoever walks through: within `radius` metres the tops lean `push` metres away. */
  part: { radius: 0.8, push: 0.17 },
  /**
   * The stones along the edge: `pad` metres outside the beds' ground, each stone `long` by `wide` metres (least,
   * most) and `tall` as high as it is wide, `gap` between them; corners rounded to `corner` metres. Left open for
   * `opening` metres where the walkways come out: each one between the rows on the east side (toward the well and
   * the house), and on the north side where a walkway crosses the first row.
   */
  edging: { pad: 0.45, long: [0.26, 0.4] as [number, number], wide: [0.2, 0.28] as [number, number], tall: 0.55, gap: 0.05, corner: 1.0, opening: 1.0 },
  /** The walkways are trodden earth: this much bare (1 all earth, 0 all grass). */
  worn: 0.78,
  /**
   * Butterflies over every flowering bed (src/game/Butterflies.ts, what differs from BUTTERFLIES): no more than
   * `most`, `perPatch` (fewest, most) to a bed, each flying a round `radius` wide (least, most) at `height`.
   */
  butterflies: {
    most: 26,
    perPatch: [2, 3] as [number, number],
    radius: [0.3, 0.85] as [number, number],
    height: [0.55, 1.5] as [number, number],
    colours: [0xa9d8ff, 0xfff0a0, 0xffc2dc, 0xf6f3ea, 0xffc994, 0xd9bcff, 0x9fe8c8] as number[],
  },
};

/**
 * The moving fire and water in the yard (src/game/YardFx.ts). All places are in the model's own space: metres
 * from the point on the ground under the model's middle, y up, as tools/blender/yard/build.py leaves it.
 */
export const YARD_FX = {
  /** The altar's floating crystal: lifted out of the altar's mesh so it can glow, bob and turn. */
  crystal: {
    /** Its middle, and the upright cylinder (radius, from, to) that holds all of it and nothing else. */
    at: [-0.05, 4.1, -0.45] as [number, number, number],
    radius: 1.15,
    from: 2.8,
    to: 5.45,
    /** It rises and falls this far each way, once every `period` seconds, turning `spin` radians a second. */
    bob: 0.3,
    period: 3.4,
    spin: 0.4,
    colour: 0x4fc3ff,
    /** How strongly its own surface shines, the size and strength of the halo round it, and its light. */
    shine: 2.2,
    halo: 3.4,
    haloStrength: 1.3,
    light: 12,
    reach: 13,
    /**
     * It sleeps until Meshy comes: with her further than `far` metres away its shine, halo and light are each
     * multiplied by `rest` (all but out); they rise as she walks in, and within `near` they are multiplied by
     * `boost`. `ease` is how many seconds a change takes.
     */
    wake: { far: 16, near: 4.5, rest: 0.04, boost: 2.6, ease: 0.6 },
  },
  fire: {
    /** Foot of the flame: the middle of the fire ring (the log pile makes the model's middle lie east of it). */
    at: [-0.345, 0.48, -0.005] as [number, number, number],
    width: 1.15,
    height: 1.75,
    embers: 40,
    /** Glow over the coals: radius, and how far above the flame's foot it lies. */
    coals: 0.56,
    coalsDrop: 0.02,
    /** The model's own frozen flame is cut away above this height, within this far of the middle. */
    cutAbove: 0.74,
    cutRadius: 0.62,
    /** Firelight: colour, strength, reach, height over the flame's foot, and how much it flickers (0..1). */
    colour: 0xff8a3c,
    light: 15,
    reach: 12,
    lightUp: 0.55,
    flicker: 0.3,
  },
  water: {
    /**
     * The fountain's running water (YardFx.water), measured on the courtyard fountain (庭院喷泉-高清贴图低模.glb,
     * yard/fountain.glb since 2026-12-18): a basin and three tiers, ten streams from the first tier, six from the
     * second, a ring of fine ones from the top cup. In the model's own space as the file has it: its basin's outer
     * wall 1.5 from the middle (as the first fountain's was), 4.44 across its mossy steps, 2.67 tall, standing on its
     * base. Each sheet lies a little above the water sculpted into the model, under its rim. `live` false shows the
     * model as it was made. (The first fountain and its numbers: backups/fountain-2026-11-25-first.glb, README.)
     */
    live: true as boolean,
    /** The sheets of water: the basin, the first tier's bowl, and the top cup (level, radius, radius of the stone in its middle). */
    basin: { level: 0.464, radius: 1.284, hole: 0.48 },
    bowl: { level: 1.32, radius: 0.668, hole: 0.328 },
    top: { level: 2.334, radius: 0.223, hole: 0.082 },
    /** And the second tier's bowl, between them. */
    middle: { level: 1.943, radius: 0.403, hole: 0.152 },
    /**
     * The streams (`at`: degrees round, 0 along the model's x toward its z): each leaves a tier's lip at radius `lip`
     * and height `top` and lands at radius `land` on the water below. `lower` from the first tier into the basin,
     * `upper` from the second tier into the first, `crown` from the top cup into the second.
     */
    lower: { lip: 0.844, top: 1.371, land: 0.914, width: 0.06, at: [-150, -112, -76, -44, -9, 28, 68, 104, 138, 174] as number[] },
    upper: { lip: 0.527, top: 1.969, land: 0.562, width: 0.04, at: [-180, -120, -64, -2, 57, 112] as number[] },
    crown: { lip: 0.293, top: 2.355, land: 0.328, width: 0.022, at: [-158, -106, -63, -21, 18, 63, 115, 164] as number[] },
    /**
     * The model's own frozen streams cut away: rings round the middle, between these heights and these distances
     * from it. Each stops a few centimetres under its lip, where the sculpted stream hugs the bowl: that bit is left.
     */
    cut: [
      { from: 0.457, to: 1.137, inner: 0.745, outer: 1.055 },
      { from: 1.331, to: 1.805, inner: 0.457, outer: 0.638 },
      { from: 1.98, to: 2.18, inner: 0.234, outer: 0.387 },
    ],
    /** A triangle is cut when this many of its corners are in a ring: 1 takes the streams' long triangles that reach up to the lips too (none of the bowls has a corner in any ring). */
    cutCorners: 1,
    /** What the camera keeps out of: an upright cylinder round the fountain. A radius of 0: nothing (as for the first fountain, which never flashed). */
    keepOut: { radius: 0, height: 0 },
    /** Splash drops per stream. */
    drops: 10,
    deep: 0x1c4f58,
    shallow: 0x4a8f93,
  },
} as const;

/**
 * A target to practise on, on the lawn in front of the house (Chapter 1): the yard's training dummy
 * (yard/dummy.glb), standing `at` (metres from the fountain, east and south: a few steps north of the big door),
 * facing the fountain. Every skill and casting effect can aim at it and hit it (it flashes), but it does not move,
 * fight back, give anything or die (ENEMIES.target). So that it does not take over the courtyard, the game's
 * aiming only finds it when it is within `reach` metres of where the aiming is from (walk up to it to practise; her
 * automatic attacks reach 32 m), and it is never a threat: she rests by the cabin and leaves her fighting idle with
 * it there, and it is not on the minimap. It comes back if it is ever cleared away.
 */
export const PRACTICE_TARGET = { at: { dx: 9.5, dz: 2.6 }, reach: 10, group: 'practice' };

/**
 * The house of the courtyard: public/assets/estate.glb, made from the delivered model by
 * tools/blender/cottage/estate.py. An L-shaped compound in the court's south-east corner: a long range along the
 * south side with a two-storey gate tower in its middle (the big door looks north), and a shorter range up the
 * east side. All distances are from the model's own origin, on the ground under its middle (x east, z south);
 * `parts` and `door` are as exported and are multiplied by `scale` in the game, `at`, `table` and `light` are not.
 */
export const COTTAGE = {
  file: './assets/estate.glb',
  /** Where its origin stands from the fountain (east, south): its eaves a step inside the fence on both sides. */
  /**
   * Drawn this many times its exported size. At 1 the ordinary doors in the two ranges were only as tall as Meshy
   * (about 1.7 m); now they are about 2.4 m, and the big gate in the tower about 5.9 m.
   */
  scale: 1.4,
  at: { dx: 9.35, dz: 7.68 },
  /** Sunk this far, so the stone base meets the ground. */
  sink: 0.1,
  /** Its walls at ground level, as rectangles with the height the camera keeps out of: long range, tower, east range. */
  parts: [
    { x0: -11.04, x1: 10.8, z0: 1.56, z1: 5.76, height: 4.9 },
    { x0: -1.2, x1: 3.6, z0: 0.24, z1: 5.76, height: 8.3 },
    { x0: 6.72, x1: 10.8, z0: -6.0, z1: 1.56, height: 4.7 },
  ],
  /** The big door: middle of the gate tower's north wall. */
  door: { x: 1.2, z: 0.24 },
  /** Radius of the capsules the walls are made of for bumping into; rows of them fill each rectangle. */
  wallRadius: 1.5,
  /** No tree stands closer than this to the walls (the eaves reach about a metre out). */
  treeGap: 2.2,
  /** Lantern light by the door: colour, strength, reach, and where from the door (east, up, out from the wall). */
  light: { colour: 0xffc56a, intensity: 16, reach: 14, at: [4.2, 3.2, 1.4] as [number, number, number] },
} as const;

/**
 * Chapter 1's far country: what is seen beyond the forest. It is a picture — five square views (the four ways
 * round and straight up) of Chapter 2's painted valley at dusk, taken from its floor with everything near the
 * walker left out (`Valley.panorama`; the files are public/assets/sky/valley-dusk/). Sky, heaped cloud, far hills,
 * a mountain; no buildings (the village, farms and mill are left out). Nothing in it can be reached. `sun` is where the sun stood in the valley when
 * it was taken: the picture is turned so that it is where Chapter 1's own sun is.
 */
export const HORIZON = {
  /** The camera sees to here: the far ground runs out to it and the picture hangs inside it. */
  cameraFar: 1300,
  files: './assets/sky/valley-dusk/',
  sun: [0.889, 0.0823, 0.4505] as [number, number, number],
  /** Half the side of the box the five pictures are hung on, centred on the camera. */
  distance: 600,
  /** Land beyond the map, to look at only: a ring of gently rolling ground from the map's edge to `farGround`. */
  farGround: 1280,
  farGroundColour: 0x8c9558,
  /**
   * Trees outside the grassland stand in groves with open ground between them, not as a wall. `grove` is the size
   * of a grove, `share` how much of the ground is wooded (0 none, 1 all), `loners` the chance of a tree standing
   * alone outside one. Past the map's edge the groves thin out and stop at `grovesTo`.
   */
  grove: 58,
  share: 0.42,
  loners: 0.05,
  grovesTo: 330,
  /**
   * What grows in the far groves (they were nearly all one light spruce, all one size, until 2026-12-16). The
   * country leans to conifers in one stretch and broadleaves in the next, `stand` metres across: `broadleaf` is the
   * share of oaks where it leans least and most. `dead`: the share standing dead. `size`: ages, as a multiple of a
   * far tree's size (saplings to full grown), and `giant`: how much more the rare old giant has.
   */
  farMix: { stand: 70, broadleaf: [0.06, 0.7] as [number, number], dead: 0.05, size: [0.55, 1.25] as [number, number], giant: 0.45 },
  farGroveStep: 8.5,
};

/** 'endless' is the title screen's Endless (ENDLESS); 'survival' the old timed arena behind TIMED_BOSS_FREE_MODE. */
export type GameMode = 'survival' | 'chapter1' | 'chapter2' | 'endless';

/**
 * Chapter 2's map: the painted valley (src/vendor/painted-valley, by Patch, MIT / CC0). The land, sky, clouds,
 * mountains, village, trees and meadow are all made in code the first time the chapter is opened, which takes a
 * few seconds. So far it is the place only: she can walk and cast in it; nothing spawns and there is no story.
 */
export const CHAPTER2 = {
  title: 'Painted Valley',
  subtitle: 'Chapter II — The Summer Valley',
  quality: 'high' as 'low' | 'medium' | 'high',
  /** Time of day, 12 (noon) to about 20.3 (sunset). 15.5 is mid-afternoon. */
  hour: 15.5,
  /** The brush-mark finish over the frame, 0 (none) to 3. */
  paint: 3,
  /** The tarn's edge is as far as she goes (1 is the shoreline). */
  shore: 0.88,
  /** Metres between footfalls that press the grass down. */
  stride: 0.75,
  /** How far the camera sees, and how near: the mountains are kilometres off. */
  cameraNear: 0.12,
  cameraFar: 40000,
  /** Our own lights, for her and anything else of ours standing in the valley (the valley lights itself). */
  sun: 0xfff0d2,
  sunIntensity: 2.6,
  hemiSky: 0xcfe4ff,
  hemiGround: 0x6f8a4a,
  hemiIntensity: 1.5,
};
export type ElementKey = 'fire' | 'water' | 'electric';

/** One colour per element, used by clue glows, rune stones, minimap dots and boss phases. */
export const ELEMENT_COLORS: Record<ElementKey, number> = { fire: 0xff6a2a, water: 0x3aa0ff, electric: 0xc9a2ff };
export const RUNE_GOLD = 0xffd166;

export type ZoneKey = 'cabin' | 'trail' | 'mid' | 'rune' | 'arena' | 'exit';

export interface Ch1ZoneDef {
  key: ZoneKey;
  name: string;
  /** Fog start / end distance and sun colour while the player stands in this zone. */
  fogNear: number;
  fogFar: number;
  sun: number;
  sunIntensity: number;
}

export type LandmarkId = 'cabin' | 'burntTree' | 'creekBed' | 'lightningTree' | 'runeCircle' | 'waterfallCave' | 'elder' | 'crackedWall';

export interface LandmarkDef {
  id: LandmarkId;
  name: string;
  x: number;
  z: number;
  /** Radius of the trigger volume around the landmark. */
  trigger: number;
  kind: 'home' | 'clue' | 'hidden' | 'rune';
  element?: ElementKey;
}

export type GateId = 'cabinGate' | 'exitFog';

export interface GateDef {
  id: GateId;
  kind: 'vine' | 'fog';
  /** The gate spans from (x1, z1) to (x2, z2). */
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  /** How the gate stands on a fresh chapter. The story opens and shuts gates from there. */
  startsOpen: boolean;
}

/** The one localStorage key the whole game saves under. */
export const SAVE_KEY = 'magic-meshy-save-v1';

export interface SpawnPointDef {
  id: string;
  x: number;
  z: number;
  kind: 'vine' | 'spark' | 'golem' | 'spitter';
  /** How many come (of `kind`, when the point has no `mix`); with `countMax` the number is drawn afresh between the two each time the group wakes. */
  count: number;
  countMax?: number;
  hpMult?: number;
  /** Size against the kind's own (1), and how far from the point they stand when they appear (metres). */
  scale?: number;
  ring?: number;
  /**
   * A mixed group (since 2026-12-17): the kinds that gather here and how many of each, in place of `kind` and
   * `count` (which stay as what the point held before, and are what it falls back to without a mix). Each entry has
   * its own `countMax`, `hpMult` and `scale`; the point's own are used where an entry gives none. They stand round
   * the point in turn, the kinds shuffled together, so no two wakings line up the same.
   */
  mix?: { kind: Exclude<EnemyKind, 'boss' | 'target'>; count: number; countMax?: number; hpMult?: number; scale?: number; elite?: boolean }[];
  /**
   * The group's monster level (CHAPTER1.tiers: its path's): health, what it does to her, speed and gems grow with it
   * as Endless's monsters do (ENDLESS.grow). 1 or none: as the kinds are.
   */
  level?: number;
  /** Story-driven, fires once per chapter. Otherwise a roaming group that wakes when the player comes near. */
  once?: boolean;
  triggerRange?: number;
  resetRange?: number;
  /** Roaming group that waits for a story beat before it can wake. */
  after?: 'firstWave';
  /**
   * A guard (2026-12-20): it keeps to its post. Drawn more than `leash` metres from where it stood, it turns back,
   * goes home, stands guard again and is whole again.
   */
  guard?: { leash: number };
}

/**
 * Chapter 1's story, switched off for now (2026-12-13) while it is redesigned. With `on` false the forest is free to
 * roam: no opening cutscene, no sign scenes at the three sites (the Star Tree, the creek, the Lightning-Split Tree),
 * no diary pages, the rune circle stays asleep (its stones cannot be lit), Thornmaw never wakes, there is no ending,
 * and both vine gates stand open. What stays: the route flames on the altar and her route's skills, the roaming
 * monsters along the paths and at the stone sites, the elder (a greeting only), the props, the cracked wall, the
 * landmark toasts. Set `on` back to true and all of it plays as it did (Story.ts checks it at each beat).
 */
export const STORY = { on: false };

/** The elder's place by the courtyard's gate: metres outside (north of) it, and east of the way's middle. */
const CHAPTER1_ELDER = { outside: 3.4, beside: 2.7 };

/**
 * How hard the monsters are along each of the three ways out to what the altars wait for (asked 2026-12-19): the
 * monster level of every group on it (SpawnPointDef.level; CHAPTER1.levelGrowth says what a level does). The way to
 * the Molten Stones (the start trail and the side path west to the stone ring) is where she begins; the way east to
 * the Hanging Lotus asks for a few levels more; the way north-west to the Green Leaf on the Lightning-Split Tree is
 * the hardest, led by elites. So she must grow (on the easier ways' monsters) to get further.
 *   level 5: health ×9.3, harm ×1.6, a little faster, gems ×3;  level 9: health ×18, harm ×2.2, faster, gems ×5.
 */
const TIER = { firestone: 1, lotus: 5, leaf: 9 };
/** How near she must come for a group on a way to appear (standing guard), and how far off before it is reset. */
const WAY = { triggerRange: 30, resetRange: 45 };

/**
 * Where a run of Chapter 1 begins: beside the rune stone table (the YARD item; the court's middle, the fountain, is
 * YARD.court.north north of the cabin), this far west and south of its middle, just clear of its stools; turned
 * `turn` east of north, toward the five elements, the fountain at the right; and the camera's first tilt (radians)
 * and distance (metres), lower and nearer than in play, so the elements and the gate stand on the sky.
 */
const START_BY_TABLE = { west: 1.4, south: 1.4, turn: 0.3, pitch: 0.3, distance: 6 };
const RUNE_TABLE_AT = YARD.items.find((i) => i.model === 'runetable')!;

export const CHAPTER1 = {
  interactKey: 'KeyE',
  // beside the rune stone table by the herb garden, the map on it, looking north to the five elements (START_BY_TABLE).
  // (Until 2026-12-19 it was on the paved way south of the fountain: x 0, z CABIN_Z + 3.05, facing north.)
  spawn: {
    x: r2(RUNE_TABLE_AT.dx - START_BY_TABLE.west),
    z: r2(CABIN_Z - YARD.court.north + RUNE_TABLE_AT.dz + START_BY_TABLE.south),
    facing: Math.PI - START_BY_TABLE.turn,
    view: { pitch: START_BY_TABLE.pitch, distance: START_BY_TABLE.distance },
  },
  playerRadius: 0.6,
  /** Tallest ledge the player steps onto without a ramp. */
  stepUp: 0.7,
  fallSpeed: 22,
  sky: 0xe9c9a2,

  zones: {
    // The haze is far off now: the land is open and is seen across. (It stood at 22 to 80, a wall of mist.)
    cabin: { key: 'cabin', name: 'Cabin Clearing', fogNear: 45, fogFar: 260, sun: 0xffd29a, sunIntensity: 2.5 },
    trail: { key: 'trail', name: 'Scorched Trail', fogNear: 55, fogFar: 290, sun: 0xffd9a0, sunIntensity: 2.6 },
    mid: { key: 'mid', name: 'Wildbond Forest', fogNear: 60, fogFar: 310, sun: 0xffd9a0, sunIntensity: 2.6 },
    rune: { key: 'rune', name: 'Heart of the Forest', fogNear: 65, fogFar: 330, sun: 0xffdcaa, sunIntensity: 2.7 },
    arena: { key: 'arena', name: "Guardian's Ring", fogNear: 60, fogFar: 300, sun: 0xffd6a8, sunIntensity: 2.6 },
    exit: { key: 'exit', name: 'Forest Exit', fogNear: 55, fogFar: 280, sun: 0xffe0b0, sunIntensity: 2.6 },
  } satisfies Record<ZoneKey, Ch1ZoneDef>,

  /**
   * Scale of the map, on one ruler (see LAYOUT). The map is about 310 across. The rune circle is a small puzzle
   * ring at the very centre (8 across), with 12 units of clear ground round it. Thornmaw's ring is a separate
   * circle in the north (centre 102 away, 32 across), 74 units of open ground from the rune circle.
   */
  cabin: { x: 0, z: CABIN_Z, clearingZ: r2(CABIN_Z - 3.9), clearingRadius: 7 },
  /**
   * The old centreline of the path from the cabin to the rune circle. The game no longer draws or digs it: every
   * footpath is laid by TRAILS now. It is kept because the Blender scene's layout file was made from it.
   */
  trail: {
    // (drawn for a cabin 55 away; stretched to reach the courtyard's gate where it stands now, its bends widened to match)
    points: ([[0, 45], [2.6, 37], [-2.2, 29], [1.6, 21], [0, 13], [0, 5.5]] as [number, number][]).map(([x, z]) => [r2(x * K), r2(5.5 + ((z - 5.5) * (CABIN_Z - 22.9 - 5.5)) / (45 - 5.5))] as [number, number]),
    halfWidth: 3,
  },
  /** The open grassland everything stands in. Beyond it the forest ring closes the map. */
  mid: { x: 0, z: 0, radius: MID_RADIUS },
  rune: {
    x: 0,
    z: 0,
    /** No trees, rocks or buildings inside this distance: grass, paths and the three stones only. */
    clearRadius: 12,
    /** The slab sits a little below the ground around it. */
    dip: 0.07,
    circleRadius: 4,
    stoneDistance: 9,
    stoneHeight: 1.2,
    interactRange: 2.5,
    channelSeconds: 1.5,
    chainSeconds: 20,
    waveInterval: 25,
    waveMax: 4,
    spawnClearOfStone: 3,
    /** Fixed, never randomised: fire north, water south-east, electric south-west. */
    stones: [
      { element: 'fire', angleDeg: 0 },
      { element: 'water', angleDeg: 120 },
      { element: 'electric', angleDeg: 240 },
    ] as { element: ElementKey; angleDeg: number }[],
    order: ['fire', 'water', 'electric'] as ElementKey[],
  },
  /** Thornmaw's ring: its own circle in the north, thorns round the rim, way in from the south. */
  arena: { x: 0, z: ARENA_Z, radius: 16, groundRadius: 13.5, triggerRadius: 10 },
  /** The way out leaves from the far side of Thornmaw's ring: these are set from the ring's own place. */
  exit: { z0: r2(ARENA_Z - 15.5), z1: r2(ARENA_Z - 21.5), halfWidth: 3, rise: 1.2, doorZ: r2(ARENA_Z - 20.8) },
  /**
   * The level clearing in the west where the lookout tower stood (taken out on 2026-12-13 so the area can be
   * redesigned). It keeps the tower's level footing and no trees grow within `radius` of its middle; the side path
   * off the main way leads into it, stopping `pathShort` metres short of its middle (just past the elder). The
   * floating stone ring stands round it, the Unshadow Stones in its middle and the elder beside them (all three
   * stood 16 m north-north-west of it for a while on 2026-12-13); diary page 3 floats on its west side.
   */
  clearing: { ...CLEARING_AT, radius: 9.5, pathShort: 4.6 },
  /**
   * The floating stone ring (紧凑异形悬浮石阵) round the clearing at the end of the side path: its middle is the
   * clearing's, and the path comes in through the wide gap between its two east-side pillars. Everything inside
   * `outer` of its middle is kept clear (trees, rocks, bushes), and each pillar stands on the ground where it is.
   * `pillars` are the six pillars' places in the file (x, z, before `spread` and `scale`): footpaths go round them
   * (they are laid before the file has loaded).
   * public/assets/stone-ring.glb, packed by tools/glb/pack.py: six pillars of four floating rocks, each pillar bobbing
   * on its own phase of one 7.5 s loop. (`x`, `z`) is the ring's middle, kept open for another model to stand in.
   * `scale` sizes the whole ring (its tallest pillar is then about 9 m). `spread` moves every pillar out from the
   * middle by that factor, its bobbing with it, so the gaps between the pillars are that many times what the
   * delivered file has. The file's 18 small lights in the gaps between the rocks are drawn as glows of the same
   * colour, `glow` times each light's reach across, at `glowOpacity`: as real lights they would cost every lit thing
   * in the scene. Meshy bumps into each pillar and the camera keeps out of them; nothing grows within `outer` of the
   * middle.
   */
  stoneRing: {
    ...RING_AT,
    file: './assets/stone-ring.glb',
    scale: 4.2,
    spread: 3,
    glow: 0.4,
    glowOpacity: 0.75,
    outer: 15,
    pillars: [[-0.89, 0.01], [-0.59, -0.71], [0.19, -0.99], [-0.55, 0.72], [0.52, 0.58], [1.0, -0.15]] as [number, number][],
  },
  /**
   * The Unshadow Stones (五层鹅卵石-粉色透明顶石): a cairn of five pebbles with a rose-pink see-through stone on top,
   * standing in the middle of the floating stone ring (wherever `stoneRing` is). public/assets/unshadow-stones.glb,
   * packed by tools/glb/pack.py. `scale` 2.1 is half the stone ring's (it was the ring's at first, 4.2): the cairn
   * is about 2.25 m tall, its bottom pebble about 2 m across. `sink` sets it that far into the ground. It casts no
   * shadow and takes none. The top stone is glass in the file; drawn as glass, three.js would draw the whole scene a
   * second time every frame it is on screen, so it is drawn half see-through instead (`topOpacity`), tinted by the
   * deeper pink the file gives light passing through it, with a little glow of its own colour (`topGlow`). Meshy
   * bumps into it and the camera keeps out of it.
   */
  unshadowStones: { file: './assets/unshadow-stones.glb', scale: 2.1, sink: 0.1, topOpacity: 0.86, topGlow: 0.32 },
  /**
   * The Green-Robed Elder (绿袍长者), an NPC standing beside the Unshadow Stones in the middle of the stone ring: 2.4 m
   * from the cairn's middle, toward the side path coming in (it ends just past him). public/assets/elder.glb, packed
   * from the delivered model by tools/glb/pack.py, about `height` tall; he plays its one loop
   * (Idle_Staff_Planted_Rhythm) and faces the way the path comes in. Meshy can't walk through `radius`.
   * `talk`: he speaks when she comes within `reach` metres (in full the first time; one line on a later visit, not
   * again within `again` seconds; the lines are in dialogue.ts). Within `face` metres he turns to her, his head first
   * (up to `headMax` degrees either way), his body after at up to `turn` radians a second; then back to the path.
   */
  // (Since 2026-12-16 he stands just outside the courtyard's gate, `outside` metres north of it and `beside` east of
  // the way's middle, turned to the gate (`faces`): the first one she meets as she leaves the yard. He stood in the
  // stone ring, at RING_AT + PATH_IN x 2.4, before.)
  /**
   * The opening video (2026-12-19, "here is opening video, play once at beginning of story mode": opening.mp4, 13.5 s,
   * 1280 x 720, H.264 with sound): played full screen as a run of the chapter starts, once on a save (a New Game plays
   * it again); E skips it once "E skip" shows, `skipAfter` seconds in (Story.openingVideo).
   * Into the game smoothly (2026-12-19, "make the transit from video to game more smooth"): its picture and sound fade
   * to black over its last `endFade` seconds (over `skipFade` when skipped); the black lifts off the game over `lift`;
   * meanwhile the camera glides in from a wider shot (`arrive`: turned `yaw` radians round her, `pitch` higher, `distance`
   * times as far) to its place behind her over `arrive.glide` seconds, the mouse taking over after; the HUD fades in
   * `arrive.hud` seconds after the video ends, and the "Wildbond Forest" note and the controls hint come at
   * `arrive.notes`. The map's music fades in over 3 s of itself.
   */
  openingVideo: {
    file: './video/opening.mp4',
    skipAfter: 1,
    endFade: 1.0,
    skipFade: 0.5,
    lift: 1.6,
    arrive: { yaw: 0.55, pitch: 0.18, distance: 1.7, glide: 3.4, hud: 1.2, notes: 2.0 },
  },
  /**
   * A video for a thing she finds, played the first time she comes within reach of it, once on a save, full screen,
   * before its "Pick up" (Story.itemVideo; PICKUP.items ids). Each comes and goes as the opening does
   * (StoryUi.playVideo): its end fades to black, the black lifts off the game, the HUD fades back in. Their "AI" badges
   * are covered with the corner logo as the opening's (tools/video).
   *   stone  the First Ember (2026-12-19, "play once when player near the first ember before showing Press E to
   *          pickup": 20 s, 854 x 480, 24 fps, with sound)
   *   lotus  the Hanging Lotus (2026-12-19, "play this video when near hanging lotus": 57 s, 1280 x 720, 30 fps, with
   *          sound; made again at 8 Mbps with the logo, 58 MB, was 71)
   *   leaf   the Green Leaf (2026-12-19, "here is the video for green leaf": 20 s, 1280 x 720, 24 fps, with sound; made
   *          again at 8 Mbps with the logo, 20 MB, was 34)
   * Not in a fight (2026-12-19, "dont play video if in combat"): while a monster that has noticed her is within
   * `calm.range` metres, or was in the last `calm.after` seconds, it waits; and so does the thing (no "Pick up" yet, so
   * the video is not missed), until the fight is over and she is still by it.
   */
  /**
   * The video before the boss fight (2026-12-20, "play once before boss fight": priorbossflight.mp4, 10 s, 1280 x 720,
   * 24 fps, with sound; she faces the thorn beast with frost magic; its "AI" badge covered with the corner logo, made
   * again at 8 Mbps, 10 MB, was 19): once on a save, just before the first Thornmaw fight, whichever way it starts
   * (the story's, in the north ring, or one from the monsters list), and then Thornmaw comes (Story.beforeBoss).
   */
  bossVideo: { file: './video/thornmaw.mp4', skipAfter: 1, endFade: 1.0, skipFade: 0.5, lift: 1.6 },
  /**
   * The video as Thornmaw is beaten (2026-12-20, "here is video after kill": afterbosskill.mp4, 10 s, 1280 x 720, 24 fps,
   * with sound; her frost freezes the beast, it crashes down, she stands; its "AI" badge covered with the corner logo,
   * made again at 8 Mbps, 10 MB, was 21): once on a save, the moment the first Thornmaw is beaten, whichever way the
   * fight came; it has shown the fall, so after it the beast is gone at once rather than sinking away
   * (Story.afterBossVideo, Boss.settleNow).
   */
  bossDownVideo: { file: './video/thornmaw-down.mp4', skipAfter: 1, endFade: 1.0, skipFade: 0.5, lift: 1.6 },
  pickupVideos: {
    calm: { range: 25, after: 2 },
    stone: { file: './video/first-ember.mp4', skipAfter: 1, endFade: 1.0, skipFade: 0.5, lift: 1.6 },
    lotus: { file: './video/hanging-lotus.mp4', skipAfter: 1, endFade: 1.0, skipFade: 0.5, lift: 1.6 },
    leaf: { file: './video/green-leaf.mp4', skipAfter: 1, endFade: 1.0, skipFade: 0.5, lift: 1.6 },
  },
  /**
   * The Star Tree's chest (2026-12-20, "after kill lizard, drop a chest near star tree, its a secert letter after
   * pickup"): when the Storm Lizard that guards the tree (`guard`, the spawn point) is beaten, a chest (the CHEST model)
   * rises out of the ground `at` the tree's east side (4.3 m from its trunk, its front `yaw` turned away from it) in its
   * aura, over `rise` seconds; the guard does not come back. E opens it as the other chest; `letterAfter` seconds on, the
   * secret letter (SECRET_LETTER, dialogue.ts) opens on the screen. Kept in the save (`starChest`: none, shut, open).
   */
  starChest: { guard: 'starGuard', at: { x: -105.56, z: 12.1 }, yaw: 2.182, rise: 0.8, letterAfter: 1.0 },
  /** Seconds after the map is put down (E) before her words about it (Story.afterMap). */
  mapLineDelay: 0.5,
  elder: { x: r2(CHAPTER1_ELDER.beside), z: r2(CABIN_Z - YARD.court.north - YARD.court.halfZ - CHAPTER1_ELDER.outside), faces: { x: 0, z: r2(CABIN_Z - YARD.court.north - YARD.court.halfZ) }, file: './assets/elder.glb', height: 1.9, radius: 0.45, talk: { reach: 3.5, face: 6, headMax: 55, turn: 1.4 } },
  crackedWall: { hits: 3 },
  /** The only water on the map: a cliff with a fall in the east, the pool under it, and a short stream toward the centre. */
  water: {
    // All of it is one place and moves as one: each part keeps its offset from the creek clue site.
    pond: { x: r2(SITE.creek.x + 6.4), z: r2(SITE.creek.z - 1.4), radius: 6 },
    stream: [[r2(SITE.creek.x + 0.8), r2(SITE.creek.z - 1)], [r2(SITE.creek.x - 3.2), r2(SITE.creek.z + 1)], [r2(SITE.creek.x - 7.4), r2(SITE.creek.z - 0.2)]] as [number, number][],
  },
  /**
   * The chest that was kept in the hidden chamber, now on the lake's shore by the dock (the rock and its chamber
   * were taken out; see docs/38-rock-removed). Diary fragment 1 floats beside it.
   */
  keepsake: { x: r2(SITE.creek.x + 0.1), z: r2(SITE.creek.z + 9.8), yaw: 2.4 },
  diaryCount: 3,
  /** Where the three diary fragments float: by the chest on the lake's shore, behind the cracked wall, in the elder's clearing (where the lookout's deck was, now at ground height). */
  diaries: [
    { n: 1, x: r2(SITE.creek.x - 0.7), y: 0.9, z: r2(SITE.creek.z + 8.6) },
    { n: 2, x: r2(27 * K + 2.4), y: 0.9, z: r2(30 * K + 0.6) },
    { n: 3, x: r2(-34 * K - 1.4), y: 0.9, z: r2(26 * K) },
  ],
  diaryPickupRadius: 1.4,
  /** Scene 1: the camera holds on the cabin, then lifts to the forest and the faint gold flash. Not controllable. */
  opening: { lineHold: 1.2, lookNorthSeconds: 9, returnSeconds: 3, flashAt: [3.2, 5.4] },
  /** On-screen control hint for the first fight; it goes away once the player has walked this far from it. */
  hintWalkAway: 10,
  /** Seconds before Meshy repeats the "not seen the whole forest" line at the fog wall. */
  fogLineCooldown: 9,
  respawn: { cabin: { x: 0, z: r2(CABIN_Z + 3.05) }, rune: { x: 0, z: 10.5 }, arena: { x: 0, z: r2(ARENA_Z + 11.5) }, invulnerability: 2 },
  /** Puzzle waves and penalty waves share these points on the tree line; each is well clear of every rune stone. */
  waves: {
    radius: 13,
    anglesDeg: [45, 135, 225, 315],
    fadeIn: 0.5,
    firstAfter: 1.5,
    mix: ['vine', 'vine', 'spark', 'vine'] as ('vine' | 'spark')[],
    penalty: { kind: 'vine' as const, count: 3 },
    resetSeconds: 1,
  },
  /** Thornmaw. It forms north of the circle only after the playback and scene 7. */
  boss: {
    height: 5,
    offsetNorth: 5,
    phases: [0.7, 0.4],
    hp: 4800,
    speed: 1.6,
    speedElectric: 2.3,
    contactDamage: 14,
    contactRadius: 3.1,
    bodyRadius: 2.4,
    /** It never leaves this distance from the circle centre, so it cannot shove the player through the thorns. */
    leash: 11.5,
    /** Fireball hits needed to break the vine shell. Broken once, it never grows back. */
    shellHits: 2,
    formSeconds: 2.2,
    restAfterAttack: 1.1,
    sweep: { windup: 0.9, radius: 6.2, damage: 18 },
    breath: { windup: 1.0, seconds: 1.3, range: 11, halfAngleDeg: 24, tick: 0.3, damage: 7 },
    puddle: { every: 3.6, max: 6, startRadius: 1.2, maxRadius: 4.2, growSeconds: 3, life: 11, damagePerSecond: 7, slow: 0.55 },
    lash: { windup: 0.6, gap: 0.5, radius: 5.4, damage: 14 },
    charge: { windup: 0.55, dashTime: 0.5, speed: 15, damage: 20, hitRadius: 2.8, count: 3, rest: 2.6 },
    lightning: { every: 2.4, warn: 1, radius: 2.5, damage: 22 },
    settleSeconds: 2.4,
  },
  shard: { pickupRadius: 1.6 },
  ending: { readZ: r2(ARENA_Z - 18.3), walkSeconds: 4.5, liftSeconds: 4, ridge: { x: 0, y: r2(21 * K), z: r2(-140 * K) } },

  landmarks: [
    { id: 'cabin', name: 'Cabin', x: 0, z: CABIN_Z, trigger: 9, kind: 'home' },
    { id: 'burntTree', name: 'Star Tree', ...SITE.fire, trigger: 3, kind: 'clue', element: 'fire' },
    { id: 'creekBed', name: 'Creek Pool', ...SITE.creek, trigger: 3, kind: 'clue', element: 'water' },
    { id: 'lightningTree', name: 'Lightning-Split Tree', ...SITE.electric, trigger: 3, kind: 'clue', element: 'electric' },
    { id: 'runeCircle', name: 'Rune Circle', x: 0, z: 0, trigger: 12, kind: 'rune' },
    // (the cave is gone with its rock: this is the spot on the lake's shore where its chest and diary page now are)
    { id: 'waterfallCave', name: 'Lakeside Cache', x: r2(SITE.creek.x - 0.1), z: r2(SITE.creek.z + 9), trigger: 3, kind: 'hidden' },
    { id: 'elder', name: "Elder's Clearing", ...CLEARING_AT, trigger: 4, kind: 'hidden' },
    { id: 'crackedWall', name: 'Cracked Wall', x: r2(27 * K), z: r2(30 * K), trigger: 3, kind: 'hidden' },
  ] as LandmarkDef[],

  gates: [
    // Across the neck between the cabin's yard and the grassland, just outside the grassland's edge.
    { id: 'cabinGate', kind: 'vine', x1: -4.4, z1: r2(MID_RADIUS + 1.2), x2: 4.4, z2: r2(MID_RADIUS + 1.2), startsOpen: false },
    { id: 'exitFog', kind: 'fog', x1: -3.2, z1: r2(ARENA_Z - 15.4), x2: 3.2, z2: r2(ARENA_Z - 15.4), startsOpen: false },
  ] as GateDef[],

  /** Every enemy spawn point of the chapter. Numbers are first-pass and are tuned here, not in the spawn logic. */
  spawnPoints: [
    // Every gathering point holds a mix of monsters (`mix`, asked 2026-12-17): the kind it always had, and one or two
    // others beside it. About as many as before, so a point is no harder to clear, only less of one thing.
    // The groups at a clue site keep their offset from it; the ones along a path sit the same share of the way out.
    { id: 'firstWave', x: SITE.fire.x, z: r2(SITE.fire.z + 2.6), kind: 'vine', count: 3, hpMult: 0.7, once: true },
    { id: 'pathWest', ...withSite(-19, 6.5, [-30, 4], LAYOUT.clueRadius), kind: 'vine', count: 3, triggerRange: 20, resetRange: 30, after: 'firstWave', mix: [{ kind: 'vine', count: 2 }, { kind: 'slime', count: 2 }] },
    // (pathEast stands by the way to the lotus, pathNorth by the way to the green leaf: each is its way's level)
    { id: 'pathEast', ...withSite(15, 7.5, [22.6, 3.4], LAYOUT.waterRadius), kind: 'vine', count: 2, ...WAY, level: TIER.lotus, mix: [{ kind: 'vine', count: 2 }, { kind: 'slime', count: 1 }, { kind: 'wasp', count: 1 }] },
    { id: 'pathNorth', ...withSite(-15, -13, [-24, -24], LAYOUT.clueRadius), kind: 'vine', count: 3, ...WAY, level: TIER.leaf, mix: [{ kind: 'vine', count: 2 }, { kind: 'jelly', count: 1 }, { kind: 'rockthrower', count: 1 }, { kind: 'wasp', count: 1 }] },
    // Moved 2026-12-20 ("move monster pit further away from three video play area, move them to other open field"):
    // every group within 25 m of the First Ember, the Hanging Lotus or the Green Leaf (where their videos play, which
    // wait while she is in a fight) went to open ground at least 35 m from all three, its own path's side, off the path
    // but near it, clear of trees (found in the game: Forest.pathEdge / standable / trees; map:
    // docs/119-monster-spots/map.png). Where each was is noted beside it.
    // (was by the creek pool, 22 m from the lotus: SITE.creek + (1.4, -9.9))
    { id: 'creekGuard', x: 70.8, z: 4.7, kind: 'vine', count: 3, triggerRange: 9, once: true, level: TIER.lotus, mix: [{ kind: 'vine', count: 2 }, { kind: 'wasp', count: 1 }, { kind: 'slime', count: 1 }] },
    // The three ways out (asked 2026-12-19: more monsters on the paths, each way its own level, TIER). Each group
    // stands a few metres to one side of its path, the sides taken in turn, about every 20-25 m of it.
    // The way to the Molten Stones: up the start trail from the courtyard's gate, and west along the side path to
    // the stone ring. Where she begins: the weakest, Gloom Slimes and Mossback Guardians, a Blast Jelly at the ring.
    { id: 'trailNorth', x: -34.5, z: 69.5, kind: 'slime', count: 3, ...WAY, level: TIER.firestone, mix: [{ kind: 'slime', count: 2 }, { kind: 'vine', count: 1 }] },
    { id: 'trailCircle', x: -16, z: 34.5, kind: 'slime', count: 3, ...WAY, level: TIER.firestone, mix: [{ kind: 'slime', count: 2 }, { kind: 'vine', count: 1 }] },
    { id: 'fireWay1', x: -43, z: 88, kind: 'slime', count: 3, ...WAY, level: TIER.firestone, mix: [{ kind: 'slime', count: 2 }, { kind: 'vine', count: 1 }] },
    // (moved 2026-12-20 with the others above: it stood 25 m from the First Ember, at -64.5, 81.5)
    { id: 'fireWay2', x: -30.3, z: 98.2, kind: 'slime', count: 4, ...WAY, level: TIER.firestone, mix: [{ kind: 'slime', count: 2 }, { kind: 'vine', count: 2 }] },
    // (was at the stone ring itself, 6 m from the First Ember: -82.5, 74.5; now in the open where the side path leaves
    // the start trail)
    { id: 'fireRing', x: -38.5, z: 54, kind: 'vine', count: 5, ring: 2.4, ...WAY, level: TIER.firestone, mix: [{ kind: 'vine', count: 2 }, { kind: 'slime', count: 2 }, { kind: 'jelly', count: 1 }] },
    // The way to the Hanging Lotus: east from the rune circle along the creek path to the lake and its dock. Tougher,
    // and with Crystal Wasps that shoot, Spark Wisps and Crystal Boars among them; an elite Guardian by the dock.
    { id: 'lotusWay1', x: 34, z: -12, kind: 'vine', count: 4, ...WAY, level: TIER.lotus, mix: [{ kind: 'vine', count: 2 }, { kind: 'slime', count: 1 }, { kind: 'wasp', count: 1 }] },
    { id: 'lotusWay2', x: 47, z: -2.5, kind: 'slime', count: 5, ...WAY, level: TIER.lotus, mix: [{ kind: 'slime', count: 2 }, { kind: 'jelly', count: 1 }, { kind: 'spark', count: 2 }] },
    { id: 'lotusWay3', x: 86, z: 7, kind: 'vine', count: 4, ...WAY, level: TIER.lotus, mix: [{ kind: 'vine', count: 2 }, { kind: 'wasp', count: 1 }, { kind: 'charger', count: 1 }] },
    // (was on the dock, 8 m from the Hanging Lotus: 100.5, 19.5)
    { id: 'lotusDock', x: 65.5, z: 19.5, kind: 'vine', count: 6, ring: 2.2, ...WAY, level: TIER.lotus, mix: [{ kind: 'vine', count: 1, elite: true }, { kind: 'vine', count: 1 }, { kind: 'wasp', count: 2 }, { kind: 'jelly', count: 1 }, { kind: 'charger', count: 1 }] },
    // The way to the Green Leaf: north-west from the rune circle to the Lightning-Split Tree. The hardest: Rock
    // Throwers, Crystal Boars, Rock Golems, and at the tree an elite Rock Golem with a Moss Golem beside it.
    { id: 'leafWay1', x: -7, z: -37, kind: 'wasp', count: 5, ...WAY, level: TIER.leaf, mix: [{ kind: 'wasp', count: 2 }, { kind: 'charger', count: 1 }, { kind: 'spark', count: 2 }] },
    { id: 'leafWay2', x: -22, z: -58.5, kind: 'vine', count: 5, ...WAY, level: TIER.leaf, mix: [{ kind: 'vine', count: 2 }, { kind: 'rockthrower', count: 1 }, { kind: 'charger', count: 1 }, { kind: 'wasp', count: 1 }] },
    // (was 23 m from the Green Leaf: -55, -69.5)
    { id: 'leafWay3', x: -48, z: -57.4, kind: 'rockgolem', count: 5, ...WAY, level: TIER.leaf, mix: [{ kind: 'rockgolem', count: 1 }, { kind: 'wasp', count: 2 }, { kind: 'spark', count: 2 }] },
    // (was under the Lightning-Split Tree, 11 m from the Green Leaf: -72, -70)
    { id: 'leafTree', x: -63.6, z: -47, kind: 'rockgolem', count: 6, ring: 2.6, ...WAY, level: TIER.leaf, mix: [{ kind: 'rockgolem', count: 1, elite: true }, { kind: 'golem', count: 1, hpMult: 0.5, scale: 0.75 }, { kind: 'charger', count: 2 }, { kind: 'wasp', count: 2 }] },
    // (was at the Lightning-Split Tree, 7 m from the Green Leaf: SITE.electric + (0, 3.5); now, with its crystal pits,
    // a field of its own west of the rune circle, away from the leaf way's other groups)
    // The Storm Lizard that guards the Star Tree (2026-12-20, "make it guard the sliver tree": the silver tree, STAR_TREE):
    // one, 9 m from the tree on the forest's side of it, a level-6 little boss (its health cut so the fight is minutes,
    // not hours: 720 x 0.3 x level 6's growth, about 2500), standing guard until she comes within `guardAggro` of it; it
    // will not follow her more than 22 m from its post. Out of the way of the three items (the nearest, the First
    // Ember, is 59 m off).
    { id: 'starGuard', x: -103.9, z: 7.2, kind: 'spitter', count: 1, ring: 0.1, hpMult: 0.3, ...WAY, level: 6, guard: { leash: 22 } },
    { id: 'lightningPack', x: -64.6, z: -12.2, kind: 'spark', count: 4, once: true, mix: [{ kind: 'spark', count: 3 }, { kind: 'wasp', count: 1 }] },
    // Stone monsters gather at three places in the south-east (marked on the map view, docs/42-stone-monsters/asked.webp;
    // the places themselves are `stoneSites` below). They are the Moss Golem, smaller and less tough than the one in
    // free mode: roaming groups that wake when Meshy comes near, like the vines along the paths.
    { id: 'stonePile', x: 65.9, z: 62.5, kind: 'golem', count: 4, countMax: 5, hpMult: 0.4, scale: 0.6, ring: 2.8, triggerRange: 18, resetRange: 32, mix: [{ kind: 'golem', count: 2, countMax: 3 }, { kind: 'rockthrower', count: 1, hpMult: 1, scale: 1 }, { kind: 'rockgolem', count: 1 }] },
    // (they stand in the middle of the circle of standing stones)
    // (by the way to the lotus: its level since 2026-12-19)
    { id: 'stoneCrack', x: 52.4, z: 21.5, kind: 'golem', count: 2, countMax: 3, hpMult: 0.4, scale: 0.6, ring: 1.9, triggerRange: 18, resetRange: 32, level: TIER.lotus, mix: [{ kind: 'golem', count: 1 }, { kind: 'rockgolem', count: 1 }, { kind: 'rockthrower', count: 1, hpMult: 1, scale: 1 }] },
    { id: 'gravelSlope', x: 25.5, z: 94.8, kind: 'golem', count: 3, hpMult: 0.4, scale: 0.6, ring: 2.2, triggerRange: 18, resetRange: 32, mix: [{ kind: 'golem', count: 2 }, { kind: 'rockthrower', count: 1, hpMult: 1, scale: 1 }, { kind: 'charger', count: 1, hpMult: 1, scale: 1 }] },
  ] as SpawnPointDef[],
  /**
   * The three places the stone monsters gather, dressed so each can be told from the others: a heap of boulders, a
   * circle of broken standing stones (public/assets/yard/stonecircle.glb, 10 m across and open on one side;
   * `circleSink` is how far its stones are set into the ground), and a spread of gravel. `stone` is
   * how far the bare stone reaches on the ground; `clear` how far trees are kept back.
   */
  circleSink: 0.25,
  stoneSites: [
    { id: 'stonePile', look: 'pile', x: 65.9, z: 62.5, stone: 4.2, clear: 5.5, turn: 0 },
    // the circle of standing stones: `turn` is the way its open side looks (north-west, toward the pool path)
    { id: 'stoneCrack', look: 'circle', x: 52.4, z: 21.5, stone: 5.6, clear: 7.5, turn: -Math.PI * 0.75 },
    { id: 'gravelSlope', look: 'gravel', x: 25.5, z: 94.8, stone: 5.6, clear: 5.5, turn: 0 },
  ] as { id: string; look: 'pile' | 'circle' | 'gravel'; x: number; z: number; stone: number; clear: number; turn: number }[],
  /** No new roaming group wakes while the player is this close to a clue site. */
  quietRange: 15,
  /**
   * Roaming groups stand guard until the player is this close, then chase (all of a group at once: Enemies.wake).
   * (8.5 until 2026-12-19, asked: they notice her from further off.)
   */
  guardAggro: 16,
  /**
   * What a monster level does to Chapter 1's monsters (TIER; Endless has its own, gentler, ENDLESS.grow). At level L
   * (lv = L − 1): health × (1 + hp·lv + hp2·lv²), what it does to her × (1 + power·lv), speed + speed·lv (at most
   * `speedMax`), and its gems × (1 + xpMult·lv). Steep, as her own damage is: a skill's damage is × its level (up to
   * 3), each damage card × 1.22, her first evolution × 1.28; so a monster of her own level takes 2-4 hits of her main
   * skill, not one. (Endless's growth until 2026-12-19, asked: "im level 5 and monster is lvl 5, i can one shot".)
   */
  levelGrowth: { hp: 2.0, hp2: 0.02, power: 0.15, speed: 0.04, speedMax: 1.2, xpEvery: 1000, xpMult: 0.5 },
};

/**
 * What marks the places monsters gather (delivered 2026-12-17, 怪物聚集地道具, 五种蘑菇, 五种奇幻花 and 兽骨道具; packed by tools/glb/pack.py
 * into public/assets/gather/): beast bones (three kinds), mushrooms (six kinds), strange flowers (six kinds),
 * broken mossy pillars, and pits of lightning crystals. A few stand round each gathering point
 * (CHAPTER1.spawnPoints, by id), so the place can be told from a way off, before its monsters wake.
 *
 * One group, one kind of thing: a gathering point is all bones, or all mushrooms, or all flowers... never a mix
 * (asked 2026-12-17). Which group a point gets is drawn by lot (`seed`: every group is dealt once before any comes
 * round again), and so is each prop in it, from that group's models, dealt the same way: every mushroom is seen
 * somewhere before one comes round again, and the same model may stand twice at one point.
 *
 * models  `width` metres across (the model's longest side on the ground); `sink` how far it is set into the earth
 *         (the mushrooms stand on a clod of their own, mostly buried); `solid` the share of its half-width she
 *         bumps into (0: walked through); `glow` how much of its own colour it gives off in the dusk.
 * groups  the models of each kind of thing.
 * sites   the gathering points: `out` how near and far from the point its props stand, metres. Each gets `count`
 *         props (from, to), spread round it. A prop that would stand on a path, in water, or against a tree or
 *         stone is moved round and out until it is clear.
 */
export const GATHER = {
  models: {
    bones: { file: './assets/gather/bones.glb', width: 2.5, sink: 0.1, solid: 0.6, glow: 0 },
    bonesSkullStack: { file: './assets/gather/bones-skull-stack.glb', width: 1.4, sink: 0.04, solid: 0.6, glow: 0 },
    // (scattered on the ground and low: she walks over them)
    bonesScattered: { file: './assets/gather/bones-scattered.glb', width: 1.9, sink: 0.03, solid: 0, glow: 0 },
    flower: { file: './assets/gather/poison-flower.glb', width: 1.4, sink: 0.06, solid: 0.45, glow: 0.22 },
    flowerPurpleGiant: { file: './assets/gather/flower-purple-giant.glb', width: 0.95, sink: 0.08, solid: 0.45, glow: 0.22 },
    flowerGreenMaw: { file: './assets/gather/flower-green-maw.glb', width: 1.6, sink: 0.08, solid: 0.5, glow: 0.15 },
    flowerCrimsonCluster: { file: './assets/gather/flower-crimson-cluster.glb', width: 1.0, sink: 0.08, solid: 0.45, glow: 0.22 },
    flowerBlueBell: { file: './assets/gather/flower-blue-bell.glb', width: 0.8, sink: 0.08, solid: 0.45, glow: 0.3 },
    flowerBlackThorn: { file: './assets/gather/flower-black-thorn.glb', width: 1.0, sink: 0.08, solid: 0.45, glow: 0.1 },
    pillar: { file: './assets/gather/pillar.glb', width: 2.0, sink: 0.12, solid: 0.6, glow: 0 },
    crystalPit: { file: './assets/gather/crystal-pit.glb', width: 3.0, sink: 0.14, solid: 0.5, glow: 0.4 },
    mushroomOrange: { file: './assets/gather/mushrooms.glb', width: 1.5, sink: 0.06, solid: 0.55, glow: 0.3 },
    mushroomGoldTall: { file: './assets/gather/mushroom-gold-tall.glb', width: 1.0, sink: 0.16, solid: 0.55, glow: 0.25 },
    mushroomRedLow: { file: './assets/gather/mushroom-red-low.glb', width: 1.7, sink: 0.16, solid: 0.55, glow: 0.25 },
    mushroomBlueCrystal: { file: './assets/gather/mushroom-blue-crystal.glb', width: 1.2, sink: 0.16, solid: 0.5, glow: 0.4 },
    mushroomPurpleGiant: { file: './assets/gather/mushroom-purple-giant.glb', width: 1.0, sink: 0.16, solid: 0.5, glow: 0.3 },
    mushroomBrownDense: { file: './assets/gather/mushroom-brown-dense.glb', width: 1.6, sink: 0.16, solid: 0.55, glow: 0.12 },
  },
  groups: {
    bones: ['bones', 'bonesSkullStack', 'bonesScattered'],
    mushrooms: ['mushroomOrange', 'mushroomGoldTall', 'mushroomRedLow', 'mushroomBlueCrystal', 'mushroomPurpleGiant', 'mushroomBrownDense'],
    flowers: ['flower', 'flowerPurpleGiant', 'flowerGreenMaw', 'flowerCrimsonCluster', 'flowerBlueBell', 'flowerBlackThorn'],
    pillars: ['pillar'],
    crystalPits: ['crystalPit'],
  } as Record<string, GatherModelId[]>,
  /** The lot: another number deals the groups (and the props in them) another way. (46: flowers and mushrooms at
   *  two points each with all six kinds of each, all three bones, and the crystal pits by the Lightning-Split Tree; that
   *  group, and its pits with it, in a field west of the rune circle since 2026-12-20.) */
  seed: 46,
  count: [3, 4] as [number, number],
  /** Kept this far from a path's edge, from water, and from any tree or stone (beyond its own solid radius). */
  keep: { path: 0.9, water: 1.6, things: 0.5 },
  sites: [
    { at: 'pathWest', out: [3.6, 4.8] },
    { at: 'pathEast', out: [3.6, 4.6] },
    { at: 'pathNorth', out: [3.6, 4.8] },
    { at: 'creekGuard', out: [3.6, 4.2] },
    { at: 'lightningPack', out: [4.6, 5.6] },
    { at: 'stonePile', out: [5.2, 5.8] },
    { at: 'stoneCrack', out: [7, 7.4] },
    { at: 'gravelSlope', out: [4, 4.8] },
  ] as { at: string; out: [number, number] }[],
};
export type GatherModelId = 'bones' | 'bonesSkullStack' | 'bonesScattered' | 'flower' | 'flowerPurpleGiant' | 'flowerGreenMaw' | 'flowerCrimsonCluster' | 'flowerBlueBell' | 'flowerBlackThorn' | 'pillar' | 'crystalPit' | 'mushroomOrange' | 'mushroomGoldTall' | 'mushroomRedLow' | 'mushroomBlueCrystal' | 'mushroomPurpleGiant' | 'mushroomBrownDense';

/**
 * Footsteps on grass (2026-12-17, to the footstep brief; the sound reworked the same day): every step is two
 * layers, a soft thud as the foot lands and a rustle as the grass is pressed. Both are made in the game
 * (audio.ts makeSteps): the first version played generated half-second clips, which sounded bad.
 *
 *   takes    how many rustles are made, each with its own scatter of grains; one is drawn a step, never the one
 *            before it, its pitch and loudness varied by `vary` either way.
 *   grain    a rustle: `seconds` long; a soft swish (`swish` of full loudness, up in `swishUp`, away over
 *            `swishDown`) under `count` short grains (`width` seconds each), most of them in the first part
 *            (`early`: higher crowds them more) of `spread` seconds, quieter the later they fall (`fade`). Only
 *            the band between `from` and `to` Hz is heard. It begins `after` seconds behind the thud.
 *   when     from her animation: each foot's own landing (CreatureModel.footfall), left and right apart (`pan`
 *            sets them a little to their side). A foot has left the ground once it is `lift` metres above where it
 *            rests, and landed when it is back within `plant`. A model without leg bones steps on a timer.
 *   pace     `rustle` and `thud` are their loudness at a walk and at a run; between, by her speed (`runAt` m/s is
 *            a full run). The thud is low rumble under `below` Hz, `seconds` long: no pitch, so it does not ring.
 *   ground   from the ground she stands on (Ground.at, GrassField vigour): short grass light and a little higher,
 *            tall grass heavy and lower (`tall`: loudness and pitch, short to tall); fallen leaves and dry ground
 *            crisp (`dry`: treble lifted by so many dB above `from` Hz); wet ground muffled (`wet`: nothing above
 *            `cut` Hz, and quieter); off the grass (a path, stone) nearly no rustle and more of the thud (`bare`).
 *   press    the grass under the foot bends down and is up again in `seconds` (GrassField.press), `radius` wide.
 *   others   the monsters' steps: the `most` nearest on the ground within `within` metres, a step every `stride`
 *            metres they walk, fading with distance (`falloff`), at `loud` of hers and no louder.
 */
export const STEP_SOUND = {
  takes: 9,
  grain: { seconds: 0.26, swish: 0.22, swishUp: 0.018, swishDown: 0.07, count: [9, 16] as [number, number], width: [0.004, 0.013] as [number, number], early: 1.9, spread: 0.2, fade: 0.075, from: 1700, to: 7000, after: 0.012 },
  vary: 0.1,
  pan: 0.16,
  lift: 0.07,
  plant: 0.03,
  // (she walks at about 2.5 m/s and runs at about 4.7, measured)
  runAt: 4.8,
  // (measured in play: the rustle carries most of the step, the thud is felt under it)
  // (halved 2026-12-18, asked: they were 0.13 / 0.26 and 0.045 / 0.11)
  rustle: { walk: 0.065, run: 0.13 },
  thud: { walk: 0.022, run: 0.055, below: 150, seconds: 0.085 },
  tall: { loud: [0.7, 1.2] as [number, number], pitch: [1.07, 0.93] as [number, number] },
  dry: { lift: 6, from: 4200, pitch: 1.05 },
  wet: { cut: 1500, loud: 0.8, pitch: 0.95 },
  bare: { rustle: 0.15, thud: 1.3 },
  press: { radius: 0.34, seconds: 0.2 },
  others: { within: 14, most: 2, stride: 0.95, loud: 0.3, falloff: 1.6 },
};

/**
 * The map's sounds (since 2026-12-17): recorded loops in public/audio/map/, made with the ElevenLabs sound-effects
 * API by tools/audio/elevenlabs_map_sounds.py (ids and descriptions there). Each is heard by where Meshy stands:
 * `loud` is its loudness right at its source (0 to 1), `within` how many metres off it can still be heard, fading
 * with distance. `boost` evens the recordings out (they came back between -13 and -48 dB: measured, and each brought
 * to about -30 dB; measure again and set it again if a sound is made afresh). A file that has not been made is simply
 * silent. Skill sounds (public/sfx/) are no part of this.
 *
 *   forest   everywhere in the forest, always: the dusk itself
 *   wind     the base layer: faintly everywhere (`base`), and rising toward the snow mountain across the lake
 *   lake     at the water's edge of the lake;  creek  along the stream
 *   campfire   in the courtyard
 *   altarFire / altarWater / altarFlower   at each altar once it is awake
 *   crystals at every lightning-crystal pit of the gathering places
 */
export const MAP_SOUND = {
  dir: './audio/map/',
  // (the quietest of them all, asked 2026-12-17: it was 0.5; the next quietest is 0.45)
  forest: { file: 'forest.mp3', loud: 0.2, boost: 2.5 },
  wind: { file: 'wind.mp3', loud: 0.45, boost: 0.85, within: 85, base: 0.13 },
  lake: { file: 'lake.mp3', loud: 0.6, boost: 1, within: 16 },
  creek: { file: 'creek.mp3', loud: 0.55, boost: 1, within: 12 },
  // (the fountain's sound was taken out on 2026-12-17; its recording, fountain.mp3, is in
  // backups/unused-assets-v1.0-2026-12-20/public/audio/map/ since v1.0)
  campfire: { file: 'campfire.mp3', loud: 0.6, boost: 1.4, within: 10 },
  altarFire: { file: 'altar-fire.mp3', loud: 0.6, boost: 0.15, within: 14 },
  altarWater: { file: 'altar-water.mp3', loud: 0.55, boost: 1, within: 14 },
  altarFlower: { file: 'altar-flower.mp3', loud: 0.45, boost: 2, within: 14 },
  crystals: { file: 'crystals.mp3', loud: 0.5, boost: 0.45, within: 10 },
  /** How fast a sound falls away with distance: 1 a straight line, more than 1 keeps it close to its source. */
  falloff: 1.4,
};

/**
 * Grass. Every blade is made in code and moved in the vertex shader (wind, trampling) — there is no grass model.
 * If the frame rate drops, lower `count` first (20,000 is the fallback); do not switch trampling off.
 */
export const GRASS = {
  /** (No longer a planting target: the field is planted chunk by chunk round the camera. Kept for reference: the first, small map carried this many.) */
  count: 110000,
  /** Blades modelled per clump; each clump shows between `bladesMin` and this many. */
  bladesPerTuft: 12,
  bladesMin: 7,
  /** Blade width at the root, metres. It tapers to a point. */
  bladeWidth: 0.014,
  /** Rows of vertices up a blade above the root (3 or more, so it can curve). */
  bladeSegments: 4,
  /** Every blade's height is drawn afresh from this range, metres. */
  heightMin: 0.45,
  heightMax: 0.85,
  /** Each blade leans up to this many degrees any way. */
  leanDeg: 15,
  /** Roots are sunk this far into the ground, so none hang in the air on a slope. */
  rootSink: 0.02,
  /** How far from the clump's centre its outer blades are rooted. */
  tuftSpread: 0.2,
  radius: r2(60 * K),
  /** Planting tries per square metre: in open meadow nearly all take, so this is about the clumps per square metre there. */
  perSquareMetre: 15.6,
  /** Chunks planted per frame as she walks into new ground, and how far past the drawn distance a planted chunk is kept. */
  plantPerFrame: 2,
  keepBeyond: 30,
  /** Keep chance for a clump away from walkable ground: the far forest is thinner. */
  farDensity: 0.07,
  nearMargin: 5,
  /** Grass grows in patches: size of a patch, metres, and how empty the gaps between patches are (0 = bald). */
  patchSize: 3.2,
  gapDensity: 0.9,
  /** Grass thins out over this many metres as it reaches a dirt path, and is thickest just beyond it. */
  pathFade: 1.5,
  /** Size of one draw chunk, and how far from the camera's focus chunks are still drawn. */
  chunk: 14.5,
  drawDistance: 34,
  /** From `fadeFrom` out to `drawDistance` (from where the camera looks) blades shorten and drop out one by one, each at its own distance within `fadeJitter`. */
  fadeFrom: 13,
  fadeJitter: 8,
  /** Root → middle → tip. Dark at the root, pale yellow-green where the light comes through the tip. */
  root: 0x10220c,
  mid: 0x35591f,
  tip: 0x7f9c42,
  /** Each clump leans toward one of these: dark green, olive, dry yellow. */
  tints: [0x2f5424, 0x587436, 0xa8a06a],
  /** Dry blades: straw yellow to pale brown, mixed in everywhere. */
  dry: [0xb5a468, 0x8c7a52],
  /** Share of blades that are dry. */
  dryShare: 0.06,
  /** Sunlight coming through the upper blade: its colour, how much always shows, and how much more when looking toward the sun. */
  glow: 0xffd36a,
  glowBase: 0.035,
  glowBack: 0.34,
  /** Height and brightness vary by this much either way, clump to clump. */
  variation: 0.3,
  /** Largest sideways sway of a tip, metres. */
  swayMax: 0.1,
  /** The field-wide wave: metres per second, and radians per metre (2π / wavelength). */
  waveSpeed: 1.2,
  waveNumber: 0.3,
  windBase: 0.85,
  windSwing: 0.4,
  /** How many actors push the grass at once (Meshy, Thornmaw, the nearest enemies). */
  actors: 4,
  actorRadius: 1.05,
  bossRadius: 3.4,
  /** Largest sideways push of a tip and how far it is pressed down, metres. */
  pushMax: 0.3,
  /** How far a tip is pressed down under an actor, as a share of the blade's height: it is laid nearly flat. */
  pressMax: 0.72,
  /** Seconds for trampled grass to stand back up: a flattened trail lingers behind Meshy and slowly closes. */
  springBack: 1.4,
  /** Footprints kept behind Meshy, and how far she moves between dropping them. */
  // (12 since 2026-12-17, it was 8: each footfall's own press takes one for a fifth of a second)
  prints: 12,
  printSpacing: 0.75,
  trailStrength: 0.9,
  /** Seeds and petals drifting on the wind. */
  seeds: { count: 46, size: 0.06, range: 16, height: [0.3, 2.6], speed: 1.1 },
  flecks: { pool: 48, size: 0.07, life: 0.55, walkEvery: 0.34, runEvery: 0.2, walkCount: [1, 2], runCount: [3, 4], walkSpeed: 1.3, runSpeed: 2.3 },
};

/**
 * What the ground is made of (see Ground.ts): four scanned materials laid out by a splat map that is worked out
 * from the level. Sizes are metres.
 */
export const GROUND = {
  /** Splat map resolution over the whole 343 m square: one texel is 27 cm (17 cm at 2048, which takes twice as long to make). */
  splatSize: 1280,
  /** One repeat of each material covers this much ground. */
  tile: { grass: 3.4, dirt: 3.0, stone: 2.6, leaves: 2.8 },
  /** Normal map strength (1 = as scanned). */
  normalStrength: 0.7,
  /** Colour each scan is multiplied by, to sit in this forest's evening palette. */
  tint: { grass: 0x5d7a3a, dirt: 0xdcd4bc, stone: 0xcfc9bc, leaves: 0xc9c2a0 },
  /** Width of the soft band where one material gives way to another, and how far noise pushes that border about. */
  edgeBand: 0.85,
  edgeWander: 0.5,
  /**
   * In the shader: how far noise pushes a border about where two materials meet (0 none), how soft the join is
   * (larger is a wider, gentler blend), and how much lighter and darker the grass runs at two smaller sizes.
   */
  edgeNoise: 0.45,
  blendSoft: 0.5,
  grassDetail: [0.16, 0.09] as [number, number],
  /** Slopes steeper than `stoneFrom` start to show stone; by `stoneFull` they are all stone. */
  stoneFrom: 21,
  stoneFull: 31,
  /** Ground is damp out to this far from the pool and the stream. */
  wetReach: 3.4,
  /**
   * Round each trunk: fallen leaves out to `treeLeaves`, and bare earth among the roots. The earth is a different
   * size under every tree, from `treeDirt` times `rootSpread[0]` to times `rootSpread[1]`, ragged at the edge, and
   * `rootBare` of the trees have any at all.
   */
  treeDirt: 0.9,
  rootSpread: [0.5, 2.6] as [number, number],
  rootBare: 0.7,
  treeLeaves: 2.6,
  /** The wind's heading on the ground (x, z), shared with the grass: leaves lie downwind of what dropped them. */
  wind: [0.83, 0.55] as [number, number],
  /** Small things lying on the ground, all drawn as instances. */
  pebbles: 14000,
  leafCount: 26000,
  /** Flower patches, and how many flowers each holds. */
  flowerPatches: 2400,
  flowersPerPatch: [5, 15] as [number, number],
};

/**
 * The ground. One height function (terrainHeight in Forest.ts) is built from these numbers and every
 * system reads it. Map scale is unchanged: this only says how high things are.
 */
export const TERRAIN = {
  /** Rolling grassland rises and falls about this much either side of zero. */
  amplitude: 1.2,
  /** Wavelength of the big swells and of the smaller ripple laid over them. */
  swell: 46,
  ripple: 20,
  /** Share of the height that comes from the smaller ripple. */
  rippleShare: 0.16,
  /** The forest ring starts rising here and is this much higher at the map's edge. */
  edgeFrom: MID_RADIUS,
  edgeRise: 2.4,
  /** The pool and the stream bed: the lowest ground on the map. Water stands `waterDepth` above the bed. */
  bedHeight: -1.0,
  waterDepth: 0.25,
  bankBlend: 4.5,
  /**
   * The stream's bed since it ran dry (2026-12-13): this high, a little above the water (bedHeight + waterDepth), so
   * the lake's water no longer shows along it as a pale shallow patch. It is still a dip with gravel banks.
   */
  dryStreamBed: -0.55,
  /** Thornmaw's ring sits a little above the land round it. */
  arenaHeight: 0.3,
  /** Terrain mesh resolution along each side. Lower this before touching foot IK if the frame rate drops. */
  segments: 560,
  /** Spacing of the grid the built-in terrain is worked out on once (see bakedHeight in Forest.ts), metres. */
  bake: 0.38,
  /** Slopes steeper than this cannot be climbed; between the two "slow" angles Meshy drops to `slowFactor` of her speed. */
  maxSlopeDeg: 25,
  /** Speed falls from full at `slowFromDeg` to `slowFactor` of flat speed (about 70%, i.e. 30% slower) at `slowToDeg` and steeper. */
  slowFromDeg: 11,
  slowToDeg: 15,
  slowFactor: 0.7,
  /**
   * Two set-piece slopes, kept out of the ordinary grassland:
   *  testSlope   a broad hill on the west edge with one even flank of about 16–17° — the fixed slope for checking
   *              walking, lean, foot contact, the camera and the slope slowdown.
   *  steepKnoll  a small rock knoll on the north-east edge with 29° sides — too steep to climb; it exists so the
   *              "no walking up more than 25°" rule is actually exercised.
   */
  testSlope: { x: r2(-37 * K), z: r2(-11 * K), top: 1.2, foot: 9.6, height: 2.25 },
  steepKnoll: { x: r2(37.5 * K), z: r2(-22.5 * K), top: 0.9, foot: 4.1, height: 1.6 },
};

/** Projectiles travel in three dimensions over that ground. Range, cooldown and damage are unchanged. */
export const PROJECTILE = {
  /** Spells are aimed this far above the ground under the target: the middle of its body. */
  aimHeight: 1.0,
  /** A target's body runs from the ground under it up to this height; a projectile above or below that misses. */
  bodyHeight: 1.6,
  bossHeight: 5,
  /** A projectile this close to the ground hits it and stops there. */
  groundClearance: 0.2,
  /** With no target, the pitch follows the ground this far ahead. */
  lookAhead: 4,
};

/** How Meshy and the monsters sit on that ground. */
export const GROUNDING = {
  /** Height and lean catch up with the ground at this rate per second: no popping over bumps, no sinking into slopes. */
  followRate: 11,
  /** The body leans this share of the way toward the slope, and never more than `maxLeanDeg`. */
  leanShare: 0.7,
  maxLeanDeg: 15,
  /** The camera never goes lower than this above the ground under it. */
  cameraClearance: 1.2,
  /** Foot IK (Meshy only). */
  ik: {
    enabled: true,
    ankleHeight: 0.09,
    /** A foot this far above the ground in the animation is mid-step: its IK fades out so the step is kept. */
    swingFrom: 0.12,
    swingTo: 0.3,
    /** Legs never stretch past this share of their length; the pelvis sinks to make up the rest, up to `pelvisMax`. */
    reach: 0.98,
    pelvisMax: 0.25,
    /** How fast the pelvis sinks when a foot cannot reach (per second); it rises back at `followRate`. */
    pelvisSinkRate: 60,
    footMaxDeg: 30,
    /** Seconds for IK to fade in or out. */
    fade: 0.1,
  },
};

/**
 * The look of Wildbond Forest: a warm, low, late-afternoon sun from the west, soft long shadows,
 * light haze, slightly muted colour. Visual only — nothing here touches gameplay.
 */
export const LOOK = {
  sun: 0xffd9a0,
  /** Where the sun stands relative to what the camera is looking at: west (−X) and low. */
  sunOffset: { x: -34, y: 21, z: 9 },
  shadowMap: 2048,
  shadowRadius: 5,
  /** Warm sky light and warm ground bounce, instead of white. */
  hemiSky: 0xffe2bd,
  hemiGround: 0x4a4028,
  hemiIntensity: 0.95,
  /** Haze colour: far trees go a little grey and pale. */
  haze: 0xe9c9a2,
  /** Light mist over the forest floor: far ground and the tree line go a little blue-grey; near things are untouched. */
  /** The far haze: between the green of the distant land in the picture and the warm grey of its sky at the horizon, so the ground runs into it. (It was a blue-grey mist, 0xc0bfc6.) */
  fog: 0xa9a57f,
  /** Applied to the 3D picture only; the HUD is not touched. */
  saturation: 0.8,
  brightness: 0.9,
  trunk: 0x5c4033,
  canopy: 0x2f4a2a,
  /** Trees the player walks among are low; tall trees stand only in the deep forest at the edge. */
  /** Only a few accent trees stand in the open grassland; the forest proper is the ring at the map's edge. */
  midTreeCount: 0,
  /** Loose rocks in the grassland, and the ferns and bushes over the whole map (the first map carried 46, 900 and 220). */
  /** Instanced scenery is cut into squares this wide, so only what is near and on screen is drawn. Past the mist plus `regionBeyond` a square is switched off. */
  region: 48,
  regionBeyond: 0,
  midRockCount: 320,
  fernCount: 6000,
  bushCount: 1500,
  /**
   * The bushes' size against their model (about 1.3 m tall), kept below Meshy's shoulder: with their short trunks
   * the tall ones read as little trees her own size. `bushScale` for the ones the game scatters itself (0.8-1.6 until
   * 2026-12-13); `blenderBushScale` shrinks the ones the Blender scene sets out (there at 0.8-1.5, up to 2 m tall;
   * now about 0.7-1.4 m).
   */
  bushScale: [0.55, 1.0] as [number, number],
  blenderBushScale: 0.7,
  midTreeScale: 0.62,
  /** Edge-ring trees: about 5 to 7 units tall. */
  ringTreeScale: [0.72, 1.0] as [number, number],
  /** Sunset sky: pink-purple overhead, warm orange at the horizon; the map's edge fades into haze of the horizon colour. */
  skyTop: 0xc9a0c0,
  skyHorizon: 0xf5c98a,
  exposure: 1.12,
  /** Rune circle: bare carving when asleep, a faint blue light when awake. */
  runeGlow: 0x6fb4ff,
};

/**
 * Small plants dotted through the grass. Each has a simple placeholder made in code; put a GLB with
 * this file name in public/assets/ and it is used instead, scaled to `height`. No code change needed.
 */
export const DECOR = {
  flower: { file: 'flower.glb', height: 0.3, count: 620, glow: 0 },
  mushroom: { file: 'mushroom.glb', height: 0.25, count: 60, glow: 1.6 },
};

export function landmark(id: LandmarkId): LandmarkDef {
  return CHAPTER1.landmarks.find((l) => l.id === id)!;
}

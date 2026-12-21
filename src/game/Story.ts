import * as THREE from 'three';
import { everyday } from './everyday';
import { Thornmaw, type BossHost } from './Boss';
import type { SceneId } from './Chapter1';

/** The things she finds that have a video (CHAPTER1.pickupVideos), and the mark that says it has been seen. */
const ITEM_VIDEO_SCENES = { stone: 'emberVideo', lotus: 'lotusVideo', leaf: 'leafVideo' } as const satisfies Partial<Record<'stone' | 'lotus' | 'leaf', SceneId>>;
import { ALTARS, CHEST, PICKUP, CAMERA, CHAPTER1, ENEMIES, PATHS, RUNE_MAP, STORY, landmark, type ElementKey, type LandmarkId, type SpawnPointDef } from './data';
import { LETTER, SCENES, SECRET_LETTER, type LineId } from './dialogue';
import type { Enemy } from './Enemies';
import { terrainHeight, type Forest } from './Forest';
import type { Game } from './Game';
import { RunePuzzle, type PuzzleHost } from './RunePuzzle';
import { RouteChoice } from './RouteChoice';
import { sfx } from './audio';

/** A routine waits for a number of seconds or until a check turns true. */
type Wait = number | (() => boolean);
type Routine = Generator<Wait, void, void>;

interface Running {
  gen: Routine;
  wait: Wait;
}

interface GroupState {
  active: boolean;
  armed: boolean;
  done: boolean;
}

export interface CameraShot {
  yaw: number;
  pitch: number;
  distance: number;
  /** Look at this point instead of at Meshy. */
  focus?: THREE.Vector3;
}

const DEG = Math.PI / 180;
const R = CHAPTER1.rune;
const A = CHAPTER1.arena;
const NORTH = Math.PI; // facing that looks toward −Z

/**
 * Chapter 1's director. It owns no rules of its own: the puzzle keeps the rune circle's rules,
 * Thornmaw keeps the fight's, Chapter1 keeps the progress. This class decides *when* — which
 * scene plays on which trigger, which gate opens, which spawn point wakes — and nothing here
 * runs on a timer that the player's own progress did not start.
 */
export class Story implements PuzzleHost, BossHost {
  readonly puzzle: RunePuzzle;
  readonly boss: Thornmaw;
  /** True while a cutscene holds the controls (opening, playback, ending). */
  cinematic = false;
  /** While set, the camera eases to this shot and the mouse is ignored. */
  shot: CameraShot | null = null;
  /** Cutscene walking direction for Meshy (the ending). */
  readonly autoMove = new THREE.Vector3();
  /** The exit-path light on the ridge and the opening's gold flash are driven from here. */
  private beaconT = -1;
  private ridgeT = -1;

  private readonly routines: Running[] = [];
  private readonly busy = new Set<string>();
  private readonly groups = new Map<string, GroupState>();
  /** The flame on the Molten Stones once they are set on the fire altar. */
  private altarFlame: { root: THREE.Object3D; dispose(): void } | null = null;
  /** A screen to show for what she has just picked up (PICKUP.items[].reveal), and the seconds until it opens. */
  private revealDue: { kind: keyof typeof PICKUP.items; in: number } | null = null;
  /** Seconds until her words after putting the map down (Story.afterMap), or null. */
  private mapLineDue: number | null = null;
  /** Seconds until she counts as out of a fight (CHAPTER1.pickupVideos.calm): above 0 while one is on. */
  private fightFor = 0;
  /** True once her last words about the map have left the screen (null before the first time). */
  private mapLinesDone: (() => boolean) | null = null;
  /** How long the screen up now must stay before E puts it away. */
  private revealLeast = 0;
  /** The treasure chest's aura (CHEST), while the chest is shut. */
  private chestAura: { root: THREE.Object3D; open(): void; dispose(): void } | null = null;
  /** The Star Tree's chest's aura while it stands shut (CHAPTER1.starChest), and seconds until its letter opens. */
  private starChestAura: { root: THREE.Object3D; open(): void; dispose(): void } | null = null;
  private starLetterDue: number | null = null;
  private forest: Forest | null = null;
  private waveIndex = 0;
  private fogLineAt = -1e9;
  private shellToastAt = -1e9;
  private time = 0;
  private hintAnchor: { x: number; z: number } | null = null;
  /** Is the line on screen an altar's (what it waits for)? */
  private altarHinting = false;
  private shard: THREE.Mesh | null = null;
  private firstWaveOut = false;
  private readonly tmp = new THREE.Vector3();

  /** The five route flames on the courtyard altar, and the one on her hand once taken (RouteChoice). */
  readonly routes: RouteChoice;

  constructor(private readonly game: Game) {
    this.routes = new RouteChoice(game);
    this.puzzle = new RunePuzzle(game, this);
    this.boss = new Thornmaw(game, this);
  }

  private get save() {
    return this.game.chapter.data;
  }

  // ================================================================ chapter start

  /** Put the world the way the save says it is, arm the triggers, and play the opening if it is new. */
  begin(): void {
    const g = this.game;
    const forest = (this.forest = g.arena.forest!);
    const player = g.player!;
    const save = this.save;
    this.end();

    forest.resetGates();
    // (with the story off, STORY, both gates stand open and there are no diary pages)
    forest.setGate('cabinGate', !STORY.on || g.chapter.played('opening'));
    forest.setGate('exitFog', !STORY.on || save.bossDefeated);
    forest.setThornRing(false);
    forest.setWall(save.wallBroken ? 0 : CHAPTER1.crackedWall.hits);
    for (const d of CHAPTER1.diaries) forest.setDiaryVisible(d.n, STORY.on && !save.diaries[d.n - 1]);
    this.puzzle.begin(forest);

    player.world = forest;
    player.pos.set(CHAPTER1.spawn.x, 0, CHAPTER1.spawn.z);
    player.facing = CHAPTER1.spawn.facing;
    // the camera behind her, as she faces (the run snaps it there: Game.startRun)
    g.rig.frame(CHAPTER1.spawn.facing + Math.PI, CHAPTER1.spawn.view.pitch, CHAPTER1.spawn.view.distance);
    player.model.root.position.copy(player.pos);
    player.model.root.rotation.y = player.facing;
    if (STORY.on && save.fireRouteUnlocked) this.grantFire(false);
    // her route: the five flames on the altar, or the one she took, on her hand
    this.routes.begin(save.path);
    // the treasure chest stands in its aura until it is opened
    this.chestAura?.dispose();
    this.chestAura = null;
    if (forest.chestAt && !forest.chestAt.opened) {
      const c = forest.chestAt;
      this.chestAura = g.castFx.chestAura(CHEST.aura, CHEST.light);
      this.chestAura.root.position.set(c.x, c.y, c.z);
      this.chestAura.root.rotation.y = c.yaw;
    }
    // the Star Tree's chest, as the save has it (its guard beaten, or not yet; opened, or not)
    forest.setStarChest(save.starChest);
    this.starChestAura?.dispose();
    this.starChestAura = null;
    if (save.starChest === 'shut') this.lightStarChest();

    for (const sp of CHAPTER1.spawnPoints) this.groups.set(sp.id, { active: false, armed: true, done: false });
    this.groups.get('firstWave')!.done = save.firstWaveCleared;
    this.groups.get('lightningPack')!.done = save.clues.electric;

    if (!save.wallBroken) this.armWall(CHAPTER1.crackedWall.hits);
    this.registerTriggers();

    // (the opening video first, once on a save: the rest waits for it)
    const start = () => {
      if (STORY.on && !g.chapter.played('opening')) this.run('opening', this.opening());
      else {
        g.hud.toast(STORY.on && save.completed ? 'Wildbond Forest — free to wander' : this.routes.open ? 'Take a flame from the altar in the courtyard' : 'Wildbond Forest');
        this.moveHint();
      }
    };
    if (!g.chapter.played('openingVideo')) this.openingVideo(start);
    else start();
  }

  /**
   * The opening video, full screen, as the run starts (2026-12-19): once on a save, marked seen as it ends or is
   * skipped (so leaving in the middle of it plays it again next time). The world waits under it (Game.frame), the map's
   * sounds and music are quiet, and keys other than E (skip) and Esc (pause) do nothing. Then the run starts as before.
   */
  private openingVideo(then: () => void): void {
    const g = this.game;
    const V = CHAPTER1.openingVideo;
    this.log('opening video');
    g.hud.veil(true);
    g.storyUi.playVideo(
      V.file,
      V,
      () => this.arrive(then),
      // (a click on "skip" is a gesture: it may take the mouse at once, with no "click to play" after)
      () => {
        if (!g.input.locked) g.input.requestLock();
      },
    );
    g.syncMapAudio();
  }

  /** A thing with a video (CHAPTER1.pickupVideos) waits for it: not picked up, nor offered, until it has played. */
  private itemWaits(id: keyof typeof PICKUP.items): boolean {
    const scene = (ITEM_VIDEO_SCENES as Partial<Record<keyof typeof PICKUP.items, SceneId>>)[id];
    return !!scene && !this.game.chapter.played(scene);
  }

  /**
   * A thing's video (CHAPTER1.pickupVideos: the First Ember, the Hanging Lotus, the Green Leaf), as she first comes within reach of
   * it: once on a save, marked seen as it ends or is skipped. The world waits under it (Game.frame), the map's sounds
   * are quiet, the HUD out of sight; after, its black lifts off the game and the HUD fades back in, and its "Pick up"
   * shows (she is still by it).
   */
  private itemVideo(id: keyof typeof ITEM_VIDEO_SCENES): void {
    const g = this.game;
    const V = CHAPTER1.pickupVideos[id];
    const scene = ITEM_VIDEO_SCENES[id];
    this.log(`${id} video`);
    g.hud.veil(true);
    g.storyUi.playVideo(
      V.file,
      V,
      () => {
        g.chapter.markPlayed(scene);
        g.syncMapAudio();
        g.hud.veil(false);
      },
      () => {
        if (!g.input.locked) g.input.requestLock();
      },
    );
    g.syncMapAudio();
  }

  /**
   * Out of the video into the world (its black lifting off meanwhile, StoryUi): the camera starts wider and higher,
   * turned a little, and glides to its place behind her; the HUD fades in; then the notes (`then`), and the mouse has
   * the camera.
   */
  private arrive(then: () => void): void {
    const g = this.game;
    const S = CHAPTER1.spawn;
    const A = CHAPTER1.openingVideo.arrive;
    g.chapter.markPlayed('openingVideo');
    g.syncMapAudio();
    const to: CameraShot = { yaw: S.facing + Math.PI, pitch: S.view.pitch, distance: S.view.distance };
    const from: CameraShot = { yaw: to.yaw + A.yaw, pitch: to.pitch + A.pitch, distance: to.distance * A.distance };
    // (an ease with no time to it: straight there)
    g.rig.easeTo(from.yaw, from.pitch, from.distance, 1e9);
    g.rig.distance = from.distance;
    this.run('arrive', this.arrival(from, to, then));
  }

  /**
   * The glide, frame by frame along an ease in and out over `arrive.glide` seconds (the camera's own easing, left to
   * itself, was there in under a second, still under the black), the HUD and the notes on the way.
   */
  private *arrival(from: CameraShot, to: CameraShot, then: () => void): Routine {
    const A = CHAPTER1.openingVideo.arrive;
    const shot: CameraShot = { ...from };
    this.shot = shot;
    const start = this.time;
    let hud = false;
    let notes = false;
    for (;;) {
      const t = this.time - start;
      const u = Math.min(1, t / A.glide);
      const k = u * u * u * (u * (u * 6 - 15) + 10);
      shot.yaw = from.yaw + (to.yaw - from.yaw) * k;
      shot.pitch = from.pitch + (to.pitch - from.pitch) * k;
      shot.distance = from.distance + (to.distance - from.distance) * k;
      if (!hud && t >= A.hud) {
        hud = true;
        this.game.hud.veil(false);
      }
      if (!notes && t >= A.notes) {
        notes = true;
        then();
      }
      if (u >= 1 && hud && notes) break;
      // (one frame)
      yield 0;
    }
    // (the mouse has the camera again, unless the story's own opening has taken it since)
    if (this.shot === shot) this.shot = null;
  }

  /** Stop everything the story has in flight (leaving for the menu, restarting). */
  end(): void {
    this.revealDue = null;
    this.mapLineDue = null;
    this.mapLinesDone = null;
    // (the HUD back in sight, should a run be left under the opening video or as it fades in)
    this.game.hud.veil(false);
    this.game.storyUi.closeReveal();
    this.routines.length = 0;
    this.busy.clear();
    this.groups.clear();
    this.cinematic = false;
    this.shot = null;
    this.autoMove.set(0, 0, 0);
    this.boss.clear();
    this.altarFlame?.dispose();
    this.altarFlame = null;
    this.chestAura?.dispose();
    this.chestAura = null;
    this.starChestAura?.dispose();
    this.starChestAura = null;
    this.starLetterDue = null;
    this.hintAnchor = null;
    this.firstWaveOut = false;
    this.waveIndex = 0;
    this.beaconT = this.ridgeT = -1;
    this.shard?.removeFromParent();
    this.shard = null;
    this.routes.end();
    this.game.hud.routeIntro(null);
    if (this.forest) {
      if (this.forest.rune.beacon) this.forest.rune.beacon.visible = false;
      if (this.forest.ridgeLight) this.forest.ridgeLight.visible = false;
    }
    this.game.storyUi.clear();
  }

  private registerTriggers(): void {
    const t = this.game.triggers;
    for (const l of CHAPTER1.landmarks) {
      t.add({ id: l.id, x: l.x, z: l.z, radius: l.kind === 'rune' ? R.clearRadius : l.trigger, onEnter: () => this.onLandmark(l.id) });
    }
    // (The Green-Robed Elder spoke when Meshy walked up to him, until 2026-12-19: now only when she presses E.)
    // Thornmaw's ring in the north, and the fog over the way out beyond it.
    t.add({ id: 'arena', x: A.x, z: A.z, radius: A.triggerRadius, onEnter: () => this.atArena() });
    const ef = CHAPTER1.gates.find((g) => g.id === 'exitFog')!;
    t.add({ id: 'exitFogEdge', x: 0, z: ef.z1 + 2, radius: 3.2, onEnter: () => this.atExitFog() });
    t.add({ id: 'exitPath', x: 0, z: CHAPTER1.ending.readZ, radius: 3.2, onEnter: () => this.atExitPath() });
  }

  private log(what: string): void {
    console.info(`[chapter1] ${what}`);
  }

  // ================================================================ routines

  private run(key: string, gen: Routine): void {
    if (this.busy.has(key)) return;
    this.busy.add(key);
    const wrapped = (function* (self: Story): Routine {
      yield* gen;
      self.busy.delete(key);
    })(this);
    const first = wrapped.next();
    if (!first.done) this.routines.push({ gen: wrapped, wait: first.value });
  }

  private stepRoutines(dt: number): void {
    for (let i = 0; i < this.routines.length; i++) {
      const r = this.routines[i];
      if (typeof r.wait === 'number') {
        r.wait -= dt;
        if (r.wait > 0) continue;
      } else if (!r.wait()) continue;
      const next = r.gen.next();
      if (next.done) {
        this.routines.splice(i--, 1);
      } else r.wait = next.value;
    }
  }

  private say(ids: LineId[], hold?: () => boolean): () => boolean {
    return this.game.storyUi.say(ids, hold);
  }

  // ================================================================ scene 1 — opening

  private *opening(): Routine {
    const g = this.game;
    const O = CHAPTER1.opening;
    this.cinematic = true;
    this.shot = { yaw: 0.55, pitch: 20 * DEG, distance: 6.5 };
    g.rig.yaw = 0.55;
    g.rig.pitch = 20 * DEG;
    // after New Game → Begin, the chapter's title card is still up: the opening waits for it
    if (g.openingHold > 0) {
      const hold = g.openingHold;
      g.openingHold = 0;
      yield hold;
    }
    yield O.lineHold;
    yield this.say(SCENES.opening);
    // She pushes the door open; the camera lifts over the forest. Far off, a faint gold light shows once and is gone.
    this.shot = { yaw: 0, pitch: 17 * DEG, distance: 46, focus: new THREE.Vector3(0, 6, 24) };
    this.beaconT = 0;
    yield O.lookNorthSeconds;
    this.beaconT = -1;
    this.shot = { yaw: 0, pitch: CAMERA.pitchDefaultDeg * DEG, distance: CAMERA.distance };
    yield O.returnSeconds;
    this.shot = null;
    this.cinematic = false;
    g.chapter.markPlayed('opening');
    this.forest!.setGate('cabinGate', true);
    g.hud.toast(this.routes.open ? 'Take a flame from the altar in the courtyard' : 'Wildbond Forest — follow the trail north');
    this.moveHint();
  }

  private moveHint(): void {
    this.hintAnchor = { x: CHAPTER1.spawn.x, z: CHAPTER1.spawn.z };
    this.game.storyUi.setHint('W A S D move · Shift walk / run · Space dash · Mouse turn and tilt · Scroll zoom');
  }

  // ================================================================ landmarks, clues

  private onLandmark(id: LandmarkId): void {
    this.log(`enter ${id}`);
    const g = this.game;
    const def = landmark(id);
    if (g.chapter.visit(id) && def.kind === 'hidden') g.hud.toast(`📍 ${def.name}`);
    if (!STORY.on || this.save.completed) return;
    if (id === 'burntTree' && !g.chapter.played('burntTree')) this.run(id, this.clueScene(id, 'burntTree', 'fire'));
    else if (id === 'creekBed' && !g.chapter.played('creekBed')) this.run(id, this.clueScene(id, 'creekBed', 'water'));
    else if (id === 'lightningTree' && !g.chapter.played('lightningTree')) this.run(id, this.clueScene(id, 'lightningTree', 'electric'));
    else if (id === 'runeCircle') this.atRuneCircle();
  }

  /** A standing scene: it pauses if the player walks off and picks up when they come back. Then the clue is set. */
  private *clueScene(id: LandmarkId, scene: 'burntTree' | 'creekBed' | 'lightningTree', element: ElementKey): Routine {
    const g = this.game;
    yield this.say(SCENES[scene], () => !g.triggers.isInside(id));
    this.save.clues[element] = true;
    g.chapter.markPlayed(scene);
    this.log(`clue ${element}`);
    if (scene === 'burntTree') {
      // The first vines climb out of the scorched roots: the teaching fight.
      this.spawnGroup(CHAPTER1.spawnPoints.find((s) => s.id === 'firstWave')!);
      this.firstWaveOut = true;
      this.hintAnchor = { x: landmark(id).x, z: landmark(id).z };
      g.storyUi.setHint('Meshyra attacks the nearest enemy on her own · keep moving when one lunges');
    } else if (scene === 'lightningTree') {
      this.spawnGroup(CHAPTER1.spawnPoints.find((s) => s.id === 'lightningPack')!);
    }
    if (g.chapter.allClues) this.onAllClues();
  }

  /** The third clue, wherever the player is standing: a low sound from the heart of the forest, and the way opens. */
  private onAllClues(): void {
    const g = this.game;
    this.log('all clues — rune circle wakes');
    sfx.boss();
    g.rig.addShake(0.22);
    g.hud.toast('A low sound rolls out from the heart of the forest', true);
  }

  /**
   * The Green-Robed Elder speaks only when Meshy asks (E beside him), whenever she does, though not over lines already
   * on screen: the stone circle down the left fork. (Until 2026-12-19 he spoke of himself when she walked up: the first
   * time, and again on a visit 30 s on. "remove the elder's 30 second auto talk too", then "make elder not talk at
   * first time too". A greeting and pointers that followed her progress went with the story's lines the same day.)
   * His lines are not held when she walks off: he is a side character, and must never keep the story's own lines
   * waiting behind his.
   */
  private atElder(): void {
    const g = this.game;
    if (this.cinematic || this.boss.active || g.storyUi.speaking) return;
    everyday.add('elder');
    this.log('elder: asked');
    this.say(['elder.stones']);
  }

  private atRuneFog(): void {
    if (this.game.chapter.allClues || this.cinematic) return;
    if (this.time - this.fogLineAt < CHAPTER1.fogLineCooldown) return;
    this.fogLineAt = this.time;
    // (her line here, that she had not seen the whole forest yet, was taken out with the story's lines, 2026-12-19)
  }

  private atExitFog(): void {
    if (!STORY.on || this.save.bossDefeated || this.cinematic || this.boss.active) return;
    this.game.hud.toast('The fog over the north path will not part yet');
  }

  // ================================================================ scene 5 — the rune circle

  private atRuneCircle(): void {
    const g = this.game;
    if (this.cinematic) return;
    // Without all three clues the circle stays asleep, and Meshy says she has not seen the whole forest yet.
    if (!g.chapter.allClues) {
      this.atRuneFog();
      return;
    }
    if (this.puzzle.state === 'Locked') {
      this.run('runeCircle', this.runeScene());
    } else if (this.puzzle.state === 'Solved' && !this.save.bossDefeated) {
      // Came back after a reload: the letter is already open, the guardian still has to be met.
      if (!g.chapter.played('playback')) this.run('playback', this.playback());
      else if (!g.chapter.played('guardian')) this.run('guardian', this.guardian());
    }
  }

  /** Thornmaw only ever appears here, in its own ring, and only once the seal is open and scene 7 has played. */
  private atArena(): void {
    const g = this.game;
    if (!STORY.on || this.cinematic || this.boss.active || this.save.bossDefeated || g.storyUi.videoOpen) return;
    if (this.puzzle.state !== 'Solved' || !g.chapter.played('guardian') || !this.save.fireRouteUnlocked) return;
    this.beforeBoss(() => {
      if (!this.boss.active) this.startFight();
    });
  }

  /**
   * Before the first Thornmaw fight (the story's, or one from the monsters list: Game.monsterTestKey), once on a save:
   * its video (CHAPTER1.bossVideo), the world waiting under it, the HUD out of sight; as it ends or is skipped, marked
   * seen, the HUD back, and `then` (the fight), its black lifting off the game as Thornmaw forms. After the first time,
   * `then` straight away. (Not while another video is on.)
   */
  beforeBoss(then: () => void): void {
    const g = this.game;
    if (g.storyUi.videoOpen) return;
    if (g.chapter.played('bossVideo')) {
      then();
      return;
    }
    const V = CHAPTER1.bossVideo;
    this.log('boss video');
    g.hud.veil(true);
    g.storyUi.playVideo(
      V.file,
      V,
      () => {
        g.chapter.markPlayed('bossVideo');
        g.syncMapAudio();
        g.hud.veil(false);
        then();
      },
      () => {
        if (!g.input.locked) g.input.requestLock();
      },
    );
    g.syncMapAudio();
  }

  private *runeScene(): Routine {
    const g = this.game;
    if (!g.chapter.played('runeCircle')) {
      yield this.say(SCENES.runeCircle, () => !g.triggers.isInside('runeCircle'));
      g.chapter.markPlayed('runeCircle');
    }
    this.puzzle.unlock();
    this.log('puzzle Ready');
  }

  // ---------------------------------------------------------------- PuzzleHost

  onWrongOrder(_element: ElementKey, mistakes: number): void {
    this.log(`wrong order — mistake ${mistakes}`);
    const P = CHAPTER1.waves.penalty;
    this.spawnWave(P.count, () => P.kind);
    this.game.rig.addShake(0.2);
    // (her hints, plainer each time, were taken out with the story's lines, 2026-12-19)
  }

  onTimeout(): void {
    this.log('chain timeout');
    this.game.hud.toast('The light slips from the last stone');
  }

  onWaveDue(room: number): void {
    const mix = CHAPTER1.waves.mix;
    this.spawnWave(room, (i) => mix[(this.waveIndex + i) % mix.length]);
  }

  waveAlive(): number {
    return this.game.enemies.countGroup('puzzle');
  }

  /** Enemies fade in at the tree line, on the next of four fixed points — never near a rune stone. */
  private spawnWave(count: number, kind: (i: number) => 'vine' | 'spark'): void {
    const W = CHAPTER1.waves;
    const a = W.anglesDeg[this.waveIndex++ % W.anglesDeg.length] * DEG;
    for (let i = 0; i < count; i++) {
      const spread = (i - (count - 1) / 2) * 0.16;
      const x = R.x + Math.sin(a + spread) * W.radius;
      const z = R.z - Math.cos(a + spread) * W.radius;
      this.game.enemies.spawn(ENEMIES[kind(i)], this.tmp.set(x, 0, z), { group: 'puzzle', fadeIn: W.fadeIn });
    }
  }

  onSolved(): void {
    this.log('puzzle Solved');
    this.run('playback', this.playback());
  }

  // ================================================================ scene 6 — memory playback, fire unlock

  private *playback(): Routine {
    const g = this.game;
    const ui = g.storyUi;
    this.cinematic = true;
    g.enemies.clear();
    // The cocoon has cracked and the letter is in her hands; the screen goes to gold.
    ui.fade('gold');
    yield 1.1;
    let over = false;
    ui.playMemory(false, () => (over = true));
    ui.fade(null);
    yield () => over;
    // The projection fades. She stands in the circle for a while before she speaks.
    yield 1.4;
    yield this.say(SCENES.afterPlayback);
    // THEN the first slot lights red: the Fire route answers her.
    this.save.fireRouteUnlocked = true;
    g.chapter.markPlayed('playback');
    this.grantFire(true);
    yield 2.2;
    this.cinematic = false;
    this.run('guardian', this.guardian());
  }

  /**
   * The rune seal is open. (It gave her Fireball and Burning Mark until her moves came from the route she takes on
   * the altar, RouteChoice; now it opens the way on, and lights its slot.) `announce` plays the slot lighting.
   */
  private grantFire(announce: boolean): void {
    const g = this.game;
    const player = g.player!;
    g.hud.renderSkillBar();
    if (!announce) return;
    g.hud.lightSlot('fire');
    g.combat.castFrom(g.combat.castColor('fire'), true);
    g.pixelFx.spawn('evolve', player.pos, { follow: player.pos });
    g.hud.toast('🔥 The rune seal is open', true);
    sfx.evolve();
  }

  // ================================================================ scene 7 — the guardian

  private *guardian(): Routine {
    const g = this.game;
    this.cinematic = true;
    // The ground shakes; far to the north, vines and roots are winding together.
    g.rig.addShake(0.5);
    sfx.boss();
    yield 0.8;
    g.rig.addShake(0.35);
    if (!g.chapter.played('guardian')) {
      yield this.say(SCENES.guardian);
      g.chapter.markPlayed('guardian');
    }
    this.cinematic = false;
    g.hud.toast("Something has woken in the ring to the north", true);
    this.log('guardian awake — waiting in the north ring');
    // Already standing in its ring (a reload there): it comes at once.
    if (g.triggers.isInside('arena')) this.atArena();
  }

  private startFight(): void {
    const g = this.game;
    const player = g.player!;
    // Everyone inside before the thorns close.
    if (Math.hypot(player.pos.x - A.x, player.pos.z - A.z) > A.radius - 2.5) {
      const s = CHAPTER1.respawn.arena;
      player.pos.set(s.x, terrainHeight(s.x, s.z), s.z);
    }
    g.enemies.clear();
    this.forest!.setThornRing(true);
    this.boss.spawn();
    g.hud.toast('⚠ Thornmaw — the guardian of the circle', true);
    g.rig.addShake(0.4);
    this.log('boss fight start');
  }

  // ---------------------------------------------------------------- BossHost

  onPhase(phase: 1 | 2 | 3): void {
    this.log(`boss phase ${phase}`);
    // (Meshy had a line at each phase, taken out with the story's lines, 2026-12-19)
  }

  onSettled(): void {
    const g = this.game;
    // A Thornmaw from the monsters list (Y): beaten, it sinks where it stood; the story and the save take no notice.
    if (this.boss.test) {
      this.boss.test = false;
      if (g.player) g.player.slow = 1;
      g.hud.toast('Thornmaw sinks back into the ground', true);
      this.log('test boss beaten');
      return;
    }
    this.log('boss settled into the thorn ring');
    this.save.bossDefeated = true;
    g.chapter.save();
    this.forest!.setThornRing(false);
    this.forest!.setGate('exitFog', true);
    if (g.player) g.player.slow = 1;
    // It leaves one thing behind: the Fire Shard. No loot shower, no coins.
    const shard = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshStandardMaterial({ color: 0xff7a3a, emissive: 0xff4a12, emissiveIntensity: 1.6, roughness: 0.25, flatShading: true }),
    );
    shard.position.set(A.x, terrainHeight(A.x, A.z) + 1.2, A.z);
    g.scene.add(shard);
    this.shard = shard;
    g.hud.toast('Thornmaw settles back into the thorns — the Fire Shard is left behind', true);
  }

  /** A hit that is not fire met the vine shell. */
  shellBlocked(e: Enemy): void {
    this.game.combat.burst(e.pos, 0x6fae3e, 3, 4);
    if (this.time - this.shellToastAt < 5) return;
    this.shellToastAt = this.time;
    this.game.hud.toast(this.game.path ? 'The vine shell shrugs it off — only her route magic breaks it' : 'The vine shell shrugs it off — take a flame from the altar first');
  }

  /** Fire met the vine shell. */
  shellHit(e: Enemy): void {
    this.game.combat.burst(e.pos, 0xff7a2e, 14, 8);
    this.game.rig.addShake(0.3);
    if (e.shell > 0) {
      this.game.hud.toast('🔥 The shell cracks');
      return;
    }
    this.boss.onShellBroken();
    sfx.bossDown();
    this.game.hud.toast('💥 Shell broken — the core is open to every attack', true);
  }

  guardianDown(): void {
    this.boss.defeat();
    this.afterBossVideo();
  }

  /**
   * As the first Thornmaw is beaten (the story's or one from the monsters list), once on a save: its video
   * (CHAPTER1.bossDownVideo), the world waiting under it, the HUD out of sight; as it ends or is skipped, marked seen,
   * the HUD back, and the beast gone at once (the video showed its fall: no sinking away after), its black lifting off
   * the game. (Not while another video is on.)
   */
  private afterBossVideo(): void {
    const g = this.game;
    if (g.chapter.played('bossDownVideo') || g.storyUi.videoOpen) return;
    const V = CHAPTER1.bossDownVideo;
    this.log('boss down video');
    g.hud.veil(true);
    g.storyUi.playVideo(
      V.file,
      V,
      () => {
        g.chapter.markPlayed('bossDownVideo');
        g.syncMapAudio();
        g.hud.veil(false);
        this.boss.settleNow();
      },
      () => {
        if (!g.input.locked) g.input.requestLock();
      },
    );
    g.syncMapAudio();
  }

  // ================================================================ ending

  private atExitPath(): void {
    if (!STORY.on || !this.save.bossDefeated || this.game.chapter.played('ending') || this.cinematic) return;
    this.run('ending', this.ending());
  }

  private *ending(): Routine {
    const g = this.game;
    const ui = g.storyUi;
    const player = g.player!;
    const E = CHAPTER1.ending;
    this.cinematic = true;
    if (!this.save.shardTaken) this.takeShard();
    player.facing = NORTH;
    this.shot = { yaw: 0, pitch: 30 * DEG, distance: 8 };
    yield 1.2;
    // She stops on the exit path and opens the letter. Its text is read in full only here.
    if (LETTER) yield ui.showLetter(LETTER);
    // The camera lifts: far off on the ridge, a small red light, like a hearth.
    this.shot = { yaw: 0, pitch: CAMERA.pitchMinDeg * DEG, distance: 20 };
    this.ridgeT = 0;
    yield E.liftSeconds;
    // (her last line here was taken out with the story's lines, 2026-12-19)
    // She folds the letter away and walks toward the light.
    this.autoMove.set(0, 0, -0.55);
    yield E.walkSeconds * 0.5;
    ui.fade('black');
    yield E.walkSeconds * 0.5;
    this.autoMove.set(0, 0, 0);
    this.save.completed = true;
    g.chapter.markPlayed('ending');
    this.log('chapter complete');
    this.cinematic = false;
    this.shot = null;
    g.showResults();
  }

  private takeShard(): void {
    const g = this.game;
    this.save.shardTaken = true;
    g.chapter.save();
    this.shard?.removeFromParent();
    this.shard = null;
    // The shard plays the slot lighting: a fine gold fire pattern flares around her hand.
    g.hud.lightSlot('fire');
    g.combat.castFrom(0xffc247, true);
    if (g.player) g.pixelFx.spawn('evolve', g.player.pos, { follow: g.player.pos });
    g.hud.toast('🔥 Fire Shard — the first route slot burns with a gold fire pattern', true);
    sfx.evolve();
  }

  // ================================================================ player events

  /** Interact key. */
  interact(): void {
    const ui = this.game.storyUi;
    // the opening video: E skips it (once "E skip" shows)
    if (ui.videoOpen) {
      ui.skipVideo();
      return;
    }
    if (ui.letterOpen) {
      ui.continueLetter();
      return;
    }
    // what she has just found (the Ember, the lotus, the leaf): E puts it away, once it has been up a moment
    if (ui.revealOpen) {
      if (ui.revealAge >= this.revealLeast) ui.closeReveal();
      return;
    }
    if (this.revealDue) return;
    // the map on the rune stone table: E turns it over, and E again puts it down
    if (ui.mapOpen) {
      if (!ui.mapFlipped) ui.flipMap();
      else {
        ui.closeMap();
        this.afterMap();
      }
      return;
    }
    if (this.cinematic) return;
    if (this.lookAtMap()) return;
    if (this.routes.interact()) return;
    if (this.openChest()) return;
    if (this.openStarChest()) return;
    if (this.setOnAltar()) return;
    if (this.pickUp()) return;
    if (this.talkToElder()) return;
    if (STORY.on) this.puzzle.interact();
  }

  /** Beside the Green-Robed Elder (within `talk.reach`), with nobody speaking: E has him speak again. */
  private elderInReach(): boolean {
    const p = this.game.player;
    const E = CHAPTER1.elder;
    return !!this.game.arena.forest && !!p && p.alive && !this.boss.active && Math.hypot(p.pos.x - E.x, p.pos.z - E.z) <= E.talk.reach;
  }

  private talkToElder(): boolean {
    if (!this.elderInReach() || this.game.storyUi.speaking) return false;
    this.atElder();
    return true;
  }

  /**
   * The map put down with E (2026-12-19): a moment later she says to herself that he never leaves without a word, and
   * this must be what he left her (dialogue 'map.words', both sentences in one box). Every time (first only once; "make it play every time
   * the map is put down"), though not again while her words from the last time are still on screen or waiting.
   */
  private afterMap(): void {
    if (this.mapLineDue !== null || (this.mapLinesDone && !this.mapLinesDone())) return;
    this.mapLineDue = CHAPTER1.mapLineDelay;
  }

  /** By the rune stone table: the map on it, full screen. */
  private lookAtMap(): boolean {
    const g = this.game;
    const paper = g.arena.forest?.runePaper;
    const player = g.player;
    if (!paper || !player || !player.alive || !paper.inReach(player.pos.x, player.pos.z)) return false;
    g.storyUi.openMap(RUNE_MAP.image, RUNE_MAP.back);
    paper.markRead();
    everyday.add('map');
    return true;
  }

  /** Carrying what an altar waits for, at that altar (the Molten Stones at the fire altar, the Green Leaf at the water altar): she sets it on it, and it wakes. */
  private setOnAltar(): boolean {
    const g = this.game;
    const forest = g.arena.forest;
    const player = g.player;
    const altar = forest && player ? forest.altarWaiting(player.pos.x, player.pos.z) : null;
    if (!forest || !player || !altar) return false;
    return player.pickUp(altar.x, altar.z, () => {
      const top = forest.wakeAltar(altar.id);
      if (!top) return;
      if (altar.id === 'fire') {
        // a flame burns on the stones (the fire route's own flame)
        this.altarFlame?.dispose();
        this.altarFlame = g.castFx.routeFlame('fire', ALTARS.fire.flame);
        this.altarFlame.root.position.copy(top);
      }
      g.hud.toast(altar.id === 'fire' ? 'The fire altar wakes' : altar.id === 'water' ? 'The water altar wakes: its water flows' : 'The flower altar wakes: its flowers open', true);
      sfx.evolve();
    });
  }

  /** The shut treasure chest, when she stands within reach of it (CHEST.reach). */
  private chestInReach(): boolean {
    const c = this.game.arena.forest?.chestAt;
    const p = this.game.player;
    return !!c && !!p && !c.opened && Math.hypot(p.pos.x - c.x, p.pos.z - c.z) <= CHEST.reach;
  }

  /** The Star Tree's chest's aura (the treasure chest's), round it while it stands shut. */
  private lightStarChest(): void {
    const c = this.game.arena.forest?.starChest;
    if (!c) return;
    this.starChestAura?.dispose();
    this.starChestAura = this.game.castFx.chestAura(CHEST.aura, CHEST.light);
    this.starChestAura.root.position.set(c.at.x, c.at.y, c.at.z);
    this.starChestAura.root.rotation.y = c.at.yaw;
  }

  /**
   * A monster beaten (Game.onEnemyKilled). The Star Tree's guard (CHAPTER1.starChest.guard): its chest rises by the tree,
   * in its aura, and stays (saved); the guard will not come back.
   */
  onKilled(e: Enemy): void {
    const S = CHAPTER1.starChest;
    if (e.group !== S.guard || this.save.starChest !== 'none') return;
    this.save.starChest = 'shut';
    this.game.chapter.save();
    this.forest?.setStarChest('shut', true);
    this.lightStarChest();
    this.game.hud.toast('A chest rises from the ground beside the Star Tree', true);
    sfx.evolve();
    this.log('star tree guard beaten: its chest');
  }

  private starChestInReach(): boolean {
    const c = this.game.arena.forest?.starChest;
    const p = this.game.player;
    return !!c && !!p && c.group.visible && !c.at.opened && Math.hypot(p.pos.x - c.at.x, p.pos.z - c.at.z) <= CHEST.reach;
  }

  /** She opens the Star Tree's chest as the other: she bends, the lid swings up, the aura goes out; then its letter. */
  private openStarChest(): boolean {
    const forest = this.game.arena.forest;
    const player = this.game.player;
    const c = forest?.starChest;
    if (!this.starChestInReach() || !c || !player) return false;
    return player.pickUp(c.at.x, c.at.z, () => {
      if (!forest!.openStarChest()) return;
      this.starChestAura?.open();
      this.starChestAura = null;
      sfx.evolve();
      this.save.starChest = 'open';
      this.game.chapter.save();
      this.starLetterDue = CHAPTER1.starChest.letterAfter;
      this.log('star tree chest opened');
    });
  }

  /** She opens the treasure chest: she bends to it, its lid swings up and its aura goes out. */
  private openChest(): boolean {
    const forest = this.game.arena.forest;
    const player = this.game.player;
    if (!this.chestInReach() || !forest?.chestAt || !player) return false;
    // she bends to it (her pick-up clip, PICKUP); the lid goes up as her hand reaches it
    return player.pickUp(forest.chestAt.x, forest.chestAt.z, () => {
      if (!forest.openChest()) return;
      this.chestAura?.open();
      this.chestAura = null;
      sfx.evolve();
    });
  }

  /** Something to pick up is in reach (PICKUP): she picks it up. */
  private pickUp(): boolean {
    const g = this.game;
    const player = g.player;
    const item = (player && g.arena.forest?.pickableNear(player.pos.x, player.pos.z)) || null;
    if (!player || !item) return false;
    // (the First Ember not before its video: Story.update plays it once she is out of a fight)
    if (this.itemWaits(item.id)) return false;
    return player.pickUp(item.x, item.z, () => {
      item.take();
      // (each is shown on a screen of its own a moment later, in place of a "Picked up" toast)
      this.revealDue = { kind: item.id, in: PICKUP.items[item.id].reveal.delay };
    });
  }

  /** A hit breaks a rune channel. It is not a mistake. */
  onPlayerHurt(): void {
    this.puzzle.interrupt();
  }

  /**
   * Chapter 1 has no game over. Meshy gets back up: at the circle's south edge if she fell during
   * the puzzle or the boss, at the cabin otherwise. Puzzle progress and the Fire route are kept.
   */
  onPlayerDied(): void {
    const g = this.game;
    const player = g.player!;
    // a Thornmaw from the monsters list goes when she falls: she gets up by the cabin as from any fight
    if (this.boss.active && this.boss.test) this.boss.clear();
    const inCircle = Math.hypot(player.pos.x - R.x, player.pos.z - R.z) < R.clearRadius + 3;
    const at = this.boss.active ? CHAPTER1.respawn.arena : inCircle && this.puzzle.state !== 'Locked' ? CHAPTER1.respawn.rune : CHAPTER1.respawn.cabin;
    player.respawnAt(at.x, at.z, NORTH, CHAPTER1.respawn.invulnerability);
    g.rig.snapTo(player.pos);
    if (this.boss.active) {
      this.boss.restart();
      g.hud.toast('Meshyra gets back up — Thornmaw is at full strength again', true);
    } else {
      this.puzzle.onRespawn();
      // Whatever was chasing her lets go; roaming groups wake again when she comes back.
      for (const [id, st] of this.groups) {
        if (st.active) {
          g.enemies.clear(id);
          st.active = false;
          st.armed = true;
        }
      }
      g.hud.toast(at === CHAPTER1.respawn.rune ? 'Meshyra gets back up beside the circle' : 'Meshyra wakes by the cabin', true);
    }
    this.log('player respawned');
  }

  // ================================================================ per-frame

  update(dt: number, time: number): void {
    this.time += dt;
    const g = this.game;
    const player = g.player!;
    this.stepRoutines(dt);
    g.storyUi.update(dt);
    if (g.storyUi.letterTimedOut()) g.storyUi.continueLetter(true);
    if (this.revealDue && (this.revealDue.in -= dt) <= 0) {
      const R = PICKUP.items[this.revealDue.kind].reveal;
      g.storyUi.openReveal(this.revealDue.kind, R.title, R.lines, R.glow);
      this.revealLeast = R.least;
      this.revealDue = null;
    }
    // the Star Tree's chest's letter, a moment after it is opened
    if (this.starLetterDue !== null && (this.starLetterDue -= dt) <= 0) {
      this.starLetterDue = null;
      g.storyUi.showLetter(SECRET_LETTER);
    }
    if (this.mapLineDue !== null && (this.mapLineDue -= dt) <= 0) {
      this.mapLineDue = null;
      this.log('map put down: her words');
      this.mapLinesDone = this.say(['map.words']);
    }

    this.puzzle.update(dt, g.camera.quaternion);
    this.routes.update();
    if (this.boss.active && !this.cinematic) this.boss.update(dt, time);
    this.updateLights(dt);
    if (this.cinematic) {
      g.storyUi.setPrompt(null);
      g.hud.routeIntro(null);
      return;
    }

    this.updateGroups(player.pos);
    this.updatePickups(player.pos, time);
    // (Out of a fight she used to catch her breath, 3 HP a second with nothing hostile within 13 m; taken out on
    // 2026-12-20, "health regen is status is 0, but still increase health": her health now comes back only from her
    // Regen, healing skills, a dumpling, an evolution, or getting back up after she falls.)

    // The map put down by itself once she walks away from the table.
    const paper = g.arena.forest?.runePaper ?? null;
    if (g.storyUi.mapOpen && (!paper || !paper.inReach(player.pos.x, player.pos.z, 1.0))) g.storyUi.closeMap();
    // Interact prompt.
    const flame = this.routes.inReach(player.pos);
    const waits = g.arena.forest?.altarWaiting(player.pos.x, player.pos.z) ?? null;
    let pick = flame ? null : (g.arena.forest?.pickableNear(player.pos.x, player.pos.z) ?? null);
    // The First Ember's video, the first time she comes within reach of it: before its "Pick up" (which shows after).
    // Not in a fight: then the Ember waits (no "Pick up" either) until the fight is over.
    const C = CHAPTER1.pickupVideos.calm;
    this.fightFor = g.enemies.engaged(player.pos, C.range) ? C.after : Math.max(0, this.fightFor - dt);
    if (pick && this.itemWaits(pick.id)) {
      if (player.alive && this.fightFor <= 0 && !g.storyUi.videoOpen && pick.id in ITEM_VIDEO_SCENES) this.itemVideo(pick.id as keyof typeof ITEM_VIDEO_SCENES);
      pick = null;
    }
    g.storyUi.setPrompt(g.storyUi.mapOpen ? null : paper && !flame && paper.inReach(player.pos.x, player.pos.z) ? RUNE_MAP.prompt : flame ? `Take the ${PATHS[flame].name} flame — ${PATHS[flame].starter.name}` : this.chestInReach() || this.starChestInReach() ? 'Open the chest' : waits ? `Set the ${waits.thing} on the ${waits.id} altar` : pick ? `Pick up the ${PICKUP.items[pick.id].name}` : !g.storyUi.speaking && this.elderInReach() ? 'Talk to the Elder' : STORY.on && this.puzzle.stoneInReach(player.pos) ? 'Activate the rune stone' : null);
    // Walking up to a flame on the altar: a card about its route (the nearest flame's), until she takes one.
    g.hud.routeIntro(player.alive ? this.routes.near(player.pos) : null, flame !== null);
    // By an altar that is still asleep: what it waits for (until the prompt to set it down takes over).
    const altarHint = waits ? null : (g.arena.forest?.altarHint(player.pos.x, player.pos.z) ?? null);
    if (altarHint) {
      this.hintAnchor = null;
      this.altarHinting = true;
      g.storyUi.setHint(altarHint);
    } else if (this.altarHinting) {
      this.altarHinting = false;
      g.storyUi.setHint(null);
    }
    // The control hint goes once the player has walked away from where it appeared.
    if (this.hintAnchor && Math.hypot(player.pos.x - this.hintAnchor.x, player.pos.z - this.hintAnchor.z) > CHAPTER1.hintWalkAway) {
      this.hintAnchor = null;
      g.storyUi.setHint(null);
    }
    // First wave beaten (the paths' groups wait on it). (The corner of the flame-carved stone used to show under the
    // Burnt Tree's roots now; the tree and its stone were taken out on 2026-12-13.)
    if (this.firstWaveOut && !this.save.firstWaveCleared && g.enemies.countGroup('firstWave') === 0) {
      this.save.firstWaveCleared = true;
      this.groups.get('firstWave')!.done = true;
      g.chapter.save();
      this.log('first wave cleared');
    }
  }

  /** The opening's gold flash over the circle, and the ending's red light on the ridge. */
  private updateLights(dt: number): void {
    const beacon = this.forest?.rune.beacon;
    if (beacon) {
      beacon.visible = this.beaconT >= 0;
      if (this.beaconT >= 0) {
        this.beaconT += dt;
        // Two brief swells, then gone.
        let k = 0;
        for (const at of CHAPTER1.opening.flashAt) k = Math.max(k, 1 - Math.abs(this.beaconT - at) / 0.9);
        (beacon.material as THREE.SpriteMaterial).opacity = Math.max(0, k) * 0.75;
      }
    }
    const ridge = this.forest?.ridgeLight;
    if (ridge) {
      ridge.visible = this.ridgeT >= 0;
      if (this.ridgeT >= 0) {
        this.ridgeT += dt;
        (ridge.material as THREE.SpriteMaterial).opacity = Math.min(1, this.ridgeT / 2) * (0.8 + 0.2 * Math.sin(this.ridgeT * 5));
      }
    }
  }

  // ---------------------------------------------------------------- spawn points

  private spawnGroup(sp: SpawnPointDef): void {
    const forest = this.forest!;
    // who gathers here: the point's mix (each kind its own number), or just its one kind
    const parts = sp.mix ?? [{ kind: sp.kind, count: sp.count, countMax: sp.countMax }];
    const who: { kind: (typeof parts)[number]['kind']; hpMult?: number; scale?: number; elite?: boolean }[] = [];
    for (const m of parts) {
      const n = m.count + Math.floor(Math.random() * ((m.countMax ?? m.count) - m.count + 1));
      for (let i = 0; i < n; i++) who.push({ kind: m.kind, hpMult: ('hpMult' in m ? m.hpMult : undefined) ?? sp.hpMult, scale: ('scale' in m ? m.scale : undefined) ?? sp.scale, elite: 'elite' in m ? m.elite : undefined });
    }
    // (shuffled, so the kinds stand among each other round the point rather than side by side)
    for (let i = who.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [who[i], who[j]] = [who[j], who[i]];
    }
    const count = who.length;
    const ring = sp.ring ?? 1.3;
    for (let i = 0; i < count; i++) {
      let x = sp.x;
      let z = sp.z;
      for (let tries = 0; tries < 8; tries++) {
        const a = (i / count) * Math.PI * 2 + tries * 0.9;
        x = sp.x + Math.sin(a) * (ring + tries * 0.25);
        z = sp.z + Math.cos(a) * (ring + tries * 0.25);
        if (forest.isWalkable(x, z, -0.8)) break;
      }
      this.game.enemies.spawn(ENEMIES[who[i].kind], this.tmp.set(x, 0, z), { group: sp.id, hpMult: who[i].hpMult, scale: who[i].scale, elite: who[i].elite, level: sp.level, fadeIn: CHAPTER1.waves.fadeIn, aggro: sp.triggerRange !== undefined ? CHAPTER1.guardAggro : 0, home: sp.guard });
    }
    this.log(`spawn ${sp.id} ×${count} Lv ${sp.level ?? 1} (${who.map((w) => w.kind + (w.elite ? '*' : '')).join(', ')})`);
  }

  /**
   * Roaming groups wake when the player comes within their trigger range, and only reset once the
   * player has gone well away. None wake while the player stands near a clue site: reading an
   * inscription and listening to a memory get a quiet window.
   */
  private updateGroups(pos: THREE.Vector3): void {
    // (with the story off there are no scenes to keep quiet for)
    const quiet =
      !STORY.on
        ? false
        : this.puzzle.state !== 'Locked' && Math.hypot(pos.x - R.x, pos.z - R.z) < R.clearRadius + 3
          ? true
          : CHAPTER1.landmarks.some((l) => l.kind === 'clue' && Math.hypot(pos.x - l.x, pos.z - l.z) < CHAPTER1.quietRange);
    for (const sp of CHAPTER1.spawnPoints) {
      const st = this.groups.get(sp.id);
      if (!st || sp.triggerRange === undefined) continue;
      // (the Star Tree's guard, once beaten, does not come back: its chest stands there now)
      if (sp.id === CHAPTER1.starChest.guard && this.save.starChest !== 'none') continue;
      const d = Math.hypot(pos.x - sp.x, pos.z - sp.z);
      if (sp.once) {
        if (!st.done && d < sp.triggerRange) {
          st.done = true;
          this.spawnGroup(sp);
        }
        continue;
      }
      if (!st.active) {
        if (st.armed && d < sp.triggerRange && !quiet && (sp.after !== 'firstWave' || !STORY.on || this.save.firstWaveCleared)) {
          st.active = true;
          st.armed = false;
          this.spawnGroup(sp);
        }
      } else if (d > (sp.resetRange ?? 30)) {
        this.game.enemies.clear(sp.id);
        st.active = false;
        st.armed = true;
      }
    }
  }

  // ---------------------------------------------------------------- diary fragments, the shard, the cracked wall

  private updatePickups(pos: THREE.Vector3, time: number): void {
    const g = this.game;
    for (const d of CHAPTER1.diaries) {
      if (!STORY.on || this.save.diaries[d.n - 1]) continue;
      if (Math.hypot(pos.x - d.x, pos.z - d.z) < CHAPTER1.diaryPickupRadius && Math.abs(pos.y + 0.9 - (terrainHeight(d.x, d.z) + d.y)) < 1.6) {
        this.save.diaries[d.n - 1] = true;
        g.chapter.save();
        this.forest!.setDiaryVisible(d.n, false);
        sfx.pick();
        // One small line and the count. It never interrupts play.
        g.hud.toast(`📜 Diary fragment — ${g.chapter.diariesFound}/${CHAPTER1.diaryCount}`);
        this.log(`diary ${d.n}`);
      }
    }
    if (this.shard) {
      this.shard.rotation.y = time * 1.6;
      this.shard.position.y = terrainHeight(A.x, A.z) + 1.2 + Math.sin(time * 2.4) * 0.15;
      if (Math.hypot(pos.x - this.shard.position.x, pos.z - this.shard.position.z) < CHAPTER1.shard.pickupRadius) this.takeShard();
    }
  }

  /** The old stone wall cracks a little more with each basic bolt and gives way on the third. */
  private armWall(hits: number): void {
    const L = landmark('crackedWall');
    let left = hits;
    const target = {
      x: L.x,
      z: L.z,
      radius: 1.1,
      range: 9,
      alive: true,
      onHit: () => {
        left--;
        this.forest!.setWall(left);
        this.game.rig.addShake(0.12);
        this.log(`cracked wall hit — ${left} left`);
        if (left > 0) return;
        target.alive = false;
        this.save.wallBroken = true;
        this.game.chapter.save();
        this.game.combat.burst(this.tmp.set(L.x, 0.6, L.z), 0xb9b4a6, 22, 7);
        sfx.shockwave();
        this.game.hud.toast('The old wall gives way');
      },
    };
    this.game.combat.attackables.push(target);
  }

  // ================================================================ what the HUD asks

  /**
   * Where the minimap's edge arrow points: the rune circle from the third clue until the seal is open,
   * then Thornmaw's ring until it is beaten. Neither is ever drawn as an icon.
   */
  get arrowTarget(): { x: number; z: number } | null {
    if (!STORY.on || !this.game.chapter.allClues || this.save.bossDefeated) return null;
    if (this.puzzle.state !== 'Solved') return R;
    return this.game.chapter.played('guardian') ? A : null;
  }

  /** After the third mistake, clue sites not yet found are marked on the minimap. */
  get markClues(): boolean {
    return STORY.on && this.save.mistakes >= 3 && this.puzzle.state !== 'Solved';
  }

  played(scene: SceneId): boolean {
    return this.game.chapter.played(scene);
  }
}

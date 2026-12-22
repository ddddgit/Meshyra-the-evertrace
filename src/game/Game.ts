import * as THREE from 'three';
import { Arena } from './Arena';
import { terrainHeight } from './Forest';
import { CameraRig } from './CameraRig';
import { ValleyMap } from './Valley';
import { Chapter1 } from './Chapter1';
import { Combat } from './Combat';
import { RouteSkills } from './RouteSkills';
import {
  BODY_TEST,
  MONSTER_SKILLS,
  SANDBOX_ROWS,
  MESHY,
  FOOTWORK, BOSS, CAMERA, CHAPTER1, CHAPTER2, DASH, HORIZON, EVOLUTION, TORRENT_BEAM, PACE, SKILL_TEST, MONSTER_TEST, ENEMIES, DUMPLING, UPGRADES, GRASS, LEVEL_UP, LOOK, MOVES, SPAWN, TIMED_BOSS_FREE_MODE, ULTIMATE, HEROINE, CAST_TEST, PATHS, STEP_SOUND, castClips, zoneIndexAt, type CreatureId, type GameMode, type HeroineKey, type PathId, type RouteId } from './data';
import { Enemies, type Enemy } from './Enemies';
import { Endless } from './Endless';
import { Input } from './Input';
import { MODEL_MANIFEST, activeHeroine, createCreature, preloadHeroines, useHeroine, type CreatureModel, type ModelReport } from './models';
import { Pickups } from './Pickups';
import { PixelFx } from './PixelFx';
import { Player } from './Player';
import { Story } from './Story';
import { Triggers } from './Triggers';
import { duckMapSound, grassStep, setMapMusic, setMapSound, setTitleMusic, sfx, unlockAudio } from './audio';
import { endlessBest, savedEndlessRoute, savedRoute, saveEndlessBest, saveEndlessRoute, saveHeroine, saveRoute } from './settings';
import { onSettings, settings as playerSettings } from './settings';
import { updateSeeThrough } from './sceneUtil';
import { BuildPanel } from '../ui/BuildPanel';
import { Hud, monsterSkillRows } from '../ui/Hud';
import { LevelTags } from '../ui/LevelTags';
import { LevelUp, type Choice } from '../ui/LevelUp';
import { Menus } from '../ui/Menus';
import { TITLE_CARD } from '../ui/Intro';
import { EFFECT_LABELS, ElementalCasting, type ElementName } from '../vfx/elemental/index.js';
import { keepScreenLookIn } from './hdrLook';
import { StoryUi } from '../ui/StoryUi';
import { everyday } from './everyday';

/**
 * menu     start screen, Meshy on show
 * playing  live play — pointer locked (or waiting for a click to lock); cutscenes run inside this state
 * paused   Esc pause overlay, mouse free
 * levelup  card screen, mouse released on purpose
 * build    "View my build" panel, mouse released on purpose
 * over     game over screen (free mode only — Chapter 1 has no game over)
 * results  chapter results screen, mouse released on purpose
 */
export type GameState = 'menu' | 'playing' | 'paused' | 'levelup' | 'build' | 'over' | 'results';

const ORIGIN = new THREE.Vector3();

/** How long the game waits for a lock request to land before showing the "click to lock" prompt. */
const LOCK_PROMPT_GRACE_MS = 350;

/** Test keys for the spell effects, in ELEMENTS order. Key 3 is not one of them: it is Fireball. */
const TEST_KEYS = ['Digit1', 'Digit2', 'BracketLeft', 'BracketRight', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'Semicolon', 'Quote', 'Comma', 'Period', 'Slash', 'Backslash', 'KeyJ'];

/**
 * Brightness of the elemental casting effects, 1 = as authored. It was 0.35 while the game drew straight to the
 * screen; since the game draws through the sandbox's own renderer (HDR, tone-mapped at the end) they are as
 * authored, as in the sandbox.
 */
const CAST_FX_GLOW = 1;

/** A story video played again from the album: skippable at once, out quickly (Game.rewatchVideo). */
const REWATCH_VIDEO = { skipAfter: 0.5, endFade: 0.8, skipFade: 0.4, lift: 0.6 };

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly rig: CameraRig;
  readonly arena: Arena;
  readonly input: Input;
  readonly menus: Menus;
  readonly hud: Hud;
  /** The "Lv" tags over the monsters. */
  private readonly levelTags: LevelTags;
  readonly storyUi: StoryUi;
  readonly levelUp: LevelUp;
  readonly buildPanel: BuildPanel;
  readonly enemies: Enemies;
  /** Endless mode's spawner: the monster level, and who comes (Endless.ts). */
  readonly endless: Endless;
  readonly combat: Combat;
  /** Chapter 1: the skills of her route, their levels, cooldowns and casts (RouteSkills). */
  readonly routeSkills = new RouteSkills(this);
  readonly pickups: Pickups;
  readonly pixelFx: PixelFx;
  /** The elemental casting effects (Storm Lance, Cinder Fall, Frost Lance, …) that show Meshy's spells. */
  readonly castFx: ElementalCasting;
  private readonly bufferSize = new THREE.Vector2();
  /** `?directRender`: draw straight to the screen as before the sandbox's renderer came in (to compare the forest). */
  private readonly directRender = new URLSearchParams(location.search).has('directRender');
  /** Materials already looked at by hdrLook's keepScreenLookIn. */
  private readonly screenLookSeen = new WeakSet<THREE.Material>();
  /**
   * Chapter 1 is the story; 'endless' is the title screen's Endless (the open arena, monsters that level up with her).
   * 'survival' is the old timed arena, reachable only when TIMED_BOSS_FREE_MODE is on.
   */
  mode: GameMode = 'chapter1';
  readonly chapter = new Chapter1();
  readonly triggers = new Triggers();
  readonly story: Story;

  state: GameState = 'menu';
  player: Player | null = null;
  readonly selected: CreatureId = 'meshy';

  /** Run clock (seconds of simulated play). */
  elapsed = 0;
  /** Animation clock — advances only while the simulation runs. */
  simTime = 0;
  kills = 0;

  /** Levels reached but not yet chosen (several can stack up). */
  private readonly levelQueue: number[] = [];
  /** Seconds before the next level-up screen may open (lets an evolution play out). */
  private levelUpDelay = 0;
  private buildReturn: 'playing' | 'levelup' = 'playing';

  private showcase: CreatureModel | null = null;
  private modelsReady = false;
  private lastFrame = performance.now();
  private unlockedSince = 0;
  private lockRefused = false;
  private readonly moveVec = new THREE.Vector3();
  private readonly sideVec = new THREE.Vector3();
  /** Chapter 2's map, built the first time the chapter is opened. */
  valley: ValleyMap | null = null;
  private valleyLoading = false;
  /** Which map the next run starts on when it is not the menu's own choice (Chapter 2 is started by its own button). */
  private nextMode: GameMode | null = null;
  /** The route picked under New Game (remembered; Chapter 1 plays the same for each route so far). */
  route: RouteId | null = (savedRoute() as RouteId | null) ?? null;
  /** The route Endless runs on: its skills are hers to learn there (remembered apart from the story's). */
  endlessRoute: RouteId = 'fire';
  /**
   * The element Endless is played with (since 2026-12-17): one of Chapter 1's five routes (PATHS), picked on the
   * title screen's Endless page. Its starting skill is her attack there, its skills come on level-up and its
   * Ultimate is hers, as in Chapter 1 after a flame is taken. Remembered in this browser.
   */
  endlessPath: PathId = ((): PathId => {
    const saved = savedEndlessRoute();
    return saved && saved in PATHS ? (saved as PathId) : 'fire';
  })();
  /** Seconds the chapter's opening waits before it starts: the title card after Begin covers them (Story). */
  openingHold = 0;
  /** Shift switches this: false walks, true runs. It carries over from one run of the game to the next. */
  private running = false;
  /** Strolling (PACE.strollKeys): a slow walk, until the key is pressed again or she is set running. */
  private strolling = false;
  private readonly seeTarget = new THREE.Vector3();
  private readonly errorBox: HTMLElement;
  private errorShown = false;

  constructor(root: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Filmic tone mapping: bright sunlit grass rolls off softly instead of clipping to white.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = LOOK.exposure;
    this.renderer.domElement.className = 'game';
    this.renderer.domElement.tabIndex = -1;
    root.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, window.innerWidth / window.innerHeight, 0.1, 260);
    this.rig = new CameraRig(this.camera);
    this.pixelFx = new PixelFx(root, this.camera);
    this.castFx = new ElementalCasting(this.scene, this.camera, {
      shake: (amount) => this.rig.addShake(amount),
      ground: (x, z) => this.groundAt(x, z),
      // (the sandbox's self casts, Water Shield, go where she goes)
      character: () => {
        const p = this.player;
        return p ? { position: p.pos, handPoint: (out: THREE.Vector3) => (p.model.handPosition(out), true) } : null;
      },
    });
    // The effects were tuned for a dark studio floor with bloom; in the forest's daylight they need far less glow.
    this.castFx.setGlow(CAST_FX_GLOW);
    // the sandbox's sounds follow the Settings panel: its volume, and off with sound effects off
    const soundLevel = () => this.castFx.setSoundLevel(playerSettings.sfx ? playerSettings.volume / 100 : 0);
    soundLevel();
    onSettings(soundLevel);
    // The whole picture is drawn through the casting sandbox's renderer, so its effects come over unchanged
    // (src/vfx/elemental/index.js); the game's own screen-ready shaders are converted for it (hdrLook.ts).
    this.castFx.attachRenderer(this.renderer, () => this.arena.forest?.lowGrowth ?? []);
    this.arena = new Arena(this.scene);
    this.input = new Input(this.renderer.domElement);
    this.enemies = new Enemies(this);
    this.endless = new Endless(this);
    this.combat = new Combat(this);
    this.pickups = new Pickups(this);

    this.levelTags = new LevelTags(root);
    this.hud = new Hud(root, this, {
      onUltimate: () => this.tryUltimate(),
      onResetCamera: () => this.resetCamera(),
    });
    this.storyUi = new StoryUi(root);
    this.story = new Story(this);
    this.levelUp = new LevelUp(root, this, {
      onPick: (c) => this.onPickChoice(c),
      onSkip: () => this.onSkipLevel(),
      onViewBuild: () => this.openBuild(),
      onToast: (m) => this.hud.toast(m),
      onSound: (k) => (k === 'refresh' ? sfx.refresh() : sfx.banish()),
    });
    this.buildPanel = new BuildPanel(root, this, () => this.closeBuild(true));
    this.menus = new Menus(root, this.chapter, {
      onStart: () => {
        this.nextMode = null;
        this.startRun();
      },
      onBegin: (route) => {
        this.nextMode = null;
        this.route = route;
        saveRoute(route);
        // (the chapter card is still fading into the game: the opening waits for it)
        this.openingHold = TITLE_CARD.fadeOut;
        this.chapter.restart();
        this.startRun();
      },
      onEndless: (path) => {
        this.nextMode = 'endless';
        this.endlessPath = path;
        saveEndlessRoute(path);
        this.startRun();
      },
      onPrepare: () => this.arena.prepareForest(),
      onChapter2: () => void this.startChapter2(),
      onResume: () => this.resume(true),
      onRestart: () => this.startRun(),
      onToMenu: () => this.toMenu(),
      onLockClick: () => this.input.requestLock(),
      onMode: (mode) => (this.mode = mode),
      onRewatch: (done) => this.storyUi.playMemory(true, done),
      onRewatchVideo: (src, done) => this.rewatchVideo(src, done),
      onSound: () => sfx.select(),
      onHeroine: (key) => void this.switchHeroine(key),
    });
    this.menus.setHeroine(activeHeroine());

    this.errorBox = document.createElement('div');
    this.errorBox.id = 'errorBox';
    this.errorBox.className = 'hidden';
    root.appendChild(this.errorBox);

    this.input.handlers = {
      onKeyDown: (code, repeat) => this.onKey(code, repeat),
      onEscape: () => this.onEscape(),
      onLockChange: (locked, intentional) => this.onLockChange(locked, intentional),
      onLockError: (withClick) => this.onLockError(withClick),
    };
    this.renderer.domElement.addEventListener('mousedown', () => {
      if (this.state === 'playing' && !this.input.locked) this.input.requestLock();
    });
    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('pointerdown', unlockAudio, { capture: true });
    window.addEventListener('keydown', unlockAudio, { capture: true });

    // (an Everyday memory found while playing, src/game/everyday.ts: the album's note says so)
    everyday.onFound = (d) => this.menus.announceMemory(d);

    this.menus.setLoading(true);
    this.showMeshy();
    // the title theme, from the first click or key (browsers allow sound only then)
    setTitleMusic(true);
    if (import.meta.env.DEV) {
      const w = window as unknown as { __magicMeshy: Game; __wildbond: Game };
      w.__magicMeshy = w.__wildbond = this;
    }
  }

  start(): void {
    this.lastFrame = performance.now();
    this.renderer.setAnimationLoop(() => this.loop());
  }

  /** Called once the GLB pass finishes (or finds nothing): enables Start and rebuilds the start-screen Meshy. */
  onModelsLoaded(report: ModelReport): void {
    this.modelsReady = true;
    this.menus.setLoading(false);
    const meshy = MODEL_MANIFEST.meshy.url.split('/').pop();
    this.menus.setModelNote(
      report.loaded.includes('meshy')
        ? `Meshyra is loaded from public/assets/${meshy}.`
        : `public/assets/${meshy} was not found — playing with the placeholder Meshyra. Put the file there and refresh.`,
    );
    if (this.state === 'menu') this.showMeshy();
    this.menus.setHeroine(activeHeroine());
    // the other heroine on offer, in the background, so switching to her is instant
    preloadHeroines();
  }

  /**
   * Play as another heroine (Settings or the pause screen), remembered for later visits. In a run her body is
   * swapped where she stands, with her level, skills and evolution kept; on the title screen the next run uses her.
   */
  private async switchHeroine(key: HeroineKey): Promise<void> {
    if (key === activeHeroine() || this.heroineLoading) return;
    this.heroineLoading = key;
    this.menus.setHeroine(activeHeroine(), key);
    const ok = await useHeroine(key);
    this.heroineLoading = null;
    if (ok) {
      saveHeroine(key);
      if (this.player) this.player.swapModel(this.scene);
      if (this.state === 'menu') this.showMeshy();
    } else {
      this.hud.toast(`${HEROINE.choices.find((c) => c.key === key)?.name ?? key} could not be loaded — staying as she is.`);
    }
    this.menus.setHeroine(activeHeroine());
  }
  /** The heroine whose file is still loading after a switch, if any. */
  private heroineLoading: HeroineKey | null = null;

  get wave(): number {
    return 1 + Math.floor(this.elapsed / SPAWN.waveLength);
  }

  /**
   * Is this cultivation route unlocked for Meshy right now? In the story only Fire can be, and only through the story;
   * in Endless the route picked for the run is.
   */
  /**
   * Chapter 1's route (PATHS): the flame she took on the courtyard altar, which gives her starting skill. Null
   * before she takes one, and outside Chapter 1 (Endless keeps its own routes).
   */
  get path(): PathId | null {
    if (this.mode === 'endless') return this.endlessPath;
    return this.mode === 'chapter1' ? (this.chapter.data.path ?? null) : null;
  }

  /**
   * Her skills come from one of the five routes (PATHS): Chapter 1, and Endless. The old kit (Fire Bolt, Fireball on
   * 3, Torrent Beam on 4, the level-up moves) is then not hers.
   */
  get pathKit(): boolean {
    return this.mode === 'chapter1' || this.mode === 'endless';
  }

  routeUnlocked(route: RouteId): boolean {
    // (Endless is played with one of the five routes now: none of the old three is "unlocked" there)
    if (this.mode === 'endless') return false;
    return this.mode === 'chapter1' && this.chapter.routeUnlocked(route);
  }

  get fireUnlocked(): boolean {
    return this.routeUnlocked('fire');
  }

  private get inChapter(): boolean {
    return this.mode === 'chapter1';
  }

  /** On the forest map: Chapter 1, and Endless (which is played there with the story off). */
  get onForest(): boolean {
    return this.mode === 'chapter1' || this.mode === 'endless';
  }

  /** A cutscene has the controls. */
  private get cinematic(): boolean {
    return this.inChapter && this.story.cinematic;
  }

  // ================================================================ run lifecycle

  private showMeshy(): void {
    if (this.showcase) this.showcase.dispose();
    this.showcase = createCreature(this.selected, 0);
    this.scene.add(this.showcase.root);
  }

  /** Start / Continue / Play Again — always a click, so the pointer lock request is made inside the gesture. */
  startRun(): void {
    if (!this.modelsReady) return;
    this.input.requestLock();
    this.input.clear();
    this.blurFocus();
    this.clearRun();
    setTitleMusic(false);
    this.mode = this.nextMode ?? (TIMED_BOSS_FREE_MODE ? this.menus.selectedMode : 'chapter1');
    const story = this.inChapter;
    const forest = this.onForest;
    const valley = this.mode === 'chapter2' ? this.valley : null;
    this.arena.setLayout(this.mode);
    this.arena.valleySun = valley ? valley.sunDir : null;
    if (this.valley) this.valley.group.visible = !!valley;
    // The valley is kilometres deep; the forest and the arena are not.
    this.camera.near = valley ? CHAPTER2.cameraNear : 0.1;
    this.camera.far = valley ? CHAPTER2.cameraFar : forest ? HORIZON.cameraFar : 260;
    this.camera.updateProjectionMatrix();
    if (this.showcase) {
      this.showcase.dispose();
      this.showcase = null;
    }
    const player = (this.player = new Player(this.selected, this.scene));
    this.castSequence = false;
    this.castPlaying = -1;
    this.hud.setCastTest(this.castWhole, -1, false);
    // Fireball is hers from the first step: level 1, thrown with key 3. (Not in Chapter 1: there she starts with no
    // attack and takes her route's flame on the courtyard altar, RouteChoice.)
    if (!this.pathKit) {
      player.moves.fireball = 1;
      this.combat.onMoveLearned('fireball');
    }
    this.pixelFx.element = player.def.type;
    this.pixelFx.setBullet(player.def);
    this.elapsed = 0;
    this.simTime = 0;
    this.kills = 0;
    this.levelQueue.length = 0;
    this.levelUpDelay = 0;
    this.levelUp.resetRun();
    this.buildPanel.close();
    this.triggers.clear();
    this.rig.reset();
    this.menus.hideAll();
    this.hud.startRun(player.def);
    this.hud.show();
    this.setState('playing');
    // Chapter 1 sets its rainbow dumplings out afresh each run.
    // (the kinds of the collection in turn)
    if (story) DUMPLING.spots.forEach(([x, z], i) => this.pickups.spawnDumpling(x, z, i % DUMPLING.kinds.length));
    this.rig.blockers = forest ? this.arena.forest!.cameraBlockers : [];
    this.rig.ground = forest ? terrainHeight : valley ? (x, z) => valley.ground(x, z) : null;
    if (story) {
      this.story.begin();
    } else if (valley) {
      // Chapter 2 is the place only, so far: she stands at the head of the valley and nothing comes for her.
      player.world = valley;
      player.respawnAt(valley.start.x, valley.start.z, valley.facing, 0);
      this.rig.yaw = valley.facing + Math.PI;
      this.hud.toast(`${CHAPTER2.title} — walk down to the tarn and the village`);
    } else if (this.mode === 'endless') {
      // her element's flame on her hand, and its starting skill in her first slot (as after taking a flame)
      this.story.routes.begin(this.endlessPath);
      this.hud.renderSkillBar();
      this.endless.begin();
      this.hud.toast('Endless — the monsters level up as she does. Collect 💎 to grow stronger', true);
    } else {
      this.enemies.spawnInitial();
      this.hud.toast(`Survive! Thornmaw arrives in ${BOSS.interval}s — collect 💎 to level up`);
    }
    this.rig.snapTo(player.pos);
  }

  /**
   * The map's sounds and music, as the state wants them: the sounds in play only; the music on through a pause and a
   * level-up, stopping with the run; both quiet under the opening video (which has its own).
   */
  syncMapAudio(): void {
    const next = this.state;
    const video = this.storyUi.videoOpen;
    setMapSound(next === 'playing' && this.onForest && !video);
    setMapMusic(next !== 'menu' && next !== 'over' && next !== 'results' && this.onForest && !video);
  }

  /**
   * A story video played again from the Evertrace Album (src/ui/Album.ts), over the title screen or the chapter's
   * results: full screen as in play, the title theme quiet under it; E, Esc or a click skips it (half a second in).
   */
  private rewatchVideo(src: string, done: () => void): void {
    const theme = this.state === 'menu';
    if (theme) setTitleMusic(false);
    this.storyUi.playVideo(src, REWATCH_VIDEO, () => {
      if (theme && this.state === 'menu') setTitleMusic(true);
      done();
    });
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.storyUi.holdVideo(true);
    this.setState('paused');
    this.input.releaseLock();
    this.input.clear();
    this.menus.hideLockPrompt();
    this.menus.showPause();
    sfx.pause();
  }

  /** `fromClick` = a real click, which may take the lock. Esc is not a user activation for pointer lock. */
  resume(fromClick: boolean): void {
    if (this.state !== 'paused') return;
    if (fromClick) this.input.requestLock();
    this.blurFocus();
    this.menus.hidePause();
    this.storyUi.holdVideo(false);
    this.setState('playing');
    sfx.resume();
  }

  /** Free mode only. In Chapter 1 Meshy gets back up instead (Story.onPlayerDied). */
  gameOver(): void {
    if (!this.player || this.state === 'over') return;
    this.setState('over');
    this.input.releaseLock();
    this.input.clear();
    this.menus.hideLockPrompt();
    this.levelUp.close();
    this.buildPanel.close();
    sfx.gameOver();
    if (this.mode === 'endless') {
      everyday.endlessRun(this.elapsed, this.kills);
      // Endless keeps its best run (the longest) in this browser.
      const run = { seconds: Math.floor(this.elapsed), level: this.player.level, monsterLevel: this.endless.level, kills: this.kills };
      const best = endlessBest();
      const isBest = !best || run.seconds > best.seconds;
      if (isBest) saveEndlessBest(run);
      this.menus.showGameOver({
        time: formatTime(this.elapsed),
        level: this.player.level,
        kills: this.kills,
        wave: this.endless.level,
        waveLabel: 'Monster Lv',
        note: isBest || !best ? 'Her best run yet.' : `Best: ${formatTime(best.seconds)}, Lv ${best.level}, ${best.kills} defeated.`,
      });
      return;
    }
    this.menus.showGameOver({
      time: formatTime(this.elapsed),
      level: this.player.level,
      kills: this.kills,
      wave: this.wave,
    });
  }

  /** Chapter results: complete, route slot 1 lit, Fire route unlocked, diary fragments found. */
  showResults(): void {
    this.setState('results');
    this.input.releaseLock();
    this.input.clear();
    this.menus.hideLockPrompt();
    this.levelUp.close();
    this.buildPanel.close();
    this.hud.hide();
    this.storyUi.fade(null);
    sfx.evolve();
    this.menus.showResults(formatTime(this.elapsed));
  }

  toMenu(): void {
    this.setState('menu');
    this.input.releaseLock();
    this.story.end();
    this.clearRun();
    if (this.valley) this.valley.group.visible = false;
    this.camera.near = 0.1;
    this.camera.far = 260;
    this.camera.updateProjectionMatrix();
    this.arena.setLayout('survival');
    this.levelUp.close();
    this.buildPanel.close();
    this.hud.hide();
    this.menus.hideAll();
    this.menus.showStart();
    this.showMeshy();
    this.openingHold = 0;
    setTitleMusic(true);
  }

  private setState(next: GameState): void {
    this.state = next;
    this.syncMapAudio();
    document.body.classList.toggle('playing', next === 'playing');
    // The forest's muted grade is applied to the 3D picture only (styles.css); the HUD keeps its own colours.
    document.body.classList.toggle('forest', next !== 'menu' && this.onForest);
    if (next === 'playing') {
      this.unlockedSince = performance.now();
      this.lockRefused = false;
    }
  }

  private clearRun(): void {
    this.pixelFx.clear();
    this.castFx.clear();
    // (the flame on her hand: Chapter 1 lights it again as it begins, Endless too)
    this.story.routes.end();
    this.story.boss.clear();
    this.enemies.reset();
    this.endless.reset();
    this.combat.reset();
    this.pickups.reset();
    this.triggers.clear();
    if (this.player) {
      this.player.dispose();
      this.player = null;
    }
  }

  private blurFocus(): void {
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  // ================================================================ level-up flow

  private gainXp(amount: number): void {
    const player = this.player!;
    const before = player.basicLevel;
    const levels = player.addXp(amount);
    if (!levels.length) return;
    everyday.best('level', player.level);
    for (const level of levels) {
      this.levelQueue.push(level);
      if (EVOLUTION.levels.includes(level)) this.evolve();
    }
    sfx.levelUp();
    if (player.basicLevel > before) this.hud.toast(`${player.def.basic.icon} ${player.def.basic.name} powered up to Lv.${player.basicLevel}!`);
    // The Plasma Bolt slot unlocks at Lv.4 — refresh its lock icon.
    this.hud.renderSkillBar();
  }

  /** Evolve at Lv.6 and Lv.11: a stat boost and a stronger presence — then the cards still open. */
  private evolve(): void {
    const player = this.player!;
    const stage = player.evolve();
    everyday.mark(`evolve.${stage}`);
    this.hud.setEvolution(stage);
    this.hud.toast(stage === 1 ? "✨ EVOLUTION! Meshyra's magic deepens" : '🌟 FINAL EVOLUTION! Her magic is at full flow', true);
    this.combat.ring(player.pos, 6, 0xffd166, 0.6);
    this.pixelFx.spawn('evolve', player.pos, { follow: player.pos });
    this.rig.addShake(0.25);
    sfx.evolve();
    // Let the evolution play out on screen before the cards cover it.
    this.levelUpDelay = EVOLUTION.cardDelay;
  }

  /** Opens the card screen if levels are waiting. Releases the pointer on purpose. Never over a cutscene or a rune channel. */
  private maybeOpenLevelUp(): void {
    if (!this.levelQueue.length || this.levelUpDelay > 0 || this.state !== 'playing') return;
    if (this.cinematic || (this.inChapter && this.story.puzzle.channelling)) return;
    this.setState('levelup');
    this.input.releaseLock();
    this.input.clear();
    this.menus.hideLockPrompt();
    this.levelUp.open(this.levelQueue[0]);
  }

  private onPickChoice(c: Choice): void {
    const player = this.player!;
    if (c.kind === 'move') {
      const was = player.moves[c.id];
      player.moves[c.id]++;
      if (player.moves[c.id] >= MOVES[c.id].maxLevel) everyday.mark('skillMax');
      this.combat.onMoveLearned(c.id);
      this.hud.toast(was ? `✦ ${MOVES[c.id].name} Lv.${player.moves[c.id]}` : `✦ New skill in your bar: ${MOVES[c.id].name}`);
    } else if (c.kind === 'route') {
      this.hud.toast(this.routeSkills.learn(c.offer));
      if (player.routeSkills.some((s) => s.level >= 3)) everyday.mark('skillMax');
    } else {
      player.applyUpgrade(c.id);
    }
    sfx.pick();
    this.hud.renderSkillBar();
    this.levelQueue.shift();
    this.advanceLevelUps();
  }

  private onSkipLevel(): void {
    this.levelQueue.shift();
    this.hud.toast(`⏩ Skipped — +${LEVEL_UP.skipXp} bonus XP`);
    this.gainXp(LEVEL_UP.skipXp);
    this.advanceLevelUps();
  }

  /** Next queued level stays on the card screen; otherwise back to play and re-lock. */
  private advanceLevelUps(): void {
    if (this.levelQueue.length && this.levelUpDelay <= 0) {
      this.levelUp.open(this.levelQueue[0]);
      return;
    }
    this.levelUp.close();
    this.blurFocus();
    this.setState('playing');
    this.input.requestLock();
  }

  // ================================================================ build panel

  private openBuild(): void {
    if (this.state !== 'playing' && this.state !== 'levelup') return;
    this.buildReturn = this.state;
    this.setState('build');
    if (this.buildReturn === 'playing') {
      this.input.releaseLock();
      this.input.clear();
      this.menus.hideLockPrompt();
    }
    this.buildPanel.open();
  }

  /** `gesture` = Back click or Tab key (may re-lock); Esc is not a gesture for pointer lock. */
  private closeBuild(gesture: boolean): void {
    if (this.state !== 'build') return;
    this.buildPanel.close();
    this.blurFocus();
    this.setState(this.buildReturn);
    if (this.buildReturn === 'playing' && gesture) this.input.requestLock();
  }

  // ================================================================ actions

  private tryUltimate(): void {
    if (this.state !== 'playing' || !this.input.locked || this.cinematic) return;
    if (this.combat.ultimate()) everyday.add('ults');
  }

  private resetCamera(): void {
    if (this.state !== 'playing' || this.cinematic) return;
    this.rig.reset();
    this.hud.toast('🎥 View reset');
  }

  // ================================================================ gameplay events

  onEnemyKilled(e: Enemy): void {
    const player = this.player!;
    // (the Everyday memories: kills, kinds, elites, and a boss beaten without losing health)
    everyday.killed(e);
    if (e.scripted) {
      // Chapter 1's Thornmaw is beaten, not killed: it settles back into the thorn ring.
      this.story.guardianDown();
      return;
    }
    // (the story's own: the Star Tree's guard leaves its chest)
    if (this.inChapter) this.story.onKilled(e);
    const at = e.pos.clone();
    this.kills++;
    this.pickups.registerKill();
    player.chargeUlt(ULTIMATE.perKill);
    if (e.isBoss) {
      player.ult = Math.min(100, player.ult + BOSS.ultBonus);
      this.rig.addShake(0.4);
      this.hud.toast('🏆 THORNMAW DOWN! Bonus XP + Ultimate charge', true);
      sfx.bossDown();
    } else sfx.kill();
    // Every monster dies the same way (DEATH): it comes apart from the outside in and fades away, and only when it is
    // quite gone do its gems pop out of where it was.
    this.enemies.dissolve(e, () => {
      if (e.isBoss) {
        for (let i = 0; i < BOSS.gemCount; i++) {
          this.pickups.spawnGem(at.x + (Math.random() - 0.5) * 4, at.z + (Math.random() - 0.5) * 4, BOSS.gemValue, at);
        }
        return;
      }
      if (e.splits) this.enemies.releaseSplits(e, at);
      const a = Math.random() * Math.PI * 2;
      this.pickups.spawnGem(at.x + Math.cos(a) * 0.7, at.z + Math.sin(a) * 0.7, e.xp, at);
    });
  }

  onBossSpawned(e: Enemy): void {
    this.pixelFx.spawn('bossSpawn', e.pos);
    sfx.boss();
    this.rig.addShake(0.3);
    this.hud.toast('⚠ BOSS — THORNMAW HAS ARRIVED', true);
  }

  /** A hit met Thornmaw's vine shell: fire cracks it, anything else bounces off. */
  onShellHit(e: Enemy): void {
    this.story.shellHit(e);
  }

  onShellBlocked(e: Enemy): void {
    this.story.shellBlocked(e);
  }

  onPlayerHurt(_amount: number): void {
    const player = this.player!;
    // (the Everyday memories: a fall, a close call, and the boss fights about her this spoils)
    everyday.hurt(this.bossesNear(player.pos), player.alive ? player.hp / player.maxHp : 0);
    this.rig.addShake(0.18);
    this.pixelFx.spawn('hurt', player.pos, { follow: player.pos });
    sfx.hurt();
    if (this.inChapter) {
      this.story.onPlayerHurt();
      if (!player.alive) this.story.onPlayerDied();
      return;
    }
    if (!player.alive) this.gameOver();
  }

  /**
   * Whose fight a hit or a fall spoils (src/game/everyday.ts): Thornmaw and Storm Lizards within 40 m, and the story's
   * Thornmaw while its fight is on, wherever she is.
   */
  private bossesNear(at: THREE.Vector3): object[] {
    const near: object[] = this.enemies.list.filter((e) => !e.dead && (e.isBoss || e.kind === 'spitter') && Math.hypot(e.pos.x - at.x, e.pos.z - at.z) < 40);
    const thornmaw = this.inChapter ? this.story.boss.enemy : null;
    if (thornmaw && !near.includes(thornmaw)) near.push(thornmaw);
    return near;
  }

  onGemCollected(value: number): void {
    everyday.add('gems');
    sfx.gem();
    this.gainXp(value);
  }

  /** One of the dumpling collection was touched: one buff at random, from the upgrades she can still take. */
  onDumplingTaken(kind = 0): void {
    const player = this.player;
    if (!player) return;
    everyday.add('dumplings');
    everyday.mark(`dumpling.${kind}`);
    const name = DUMPLING.kinds[kind]?.name ?? 'Dumpling';
    const open = UPGRADES.filter((u) => (player.passives.get(u.id) ?? 0) < u.maxStacks);
    sfx.pick();
    if (!open.length) {
      player.heal(25);
      this.hud.toast(`${name} — nothing more to learn: +25 HP`, true);
      return;
    }
    const got = open[Math.floor(Math.random() * open.length)];
    // (for DUMPLING.lasts seconds only, and said in a smaller note than before: 2026-12-20)
    player.applyTimedUpgrade(got.id, DUMPLING.lasts);
    this.hud.toast(`${name} — ${got.icon} ${got.name} for ${DUMPLING.lasts} s: ${got.desc}`, 'buff');
    this.hud.renderSkillBar();
  }

  // ================================================================ input events

  /** Keys that only work while the idle and footwork list (O) is open. True when the key was one of them. */
  private bodyTestKey(code: string): boolean {
    const player = this.player;
    if (!player) return false;
    const B = BODY_TEST;
    if (code === B.standKey) {
      player.model.preview(null);
      this.hud.setBodyTest(-1);
      this.hud.toast('Standing');
      return true;
    }
    const i = B.keys.indexOf(code.replace('Numpad', 'Digit'));
    const r = B.rows[i];
    if (!r) return false;
    let ok = false;
    if (r.kind === 'idle') ok = player.model.showIdle(r.clip);
    else if (r.kind === 'gait') ok = player.model.preview(r.gait as Parameters<typeof player.model.preview>[0]);
    else if (r.kind === 'turn') {
      player.model.preview(null);
      ok = player.testTurn(r.deg);
    } else {
      player.model.preview(null);
      ok = player.tryJump();
    }
    this.hud.setBodyTest(ok ? i : -1);
    this.hud.toast(ok ? `${r.name}${r.from ? ` — ${r.from}` : ''}` : `${r.name}: she cannot do that now (moving, or this heroine has no such clip)`);
    return true;
  }

  /** The sandbox skill list's effects and sounds have been asked for. */
  private sandboxLoaded = false;

  /**
   * Keys that only work while the sandbox skill list (G) is open: each casts that skill from her. Shift and Alt on
   * their own do nothing here (they are the frost and fire rows' keys, not walk / run). True when the key was one.
   */
  private sandboxRowsKey(code: string): boolean {
    if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'AltLeft' || code === 'AltRight') return true;
    const m = this.input.mods;
    const key = `${m.alt ? 'Alt+' : ''}${m.shift ? 'Shift+' : ''}${code.replace('Numpad', 'Digit')}`;
    for (const row of SANDBOX_ROWS.rows) {
      const skill = row.skills.find(([k]) => k === key);
      if (!skill) continue;
      this.combat.castSandboxSkill(skill[1] as ElementName);
      this.hud.toast(`${skill[2]} — ${row.name.toLowerCase()} row`);
      return true;
    }
    return false;
  }

  /**
   * Keys that only work while the monster skill list (H) is open: the nearest monster in reach casts that skill at
   * Meshy (or it is cast from where one would stand). True when the key was one of them.
   */
  private monsterSkillKey(code: string): boolean {
    const player = this.player;
    if (!player) return false;
    const skill = monsterSkillRows()[MONSTER_SKILLS.keys.indexOf(code.replace('Numpad', 'Digit'))];
    if (!skill) return false;
    const fx = this.castFx;
    // (a move is played round the monster: the nearest within its shockwave's reach)
    const reach = skill.kind === 'form' ? fx.formRange(skill.id) : skill.reach;
    const caster = this.enemies.nearest(player.pos, reach);
    const from = caster
      ? { x: caster.pos.x, z: caster.pos.z }
      : { x: player.pos.x + Math.sin(player.facing) * MONSTER_SKILLS.distance, z: player.pos.z + Math.cos(player.facing) * MONSTER_SKILLS.distance };
    const dx = player.pos.x - from.x;
    const dz = player.pos.z - from.z;
    if (skill.kind === 'form') fx.castForm(skill.id, from, { x: dx, z: dz }, Math.min(Math.max(Math.hypot(dx, dz), 1), reach), this.groundAt(from.x, from.z));
    else if (skill.id === 'flareShockwave') this.combat.flareShockwaveLook(new THREE.Vector3(from.x, 0, from.z), player.pos);
    else if (skill.id === 'earthSpike') this.combat.earthSpikeLook(new THREE.Vector3(from.x, 0, from.z), player.pos);
    else if (skill.id === 'fireRing') this.combat.fireRingLook(new THREE.Vector3(from.x, 0, from.z));
    else if (skill.id === 'starFall') this.combat.starFallLook(new THREE.Vector3(from.x, 0, from.z), player.pos);
    else if (skill.id === 'toxicPool') this.combat.toxicPoolLook(player.pos);
    else if (skill.id === 'fireball') this.combat.fireballLook(new THREE.Vector3(from.x, 0, from.z), player.pos);
    else if (skill.id === 'burningMark') this.combat.burningMarkLook();
    else if (skill.id === 'frostPop') this.combat.frostPopLook(new THREE.Vector3(from.x, 0, from.z));
    else if (skill.id === 'thunderStrike') this.combat.thunderStrikeLook(player.pos);
    else if (skill.id === 'mendingRing') this.combat.mendingRingLook(caster ? caster.pos : new THREE.Vector3(from.x, 0, from.z));
    else if (skill.id === 'orbitWisps') this.combat.orbitWispsLook(caster ? caster.pos : new THREE.Vector3(from.x, 0, from.z));
    else this.combat.seekerSparksLook(new THREE.Vector3(from.x, 0, from.z), player.pos);
    this.hud.toast(`${skill.label} — ${caster ? `cast by the ${caster.name}` : 'no monster in reach: cast from in front of her'}`);
    return true;
  }

  /** Keys that only work while the skill test list (T) is open. True when the key was one of them. */
  private skillTestKey(code: string): boolean {
    const player = this.player;
    if (!player) return false;
    const move = SKILL_TEST.moves[code];
    if (move) {
      const said = this.combat.testMove(move);
      if (said) this.hud.toast(said);
      this.hud.renderSkillBar();
      return true;
    }
    if (code === SKILL_TEST.spawnKey) {
      for (let i = 0; i < SKILL_TEST.spawnCount; i++) {
        const a = player.facing + (i - (SKILL_TEST.spawnCount - 1) / 2) * 0.5;
        const x = player.pos.x + Math.sin(a) * SKILL_TEST.spawnDistance;
        const z = player.pos.z + Math.cos(a) * SKILL_TEST.spawnDistance;
        this.enemies.spawn(undefined, new THREE.Vector3(x, 0, z));
      }
      this.hud.toast(`${SKILL_TEST.spawnCount} enemies in front of her`);
      return true;
    }
    if (code === SKILL_TEST.levelKey) {
      this.hud.toast(`Skills at Lv.${this.combat.cycleTestLevel()}`);
      this.hud.renderSkillBar();
      return true;
    }
    if (code === SKILL_TEST.autoKey) {
      this.combat.autoAttack = !this.combat.autoAttack;
      this.hud.setAutoAttack(this.combat.autoAttack);
      this.hud.toast(this.combat.autoAttack ? 'Auto attacks on' : 'Auto attacks off — only keys cast');
      return true;
    }
    if (code === SKILL_TEST.resetRouteKey) {
      this.hud.toast(this.mode !== 'chapter1' ? 'Routes are reset in Chapter 1 only' : this.story.routes.reset() ? 'Route given back — the five flames burn on the altar again' : 'No route taken yet');
      return true;
    }
    if (code === SKILL_TEST.chargeKey) {
      player.ult = 100;
      this.hud.toast('Ultimate charged');
      return true;
    }
    return false;
  }

  // ---- the cast animation list (key I)

  /** Play the clips whole, at their own speed (true), or as the game plays them (false). */
  private combatFor = 0;
  private castWhole = false;
  /** Playing all of them in turn; which row is playing (-1: none), and the seconds until the next one starts. */
  private castSequence = false;
  private castPlaying = -1;
  private castNextIn = 0;

  /** Keys that only work while the cast animation list (I) is open. True when the key was one of them. */
  private castTestKey(code: string): boolean {
    const C = CAST_TEST;
    const i = C.keys.indexOf(code.replace('Numpad', 'Digit'));
    if (i >= 0 && i < castClips().length) {
      this.castSequence = false;
      this.playCastClip(i);
      return true;
    }
    if (code === C.modeKey) {
      this.castWhole = !this.castWhole;
      this.hud.toast(this.castWhole ? 'Casts play whole, at their own speed' : 'Casts play as in the game');
    } else if (code === C.allKey) {
      this.castSequence = !this.castSequence;
      if (this.castSequence) this.playCastClip(0);
      else this.hud.toast('Stopped');
    } else return false;
    this.hud.setCastTest(this.castWhole, this.castPlaying, this.castSequence);
    return true;
  }

  /** Play row `i` of castClips() on her, with her palm glow, and say what it is. */
  private playCastClip(i: number): void {
    const player = this.player;
    const c = castClips()[i];
    if (!player || !c) return;
    if (!player.model.hasGesture(c.clip)) {
      this.hud.toast(`${c.clip}: this heroine has no such clip`);
      this.castSequence = false;
      this.castPlaying = -1;
      this.hud.setCastTest(this.castWhole, -1, false);
      return;
    }
    const release = this.combat.castFrom(this.combat.castColor('fire'), true, c.clip, this.castWhole);
    const seconds = player.model.gestureSeconds(c.clip, this.castWhole);
    this.castPlaying = i;
    this.castNextIn = seconds + CAST_TEST.gap;
    const hands = c.hands === 1 ? 'one hand' : 'two hands';
    this.hud.toast(`${i + 1} / ${castClips().length}  ${CAST_TEST.names[c.clip] ?? c.clip} — ${c.uses.join(', ')} · ${hands} · ${seconds.toFixed(1)} s, spell at ${release.toFixed(2)} s`);
    this.hud.setCastTest(this.castWhole, i, this.castSequence);
  }

  /** Each frame in play: the lit row goes out when its clip ends; playing them all, the next one starts. */
  private updateCastTest(dt: number): void {
    if (this.castPlaying < 0) return;
    this.castNextIn -= dt;
    if (this.castNextIn > 0) return;
    const next = this.castPlaying + 1;
    if (this.castSequence && next < castClips().length) {
      this.playCastClip(next);
      return;
    }
    if (this.castSequence) this.hud.toast('All 15 played');
    this.castSequence = false;
    this.castPlaying = -1;
    this.hud.setCastTest(this.castWhole, -1, false);
  }

  /** How many a key of the monster list brings: an index into MONSTER_TEST.counts. */
  private monsterCount = 0;

  /** Keys that only work while the monster list (Y) is open. True when the key was one of them. */
  private monsterTestKey(code: string): boolean {
    const player = this.player;
    if (!player) return false;
    const M = MONSTER_TEST;
    const digit = code.replace('Numpad', 'Digit');
    const kind = M.kinds[digit];
    if (kind && ENEMIES[kind].swarm) {
      // a swarm: one group, set off straight ahead of her and flying at her
      const S = ENEMIES[kind].swarm!;
      const at = new THREE.Vector3(player.pos.x + Math.sin(player.facing) * S.from, 0, player.pos.z + Math.cos(player.facing) * S.from);
      const n = this.enemies.spawnSwarm(ENEMIES[kind], at, { group: M.group }).length;
      this.hud.toast(`A swarm of ${n} × ${ENEMIES[kind].name}`);
      return true;
    }
    if (kind) {
      const n = M.counts[this.monsterCount];
      for (let i = 0; i < n; i++) {
        // side by side in front of her, facing her
        const a = player.facing + (i - (n - 1) / 2) * 0.42;
        this.enemies.spawn(ENEMIES[kind], new THREE.Vector3(player.pos.x + Math.sin(a) * M.distance, 0, player.pos.z + Math.cos(a) * M.distance), { group: M.group, fadeIn: 0.35 });
      }
      this.hud.toast(`${n} × ${ENEMIES[kind].name}`);
      return true;
    }
    if (code === M.thornmawKey) {
      const at = new THREE.Vector3(player.pos.x + Math.sin(player.facing) * M.thornmawDistance, 0, player.pos.z + Math.cos(player.facing) * M.thornmawDistance);
      if (this.inChapter) {
        // the forest's guardian itself, fighting where it forms (Boss.ts, `test`)
        if (this.story.boss.active) {
          this.hud.toast('Thornmaw is already here');
          return true;
        }
        // (the video before the first boss fight comes first, once on a save: Story.beforeBoss)
        this.story.beforeBoss(() => {
          if (this.story.boss.active) return;
          this.story.boss.spawn({ x: at.x, z: at.z });
          this.hud.toast('⚠ Thornmaw — its vine shell gives only to her route magic', true);
          this.rig.addShake(0.4);
        });
        return true;
      }
      this.enemies.spawnBoss(0, at, M.group);
      return true;
    }
    if (digit === M.countKey) {
      this.monsterCount = (this.monsterCount + 1) % M.counts.length;
      this.hud.setMonsterCount(M.counts[this.monsterCount]);
      this.hud.toast(`Monsters come ${M.counts[this.monsterCount]} at a time`);
      return true;
    }
    if (code === M.clearKey) {
      let n = this.enemies.countGroup(M.group);
      this.enemies.clear(M.group);
      if (this.inChapter && this.story.boss.test) {
        this.story.boss.clear();
        n++;
      }
      this.hud.toast(n ? `${n} monster${n === 1 ? '' : 's'} taken away` : 'No monsters from the list to take away');
      return true;
    }
    return false;
  }

  /** Keys that only work while the rainbow dumpling list (U) is open. True when the key was one of them. */
  private dumplingTestKey(code: string): boolean {
    const player = this.player;
    if (!player) return false;
    const L = DUMPLING.list;
    const digit = code.replace('Numpad', 'Digit');
    const kind = L.setKeys.indexOf(code);
    if (kind >= 0 && DUMPLING.kinds[kind]) {
      this.pickups.spawnDumpling(player.pos.x + Math.sin(player.facing) * L.ahead, player.pos.z + Math.cos(player.facing) * L.ahead, kind);
      this.hud.toast(`A ${DUMPLING.kinds[kind].name} in front of her`);
      return true;
    }
    if (code === L.randomKey) {
      this.onDumplingTaken();
      return true;
    }
    const at = L.buffKeys.indexOf(digit);
    const buff = at >= 0 ? UPGRADES[at] : undefined;
    if (buff) {
      if ((player.passives.get(buff.id) ?? 0) >= buff.maxStacks) {
        this.hud.toast(`${buff.icon} ${buff.name} is at its limit (${buff.maxStacks})`);
        return true;
      }
      // (as a dumpling gives it: for DUMPLING.lasts seconds)
      player.applyTimedUpgrade(buff.id, DUMPLING.lasts);
      sfx.pick();
      this.hud.toast(`${buff.icon} ${buff.name} ×${player.passives.get(buff.id)} for ${DUMPLING.lasts} s: ${buff.desc}`, 'buff');
      this.hud.renderSkillBar();
      return true;
    }
    if (code === L.clearKey) {
      const n = this.pickups.clearDumplings();
      this.hud.toast(n ? `${n} dumplings taken away` : 'No dumplings on the ground');
      return true;
    }
    return false;
  }

  private onKey(code: string, repeat: boolean): void {
    if (repeat) return;
    // (a video played again from the album: E skips it, as in play)
    if (this.storyUi.videoOpen && (this.state === 'menu' || this.state === 'results')) {
      if (code === CHAPTER1.interactKey) this.storyUi.skipVideo();
      return;
    }
    switch (this.state) {
      case 'menu':
        // (the title screen is buttons: Enter and Space press whichever has the focus)
        return;
      case 'playing':
        // (under the opening video only E does anything: it skips it)
        if (this.storyUi.videoOpen) {
          if (this.inChapter && code === CHAPTER1.interactKey) this.story.interact();
          return;
        }
        // (the sandbox skill list's keys come first while it is open: its rows use keys the game has other jobs for)
        if (this.hud.sandboxRowsOpen && !this.cinematic && this.sandboxRowsKey(code)) return;
        if (this.inChapter && code === CHAPTER1.interactKey) this.story.interact();
        else if (this.cinematic) return;
        else if (code === 'Tab') this.openBuild();
        else if (code === 'KeyC') this.resetCamera();
        else if (code === 'KeyR') this.tryUltimate();
        else if (DASH.keys.includes(code)) {
          if (this.player?.tryDash(this.moveVec)) everyday.add('dashes');
        }
        else if (PACE.runKeys.includes(code)) {
          // One press switches between walking and running; it stays that way until pressed again.
          this.running = !this.running;
          this.strolling = false;
          this.hud.toast(this.running ? 'Running' : 'Walking');
        }
        // (Z and F are the skill test list's while it is open: Earth Spike and Orbit Wisps)
        else if (PACE.strollKeys.includes(code) && !this.hud.skillTestOpen) {
          this.strolling = !this.strolling;
          this.running = false;
          this.hud.toast(this.strolling ? 'Strolling' : 'Walking');
        }
        else if (FOOTWORK.jump.keys.includes(code) && !this.hud.skillTestOpen) this.player?.tryJump();
        // Everything below is a developer test tool (the T Y U I O H G lists, the number-row test casts, the ` readout):
        // on the dev server only, never in the built game players get (2026-12-21, before it went on GitHub Pages).
        else if (!import.meta.env.DEV) return;
        else if (code === 'Backquote') this.hud.toggleDebug();
        else if (code === DUMPLING.list.toggleKey) this.hud.toggleDumplingTest();
        else if (this.hud.dumplingTestOpen && this.dumplingTestKey(code)) return;
        else if (code === MONSTER_TEST.toggleKey) this.hud.toggleMonsterTest();
        else if (this.hud.monsterTestOpen && this.monsterTestKey(code)) return;
        else if (code === CAST_TEST.toggleKey) {
          this.hud.toggleCastTest();
          if (!this.hud.castTestOpen) this.castSequence = false;
          this.hud.setCastTest(this.castWhole, -1, this.castSequence);
        }
        else if (this.hud.castTestOpen && this.castTestKey(code)) return;
        else if (code === BODY_TEST.toggleKey) {
          this.hud.toggleBodyTest();
          if (!this.hud.bodyTestOpen) this.player?.model.preview(null);
          this.hud.setBodyTest(-1);
        }
        else if (this.hud.bodyTestOpen && this.bodyTestKey(code)) return;
        else if (this.hud.monsterSkillsOpen && this.monsterSkillKey(code)) return;
        // (Fireball and Torrent Beam are not hers in Chapter 1: her skills come from her route there)
        else if ((code === 'Digit3' || code === 'Numpad3') && !this.pathKit) {
          const result = this.combat.castFireball();
          if (result !== 'cast' && result > 0.25) this.hud.toast(`Fireball — ${result.toFixed(1)}s`);
        }
        else if (code === SKILL_TEST.toggleKey) this.hud.toggleSkillTest();
        else if (this.hud.skillTestOpen && this.skillTestKey(code)) return;
        // (after the skill test's keys: H is its Burning Mark while it is open)
        else if (code === MONSTER_SKILLS.toggleKey) this.hud.toggleMonsterSkills();
        // (after the skill test's keys too: G is its Plasma Bolt while it is open)
        else if (code === SANDBOX_ROWS.toggleKey) {
          this.hud.toggleSandboxRows();
          // every skill's effect and sounds fetched the first time the list opens, so the first cast of each plays whole
          if (this.hud.sandboxRowsOpen && !this.sandboxLoaded) {
            this.sandboxLoaded = true;
            void this.castFx.preloadAll();
          }
        }
        else if (TORRENT_BEAM.keys.includes(code) && !this.pathKit) {
          const result = this.combat.castTorrentBeam();
          if (result !== 'cast' && result > 0.25) this.hud.toast(`Torrent Beam — ${result.toFixed(1)}s`);
        }
        else if (code && TEST_KEYS.includes(code)) {
          // Test keys, top row: 1-6 the six original effects, 7 8 9 0 - = the six built on them.
          const element = this.combat.testEffect(TEST_KEYS.indexOf(code));
          if (element) this.hud.toast(`Test cast — ${EFFECT_LABELS[element]}`);
        }
        return;
      case 'levelup':
        if (code === 'Digit1' || code === 'Numpad1') this.levelUp.pick(0);
        else if (code === 'Digit2' || code === 'Numpad2') this.levelUp.pick(1);
        else if (code === 'Digit3' || code === 'Numpad3') this.levelUp.pick(2);
        else if (code === 'KeyF') this.levelUp.refresh();
        else if (code === 'KeyX') this.levelUp.skip();
        else if (code === 'KeyZ') this.levelUp.toggleBanish();
        else if (code === 'Tab') this.openBuild();
        return;
      case 'build':
        if (code === 'Tab') this.closeBuild(true);
        return;
      default:
        return;
    }
  }

  private onEscape(): void {
    // A re-watched memory or video (from the album) can always be skipped.
    if (this.storyUi.memoryPlaying && (this.state === 'menu' || this.state === 'results')) {
      this.storyUi.skipMemory();
      return;
    }
    if (this.storyUi.videoOpen && (this.state === 'menu' || this.state === 'results')) {
      this.storyUi.skipVideo();
      return;
    }
    if (this.menus.overlayOpen) {
      this.menus.closeOverlay();
      return;
    }
    if (this.state === 'playing') this.pause();
    else if (this.state === 'paused') this.resume(false);
    else if (this.state === 'build') this.closeBuild(false);
  }

  private onLockChange(locked: boolean, intentional: boolean): void {
    if (locked) {
      this.lockRefused = false;
      this.menus.hideLockPrompt();
      // A late lock that lands after the game already left 'playing' must not trap the cursor.
      if (this.state !== 'playing') this.input.releaseLock();
      return;
    }
    // Lost the lock without asking for it while playing = the browser's Esc → pause.
    if (this.state === 'playing') {
      if (!intentional) this.pause();
      else this.unlockedSince = performance.now();
    }
  }

  private onLockError(withClick: boolean): void {
    // (asked for with no click to show for it, as the run starts by itself after loading: always refused, and not
    // because of Esc. The frame loop asks for a click in a moment, in plain words.)
    if (this.state === 'playing' && withClick) {
      this.lockRefused = true;
      this.menus.showLockPrompt(true);
    }
  }

  // ================================================================ frame loop

  private loop(): void {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    try {
      this.frame(dt, now);
      // The title screen covers the 3D picture: no need to draw it underneath.
      if (this.state === 'menu' && this.menus.coversScreen && !this.storyUi.memoryPlaying) return;
      // The valley draws its own frames (its colour, haze and brush finish are a pass of its own).
      if (this.valleyLoading) return;
      if (this.mode === 'chapter2' && this.valley && this.state !== 'menu') this.valley.render(this.scene, this.camera);
      else if (this.directRender) this.renderer.render(this.scene, this.camera);
      else {
        keepScreenLookIn(this.scene, this.castFx.root, this.renderer.toneMappingExposure, this.screenLookSeen);
        this.castFx.render();
      }
      if (this.state !== 'menu') this.pixelFx.render();
    } catch (err) {
      this.showError(err);
    }
  }

  private frame(dt: number, now: number): void {
    if (this.state === 'menu') {
      this.levelTags.update([], this.camera, 1, false);
      this.rig.showcase(now / 1000);
      if (this.showcase) {
        this.showcase.root.rotation.y += dt * 0.6;
        this.showcase.update(dt, now / 1000, false);
      }
      this.arena.update(dt, ORIGIN, 0);
      // Re-watching the memory from the collection runs on the menu's own clock.
      this.storyUi.update(dt);
      return;
    }

    const player = this.player;
    if (!player) return;
    const shot = this.inChapter ? this.story.shot : null;
    if (this.state === 'results') this.storyUi.update(dt);

    if (this.state === 'playing') {
      if (this.storyUi.videoOpen) {
        // The opening video is on the screen: play holds and the mouse does nothing, and no "click to play" is put up
        // over it (it is asked for after, if the mouse is not held by then). E skips it; Esc pauses it.
        this.input.consumeMouse();
        this.input.consumeWheel();
        if (this.menus.lockPromptVisible) this.menus.hideLockPrompt();
        this.unlockedSince = now;
      } else if (!this.input.locked) {
        // Never simulate without the lock: the mouse cannot steer the camera, so freeze and ask for a click.
        if ((this.lockRefused || now - this.unlockedSince > LOCK_PROMPT_GRACE_MS) && !this.menus.lockPromptVisible) {
          this.menus.showLockPrompt(this.lockRefused);
        }
      } else if (this.storyUi.revealOpen || this.storyUi.letterOpen) {
        // A thing she has found is on the screen (the First Ember), or a letter (the Star Tree's chest's): play holds,
        // and the mouse does nothing, until E. (The letter counts its own time: it may be put away after a moment.)
        this.input.consumeMouse();
        this.input.consumeWheel();
        if (this.storyUi.letterOpen) this.storyUi.update(dt);
      } else {
        const m = this.input.consumeMouse();
        const wheel = this.input.consumeWheel();
        if (shot) {
          // A cutscene holds the camera; the mouse stays locked and hidden but does not steer.
          this.rig.easeTo(shot.yaw, shot.pitch, shot.distance, dt);
        } else {
          if (m.dx || m.dy) this.rig.orbit(m.dx, m.dy);
          if (wheel) this.rig.zoom(wheel);
        }
        this.simulate(dt);
        this.maybeOpenLevelUp();
      }
    }

    this.rig.update(dt, shot?.focus ?? player.pos);
    // In the forest, cut a hole in whatever stands between the camera and the player.
    this.camera.updateMatrixWorld();
    updateSeeThrough(this.camera, this.renderer, this.onForest ? this.seeTarget.copy(shot?.focus ?? player.pos).setY((shot?.focus ?? player.pos).y + 1) : null, 0.24);
    this.arena.update(dt, player.pos, this.mode === 'endless' ? this.endless.zone : zoneIndexAt(this.elapsed));
    if (this.mode === 'chapter2' && this.valley) this.valley.update(dt, this.camera, player);
    this.hud.update(dt);
    // the "Lv" over each monster (only where monsters have levels: Chapter 1 and Endless)
    this.levelTags.update(this.enemies.list, this.camera, player.level, this.mode === 'chapter1' || this.mode === 'endless');
  }

  /** Ground height under (x, z) on whichever map is on: the forest, the valley, or the flat arena. */
  groundAt(x: number, z: number): number {
    return this.onForest ? terrainHeight(x, z) : this.mode === 'chapter2' && this.valley ? this.valley.ground(x, z) : 0;
  }

  /**
   * Chapter 2's own Start. The valley is made in code the first time (a few seconds); the click that asked for
   * it also takes the mouse, because only a click may.
   */
  async startChapter2(): Promise<void> {
    if (!this.modelsReady || this.valleyLoading) return;
    this.input.requestLock();
    if (!this.valley) {
      this.valleyLoading = true;
      try {
        const valley = await ValleyMap.load(this.renderer, (share, label) => this.menus.setChapter2Label(`${label}… ${Math.round(share * 100)}%`));
        valley.group.visible = true;
        this.scene.add(valley.group);
        this.menus.setChapter2Label('Mixing paint…');
        await valley.compile(this.scene, this.camera);
        this.valley = valley;
      } catch (err) {
        this.showError(err);
        return;
      } finally {
        this.valleyLoading = false;
        this.menus.setChapter2Label(null);
        this.renderer.setRenderTarget(null);
      }
    }
    this.nextMode = 'chapter2';
    this.startRun();
  }

  /** One simulation step of live play. */
  simulate(dt: number): void {
    const player = this.player!;
    this.elapsed += dt;
    this.simTime += dt;
    this.levelUpDelay = Math.max(0, this.levelUpDelay - dt);
    // (the Everyday memories: time in the forest, the path she is on, this Endless run so far)
    everyday.tick(dt, this.path, this.mode === 'endless' ? { seconds: this.elapsed, kills: this.kills } : null);
    const cine = this.cinematic;

    let side: { way: number; yaw: number } | null = null;
    if (cine) this.moveVec.copy(this.story.autoMove);
    else {
      const axis = this.input.moveAxis();
      this.rig.toWorld(axis.x, axis.z, this.moveVec);
      // Only a sideways key held: a sidestep, facing the way the camera looks (FOOTWORK.strafe).
      if (Math.abs(axis.x) > FOOTWORK.strafe.sideAbove && Math.abs(axis.z) < FOOTWORK.strafe.forwardBelow) {
        const ahead = this.rig.toWorld(0, -1, this.sideVec);
        side = { way: Math.sign(axis.x), yaw: Math.atan2(ahead.x, ahead.z) };
      }
    }
    // In combat (a foe near, or just gone) she keeps her fighting idle: MESHY.combatIdle.
    if (this.enemies.nearest(player.pos, MESHY.combatIdle.range, true)) this.combatFor = MESHY.combatIdle.linger;
    else this.combatFor = Math.max(0, this.combatFor - dt);
    player.model.setCombat(this.combatFor > 0);
    player.update(dt, this.simTime, this.moveVec, cine ? 'lead' : this.running ? 'run' : this.strolling ? 'stroll' : 'walk', side);
    // (a dumpling's buff running out: DUMPLING.lasts)
    if (player.tickTimedUpgrades(dt)) this.hud.renderSkillBar();
    this.updateCastTest(dt);

    if (this.inChapter) {
      this.triggers.update(player.pos);
      this.story.update(dt, this.simTime);
      this.combat.holdFire = this.story.puzzle.channelling;
    }
    if (this.onForest) this.treadGrass(dt);
    if (this.state !== 'playing') return;
    // The timed horde and the timed Thornmaw exist only in free mode. Chapter 1 never runs them.
    if (!cine && this.mode === 'endless') {
      this.endless.update(dt);
      this.story.routes.update();
    }
    // (the practice target in the courtyard: put back if anything has cleared it away)
    if (this.inChapter) this.enemies.ensurePracticeTarget();
    if (!cine) this.enemies.update(dt, this.elapsed, this.simTime, TIMED_BOSS_FREE_MODE && this.mode === 'survival');
    if (this.state !== 'playing') return;
    if (cine) this.combat.updateFxOnly(dt, this.simTime);
    else this.combat.update(dt, this.simTime);
    this.pickups.update(dt, this.simTime);
    this.pixelFx.update(dt);
    this.renderer.getDrawingBufferSize(this.bufferSize);
    this.castFx.update(dt, this.bufferSize.x, this.bufferSize.y);
    // (skill sounds come first: the map's sounds and music drop while one is heard)
    duckMapSound(this.castFx.skillSoundPlaying);
  }

  /** Tell the grass who is walking on it — Meshy first, then Thornmaw, then the nearest enemies — and kick up flecks at her feet. */
  private treadGrass(dt: number): void {
    const grass = this.arena.forest?.grass;
    const player = this.player;
    if (!grass || !player) return;
    const actors = [{ x: player.pos.x, z: player.pos.z, radius: GRASS.actorRadius }];
    // (a Flame Cone lays the grass flat where it blows: before the monsters, who take what places are left)
    actors.push(...this.castFx.pressedGrass());
    const boss = this.enemies.boss;
    if (boss) actors.push({ x: boss.pos.x, z: boss.pos.z, radius: GRASS.bossRadius });
    for (const e of this.enemies.nearestN(player.pos, GRASS.actors)) {
      if (e !== boss && !e.flying && actors.length < GRASS.actors) actors.push({ x: e.pos.x, z: e.pos.z, radius: GRASS.actorRadius });
    }
    grass.setActors(dt, actors);
    const moving = player.moving;
    const running = player.slow >= 0.7;
    // Only on the ground: not on the lookout deck or its ramp.
    const grounded = player.pos.y < 0.6 || Math.abs(player.pos.y - 3) < 0.5;
    const flecked = grass.footsteps(dt, player.pos.x, player.pos.y, player.pos.z, moving && grounded, running);
    this.footsteps(dt, flecked, moving && grounded);
  }

  /** Her speed, eased (for how heavy her steps are), where she was a frame ago, and the foot a timed step is given. */
  private stepSpeed = 0;
  private readonly stepFrom = new THREE.Vector3();
  private stepFoot = 1;
  /** Each walking monster heard: how far it has gone since its last step, and where it was. */
  private readonly othersWalked = new WeakMap<object, { x: number; z: number; gone: number; foot: number }>();

  /**
   * The sound of steps on the grass (STEP_SOUND): hers from her animation, each foot as it lands (and the grass under
   * it pressed down); the nearest monsters' by how far they walk, fading with distance.
   */
  private footsteps(dt: number, flecked: boolean, walking: boolean): void {
    const forest = this.arena.forest;
    const player = this.player;
    if (!forest || !player || this.state !== 'playing') return;
    const S = STEP_SOUND;
    const moved = Math.hypot(player.pos.x - this.stepFrom.x, player.pos.z - this.stepFrom.z);
    this.stepFrom.copy(player.pos);
    if (dt > 0) this.stepSpeed += (Math.min(S.runAt * 1.5, moved / dt) - this.stepSpeed) * Math.min(1, dt * 8);
    // her feet: from the pose, or (a model without leg bones) on the grass's own step timer, feet in turn
    const landed = player.model.footfall();
    let foot = 0;
    if (landed === null) {
      if (flecked) foot = this.stepFoot = -this.stepFoot;
    } else foot = landed;
    if (foot && walking) {
      const at = landed ? player.model.stepAt : player.pos;
      const ground = forest.surfaceAt(at.x, at.z);
      grassStep({ foot, pace: Math.min(1, Math.max(0, (this.stepSpeed - 1.2) / (S.runAt - 1.2))), ...ground });
      if (ground.grass) forest.grass?.press(at.x, at.z, S.press.radius, S.press.seconds);
    }
    // the monsters' steps
    const O = S.others;
    let heard = 0;
    for (const e of this.enemies.nearestN(player.pos, O.most + 3)) {
      if (heard >= O.most || e.flying || e.hp <= 0) continue;
      const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
      if (d > O.within) continue;
      heard++;
      let w = this.othersWalked.get(e);
      if (!w) this.othersWalked.set(e, (w = { x: e.pos.x, z: e.pos.z, gone: Math.random() * O.stride, foot: 1 }));
      w.gone += Math.hypot(e.pos.x - w.x, e.pos.z - w.z);
      w.x = e.pos.x;
      w.z = e.pos.z;
      if (w.gone < O.stride) continue;
      w.gone = 0;
      w.foot = -w.foot;
      // (heard from her side of it: left of her on the left)
      grassStep({ foot: w.foot, pace: 0.4, ...forest.surfaceAt(e.pos.x, e.pos.z), heard: O.loud * Math.max(0, 1 - d / O.within) ** O.falloff });
    }
  }

  // ================================================================ misc

  private onResize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.castFx.setSize(window.innerWidth, window.innerHeight, this.renderer.getPixelRatio());
  }

  private showError(err: unknown): void {
    console.error(err);
    if (this.errorShown) return;
    this.errorShown = true;
    this.errorBox.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
    this.errorBox.classList.remove('hidden');
  }
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

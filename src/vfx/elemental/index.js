/**
 * Elemental casting effects for Magic Meshy.
 *
 * The effect code in this folder (abilities, materials, particles, decals, fissures, bursts, shaders) is
 * "Elemental Sandbox" by mohamedachrefelouafi, MIT licence — see ./LICENSE and
 * https://github.com/achrefelouafi/LinearAbiltyCastingThreeJS. It is used as it came; only this file is ours.
 *
 * The sandbox casts on a flat floor at height 0 with its own renderer, camera rig and post-processing. Here it
 * is hosted inside the game:
 *   - everything it draws hangs under one group, which is kept at the height of the ground where the cast began;
 *   - its camera shake is passed to the game's own camera rig;
 *   - its renderer comes with it (./postprocessing, copied as it is there): the game draws its whole picture through
 *     it (`attachRenderer`, `render`). The scene goes into an HDR picture, then refraction, bloom, ACES and sRGB, as
 *     in the sandbox; its depth prepass feeds the soft particles, its distortion pass the heat shimmer, and its
 *     screen flash is live. The depth prepass draws the whole forest again, so it runs only while an effect plays.
 *     The grade pass is set neutral (`GAME_POST`): its vignette, grain and colour are the sandbox's look, not the
 *     effects', and would change the game's. The game's own screen-ready shaders are converted (src/game/hdrLook.ts).
 */
import { Group, DataTexture, Vector3 } from 'three';
import { ScreenFlash } from './effects/ScreenFlash.js';
import { PostProcessing } from './postprocessing/PostProcessing.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { frame } from './core/FrameUniforms.js';
import { LAYER } from './core/Layers.js';
import { ParticleEngine } from './particles/ParticleEngine.js';
import { LightPool } from './effects/LightPool.js';
import { DecalSystem } from './effects/GroundDecals.js';
import { FissureSystem } from './effects/GroundFissures.js';
import { BurstSystem } from './effects/BurstSphere.js';
import { AbilityManager } from './abilities/AbilityManager.js';
import { settings, DEFAULT_SETTINGS } from './config/settings.js';
import { SfxEngine } from './audio/SfxEngine.js';
import { RouteFlame } from './routeFlames.js';
import { ChestAura } from './chestAura.js';
import { EvolveAura } from './evolveAura.js';
import { SfxTrack } from './audio/SfxTrack.js';
import { SFX_CUES } from './audio/cues.js';
import { FormManager, FORMS, FORM_NAMES } from './forms.js';
import { PrefabInGame, PREFAB_IN_GAME } from './prefabInGame.js';

/** The six abilities that came with the sandbox, then six more with forms of their own (forms.js). */
// Some of forms.js's have made way for the sandbox's own abilities, on the same keys: Skipping Orb for Astral Bolt,
// Whirlwind for Storm Sigil, Gravity Well for Tide Rune. (Storm Sigil is the sandbox's `sigil`; here it is
// `stormSigil`, as forms.js has a `sigil` of its own, Sigil Pillars, which stays. Tide Rune, the sandbox's `rune`, is
// `tideRune`, apart from the game's rune circle and its 'rune' cast.)
/** The game's name for each of the sandbox's prefab abilities -> the sandbox's. */
// (Necro Vortex, the sandbox's `vortex`, is `necroVortex` here: forms.js's `vortex` is Whirlwind, a monster skill now)
const PREFAB_KIND = { cone: 'cone', rain: 'icicle', stormSigil: 'sigil', tideRune: 'rune', shield: 'shield', necroVortex: 'vortex', frostrune: 'frostrune' };
const SANDBOX_IN_PLACE_OF = { orb: 'astral', vortex: 'stormSigil', well: 'tideRune' };
/**
 * forms.js's effects that have given their place in her list to one of the sandbox's (Star Rain's to Icicle Rain,
 * which kept the name `rain`), kept for the monsters: the monster skill list (Game, key H) casts them by `form`
 * (castForm).
 */
export const GAVE_WAY = [
  { form: 'rain', label: FORMS.rain.label, to: 'Icicle Rain' },
  { form: 'orb', label: FORMS.orb.label, to: 'Astral Bolt' },
  { form: 'vortex', label: FORMS.vortex.label, to: 'Storm Sigil' },
  { form: 'well', label: FORMS.well.label, to: 'Tide Rune' },
];
export const ELEMENTS = ['ice', 'thunder', 'meteor', 'beam', 'snare', 'glacier', ...FORM_NAMES.map((n) => SANDBOX_IN_PLACE_OF[n] ?? n), 'cone'];
export const EFFECT_LABELS = {
  ice: 'Frost Lance', thunder: 'Storm Lance', meteor: 'Cinder Fall', beam: 'Nova Beam', snare: 'Voltaic Snare', glacier: 'Glacial Crown',
  ...Object.fromEntries(FORM_NAMES.map((n) => [n, FORMS[n].label])),
  // The sandbox's own Flame Cone and Icicle Rain abilities (abilities/, moved over as they are; prefabInGame.js is
  // what the game does to them). `rain` was Star Rain, one of forms.js's: it is Icicle Rain now.
  cone: PREFAB_IN_GAME.cone.label,
  astral: 'Astral Bolt',
  stormSigil: PREFAB_IN_GAME.sigil.label,
  tideRune: PREFAB_IN_GAME.rune.label,
  rain: PREFAB_IN_GAME.icicle.label,
};

export class ElementalCasting {
  /**
   * @param {import('three').Scene} scene
   * @param {import('three').Camera} camera
   * @param {{ shake?: (amount: number) => void, ground?: (x: number, z: number) => number }} hooks
   */
  constructor(scene, camera, hooks = {}) {
    this.camera = camera;
    this.root = new Group();
    this.root.name = 'vfx:elementalCasting';
    scene.add(this.root);
    camera.layers.enable(LAYER.VFX);

    const far = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    far.needsUpdate = true;
    /** A "nothing in front" depth picture, for the frames the depth prepass does not run. */
    this._far = far;
    frame.uSceneDepth.value = far;
    this.scene = scene;
    /** The routes' hand flames burning now (routeFlame). */
    this._flames = new Set();
    /** The treasure chests' auras playing now (chestAura). */
    this._auras = new Set();
    /** The sandbox's screen flash (its grade pass draws it). */
    this.flash = new ScreenFlash();
    /** The sandbox's renderer, once `attachRenderer` is called. */
    this.post = null;
    frame.uEnvMap.value = scene.environment ?? null;

    const shake = hooks.shake ?? (() => {});
    this.particles = new ParticleEngine(this.root);
    this.lights = new LightPool(this.root);
    this.decals = new DecalSystem(this.root);
    this.fissures = new FissureSystem(this.root);
    this.bursts = new BurstSystem(this.root);
    // The sandbox's sound effects (src/vfx/elemental/audio, public/sfx): heard by the camera, played from where each
    // effect is (under the effects' root, as the effects themselves are). Volume: setSoundLevel.
    this.audio = new SfxEngine(camera, this.root);
    // every skill's sounds fetched now, as the sandbox does at its start: a cue whose file is not in yet is skipped,
    // so without this her first Venom Shot or Torrent Beam would be silent (never rejects: a missing file stays silent)
    void this.audio.preload(Object.keys(SFX_CUES).flatMap((element) => SfxTrack.filesFor(element)));
    const root = this.root;
    const context = {
      scene: this.root,
      camera,
      environment: { registerShadowCasterWithPatch() {}, equirect: null },
      particles: this.particles,
      lights: this.lights,
      decals: this.decals,
      fissures: this.fissures,
      bursts: this.bursts,
      shake: { add: (amount) => shake(amount * SHAKE_SCALE), rumble: (amount, dt) => shake(amount * dt * SHAKE_SCALE * 4), update() {}, reset() {} },
      flash: this.flash,
      // whoever casts: the sandbox's self casts (Water Shield) stay on it ({ position }; null on a test page), and a
      // flame held in the hand (Hand Flame) at `handPoint` (the game gives it in the world; here it is under the root)
      get character() {
        const c = hooks.character?.();
        if (!c) return null;
        return {
          position: c.position,
          handPoint: (out) => {
            if (!c.handPoint?.(out)) return false;
            out.y -= root.position.y;
            return true;
          },
        };
      },
      audio: this.audio,
    };
    this.abilities = new AbilityManager(context);
    this.variants = new FormManager(context);
    /** Where the game differs from the sandbox's floor, for Flame Cone and Icicle Rain (see prefabInGame.js). */
    this.prefabs = new PrefabInGame(hooks.ground ?? null, this.root);
    /** Her feet, in the world (evolveAura follows them); null on a page with no character. */
    this._feet = () => hooks.character?.()?.position ?? null;
    this._origin = new Vector3();
    this._dir = new Vector3();
    this.time = 0;
  }

  /** Scale every effect's brightness (the sandbox is tuned for a dark studio floor). */
  setGlow(value) {
    settings.global.glow = value;
  }

  /**
   * Begin an effect.
   * @param {string} element one of ELEMENTS
   * @param {{x:number,z:number}} from where on the ground it starts
   * @param {{x:number,z:number}} direction flat heading (need not be unit length)
   * @param {number} distance metres
   * @param {number} groundY height of the ground at `from`
   */
  cast(element, from, direction, distance, groundY = 0, size = 1) {
    this._aim(from, direction, groundY);
    if (element in PREFAB_KIND) {
      // the sandbox's own ability, cast by its own manager; then the game's part
      const kind = PREFAB_KIND[element];
      const reach = Math.min(distance, this.range(element));
      const ability = this.abilities.cast(this._origin, this._dir, reach, kind);
      this.prefabs.adopt(kind, ability, this._origin, this._dir, reach, groundY, size);
      return ability;
    }
    if (this.variants.has(element)) return this.variants.cast(element, this._origin, this._dir, distance);
    const ability = this.abilities.cast(this._origin, this._dir, distance, element);
    // (the sandbox's one-prefab skills, its five rows: fitted to the forest's ground by how they are placed)
    if (ability?.constructor?.SOURCE?.place) this.prefabs.adopt(element, ability, this._origin, this._dir, distance, groundY, size);
    return ability;
  }

  /**
   * A flying, exploding fireball that follows one of the game's projectiles.
   * @param {number} scale 1 = a full-size fireball
   * @returns {{ moveTo(position: import('three').Vector3, velocity: import('three').Vector3): void, explode(position: import('three').Vector3, radius: number): void }}
   */
  fireball(scale = 1) {
    return this.variants.fireball(scale);
  }

  /** One of Thornmaw's attacks, drawn where and when the fight says (see BOSS_FX in forms.js). */
  boss(kind, params) {
    return this.variants.boss(kind, params);
  }

  /** The circle of fire from the old explosion, as an effect of its own (the Fire Ring skill). */
  fireRing(position, radius) {
    return this.variants.fireRing(position, radius);
  }

  /** Torrent Beam while it charges (prefabInGame.js `steer`). */
  steer(ability, from, direction) {
    this.prefabs.steer(ability, from, direction);
  }

  /** Grass the Flame Cone is holding flat just now: [{ x, z, radius }] in the world (for the game's grass). */
  pressedGrass() {
    return this.prefabs.pressed();
  }

  /**
   * One of forms.js's own effects, by its name there: also one whose name in ELEMENTS a sandbox ability now has
   * (GAVE_WAY). Arguments as `cast`'s.
   */
  castForm(form, from, direction, distance, groundY = 0) {
    this._aim(from, direction, groundY);
    return this.variants.cast(form, this._origin, this._dir, distance);
  }

  /** How far one of forms.js's effects is tuned to reach, metres. */
  formRange(form) {
    return this.variants.range(form);
  }

  _aim(from, direction, groundY) {
    this.root.position.y = groundY + GROUND_LIFT;
    this.root.updateMatrixWorld(true);
    this._origin.set(from.x, 0, from.z);
    this._dir.set(direction.x, 0, direction.z);
    if (this._dir.lengthSq() < 1e-8) this._dir.set(0, 0, 1);
    this._dir.normalize();
  }

  /** How far this element is tuned to reach, metres. */
  range(element) {
    if (element in PREFAB_KIND) return settings[PREFAB_KIND[element]].range;
    return this.variants.has(element) ? this.variants.range(element) : settings[element]?.range ?? 12;
  }

  update(dt, width, height) {
    this.time += dt;
    frame.uTime.value = this.time;
    frame.uDelta.value = dt;
    frame.uShaderIntensity.value = settings.global.shaderIntensity;
    frame.uGlobalGlow.value = settings.global.glow;
    frame.uCameraNear.value = this.camera.near;
    frame.uCameraFar.value = this.camera.far;
    frame.uResolution.value.set(width, height);
    this.abilities.update(dt);
    this.audio.update();
    for (const flame of this._flames) {
      if (flame.disposed) this._flames.delete(flame);
      else flame.update(dt);
    }
    for (const aura of this._auras) {
      if (aura.disposed) this._auras.delete(aura);
      else aura.update(dt);
    }
    this.variants.update(dt);
    this.prefabs.update(dt);
    this.flash.update(dt);
    this.particles.flush();
    this.decals.update(dt);
    this.fissures.update(dt);
    this.bursts.update(dt);
    this.lights.update(dt);
  }

  /**
   * Draw the game's picture through the sandbox's renderer from now on.
   * @param {import('three').WebGLRenderer} renderer
   * @param {() => import('three').Object3D[]} [notInDepth] what the depth prepass should leave out. The prepass draws
   *   everything with one plain depth material, so the game's grass stands there upright, unbent and unpressed: the
   *   soft particles then faded out wherever a blade would stand (a frost circle full of dark holes). The sandbox's
   *   floor is bare.
   */
  attachRenderer(renderer, notInDepth = () => []) {
    Object.assign(settings.post, GAME_POST);
    this.post = new PostProcessing({ gl: renderer }, this.scene, this.camera);
    // The game draws with antialiasing. Not by multisampling the composer's picture (the sandbox does not, and its
    // shaders are not made for it: Astral Bolt's tail, run at the edge of a multisampled triangle, raises a value
    // that is then negative to a power, the NaN goes into the bloom, and most of the screen went black): by SMAA on
    // the finished picture, after the tone map and before the grade.
    this.post.composer.insertPass(new SMAAPass(), this.post.composer.passes.indexOf(this.post.gradePass));
    // The prepasses are whole extra renders of the scene: the game's shadow maps are drawn in the main one only.
    for (const pass of ['_renderDepth', '_renderDistortion']) {
      const run = this.post[pass].bind(this.post);
      this.post[pass] = () => {
        const shadows = renderer.shadowMap.autoUpdate;
        renderer.shadowMap.autoUpdate = false;
        try {
          run();
        } finally {
          renderer.shadowMap.autoUpdate = shadows;
        }
      };
    }
    const depth = this.post._renderDepth;
    this.post._renderDepth = () => {
      // only while something of the sandbox's is playing: it draws the whole forest again
      if (this.activeCount > 0) {
        frame.uSceneDepth.value = this.post.depthTarget.texture;
        const hidden = notInDepth().filter((o) => o.visible);
        for (const o of hidden) o.visible = false;
        try {
          depth();
        } finally {
          for (const o of hidden) o.visible = true;
        }
      } else frame.uSceneDepth.value = this._far;
    };
    this.time0 = this.time;
  }

  /** Draw the frame (the scene, through the sandbox's renderer). */
  render() {
    this.post.sync(this.time, this.flash);
    this.post.render();
  }

  /** The window changed size: CSS pixels, and the renderer's pixel ratio. */
  setSize(width, height, pixelRatio) {
    this.post?.setSize(width, height, pixelRatio);
  }

  get activeCount() {
    // (a chest's aura counts while the camera is near enough to see its soft edges: it plays for as long as the chest
    // is shut, and the depth picture it counts toward draws the whole forest again)
    let auras = 0;
    for (const aura of this._auras) if (aura.playing && aura.root.position.distanceTo(this.camera.position) < AURA_DEPTH_WITHIN) auras++;
    return this.abilities.active.length + this.variants.active.length + auras;
  }

  /**
   * The sandbox's sounds at the game's own level: `level` (0..1, the Settings panel's volume, 0 with sound effects
   * off) times the sandbox's master volume (`settings.audio.volume`, as it is there).
   */
  /**
   * Is a skill's sound being heard right now? (Its one-shot sounds: a sound that loops for as long as an effect
   * lasts, a shield's hum say, does not count.) The game lowers the map's sounds and music while one is.
   */
  get skillSoundPlaying() {
    for (const v of this.audio.voices) if (!v.audio.loop && v.audio.isPlaying) return true;
    return false;
  }

  setSoundLevel(level) {
    settings.audio.volume = DEFAULT_SETTINGS.audio.volume * Math.max(0, level);
    settings.audio.muted = level <= 0;
  }

  /**
   * A route's hand flame (routeFlames.js): the sandbox's Hand Flame in that route's colour, burning until disposed.
   * Drawn in the scene (not under the effects' shared root, which is re-levelled at every cast): place its `root` in
   * the world. Kept running by this host; `dispose()` it to put it out.
   */
  routeFlame(route, scale) {
    const flame = new RouteFlame(this.scene, route, scale);
    this._flames.add(flame);
    return flame;
  }

  /**
   * A treasure chest's aura (chestAura.js): the sandbox's Mythic Chest without its own chest, playing until `open()`.
   * Drawn in the scene; place its `root` at the chest's foot, turned as the chest is. Kept running by this host.
   */
  chestAura(size, light) {
    const aura = new ChestAura(this.scene, size, light);
    this._auras.add(aura);
    return aura;
  }

  /**
   * Her evolve aura (evolveAura.js): the sandbox's Evolve round her, following her, for its `impactTime`, then fading
   * out and gone. Drawn in the scene and kept running by this host; `size` times the sandbox's (0.9: her height).
   */
  evolveAura(size) {
    const aura = new EvolveAura(this.scene, this._feet, size);
    this._auras.add(aura);
    return aura;
  }

  /** Fetch every registered ability's assets and sounds now, before they are first cast (never rejects). */
  preloadAll() {
    return this.abilities.preload();
  }

  clear() {
    this.audio.stopAll();
    this.abilities.clear();
    this.variants.clear();
    this.prefabs.clear();
    this.decals.clear();
    this.fissures.clear();
    this.bursts.clear();
  }
}

/** A chest's aura asks for the soft particles' depth picture only within this many metres of the camera. */
const AURA_DEPTH_WITHIN = 45;
/** The sandbox's shake is in its own camera units; the game's rig takes a small 0..1 amount. */
const SHAKE_SCALE = 0.18;
/** The sandbox's grade pass, set neutral for the game (vignette, aberration, grain and colour are its look). */
const GAME_POST = { vignette: 0, chromaticAberration: 0, contrast: 1, saturation: 1, temperature: 0, lift: 0, gain: 1, grain: 0 };
/** Effects sit this far above the ground they were cast on, so their ground marks do not fight the terrain. */
const GROUND_LIFT = 0.06;

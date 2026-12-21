import { Ability, AbilityPhase } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

/**
 * Where the effect comes from: "流水·符文爆炸" (flowing water · rune explosion)
 * in the local kfang-fx library.
 *
 * `ringRadius` is the radius of the rune in the prefab's own units (a flat
 * billboard 6.17 across), so the effect can be scaled to whatever radius the
 * circle indicator measured out. `strikeAt` is when the rune bursts: most
 * layers start there. It is set rather than read, because one late layer
 * (a ring of droplets at 4 s) starts after it.
 */
export const RUNE_SOURCE = {
  entry: '3642e97aa88a0edef4cfc6d39bcbcd43',
  prefab: 'prefabs/de5f9ad945bfdda479fee12fbf2bc4da.json',
  ringRadius: 3.08,
  strikeAt: 3.0
};

let _assets = null;
let _preload = null;

/**
 * TIDE RUNE — the original effect, played from its own data.
 *
 * Nothing about the look is re-authored here: every layer of the Unity prefab
 * (its particle systems, materials, textures and meshes) is simulated and
 * shaded by `src/unityfx`, which ports Unity's particle modules and the pack's
 * UberFX and Warp shaders (the burst's refraction ripple goes through the
 * screen distortion pass). The ability only decides where it plays and when, and adds
 * what the sandbox has that a prefab does not: the cast flow, the light, the
 * flash and the camera shake.
 *
 *   1. **charge** (the travel phase): the prefab's first three seconds, the
 *      rune glowing on the floor in rings of water. The travel phase is a
 *      timer, so `advance` is overridden to run it.
 *   2. **burst** (the impact phase): three seconds in, the water column, the
 *      spray and the flash, with the light punch and the shake.
 *   3. **after** (the fade phase): the mist and the fading rune play out until
 *      the last particle is gone.
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts, aims and shakes, but draws nothing.
 */
export class RuneAbility extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_preload) {
      _preload = loadUnityFx(RUNE_SOURCE.entry, RUNE_SOURCE.prefab)
        .then((assets) => {
          _assets = assets;
        })
        .catch((error) => {
          console.warn(
            `Tide Rune: the effect could not be loaded from the local kfang-fx library (${error.message}). ` +
              'It is read by the dev server only; the ability will cast without visuals.'
          );
        });
    }
    return _preload;
  }

  constructor(context) {
    super('rune', context);
  }

  createShaders() {
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    if (_assets) this._buildEffect(_assets);
    else RuneAbility.preload().then(() => _assets && !this.effect && this._buildEffect(_assets));
    this._seed = 0;
  }

  _buildEffect(assets) {
    this.effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX, distortionLayer: LAYER.DISTORTION });
    this.effect.root.visible = false;
    this.group.add(this.effect.root);
    if (this.effect.unsupported.size) {
      console.info('Tide Rune: not played back:', [...this.effect.unsupported].join(', '));
    }
    if (this.isActive) this._startEffect();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, settings.rune.playbackSpeed);
  }

  /** Seconds of prefab time when the rune bursts. */
  get _strikeAt() {
    return RUNE_SOURCE.strikeAt;
  }

  get impactDuration() {
    return Math.max(0.05, settings.rune.impactTime / this._speed);
  }

  /** Until the last particle of the prefab is gone. */
  get fadeDuration() {
    const total = this.effect ? this.effect.duration : RUNE_SOURCE.strikeAt + 3;
    return Math.max(0.05, (total - this._strikeAt) / this._speed - this.impactDuration);
  }

  get instanceCount() {
    return this.effect ? this.effect.particleCount : 0;
  }

  /** Water light shimmers rather than flickers. Dim while it charges. */
  lightShimmer() {
    const t = this.age + this._seed;
    const flicker = 1 - 0.12 * (0.5 + 0.5 * Math.sin(t * 9.0) * Math.sin(t * 3.7));
    if (this.phase === AbilityPhase.TRAVEL) return settings.rune.chargeLight * (0.5 + 0.5 * this.u) * flicker;
    return flicker;
  }

  /**
   * The travel phase is the charge: nothing moves, the clock runs until the
   * rune bursts. `u` is how far through the charge it is.
   */
  advance() {
    const previous = this.u;
    this.u = saturate((this.age * this._speed) / this._strikeAt);
    this.front = this.u * this.length;
    this._placeLight();
    return this.u >= 1 && previous < 1;
  }

  _placeLight() {
    this.pointAt(1, this.position).setY(settings.rune.lightHeight);
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  onSpawn() {
    this._seed = Math.random() * 100;
    if (this.effect) this._startEffect();
  }

  _startEffect() {
    const c = settings.rune;
    const root = this.effect.root;
    this.pointAt(1, root.position).setY(c.groundHeight);
    root.scale.setScalar(Math.max(0.1, c.zoneRadius) / RUNE_SOURCE.ringRadius);
    this._syncLook();
    this.effect.play();
    // catch up if the cast began before the effect finished loading
    if (this.age > 0) this.effect.update(this.age * this._speed);
  }

  _step(dt) {
    if (!this.effect) return;
    this._syncLook();
    this.effect.update(dt * this._speed);
  }

  _syncLook() {
    const c = settings.rune;
    this.effect.setIntensity(c.intensity);
    this.effect.setSoftScale(c.softParticles);
    this.effect.setColorClip(c.colorClip);
  }

  onTravel(dt) {
    this._step(dt);
  }

  onImpact() {
    const c = settings.rune;
    const g = settings.global;
    this.ctx.shake.add(
      c.impactShake * g.explosionIntensity * g.cameraShake,
      1 / Math.max(0.1, c.shakeDuration),
      26
    );
    this.ctx.flash.trigger(getColor(c.colorFlash), c.impactFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 1.6 * g.explosionIntensity;
  }

  onFade(dt) {
    this._step(dt);
    this._placeLight();
  }

  onDestroy() {
    if (!this.effect) return;
    this.effect.clear();
    this.effect.root.visible = false;
  }

  dispose() {
    this.effect?.dispose();
    super.dispose();
  }
}

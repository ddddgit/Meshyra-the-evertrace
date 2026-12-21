import { Ability, AbilityPhase } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

/**
 * Where the effect comes from: "死亡寒冰·符文增益区域" (death frost · rune
 * buff zone) in the local kfang-fx library.
 *
 * `ringRadius` is the radius of the frozen circle it leaves, in the prefab's
 * own units (the ground disc is a 1.21-radius mesh drawn at size 2.2), so the
 * effect can be scaled to whatever radius the circle indicator measured out.
 * `strikeAt` is when the runes burst: most of the prefab's layers start then.
 */
export const FROSTRUNE_SOURCE = {
  entry: 'd7cd05e4520f288a6605a3126d59f615',
  prefab: 'prefabs/306d743f23d0689468ae2c84aedd6b86.json',
  ringRadius: 2.66,
  strikeAt: 1.05
};

let _assets = null;
let _preload = null;

/**
 * DEATHFROST RUNE — the original effect, played from its own data.
 *
 * Nothing about the look is re-authored here: every layer of the Unity prefab
 * (its particle systems, materials, textures and meshes) is simulated and
 * shaded by `src/unityfx`, which ports Unity's particle modules and the pack's
 * UberFX shader. The ability only decides where it plays and when, and adds
 * what the sandbox has that a prefab does not: the cast flow, the light, the
 * flash and the camera shake.
 *
 *   1. **runes** (the travel phase): a ring of ice runes writes itself round
 *      the circle, one rune after another, for the first second. The travel
 *      phase is a timer, so `advance` is overridden to run it.
 *   2. **burst** (the impact phase): the runes break in a flash, ice rays
 *      shoot up and a frozen pattern spreads over the ground, with the light
 *      punch and the shake.
 *   3. **after** (the fade phase): the frozen circle, the smoke and the
 *      frost fade until the last particle is gone.
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts, aims and shakes, but draws nothing.
 */
export class FrostRuneAbility extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_preload) {
      _preload = loadUnityFx(FROSTRUNE_SOURCE.entry, FROSTRUNE_SOURCE.prefab)
        .then((assets) => {
          _assets = assets;
        })
        .catch((error) => {
          console.warn(
            `Deathfrost Rune: the effect could not be loaded from the local kfang-fx library (${error.message}). ` +
              'It is read by the dev server only; the ability will cast without visuals.'
          );
        });
    }
    return _preload;
  }

  constructor(context) {
    super('frostrune', context);
  }

  createShaders() {
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    if (_assets) this._buildEffect(_assets);
    else FrostRuneAbility.preload().then(() => _assets && !this.effect && this._buildEffect(_assets));
    this._seed = 0;
  }

  _buildEffect(assets) {
    this.effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX, distortionLayer: LAYER.DISTORTION });
    this.effect.root.visible = false;
    this.group.add(this.effect.root);
    if (this.effect.unsupported.size) {
      console.info('Deathfrost Rune: modules not played back:', [...this.effect.unsupported].join(', '));
    }
    if (this.isActive) this._startEffect();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, settings.frostrune.playbackSpeed);
  }

  /** Seconds of prefab time when the runes burst. */
  get _strikeAt() {
    return FROSTRUNE_SOURCE.strikeAt;
  }

  get impactDuration() {
    return Math.max(0.05, settings.frostrune.impactTime / this._speed);
  }

  /** Until the last particle of the prefab is gone. */
  get fadeDuration() {
    const total = this.effect ? this.effect.duration : FROSTRUNE_SOURCE.strikeAt + 4;
    return Math.max(0.05, (total - this._strikeAt) / this._speed - this.impactDuration);
  }

  get instanceCount() {
    return this.effect ? this.effect.particleCount : 0;
  }

  /** A cold, faint glimmer. Dim while the runes are written. */
  lightShimmer() {
    const t = this.age + this._seed;
    const flicker = 1 - 0.12 * (0.5 + 0.5 * Math.sin(t * 9.0) * Math.sin(t * 3.7));
    if (this.phase === AbilityPhase.TRAVEL) return settings.frostrune.chargeLight * (0.5 + 0.5 * this.u) * flicker;
    return flicker;
  }

  /**
   * The travel phase is the runes being written: nothing moves, the clock
   * runs until they burst. `u` is how far through it is.
   */
  advance() {
    const previous = this.u;
    this.u = saturate((this.age * this._speed) / this._strikeAt);
    this.front = this.u * this.length;
    this._placeLight();
    return this.u >= 1 && previous < 1;
  }

  _placeLight() {
    this.pointAt(1, this.position).setY(settings.frostrune.lightHeight);
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  onSpawn() {
    this._seed = Math.random() * 100;
    if (this.effect) this._startEffect();
  }

  _startEffect() {
    const c = settings.frostrune;
    const root = this.effect.root;
    this.pointAt(1, root.position).setY(c.groundHeight);
    root.scale.setScalar(Math.max(0.1, c.zoneRadius) / FROSTRUNE_SOURCE.ringRadius);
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
    const c = settings.frostrune;
    this.effect.setIntensity(c.intensity);
    this.effect.setSoftScale(c.softParticles);
    this.effect.setColorClip(c.colorClip);
  }

  onTravel(dt) {
    this._step(dt);
  }

  onImpact() {
    const c = settings.frostrune;
    const g = settings.global;
    this.ctx.shake.add(
      c.impactShake * g.explosionIntensity * g.cameraShake,
      1 / Math.max(0.1, c.shakeDuration),
      30
    );
    this.ctx.flash.trigger(getColor(c.colorFlash), c.impactFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 1.5 * g.explosionIntensity;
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

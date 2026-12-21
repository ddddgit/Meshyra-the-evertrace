import { Ability, AbilityPhase } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

/**
 * Where the effect comes from: "冰霜·冰锥雨" (frost · icicle rain) in the
 * local kfang-fx library.
 *
 * `ringRadius` is how far from the prefab's centre the icicles land, in its
 * own units: they fall from a circle 2.82 in radius, slanting in along +X,
 * and come down about 0.7 behind the centre, so 3.5 holds them all. The frost
 * on the ground reaches a little further. `firstHitAt` is when the first
 * icicles reach the ground (6 m at 29 m/s), and `rainFor` how long the prefab
 * keeps dropping them.
 */
export const ICICLE_SOURCE = {
  entry: '53b4cc5e35add6b5d0f883012e615b26',
  prefab: 'prefabs/5bd5b3b997e43224087f1bc68d6d0670.json',
  ringRadius: 3.5,
  firstHitAt: 0.25,
  rainFor: 8.0
};

let _assets = null;
let _preload = null;

/**
 * ICICLE RAIN — the original effect, played from its own data.
 *
 * Every layer of the Unity prefab is simulated and shaded by `src/unityfx`:
 * the icicles are mesh particles that fall onto the prefab's collision plane,
 * and each one that lands fires the impact layers (flash, frost smoke, flecks,
 * shockwave, refraction ripple) as Collision and Death sub-emitters. The
 * ability decides where it plays, how long it rains, and adds the light, the
 * flash and the shake.
 *
 *   1. **falling** (the travel phase): the first icicles drop from the sky,
 *      a quarter of a second. The travel phase is a timer.
 *   2. **rain** (the impact phase): icicles keep landing in the circle for
 *      `rainTime` seconds; the prefab rains for at most eight.
 *   3. **after** (the fade phase): the frost and the last smoke play out
 *      until the last particle is gone.
 *
 * The rain slants in from the caster's side: the prefab drops its icicles
 * along +X, so the root turns that way to the cast direction.
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts, aims and shakes, but draws nothing.
 */
export class IcicleAbility extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_preload) {
      _preload = loadUnityFx(ICICLE_SOURCE.entry, ICICLE_SOURCE.prefab)
        .then((assets) => {
          _assets = assets;
        })
        .catch((error) => {
          console.warn(
            `Icicle Rain: the effect could not be loaded from the local kfang-fx library (${error.message}). ` +
              'It is read by the dev server only; the ability will cast without visuals.'
          );
        });
    }
    return _preload;
  }

  constructor(context) {
    super('icicle', context);
  }

  createShaders() {
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    if (_assets) this._buildEffect(_assets);
    else IcicleAbility.preload().then(() => _assets && !this.effect && this._buildEffect(_assets));
    this._seed = 0;
    this._stopped = false;
  }

  _buildEffect(assets) {
    this.effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX, distortionLayer: LAYER.DISTORTION });
    this.effect.root.visible = false;
    this.group.add(this.effect.root);
    if (this.effect.unsupported.size) {
      console.info('Icicle Rain: not played back:', [...this.effect.unsupported].join(', '));
    }
    if (this.isActive) this._startEffect();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, settings.icicle.playbackSpeed);
  }

  /** Prefab seconds of rain: the setting, within what the prefab drops. */
  get _rainTime() {
    return Math.min(ICICLE_SOURCE.rainFor, Math.max(0.25, settings.icicle.rainTime));
  }

  /** From the first icicle landing to the last. */
  get impactDuration() {
    return Math.max(0.05, this._rainTime / this._speed);
  }

  /** Until the last particle of the prefab is gone. */
  get fadeDuration() {
    const total = this.effect ? this.effect.duration : ICICLE_SOURCE.rainFor + 2.5;
    const end = ICICLE_SOURCE.firstHitAt + this._rainTime;
    return Math.max(0.05, (total - end) / this._speed);
  }

  get instanceCount() {
    return this.effect ? this.effect.particleCount : 0;
  }

  /**
   * A cold light that flickers a little with the hits. The rain is steady,
   * so the impact phase's built-in dimming (to 0.55 by its end) is undone.
   */
  lightShimmer() {
    const t = this.age + this._seed;
    const flicker = 1 - 0.18 * (0.5 + 0.5 * Math.sin(t * 23.0) * Math.sin(t * 7.3));
    if (this.phase === AbilityPhase.TRAVEL) return settings.icicle.chargeLight * flicker;
    if (this.phase === AbilityPhase.IMPACT) {
      const u = saturate(this.impactTime / this.impactDuration);
      return flicker / (1 - u * u * 0.45);
    }
    return flicker;
  }

  /**
   * The travel phase is the first icicles falling: nothing moves, the clock
   * runs until they land. `u` is how far through the fall it is.
   */
  advance() {
    const previous = this.u;
    this.u = saturate((this.age * this._speed) / ICICLE_SOURCE.firstHitAt);
    this.front = this.u * this.length;
    this._placeLight();
    return this.u >= 1 && previous < 1;
  }

  _placeLight() {
    this.pointAt(1, this.position).setY(settings.icicle.lightHeight);
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  onSpawn() {
    this._seed = Math.random() * 100;
    if (this.effect) this._startEffect();
  }

  _startEffect() {
    const c = settings.icicle;
    const root = this.effect.root;
    this.pointAt(1, root.position).setY(c.groundHeight);
    root.scale.setScalar(Math.max(0.1, c.zoneRadius) / ICICLE_SOURCE.ringRadius);
    // the prefab's +X (the way the icicles slant) along the cast, flat
    const d = this.direction;
    root.rotation.set(0, Math.hypot(d.x, d.z) > 1e-6 ? Math.atan2(-d.z, d.x) : 0, 0);
    this._syncLook();
    this._stopped = false;
    this.effect.play();
    // catch up if the cast began before the effect finished loading
    if (this.age > 0) this._step(this.age);
  }

  _step(dt) {
    if (!this.effect) return;
    this._syncLook();
    if (!this._stopped && this.effect.time >= this._rainTime) {
      // no more icicles; those in the air still land
      this.effect.stop();
      this._stopped = true;
    }
    this.effect.update(dt * this._speed);
  }

  _syncLook() {
    const c = settings.icicle;
    this.effect.setIntensity(c.intensity);
    this.effect.setSoftScale(c.softParticles);
    this.effect.setColorClip(c.colorClip);
  }

  onTravel(dt) {
    this._step(dt);
  }

  onImpact() {
    const c = settings.icicle;
    const g = settings.global;
    this.ctx.shake.add(
      c.impactShake * g.explosionIntensity * g.cameraShake,
      1 / Math.max(0.1, c.shakeDuration),
      30
    );
    this.ctx.flash.trigger(getColor(c.colorFlash), c.impactFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 1.3 * g.explosionIntensity;
  }

  /** Called through the impact phase (the rain) and the fade phase. */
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

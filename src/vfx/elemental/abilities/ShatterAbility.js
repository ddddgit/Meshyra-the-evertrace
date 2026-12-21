import { Ability } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

/**
 * Where the effect comes from: "雷暴·护盾破碎" (thunderstorm · shield
 * break) in the local kfang-fx library, from the Stormsurge pack (its UberFX
 * and Warp shaders are Piloto's, under the pack's own name).
 *
 * At its own scale the prefab is a bubble about 3 m across (a unit sphere
 * drawn at size 1.5 to 1.7), centred 1.4 m above its root: a shield round a
 * standing character, so the root goes at the caster's feet. `breakAt` is
 * the prefab's one late beat: the refraction shell and the white rings start
 * as the bubble bursts.
 */
export const SHATTER_SOURCE = {
  entry: 'f0f72699cf34220c686d711304a1f401',
  prefab: 'prefabs/Storm_Shield_Breaking.json',
  breakAt: 0.1
};

let _assets = null;
let _preload = null;

/**
 * SHIELD BREAK — the original effect, played from its own data, on the
 * caster: a crackling shield of lightning that bursts and scatters sparks.
 *
 * A self cast: the key is the cast, nothing is aimed (`CastShape.SELF`). The
 * prefab simulates in local space, so its root follows the caster and the
 * bubble moves with them. The sandbox adds the cast flow, the light, and a
 * flash and shake as it breaks.
 *
 *   1. **crackle** (the travel phase): lightning wraps the bubble, a tenth of
 *      a second. A timer, so `advance` is overridden to run it.
 *   2. **break** (the impact phase): the bubble flares and cracks apart.
 *   3. **after** (the fade phase): sparks and the last glow play out.
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts and lights, but draws nothing.
 */
export class ShatterAbility extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_preload) {
      _preload = loadUnityFx(SHATTER_SOURCE.entry, SHATTER_SOURCE.prefab)
        .then((assets) => {
          _assets = assets;
        })
        .catch((error) => {
          console.warn(
            `Shield Break: the effect could not be loaded from the local kfang-fx library (${error.message}). ` +
              'It is read by the dev server only; the ability will cast without visuals.'
          );
        });
    }
    return _preload;
  }

  constructor(context) {
    super('shatter', context);
  }

  createShaders() {
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    if (_assets) this._buildEffect(_assets);
    else ShatterAbility.preload().then(() => _assets && !this.effect && this._buildEffect(_assets));
    this._seed = 0;
  }

  _buildEffect(assets) {
    this.effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX, distortionLayer: LAYER.DISTORTION });
    this.effect.root.visible = false;
    this.group.add(this.effect.root);
    if (this.effect.unsupported.size) {
      console.info('Shield Break: not played back:', [...this.effect.unsupported].join(', '));
    }
    if (this.isActive) this._startEffect();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, settings.shatter.playbackSpeed);
  }

  get impactDuration() {
    return Math.max(0.05, settings.shatter.impactTime / this._speed);
  }

  /** Until the last particle of the prefab is gone. */
  get fadeDuration() {
    const total = this.effect ? this.effect.duration : 2;
    return Math.max(0.05, (total - SHATTER_SOURCE.breakAt) / this._speed - this.impactDuration);
  }

  get instanceCount() {
    return this.effect ? this.effect.particleCount : 0;
  }

  /** Lightning: a hard, fast flicker. */
  lightShimmer() {
    const t = this.age + this._seed;
    return 1 - 0.35 * (0.5 + 0.5 * Math.sin(t * 41.0) * Math.sin(t * 17.3));
  }

  /** The travel phase is the crackle: nothing moves, the clock runs to the break. */
  advance() {
    const previous = this.u;
    this.u = saturate((this.age * this._speed) / SHATTER_SOURCE.breakAt);
    this.front = this.u * this.length;
    return this.u >= 1 && previous < 1;
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  onSpawn() {
    this._seed = Math.random() * 100;
    this._follow();
    if (this.effect) this._startEffect();
  }

  _startEffect() {
    this._follow();
    this._syncLook();
    this.effect.play();
    // catch up if the cast began before the effect finished loading
    if (this.age > 0) this.effect.update(this.age * this._speed);
  }

  /**
   * Stay on the caster: the bubble, and the light inside it. Without a
   * character (a test page) it stays where it was cast.
   */
  _follow() {
    const c = settings.shatter;
    const at = this.ctx.character?.position ?? this.origin;
    if (this.effect) {
      this.effect.root.position.set(at.x, c.groundHeight, at.z);
      this.effect.root.scale.setScalar(Math.max(0.05, c.scale));
    }
    this.position.set(at.x, c.lightHeight, at.z);
  }

  _step(dt) {
    this._follow();
    if (!this.effect) return;
    this._syncLook();
    this.effect.update(dt * this._speed);
  }

  _syncLook() {
    const c = settings.shatter;
    this.effect.setIntensity(c.intensity);
    this.effect.setSoftScale(c.softParticles);
    this.effect.setColorClip(c.colorClip);
  }

  onTravel(dt) {
    this._step(dt);
  }

  onImpact() {
    const c = settings.shatter;
    const g = settings.global;
    this.ctx.shake.add(c.breakShake * g.explosionIntensity * g.cameraShake, 1 / Math.max(0.1, c.shakeDuration), 28);
    this.ctx.flash.trigger(getColor(c.colorFlash), c.breakFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 1.5 * g.explosionIntensity;
  }

  /** Called through the impact and the fade phase. */
  onFade(dt) {
    this._step(dt);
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

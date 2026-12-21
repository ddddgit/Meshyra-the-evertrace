import { Ability, AbilityPhase } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

/**
 * Where the effect comes from: "死灵·漩涡" (necromancy · vortex) in the local
 * kfang-fx library.
 *
 * `ringRadius` is the vortex's outer edge in the prefab's own units: its
 * widest disc (the edge layer) is a 0.45-radius mesh drawn at size 10. The
 * vortex discs appear at `openAt` and hold for `holdFor` seconds of prefab
 * time; after that they and the smoke die out over about two more.
 */
export const VORTEX_SOURCE = {
  entry: 'e003eddca21f3c6247a63a6bbbda6c17',
  prefab: 'prefabs/0402341cce5e19144b50996fa83c902e.json',
  ringRadius: 4.5,
  openAt: 0.1,
  holdFor: 8.0
};

let _assets = null;
let _preload = null;

/**
 * NECRO VORTEX — the original effect, played from its own data.
 *
 * Every layer of the Unity prefab is simulated and shaded by `src/unityfx`:
 * a flash and a puff of smoke where it opens, then a teal whirlpool of
 * stacked discs turning on the ground, a spiral of wind over it, star dust
 * and smoke drifting round, all inside a wide dark haze. The ability decides
 * where it opens and adds the light, the flash and the shake.
 *
 *   1. **open** (the travel phase): the flash, a tenth of a second.
 *   2. **hold** (the impact phase): the vortex turns for eight seconds.
 *   3. **close** (the fade phase): the discs and smoke fade out.
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts, aims and shakes, but draws nothing.
 */
export class VortexAbility extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_preload) {
      _preload = loadUnityFx(VORTEX_SOURCE.entry, VORTEX_SOURCE.prefab)
        .then((assets) => {
          _assets = assets;
        })
        .catch((error) => {
          console.warn(
            `Necro Vortex: the effect could not be loaded from the local kfang-fx library (${error.message}). ` +
              'It is read by the dev server only; the ability will cast without visuals.'
          );
        });
    }
    return _preload;
  }

  constructor(context) {
    super('vortex', context);
  }

  createShaders() {
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    if (_assets) this._buildEffect(_assets);
    else VortexAbility.preload().then(() => _assets && !this.effect && this._buildEffect(_assets));
    this._seed = 0;
  }

  _buildEffect(assets) {
    this.effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX, distortionLayer: LAYER.DISTORTION });
    this.effect.root.visible = false;
    this.group.add(this.effect.root);
    if (this.effect.unsupported.size) {
      console.info('Necro Vortex: not played back:', [...this.effect.unsupported].join(', '));
    }
    if (this.isActive) this._startEffect();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, settings.vortex.playbackSpeed);
  }

  /** While the vortex turns. */
  get impactDuration() {
    return Math.max(0.05, (VORTEX_SOURCE.holdFor - VORTEX_SOURCE.openAt) / this._speed);
  }

  /** Until the last particle of the prefab is gone. */
  get fadeDuration() {
    const total = this.effect ? this.effect.duration : VORTEX_SOURCE.holdFor + 3;
    return Math.max(0.05, (total - VORTEX_SOURCE.holdFor) / this._speed);
  }

  get instanceCount() {
    return this.effect ? this.effect.particleCount : 0;
  }

  /**
   * A slow, uneasy pulse. The vortex holds steady, so the impact phase's
   * built-in dimming (to 0.55 by its end) is undone.
   */
  lightShimmer() {
    const t = this.age + this._seed;
    const pulse = 1 - 0.2 * (0.5 + 0.5 * Math.sin(t * 2.7) * Math.sin(t * 1.3 + 1.0));
    if (this.phase === AbilityPhase.IMPACT) {
      const u = saturate(this.impactTime / this.impactDuration);
      return pulse / (1 - u * u * 0.45);
    }
    return pulse;
  }

  /** The travel phase is the opening flash: nothing moves, the clock runs. */
  advance() {
    const previous = this.u;
    this.u = saturate((this.age * this._speed) / VORTEX_SOURCE.openAt);
    this.front = this.u * this.length;
    this._placeLight();
    return this.u >= 1 && previous < 1;
  }

  _placeLight() {
    this.pointAt(1, this.position).setY(settings.vortex.lightHeight);
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  onSpawn() {
    this._seed = Math.random() * 100;
    if (this.effect) this._startEffect();
  }

  _startEffect() {
    const c = settings.vortex;
    const root = this.effect.root;
    this.pointAt(1, root.position).setY(c.groundHeight);
    root.scale.setScalar(Math.max(0.1, c.zoneRadius) / VORTEX_SOURCE.ringRadius);
    root.rotation.set(0, 0, 0);
    this._syncLook();
    this.effect.play();
    // catch up if the cast began before the effect finished loading
    if (this.age > 0) this._step(this.age);
  }

  _step(dt) {
    if (!this.effect) return;
    this._syncLook();
    this.effect.update(dt * this._speed);
  }

  _syncLook() {
    const c = settings.vortex;
    this.effect.setIntensity(c.intensity);
    this.effect.setSoftScale(c.softParticles);
    this.effect.setColorClip(c.colorClip);
  }

  onTravel(dt) {
    this._step(dt);
  }

  onImpact() {
    const c = settings.vortex;
    const g = settings.global;
    this.ctx.shake.add(
      c.impactShake * g.explosionIntensity * g.cameraShake,
      1 / Math.max(0.1, c.shakeDuration),
      30
    );
    this.ctx.flash.trigger(getColor(c.colorFlash), c.impactFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 1.2 * g.explosionIntensity;
  }

  /** Called through the impact phase (the hold) and the fade phase. */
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

import { Ability } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

/**
 * Where the effect comes from: "流水·水流护盾" (flowing water · water-flow
 * shield) in the local kfang-fx library, the same UberFX pack as Tide Rune.
 *
 * At its own scale the prefab is an 8 m dome of water (a unit sphere mesh
 * drawn at size 4, centred 1.86 m up, sunk into a glowing pool), which the
 * ability scales down to `settings.shield.scale`. `formedAt` is the prefab's
 * one late beat: the splash is over, and bubbles, sparks and ripples start.
 */
export const SHIELD_SOURCE = {
  entry: '403d979cf56e0d3ccb66f132059eafcc',
  prefab: 'prefabs/be75b5a0870b6a540a172e5b0a680bab.json',
  formedAt: 0.5,
  // layers left out at the user's request (2026-12-12): the bubbles rising
  // inside the dome like breath
  omit: ['Bubbles_ADD']
};

let _assets = null;
let _preload = null;

/**
 * WATER SHIELD — the original effect, played from its own data, around the
 * caster.
 *
 * A self cast: the key is the cast, nothing is aimed (`CastShape.SELF`). The
 * prefab is local-space throughout, so its root follows the caster every
 * frame and the whole dome moves with them. The sandbox adds the cast flow,
 * the light, a small flash and shake as the dome forms.
 *
 *   1. **form** (the travel phase): the splash, while the sphere swells to
 *      full size. A timer, so `advance` is overridden to run it.
 *   2. **hold** (the impact phase): from the beat at `formedAt` until the
 *      sphere's ten-second life runs out. The light eases down as it ages.
 *   3. **after** (the fade phase): the last bubbles and foam play out.
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts and lights, but draws nothing.
 */
export class ShieldAbility extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_preload) {
      _preload = loadUnityFx(SHIELD_SOURCE.entry, SHIELD_SOURCE.prefab)
        .then((assets) => {
          _assets = assets;
        })
        .catch((error) => {
          console.warn(
            `Water Shield: the effect could not be loaded from the local kfang-fx library (${error.message}). ` +
              'It is read by the dev server only; the ability will cast without visuals.'
          );
        });
    }
    return _preload;
  }

  constructor(context) {
    super('shield', context);
  }

  createShaders() {
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    if (_assets) this._buildEffect(_assets);
    else ShieldAbility.preload().then(() => _assets && !this.effect && this._buildEffect(_assets));
    this._seed = 0;
  }

  _buildEffect(assets) {
    this.effect = new UnityFxEffect(assets, {
      renderOrder: 20,
      layer: LAYER.VFX,
      distortionLayer: LAYER.DISTORTION,
      omit: SHIELD_SOURCE.omit
    });
    this.effect.root.visible = false;
    this.group.add(this.effect.root);
    if (this.effect.unsupported.size) {
      console.info('Water Shield: not played back:', [...this.effect.unsupported].join(', '));
    }
    if (this.isActive) this._startEffect();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, settings.shield.playbackSpeed);
  }

  /** The hold: from the beat until the dome's own life (its longest-lived mesh layer) is over. */
  get impactDuration() {
    return Math.max(0.05, (settings.shield.holdUntil - SHIELD_SOURCE.formedAt) / this._speed);
  }

  /** Until the last particle of the prefab is gone. */
  get fadeDuration() {
    const total = this.effect ? this.effect.duration : settings.shield.holdUntil + 3;
    return Math.max(0.05, (total - settings.shield.holdUntil) / this._speed);
  }

  get instanceCount() {
    return this.effect ? this.effect.particleCount : 0;
  }

  /** Water light shimmers rather than flickers. */
  lightShimmer() {
    const t = this.age + this._seed;
    return 1 - 0.12 * (0.5 + 0.5 * Math.sin(t * 7.0) * Math.sin(t * 2.9));
  }

  /** The travel phase is the forming: nothing moves, the clock runs to the beat. */
  advance() {
    const previous = this.u;
    this.u = saturate((this.age * this._speed) / SHIELD_SOURCE.formedAt);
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
   * Stay on the caster: the dome, and the light inside it. Without a
   * character (a test page) it stays where it was cast.
   */
  _follow() {
    const c = settings.shield;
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
    const c = settings.shield;
    this.effect.setIntensity(c.intensity);
    this.effect.setSoftScale(c.softParticles);
    this.effect.setColorClip(c.colorClip);
  }

  onTravel(dt) {
    this._step(dt);
  }

  onImpact() {
    const c = settings.shield;
    const g = settings.global;
    this.ctx.shake.add(c.formShake * g.explosionIntensity * g.cameraShake, 1 / Math.max(0.1, c.shakeDuration), 18);
    this.ctx.flash.trigger(getColor(c.colorFlash), c.formFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 0.8 * g.explosionIntensity;
  }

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

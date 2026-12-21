import { Ability, AbilityPhase } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

/**
 * Where the effect comes from: "03 雷电·圆形范围预警（蓝）" (thunder · circular
 * area warning, blue) in the local kfang-fx library.
 *
 * `ringRadius` is the radius of its warning ring in the prefab's own units
 * (the ring mesh is a unit disc drawn at size 3.08), so the effect can be
 * scaled to whatever radius the circle indicator measured out.
 */
export const SIGIL_SOURCE = {
  entry: '9f79ced2a144de9f239681f61dea3ff6',
  prefab: 'prefabs/dd3dec0d0d199db409d0c6f25835adfe.json',
  ringRadius: 3.08
};

/** When the prefab's strike beat starts, if it could not be read. */
const DEFAULT_STRIKE_AT = 3.0;

let _assets = null;
let _preload = null;

/**
 * STORM SIGIL — the original effect, played from its own data.
 *
 * Nothing about the look is re-authored here: every layer of the Unity prefab
 * (its particle systems, materials, textures and meshes) is simulated and
 * shaded by `src/unityfx`, which ports Unity's particle modules and the pack's
 * UberFX shader. The ability only decides where it plays and when, and adds
 * what the sandbox has that a prefab does not: the cast flow, the light, the
 * flash and the camera shake.
 *
 *   1. **warning** (the travel phase): the prefab's first three seconds, the
 *      circle charging on the floor. The travel phase is a timer, so
 *      `advance` is overridden to run it.
 *   2. **strike** (the impact phase): the prefab's last beat, which starts
 *      three seconds in, with the light punch and the shake.
 *   3. **after** (the fade phase): what is left plays out until the last
 *      particle is gone.
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts, aims and shakes, but draws nothing.
 */
export class SigilAbility extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_preload) {
      _preload = loadUnityFx(SIGIL_SOURCE.entry, SIGIL_SOURCE.prefab)
        .then((assets) => {
          _assets = assets;
        })
        .catch((error) => {
          console.warn(
            `Storm Sigil: the effect could not be loaded from the local kfang-fx library (${error.message}). ` +
              'It is read by the dev server only; the ability will cast without visuals.'
          );
        });
    }
    return _preload;
  }

  constructor(context) {
    super('sigil', context);
  }

  createShaders() {
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    if (_assets) this._buildEffect(_assets);
    else SigilAbility.preload().then(() => _assets && !this.effect && this._buildEffect(_assets));
    this._seed = 0;
  }

  _buildEffect(assets) {
    this.effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX });
    this.effect.root.visible = false;
    this.group.add(this.effect.root);
    if (this.effect.unsupported.size) {
      console.info('Storm Sigil: modules not played back:', [...this.effect.unsupported].join(', '));
    }
    if (this.isActive) this._startEffect();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, settings.sigil.playbackSpeed);
  }

  /** Seconds of prefab time when the strike begins. */
  get _strikeAt() {
    return this.effect?.lastDelay || DEFAULT_STRIKE_AT;
  }

  get impactDuration() {
    return Math.max(0.05, settings.sigil.impactTime / this._speed);
  }

  /** Until the last particle of the prefab is gone. */
  get fadeDuration() {
    const total = this.effect ? this.effect.duration : DEFAULT_STRIKE_AT + 3;
    return Math.max(0.05, (total - this._strikeAt) / this._speed - this.impactDuration);
  }

  get instanceCount() {
    return this.effect ? this.effect.particleCount : 0;
  }

  /** Current flickers, stepped rather than smooth. Dim while it charges. */
  lightShimmer() {
    const step = Math.floor(this.age * 24);
    const noise = Math.abs(Math.sin(step * 127.1 + this._seed) * 43758.5453) % 1;
    const flicker = 1 - 0.25 * noise;
    if (this.phase === AbilityPhase.TRAVEL) return settings.sigil.chargeLight * (0.5 + 0.5 * this.u) * flicker;
    return flicker;
  }

  /**
   * The travel phase is the warning: nothing moves, the clock runs until the
   * prefab's strike beat. `u` is how far through the warning it is.
   */
  advance() {
    const previous = this.u;
    this.u = saturate((this.age * this._speed) / this._strikeAt);
    this.front = this.u * this.length;
    this._placeLight();
    return this.u >= 1 && previous < 1;
  }

  _placeLight() {
    this.pointAt(1, this.position).setY(settings.sigil.lightHeight);
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  onSpawn() {
    this._seed = Math.random() * 100;
    if (this.effect) this._startEffect();
  }

  _startEffect() {
    const c = settings.sigil;
    const root = this.effect.root;
    this.pointAt(1, root.position).setY(c.groundHeight);
    root.scale.setScalar(Math.max(0.1, c.zoneRadius) / SIGIL_SOURCE.ringRadius);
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
    const c = settings.sigil;
    this.effect.setIntensity(c.intensity);
    this.effect.setSoftScale(c.softParticles);
    this.effect.setColorClip(c.colorClip);
  }

  onTravel(dt) {
    this._step(dt);
  }

  onImpact() {
    const c = settings.sigil;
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

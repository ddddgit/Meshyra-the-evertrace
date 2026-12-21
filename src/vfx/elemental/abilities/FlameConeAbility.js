import { Vector3 } from 'three';
import { Ability, AbilityPhase } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

/**
 * Where the effect comes from: "红焰·锥形爆炸" (red flame · cone explosion)
 * in the local kfang-fx library, the same UberFX pack as Tide Rune.
 *
 * One prefab: a blast of flame fans out from its origin along its +Z (every
 * moving layer flies 0 to 26–35 m/s in Z, spread evenly in X), and leaves a
 * scorched wedge on the ground, two flat decals 16–18 m long, full of embers
 * that glow out over a few seconds. Nearly every layer starts at 0; the
 * survey's late beat, 0.1 s, is where the blast counts as landing.
 */
export const FLAMECONE_SOURCE = {
  entry: '8094c12b169b630395c91489a434f398',
  prefab: 'prefabs/0d247de4b7492a7449b195159a3eaab2.json',
  blastAt: 0.1
};

let _assets = null;
let _preload = null;

const _aim = new Vector3();

/**
 * FLAME CONE — the original effect, played from its own data.
 *
 * A line cast: the prefab's origin goes on the floor just in front of the
 * caster and its +Z along the aim, level, so the cone of fire blows out the
 * way they face. The cone is as long as the prefab draws it; the aim only
 * sets its direction.
 *
 *   1. **ignite** (the travel phase): the first tenth of a second, the flash
 *      at the apex. A timer, so `advance` is overridden to run it.
 *   2. **blast** (the impact phase): the flames roll out with the light
 *      punch, the flash and the shake.
 *   3. **embers** (the fade phase): the scorched wedge and its embers glow
 *      out, and the last flames die.
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts, lights and shakes, but draws nothing.
 */
export class FlameConeAbility extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_preload) {
      _preload = loadUnityFx(FLAMECONE_SOURCE.entry, FLAMECONE_SOURCE.prefab)
        .then((assets) => {
          _assets = assets;
        })
        .catch((error) => {
          console.warn(
            `Flame Cone: the effect could not be loaded from the local kfang-fx library (${error.message}). ` +
              'It is read by the dev server only; the ability will cast without visuals.'
          );
        });
    }
    return _preload;
  }

  constructor(context) {
    super('cone', context);
  }

  createShaders() {
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    if (_assets) this._buildEffect(_assets);
    else FlameConeAbility.preload().then(() => _assets && !this.effect && this._buildEffect(_assets));
    this._seed = 0;
  }

  _buildEffect(assets) {
    this.effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX, distortionLayer: LAYER.DISTORTION });
    this.effect.root.visible = false;
    this.group.add(this.effect.root);
    if (this.effect.unsupported.size) {
      console.info('Flame Cone: not played back:', [...this.effect.unsupported].join(', '));
    }
    if (this.isActive) this._startEffect();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, settings.cone.playbackSpeed);
  }

  /** The blast: from the moment it lands for as long as the flames roll. */
  get impactDuration() {
    return Math.max(0.05, settings.cone.blastTime / this._speed);
  }

  /** Until the last ember of the prefab is gone. */
  get fadeDuration() {
    const c = settings.cone;
    const total = this.effect ? this.effect.duration : FLAMECONE_SOURCE.blastAt + c.blastTime + 4;
    return Math.max(0.05, (total - FLAMECONE_SOURCE.blastAt - c.blastTime) / this._speed);
  }

  get instanceCount() {
    return this.effect ? this.effect.particleCount : 0;
  }

  /** Fire flickers fast while it burns, then smoulders as the embers cool. */
  lightShimmer() {
    const t = this.age + this._seed;
    const flicker = 1 - 0.25 * (0.5 + 0.5 * Math.sin(t * 23.0) * Math.sin(t * 7.3));
    if (this.phase === AbilityPhase.TRAVEL) return settings.cone.igniteLight * flicker;
    if (this.phase === AbilityPhase.FADE) {
      // the base dims the light over the fade; the embers keep a low glow
      return flicker * (0.6 + 0.4 * Math.sin(t * 2.1) * Math.sin(t * 1.3));
    }
    return flicker;
  }

  /** The travel phase is the ignition: nothing moves, the clock runs to the beat. */
  advance() {
    const previous = this.u;
    this.u = saturate((this.age * this._speed) / FLAMECONE_SOURCE.blastAt);
    this.front = this.u * this.length;
    return this.u >= 1 && previous < 1;
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  /** The cone's apex: on the floor, just in front of the caster. */
  _apex(out) {
    const c = settings.cone;
    return out
      .copy(this.origin)
      .addScaledVector(this.direction, c.apexForward)
      .setY(c.groundHeight);
  }

  /** The light sits out in the flames, part way along the cone. */
  _lightPoint(out) {
    const c = settings.cone;
    return this._apex(out)
      .addScaledVector(this.direction, c.lightAhead * Math.max(0.05, c.scale))
      .setY(c.lightHeight);
  }

  onSpawn() {
    this._seed = Math.random() * 100;
    this._lightPoint(this.position);
    if (this.effect) this._startEffect();
  }

  _startEffect() {
    const root = this.effect.root;
    this._apex(root.position);
    // the prefab blows out along its +Z; keep it level
    _aim.copy(this.direction).setY(0);
    if (_aim.lengthSq() < 1e-8) _aim.set(0, 0, 1);
    root.lookAt(_aim.normalize().add(root.position));
    root.scale.setScalar(Math.max(0.05, settings.cone.scale));
    this._syncLook();
    this.effect.play();
    // catch up if the cast began before the effect finished loading
    if (this.age > 0) this.effect.update(this.age * this._speed);
  }

  _step(dt) {
    if (!this.effect) return;
    this._lightPoint(this.position);
    this._syncLook();
    this.effect.update(dt * this._speed);
  }

  _syncLook() {
    const c = settings.cone;
    this.effect.setIntensity(c.intensity);
    this.effect.setSoftScale(c.softParticles);
    this.effect.setColorClip(c.colorClip);
  }

  onTravel(dt) {
    this._step(dt);
  }

  onImpact() {
    const c = settings.cone;
    const g = settings.global;
    this.ctx.shake.add(c.blastShake * g.explosionIntensity * g.cameraShake, 1 / Math.max(0.1, c.shakeDuration), 22);
    this.ctx.flash.trigger(getColor(c.colorFlash), c.blastFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 1.5 * g.explosionIntensity;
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

import { Vector3 } from 'three';
import { Ability, AbilityPhase } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

/**
 * Where the effect comes from: "流水·水流光束" (flowing water · water-stream
 * beam) in the local kfang-fx library, the same UberFX pack as Tide Rune and
 * Water Shield.
 *
 * One prefab: water gathers at its origin for three seconds, then a beam
 * some forty metres long fires along the prefab's +Z (its stretched streaks
 * run back from particles moving towards −Z, and its smoke flies to +Z) and
 * holds for about three seconds. `fireAt` is that beat.
 */
export const TORRENT_SOURCE = {
  entry: '146927945024772400ba581391c0d033',
  prefab: 'prefabs/0f2555fc01a3e8841ad40bce6762e71c.json',
  fireAt: 3.0
};

let _assets = null;
let _preload = null;

const _aim = new Vector3();

/**
 * TORRENT BEAM — the original effect, played from its own data.
 *
 * A line cast: the prefab's origin is put at the caster's hand and its +Z
 * along the aim, level, so the beam fires straight out. The beam is as long
 * as the prefab draws it, past the aimed point; the line only sets direction.
 *
 *   1. **charge** (the travel phase): the prefab's first three seconds, water
 *      gathering at the hand. A timer, so `advance` is overridden to run it.
 *   2. **beam** (the impact phase): the beam fires with the light punch, the
 *      flash and the shake, and holds.
 *   3. **after** (the fade phase): the beam thins out and the last spray dies.
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts, lights and shakes, but draws nothing.
 */
export class TorrentAbility extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_preload) {
      _preload = loadUnityFx(TORRENT_SOURCE.entry, TORRENT_SOURCE.prefab)
        .then((assets) => {
          _assets = assets;
        })
        .catch((error) => {
          console.warn(
            `Torrent Beam: the effect could not be loaded from the local kfang-fx library (${error.message}). ` +
              'It is read by the dev server only; the ability will cast without visuals.'
          );
        });
    }
    return _preload;
  }

  constructor(context) {
    super('torrent', context);
  }

  createShaders() {
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    if (_assets) this._buildEffect(_assets);
    else TorrentAbility.preload().then(() => _assets && !this.effect && this._buildEffect(_assets));
    this._seed = 0;
  }

  _buildEffect(assets) {
    this.effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX, distortionLayer: LAYER.DISTORTION });
    this.effect.root.visible = false;
    this.group.add(this.effect.root);
    if (this.effect.unsupported.size) {
      console.info('Torrent Beam: not played back:', [...this.effect.unsupported].join(', '));
    }
    if (this.isActive) this._startEffect();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, settings.torrent.playbackSpeed);
  }

  /** The beam: from the moment it fires for as long as it holds. */
  get impactDuration() {
    return Math.max(0.05, settings.torrent.beamTime / this._speed);
  }

  /** Until the last particle of the prefab is gone. */
  get fadeDuration() {
    const c = settings.torrent;
    const total = this.effect ? this.effect.duration : TORRENT_SOURCE.fireAt + c.beamTime + 1;
    return Math.max(0.05, (total - TORRENT_SOURCE.fireAt - c.beamTime) / this._speed);
  }

  get instanceCount() {
    return this.effect ? this.effect.particleCount : 0;
  }

  /** Water light shimmers rather than flickers. Dim while it charges. */
  lightShimmer() {
    const t = this.age + this._seed;
    const flicker = 1 - 0.12 * (0.5 + 0.5 * Math.sin(t * 9.0) * Math.sin(t * 3.7));
    if (this.phase === AbilityPhase.TRAVEL) return settings.torrent.chargeLight * (0.4 + 0.6 * this.u) * flicker;
    return flicker;
  }

  /** The travel phase is the charge: nothing moves, the clock runs to the beat. */
  advance() {
    const previous = this.u;
    this.u = saturate((this.age * this._speed) / TORRENT_SOURCE.fireAt);
    this.front = this.u * this.length;
    return this.u >= 1 && previous < 1;
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  /** Where the beam leaves: in front of the caster, at hand height. */
  _handPoint(out) {
    const c = settings.torrent;
    return out
      .copy(this.origin)
      .addScaledVector(this.direction, c.handForward)
      .addScaledVector(this.side, c.handSide)
      .setY(c.handHeight);
  }

  onSpawn() {
    this._seed = Math.random() * 100;
    this._handPoint(this.position);
    if (this.effect) this._startEffect();
  }

  _startEffect() {
    const root = this.effect.root;
    this._handPoint(root.position);
    // the prefab fires along its +Z
    root.lookAt(_aim.copy(root.position).add(this.direction));
    root.scale.setScalar(Math.max(0.05, settings.torrent.scale));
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
    const c = settings.torrent;
    this.effect.setIntensity(c.intensity);
    this.effect.setSoftScale(c.softParticles);
    this.effect.setColorClip(c.colorClip);
  }

  onTravel(dt) {
    this._step(dt);
  }

  onImpact() {
    const c = settings.torrent;
    const g = settings.global;
    this.ctx.shake.add(c.fireShake * g.explosionIntensity * g.cameraShake, 1 / Math.max(0.1, c.shakeDuration), 22);
    this.ctx.flash.trigger(getColor(c.colorFlash), c.fireFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 1.2 * g.explosionIntensity;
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

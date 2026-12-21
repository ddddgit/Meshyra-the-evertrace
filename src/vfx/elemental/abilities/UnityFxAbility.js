import { Vector3 } from 'three';
import { Ability, AbilityPhase } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

/**
 * Where a one-prefab effect is played.
 *
 *   ZONE  — on the floor at the aimed point (a far cast, `CastShape.ZONE`),
 *           scaled so the prefab's `ringRadius` lands on `zoneRadius`.
 *   SELF  — on the floor at the caster (`CastShape.SELF`). With
 *           `SOURCE.follow` it stays on them, like a shield; without, it stays
 *           where it was cast, like a nova.
 *   HAND  — at the hand, the prefab's +Z along the aim: a beam. With
 *           `SOURCE.follow` it is held in the right hand and moves with it
 *           (a flame cupped in the hand while casting).
 *   FRONT — on the floor just in front of the caster, +Z along the aim and
 *           kept level: a slash or a cone.
 *   TARGET — at the aimed point, `groundHeight` up, +Z turned back towards
 *           the caster: a hit played on its own (the packs author a hit's +Z
 *           as the surface normal, facing whoever fired).
 */
export const Place = Object.freeze({ ZONE: 'zone', SELF: 'self', HAND: 'hand', FRONT: 'front', TARGET: 'target' });

const _aim = new Vector3();
const _at = new Vector3();

/** Loaded assets per subclass: { promise, assets }. */
const _loaded = new Map();

/**
 * An effect played whole from one prefab of a KFANG pack. Subclasses give
 * `static SOURCE` and `static LABEL` and call `super('<element>', context)`;
 * their settings block is `settings.<element>` and their editor folder comes
 * from `Editor#_buildUnityFx`. Tide Rune, Water Shield and Torrent Beam are
 * the hand-written forms of the same thing.
 *
 * The look is not re-authored: the prefab is simulated and shaded by
 * `src/unityfx`. The ability decides where and when it plays, and adds what
 * the sandbox has that a prefab does not: the cast, the light, the flash and
 * the camera shake. Its phases map onto the prefab's clock:
 *
 *   1. **travel** is a timer that runs until `SOURCE.beat`, the prefab second
 *      most layers start on (a charge, a wind-up; nothing moves). At 0 the
 *      effect strikes on the first frame;
 *   2. **impact** lasts `impactTime` prefab seconds after the beat (the light
 *      punch, the flash, the shake; a shield holds for it);
 *   3. **fade** runs until the last particle of the prefab is gone.
 *
 * `SOURCE`: `entry`, `prefab` (under extracted/), `beat`, `place` (see
 * `Place`), and as needed `ringRadius` (ZONE: the ring's radius in prefab
 * units), `follow` (SELF), `colorSpace` (see loadUnityFx) and `omit` (layer
 * names not to play) and `aftershocks` (later prefab seconds where it bursts
 * again: each gets the impact's flash and shake). `loops: true` is for a
 * prefab that plays for ever (宝箱开启's glowing chest, every layer looping):
 * the impact phase holds it for `impactTime` prefab seconds, then it stops
 * emitting and fades out over `fadeOut` prefab seconds, its transparent
 * layers fading and its meshes sinking into the floor
 * (UnityFxEffect#setFade). Without it, looping layers would play on until
 * the cast is cleared. `pbrLights` overrides some of the lit PBR graphs'
 * stand-in lights for this effect ({key, keyDir, ambient, reflect}).
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts and shakes, but draws nothing.
 */
export class UnityFxAbility extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_loaded.has(this)) {
      const record = { promise: null, assets: null };
      const { entry, prefab, colorSpace } = this.SOURCE;
      const label = this.LABEL;
      record.promise = loadUnityFx(entry, prefab, { colorSpace })
        .then((assets) => {
          record.assets = assets;
        })
        .catch((error) => {
          console.warn(
            `${label}: the effect could not be loaded from the local kfang-fx library (${error.message}). ` +
              'It is read by the dev server only; the ability will cast without visuals.'
          );
        });
      _loaded.set(this, record);
    }
    return _loaded.get(this).promise;
  }

  /** This subclass's loaded assets, or null until they arrive. */
  static get assets() {
    return _loaded.get(this)?.assets ?? null;
  }

  createShaders() {
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    this._seed = 0;
    this._anchor = new Vector3();
    const type = this.constructor;
    if (type.assets) this._buildEffect(type.assets);
    else type.preload().then(() => type.assets && !this.effect && this._buildEffect(type.assets));
  }

  _buildEffect(assets) {
    const source = this.constructor.SOURCE;
    this.effect = new UnityFxEffect(assets, {
      renderOrder: 20,
      layer: LAYER.VFX,
      distortionLayer: LAYER.DISTORTION,
      omit: source.omit ?? [],
      pbrLights: source.pbrLights
    });
    this.effect.root.visible = false;
    this.group.add(this.effect.root);
    if (this.effect.unsupported.size) {
      console.info(`${this.constructor.LABEL}: not played back:`, [...this.effect.unsupported].join(', '));
    }
    if (this.isActive) this._startEffect();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, this.config.playbackSpeed);
  }

  get _beat() {
    return this.constructor.SOURCE.beat;
  }

  /** Prefab seconds since the cast, for sound cues (cues.js times are prefab times). */
  get sfxTime() {
    return this.age * this._speed;
  }

  get impactDuration() {
    return Math.max(0.05, this.config.impactTime / this._speed);
  }

  /** Until the last particle of the prefab is gone (or `fadeOut`, for a prefab that loops). */
  get fadeDuration() {
    const c = this.config;
    if (this.constructor.SOURCE.loops) return Math.max(0.05, (c.fadeOut ?? 1.2) / this._speed);
    const total = this.effect ? this.effect.duration : this._beat + c.impactTime + 3;
    return Math.max(0.05, (total - this._beat - c.impactTime) / this._speed);
  }

  get instanceCount() {
    return this.effect ? this.effect.particleCount : 0;
  }

  /** Cold light shimmers rather than flickers. Dim until the beat. */
  lightShimmer() {
    const t = this.age + this._seed;
    const flicker = 1 - 0.12 * (0.5 + 0.5 * Math.sin(t * 8.0) * Math.sin(t * 3.3));
    if (this.phase === AbilityPhase.TRAVEL) return this.config.chargeLight * (0.4 + 0.6 * this.u) * flicker;
    return flicker;
  }

  /** The travel phase is a timer to the beat: `u` is how far through it is. */
  advance() {
    const previous = this.u;
    this.u = this._beat > 0 ? saturate((this.age * this._speed) / this._beat) : 1;
    this.front = this.u * this.length;
    this._placeLight();
    return this.u >= 1 && previous < 1;
  }

  /* ------------------------------------------------------------------ */
  /* Placing                                                             */
  /* ------------------------------------------------------------------ */

  get _follows() {
    const source = this.constructor.SOURCE;
    return (source.place === Place.SELF || source.place === Place.HAND) && !!source.follow;
  }

  /** Where the effect's root sits, for the current mode. */
  _rootPoint(out) {
    const c = this.config;
    switch (this.constructor.SOURCE.place) {
      case Place.ZONE:
        return this.pointAt(1, out).setY(c.groundHeight);
      case Place.SELF: {
        const at = this._follows ? (this.ctx.character?.position ?? this._anchor) : this._anchor;
        return out.set(at.x, c.groundHeight, at.z);
      }
      case Place.HAND:
        if (this._follows && this.ctx.character?.handPoint?.(out)) return out;
        return out
          .copy(this.origin)
          .addScaledVector(this.direction, c.handForward)
          .addScaledVector(this.side, c.handSide)
          .setY(c.handHeight);
      case Place.FRONT:
        return out.copy(this.origin).addScaledVector(this._level(_aim), c.forward).setY(c.groundHeight);
      case Place.TARGET:
        return this.pointAt(1, out).setY(c.groundHeight);
      default:
        return out.copy(this.origin);
    }
  }

  /** The aim, flattened onto the floor. */
  _level(out) {
    out.copy(this.direction).setY(0);
    if (out.lengthSq() < 1e-8) out.set(0, 0, 1);
    return out.normalize();
  }

  _place() {
    const source = this.constructor.SOURCE;
    const c = this.config;
    const root = this.effect.root;
    this._rootPoint(root.position);
    if (source.place === Place.ZONE) {
      root.scale.setScalar(Math.max(0.1, c.zoneRadius) / source.ringRadius);
    } else {
      root.scale.setScalar(Math.max(0.05, c.scale));
    }
    if (source.place === Place.HAND) root.lookAt(_aim.copy(root.position).add(this.direction));
    else if (source.place === Place.FRONT) root.lookAt(this._level(_aim).add(root.position));
    else if (source.place === Place.TARGET) root.lookAt(_aim.copy(this.origin).setY(root.position.y));
  }

  /** The light sits over the effect, `lightAhead` along the aim. */
  _placeLight() {
    const c = this.config;
    this._rootPoint(this.position);
    if (c.lightAhead) this.position.addScaledVector(this._level(_at), c.lightAhead);
    this.position.y = c.lightHeight;
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  onSpawn() {
    this._seed = Math.random() * 100;
    this._shock = 0;
    this._anchor.copy(this.ctx.character?.position ?? this.origin);
    this._placeLight();
    if (this.effect) this._startEffect();
  }

  _startEffect() {
    this._place();
    this._syncLook();
    this.effect.play();
    // catch up if the cast began before the effect finished loading
    if (this.age > 0) this.effect.update(this.age * this._speed);
  }

  _step(dt) {
    if (this._follows) this._placeLight();
    if (!this.effect) return;
    if (this._follows) this._place();
    this._syncLook();
    this.effect.update(dt * this._speed);
    this._aftershocks();
  }

  /** A later burst of the prefab (`SOURCE.aftershocks`) lands: flash and shake again. */
  _aftershocks() {
    const shocks = this.constructor.SOURCE.aftershocks;
    if (!shocks) return;
    while (this._shock < shocks.length && this.effect.time >= shocks[this._shock]) {
      this._shock++;
      this.onImpact();
    }
  }

  _syncLook() {
    const c = this.config;
    this.effect.setIntensity(c.intensity);
    this.effect.setSoftScale(c.softParticles);
    this.effect.setColorClip(c.colorClip);
  }

  onTravel(dt) {
    this._step(dt);
  }

  onImpact() {
    const c = this.config;
    const g = settings.global;
    this.ctx.shake.add(c.impactShake * g.explosionIntensity * g.cameraShake, 1 / Math.max(0.1, c.shakeDuration), 24);
    this.ctx.flash.trigger(getColor(c.colorFlash), c.impactFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * c.impactLight * g.explosionIntensity;
  }

  onFade(dt, t) {
    this._step(dt);
    // a looping prefab is let go once its hold is over, and faded out
    if (this.constructor.SOURCE.loops && t > 1 && this.effect) {
      if (this.effect.playing) this.effect.stop();
      this.effect.setFade(1 - (t - 1));
    }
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

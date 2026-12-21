import { Vector3 } from 'three';
import { Ability, AbilityPhase } from './Ability.js';
import { LAYER } from '../core/Layers.js';
import { settings } from '../config/settings.js';
import { getColor } from '../utils/color.js';
import { saturate } from '../utils/math.js';
import { loadUnityFx } from '../unityfx/UnityFxAssets.js';
import { UnityFxEffect } from '../unityfx/UnityFxEffect.js';

const PARTS = ['muzzle', 'bullet', 'hit'];

const _hand = new Vector3();
const _target = new Vector3();

/** Loaded assets per subclass: { promise, assets }. */
const _loaded = new Map();

/**
 * A projectile played from a KFANG pack's own prefabs, the way the pack's
 * preview strings them together. Subclasses give `static SOURCE` and
 * `static LABEL` and call `super('<element>', context)`; their settings block
 * is `settings.<element>` (see `settings.venom`).
 *
 * The look is not re-authored: the prefabs are simulated and shaded by
 * `src/unityfx`. A shot is three prefabs:
 *
 *   1. **muzzle** at the hand, facing the aim (its +Z is the firing direction);
 *   2. **bullet** (the travel phase): it waits `launchAt` inside the flash,
 *      then flies from the hand to the target at `speed`, pointing its +Z
 *      along the flight. Local-space systems travel with it; world-space ones
 *      leave their particles behind as a trail;
 *   3. **hit** (impact and fade) where it lands, facing back at the caster
 *      (its +Z is the surface normal: sparks spray back along it and the
 *      decal sits just off the surface). The bullet is removed on impact, as
 *      the pack's preview does.
 *
 * `SOURCE`: `entry`, the three prefab paths (`muzzle`, `bullet`, `hit`, under
 * extracted/; `muzzle` and `hit` may be left out when the pack has none, and
 * then `settings.<element>.fadeTime` is how long the trail plays out), `launchAt` (seconds after the muzzle flash starts; the studio's
 * preview plan has it as the projectile's `start`) and `colorSpace` (see
 * loadUnityFx). A part can come from another library entry, as
 * `{ entry, prefab }`, or be a list of prefabs played together as one (Ice
 * Lance's hit is 冰霜·命中特效 and 流水·命中特效, both borrowed), and
 * `releaseOnHit: true` lets the bullet's trail play out under the hit (for
 * `fadeTime`) instead of clearing it. `settings.<element>.tailSpeed`, when
 * set, plays that trail out so many times faster once the bullet lands (it
 * dissolves the way it was authored, only sooner: Ember Bolt's trails and
 * sparks took a second and more to clear, and at 3 they are gone in a third).
 *
 * The assets are someone else's (reference only) and are not in this repo:
 * they are read from the local library by the dev server (vite.config.js).
 * Without it the ability still casts, flies and shakes, but draws nothing.
 */
export class UnityFxProjectile extends Ability {
  /** Called by AbilityManager#preload before any instance is built. */
  static preload() {
    if (!_loaded.has(this)) {
      const record = { promise: null, assets: null };
      const source = this.SOURCE;
      const label = this.LABEL;
      // a pack may give only the bullet: no muzzle flash, no hit
      const parts = PARTS.filter((part) => source[part]);
      // a part is a prefab path in `entry`, { entry, prefab } from another
      // entry, or a list of those played together
      const loadOne = (ref) =>
        typeof ref === 'string'
          ? loadUnityFx(source.entry, ref, { colorSpace: source.colorSpace })
          : loadUnityFx(ref.entry, ref.prefab, { colorSpace: ref.colorSpace ?? source.colorSpace });
      const load = (ref) => (Array.isArray(ref) ? Promise.all(ref.map(loadOne)) : loadOne(ref));
      record.promise = Promise.all(parts.map((part) => load(source[part])))
        .then((loaded) => {
          record.assets = Object.fromEntries(parts.map((part, i) => [part, loaded[i]]));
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
    /** @type {{muzzle: UnityFxEffect, bullet: UnityFxEffect, hit: UnityFxEffect}|null} */
    this.fx = null;
    this._launched = false;
    this._seed = 0;
    const type = this.constructor;
    if (type.assets) this._buildEffects(type.assets);
    else type.preload().then(() => type.assets && !this.fx && this._buildEffects(type.assets));
  }

  _buildEffects(assets) {
    this.fx = {};
    const unsupported = new Set();
    for (const part of PARTS) {
      if (!assets[part]) continue;
      const [first, ...rest] = [].concat(assets[part]);
      const effect = new UnityFxEffect(first, { renderOrder: 20, layer: LAYER.VFX });
      for (const more of rest) effect.absorb(new UnityFxEffect(more, { renderOrder: 20, layer: LAYER.VFX }));
      effect.root.visible = false;
      this.group.add(effect.root);
      for (const name of effect.unsupported) unsupported.add(`${part}: ${name}`);
      this.fx[part] = effect;
    }
    if (unsupported.size) console.info(`${this.constructor.LABEL}: modules not played back:`, [...unsupported].join(', '));
    if (this.isActive) this._catchUp();
  }

  /* ------------------------------------------------------------------ */
  /* Timing                                                              */
  /* ------------------------------------------------------------------ */

  get _speed() {
    return Math.max(0.05, this.config.playbackSpeed);
  }

  /** Prefab seconds since the cast, for sound cues: the three effects share one clock. */
  get sfxTime() {
    return this.age * this._speed;
  }

  get impactDuration() {
    return Math.max(0.05, this.config.impactTime / this._speed);
  }

  /**
   * Until the last particle of the hit is gone. Without a hit, `fadeTime`
   * prefab seconds for the bullet's trail to play out.
   */
  get fadeDuration() {
    const trail = (this.config.fadeTime ?? 2) / this._speed / this._tailSpeed;
    if (this.fx && !this.fx.hit) return Math.max(0.05, trail);
    const total = this.fx ? this.fx.hit.duration : 3;
    const hit = total / this._speed - this.impactDuration;
    const released = this.constructor.SOURCE.releaseOnHit;
    return Math.max(0.05, released ? Math.max(hit, trail - this.impactDuration) : hit);
  }

  get instanceCount() {
    if (!this.fx) return 0;
    return PARTS.reduce((n, part) => n + (this.fx[part]?.particleCount ?? 0), 0);
  }

  /** A quick, bright flicker: a hot little round, not a fire. */
  lightShimmer() {
    const step = Math.floor(this.age * 30);
    const noise = Math.abs(Math.sin(step * 91.7 + this._seed) * 43758.5453) % 1;
    return 1 - 0.2 * noise;
  }

  /* ------------------------------------------------------------------ */
  /* The flight line, resolved from live settings                        */
  /* ------------------------------------------------------------------ */

  _handPoint(out) {
    const c = this.config;
    out
      .copy(this.origin)
      .addScaledVector(this.direction, c.handForward)
      .addScaledVector(this.side, c.handSide);
    out.y = c.handHeight;
    return out;
  }

  _impactPoint(out) {
    this.pointAt(1, out);
    out.y = this.config.endHeight;
    return out;
  }

  /**
   * The bullet waits in the muzzle flash for `launchAt` of prefab time, then
   * flies at `speed` (slowed with the playback speed, so slow motion slows
   * everything). `u` is how far along the hand-to-target line it is.
   */
  advance(dt) {
    this._handPoint(_hand);
    this._impactPoint(_target);
    if (this.age * this._speed < this.constructor.SOURCE.launchAt) {
      this.position.copy(_hand);
      return false;
    }
    if (!this._launched) this._launch();

    const speed = this.config.speed * settings.global.speed * this._speed;
    this.front += speed * dt;
    const previous = this.u;
    this.u = saturate(this.front / Math.max(0.1, _hand.distanceTo(_target)));
    this.position.lerpVectors(_hand, _target, this.u);
    return this.u >= 1 && previous < 1;
  }

  /* ------------------------------------------------------------------ */
  /* Casting                                                             */
  /* ------------------------------------------------------------------ */

  onSpawn() {
    this._seed = Math.random() * 100;
    this._launched = false;
    this.front = 0;
    if (this.fx) this._startMuzzle();
  }

  _place(effect, position, facing) {
    const root = effect.root;
    root.position.copy(position);
    root.scale.setScalar(this._scaleOf(effect));
    root.lookAt(facing); // +Z towards `facing`
  }

  /** `scale` for every part; the hit takes `hitScale` instead when the settings give one. */
  _scaleOf(effect) {
    const c = this.config;
    return Math.max(0.05, effect === this.fx?.hit && c.hitScale !== undefined ? c.hitScale : c.scale);
  }

  _startMuzzle() {
    if (!this.fx.muzzle) return;
    this._handPoint(_hand);
    this._impactPoint(_target);
    this._place(this.fx.muzzle, _hand, _target);
    this._start(this.fx.muzzle);
  }

  _launch() {
    this._launched = true;
    if (!this.fx) return;
    this._place(this.fx.bullet, this.position, _target);
    this._start(this.fx.bullet);
  }

  _start(effect) {
    this._syncLook(effect);
    effect.root.visible = true;
    effect.play();
  }

  /** The assets arrived after the cast began: start what should be playing. */
  _catchUp() {
    this._startMuzzle();
    this.fx.muzzle?.update(this.age * this._speed);
    if (this._launched) {
      this._launched = false;
      this._launch();
    }
    if (this.phase !== AbilityPhase.TRAVEL) this._startHit();
  }

  _syncLook(effect) {
    const c = this.config;
    effect.setIntensity(c.intensity);
    effect.setSoftScale(c.softParticles);
    effect.setColorClip(c.colorClip);
  }

  _step(effect, dt) {
    if (!effect.root.visible) return;
    this._syncLook(effect);
    effect.root.scale.setScalar(this._scaleOf(effect));
    effect.update(dt * this._speed);
  }

  onTravel(dt) {
    if (!this.fx) return;
    if (this.fx.muzzle) this._step(this.fx.muzzle, dt);
    if (this._launched) {
      // the bullet's systems simulate in its own space: moving the root moves them
      this._place(this.fx.bullet, this.position, _target);
      this._step(this.fx.bullet, dt);
    }
  }

  _startHit() {
    this._handPoint(_hand);
    this._impactPoint(_target);
    if (!this.fx.hit || this.constructor.SOURCE.releaseOnHit) {
      // the bullet's body goes, the trail it left plays out (under the hit, if any)
      this.fx.bullet.release();
      if (!this.fx.hit) return;
    } else {
      this.fx.bullet.clear();
      this.fx.bullet.root.visible = false;
    }
    this._place(this.fx.hit, _target, _hand);
    this._start(this.fx.hit);
  }

  onImpact() {
    const c = this.config;
    const g = settings.global;
    if (this.fx) this._startHit();
    this.ctx.shake.add(c.impactShake * g.explosionIntensity * g.cameraShake, 1 / Math.max(0.1, c.shakeDuration), 30);
    this.ctx.flash.trigger(getColor(c.colorFlash), c.impactFlash * g.explosionIntensity);
    this.lightBoost = c.lightIntensity * 1.2 * g.explosionIntensity;
  }

  onFade(dt) {
    this._impactPoint(this.position);
    if (!this.fx) return;
    if (this.fx.muzzle) this._step(this.fx.muzzle, dt);
    if (this.fx.hit) this._step(this.fx.hit, dt);
    // a released bullet (no hit, or releaseOnHit) is hidden otherwise: _step skips it
    if (!this.fx.hit || this.constructor.SOURCE.releaseOnHit) this._step(this.fx.bullet, dt * this._tailSpeed);
  }

  /** How many times faster a released bullet's trail plays out (`tailSpeed`, 1 when unset). */
  get _tailSpeed() {
    return Math.max(0.1, this.config.tailSpeed ?? 1);
  }

  onDestroy() {
    if (!this.fx) return;
    for (const part of PARTS) {
      if (!this.fx[part]) continue;
      this.fx[part].clear();
      this.fx[part].root.visible = false;
    }
    this._launched = false;
  }

  dispose() {
    if (this.fx) for (const part of PARTS) this.fx[part]?.dispose();
    super.dispose();
  }
}

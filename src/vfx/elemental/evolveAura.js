import { Group, PointLight } from 'three';
import { UnityFxEffect } from './unityfx/UnityFxEffect.js';
import { LAYER } from './core/Layers.js';
import { EvolveAbility } from './abilities/LootRowAbilities.js';
import { settings } from './config/settings.js';

/**
 * HER EVOLVE AURA (game side). The sandbox's Evolve (05 角色磁吸增益（循环）, `evolve` in abilities/LootRowAbilities.js),
 * played by the game when she takes a route's flame at the altar (asked 2026-12-19: "there is a evolve effect in
 * sandbox, use it effect after selected a route"): an orange glow fills her, blue wisps swirl round her, a ring of
 * gold glyphs turns about her chest with another on the ground, and flecks drift.
 *
 * The prefab, its player and its look are the sandbox's, as they are. Its settings are the sandbox's `settings.evolve`
 * (copied below, as the game's copy of the sandbox's settings.js is older than Evolve and is not changed); if that copy
 * ever has its own, those are used. Three things are the game's own:
 *   who      the sandbox casts it on its caster; here it follows her (`follow()`, her feet), on the forest's ground;
 *   size     authored round a 2 m character; she is about 1.8 m, so `size` (0.9 by default) shrinks it to her;
 *   its light the sandbox lights a cast from its light pool; here it is one point light of the same colour, at her chest;
 *   its colours it is drawn in the game's scene, not under the casting host's root, so the game's screen-look patch
 *            (src/game/hdrLook.ts, for the game's own materials, which give finished screen colour) would take its
 *            materials too and un-tonemap colours that are already HDR: its orange glow came out magenta. Its
 *            materials are marked as done (`userData.screenLook`), so the patch leaves them as the sandbox made them.
 * It holds for `impactTime` prefab seconds, then stops emitting and fades over `fadeOut`, and is gone.
 */
const EVOLVE = {
  // (the sandbox's settings.evolve, 2026-12-19, as it is there)
  range: 0.0,
  minRange: 0.0,
  speed: 30.0,
  cooldown: 1.0,
  castAnim: 'cast3',
  playbackSpeed: 1.0,
  intensity: 1.0,
  softParticles: 1.0,
  colorClip: 16.0,
  groundHeight: 0.02,
  scale: 1.0,
  impactTime: 8.0,
  fadeOut: 1.2,
  lightColor: '#ffa060',
  lightIntensity: 8,
  lightRadius: 6,
  lightHeight: 1.0,
  chargeLight: 1.0,
  impactLight: 1.0,
  impactFlash: 0.06,
  impactShake: 0.0,
  shakeDuration: 0.2,
  colorFlash: '#ffe2c4',
};

export class EvolveAura {
  /**
   * @param {import('three').Object3D} parent where it is drawn (the scene)
   * @param {() => ({ x: number, y: number, z: number } | null)} follow her feet, each frame (null: it stays put)
   * @param {number} [size] times the sandbox's size
   */
  constructor(parent, follow, size = 0.9) {
    this.root = new Group();
    this.root.name = 'vfx:evolveAura';
    parent.add(this.root);
    this.follow = follow;
    this.size = size;
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    this.disposed = false;
    /** Prefab seconds it has played; then 1 → 0 as it fades. */
    this.age = 0;
    this.fade = 1;
    this.stopped = false;
    const c = this.config;
    this._light = c.lightIntensity;
    this.light = new PointLight(c.lightColor, this._light, c.lightRadius, 1.6);
    this.light.position.y = c.lightHeight * size;
    this.root.add(this.light);
    this._place();
    if (EvolveAbility.assets) this._build();
    else EvolveAbility.preload().then(() => this._build());
  }

  get config() {
    return settings.evolve ?? EVOLVE;
  }

  _build() {
    const assets = EvolveAbility.assets;
    if (!assets || this.disposed || this.effect || this.stopped) return;
    const source = EvolveAbility.SOURCE;
    const effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX, distortionLayer: LAYER.DISTORTION, omit: source.omit ?? [], pbrLights: source.pbrLights });
    // (made for the HDR picture, as the sandbox's effects are: not for the game's screen-look patch)
    for (const m of effect.materials ?? []) m.userData.screenLook = true;
    effect.root.traverse((o) => {
      for (const m of [o.material].flat()) if (m) m.userData.screenLook = true;
    });
    const c = this.config;
    effect.root.scale.setScalar(c.scale * this.size);
    effect.root.position.y = c.groundHeight;
    this.root.add(effect.root);
    effect.setIntensity(c.intensity);
    effect.setSoftScale(c.softParticles);
    effect.setColorClip(c.colorClip);
    this.effect = effect;
    effect.play();
  }

  _place() {
    const at = this.follow?.();
    if (at) this.root.position.set(at.x, at.y, at.z);
  }

  /** Is it drawing anything (so the soft particles' depth picture is wanted)? */
  get playing() {
    return !this.disposed && !!this.effect && this.fade > 0;
  }

  update(dt) {
    const c = this.config;
    const speed = Math.max(0.05, c.playbackSpeed);
    this._place();
    this.age += dt * speed;
    if (!this.stopped && this.age >= c.impactTime) {
      this.stopped = true;
      this.effect?.stop();
    }
    if (this.stopped) {
      this.fade = Math.max(0, this.fade - (dt * speed) / Math.max(0.05, c.fadeOut ?? 1.2));
      this.effect?.setFade(this.fade);
      this.light.intensity = this._light * this.fade;
      if (this.fade <= 0) return this.dispose();
    }
    this.effect?.update(dt * speed);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.effect?.dispose();
    this.effect = null;
    this.root.removeFromParent();
  }
}

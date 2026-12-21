import { Group, PointLight } from 'three';
import { UnityFxEffect } from './unityfx/UnityFxEffect.js';
import { LAYER } from './core/Layers.js';
import { MythicChestAbility } from './abilities/LootRowAbilities.js';
import { settings } from './config/settings.js';

/**
 * THE CHEST'S AURA (game side). The sandbox's Mythic Chest (宝箱开启·神话耀紫, `mythicchest` in
 * abilities/LootRowAbilities.js), played by the game itself rather than cast: it stands round the game's own
 * treasure chest for as long as the chest is shut.
 *
 * The prefab, its materials, the player and the look settings (`settings.mythicchest`) are the sandbox's, as they
 * are. Three things are the game's own:
 *   the chest   the prefab brings a chest of its own, open and full of coins; the game has its chest already, so
 *               those two meshes are left out (`omit`) and only the aura plays: the beams, the wisps, the glow on
 *               the floor, the sparkles;
 *   always on   the sandbox holds it for `impactTime` and lets it go; here it plays (its layers loop by themselves)
 *               until `open()`, then stops emitting and fades over the sandbox's `fadeOut`;
 *   its light   the sandbox lights a cast from its light pool; here it is one point light of the same colour.
 */
const OWN_CHEST = ['SM_Chest_Wooden_E_WithCoins', 'SM_Chest_Wooden_E_Lid_WithCoins'];

export class ChestAura {
  /**
   * @param {import('three').Object3D} parent where it is drawn (the scene)
   * @param {number} [size] times the sandbox's size (`settings.mythicchest.scale`, made for a chest about 1 m wide)
   * @param {number} [light] times the sandbox's light
   */
  constructor(parent, size = 1, light = 1) {
    /** Placed by its owner, in the world: at the chest's foot, its +z the chest's front. */
    this.root = new Group();
    this.root.name = 'vfx:chestAura';
    parent.add(this.root);
    this.size = size;
    /** @type {UnityFxEffect|null} */
    this.effect = null;
    this.disposed = false;
    /** 1 while it plays; falls to 0 after `open()`. */
    this.fade = 1;
    this.opened = false;
    const c = settings.mythicchest;
    this._light = c.lightIntensity * light;
    this.light = new PointLight(c.lightColor, this._light, c.lightRadius, 1.6);
    this.light.position.y = c.lightHeight;
    this.root.add(this.light);
    if (MythicChestAbility.assets) this._build();
    else MythicChestAbility.preload().then(() => this._build());
  }

  _build() {
    const assets = MythicChestAbility.assets;
    if (!assets || this.disposed || this.effect || this.opened) return;
    const effect = new UnityFxEffect(assets, { renderOrder: 20, layer: LAYER.VFX, distortionLayer: LAYER.DISTORTION, omit: OWN_CHEST });
    const c = settings.mythicchest;
    effect.root.scale.setScalar(c.scale * this.size);
    this.root.add(effect.root);
    effect.setIntensity(c.intensity);
    effect.setSoftScale(c.softParticles);
    effect.setColorClip(c.colorClip);
    this.effect = effect;
    effect.play();
  }

  /** The chest is opened: the aura stops and fades out. */
  open() {
    this.opened = true;
    this.effect?.stop();
  }

  /** Is it drawing anything (so the soft particles' depth picture is wanted)? */
  get playing() {
    return !this.disposed && !!this.effect && this.root.visible && this.fade > 0;
  }

  update(dt) {
    const c = settings.mythicchest;
    const speed = Math.max(0.05, c.playbackSpeed);
    if (this.opened && this.fade > 0) {
      this.fade = Math.max(0, this.fade - (dt * speed) / Math.max(0.05, c.fadeOut ?? 1.2));
      this.effect?.setFade(this.fade);
      this.light.intensity = this._light * this.fade;
      if (this.fade <= 0) this.dispose();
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

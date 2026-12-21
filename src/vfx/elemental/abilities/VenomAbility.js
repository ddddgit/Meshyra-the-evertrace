import { UnityFxProjectile } from './UnityFxProjectile.js';

/**
 * Where the effect comes from: "小型毒绿子弹" (small poison-green bullet) in the
 * local kfang-fx library, a projectile made of three prefabs. Timing from the
 * studio's preview plan: the bullet leaves 0.12 s into the muzzle flash.
 */
export const VENOM_SOURCE = {
  entry: '3d9833774f8b84e786831f9be93b995f',
  muzzle: 'prefabs/581d5d8274d685543ab36b8fe76a6c2e.json',
  bullet: 'prefabs/f28a900373870dd46b5aa1352c03c233.json',
  hit: 'prefabs/ee4c3620db196c643bc7b29721204dcc.json',
  launchAt: 0.12,
  // An older built-in pack made in Gamma colour space: its preview's cores are
  // what gamma-space blending gives (see loadUnityFx).
  colorSpace: 'gamma'
};

/**
 * VENOM SHOT — the original effect, played from its own data by
 * `UnityFxProjectile`: a green muzzle flash, a thin pale-green streak, and a
 * small hit with sparks, smoke and a scorch decal.
 */
export class VenomAbility extends UnityFxProjectile {
  static SOURCE = VENOM_SOURCE;
  static LABEL = 'Venom Shot';

  constructor(context) {
    super('venom', context);
  }
}

import { UnityFxProjectile } from './UnityFxProjectile.js';

/**
 * Where the effect comes from: "中型浅蓝等离子" (medium light-blue plasma) in the
 * local kfang-fx library, from the same projectile pack as Venom Shot, so the
 * same three-prefab layout, timing and colour space.
 */
export const PLASMA_SOURCE = {
  entry: '46ebcd829fc42e58843dbb870ee8790d',
  muzzle: 'prefabs/8d0875cc65f86f24d84ba82b4cf2d71b.json',
  bullet: 'prefabs/92505d387f2abfd4d88d59618a85e2af.json',
  hit: 'prefabs/bbb781a134cb4344f91b589ef3f5aeab.json',
  launchAt: 0.12,
  colorSpace: 'gamma'
};

/**
 * PLASMA BOLT — the original effect, played from its own data by
 * `UnityFxProjectile`: a ball of light-blue plasma wrapped in electric arcs,
 * shedding sparks as it flies (a world-space layer), and a plasma burst on
 * impact.
 */
export class PlasmaAbility extends UnityFxProjectile {
  static SOURCE = PLASMA_SOURCE;
  static LABEL = 'Plasma Bolt';

  constructor(context) {
    super('plasma', context);
  }

  /** Electric: a harder, faster crackle than the base shimmer. */
  lightShimmer() {
    const step = Math.floor(this.age * 40);
    const noise = Math.abs(Math.sin(step * 57.3 + this._seed) * 43758.5453) % 1;
    return 1 - 0.35 * noise;
  }
}

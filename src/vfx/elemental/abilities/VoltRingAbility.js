import { UnityFxAbility, Place } from './UnityFxAbility.js';

/**
 * Volt Ring (the thunder row, key R): 雷暴·环形电弹, played from its own
 * prefab, materials, textures and meshes in the local kfang-fx library (dev
 * server only; see vite.config.js). Reference-only assets: nothing is copied
 * into the repo.
 *
 * A self cast round the caster: a ring of blue current tightens for a second
 * and collapses into a point with a flash (1.3 s), and fifteen bolts of
 * lightning leave it outward round the ring (1.38 s).
 *
 * The prefab is flat: ring and bolts lie in one plane, set at waist height by
 * `groundHeight`. The bolts are the trails of particles that are never drawn
 * themselves (render mode None), aimed by their parents' slow outward drift
 * (Unity turns a sub-emitter onto its parent's velocity); the Unity player
 * plays both since this effect.
 */
export const VOLTRING_SOURCE = {
  entry: 'c85ea04e5d0f82eb0482dc9703ecde54',
  prefab: 'prefabs/Solar_Projeteis_Circular.json',
  place: Place.SELF,
  follow: false,
  beat: 1.3 // the collapse: flash, shockwaves and flares; the bolts leave at 1.38
};

export class VoltRingAbility extends UnityFxAbility {
  static SOURCE = VOLTRING_SOURCE;
  static LABEL = 'Volt Ring';

  constructor(context) {
    super('voltring', context);
  }
}

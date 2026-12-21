import { UnityFxAbility, Place } from './UnityFxAbility.js';

/**
 * Shock Rift (the thunder row, key D): 雷暴·地面电裂, played from its own
 * prefab, materials, textures and meshes in the local kfang-fx library (dev
 * server only; see vite.config.js). Reference-only assets: nothing is copied
 * into the repo.
 *
 * A far cast on the floor that strikes at once: the ground bursts open in a
 * flash and a shockwave, a web of blue current glows in the cracks over
 * a dark scorched decal, and lightning pans crawl across it. The decal is
 * one of the pack's two lit graphs (src/unityfx/PbrFxMaterial.js).
 *
 * Left out (`omit`), at the user's request (2026-12-13): the fifteen rocks
 * the prefab throws out to land and roll round the crack (the other lit
 * graph, landing by World collision), and the undrawn system under them.
 * Delete the line to bring them back.
 */
export const SHOCKRIFT_SOURCE = {
  entry: 'a88ee59554e91fdcaefb07ef7204bdd4',
  prefab: 'prefabs/Storm_GroundLightinningCrack.json',
  place: Place.ZONE,
  ringRadius: 2.0, // the scorch decal is 4 units across, the crack glow 3
  beat: 0, // every layer starts at once (the decal 0.1 s later)
  omit: ['M_Rocks']
};

export class ShockRiftAbility extends UnityFxAbility {
  static SOURCE = SHOCKRIFT_SOURCE;
  static LABEL = 'Shock Rift';

  constructor(context) {
    super('shockrift', context);
  }
}

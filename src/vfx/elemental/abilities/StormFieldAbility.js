import { UnityFxAbility, Place } from './UnityFxAbility.js';

/**
 * Storm Field (the thunder row, key F): 雷暴·落雷领域, played from its own
 * prefab, materials, textures and meshes in the local kfang-fx library (dev
 * server only; see vite.config.js). Reference-only assets: nothing is copied
 * into the repo.
 *
 * A far cast on the floor: a storm cloud swirls over a dark eye for six
 * seconds, and strikes land at random inside it three times a second, each
 * a ring of blue current on the floor where it lands. The strikes are Birth
 * sub-emitters of a hidden spawner, so where and when they land comes from
 * the prefab's own clock; each is a `trigger` sound cue.
 *
 * Left out (`omit`): the prefab also fires a lightning strike a second after
 * each ring (a flash, a vertical bolt, a bubble and shockwaves: fifteen
 * layers fired by one hidden system when a ring's swirl dies, node
 * 3476681652181106120, a name it shares with two others). The studio's
 * preview never shows them, in any frame, so they are off to match it;
 * delete the line to bring them back.
 */
export const STORMFIELD_SOURCE = {
  entry: '4d9bf0eee34eddcf96c09ac4aa59cc9e',
  prefab: 'prefabs/Storm_StormArea_Impacts.json',
  place: Place.ZONE,
  ringRadius: 4.5,
  beat: 0, // every layer starts at once: the storm is up on the first frame
  omit: ['3476681652181106120']
};

export class StormFieldAbility extends UnityFxAbility {
  static SOURCE = STORMFIELD_SOURCE;
  static LABEL = 'Storm Field';

  constructor(context) {
    super('stormfield', context);
  }
}

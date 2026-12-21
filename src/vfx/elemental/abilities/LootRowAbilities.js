import { UnityFxAbility, Place } from './UnityFxAbility.js';

/**
 * THE LOOT ROW: KFANG's pickup and buff effects (拾取与增益系列01: the
 * treasure chests, 宝箱开启·…, and the character buffs, 角色效果), each played
 * from its own prefab in the local kfang-fx library, in a row of their own
 * on the skill bar. Every letter key was taken when the first arrived, so the
 * row is on Shift+9 and Shift+0, the two Shift+digits the frost row leaves
 * free; a third effect needs a new modifier.
 *
 * Each is a `SOURCE` and a label, played by `UnityFxAbility`. A chest prefab
 * is an open treasure chest full of gold coins (a MeshRenderer, lit by the
 * pack's PBR graph) standing in an aura that loops for ever, so the SOURCE
 * says `loops`: the chest glows for `impactTime` prefab seconds, then the
 * aura fades and the chest sinks into the floor over `fadeOut`. It is set
 * down at the aimed point facing the caster (`Place.TARGET`: the chest's
 * front is the prefab's +Z, its lid hinged at −Z), at `scale` (the pack's
 * chest is 1.6 m wide; 0.6 makes it about 1 m beside the character).
 *
 * A character buff (角色…增益（循环）) is a self cast that stays on the
 * caster (`Place.SELF`, `follow`), looping the same way: it holds for
 * `impactTime` and fades over `fadeOut`.
 */

const ENTRY = {
  mythic: '18282aa8c60cd843795ea05bebb5865d', // 宝箱开启·神话耀紫
  evolve: '3a45c08ae0f09496bd910a6eac48d1de' // 05 角色磁吸增益（循环）
};

/** A row ability: `Base` playing `source`, its settings in `settings.<element>`. */
function rowAbility(Base, element, label, source) {
  return class extends Base {
    static SOURCE = source;
    static LABEL = label;
    constructor(context) {
      super(element, context);
    }
  };
}

/**
 * 宝箱开启·神话耀紫 (mythic, radiant purple): the open chest glows violet; beams
 * of light rise from it, pink wisps stream round it in a swirl over a wide
 * purple glow on the floor, and sparkles drift up. Every layer starts at
 * once and loops (20 s), so there is no beat: it lands on the cast.
 */
export const MythicChestAbility = rowAbility(UnityFxAbility, 'mythicchest', 'Mythic Chest', {
  entry: ENTRY.mythic,
  prefab: 'prefabs/3a684fd37ea19574eb0a1555b7d17cc9.json',
  place: Place.TARGET,
  beat: 0,
  loops: true,
  // The chest's iron bands (roughness 0.35, metallic 0.7) are dark slate in
  // the video; under the shared key light, high overhead, their tops came
  // out nearly white. Unity's default Directional Light (rotation 50, -30,
  // 0), from the side, gives the video's dark iron. Shock Rift's crack decal
  // wants the shared light, so the two previews were lit differently.
  pbrLights: { keyDir: [0.321, 0.766, -0.557] }
});

/**
 * 05 角色磁吸增益（循环） (character magnet buff, looping), on the bar as
 * Evolve (the user's name for it): an aura round the caster. An orange glow fills the body, blue wisps swirl round
 * it, a ring of gold glyphs turns about the chest with another on the
 * floor, and flecks drift. Every layer loops from 0 s (10 s): no beat.
 * Authored round a 2 m character (the glow centred 1 m up, the glyph ring
 * 1.3 m up), so it plays at `scale` 1.
 */
export const EvolveAbility = rowAbility(UnityFxAbility, 'evolve', 'Evolve', {
  entry: ENTRY.evolve,
  prefab: 'prefabs/d7d6f7821369083468f2d38439e1fc76.json',
  place: Place.SELF,
  follow: true,
  beat: 0,
  loops: true
});

/** The row, in skill-bar order (Shift+9, Shift+0). */
export const LOOT_ROW = {
  mythicchest: MythicChestAbility,
  evolve: EvolveAbility
};

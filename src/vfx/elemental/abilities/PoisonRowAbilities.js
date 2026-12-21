import { UnityFxAbility, Place } from './UnityFxAbility.js';

/**
 * THE POISON ROW: five of KFANG's realistic venom series (剧毒·…, 剧毒系列01),
 * each played from its own prefab in the local kfang-fx library, on letter
 * keys Q W E V X in a row of their own on the skill bar, in the order the
 * user listed them. (They asked for "自身爆炸"; the series has 自身爆发,
 * self burst, which is the one here.)
 *
 * Each is a `SOURCE` and a label; the playing is `UnityFxAbility` (one prefab
 * played whole, placed by `Place`). The settings blocks are
 * `settings.<element>`, and `beat` is the prefab second most of its layers
 * start on (from the survey), when the impact lands. The darts and the ray
 * carry their own reach, as Inferno Beam does: the aim sets the direction,
 * and the prefab how far they go (13 and 20 prefab units, times `scale`).
 */

const ENTRY = {
  bubble: 'e509d9c0c2e12a3ef4f642b6130f37f5', // 剧毒·毒泡爆炸
  nova: '6d625265e114cbb0f61280cf720851e0', // 剧毒·自身爆发
  darts: '2bb1bb9e155bc6fa246292629f7334bb', // 剧毒·飞弹攻击
  burst: 'bdd3be91ee69ce963cac82906dddec4d', // 剧毒·地面爆发
  ray: 'ce9d065b10a6d91b9b7881db66add925' // 剧毒·射线光束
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
 * 剧毒·毒泡爆炸: a poison orb rises over a swirling green pool and drips; at
 * 2 s it bursts in a splash of venom, foam and smoke. `ringRadius` is the
 * pool's (the vortex discs: a 0.45 mesh drawn at 7–8).
 */
export const ToxicBubbleAbility = rowAbility(UnityFxAbility, 'venombubble', 'Toxic Bubble', {
  entry: ENTRY.bubble,
  prefab: 'prefabs/95e009cd78af71f4e80664e5e2d9f527.json',
  place: Place.ZONE,
  ringRadius: 3.4,
  beat: 2.0
});

/**
 * 剧毒·自身爆发: a yellow-green glow gathers on the caster, and at 0.8 s it
 * bursts into a ring of venom and dark green smoke round their feet.
 */
export const VenomNovaAbility = rowAbility(UnityFxAbility, 'venomnova', 'Venom Nova', {
  entry: ENTRY.nova,
  prefab: 'prefabs/a51f40192ce429141b431dbaf0e50183.json',
  place: Place.SELF,
  follow: false,
  beat: 0.8
});

/**
 * 剧毒·飞弹攻击: a puff at the hand and three venom darts that curve out
 * along the aim; at 0.4 s they strike 13 prefab units ahead (the prefab's
 * own Hit node) in a ring of poison.
 */
export const VenomDartsAbility = rowAbility(UnityFxAbility, 'venomdarts', 'Venom Darts', {
  entry: ENTRY.darts,
  prefab: 'prefabs/be9d1ac830d7f2f40bce02b899271b9a.json',
  place: Place.HAND,
  beat: 0.4
});

/** 剧毒·地面爆发: venom erupts from the ground in a splash, a ring and smoke, in a second. */
export const AcidEruptionAbility = rowAbility(UnityFxAbility, 'venomburst', 'Acid Eruption', {
  entry: ENTRY.burst,
  prefab: 'prefabs/10dfaab0d3467f84fafc86ada3990ade.json',
  place: Place.ZONE,
  ringRadius: 2.0,
  beat: 0
});

/**
 * 剧毒·射线光束: venom gathers at the hand for 1.9 s, then a beam of poison
 * 20 prefab units long fires along the aim (+Z) for about 2.5 s.
 */
export const VenomRayAbility = rowAbility(UnityFxAbility, 'venomray', 'Venom Ray', {
  entry: ENTRY.ray,
  prefab: 'prefabs/4ad96503ba06ea2408438206cc809231.json',
  place: Place.HAND,
  beat: 1.9
});

/** The row, in skill-bar order (Q, W, E, V, X). */
export const POISON_ROW = {
  venombubble: ToxicBubbleAbility,
  venomnova: VenomNovaAbility,
  venomdarts: VenomDartsAbility,
  venomburst: AcidEruptionAbility,
  venomray: VenomRayAbility
};

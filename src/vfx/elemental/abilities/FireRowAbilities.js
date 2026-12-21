import { UnityFxAbility, Place } from './UnityFxAbility.js';
import { UnityFxProjectile } from './UnityFxProjectile.js';

/**
 * THE FIRE ROW: the ranged (远程) and composite (复合法术) effects of
 * KFANG's realistic red-flame series (红焰·…, 元素火焰系列01), each played from
 * its own prefab in the local kfang-fx library. They sit in a row of their own
 * on the skill bar, Alt+1 … Alt+0: the ranged three, then the composite seven.
 * (Fireball, Flame Trail, Fire Flash and Fire Impact were taken off the row at
 * the user's request.)
 *
 * Each is a `SOURCE` and a label; the playing is `UnityFxAbility` (one prefab
 * played whole, placed by `Place`) or `UnityFxProjectile` (a bullet flown hand
 * to target). The settings blocks are `settings.<element>`, and `beat` is the
 * prefab second most of its layers start on (from the survey), when the impact
 * lands. The pack's bullets come without a muzzle or a hit, and its muzzle
 * flash and hits come on their own, so Ember Bolt borrows the flash and the
 * cone hit; the cone hit is also on the row by itself.
 */

const ENTRY = {
  ember: '100b4867e00a850d0b97de8d80a7a05f', // 红焰·小型火球弹道
  flash: '77b67308f033418487c09151944fc0b1', // 红焰·弹道发射闪光
  conehit: '3af25fcb50ec73d63b2035415cd68c20', // 红焰·弹道锥形命中
  hand: 'bf426b6634c42c0e2f486b532469e018', // 红焰·施法手部附着
  orbs: '70f45b8153ad920be938354c902ee71c', // 红焰·法球爆炸
  beam: '1c7adb4dc7137a100caf2fb6b91fde57', // 红焰·大型光束
  slam: '3a176a89215b90e8eed4aefcb93822fa', // 红焰·蓄力重击
  thrower: 'a2fe267195707cfe7fa1904cd57350f3', // 红焰·蓄力喷火
  rune: '2201481ad254c9175e356850835af33c', // 红焰·符文范围伤害
  fissure: '5ac580462d8942ab50cce5731f380399', // 红焰·锥形裂地
  portal: '2c03280c62c649b8fd886ba5965a3ab6' // 红焰·传送门
};

/** The muzzle flash and the cone hit, as parts Ember Bolt's bullet borrows. */
const FLASH = { entry: ENTRY.flash, prefab: 'prefabs/ec19830e8b77db640ae014a031bf3bc9.json' };
const CONEHIT = { entry: ENTRY.conehit, prefab: 'prefabs/69b51469c60bde042945b61f61075c85.json' };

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

/* ---------------------------------------------------------------------- */
/* Ranged (远程): Alt+1 … Alt+3                                            */
/* ---------------------------------------------------------------------- */

/** 红焰·小型火球弹道: a small fireball and its glow, ending in the cone hit. */
export const EmberBoltAbility = rowAbility(UnityFxProjectile, 'emberbolt', 'Ember Bolt', {
  entry: ENTRY.ember,
  muzzle: FLASH,
  bullet: 'prefabs/0d884dd04f7f80747a2cbddb9b37f49b.json',
  hit: CONEHIT,
  releaseOnHit: true,
  launchAt: 0
});

/** 红焰·弹道锥形命中: the cone hit on its own, a fan of fire at the aimed point. */
export const ConeHitAbility = rowAbility(UnityFxAbility, 'conehit', 'Cone Burst', {
  entry: ENTRY.conehit,
  prefab: CONEHIT.prefab,
  place: Place.TARGET,
  beat: 0
});

/** 红焰·施法手部附着: fire swirling round the casting hand for five seconds, held in it. */
export const HandFlameAbility = rowAbility(UnityFxAbility, 'firehand', 'Hand Flame', {
  entry: ENTRY.hand,
  prefab: 'prefabs/23bb6153ddf1cac4997cd5c6ec1ab00c.json',
  place: Place.HAND,
  follow: true,
  beat: 0
});

/* ---------------------------------------------------------------------- */
/* Composite (复合法术): Alt+4 … Alt+0                                      */
/* ---------------------------------------------------------------------- */

/**
 * 红焰·法球爆炸: a pentagon telegraph with five orbs of fire on it; from 4 s
 * the orbs burst one by one, 0.3 s apart, and at 5.5 s the whole ground
 * explodes. `ringRadius` is the pentagon's, in prefab units.
 */
export const FireOrbsAbility = rowAbility(UnityFxAbility, 'fireorbs', 'Fire Orbs', {
  entry: ENTRY.orbs,
  prefab: 'prefabs/35515e2cd2d63ee4c8b4208b7dfc0c87.json',
  place: Place.ZONE,
  ringRadius: 8.0,
  beat: 4.0,
  aftershocks: [4.3, 4.6, 4.9, 5.2, 5.5]
});

/** 红焰·大型光束: a great beam of fire from the hand, a comet head and flaming streaks. */
export const InfernoBeamAbility = rowAbility(UnityFxAbility, 'firebeam', 'Inferno Beam', {
  entry: ENTRY.beam,
  prefab: 'prefabs/0e8f58449571f494f995aac8f2fdd806.json',
  place: Place.HAND,
  beat: 0
});

/**
 * 红焰·蓄力重击: wind and fire gather for 2.5 s, then the strike lands: a nova
 * of fire, a scorched decal and a wall of flame.
 */
export const ChargedSlamAbility = rowAbility(UnityFxAbility, 'fireslam', 'Charged Slam', {
  entry: ENTRY.slam,
  prefab: 'prefabs/62b49860ff596bc40bc0e63b413b09f2.json',
  place: Place.FRONT,
  beat: 2.5
});

/** 红焰·蓄力喷火: a jet of fire from the hand that turns to a blue-white beam at 2.5 s. */
export const FlamethrowerAbility = rowAbility(UnityFxAbility, 'flamethrower', 'Flamethrower', {
  entry: ENTRY.thrower,
  prefab: 'prefabs/dbb684443d6007049b23f5f29b2aa4a9.json',
  place: Place.HAND,
  beat: 0,
  aftershocks: [2.5]
});

/** 红焰·符文范围伤害: a rune circle glows, and at 2 s a pillar of fire roars up from it. */
export const FireRuneAbility = rowAbility(UnityFxAbility, 'firerune', 'Fire Rune', {
  entry: ENTRY.rune,
  prefab: 'prefabs/3da3fb39114fdab4fb3de4df5cdcec2f.json',
  place: Place.ZONE,
  ringRadius: 4.5,
  beat: 2.0
});

/** 红焰·锥形裂地: the ground splits in a cone ahead of the caster, spikes of molten rock. */
export const FissureAbility = rowAbility(UnityFxAbility, 'fissure', 'Fissure', {
  entry: ENTRY.fissure,
  prefab: 'prefabs/aae7104d3f2952441902d44c0ae498f0.json',
  place: Place.FRONT,
  beat: 0
});

/** 红焰·传送门: rocks burst from the ground and at 1 s a ring of fire opens, standing. */
export const FirePortalAbility = rowAbility(UnityFxAbility, 'fireportal', 'Fire Portal', {
  entry: ENTRY.portal,
  prefab: 'prefabs/b6533a594d6dca245bed47b7b622e27a.json',
  place: Place.FRONT,
  beat: 1.0
});

/** The row, in skill-bar order (Alt+1 … Alt+9, Alt+0). */
export const FIRE_ROW = {
  emberbolt: EmberBoltAbility,
  conehit: ConeHitAbility,
  firehand: HandFlameAbility,
  fireorbs: FireOrbsAbility,
  firebeam: InfernoBeamAbility,
  fireslam: ChargedSlamAbility,
  flamethrower: FlamethrowerAbility,
  firerune: FireRuneAbility,
  fissure: FissureAbility,
  fireportal: FirePortalAbility
};

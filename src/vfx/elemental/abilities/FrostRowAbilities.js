import { UnityFxAbility, Place } from './UnityFxAbility.js';
import { UnityFxProjectile } from './UnityFxProjectile.js';

/**
 * THE FROST ROW — the eight effects of KFANG's realistic frost series
 * (冰霜·…), each played from its own prefab in the local kfang-fx library.
 * They sit in a row of their own on the skill bar, on Shift+1 … Shift+8.
 *
 * Each is a `SOURCE` and a label; the playing is `UnityFxAbility` (one prefab
 * played whole) or `UnityFxProjectile` (a bullet flown hand to target). The
 * settings blocks are `settings.<element>`, and `beat` is the prefab second
 * most of its layers start on (from the survey), when the impact lands.
 */

/**
 * 冰霜·寒冰弹道: a lance of ice trailing frost smoke. The pack has only the
 * bullet, so where it lands it breaks with two of the same pack's hits played
 * together: 冰霜·命中特效 (a white flash, frost mist and a ring of ice spikes
 * that bursts and shatters) and 流水·命中特效 (a splash sphere with a thin
 * shockwave, foam and bubbles), while the lance's frost trail drifts on.
 */
export const ICELANCE_SOURCE = {
  entry: '69baa274e6b9f5e565216abf9196c434',
  bullet: 'prefabs/0960057ee6144ad4ca57c2c64184f58e.json',
  hit: [
    { entry: 'cd3b80c9c96817a36a0de99e9843bb5f', prefab: 'prefabs/6d91f6bf703e68d4e80962633fda2c40.json' },
    { entry: 'e010dbe511a0ebfdb6523404c7f661bd', prefab: 'prefabs/272974f4fdbe20241b2a6bb11a738431.json' }
  ],
  releaseOnHit: true,
  launchAt: 0
};

export class IceLanceAbility extends UnityFxProjectile {
  static SOURCE = ICELANCE_SOURCE;
  static LABEL = 'Ice Lance';
  constructor(context) {
    super('icelance', context);
  }
}

/**
 * 冰霜·冰球爆炸: shards hover in frost for a breath, an orb of ice forms at
 * 1.5 s, and it bursts into crystal at 6.5 s. The orb is authored 3.8 units
 * above a shadow on the floor, inside a ring of shards 3.6 across the radius:
 * `ringRadius` is that ring, so the default footprint hangs it at head height.
 */
export const FROSTORB_SOURCE = {
  entry: '6e8f842551aebad6354f8cf3e081b5c5',
  prefab: 'prefabs/02da5764ea7f9a94caccb00c3ad1ca8b.json',
  place: Place.ZONE,
  ringRadius: 3.6,
  beat: 1.5,
  aftershocks: [6.5]
};

export class FrostOrbAbility extends UnityFxAbility {
  static SOURCE = FROSTORB_SOURCE;
  static LABEL = 'Frost Orb';
  constructor(context) {
    super('frostorb', context);
  }
}

/** 冰霜·寒冰新星: spikes of ice burst out round the caster. */
export const ICENOVA_SOURCE = {
  entry: '4dd1904748c63cf37a8387f690cd802e',
  prefab: 'prefabs/083442628455e5741b39cde1fa034414.json',
  place: Place.SELF,
  follow: false,
  beat: 0.1
};

export class IceNovaAbility extends UnityFxAbility {
  static SOURCE = ICENOVA_SOURCE;
  static LABEL = 'Ice Nova';
  constructor(context) {
    super('icenova', context);
  }
}

/** 冰霜·寒冰护盾: a wall of ice rises round the caster and holds. */
export const ICESHIELD_SOURCE = {
  entry: '179e7ecad9fa7c498eac69bf2c6f1c5b',
  prefab: 'prefabs/ce6ed0ce1612a1246bd96523e990e15d.json',
  place: Place.SELF,
  follow: true,
  beat: 0.5
};

export class IceShieldAbility extends UnityFxAbility {
  static SOURCE = ICESHIELD_SOURCE;
  static LABEL = 'Ice Shield';
  constructor(context) {
    super('iceshield', context);
  }
}

/** 冰霜·寒冰光束: frost gathers at the hand for three seconds, then a beam. */
export const ICEBEAM_SOURCE = {
  entry: 'e2e1392063c2c2612799bc0a9e63f011',
  prefab: 'prefabs/ec9d134cc75acc04da09c4532d7b5c3b.json',
  place: Place.HAND,
  beat: 3.0
};

export class IceBeamAbility extends UnityFxAbility {
  static SOURCE = ICEBEAM_SOURCE;
  static LABEL = 'Ice Beam';
  constructor(context) {
    super('icebeam', context);
  }
}

/** 冰霜·冰封地面: the floor freezes over at once and stays frozen. */
export const FROZENGROUND_SOURCE = {
  entry: '114b02334e06ca55b798e798b2eb7215',
  prefab: 'prefabs/5053f477662ada446bcbe7c8363bbceb.json',
  place: Place.ZONE,
  ringRadius: 2.66,
  beat: 0
};

export class FrozenGroundAbility extends UnityFxAbility {
  static SOURCE = FROZENGROUND_SOURCE;
  static LABEL = 'Frozen Ground';
  constructor(context) {
    super('frozenground', context);
  }
}

/** 冰霜·寒冰斩击: a crescent of ice cuts across in front of the caster. */
export const ICESLASH_SOURCE = {
  entry: 'ef18bb3de5e16370eb943ce88315f1f7',
  prefab: 'prefabs/5ee030cb7eb5d5c4a96befb53a11981f.json',
  place: Place.FRONT,
  beat: 0
};

export class IceSlashAbility extends UnityFxAbility {
  static SOURCE = ICESLASH_SOURCE;
  static LABEL = 'Ice Slash';
  constructor(context) {
    super('iceslash', context);
  }
}

/** 冰霜·符文爆炸: an ice rune charges on the floor for three seconds, then bursts. */
export const ICERUNE_SOURCE = {
  entry: '188173a66bb68399422f475968615568',
  prefab: 'prefabs/30156af6fc146294ab28a07441765deb.json',
  place: Place.ZONE,
  ringRadius: 3.08,
  beat: 3.0
};

export class IceRuneAbility extends UnityFxAbility {
  static SOURCE = ICERUNE_SOURCE;
  static LABEL = 'Ice Rune';
  constructor(context) {
    super('icerune', context);
  }
}

/** The row, in skill-bar order (Shift+1 … Shift+8). */
export const FROST_ROW = {
  icelance: IceLanceAbility,
  frostorb: FrostOrbAbility,
  icenova: IceNovaAbility,
  iceshield: IceShieldAbility,
  icebeam: IceBeamAbility,
  frozenground: FrozenGroundAbility,
  iceslash: IceSlashAbility,
  icerune: IceRuneAbility
};

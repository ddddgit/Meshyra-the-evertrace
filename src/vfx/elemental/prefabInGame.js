/**
 * Where the game's world differs from the sandbox's floor, for its prefab abilities: Flame Cone, Icicle Rain (ours),
 * Storm Sigil, Tide Rune, and Water Shield (her move).
 *
 * The abilities are the sandbox's own, moved over as they are there: abilities/FlameConeAbility.js and
 * abilities/IcicleAbility.js, abilities/SigilAbility.js, abilities/RuneAbility.js, their settings
 * (config/settings.js: `cone`, `icicle`, `sigil`, `rune`), the player they run on
 * (./unityfx), and since 2026-12-11 the renderer they are drawn through (./postprocessing). Nothing of their look is
 * changed here. Only two things the sandbox cannot know about:
 *
 *   slope    the sandbox's floor is flat; the forest is not. The effect is laid on the ground's slope where it is
 *            cast, `lift` above it;
 *   grass    the sandbox's floor is bare; the forest's grass is knee-high and stood in front of these low effects.
 *            The grass under them is pressed flat while they play (given to the grass as actors are:
 *            Game.treadGrass); a circle all the way flat to its edge and `flat` past it (its rim), the grass
 *            rising again over `margin` past that (a foot's press is deepest in the middle only: under Tide Rune's
 *            3 m rune the grass stood half up and hid its lines and its rim);
 *   height   the effects share one root (index.js), set to the ground where the last cast began; a later cast from
 *            higher or lower ground moved everything already playing up or down with it. What is placed here keeps
 *            its own height; Water Shield, a self cast that follows her (`carried`), is kept on the ground under
 *            her as she walks, up and down, with the grass flat under its pool;
 *   pool     (Water Shield, at the user's asking, 2026-12-12: the dome only) the layers of its pool on the ground are
 *            not shown (`hide`: each a layer's name, and its render mode where two share a name);
 *   ground   the sandbox's floor is flat out to the horizon; the forest's ground is flat for a few metres. Storm
 *            Sigil's charge glow is two sprites lying on the floor, 27 m and 20 m across (`overGround`; Tide Rune
 *            has the same two, 16 m and 19 m), and the
 *            forest's ground, rising half a metre within 12 m of where it is cast, cut them off in hard straight
 *            lines: a blue square on the grass. Those two are tested against the depth prepass, softly (the
 *            prefab's own soft-particle fade, 10 cm), instead of against the depth buffer, so they thin out where
 *            the ground comes up to them. What stands in front of them still hides them; the grass is not in the
 *            prepass, so they lie over it, as they do over the sandbox's bare floor.
 *
 * The assets are someone else's (reference only) and are NOT in this repo or a build: the dev server reads them in
 * place under /kfx/ (vite.config.ts), as the sandbox's does. Without the library the abilities cast, light and
 * shake, and draw nothing.
 */
import { Matrix4, Vector3 } from 'three';
import { settings } from './config/settings.js';
import { FlameConeAbility } from './abilities/FlameConeAbility.js';
import { IcicleAbility, ICICLE_SOURCE } from './abilities/IcicleAbility.js';
import { SigilAbility } from './abilities/SigilAbility.js';
import { RuneAbility } from './abilities/RuneAbility.js';
import { ShieldAbility } from './abilities/ShieldAbility.js';
import { TorrentAbility } from './abilities/TorrentAbility.js';
import { VortexAbility } from './abilities/VortexAbility.js';
import { FrostRuneAbility } from './abilities/FrostRuneAbility.js';
import { VenomAbility } from './abilities/VenomAbility.js';
import { PlasmaAbility } from './abilities/PlasmaAbility.js';
import { Place } from './abilities/UnityFxAbility.js';

/**
 * `press`: cone, discs along it [metres along, radius], for so many seconds; circle, a margin round it (Icicle Rain
 * for its rain and `after` it; Storm Sigil and Tide Rune, `ring`s, for as long as they play).
 * `ring`: a circle on the ground, `zoneRadius` across, not turned to the cast (in the sandbox it is not either).
 */
export const PREFAB_IN_GAME = {
  cone: { label: 'Flame Cone', lift: 0.3, slopeAhead: 9, slopeAside: 3, press: { discs: [[2.5, 2.2], [6.5, 3.4], [11, 4.4]], seconds: 5 } },
  icicle: { label: 'Icicle Rain', lift: 0.12, press: { margin: 0.6, after: 1.5 } },
  sigil: { label: 'Storm Sigil', ring: true, lift: 0.12, press: { flat: 0.4, margin: 0.6 }, overGround: ['FuzzAdd', 'FuzzAlpha'] },
  rune: { label: 'Tide Rune', ring: true, lift: 0.12, press: { flat: 0.4, margin: 0.6 }, overGround: ['FuzzAdd', 'FuzzAlpha'] },
  vortex: { label: 'Necro Vortex', ring: true, lift: 0.12, press: { flat: 0.4, margin: 0.6 } },
  frostrune: { label: 'Deathfrost Rune', ring: true, lift: 0.12, press: { flat: 0.4, margin: 0.6 } },
  // (the dome at its settings' scale is 4 m across, on a pool as wide. No lift: its pool's layers fade by how near the
  // floor they are, so at the sandbox's own 2 cm over the ground, as there)
  shield: {
    label: 'Water Shield',
    carried: true,
    lift: 0,
    press: { radius: 2, margin: 0.6 },
    // its pool: the two ground discs and the ring on them, the ripples, and the glows lying on the ground (the 31 m
    // flat flare, not the dome's own camera-facing one of the same name)
    hide: [['Hit_Water2_Shockwave_new_add_soft'], ['Waterfoam_ground_add'], ['Aura_Water2_Shockwave_add_soft'], ['Circle_ChuinkyAdd'], ['FuzzAdd'], ['FuzzAlpha'], ['Flare', 2]],
  },
};

/**
 * The sandbox's one-prefab skills (abilities/UnityFxAbility.js: the five skill rows) need no entry above: they are
 * fitted by how the sandbox places them (`SOURCE.place`):
 *   ZONE, and SELF where it stays put   a `ring` (laid on the slope, grass flat under it and a little past);
 *   SELF that follows (a shield, a ring round her)   `carried` (on the ground under her as she goes, grass flat);
 *   HAND, FRONT, TARGET   `level`: turned level (the sandbox turns them with a lookAt that takes the shared root's
 *     height for none: on high or low ground they would tilt), FRONT and TARGET on the ground where they stand.
 */
function fitFor(kind, ability) {
  const source = ability.constructor.SOURCE;
  // (a ring the sandbox sets higher than a ground ring's lift keeps its own height: Volt Ring, at the waist, 1 m;
  // nothing of it is on the ground, so no grass is pressed under it)
  const height = settings[kind]?.groundHeight ?? 0.02;
  const ring = height > 0.3 ? { ring: true, lift: height, press: null } : { ring: true, lift: Math.max(0.12, height), press: { flat: 0.4, margin: 0.6 } };
  switch (source?.place) {
    case Place.ZONE:
      return ring;
    case Place.SELF:
      return source.follow ? { carried: true, lift: 0, press: { radius: settings[kind]?.zoneRadius ?? 2, margin: 0.6 } } : ring;
    case Place.HAND:
    case Place.FRONT:
    case Place.TARGET:
      return { level: source.place, follow: !!source.follow };
    default:
      return null;
  }
}

const _fwd = new Vector3();
const _side = new Vector3();
const _up = new Vector3();
const _basis = new Matrix4();
const _north = new Vector3(0, 0, 1);

export class PrefabInGame {
  /** @param {((x: number, z: number) => number) | null} ground the ground's height in the world */
  constructor(ground = null, root = null) {
    this.ground = ground;
    /** The effects' shared root (its height is the ground where the last cast began). */
    this.root = root;
    /** Casts being looked after: the sandbox's ability, where it was cast from and along, and the ground's height there. */
    this.casts = [];
    // ask for the assets now, not at the first cast
    FlameConeAbility.preload();
    IcicleAbility.preload();
    SigilAbility.preload();
    RuneAbility.preload();
    ShieldAbility.preload();
    TorrentAbility.preload();
    VortexAbility.preload();
    FrostRuneAbility.preload();
    // (and Venom Shot's and Plasma Bolt's, her moves: nothing of the ground to fit, but its assets come from the same library)
    VenomAbility.preload();
    PlasmaAbility.preload();
  }

  /** Look after a cast the ability manager has just made. `origin` and `direction` as it was given them. */
  adopt(kind, ability, origin, direction, distance, groundY, size = 1) {
    if (!ability) return;
    const P = PREFAB_IN_GAME[kind] ?? fitFor(kind, ability);
    if (!P) return;
    this.casts = this.casts.filter((c) => c.ability !== ability);
    this.casts.push({ kind, P, ability, from: origin.clone(), aim: direction.clone(), distance, groundY, size, age: 0, placed: false });
  }

  update(dt) {
    for (let i = this.casts.length - 1; i >= 0; i--) {
      const c = this.casts[i];
      if (!c.ability.isActive) {
        this.casts.splice(i, 1);
        continue;
      }
      c.age += dt;
      // (the effect is built when its assets arrive, which may be after the cast: the ability then starts it itself)
      if (!c.placed && c.ability.effect) {
        if (!c.P.carried && !c.P.level) this.place(c);
        // (a route skill's Lv 3: drawn larger, once, where nothing places it again; what follows her keeps its size)
        if (c.size !== 1 && !c.P.carried) c.ability.effect.root.scale.multiplyScalar(c.size);
        this.overGround(c);
        this.hideLayers(c);
        c.rootY = c.ability.effect.root.position.y;
        c.baseY = this.root?.position.y ?? 0;
        c.placed = true;
      }
      if (c.placed && c.P.level) this.level(c);
      else if (c.placed) this.hold(c);
    }
  }

  /** `slope`: the ability has put the effect where it goes on a flat floor; tip it onto the ground there. */
  place(c) {
    const P = c.P;
    const root = c.ability.effect.root;
    const ahead = c.kind === 'cone' ? P.slopeAhead : settings[c.kind].zoneRadius ?? 2.5;
    const aside = c.kind === 'cone' ? P.slopeAside : ahead;
    const back = c.kind === 'cone' ? 0 : ahead;
    // (a `ring` is not turned to the cast, in the sandbox: only tipped, about the world's axes)
    const aim = P.ring ? _north : c.aim;
    _fwd.copy(aim);
    _side.set(aim.z, 0, -aim.x);
    let h0 = 0;
    if (this.ground) {
      const h = (along, across) => this.ground(root.position.x + aim.x * along + _side.x * across, root.position.z + aim.z * along + _side.z * across) - c.groundY;
      h0 = h(0, 0);
      _fwd.y = (h(ahead, 0) - h(-back, 0)) / (ahead + back);
      _side.y = (h(0, aside) - h(0, -aside)) / (2 * aside);
    }
    _fwd.normalize();
    _up.crossVectors(_fwd, _side).normalize();
    _side.crossVectors(_up, _fwd).normalize();
    // Flame Cone blows out along its +Z (and a `ring` is left as it is, flat); Icicle Rain's icicles slant along its +X
    if (c.kind !== 'icicle') _basis.makeBasis(_side, _up, _fwd);
    else _basis.makeBasis(_fwd, _up, _side.negate());
    root.quaternion.setFromRotationMatrix(_basis);
    root.position.y = h0;
    root.position.addScaledVector(_up, P.lift);
  }

  /**
   * Torrent Beam (key 4) while it charges: the sandbox puts its water at the caster's hand once, at the cast, and turns
   * it with a lookAt that takes the shared root's height for none (on high ground the beam would tilt up or down). Here
   * it is put at the hand of whoever stands at `from` (her, moving), level, along `direction`, each frame until the
   * beam fires; then it stays.
   */
  steer(ability, from, direction) {
    const root = ability.effect?.root;
    if (!root) return;
    const c = settings.torrent;
    const base = this.root?.position.y ?? 0;
    _fwd.set(direction.x, 0, direction.z);
    if (_fwd.lengthSq() < 1e-8) return;
    _fwd.normalize();
    const ground = this.ground ? this.ground(from.x, from.z) : base;
    root.position.set(from.x + _fwd.x * c.handForward, ground - base + c.handHeight, from.z + _fwd.z * c.handForward);
    // (its +Z along the aim, level: the turn alone, whatever the root's height)
    root.rotation.set(0, Math.atan2(_fwd.x, _fwd.z), 0);
    ability.position.copy(root.position);
  }

  /** `pool`: the layers in `hide` are not drawn (once: the effect is kept for the next cast). */
  hideLayers(c) {
    const hide = c.P.hide;
    if (!hide) return;
    for (const e of c.ability.effect.emitters) {
      if (hide.some(([name, mode]) => e.layerName === name && (mode === undefined || e.renderMode === mode))) e.mesh.visible = false;
    }
  }

  /** `ground`: the layers named `overGround` fade softly against the depth prepass in place of the depth test. */
  overGround(c) {
    const P = c.P;
    if (P.overGround) {
      // `ground`: these layers' own soft fade against the depth prepass, in place of the depth test (once: the
      // effect and its materials are kept for the next cast)
      for (const e of c.ability.effect.emitters) {
        const m = e.mesh.material;
        if (m.userData.overGround || !P.overGround.some((name) => e.mesh.name.endsWith(`:${name}`))) continue;
        m.userData.overGround = true;
        m.depthTest = false;
        m.defines.USE_SOFT_ALPHA = '';
        m.needsUpdate = true;
      }
    }
  }

  /**
   * `height`: what is placed stays at its own height whatever the shared root does since; what is carried stands on
   * the ground under where it is now (the ability has just put it there, at the sandbox's floor height).
   */
  hold(c) {
    const base = this.root?.position.y ?? 0;
    const root = c.ability.effect.root;
    if (!c.P.carried) {
      root.position.y = c.rootY + c.baseY - base;
      return;
    }
    const s = settings[c.kind];
    const ground = this.ground ? this.ground(root.position.x, root.position.z) : base;
    root.position.y = ground - base + s.groundHeight + c.P.lift;
    // (and its light, inside the dome)
    c.ability.position.y = ground - base + s.lightHeight;
  }

  /**
   * `level` (the sandbox's HAND, FRONT and TARGET skills): turned level, about the upright only: along the aim, or for
   * TARGET back toward the caster. FRONT and TARGET stand on the ground where they are; at the hand, it stays at the
   * height it was cast at, or (one that follows the hand) where the ability has just put it.
   */
  level(c) {
    const a = c.ability;
    const root = a.effect.root;
    const base = this.root?.position.y ?? 0;
    const yaw =
      c.P.level === Place.TARGET
        ? Math.atan2(a.origin.x - root.position.x, a.origin.z - root.position.z)
        : Math.atan2(a.direction.x, a.direction.z);
    root.rotation.set(0, yaw, 0);
    if (c.P.level !== Place.HAND) {
      const ground = this.ground ? this.ground(root.position.x, root.position.z) : base;
      root.position.y = ground - base + (settings[c.kind]?.groundHeight ?? 0.02);
    } else if (!c.P.follow) root.position.y = c.rootY + c.baseY - base;
  }

  /** `grass`: where it is pressed flat just now, [{ x, z, radius, core }] in the world. */
  pressed() {
    const out = [];
    for (const c of this.casts) {
      const P = c.P;
      if (P.level || !P.press) continue;
      if (P.carried) {
        // round where it is now
        if (!c.placed) continue;
        const at = c.ability.effect.root.position;
        const r = P.press.radius;
        out.push({ x: at.x, z: at.z, radius: r + P.press.margin, core: r / (r + P.press.margin) });
      } else if (c.kind === 'cone') {
        if (c.age > P.press.seconds) continue;
        for (const [along, radius] of P.press.discs) out.push({ x: c.from.x + c.aim.x * along, z: c.from.z + c.aim.z * along, radius });
      } else if (P.ring || c.age < Math.min(ICICLE_SOURCE.rainFor, settings.icicle.rainTime) + P.press.after) {
        const r = (settings[c.kind].zoneRadius ?? 2.5) + (P.press.flat ?? 0);
        // (round the effect where it stands once placed: a ring cast at her stands where she was, not along the aim)
        const at = c.placed ? c.ability.effect.root.position : { x: c.from.x + c.aim.x * c.distance, z: c.from.z + c.aim.z * c.distance };
        out.push({ x: at.x, z: at.z, radius: r + P.press.margin, core: r / (r + P.press.margin) });
      }
    }
    return out;
  }

  clear() {
    this.casts.length = 0;
  }
}

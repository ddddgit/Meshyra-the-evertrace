import * as THREE from 'three';
import { ELEMENT_ALTAR, GATHER, HERB_GARDEN, MAP_SOUND, type GatherModelId,
  ARENA,
  BORROWED,
  CANOPY,
  HORIZON,
  CHAPTER1,
  COTTAGE,
  DECOR,
  ELEMENT_COLORS,
  GRASS,
  GROUND,
  TERRAIN,
  TRAILS,
  WOODS,
  LAIR,
  RING_LOOK,
  LIGHTNING_LEAF,
  MOLTEN,
  ALTARS,
  CHEST,
  PICKUP,
  STAR_TREE,
  FALLS,
  CANYON,
  POND,
  LOOK,
  YARD,
  YARD_FX,
  RUNE_GOLD,
  landmark,
  type ElementKey,
  type GateDef,
  type GateId,
  type ZoneKey,
} from './data';
import { leafBlade } from './leafModel';
import { applyPbr, mulberry32, roughen, seeThrough, splitByRegion } from './sceneUtil';
import { birchBarkMaterial, borrowedStoneMaterial, borrowedStones, borrowedTreeMaterials, borrowedTrees, woodlandTrees, type Broadleaf } from './Borrowed';
import { canopyMaterial } from './Canopy';
import { ringHeart, thornVines } from './ThornRing';
import { GrassField } from '../grass/GrassField';
import { Ground, type GroundMix } from './Ground';
import { Decor, type DecorSpot } from '../grass/Decor';
import { scatterFlowers, scatterLeaves, scatterPebbles, type ScatterSite } from '../grass/Scatter';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { TrailMap, layTrail, type Near, type P, type Trail, type TrailSpec, type TrailStyle } from './trails';
import { PondWater } from './PondWater';
import { snowDressing, snowMaterial } from './CanyonSnow';
import { canyonFrame, canyonLakeOut, canyonLakeReach, canyonLakeWedge } from './canyonLake';
import { curtain, mist, rainbow, rockWall as rockFace, vines } from './Waterfall';
import { loopVolume, waterfallVolume } from './audio';
import { Butterflies, type FlowerPatch } from './Butterflies';
import { HerbGarden, gardenColliders, gardenOut, inGardenBed } from './HerbGarden';
import { RunePaper } from './RunePaper';
import { ElementAltar, altarMiddle, cutDeck, deckRadius, elementFootOut, nearElementFoot } from './ElementAltar';
import { YardFx, cutFrozen, frozenFlame, frozenStreams } from './YardFx';
import { loadStones, stoneMeshes } from './Stones';
import { ROCK_NAMES, SCENERY, instanceMatrices, instanceTrees, type TreeName, type TreePlacement } from './scenery';

/** A chest in the forest (Forest.makeChest): where it stands, its model, its collider, its lid's clip, and its rising. */
interface ChestHandle {
  at: { x: number; y: number; z: number; yaw: number; opened: boolean };
  group: THREE.Group;
  collider: Circle;
  mixer: THREE.AnimationMixer | null;
  lid: THREE.AnimationAction | null;
  /** Rising out of the ground (0 to 1), or null. */
  rise: number | null;
}

/** What the player needs from a map that has walls and height. */
export interface World {
  /** Keep `pos` inside the walkable area and out of obstacles. `prev` is where it stood last frame. */
  constrain(prevX: number, prevZ: number, pos: THREE.Vector3): void;
  /** Ground height under (x, z) for something currently at height y. */
  heightAt(x: number, z: number, y: number): number;
  /** Unit normal of whatever she is standing on there. */
  normalAt(x: number, z: number, y: number, out: THREE.Vector3): THREE.Vector3;
  /** Steepness there, in degrees. Decks and ramps count as level. */
  slopeAt(x: number, z: number, y: number): number;
}

interface Circle {
  kind: 'circle';
  x: number;
  z: number;
  r: number;
  on: boolean;
}
interface Capsule {
  kind: 'capsule';
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  r: number;
  on: boolean;
}
/** A rectangle with rounded corners: the core rectangle grown by `r`. Walkable ground only, never an obstacle. */
interface Rect {
  kind: 'rect';
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  r: number;
  on: boolean;
}
type Shape = Circle | Capsule;
type Walk = Shape | Rect;

/** Distance from (x, z) to the core of a walkable shape, and the nearest point of that core. */
function toCore(s: Walk, x: number, z: number): [number, number, number] {
  let cx: number;
  let cz: number;
  if (s.kind === 'circle') [cx, cz] = [s.x, s.z];
  else if (s.kind === 'rect') [cx, cz] = [Math.min(s.x2, Math.max(s.x1, x)), Math.min(s.z2, Math.max(s.z1, z))];
  else {
    const sx = s.x2 - s.x1;
    const sz = s.z2 - s.z1;
    const t = Math.min(1, Math.max(0, ((x - s.x1) * sx + (z - s.z1) * sz) / (sx * sx + sz * sz || 1)));
    [cx, cz] = [s.x1 + sx * t, s.z1 + sz * t];
  }
  return [Math.hypot(x - cx, z - cz), cx, cz];
}

/** A raised walkable rectangle (a deck, a ramp, a fallen log). */
interface Surface {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  height(x: number, z: number): number;
  /**
   * Between these x its long sides (z0, z1) are edges: nobody steps off them into the water, nor up onto them from
   * it. (The dock: it is walked on and off at its land end only.)
   */
  walled?: [number, number];
}

interface Gate {
  def: GateDef;
  group: THREE.Group;
  collider: Capsule;
  open: boolean;
  /** 0 = shut, 1 = fully open; eased toward the target each frame. */
  t: number;
  fogMats: THREE.MeshBasicMaterial[];
}

interface TreeSpot {
  x: number;
  z: number;
  s: number;
  burnt: boolean;
  /** Deep-forest filler the player never reaches: gets the light model. */
  far?: boolean;
}

const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** True where a grove of trees stands (HORIZON.grove, HORIZON.share): the woods outside the grassland are patches, not a wall. */
function inGrove(x: number, z: number): boolean {
  const g = HORIZON.grove;
  return valueNoise(x / g + 31.7, z / g + 12.4) * 0.7 + valueNoise(x / (g * 0.37) + 5.1, z / (g * 0.37) + 44.2) * 0.3 > 1 - HORIZON.share - 0.08;
}

/** Raw rolling shape, roughly −1..1: long slow swells with a little ripple on top. */
function rawRoll(x: number, z: number): number {
  const T = TERRAIN;
  return (valueNoise(x / T.swell + 11.3, z / T.swell + 4.7) - 0.5) * 2 * (1 - T.rippleShare) + (valueNoise(x / T.ripple + 3.1, z / T.ripple + 27.9) - 0.5) * 2 * T.rippleShare;
}

/** How much of the ground at (x, z) is pressed toward a level pad: 0 outside every pad and its blend band. */
function padWeight(x: number, z: number): number {
  let w = 0;
  for (const pad of PADS) w = Math.max(w, 1 - smooth((Math.hypot(x - pad.x, z - pad.z) - pad.r) / pad.blend));
  return w;
}

/**
 * The rolling shape is stretched so that, measured over the open grassland OUTSIDE every pad and blend band,
 * its highest point is +amplitude and its lowest −amplitude. Pads only flatten their own patch; they do not
 * pull the rest of the map down.
 */
let rollRange: { lo: number; hi: number } | null = null;
function rolling(x: number, z: number): number {
  if (!rollRange) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let gx = -TERRAIN.edgeFrom; gx <= TERRAIN.edgeFrom; gx += 1) {
      for (let gz = -TERRAIN.edgeFrom; gz <= TERRAIN.edgeFrom; gz += 1) {
        if (Math.hypot(gx, gz) > TERRAIN.edgeFrom || padWeight(gx, gz) > 0) continue;
        const v = rawRoll(gx, gz);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    rollRange = { lo, hi };
  }
  return TERRAIN.amplitude * (((rawRoll(x, z) - rollRange.lo) / (rollRange.hi - rollRange.lo)) * 2 - 1);
}

/** A hill or knoll with straight flanks: full height inside `top`, falling evenly to nothing at `foot`. */
function mound(x: number, z: number, m: { x: number; z: number; top: number; foot: number; height: number }): number {
  const t = Math.min(1, Math.max(0, (m.foot - Math.hypot(x - m.x, z - m.z)) / (m.foot - m.top)));
  // Rounded only at the very crest and the very foot, so the flank between is one even slope.
  const e = 0.1;
  const k = t < e ? (t * t) / (2 * e) : t > 1 - e ? 1 - e - ((1 - t) * (1 - t)) / (2 * e) : t - e / 2;
  return (m.height * k) / (1 - e);
}

/** Rolling ground with the level pads pressed into it — everything except the carved paths and the water. */
function baseHeight(x: number, z: number): number {
  const T = TERRAIN;
  // Step one: the full rolling shape. Step two: flatten only inside each pad and its blend band.
  let h = rolling(x, z);
  // The forest ring at the map's edge rises into low hills.
  const r = Math.hypot(x, z);
  h += T.edgeRise * smooth((r - T.edgeFrom) / (ARENA.radius - T.edgeFrom));
  // Level pads, each blended out over several units so there is never a step.
  for (const pad of PADS) {
    const w = 1 - smooth((Math.hypot(x - pad.x, z - pad.z) - pad.r) / pad.blend);
    if (w > 0) h += (pad.h - h) * w;
  }
  // The two set-piece slopes (see TERRAIN.testSlope / steepKnoll) stand on top of whatever is there.
  h += mound(x, z, T.testSlope) + mound(x, z, T.steepKnoll);
  return h;
}

/**
 * THE height of the ground at (x, z). Every system asks this one function: the terrain mesh, Meshy,
 * enemies, grass, trees, props, the camera and the foot IK. It is analytic, so the same spot always
 * gives the same height and it is cheap enough to call many times a frame.
 *
 *   grassland  rolling, about ±1.2, gentle slopes
 *   paths      worn 0.15-0.25 into the ground they cross, a little higher along the middle (see TRAILS)
 *   water      the pool and stream bed are the lowest ground on the map
 *   pads       rune circle and its clear ground, Thornmaw's ring (+0.3), the cabin, small level
 *              footings under the built landmarks
 *   edge       the forest ring rises 2–3 into low hills
 */
export function terrainHeight(x: number, z: number): number {
  // (The Blender export of the ground was made from this same formula and matches it to the millimetre, so the
  // formula is asked directly: the courtyard and the footpaths were shaped after that export was made.)
  // Footpaths are worn into whatever ground they cross.
  return landHeight(x, z) - trailCut(x, z);
}

/** The ground with no footpath worn into it yet: the land as shaped, the courtyard pressed level and eased out past its fence. */
function landHeight(x: number, z: number): number {
  const h = bakedHeight(x, z);
  const out = outsideCourt(x, z);
  return out < COURT.blend ? h + (COURT.level - h) * (1 - smooth(Math.max(0, out) / COURT.blend)) : h;
}

/**
 * The built-in terrain, worked out once on a grid and read from it after that. The formula is asked millions of
 * times while the map is made (every ground vertex, every texel of the ground's material and its slope, every
 * plant), and on a map this size asking it afresh each time took a quarter of a minute. `TERRAIN.bake` is the
 * grid's spacing: fine enough that a path's cut and its soft edges keep their shape.
 */
let bake: { n: number; half: number; per: number; data: Float32Array } | null = null;
export function bakedHeight(x: number, z: number): number {
  if (!bake) {
    const half = ARENA.groundRadius;
    const n = Math.round((2 * half) / TERRAIN.bake) + 1;
    const data = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      const gz = -half + (j / (n - 1)) * 2 * half;
      for (let i = 0; i < n; i++) data[j * n + i] = builtInHeight(-half + (i / (n - 1)) * 2 * half, gz);
    }
    bake = { n, half, per: (n - 1) / (2 * half), data };
  }
  const b = bake;
  // beyond the grid the ground carries on level with its edge
  const c = Math.min(Math.max((x + b.half) * b.per, 0), b.n - 1);
  const r = Math.min(Math.max((z + b.half) * b.per, 0), b.n - 1);
  const c0 = Math.min(Math.floor(c), b.n - 2);
  const r0 = Math.min(Math.floor(r), b.n - 2);
  const fc = c - c0;
  const fr = r - r0;
  const k = r0 * b.n + c0;
  const d = b.data;
  return (d[k] * (1 - fc) + d[k + 1] * fc) * (1 - fr) + (d[k + b.n] * (1 - fc) + d[k + b.n + 1] * fc) * fr;
}

/** The lake's shore as worked out from POND: bearings (radians, rising) and the distance of the shore on each. */
let pondShore: { at: number[]; r: number[] } | null = null;
function pondShape(): { at: number[]; r: number[] } {
  if (pondShore) return pondShore;
  const P = CHAPTER1.water.pond;
  const at = POND.shore.map((p) => (p.at * Math.PI) / 180);
  // how high the land lies on each bearing, before any water is cut into it
  const land = at.map((a) => (baseHeight(P.x + Math.cos(a) * 4.5, P.z + Math.sin(a) * 4.5) + baseHeight(P.x + Math.cos(a) * 6.5, P.z + Math.sin(a) * 6.5)) / 2);
  const mean = land.reduce((sum, h) => sum + h, 0) / land.length;
  // more water where the ground is low, less where it is high
  const r = POND.shore.map((p, i) => (p.fixed ? p.r : Math.min(POND.reach[1], Math.max(POND.reach[0], p.r + POND.follow * (mean - land[i])))));
  pondShore = { at, r };
  return pondShore;
}

/** How far the lake's shore lies from its middle on bearing `theta` (0 east, turning toward south): a smooth curve through the shore's points. */
function pondRadius(theta: number): number {
  const { at, r } = pondShape();
  return curveRadius(at, r, theta);
}

/** The big lake's shore, the same way: bearings and distances round its own middle. */
const LAKE_AT = POND.lake.shore.map((p) => (p.at * Math.PI) / 180);
const LAKE_R = POND.lake.shore.map((p) => p.r);

/** A smooth closed curve through points given as bearings `at` (rising) and distances `r`: the distance on bearing `theta`. */
function curveRadius(at: number[], r: number[], theta: number): number {
  const n = at.length;
  const turn = Math.PI * 2;
  const t = ((theta % turn) + turn) % turn;
  let i = n - 1;
  for (let k = 0; k < n; k++) if (at[k] <= t) i = k;
  if (t < at[0]) i = n - 1;
  const j = (i + 1) % n;
  const a0 = at[i] - (t < at[0] ? turn : 0);
  const a1 = at[j] + (j === 0 && t >= at[0] ? turn : 0);
  const span = a1 - a0;
  const u = (t - a0) / span;
  // slopes at the two points, from their neighbours either side
  const slope = (k: number) => {
    const before = (k - 1 + n) % n;
    const after = (k + 1) % n;
    const width = ((at[after] - at[before]) % turn + turn) % turn || turn;
    return (r[after] - r[before]) / width;
  };
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * r[i] + (u3 - 2 * u2 + u) * span * slope(i) + (-2 * u3 + 3 * u2) * r[j] + (u3 - u2) * span * slope(j);
}

/**
 * How far (x, z) is outside the water's edge, negative in the water: the old pool (now the big lake's western
 * bay) and the big lake together.
 */
function pondOut(x: number, z: number, canyon = true): number {
  return waterEdge(x, z, canyon)[0];
}

/**
 * As `pondOut`, and with it how wide the bank is there. `canyon`: with the water that runs up into the canyon
 * mountain (since 2026-12-16; left out only where dice were thrown on the old shore, so they still fall the same).
 */
function waterEdge(x: number, z: number, canyon = true): [number, number, boolean] {
  const W = CHAPTER1.water;
  const L = POND.lake;
  const pool = Math.hypot(x - W.pond.x, z - W.pond.z) - pondRadius(Math.atan2(z - W.pond.z, x - W.pond.x));
  // the big lake, cut off a little inside the edge of the ground
  const bearing = Math.atan2(z - L.z, x - L.x);
  // (the marked outline, with bays and points worked into it so no stretch of shore is a clean curve)
  const ragged = L.ragged * (0.5 * Math.sin(bearing * 7 + 1.1) + 0.3 * Math.sin(bearing * 13 + 2.4) + 0.2 * Math.sin(bearing * 23 + 0.6));
  const lake = Math.max(Math.hypot(x - L.x, z - L.z) - curveRadius(LAKE_AT, LAKE_R, bearing) - ragged, x - L.eastEdge - 0.5 * ragged);
  const fed = canyon ? canyonLakeOut(x, z) : Infinity;
  const wet = Math.min(pool, lake, fed);
  return [wet, TERRAIN.bankBlend, fed <= wet];
}

/**
 * How deep the water is at (x, z); 0 on dry ground. Shelving from the shore: the old pool to POND.depth, the big
 * lake on down to POND.deepest. `steep`: where the lake runs up into the canyon mountain it is a cold mountain lake,
 * deep right from its rocky edge (POND.deepest within CANYON.shelf metres).
 */
function waterDepth(out: number, steep = false): number {
  if (out >= 0) return 0;
  if (steep) return POND.deepest * smooth(-out / CANYON.shelf);
  return POND.depth * smooth(-out / POND.shelf) + (POND.deepest - POND.depth) * smooth((-out - POND.shelf) / POND.deepShelf);
}

/** The ground before any footpath is worn into it: the rolling land, the pads, the water, the way out. */
export function builtInHeight(x: number, z: number): number {
  const T = TERRAIN;
  const R = CHAPTER1.rune;
  const E = CHAPTER1.exit;
  let h = baseHeight(x, z);
  // The lake: its bank comes down to the water's edge, and from there the bed shelves away to the deep middle.
  const W = CHAPTER1.water;
  const level = T.bedHeight + T.waterDepth;
  const [out, bank, steep] = waterEdge(x, z);
  if (out < bank) h = out >= 0 ? h + (level - h) * (1 - smooth(out / bank)) : level - waterDepth(out, steep);
  // The stream's bed, dry now and so a little above the water (no water stands in it), with banks gentle enough to
  // walk down.
  const ws = 1 - smooth((distToPolyline(x, z, W.stream) - 0.7) / (T.bankBlend * 0.8));
  if (ws > 0 && T.dryStreamBed < h) h += (T.dryStreamBed - h) * ws;
  // The rune slab and the ground just round it sit a little low, as if pressed in.
  const d = Math.hypot(x - R.x, z - R.z);
  if (d < R.circleRadius + 3) h -= R.dip * (1 - smooth((d - R.circleRadius) / 3));
  // The way out behind Thornmaw's ring is one even ramp up to the door; the rim hills stand either side of it, not on it.
  if (z < E.z0) {
    const ramp = T.arenaHeight + E.rise * Math.min(1, (E.z0 - z) / (E.z0 - E.z1));
    h += (ramp - h) * (1 - smooth((Math.abs(x) - E.halfWidth - 0.6) / 4)) * smooth((E.z0 - z) / 1.5);
  }
  return h;
}

const NORMAL_STEP = 0.35;

/** Unit normal of the ground at (x, z), from the same height function. */
export function terrainNormal(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const dx = terrainHeight(x + NORMAL_STEP, z) - terrainHeight(x - NORMAL_STEP, z);
  const dz = terrainHeight(x, z + NORMAL_STEP) - terrainHeight(x, z - NORMAL_STEP);
  return out.set(-dx, 2 * NORMAL_STEP, -dz).normalize();
}

/** Steepness of the ground at (x, z), in degrees from level. */
export function terrainSlopeDeg(x: number, z: number): number {
  const dx = (terrainHeight(x + NORMAL_STEP, z) - terrainHeight(x - NORMAL_STEP, z)) / (2 * NORMAL_STEP);
  const dz = (terrainHeight(x, z + NORMAL_STEP) - terrainHeight(x, z - NORMAL_STEP)) / (2 * NORMAL_STEP);
  return (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI;
}

/** Which zone a point belongs to (drives fog, light and the HUD zone name). */
export function zoneAt(x: number, z: number): ZoneKey {
  const R = CHAPTER1.rune;
  const A = CHAPTER1.arena;
  if (Math.hypot(x - R.x, z - R.z) < R.clearRadius) return 'rune';
  if (Math.hypot(x - A.x, z - A.z) < A.radius + 1) return 'arena';
  if (z < CHAPTER1.exit.z0) return 'exit';
  if (z > CHAPTER1.mid.radius - 1.5) return 'cabin';
  if (trailEdge(x, z, 'trail') < 3) return 'trail';
  return 'mid';
}

function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.min(1, Math.max(0, ((px - x1) * dx + (pz - z1) * dz) / len2));
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t));
}

function distToPolyline(px: number, pz: number, pts: [number, number][]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) best = Math.min(best, distToSegment(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
  return best;
}

/** The middle of the courtyard: the fountain. */
const COURT = { x: CHAPTER1.cabin.x, z: CHAPTER1.cabin.z - YARD.court.north, ...YARD.court };
/** Where the cottage's origin stands on the map. */
const COTTAGE_AT = { x: COURT.x + COTTAGE.at.dx, z: COURT.z + COTTAGE.at.dz };
/** The house's wall rectangles where they stand on the map: west, east, north, south edge and height. */
const HOUSE_PARTS = COTTAGE.parts.map((p) => ({ x0: COTTAGE_AT.x + p.x0 * COTTAGE.scale, x1: COTTAGE_AT.x + p.x1 * COTTAGE.scale, z0: COTTAGE_AT.z + p.z0 * COTTAGE.scale, z1: COTTAGE_AT.z + p.z1 * COTTAGE.scale, height: p.height * COTTAGE.scale }));
/** The foot of the big door. */
const DOOR_AT = { x: COTTAGE_AT.x + COTTAGE.door.x * COTTAGE.scale, z: COTTAGE_AT.z + COTTAGE.door.z * COTTAGE.scale };

/** One thing standing in the courtyard. `tip` and `tilt` lean it forward and sideways (radians). */
interface YardSpot {
  model: string;
  x: number;
  z: number;
  turn: number;
  tip: number;
  tilt: number;
  sink: number;
  r: number;
  half: number;
  bare: number;
  turf: boolean;
  stretch: number;
  /** Drawn this many times its modelled height. */
  tall: number;
  scale: number;
  /** A building's rectangle to bump into (half width, half depth), and the height the camera keeps out of it to. */
  box?: [number, number];
  camera?: number;
  /** A floor she walks on (the altar's deck), not a thing to bump into. */
  walk?: boolean;
}

/** The fence: each side of the court as a run from one point to another, the north side broken by the gate. */
const FENCE_RUNS: [number, number, number, number][] = [
  [COURT.x - COURT.halfX, COURT.z - COURT.halfZ, COURT.x - COURT.gate, COURT.z - COURT.halfZ],
  [COURT.x + COURT.gate, COURT.z - COURT.halfZ, COURT.x + COURT.halfX, COURT.z - COURT.halfZ],
  [COURT.x + COURT.halfX, COURT.z - COURT.halfZ, COURT.x + COURT.halfX, COURT.z + COURT.halfZ],
  [COURT.x + COURT.halfX, COURT.z + COURT.halfZ, COURT.x - COURT.halfX, COURT.z + COURT.halfZ],
  [COURT.x - COURT.halfX, COURT.z + COURT.halfZ, COURT.x - COURT.halfX, COURT.z - COURT.halfZ],
];

/**
 * The fence, piece by piece. Each side is built a stretch at a time: a stretch is a few pieces of one kind, the
 * next stretch another kind not too different in height, so the wall steps up and down the way a fence does that
 * was built and mended in bits. The gate stands between two stretches of the tallest kind. No two pieces sit
 * quite alike: each is turned, tipped and sunk a little differently, and half are back to front.
 */
function fencePieces(): YardSpot[] {
  const F = YARD.fence;
  const rand = mulberry32(F.seed);
  const between = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const pieces: YardSpot[] = [];
  FENCE_RUNS.forEach(([x1, z1, x2, z2], side) => {
    // pieces at their modelled length, set closer than that so each runs into the next: no gaps
    const run = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.max(1, Math.ceil(run / (F.length - F.overlap)));
    // which kind each piece is
    const kinds: (typeof F.kinds)[number][] = [];
    const gateKind = F.kinds.find((k) => k.model === F.gate)!;
    // (sides 0 and 1 are the two halves of the north side: 0 ends at the gate, 1 begins at it)
    if (side === 1) kinds.push(gateKind, gateKind);
    const room = side === 0 ? n - 2 : n;
    while (kinds.length < room) {
      const last = kinds[kinds.length - 1];
      const fit = F.kinds.filter((k) => k !== last && (!last || Math.abs(k.height - last.height) <= F.step));
      let pick = rand() * fit.reduce((sum, k) => sum + k.weight, 0);
      const kind = fit.find((k) => (pick -= k.weight) < 0) ?? fit[fit.length - 1];
      const count = Math.round(between(kind.run[0], kind.run[1]));
      for (let i = 0; i < count && kinds.length < room; i++) kinds.push(kind);
    }
    if (side === 0) kinds.push(gateKind, gateKind);
    const along = Math.atan2(-(z2 - z1), x2 - x1);
    kinds.slice(0, n).forEach((kind, k) => {
      const t = (k + 0.5) / n;
      pieces.push({
        model: kind.model,
        x: x1 + (x2 - x1) * t,
        z: z1 + (z2 - z1) * t,
        turn: along + (rand() < 0.5 ? Math.PI : 0) + between(-F.yaw, F.yaw),
        tip: between(-F.lean, F.lean),
        tilt: between(-F.roll, F.roll),
        sink: between(F.sink[0], F.sink[1]),
        r: 0,
        half: 0,
        bare: 0,
        turf: false,
        stretch: 1,
        tall: F.tall,
        scale: 1,
      });
    });
  });
  return pieces;
}

/** Where each thing in the courtyard stands on the map, the fence pieces included. */
const YARD_SPOTS: YardSpot[] = [
  ...YARD.items.map((i) => ({ model: i.model as string, x: COURT.x + i.dx, z: COURT.z + i.dz, turn: i.turn, tip: 0, tilt: 0, sink: i.sink ?? YARD.sink, r: i.r ?? 0, half: i.half ?? 0, bare: i.bare ?? 0, turf: i.turf ?? false, stretch: 1, tall: i.tall ?? 1, scale: i.scale ?? 1, box: i.box, camera: i.camera, walk: i.walk ?? false })),
  ...fencePieces(),
];

/** How far (x, z) is outside the court's fence; negative inside. */
function outsideCourt(x: number, z: number): number {
  const dx = Math.abs(x - COURT.x) - COURT.halfX;
  const dz = Math.abs(z - COURT.z) - COURT.halfZ;
  return dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz);
}

/** Is (x, z) in the courtyard or just outside its fence, where nothing from the forest stands? */
function inYard(x: number, z: number, pad = 0): boolean {
  return outsideCourt(x, z) < YARD.clear + pad;
}

/**
 * How far (x, z) is from the courtyard's paved or built-on ground; negative on it. Nothing grows there and the
 * earth shows at its edges: the round the fountain stands on, the house, and round the big pieces.
 */
function offPaving(x: number, z: number, worn = false): number {
  let d = Infinity;
  for (const p of HOUSE_PARTS) d = Math.min(d, Math.max(p.x0 - 1.2 - x, x - p.x1 - 0.9, p.z0 - 1.5 - z, z - p.z1 - 0.9));
  for (const y of YARD_SPOTS) {
    if (y.bare) {
      // (`worn` asks where the earth shows: not round a piece the lawn runs up to)
      if (!(worn && y.turf)) d = Math.min(d, Math.hypot(x - y.x, z - y.z) - y.bare);
    }
  }
  return d;
}

/** Is (x, z) inside the house's walls or within `COTTAGE.treeGap` of them? */
function nearCottage(x: number, z: number, gap: number = COTTAGE.treeGap): boolean {
  return HOUSE_PARTS.some((p) => x > p.x0 - gap && x < p.x1 + gap && z > p.z0 - gap && z < p.z1 + gap);
}

/** Ground pressed level: centre, radius of the flat part, its height, and how wide the blend back to the hills is. */
const PADS: { x: number; z: number; r: number; h: number; blend: number }[] = [
  { x: CHAPTER1.rune.x, z: CHAPTER1.rune.z, r: CHAPTER1.rune.clearRadius, h: 0, blend: 7 },
  { x: CHAPTER1.arena.x, z: CHAPTER1.arena.z, r: CHAPTER1.arena.radius, h: TERRAIN.arenaHeight, blend: 6 },
  { x: CHAPTER1.cabin.x, z: CHAPTER1.cabin.z - 2.5, r: 8.5, h: 0, blend: 6 },
  // Footings under the built landmarks, which are made for level ground. (The elder's clearing keeps the one the
  // lookout tower stood on.)
  { x: CHAPTER1.clearing.x, z: CHAPTER1.clearing.z, r: CHAPTER1.clearing.radius, h: 0, blend: 6 },
  { x: landmark('crackedWall').x + 2.5, z: landmark('crackedWall').z, r: 6, h: 0, blend: 6 },
];

// ================================================================ footpaths

/** A path's style as TRAILS gives it: what src/game/trails.ts needs, and what the map adds (width, wear, breaks). */
type PathStyle = TrailStyle & { readonly width: readonly [number, number]; readonly wear: readonly [number, number]; readonly breaks?: readonly (readonly [number, number])[]; readonly fade?: boolean; readonly route?: unknown; readonly legBends?: unknown };

/** Every footpath on the map, laid the first time anything asks (the ground's shape has to exist first). */
let trailSet: { trails: Trail[]; map: TrailMap; specs: TrailSpec[] } | null = null;
function trails(): { trails: Trail[]; map: TrailMap; specs: TrailSpec[] } {
  if (trailSet) return trailSet;
  const C = CHAPTER1;
  const R = C.rune;
  const A = C.arena;
  const E = C.exit;
  const W = C.water;
  const Wd = TRAILS.width;
  const spot = (model: string) => YARD_SPOTS.find((y) => y.model === model)!;
  const fountain = spot('fountain');
  // the round of earth the fountain stands on: the court's paths all start from its edge
  const round = fountain.bare - 0.5;
  const fromFountain = (x: number, z: number): P => {
    const d = Math.hypot(x - COURT.x, z - COURT.z);
    return [COURT.x + ((x - COURT.x) / d) * round, COURT.z + ((z - COURT.z) / d) * round];
  };
  /** The point `gap` short of (x, z), coming from the fountain. */
  const shortOf = (x: number, z: number, gap: number): P => {
    const d = Math.hypot(x - COURT.x, z - COURT.z);
    return [x - ((x - COURT.x) / d) * gap, z - ((z - COURT.z) / d) * gap];
  };
  const gate: P = [COURT.x, COURT.z - COURT.halfZ];
  const altar = spot(ELEMENT_ALTAR.deck);
  const fire = spot('campfire');
  const altarFoot = shortOf(altar.x, altar.z, altar.bare + 0.2);
  const fireSide = shortOf(fire.x, fire.z, fire.bare + 0.3);
  const doorStep: P = [DOOR_AT.x, DOOR_AT.z - 0.8];
  const St: Record<string, PathStyle> = TRAILS.paths;
  // the stream's bank: the stream's own line moved sideways, walked toward the pool
  const upstream = [...W.stream].reverse();
  // (one bank the whole way: whichever side of the stream as a whole the rune circle lies on)
  const [sFirst, sLast] = [upstream[0], upstream[upstream.length - 1]];
  const sLen = Math.hypot(sLast[0] - sFirst[0], sLast[1] - sFirst[1]) || 1;
  let bankSide: P = [-(sLast[1] - sFirst[1]) / sLen, (sLast[0] - sFirst[0]) / sLen];
  if (bankSide[0] * (R.x - sFirst[0]) + bankSide[1] * (R.z - sFirst[1]) < 0) bankSide = [-bankSide[0], -bankSide[1]];
  const bank: P[] = upstream.map(([sx, sz], i): P => {
    const [ax, az] = upstream[Math.max(0, i - 1)];
    const [bx, bz] = upstream[Math.min(upstream.length - 1, i + 1)];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    // square to the stream here, on that bank
    let nx = -(bz - az) / len;
    let nz = (bx - ax) / len;
    if (nx * bankSide[0] + nz * bankSide[1] < 0) [nx, nz] = [-nx, -nz];
    return [sx + nx * TRAILS.bank, sz + nz * TRAILS.bank];
  });
  // it joins the bank a few steps before the stream begins, and leaves it at the pool's edge
  const [h0, h1] = [upstream[0], upstream[1]];
  const headLen = Math.hypot(h1[0] - h0[0], h1[1] - h0[1]) || 1;
  const bankStart: P = [bank[0][0] - ((h1[0] - h0[0]) / headLen) * 3.5, bank[0][1] - ((h1[1] - h0[1]) / headLen) * 3.5];
  const shoreward = Math.atan2(bank[bank.length - 1][1] - W.pond.z, bank[bank.length - 1][0] - W.pond.x);
  const bankEnd: P = [W.pond.x + Math.cos(shoreward) * (pondRadius(shoreward) + 1.3), W.pond.z + Math.sin(shoreward) * (pondRadius(shoreward) + 1.3)];
  const specs: TrailSpec[] = [
    // from the courtyard gate across the grassland to the rune circle
    { name: 'trail', from: gate, to: [0, R.circleRadius + 1.5], seed: 1, style: St.trail, route: St.trail.route as P[] | undefined, legBends: St.trail.legBends as (number | null)[] | undefined, fromDir: [0, -1] },
    // from the rune circle out to the clue sites and north to the mouth of Thornmaw's ring, each ending a couple of steps short
    { name: 'fire', from: [-4.6, 0.6], to: [landmark('burntTree').x + 1.9, landmark('burntTree').z + 0.9], seed: 2, style: St.fire, route: St.fire.route as P[] | undefined, legBends: St.fire.legBends as (number | null)[] | undefined },
    { name: 'electric', from: [-3.4, -3.6], to: [landmark('lightningTree').x + 2, landmark('lightningTree').z + 2], seed: 3, style: St.electric, route: St.electric.route as P[] | undefined, legBends: St.electric.legBends as (number | null)[] | undefined },
    { name: 'creek', from: [4.6, 0.9], to: bankEnd, seed: 4, style: St.creek, route: St.creek.route as P[] | undefined, legBends: St.creek.legBends as (number | null)[] | undefined, via: [bankStart, ...bank.slice(0, -1)] },
    { name: 'north', from: [0, -4.8], to: [0, A.z + 14.6], seed: 5, style: St.north, route: St.north.route as P[] | undefined, legBends: St.north.legBends as (number | null)[] | undefined },
    // the way out behind the ring
    { name: 'exit', from: [0, A.z - 14.6], to: [0, A.z - 21.2], seed: 6, style: St.exit },
    // inside the court: from the fountain's round to the gate, the house door, the altar's steps and the fire
    { name: 'court-gate', from: fromFountain(gate[0], gate[1]), to: gate, seed: 7, style: St['court-gate'], toDir: [0, -1] },
    { name: 'court-door', from: fromFountain(doorStep[0], doorStep[1]), to: doorStep, seed: 8, style: St['court-door'], toDir: [0, 1] },
    { name: 'court-altar', from: fromFountain(altarFoot[0], altarFoot[1]), to: altarFoot, seed: 9, style: St['court-altar'] },
    { name: 'court-fire', from: fromFountain(fireSide[0], fireSide[1]), to: fireSide, seed: 10, style: St['court-fire'] },
  ];
  const byName = new Map<string, TrailSpec>();
  /** Things a path goes round, each as a circle. */
  const round_: { x: number; z: number; r: number }[] = [
    ...YARD_SPOTS.filter((y) => y.r > 0).map((y) => ({ x: y.x, z: y.z, r: Math.max(y.r, y.bare) + 0.9 })),
    { x: R.x, z: R.z, r: R.circleRadius + 0.8 },
    { x: landmark('burntTree').x, z: landmark('burntTree').z, r: 2.2 },
    { x: landmark('lightningTree').x, z: landmark('lightningTree').z, r: 2.2 },
    { x: C.elder.x, z: C.elder.z, r: C.elder.radius + 1 },
    // the stone ring's pillars (the side path comes in between two of them)
    ...C.stoneRing.pillars.map(([px, pz]) => ({ x: C.stoneRing.x + px * C.stoneRing.spread * C.stoneRing.scale, z: C.stoneRing.z + pz * C.stoneRing.spread * C.stoneRing.scale, r: 2.4 })),
    { x: landmark('crackedWall').x + 2.5, z: landmark('crackedWall').z, r: 5 },
    { x: TERRAIN.steepKnoll.x, z: TERRAIN.steepKnoll.z, r: TERRAIN.steepKnoll.foot + 0.5 },
  ];
  const blocked = (x: number, z: number, name: string): number => {
    const sp = byName.get(name)!;
    // a path's own ends stand right against the thing it leads to
    // (the riverside path ends on the pool's own shore, so its last steps are beside the water)
    if (Math.hypot(x - sp.from[0], z - sp.from[1]) < 2.6 || Math.hypot(x - sp.to[0], z - sp.to[1]) < (name === 'creek' ? 5 : 2.6)) return 0;
    let inside = 0;
    const inCourt = name.startsWith('court');
    const out = outsideCourt(x, z);
    // the fence is crossed only at the gate
    if (inCourt) inside += Math.max(0, out + 1.8);
    else inside += Math.max(0, 1.5 - out);
    for (const p of HOUSE_PARTS) inside += Math.max(0, Math.min(x - (p.x0 - 1.6), p.x1 + 1.6 - x, z - (p.z0 - 1.6), p.z1 + 1.6 - z));
    // (the riverside path walks the pool's shore: it is only kept out of the water)
    for (const o of round_) inside += Math.max(0, o.r - Math.hypot(x - o.x, z - o.z));
    inside += Math.max(0, (name === 'creek' ? 0.1 : 0.6) - pondOut(x, z));
    // (the riverside path walks the bank: it is only kept out of the water itself)
    inside += Math.max(0, (name === 'creek' ? 1.1 : 1.6) - distToPolyline(x, z, W.stream));
    if (!inCourt) {
      // and it keeps to the ground Meshy can walk: the grassland, the neck to the gate, the way out
      if (name === 'trail') {
        if (z > C.mid.radius - 4) inside += Math.max(0, Math.abs(x) - 1.9);
      } else if (name === 'exit') inside += Math.max(0, Math.abs(x) - (E.halfWidth - 1.1));
      else {
        inside += Math.max(0, Math.hypot(x, z) - (C.mid.radius - 2));
        if (name !== 'north') inside += Math.max(0, A.radius + 2 - Math.hypot(x - A.x, z - A.z));
      }
    }
    return inside;
  };
  const profile = (x: number, z: number, along: number, length: number, name: string) => {
    const style = St[name];
    // each path's own width, wandering; no more than a forest trail's under the trees; at least `wide` where paths meet
    let full = style.width[0] + (style.width[1] - style.width[0]) * valueNoise(x / Wd.wanderEvery + 3.3, z / Wd.wanderEvery + 8.1);
    const out = outsideCourt(x, z);
    const woods = Math.max(smooth((Math.hypot(x, z) - (C.mid.radius - 2)) / 4), smooth((E.z0 + 2 - z) / 4)) * smooth(out / 2.5);
    full += (Math.min(full, Wd.forest) - full) * woods;
    const meeting = Math.min(Math.hypot(x - COURT.x, z - COURT.z) - fountain.bare, Math.hypot(x - R.x, z - R.z) - (R.circleRadius + 1.5));
    full += (Math.max(full, Wd.wide) - full) * (1 - smooth(meeting / Wd.wideWithin));
    // how trodden: it comes and goes along the way, is all but lost in a break, and a spur dies away toward its end
    let wear = style.wear[0] + (style.wear[1] - style.wear[0]) * valueNoise(x / 6 + 14.2, z / 6 + 2.9);
    const share = along / length;
    for (const [from, to] of style.breaks ?? []) wear *= 1 - 0.93 * smooth((share - from) / 0.025) * (1 - smooth((share - to) / 0.025));
    if (style.fade) wear *= 1 - smooth((share - 0.45) / 0.55);
    const B = TRAILS.bed;
    return { half: full / 2, depth: B.ruts[0] + (B.ruts[1] - B.ruts[0]) * valueNoise(x / 13 + 1.7, z / 13 + 5.5), wear };
  };
  const lay = (sp: TrailSpec): Trail => {
    byName.set(sp.name, sp);
    return layTrail(sp, TRAILS.rules, { height: landHeight, blocked, profile });
  };
  const list = specs.map(lay);
  // side paths: each leaves a path already laid, at a point of that path's own line
  const onPath = (name: string, share: number): P => {
    const t = list.find((tr) => tr.name === name)!;
    return t.pts[Math.round(share * (t.pts.length - 1))];
  };
  const Br = TRAILS.branches;
  for (const name of ['elder', 'round', 'spur'] as const) St[name] = Br[name];
  // a fork off the main way into the elder's clearing, on the side the main way is, stopping a couple of steps short of its middle
  const clearing: P = [C.clearing.x, C.clearing.z];
  const forkAt = onPath(Br.elder.off, Br.elder.at);
  const toClearing = Math.hypot(forkAt[0] - clearing[0], forkAt[1] - clearing[1]);
  list.push(lay({ name: 'elder', from: forkAt, to: [clearing[0] + ((forkAt[0] - clearing[0]) / toClearing) * C.clearing.pathShort, clearing[1] + ((forkAt[1] - clearing[1]) / toClearing) * C.clearing.pathShort], seed: 11, style: Br.elder }));
  // a way round: off the pool path and back onto it further along
  const [leave, join] = [onPath(Br.round.off, Br.round.at), onPath(Br.round.off, Br.round.rejoin)];
  const span = Math.hypot(join[0] - leave[0], join[1] - leave[1]) || 1;
  const aside: P = [(leave[0] + join[0]) / 2 + (-(join[1] - leave[1]) / span) * Br.round.aside, (leave[1] + join[1]) / 2 + ((join[0] - leave[0]) / span) * Br.round.aside];
  list.push(lay({ name: 'round', from: leave, to: join, seed: 12, style: Br.round, route: [aside], legBends: [1, 1] }));
  // a spur off the lightning-tree path that peters out in the grass
  const spurAt = onPath(Br.spur.off, Br.spur.at);
  const toward = Math.hypot(Br.spur.toward[0] - spurAt[0], Br.spur.toward[1] - spurAt[1]) || 1;
  list.push(lay({ name: 'spur', from: spurAt, to: [spurAt[0] + ((Br.spur.toward[0] - spurAt[0]) / toward) * Br.spur.reach, spurAt[1] + ((Br.spur.toward[1] - spurAt[1]) / toward) * Br.spur.reach], seed: 13, style: Br.spur }));
  for (const t of list) {
    const r = t.report;
    const line = `[paths] ${t.name}: ${t.length.toFixed(0)} m, ${r.bends} bends ${r.sides}, gaps ${r.gaps[0].toFixed(1)}-${r.gaps[1].toFixed(1)} m, swings ${r.swings[0].toFixed(1)}-${r.swings[1].toFixed(1)} m, steepest ground ${r.maxSlopeDeg.toFixed(0)} deg, ${r.blocked} points inside something${r.blockedAt ? ` (first at ${r.blockedAt[0].toFixed(1)}, ${r.blockedAt[1].toFixed(1)})` : ''}`;
    if (r.blocked || r.maxSlopeDeg > TRAILS.rules.maxSlopeDeg) console.warn(line);
    else console.info(line);
  }
  trailSet = { trails: list, map: new TrailMap(list, 8), specs };
  return trailSet;
}

/** The nearest footpath to (x, z) and how it stands there, or null when none is near. */
function trailNear(x: number, z: number): Near | null {
  return trails().map.near(x, z);
}

/** How far (x, z) is outside the nearest footpath's edge; negative on the path, Infinity when none is near. `name` asks about one path. */
function trailEdge(x: number, z: number, name?: string): number {
  const set = trails();
  const near = set.map.near(x, z, name ? set.trails.findIndex((t) => t.name === name) : -1);
  return near ? near.d - near.half : Infinity;
}

/**
 * How far the ground at (x, z) is worn down by a footpath. Across the path: two worn lines at full depth, the
 * middle a little higher between them, and a bank climbing back to the grass outside the edge.
 */
function trailCut(x: number, z: number): number {
  const near = trails().map.near(x, z);
  if (!near) return 0;
  const B = TRAILS.bed;
  if (near.d >= near.half + B.bank) return 0;
  const cut = near.d <= near.half ? near.depth - B.crown * (1 - smooth(near.d / near.half / B.rutAt)) : near.depth * (1 - smooth((near.d - near.half) / B.bank));
  // not into the rune slab itself
  const R = CHAPTER1.rune;
  // a faint path is a shallow one
  return cut * near.wear * smooth((Math.hypot(x - R.x, z - R.z) - (R.circleRadius + 0.6)) / 1.5);
}

/** Every footpath as [x, z] points, for the minimap. */
export function mapPaths(): [number, number][][] {
  return trails().trails.map((t) => t.pts.filter((_, i) => i % 3 === 0 || i === t.pts.length - 1));
}

/**
 * Chapter 1 map: Wildbond Forest. Builds every zone and landmark from basic shapes,
 * and answers the two questions movement asks: "can I stand here?" and "how high is the ground?".
 * Placeholders are named (`landmark:<id>`), so a GLB can replace a mesh without moving its trigger.
 */
export class Forest implements World {
  readonly group = new THREE.Group();
  private readonly walkable: Walk[] = [];
  private readonly colliders: Shape[] = [];
  /** The trunks of the code-placed trees, so they can stand down when the Blender scene supplies the trees. */
  private readonly treeTrunks: Circle[] = [];
  /** True once the Blender scene's terrain, trees and static landmarks are the ones on screen. */
  blenderScenery = false;
  /** True once the cottage model is the house on screen (public/assets/cottage.glb). */
  cottageShown = false;
  /** The cabin drawn before the cottage arrives, and kept if it never does: the Blender-made parts. */
  private readonly cabinParts: THREE.Object3D[] = [];
  /** The campfire's flame and the fountain's running water, once the yard has loaded. */
  private yardFx: YardFx | null = null;
  private butterflies: Butterflies | null = null;
  /** The herb garden in the courtyard, and the butterflies over its flowering beds. */
  private herbGarden: HerbGarden | null = null;
  /** The map lying on the rune stone table by the herb garden. */
  runePaper: RunePaper | null = null;
  /** The five-element altar in the courtyard, where the route flames burn. */
  elementAltar: ElementAltar | null = null;
  private gardenButterflies: Butterflies | null = null;
  /** The lake's surface. */
  private pond: PondWater | null = null;
  /** Rafts of water lilies on it. */
  /**
   * The lily rafts: every one drawn by one instanced mesh per part of the model (75 rafts as one draw, not 75), each
   * raft's place, turn and size kept to set it bobbing on the water.
   */
  private lilies: { meshes: THREE.InstancedMesh[]; parts: THREE.Matrix4[]; rafts: { x: number; z: number; turn: number; size: number }[] } | null = null;
  private readonly raftMatrix = new THREE.Matrix4();
  private readonly raftPart = new THREE.Matrix4();
  private readonly raftTurn = new THREE.Quaternion();
  private readonly raftUp = new THREE.Vector3(0, 1, 0);
  /** The Hanging Lotus by the boat (POND.lotus): where it floats, and what breathes its glow. */
  private lotusAt: { x: number; z: number } | null = null;
  /** What Meshy can pick up (PICKUP): where each is, how near she must stand, and what taking it does. */
  private readonly pickList: { id: keyof typeof PICKUP.items; x: number; z: number; reach: number; taken: boolean; take: () => void }[] = [];
  private lotus: { holder: THREE.Object3D; baseY: number; pulse: { value: number }; halo: THREE.SpriteMaterial; pool: THREE.MeshBasicMaterial } | null = null;
  /** The boat at the dock's end (the part of it the water moves). */
  private boat: THREE.Object3D | null = null;
  /** The falls' own clock, and where the main fall lands on the pool. */
  private readonly fallClock = { value: 0 };
  private fallLands: THREE.Vector2 | null = null;
  private canyonClock: { value: number } | null = null;
  /** The Molten Stones' flames (each stack's own flicker clip). */
  private readonly moltenMixers: THREE.AnimationMixer[] = [];
  /** What Meshy carries to an altar: the Molten Stones (for the fire altar), the Green Leaf (for the water altar). */
  readonly carried = new Set<'stone' | 'leaf' | 'lotus'>();
  /** The altars that wake (ALTARS.fire, ALTARS.water): where each is, its solid round, its glow (0 asleep .. 1 awake) and its light once woken. */
  private readonly wakers: Partial<Record<'fire' | 'water' | 'flower', { group: THREE.Group; x: number; z: number; r: number; lit: boolean; since: number; glow: { value: number }; light: THREE.PointLight | null }>> = {};
  /** The Hanging Lotus set on the flower altar: it opens (grows to its size) as the altar wakes. */
  private altarBloom: THREE.Group | null = null;
  /** Petals falling round the woken flower altar: the mesh, and each petal's start, fall and turn. */
  private altarPetals: { mesh: THREE.InstancedMesh; seeds: Float32Array } | null = null;
  /** The altars' clock (the water's flow runs by it). */
  private readonly altarClock = { value: 0 };
  /** The treasure chest (CHEST): where it stands, which way it faces, whether it has been opened, and its lid's clip. */
  chestAt: { x: number; y: number; z: number; yaw: number; opened: boolean } | null = null;
  /** Every chest (the treasure chest, the Star Tree's), its model, lid and collider (Forest.makeChest). */
  private readonly chests: ChestHandle[] = [];
  private mainChest: ChestHandle | null = null;
  /** The Star Tree's chest (CHAPTER1.starChest): out of sight, and not in the way, until its guard is beaten. */
  starChest: ChestHandle | null = null;
  private readonly petalTurn = new THREE.Euler();
  private readonly petalSize = new THREE.Vector3();
  private readonly petalAt = new THREE.Vector3();
  private readonly petalQ = new THREE.Quaternion();
  private readonly petalM = new THREE.Matrix4();
  private canyonSnow: ((time: number) => void) | null = null;
  private fallTold = false;
  private nextFallRing = 0;
  /** Where Meshy last sent a ring across the water by wading. */
  private readonly lastWade = new THREE.Vector2(1e9, 1e9);

  /**
   * Show the scenery authored in Blender (public/scene/chapter1-scene.glb) in place of the code-built ground,
   * trees, rocks, cabin and the two clue trees. Everything the story drives stays code-built and is left out of
   * the Blender file's picture here: the rune circle and its stones, Thornmaw's thorn ring, the water, the cliff
   * with its cave, the Green-Robed Elder, the wall you can break, the chests, the gates and the grass.
   * `trunks` are the tree trunks from the colliders file: the trees you see are the trees you bump into.
   */
  showBlenderScenery(scene: THREE.Object3D, trunks: { x: number; z: number; r: number }[]): void {
    // The ground itself stays the game's own mesh: it is built from the same Blender heights, carries the detailed
    // ground material the grass is matched to, and runs on past the map's rim under the far forest.
    // (the Blender Burnt Tree is not shown: the Star Tree stands in its place)
    const keep = /^(Cabin_|LightningTree_|spruce_|oak_|rock_|bush_|fern_|snag_)/;
    const holder = new THREE.Group();
    holder.name = 'chapter1:blenderScenery';
    // Trees, rocks, bushes and ferns: Blender decides where each one stands, how big and which way round; they are
    // drawn with the game's own instanced, textured versions of the same models.
    const plant = /^(spruce_[abc]|oak_[ab]|rock_[abc]|bush|fern|snag)_\d+/;
    const placements = new Map<TreeName, THREE.Matrix4[]>();
    scene.updateMatrixWorld(true);
    for (const o of [...scene.children]) {
      const asset = SCENERY.ready ? (plant.exec(o.name)?.[1] as TreeName | undefined) : undefined;
      // A Blender tree that would stand in the crown of one of the borrowed broadleaf trees is left out.
      // Blender's trees are not used: every tree on the map is planted by plantWoods (WOODS), kind by kind.
      if (asset && /^(spruce|oak|snag)/.test(asset)) continue;
      // Nothing but the house stands where the house stands.
      if (asset && (nearCottage(o.matrixWorld.elements[12], o.matrixWorld.elements[14]) || inYard(o.matrixWorld.elements[12], o.matrixWorld.elements[14]))) continue;
      if (asset && Math.hypot(o.matrixWorld.elements[12] - CHAPTER1.arena.x, o.matrixWorld.elements[14] - (CHAPTER1.arena.z - LAIR.back - LAIR.mound.north)) < LAIR.mound.radius) continue;
      // ...nor in the lake, which was dug after Blender set these out
      if (asset && pondOut(o.matrixWorld.elements[12], o.matrixWorld.elements[14]) < 0.8) continue;
      // ...nor inside the floating stone ring, which came after Blender set these out
      if (asset && Math.hypot(o.matrixWorld.elements[12] - CHAPTER1.stoneRing.x, o.matrixWorld.elements[14] - CHAPTER1.stoneRing.z) < CHAPTER1.stoneRing.outer) continue;
      // ...and nothing stands in a footpath: the paths were laid after Blender set these out
      if (asset && trailEdge(o.matrixWorld.elements[12], o.matrixWorld.elements[14]) < (asset === 'fern' ? 0.2 : TRAILS.clear * 0.75)) continue;
      // Blender's forest ring, like the game's own, stands in groves now and not as a wall.
      if (asset && /^(spruce|oak)/.test(asset)) {
        const tx = o.matrixWorld.elements[12];
        const tz = o.matrixWorld.elements[14];
        if (Math.hypot(tx, tz) > CHAPTER1.mid.radius + 1 && !inGrove(tx, tz) && ((Math.abs(Math.sin(tx * 12.9898 + tz * 78.233)) * 43758.5453) % 1) > HORIZON.loners) continue;
      }
      if (asset) {
        if (!placements.has(asset)) placements.set(asset, []);
        placements.get(asset)!.push(o.matrixWorld.clone());
        continue;
      }
      if (!keep.test(o.name)) continue;
      if (/^Cabin_/.test(o.name)) {
        o.visible = !this.cottageShown;
        this.cabinParts.push(o);
      }
      o.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = !/^Terrain/.test(o.name);
        mesh.receiveShadow = true;
      });
      holder.add(o);
    }
    // The rocks Blender set out over the land are drawn as the stone collection's stones, every one a different
    // shape and colour, each where a boulder was and the size it was. (Should the file not load, Blender's three
    // boulders stand in, as before.)
    const boulders: { asset: TreeName; matrices: THREE.Matrix4[] }[] = [];
    const asStones: THREE.Matrix4[] = [];
    for (const [asset, matrices] of placements) {
      const rock = /^rock_/.test(asset) ? SCENERY.trees[asset].rock : undefined;
      if (!rock) {
        // (the bushes smaller than Blender has them, each about its own foot: LOOK.blenderBushScale)
        if (asset === 'bush') for (const mx of matrices) mx.scale(new THREE.Vector3(LOOK.blenderBushScale, LOOK.blenderBushScale, LOOK.blenderBushScale));
        for (const mesh of instanceMatrices(asset, matrices, asset !== 'fern')) holder.add(mesh);
        continue;
      }
      boulders.push({ asset, matrices });
      // a unit stone in the boulder's place: as wide as it, its origin a little above the boulder's underside
      rock.computeBoundingBox();
      const box = rock.boundingBox!;
      const half = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
      const fit = new THREE.Matrix4().compose(
        new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y + (box.max.y - box.min.y) * 0.25, (box.min.z + box.max.z) / 2),
        new THREE.Quaternion(),
        new THREE.Vector3(half, half, half),
      );
      for (const mm of matrices) asStones.push(mm.clone().multiply(fit));
    }
    loadStones()
      .then((set) => {
        for (const mesh of stoneMeshes(set, asStones)) {
          for (const part of splitByRegion(mesh, LOOK.region)) {
            holder.add(part);
            this.regions.push(part);
          }
          mesh.dispose();
        }
      })
      .catch((err: Error) => {
        console.warn(`[scene] the stone collection could not be loaded (${err.message}) — keeping Blender's boulders.`);
        for (const b of boulders) for (const mesh of instanceMatrices(b.asset, b.matrices)) holder.add(mesh);
      });
    if (!holder.children.length) return;
    this.group.add(holder);
    // the Lightning-Split Tree's green leaf goes onto the Blender tree's branch
    if (holder.children.some((o) => /^LightningTree_/.test(o.name))) this.placeLeaf(LIGHTNING_LEAF.at, LIGHTNING_LEAF.out);
    // The code-built versions of the same things step aside.
    const replaced = /^(landmark:cabin|landmark:lightningTree)$/;
    const m = new THREE.Matrix4();
    const gone = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const c of this.group.children) {
      if (c === holder) continue;
      if (replaced.test(c.name)) {
        // the lantern light is the cabin's own child and stays lit: only what is drawn steps aside
        if (c.name === 'landmark:cabin') for (const part of c.children) part.visible = (part as THREE.Light).isLight === true && !this.cottageShown;
        else c.visible = false;
      }
      const inst = c as THREE.InstancedMesh;
      if (!inst.isInstancedMesh || c.name !== '') continue;
      // Code-placed trees, rocks and plants inside the map give way; the far forest beyond the rim stays as backdrop.
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, m);
        if (Math.hypot(m.elements[12], m.elements[14]) < ARENA.radius + 0.5) inst.setMatrixAt(i, gone);
      }
      inst.instanceMatrix.needsUpdate = true;
    }
    for (const t of this.treeTrunks) t.on = false;
    trunks = [];
    for (const t of trunks) this.circle(t.x, t.z, t.r);
    // The ground follows the trees now standing: Blender's inside the map, the code-placed far forest beyond its rim.
    const far = this.trees.filter((t) => Math.hypot(t.x, t.z) >= ARENA.radius + 0.5).map((t) => ({ x: t.x, z: t.z, r: 0.36 * t.s }));
    this.ground.compose([...trunks, ...far, ...this.borrowedTrunks]);
    this.layLeaves([...trunks, ...far, ...this.borrowedTrunks]);
    this.regionalise(this.group);
    this.blenderScenery = true;
  }
  /**
   * Trees, rocks, ferns, pebbles, leaves and flowers are instanced over the whole map. Left as one mesh each,
   * every one of them would be drawn every frame wherever she stands. They are cut into squares of ground
   * (`LOOK.region` across): squares off screen are skipped by the renderer, and squares further than the mist
   * lets her see are switched off (`viewReach`, set by the arena from the fog each frame).
   */
  private regions: THREE.InstancedMesh[] = [];
  viewReach = 180;

  private regionalise(parent: THREE.Object3D): void {
    for (const child of [...parent.children]) {
      if (child.name === 'ground:flowers' || child.name === 'chapter1:blenderScenery') {
        this.regionalise(child);
        continue;
      }
      const inst = child as THREE.InstancedMesh;
      if (!inst.isInstancedMesh || inst.userData.region || inst.count < 150) continue;
      parent.remove(inst);
      for (const part of splitByRegion(inst, LOOK.region)) {
        parent.add(part);
        this.regions.push(part);
      }
      inst.dispose();
    }
  }

  private readonly surfaces: Surface[] = [];
  private readonly gates = new Map<GateId, Gate>();
  private readonly rand = mulberry32(41);
  private readonly rockSpots: THREE.Matrix4[] = [];
  /** Rocks that are part of something built (walls, a shore): see flushRocks. */
  private readonly builtRocks: THREE.Matrix4[] = [];
  private readonly trees: TreeSpot[] = [];
  private readonly spin: THREE.Object3D[] = [];
  /** The pool and the stream: their ripples move. */
  private readonly waters: THREE.ShaderMaterial[] = [];
  /** Trunks of the broadleaf trees borrowed from Chapter 2: they stand whichever scenery is showing. */
  private readonly borrowedTrunks: { x: number; z: number; r: number }[] = [];
  private time = 0;
  /** Parts of the rune circle the puzzle will drive in a later stage. */
  readonly rune = {
    disc: null as THREE.MeshStandardMaterial | null,
    stones: new Map<ElementKey, THREE.Group>(),
    /** Each stone blocks the way once it has risen; the puzzle switches these on. */
    stoneColliders: new Map<ElementKey, { on: boolean }>(),
    cocoon: null as THREE.Mesh | null,
    timerRing: null as THREE.MeshBasicMaterial | null,
    timerMesh: null as THREE.Mesh | null,
    /** The faint gold light over the circle, seen from the cabin in the opening. */
    beacon: null as THREE.Sprite | null,
  };
  /** What the ground is made of at every spot: the splat map and the material drawn with it. */
  ground!: Ground;
  /** The living grass: wind, trampling, footstep flecks. */
  grass!: GrassField;
  /** The low growth (the grass, the flowers): what bends and is pressed, so it stays out of the effects' depth prepass. */
  readonly lowGrowth: THREE.Object3D[] = [];
  /** Wildflowers and glowing mushrooms dotted through it. */
  readonly decor: Decor[] = [];
  /** Solid things the camera has to stay in front of. Trees are not here: they are cut away, not collided with. */
  readonly cameraBlockers: THREE.Object3D[] = [];
  /** The thorn vines on the rim of Thornmaw's ring (they rise into the fight's wall), and its runes' glow. */
  private thorns: THREE.Object3D | null = null;
  private ringRunes: THREE.MeshBasicMaterial[] = [];
  private readonly thornColliders: Capsule[] = [];
  private thornsUp = false;
  /** 0 = lying quiet on the rim, 1 = risen into the boss ring. */
  private thornT = 0;
  private wall: THREE.Mesh | null = null;
  private readonly diaries = new Map<number, THREE.Mesh>();
  /** The Green-Robed Elder once his model has loaded: his idle loop, his head, the way he faces at rest, how far his head is turned. */
  private elderMixer: THREE.AnimationMixer | null = null;
  private elder: THREE.Object3D | null = null;
  private elderHead: THREE.Object3D | null = null;
  private elderRestYaw = 0;
  private elderHeadYaw = 0;
  private readonly elderQ = [new THREE.Quaternion(), new THREE.Quaternion()];
  /** The Lightning-Split Tree's one green leaf (its stalk's pivot, the blade that flutters, the glow round it). */
  private leaf: { pivot: THREE.Group; blade: THREE.Group; glow: THREE.Sprite } | null = null;
  /** The floating stone ring's bobbing, once its model has loaded. */
  private ringMixer: THREE.AnimationMixer | null = null;
  /** The hearth-red light on the far ridge, shown only in the ending. */
  ridgeLight: THREE.Sprite | null = null;

  constructor(groundMat: THREE.Material) {
    this.group.name = 'chapter1:forest';
    this.defineWalkable();
    void groundMat; // the free-mode arena's material; this map has its own, laid out by a splat map
    this.ground = new Ground(ARENA.groundRadius, this.groundLayout());
    this.buildGround(this.ground.material);
    this.buildCabin();
    this.buildTrail();
    this.buildPaths();
    this.buildCreek();
    this.buildStarTree();
    this.buildCreekBed();
    this.buildLightningTree();
    this.buildRuneCircle();
    this.buildWaterfallCave();
    this.buildElder();
    this.buildStoneRing();
    this.buildUnshadowStones();
    this.buildAltars();
    this.buildStoneSites();
    this.buildCrackedWall();
    this.buildExit();
    for (const def of CHAPTER1.gates) this.buildGate(def);
    this.scatterMidLayer();
    this.scatterBorrowed();
    this.plantWoods();
    this.fillDeepForest();
    this.buildFarGround();
    this.buildSkirt();
    this.flushTrees();
    this.flushRocks();
    this.buildGathering();
    // Bare earth and fallen leaves round every tree that stands.
    this.ground.compose([...this.trees.map((t) => ({ x: t.x, z: t.z, r: 0.36 * t.s })), ...this.borrowedTrunks]);
    this.scatterGrass();
    this.regionalise(this.group);
  }

  /**
   * A building in the yard (YardItem.box): its rectangle filled with short bars along its depth, side by side across
   * its width (so its corners are only a little rounded), and, given a height, a box the camera keeps out of.
   */
  private buildingBox(y: { x: number; z: number; turn: number }, [hw, hd]: [number, number], height: number): void {
    const r = Math.min(0.7, hw, hd);
    // across its width (the model's x) and along its depth (its z), turned as the model is
    const across = { x: Math.cos(y.turn), z: -Math.sin(y.turn) };
    const along = { x: Math.sin(y.turn), z: Math.cos(y.turn) };
    const rows = Math.max(1, Math.ceil((hw - r) / (r * 0.9)) * 2 + 1);
    for (let i = 0; i < rows; i++) {
      const w = rows === 1 ? 0 : -(hw - r) + (2 * (hw - r) * i) / (rows - 1);
      const cx = y.x + across.x * w;
      const cz = y.z + across.z * w;
      const d = hd - r;
      this.capsule(cx - along.x * d, cz - along.z * d, cx + along.x * d, cz + along.z * d, r);
    }
    if (height > 0) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, height, hd * 2), new THREE.MeshBasicMaterial({ visible: false }));
      box.name = 'building:cameraKeepOut';
      box.position.set(y.x, terrainHeight(y.x, y.z) + height / 2, y.z);
      box.rotation.y = y.turn;
      this.group.add(box);
      box.updateMatrixWorld(true);
      this.cameraBlockers.push(box);
    }
  }

  // ================================================================ movement

  constrain(prevX: number, prevZ: number, pos: THREE.Vector3): void {
    // Walk the move in short steps so a dash cannot skip through a thin wall.
    const dx = pos.x - prevX;
    const dz = pos.z - prevZ;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.4));
    let x = prevX;
    let z = prevZ;
    // (how high the feet are, step by step: on the dock's boards the ground under them does not count)
    let y = pos.y;
    for (let i = 0; i < steps; i++) {
      const nx = x + dx / steps;
      const nz = z + dz / steps;
      // (a step refused whole is tried along each of its two parts: so she slides along an edge, not stops dead at it)
      let out = this.settle(nx, nz, y) ?? this.settle(nx, z, y) ?? this.settle(x, nz, y);
      if (!out) break;
      // Too steep to climb: slide along the slope by keeping whichever part of the step does not go up it. (Not on
      // the dock: the bank under its boards is steep, and walking back to the shore along them used to stop dead
      // there, or slide off sideways across the boards.)
      if (!this.surfaceFor(out[0], out[1], y) && this.tooSteep(x, z, out[0], out[1])) {
        const alongX = this.settle(nx, z, y);
        const alongZ = this.settle(x, nz, y);
        if (alongX && !this.tooSteep(x, z, alongX[0], alongX[1])) out = alongX;
        else if (alongZ && !this.tooSteep(x, z, alongZ[0], alongZ[1])) out = alongZ;
        else break;
      }
      x = out[0];
      z = out[1];
      y = this.heightAt(x, z, y);
    }
    pos.x = x;
    pos.z = z;
  }

  /** The walking surface (the dock) at (x, z) that feet at `y` stand on or step up onto, if any. */
  private surfaceFor(x: number, z: number, y: number): Surface | null {
    for (const s of this.surfaces) if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && s.height(x, z) <= y + CHAPTER1.stepUp) return s;
    return null;
  }

  /** Is (x, z) under a walking surface too high above feet at `y` to step up onto? */
  private underSurface(x: number, z: number, y: number): boolean {
    return this.surfaces.some((s) => x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && s.height(x, z) > y + CHAPTER1.stepUp);
  }

  /** Resolve one small step for feet at `y`. Returns the corrected point, or null when there is no legal spot nearby. */
  private settle(x: number, z: number, y: number): [number, number] | null {
    const pr = CHAPTER1.playerRadius;
    // nobody walks in under the dock's boards from the water: its side is as good as a wall
    if (this.underSurface(x, z, y)) return null;
    // and over the water nobody steps off its long sides, nor up onto them
    for (const s of this.surfaces) {
      if (!s.walled || x < s.walled[0] || x > s.walled[1]) continue;
      const inside = z >= s.z0 && z <= s.z1;
      const atDeck = y >= s.height(x, z) - 0.15;
      if (atDeck && !inside && z > s.z0 - 1.5 && z < s.z1 + 1.5) return null;
      if (!atDeck && inside) return null;
    }
    // the lake is waded at its edge, not swum: no step is taken into water deeper than POND.lake.wade (but on the
    // dock's boards, wherever they run, the water under them does not matter)
    if (waterDepth(pondOut(x, z)) > POND.lake.wade && !this.surfaceFor(x, z, y)) return null;
    for (let pass = 0; pass < 3; pass++) {
      const r = Math.hypot(x, z);
      // (the courtyard reaches past the map's round limit in the south; inside its fence the fence is the limit)
      if (r > ARENA.playerBound && outsideCourt(x, z) > 0) {
        x *= ARENA.playerBound / r;
        z *= ARENA.playerBound / r;
      }
      [x, z] = this.intoWalkable(x, z);
      let pushed = false;
      for (const c of this.colliders) {
        if (!c.on) continue;
        let cx = c.kind === 'circle' ? c.x : c.x1;
        let cz = c.kind === 'circle' ? c.z : c.z1;
        if (c.kind === 'capsule') {
          const sx = c.x2 - c.x1;
          const sz = c.z2 - c.z1;
          const t = Math.min(1, Math.max(0, ((x - c.x1) * sx + (z - c.z1) * sz) / (sx * sx + sz * sz || 1)));
          cx = c.x1 + sx * t;
          cz = c.z1 + sz * t;
        }
        const ox = x - cx;
        const oz = z - cz;
        const d = Math.hypot(ox, oz);
        const min = c.r + pr;
        if (d >= min) continue;
        if (d < 1e-4) return null;
        x = cx + (ox / d) * min;
        z = cz + (oz / d) * min;
        pushed = true;
      }
      if (!pushed) return this.isWalkable(x, z) ? [x, z] : null;
    }
    return this.isWalkable(x, z) && !this.hitsCollider(x, z) ? [x, z] : null;
  }

  private hitsCollider(x: number, z: number): boolean {
    const pr = CHAPTER1.playerRadius - 0.02;
    for (const c of this.colliders) {
      if (!c.on) continue;
      const d = c.kind === 'circle' ? Math.hypot(x - c.x, z - c.z) : distToSegment(x, z, c.x1, c.z1, c.x2, c.z2);
      if (d < c.r + pr) return true;
    }
    return false;
  }

  /**
   * Could something `margin` wide stand at (x, z)? Inside the walkable land by `margin`, out of the lake's deep water,
   * and clear of every tree, rock, fence and shut gate. (Endless puts its monsters only where this says yes.)
   */
  standable(x: number, z: number, margin = 0.6): boolean {
    if (waterDepth(pondOut(x, z)) > POND.lake.wade) return false;
    if (!this.isWalkable(x, z, -margin)) return false;
    for (const c of this.colliders) {
      if (!c.on) continue;
      const d = c.kind === 'circle' ? Math.hypot(x - c.x, z - c.z) : distToSegment(x, z, c.x1, c.z1, c.x2, c.z2);
      if (d < c.r + margin) return false;
    }
    return true;
  }

  isWalkable(x: number, z: number, margin = 0): boolean {
    for (const s of this.walkable) if (toCore(s, x, z)[0] <= s.r + margin + 1e-3) return true;
    return false;
  }

  /** Slide a point that left the walkable area back to the nearest edge of it. */
  private intoWalkable(x: number, z: number): [number, number] {
    if (this.isWalkable(x, z)) return [x, z];
    let best: [number, number] = [x, z];
    let bestDist = Infinity;
    for (const s of this.walkable) {
      const [d, cx, cz] = toCore(s, x, z);
      const move = d - s.r;
      if (move < bestDist) {
        bestDist = move;
        const k = (s.r - 0.001) / d;
        best = [cx + (x - cx) * k, cz + (z - cz) * k];
      }
    }
    return best;
  }

  /** A step from (x0, z0) to (x1, z1) is refused when it climbs ground steeper than TERRAIN.maxSlopeDeg. */
  private tooSteep(x0: number, z0: number, x1: number, z1: number): boolean {
    if (terrainHeight(x1, z1) <= terrainHeight(x0, z0) + 0.002) return false;
    return terrainSlopeDeg(x1, z1) > TERRAIN.maxSlopeDeg;
  }

  private onSurface(x: number, z: number, y: number): boolean {
    return this.heightAt(x, z, y) > terrainHeight(x, z) + 0.05;
  }

  normalAt(x: number, z: number, y: number, out: THREE.Vector3): THREE.Vector3 {
    return this.onSurface(x, z, y) ? out.set(0, 1, 0) : terrainNormal(x, z, out);
  }

  slopeAt(x: number, z: number, y: number): number {
    return this.onSurface(x, z, y) ? 0 : terrainSlopeDeg(x, z);
  }

  heightAt(x: number, z: number, y: number): number {
    let h = terrainHeight(x, z);
    for (const s of this.surfaces) {
      if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
      const sh = s.height(x, z);
      // Only surfaces within a step of the feet count: walking under the tower stays on the ground.
      if (sh <= y + CHAPTER1.stepUp && sh > h) h = sh;
    }
    return h;
  }

  // ================================================================ gates

  setGate(id: GateId, open: boolean): void {
    const g = this.gates.get(id);
    if (!g) return;
    g.open = open;
    g.collider.on = !open;
  }

  isGateOpen(id: GateId): boolean {
    return this.gates.get(id)?.open ?? true;
  }

  /** Put every gate back to how the chapter starts. */
  resetGates(): void {
    for (const g of this.gates.values()) {
      this.setGate(g.def.id, g.def.startsOpen);
      g.t = g.open ? 1 : 0;
      this.poseGate(g);
    }
  }

  // ================================================================ story hooks

  /** Raise the thorns into the half-see-through boss ring (and shut it), or let them sink back. */
  setThornRing(up: boolean): void {
    this.thornsUp = up;
    for (const c of this.thornColliders) c.on = up;
  }

  /** The cracked wall after `hitsLeft` more basic attacks: the cracks darken, then it falls. */
  setWall(hitsLeft: number): void {
    const wall = this.wall;
    if (!wall) return;
    const broken = hitsLeft <= 0;
    wall.visible = !broken;
    (wall.userData.collider as Capsule).on = !broken;
    const k = Math.max(0, hitsLeft) / CHAPTER1.crackedWall.hits;
    (wall.material as THREE.MeshStandardMaterial).color.setScalar(0.42 + 0.3 * k);
    wall.scale.set(1, 1, 1 - (1 - k) * 0.04);
  }

  setDiaryVisible(n: number, visible: boolean): void {
    const page = this.diaries.get(n);
    if (page) page.visible = visible;
  }

  /** Something struck the ground at (x, z): if that is the lake, a ring spreads from it. `strength` 1 is a spell landing. */
  splash(x: number, z: number, strength = 1): void {
    if (this.pond && pondOut(x, z) < 0.3) this.pond.splash(x, z, strength);
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.time += dt;
    this.grass.update(dt, focus);
    const reach = this.viewReach + LOOK.region * 0.75;
    for (const r of this.regions) r.visible = Math.hypot(r.userData.region.x - focus.x, r.userData.region.z - focus.z) < reach;
    const thornTarget = this.thornsUp ? 1 : 0;
    if (this.thorns && this.thornT !== thornTarget) {
      this.thornT += Math.sign(thornTarget - this.thornT) * Math.min(Math.abs(thornTarget - this.thornT), dt / 1.1);
      this.thorns.scale.y = 1 + this.thornT * 4.2;
    }
    // Thornmaw's runes on the dais breathe, slowly
    if (this.ringRunes.length) {
      const R = RING_LOOK.heart.runes;
      const k = 0.75 + 0.25 * Math.sin((this.time * Math.PI * 2) / R.period);
      this.ringRunes.forEach((m, i) => (m.opacity = R.glow * (k + 0.08 * Math.sin(this.time * 0.7 + i * 2.1))));
    }
    for (const g of this.gates.values()) {
      const target = g.open ? 1 : 0;
      if (g.t !== target) {
        g.t += Math.sign(target - g.t) * Math.min(Math.abs(target - g.t), dt / 0.9);
        this.poseGate(g);
      }
      if (g.def.kind === 'fog') for (const m of g.fogMats) if (m.map) m.map.offset.x = this.time * 0.03;
    }
    for (const w of this.waters) w.uniforms.uTime.value = this.time;
    this.elderMixer?.update(dt);
    for (const c of this.chests) {
      c.mixer?.update(dt);
      if (c.rise !== null) {
        // (rising out of the ground, as the Star Tree's does when it appears)
        c.rise = Math.min(1, c.rise + dt / CHAPTER1.starChest.rise);
        const k = c.rise * c.rise * (3 - 2 * c.rise);
        c.group.scale.setScalar(0.2 + 0.8 * k);
        c.group.position.y = c.at.y - (1 - k) * 0.7;
        if (c.rise >= 1) c.rise = null;
      }
    }
    for (const m of this.moltenMixers) m.update(dt);
    this.altarClock.value = this.time;
    for (const id of ['fire', 'water', 'flower'] as const) {
      // an altar wakes over a moment; then the fire's glow and light flicker, the water's only breathe
      const a = this.wakers[id];
      if (!a?.lit) continue;
      const A = ALTARS[id];
      const up = Math.min(1, (this.time - a.since) / A.wake);
      const flicker = 1 - A.flicker * (0.5 + 0.5 * Math.sin(this.time * 9.1) * Math.sin(this.time * 3.7 + 1.3));
      a.glow.value = up * flicker;
      if (a.light) a.light.intensity = A.light.intensity * up * flicker;
      if (id === 'flower') this.bloomAltar(up);
    }
    this.ringMixer?.update(dt);
    if (this.leaf) this.stirLeaf();
    if (this.elder) this.turnElder(dt, focus);
    this.yardFx?.update(this.time, dt, focus);
    this.butterflies?.update(this.time, dt, focus);
    this.herbGarden?.update(focus, this.grass.windTime, this.grass.windStrength);
    this.elementAltar?.update(this.time, dt);
    this.runePaper?.update(this.time);
    this.gardenButterflies?.update(this.time, dt, focus);
    this.fallClock.value = this.time;
    if (this.canyonClock) this.canyonClock.value = this.time;
    this.canyonSnow?.(this.time);
    this.updateSounds(focus);
    if (this.fallLands) {
      // the sound of the falls: heard within FALLS.sound.within metres of where they land, louder the nearer
      const near = Math.hypot(focus.x - this.fallLands.x, focus.z - this.fallLands.y);
      waterfallVolume(FALLS.sound.loud * Math.max(0, 1 - near / FALLS.sound.within) ** 1.4);
    }
    if (this.pond) {
      if (this.fallLands) {
        if (!this.fallTold) {
          this.pond.fallAt(this.fallLands.x, this.fallLands.y, FALLS.churn.radius * FALLS.place.scale);
          this.fallTold = true;
        }
        // rings keep leaving the place where the water lands
        if (this.time >= this.nextFallRing) {
          this.nextFallRing = this.time + FALLS.churn.ringEvery * (0.7 + Math.random() * 0.6);
          this.pond.splash(this.fallLands.x - 0.5 + (Math.random() - 0.5) * 2.4, this.fallLands.y + (Math.random() - 0.5) * FALLS.curtain.width * FALLS.place.scale * 0.8, 1);
        }
      }
      this.pond.update(this.time);
      if (this.boat) {
        // the boat rides the water, slowly: a long roll from side to side, a smaller pitch end to end, a rise and
        // fall, a swing on its mooring. Each has its own beat, so it never does the same thing twice running.
        const B = POND.boat;
        const t = this.time * B.slow;
        this.boat.position.y = Math.sin(t * 0.8) * B.heave + Math.sin(t * 1.9 + 1.3) * B.heave * 0.25;
        this.boat.rotation.x = Math.sin(t * 1.05 + 0.4) * B.roll + Math.sin(t * 2.3) * B.roll * 0.2;
        this.boat.rotation.z = Math.sin(t * 0.7 + 2.1) * B.pitch;
        this.boat.rotation.y = Math.sin(t * 0.31) * B.swing;
      }
      // the lilies ride the water: each raft rises and falls a little, out of step with the others
      if (this.lilies) {
        const L = this.lilies;
        const y0 = TERRAIN.bedHeight + TERRAIN.waterDepth - POND.lilies.sunk;
        L.rafts.forEach((raft, i) => {
          this.raftTurn.setFromAxisAngle(this.raftUp, raft.turn);
          this.raftMatrix.compose(new THREE.Vector3(raft.x, y0 + Math.sin(this.time * 0.9 + i * 2.1) * POND.lilies.bob, raft.z), this.raftTurn, new THREE.Vector3(raft.size, raft.size, raft.size));
          L.meshes.forEach((mesh, k) => mesh.setMatrixAt(i, this.raftPart.multiplyMatrices(this.raftMatrix, L.parts[k])));
        });
        for (const mesh of L.meshes) mesh.instanceMatrix.needsUpdate = true;
      }
      // the Hanging Lotus rides the water too, and its light breathes slowly
      if (this.lotus) {
        const Lt = POND.lotus;
        this.lotus.holder.position.y = this.lotus.baseY + Math.sin(this.time * 0.9 + 4.4) * Lt.bob;
        const k = 1 - Lt.glow.breathe * 0.5 + Lt.glow.breathe * 0.5 * Math.sin((this.time * Math.PI * 2) / Lt.glow.period);
        this.lotus.pulse.value = k;
        this.lotus.halo.opacity = Lt.glow.haloOpacity * k;
        this.lotus.pool.opacity = Lt.glow.waterOpacity * k;
      }
      // wading: a ring every stride she takes in the water
      if (pondOut(focus.x, focus.z) < 0 && terrainHeight(focus.x, focus.z) < TERRAIN.bedHeight + TERRAIN.waterDepth && Math.hypot(focus.x - this.lastWade.x, focus.z - this.lastWade.y) > POND.ring.stride) {
        this.lastWade.set(focus.x, focus.z);
        this.pond.splash(focus.x, focus.z, 0.6);
      }
    }
    for (const o of this.spin) {
      o.rotation.y = this.time * 0.8;
      o.position.y = o.userData.baseY + Math.sin(this.time * 1.6 + o.userData.phase) * 0.12;
    }
  }

  private poseGate(g: Gate): void {
    if (g.def.kind === 'vine') {
      // Withered: the vines shrink down to stubs at the foot of the gate.
      g.group.scale.y = 1 - g.t * 0.88;
    } else {
      g.group.visible = g.t < 0.99;
      g.fogMats.forEach((m, i) => (m.opacity = (0.5 - i * 0.1) * (1 - g.t)));
    }
  }

  // ================================================================ layout

  private defineWalkable(): void {
    const C = CHAPTER1;
    const w = this.walkable;
    // One big open grassland, the cabin's yard on its south edge, the short way out in the north.
    w.push({ kind: 'circle', x: C.mid.x, z: C.mid.z, r: C.mid.radius, on: true });
    // The courtyard: everything inside the fence, a step short of it. The gate in its north side opens on the neck.
    w.push({ kind: 'rect', x1: COURT.x - COURT.halfX + 1.6, z1: COURT.z - COURT.halfZ + 1.6, x2: COURT.x + COURT.halfX - 1.6, z2: COURT.z + COURT.halfZ - 1.6, r: 1.0, on: true });
    // The neck between them: the yard stands outside the grassland's circle, a short walk down the trail.
    w.push({ kind: 'capsule', x1: 0, z1: COURT.z - COURT.halfZ + 1.5, x2: 0, z2: C.mid.radius - 2.5, r: 3.4, on: true });
    // Thornmaw's ring reaches past the grassland's edge in the north; the way out leaves from its far side.
    w.push({ kind: 'circle', x: C.arena.x, z: C.arena.z, r: C.arena.radius + 0.4, on: true });
    w.push({ kind: 'capsule', x1: 0, z1: C.arena.z - 7, x2: 0, z2: C.exit.doorZ, r: C.exit.halfWidth, on: true });
  }

  private circle(x: number, z: number, r: number): Circle {
    const c: Circle = { kind: 'circle', x, z, r, on: true };
    this.colliders.push(c);
    return c;
  }

  private capsule(x1: number, z1: number, x2: number, z2: number, r: number): Capsule {
    const c: Capsule = { kind: 'capsule', x1, z1, x2, z2, r, on: true };
    this.colliders.push(c);
    return c;
  }

  private add<T extends THREE.Object3D>(o: T, shadows = true): T {
    if (shadows) {
      o.traverse((m) => {
        if ((m as THREE.Mesh).isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
    }
    this.group.add(o);
    return o;
  }

  /**
   * What the ground should be made of at (x, z), read off the level as it is really laid out: the paths, the rune
   * circle, Thornmaw's ring, the cabin yard, the water, the cliff and the walls, and how steep the ground is.
   * Every border is a soft band a little under a metre wide whose line wanders with noise. Trees are added later,
   * by Ground.compose, because they can change.
   */
  private groundLayout(): (x: number, z: number) => GroundMix {
    const C = CHAPTER1;
    const W = C.water;
    const R = C.rune;
    const A = C.arena;
    const bt = landmark('burntTree');
    const lt = landmark('lightningTree');
    const cb = landmark('creekBed');
    const cw = landmark('crackedWall');
    const band = GROUND.edgeBand;
    return (x, z) => {
      // The same wander for every border at this spot: three sizes of noise, about half a metre either way, so an
      // edge has bays and tongues in it and fine teeth along them.
      const wander =
        ((valueNoise(x * 0.9 + 4.2, z * 0.9 + 1.7) - 0.5) * 0.55 + (valueNoise(x * 2.9 + 11.3, z * 2.9 + 5.1) - 0.5) * 0.3 + (valueNoise(x * 7.1 + 2.6, z * 7.1 + 17.4) - 0.5) * 0.15) * 2 * GROUND.edgeWander;
      // 1 well inside (d < 0), 0 well outside, soft across `w` metres.
      const inside = (d: number, w = band) => 1 - smooth((d + wander) / w + 0.5);
      let dirt = 0;
      let stone = 0;
      let leaves = 0;

      // Dirt: the paths, worn a little wider than they are walked.
      // (the earth stops a little inside the path's edge, where the grass has crept in: the edge is never a line)
      // A well-trodden path is bare earth; a faint one is earth showing through the grass; a break is all but grass.
      const path = trailNear(x, z);
      if (path) dirt = Math.max(dirt, inside(path.d - path.half + 0.3 + (1 - path.wear) * path.half * 0.6, GROUND.edgeBand) * path.wear ** 0.7);
      // The apron round the rune circle, the cabin's yard, the scorched ground at the two clue trees.
      const dRune = Math.hypot(x - R.x, z - R.z);
      dirt = Math.max(dirt, inside(dRune - (R.circleRadius + 1.5), 1.0));
      dirt = Math.max(dirt, inside(offPaving(x, z, true) - 0.25, 0.7));
      // at the foot of each of the altar's elements, bare earth (with no deck under them)
      dirt = Math.max(dirt, inside(elementFootOut(x, z) + 0.25, 0.6) * 0.9);
      // the herb garden's walkways, trodden between the beds out to its edging stones
      dirt = Math.max(dirt, inside(gardenOut(x, z) - HERB_GARDEN.edging.pad + 0.15, 0.6) * HERB_GARDEN.worn);
      dirt = Math.max(dirt, inside(Math.hypot(x - bt.x, z - bt.z) - 2.9, 1.0));
      dirt = Math.max(dirt, inside(Math.hypot(x - lt.x, z - lt.z) - 5.4, 1.0));
      // (No bare patches scattered about the open grass: earth shows only where something wore it bare. The paths,
      // the rune circle's apron, the water's edge and the things built here are above; the roots of trees are
      // added when the trees are known, see Ground.compose.)

      // Water: the pool and the stream. Their beds are gravel, their banks dirt, and all of it is damp.
      const dWater = Math.min(pondOut(x, z), distToPolyline(x, z, W.stream) - 0.75);
      stone = Math.max(stone, inside(dWater - 0.35));
      dirt = Math.max(dirt, inside(dWater - 1.7, 1.0));
      const wet = 1 - smooth(dWater / GROUND.wetReach);

      // Stone: the dry creek bed, the rubble by the cracked wall, the rune disc.
      stone = Math.max(stone, inside(Math.hypot(x - cb.x, z - cb.z) - 3.9, 1.0));
      stone = Math.max(stone, inside(Math.hypot(x - (cw.x + 3), z - cw.z) - 2.2));
      // where the stone monsters gather: bare stone, broken at its edge (the gravel most of all)
      for (const site of CHAPTER1.stoneSites) {
        const d = Math.hypot(x - site.x, z - site.z);
        if (d > site.stone + 3) continue;
        const broken = site.look === 'gravel' ? 0.45 + 0.55 * smooth((valueNoise(x * 0.9 + 4.4, z * 0.9 + 1.7) - 0.3) / 0.3) : 1;
        stone = Math.max(stone, inside(d - site.stone + valueNoise(x * 0.5 + 9, z * 0.5 + 3) * 1.6, 1.4) * broken);
      }
      stone = Math.max(stone, inside(dRune - (R.circleRadius + 0.15), 0.4));
      // Thornmaw's ring (RING_LOOK.ground): worn earth that the meadow gives way to slowly, its edge wandering in
      // bays and tongues, grass holding out in islands inside it and gravel showing in patches. Never one bare disc.
      const RG = RING_LOOK.ground;
      const dA = Math.hypot(x - A.x, z - A.z);
      let ringEdge = 0;
      if (dA < A.groundRadius + RG.wander + RG.band) {
        const bay = (valueNoise(x * 0.11 + 31.4, z * 0.11 + 7.2) - 0.5) * 2 * RG.wander + (valueNoise(x * 0.37 + 5.6, z * 0.37 + 19.1) - 0.5) * RG.wander * 0.55;
        ringEdge = smooth((A.groundRadius + bay - dA) / RG.band + 0.5);
        const island = smooth((valueNoise(x / RG.islandSize + 2.7, z / RG.islandSize + 9.3) - RG.islandFrom) / 0.12);
        const worn = RG.trodden[0] + (RG.trodden[1] - RG.trodden[0]) * smooth(1 - dA / A.groundRadius);
        // (and the grass reaches in further in thin fingers, where the fine noise is high)
        const finger = smooth((valueNoise(x * 0.9 + 13.3, z * 0.9 + 4.1) - 0.62) / 0.12) * (1 - smooth(ringEdge * 3 - 2));
        const ringDirt = ringEdge * worn * (1 - island * RG.islandGrass) * (1 - finger * 0.7);
        dirt = Math.max(dirt, ringDirt);
        stone = Math.max(stone, ringEdge * (1 - island) * RG.gravel * smooth((valueNoise(x * 0.33 + 2.2, z * 0.33 + 8.8) - 0.5) / 0.18));
      }
      // Ground too steep for meadow grass shows its stone.
      const steep = smooth((terrainSlopeDeg(x, z) - GROUND.stoneFrom) / (GROUND.stoneFull - GROUND.stoneFrom));
      stone = Math.max(stone, steep);

      // Leaf litter: the forest floor beyond the meadow's rim, the foot of walls, and drifts in the grass.
      const rim = Math.hypot(x, z);
      leaves = Math.max(leaves, smooth((rim + wander * 5 - (ARENA.radius - 10)) / 8) * (0.35 + 0.5 * valueNoise(x * 0.4 + 60, z * 0.4 + 13)));
      leaves = Math.max(leaves, 0.9 * inside(Math.hypot(x - COTTAGE_AT.x, z - COTTAGE_AT.z) - 7.5, 1.2));
      leaves = Math.max(leaves, 0.8 * inside(Math.hypot(x - cw.x, z - cw.z) - 3.0, 1.2));
      // Nothing lies on the paths or in the water for long.
      leaves *= 1 - Math.max(dirt * 0.7, stone);
      // ...but leaves blow into Thornmaw's ring from the forest round it and lie in drifts
      if (ringEdge > 0) leaves = Math.max(leaves, ringEdge * (RING_LOOK.ground.leaves[0] + (RING_LOOK.ground.leaves[1] - RING_LOOK.ground.leaves[0]) * smooth((valueNoise(x * 0.45 + 70.2, z * 0.45 + 3.3) - 0.35) / 0.3)));

      return { grass: 1 - steep, dirt, stone, leaves, wet };
    };
  }

  /** One ground mesh for the whole map, bent by the height function. Patches sit on top as thin overlays. */
  private buildGround(mat: THREE.Material): void {
    const size = ARENA.groundRadius * 2;
    // Its normals come from the real rise and fall of the ground, so slopes catch the low sun.
    const geo = new THREE.PlaneGeometry(size, size, TERRAIN.segments, TERRAIN.segments);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, terrainHeight(p.getX(i), p.getZ(i)));
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    ground.name = 'chapter1:ground';
    this.group.add(ground);
  }

  /** A thin round patch laid on the ground (clearing floor, scorched earth, creek pool). */
  private patch(x: number, z: number, r: number, mat: THREE.Material, lift: number): THREE.Mesh {
    // Drawn a little larger than asked: the rim is ragged and fades out into the ground around it.
    // The disc is draped over the terrain vertex by vertex, so on a slope it lies on the ground instead of cutting through it.
    const R = r * 1.18;
    const rings = Math.max(4, Math.ceil(R / 1.1));
    const segs = 40;
    const pos: number[] = [x, terrainHeight(x, z) + lift, z];
    const uv: number[] = [0.5, 0.5];
    const idx: number[] = [];
    for (let i = 1; i <= rings; i++) {
      for (let k = 0; k < segs; k++) {
        const a = (k / segs) * Math.PI * 2;
        const rr = (i / rings) * R;
        const px = x + Math.cos(a) * rr;
        const pz = z + Math.sin(a) * rr;
        pos.push(px, terrainHeight(px, pz) + lift, pz);
        uv.push(0.5 + (Math.cos(a) * i) / rings / 2, 0.5 + (Math.sin(a) * i) / rings / 2);
        const cur = 1 + (i - 1) * segs + k;
        const next = 1 + (i - 1) * segs + ((k + 1) % segs);
        if (i === 1) idx.push(0, next, cur);
        else {
          const pc = cur - segs;
          const pn = next - segs;
          idx.push(pc, pn, cur, pn, next, cur);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    const std = mat as THREE.MeshStandardMaterial;
    if (std.isMeshStandardMaterial && !std.alphaMap) {
      std.alphaMap = patchEdgeTexture();
      if (std.map) std.map.repeat.setScalar(Math.max(1, r / 4.5));
    }
    m.receiveShadow = true;
    m.renderOrder = 1;
    this.group.add(m);
    return m;
  }

  /**
   * Ground laid over the grass: dirt, gravel, scorched earth. Never a flat colour — it carries a mottled
   * texture with pebbles and darker damp patches, and its edge (set by ribbon / patch) fades raggedly into the grass.
   */
  private overlayMat(color: number): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color,
      map: mottleTexture(),
      roughness: 1,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  }

  /** A row of boulders with a matching wall collider. */
  private rockWall(x1: number, z1: number, x2: number, z2: number, height: number, collide = true): void {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.max(1, Math.round(len / 1.15));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    for (let i = 0; i <= n; i++) {
      const x = x1 + ((x2 - x1) * i) / n + (this.rand() - 0.5) * 0.4;
      const z = z1 + ((z2 - z1) * i) / n + (this.rand() - 0.5) * 0.4;
      const w = 0.95 + this.rand() * 0.45;
      const h = height * (0.75 + this.rand() * 0.4);
      q.setFromEuler(e.set((this.rand() - 0.5) * 0.3, this.rand() * 6, (this.rand() - 0.5) * 0.3));
      m.compose(new THREE.Vector3(x, terrainHeight(x, z) + h * 0.42, z), q, new THREE.Vector3(w, h * 0.55, w));
      this.builtRocks.push(m.clone());
    }
    if (collide) this.capsule(x1, z1, x2, z2, 0.7);
  }

  /** `built`: a rock that is part of something made here (a shore, a wall), kept whatever scenery Blender brings. */
  private rock(x: number, z: number, s: number, built = false): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, this.rand() * 6, 0));
    m.compose(new THREE.Vector3(x, terrainHeight(x, z) + s * 0.3, z), q, new THREE.Vector3(s, s * (0.55 + this.rand() * 0.3), s * (0.8 + this.rand() * 0.4)));
    (built ? this.builtRocks : this.rockSpots).push(m);
  }

  private flushRocks(): void {
    if (SCENERY.ready) {
      // Blender boulders, three shapes shared out between all the spots.
      ROCK_NAMES.forEach((name, k) => {
        const mine = this.rockSpots.filter((_, i) => i % ROCK_NAMES.length === k);
        for (const mesh of instanceMatrices(name, mine)) this.group.add(mesh);
        // Rock walls (the cliff, the chamber behind it) and shore rocks are built things, not scatter: they are named,
        // so they stay when Blender's scenery takes the place of the scattered rocks. (Unnamed, they were hidden
        // with the rest, and the cliff had no rock to it.)
        const built = this.builtRocks.filter((_, i) => i % ROCK_NAMES.length === k);
        for (const mesh of instanceMatrices(name, built)) {
          mesh.name = 'rocks:built';
          this.group.add(mesh);
        }
      });
      return;
    }
    const geo = new THREE.IcosahedronGeometry(1, 1);
    roughen(geo, this.rand, 0.16);
    const mat = seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), 'rock', 1.4));
    const all = [...this.rockSpots, ...this.builtRocks];
    const mesh = new THREE.InstancedMesh(geo, mat, all.length);
    all.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  // ================================================================ zone A: cabin

  private buildCabin(): void {
    const { x, z } = CHAPTER1.cabin;
    const g = new THREE.Group();
    g.name = 'landmark:cabin';
    const wood = seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: 0xc9a27a, roughness: 0.9 }), 'bark', 3, 1.5));
    const body = new THREE.Mesh(new THREE.BoxGeometry(7, 3.2, 5), wood);
    body.position.y = 1.6;
    const roofGeo = new THREE.CylinderGeometry(3.3, 3.3, 7.8, 3);
    roofGeo.rotateZ(Math.PI / 2);
    roofGeo.rotateX(-Math.PI / 2);
    const roof = new THREE.Mesh(roofGeo, seeThrough(new THREE.MeshStandardMaterial({ color: 0x8a3b2c, roughness: 0.85, flatShading: true })));
    roof.scale.y = 0.6;
    roof.position.y = 3.2 + 0.99;
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 2.1), new THREE.MeshStandardMaterial({ color: 0x2c1c12, roughness: 1 }));
    door.position.set(0, 1.05, -2.51);
    door.rotation.y = Math.PI;
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.95), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
    win.position.set(2.1, 1.9, -2.51);
    win.rotation.y = Math.PI;
    win.name = 'cabin:window';
    const glow = new THREE.PointLight(0xffc56a, 14, 13, 1.6);
    glow.position.set(2.1, 2, -3.6);
    g.add(body, roof, door, win, glow);
    g.position.set(x, terrainHeight(x, z), z);
    this.add(g);
    // The camera keeps out of the whole volume over the house, so the roof never fills the bottom of the picture.
    const keepOut = new THREE.Mesh(new THREE.BoxGeometry(9.4, 9, 7), new THREE.MeshBasicMaterial({ visible: false }));
    keepOut.position.set(x, 4.5, z + 0.4);
    keepOut.name = 'cabin:cameraKeepOut';
    this.group.add(keepOut);
    this.cameraBlockers.push(keepOut);
    const cabinWall = this.capsule(x - 2.4, z + 0.1, x + 2.4, z + 0.1, 2.75);

    // The house takes the cabin's place as soon as its file has loaded; if it never does, the cabin stays.
    const draco = new DRACOLoader().setDecoderPath('./draco/');
    new GLTFLoader()
      .setDRACOLoader(draco)
      .loadAsync(COTTAGE.file)
      .then((gltf) => {
        const base = terrainHeight(COTTAGE_AT.x, COTTAGE_AT.z);
        const house = gltf.scene;
        house.name = 'landmark:cottage';
        house.position.set(COTTAGE_AT.x, base - COTTAGE.sink, COTTAGE_AT.z);
        house.scale.setScalar(COTTAGE.scale);
        // No sky is reflected in this scene, so anything the file marks as metal would draw near black: all matte.
        house.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (!mat?.isMeshStandardMaterial) return;
          mat.metalness = 0;
          mat.metalnessMap = null;
        });
        this.add(house);
        HOUSE_PARTS.forEach((p, i) => {
          // walls to bump into: rows of capsules along the rectangle's long side that together fill it
          const alongX = p.x1 - p.x0 >= p.z1 - p.z0;
          const [long0, long1, short0, short1] = alongX ? [p.x0, p.x1, p.z0, p.z1] : [p.z0, p.z1, p.x0, p.x1];
          const r = Math.min(COTTAGE.wallRadius, (short1 - short0) / 2);
          const rows = Math.max(2, Math.ceil((short1 - short0) / (2 * r)));
          for (let k = 0; k < rows; k++) {
            const s = short0 + r + ((short1 - short0 - 2 * r) * k) / (rows - 1);
            if (alongX) this.capsule(long0 + r, s, long1 - r, s, r);
            else this.capsule(s, long0 + r, s, long1 - r, r);
          }
          // and the camera keeps out of the walls' volume, not the eaves': it may sit under the roof's edge
          const box = i === 0 ? keepOut : new THREE.Mesh(new THREE.BufferGeometry(), keepOut.material);
          box.geometry.dispose();
          box.geometry = new THREE.BoxGeometry(p.x1 - p.x0 + 0.6, p.height, p.z1 - p.z0 + 0.6);
          box.position.set((p.x0 + p.x1) / 2, base + p.height / 2, (p.z0 + p.z1) / 2);
          box.name = 'cabin:cameraKeepOut';
          if (i > 0) {
            this.group.add(box);
            this.cameraBlockers.push(box);
          }
          box.updateMatrixWorld(true);
        });
        // the cabin steps aside: the code-built one and, if they are on screen, the Blender-made parts
        for (const part of g.children) part.visible = false;
        for (const part of this.cabinParts) part.visible = false;
        this.cottageShown = true;
        cabinWall.on = false;
        const lantern = new THREE.PointLight(COTTAGE.light.colour, COTTAGE.light.intensity, COTTAGE.light.reach, 1.6);
        lantern.position.set(DOOR_AT.x + COTTAGE.light.at[0], base + COTTAGE.light.at[1], DOOR_AT.z - COTTAGE.light.at[2]);
        this.group.add(lantern);
      })
      .catch((err: Error) => console.warn(`[scene] the house could not be loaded (${err.message}) — keeping the cabin.`))
      .finally(() => draco.dispose());

    // What stands round the house: each model is loaded once and stood wherever YARD says.
    // (the altar's deck only when it is there: ELEMENT_ALTAR.stage)
    const shown = YARD_SPOTS.filter((y) => ELEMENT_ALTAR.stage || y.model !== ELEMENT_ALTAR.deck);
    const models = [...new Set(shown.map((y) => y.model))];
    const yardDraco = new DRACOLoader().setDecoderPath('./draco/');
    const yardLoader = new GLTFLoader().setDRACOLoader(yardDraco);
    Promise.all(models.map((m) => yardLoader.loadAsync(`${YARD.files}${m}.glb`)))
      .then((gltfs) => {
        const yard = new THREE.Group();
        yard.name = 'landmark:yard';
        const fountains: THREE.Object3D[] = [];
        const altars: THREE.Object3D[] = [];
        gltfs.forEach((gltf, i) => {
          gltf.scene.traverse((o) => {
            const mesh = o as THREE.Mesh;
            const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
            if (!mat?.isMeshStandardMaterial) return;
            // matte, like the house: no sky is reflected here
            mat.metalness = 0;
            mat.metalnessMap = null;
            mesh.castShadow = models[i] !== 'path';
            mesh.receiveShadow = true;
          });
          // the flame and the streams sculpted into the models are frozen: cut them out, the live ones replace them
          if (models[i] === 'campfire') cutFrozen(gltf.scene, frozenFlame);
          // the wooden altar's own small pieces give way to the five elements stood there (ElementAltar)
          if (models[i] === ELEMENT_ALTAR.deck) cutDeck(gltf.scene);
          if (models[i] === 'fountain' && YARD_FX.water.live) cutFrozen(gltf.scene, frozenStreams, YARD_FX.water.cutCorners);
          for (const y of YARD_SPOTS) {
            if (y.model !== models[i]) continue;
            const one = gltf.scene.clone();
            one.name = `yard:${y.model}`;
            one.position.set(y.x, terrainHeight(y.x, y.z) - y.sink, y.z);
            one.rotation.set(y.tip, y.turn, y.tilt, 'YXZ');
            one.scale.set(y.scale * y.stretch, y.scale * y.tall, y.scale);
            yard.add(one);
            // the fire burns and the water runs: see YardFx
            if (y.model === 'campfire') {
              const f = YARD_FX.fire;
              const light = new THREE.PointLight(f.colour, f.light, f.reach, 1.6);
              light.position.set(f.at[0], f.at[1] + f.lightUp, f.at[2]);
              this.yardFx = new YardFx(light);
              one.add(light, this.yardFx.fire());
            }
            if (y.model === 'fountain') {
              fountains.push(one);
              // The camera keeps out of it. Nothing did until 2026-12-18: with the fountain between her and the
              // camera, the camera sat inside the stone and the screen went black in flashes as she walked round it.
              const K = YARD_FX.water.keepOut;
              if (K.radius <= 0) continue;
              const keepOut = new THREE.Mesh(new THREE.CylinderGeometry(K.radius * y.scale, K.radius * y.scale, K.height * y.scale, 20), new THREE.MeshBasicMaterial({ visible: false }));
              keepOut.name = 'fountain:cameraKeepOut';
              keepOut.position.set(y.x, one.position.y + (K.height * y.scale) / 2, y.z);
              this.group.add(keepOut);
              keepOut.updateMatrixWorld(true);
              this.cameraBlockers.push(keepOut);
            }
            if (y.model === 'altar') altars.push(one);
          }
        });
        this.yardFx ??= new YardFx(null);
        if (YARD_FX.water.live) for (const fountain of fountains) fountain.add(this.yardFx.water());
        for (const altar of altars) this.yardFx.crystal(altar);
        this.group.add(yard);
        // the map on the rune stone table (RUNE_MAP), once the table is there to lie on
        const runeTable = yard.getObjectByName('yard:runetable');
        if (runeTable) {
          this.runePaper = new RunePaper(runeTable);
          this.group.add(this.runePaper.group);
        }
        // the fence is a wall: without it the neck outside the gate would let her through beside the gateposts
        for (const [x1, z1, x2, z2] of FENCE_RUNS) this.capsule(x1, z1, x2, z2, YARD.fence.thick);
        // to bump into: a circle, or a bar along the model's width for the long ones
        for (const y of YARD_SPOTS) {
          // (a floor is walked on: ElementAltar)
          if (!y.r || y.walk) continue;
          if (y.box) {
            this.buildingBox(y, y.box, y.camera ?? 0);
            continue;
          }
          if (y.half) this.capsule(y.x - Math.cos(y.turn) * y.half, y.z + Math.sin(y.turn) * y.half, y.x + Math.cos(y.turn) * y.half, y.z - Math.sin(y.turn) * y.half, y.r);
          else this.circle(y.x, y.z, y.r);
        }
      })
      .catch((err: Error) => console.warn(`[scene] the yard could not be loaded (${err.message}) — the house stands alone.`))
      .finally(() => yardDraco.dispose());

    // The five-element altar (ELEMENT_ALTAR): its deck is a yard model (above); its floor, its five elements and what
    // she bumps into are here, the floor and the walls at once.
    this.elementAltar = new ElementAltar(terrainHeight);
    this.group.add(this.elementAltar.group);
    const altarFloor = this.elementAltar.floor();
    if (altarFloor) this.surfaces.push(altarFloor);
    for (const w of this.elementAltar.walls()) this.circle(w.x, w.z, w.r);
    this.elementAltar.load().catch((err: Error) => console.warn(`[scene] the altar's elements could not be loaded (${err.message}).`));

    // The herb garden between the glasshouse and the well (HERB_GARDEN): its herbs at once, its boxes and edging
    // stones once they load. Its walls go up now, so she never walks into a box that has not loaded yet.
    this.herbGarden = new HerbGarden(terrainHeight);
    this.group.add(this.herbGarden.group);
    for (const c of gardenColliders()) this.capsule(c.x1, c.z1, c.x2, c.z2, c.r);
    this.herbGarden.load().catch((err: Error) => console.warn(`[scene] the herb garden's boxes could not be loaded (${err.message}) — its herbs stand alone.`));

    // (The small table with a map and an unfinished letter by the house door was taken away on 2026-12-19: the map
    // lies on the rune stone table by the herb garden now, RUNE_MAP.)
  }

  // ================================================================ zone B: teaching trail

  private buildTrail(): void {
    // The way from the cabin's yard to the rune circle. No tree lines: it crosses open grass.
    // Drawn by the ground itself: the splat map lays dirt along CHAPTER1.trail (see groundLayout).
  }

  private buildPaths(): void {
    // Drawn by the ground itself: the splat map lays earth along every footpath (see groundLayout, trails()).
  }

  /** The pool under the falls and the short stream that runs from it toward the middle of the map. */
  private buildCreek(): void {
    const W = CHAPTER1.water;
    const level = TERRAIN.bedHeight + TERRAIN.waterDepth;
    const P = W.pond;
    const deg = Math.PI / 180;
    const onShore = (a: number, out = 0): [number, number] => [P.x + Math.cos(a) * (pondRadius(a) + out), P.z + Math.sin(a) * (pondRadius(a) + out)];
    // The water: one sheet cut to the shore (PondWater draws depth, ripples, the sky and sun on it, foam and rings).
    // (the sheet is cut generously round the big lake and the old pool together; where the ground stands above the
    // water nothing of it is drawn)
    const L = POND.lake;
    // (and on the bearings where the lake runs up into the canyon mountain, out over that water too)
    const canyonReach = canyonLakeReach(L.x, L.z, 160);
    const shore = Array.from({ length: 160 }, (_, i): [number, number] => {
      const a = (i / 160) * Math.PI * 2;
      const r = curveRadius(LAKE_AT, LAKE_R, a) + 8;
      const lake: [number, number] = [Math.min(L.eastEdge + 1.5, L.x + Math.cos(a) * r), L.z + Math.sin(a) * r];
      const up = canyonReach[i] + 6;
      return canyonReach[i] > 0 && up > Math.hypot(lake[0] - L.x, lake[1] - L.z) ? [L.x + Math.cos(a) * up, L.z + Math.sin(a) * up] : lake;
    });
    // (how deep it is: from the ground, which is only worked out over the map's square; past that, out where the lake
    // runs up into the canyon mountain, from how far in from that water's edge)
    const half = ARENA.groundRadius;
    const depthAt = (x: number, z: number): number => {
      if (Math.abs(x) <= half && Math.abs(z) <= half) return level - terrainHeight(x, z);
      const fed = canyonLakeOut(x, z);
      return fed < 0 ? waterDepth(fed, true) : 0;
    };
    this.pond = new PondWater(shore, level, depthAt, new THREE.Vector3(LOOK.sunOffset.x, LOOK.sunOffset.y, LOOK.sunOffset.z));
    this.group.add(this.pond.mesh);

    // Water lilies: a few rafts of pads and flowers lying on the water in the pool's quiet corner.
    const lilyDraco = new DRACOLoader().setDecoderPath('./draco/');
    new GLTFLoader()
      .setDRACOLoader(lilyDraco)
      .loadAsync(POND.lilies.file)
      .then((gltf) => {
        gltf.scene.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (!mat?.isMeshStandardMaterial) return;
          mat.metalness = 0;
          mat.metalnessMap = null;
        });
        // (every raft is gathered first, then all drawn as one instanced mesh per part of the model)
        const rafts: { x: number; z: number; turn: number; size: number }[] = [];
        for (const raft of POND.lilies.rafts) rafts.push({ x: P.x + raft.east, z: P.z + raft.south, turn: raft.turn, size: raft.size });
        // and more of them round the dock and the boat: down both sides of the boards, and in a ring round the hull
        const Ld = POND.lilies.byDock;
        const half = 1.8; // half a raft's width at the model's own size
        const dice = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
        const lay = (x: number, z: number, size: number, turn: number) => {
          if (waterDepth(pondOut(x, z)) < 0.15) return;
          // (open water round the Hanging Lotus)
          if (this.lotusAt && Math.hypot(x - this.lotusAt.x, z - this.lotusAt.z) < POND.lotus.clear + half * size) return;
          rafts.push({ x, z, turn, size });
        };
        const boatX = dockX1 + POND.boat.off + POND.boat.beam / 2;
        for (let row = 0; row < Math.max(Ld.rows, Ld.boatRows); row++) {
          // each row lies one raft further out than the last
          const further = row * half * 1.7;
          for (const side of row < Ld.rows ? [-1, 1] : []) {
            for (let i = 0; i < Ld.perSide; i++) {
              const n = row * 1000 + i * 2 + (side + 1) / 2;
              const size = Ld.size[0] + (Ld.size[1] - Ld.size[0]) * dice(n + 1);
              const x = shoreX + 1.2 + ((dockX1 - shoreX - 1.2) * (i + 0.5 + (dice(n + 20) - 0.5) * 0.5 + row * 0.35)) / Ld.perSide;
              lay(x, dockZ + side * (D.width / 2 + Ld.clear + further + half * size * (0.8 + dice(n + 40) * 0.5)), size, dice(n + 60) * Math.PI * 2);
            }
          }
          // (bearings from north round by east to south: the west side is the dock's; the outer ring is longer, so it has more rafts)
          const count = row < Ld.boatRows ? Math.round(Ld.roundBoat * (1 + row * 0.6)) : 0;
          for (let i = 0; i < count; i++) {
            const n = row * 1000 + i;
            const size = Ld.size[0] + (Ld.size[1] - Ld.size[0]) * dice(n + 80);
            const a = -Math.PI * 0.68 + (Math.PI * 1.36 * (i + 0.5 + (dice(n + 100) - 0.5) * 0.4)) / count;
            const out = further + half * size * (0.75 + dice(n + 120) * 0.4) + Ld.clear;
            lay(boatX + Math.cos(a) * (POND.boat.beam / 2 + out), dockZ + Math.sin(a) * (3 + out), size, dice(n + 140) * Math.PI * 2);
          }
        }
        gltf.scene.updateMatrixWorld(true);
        const meshes: THREE.InstancedMesh[] = [];
        const parts: THREE.Matrix4[] = [];
        gltf.scene.traverse((o) => {
          const part = o as THREE.Mesh;
          if (!part.isMesh) return;
          const mesh = new THREE.InstancedMesh(part.geometry, part.material, rafts.length);
          mesh.name = 'pond:lilies';
          mesh.receiveShadow = true;
          meshes.push(mesh);
          parts.push(part.matrixWorld.clone());
        });
        rafts.forEach((raft, i) => {
          this.raftTurn.setFromAxisAngle(this.raftUp, raft.turn);
          this.raftMatrix.compose(new THREE.Vector3(raft.x, level - POND.lilies.sunk, raft.z), this.raftTurn, new THREE.Vector3(raft.size, raft.size, raft.size));
          meshes.forEach((mesh, k) => mesh.setMatrixAt(i, this.raftPart.multiplyMatrices(this.raftMatrix, parts[k])));
        });
        for (const mesh of meshes) {
          mesh.computeBoundingSphere();
          this.group.add(mesh);
        }
        this.lilies = { meshes, parts, rafts };
      })
      .catch((err: Error) => console.warn(`[scene] the water lilies could not be loaded (${err.message}).`))
      .finally(() => lilyDraco.dispose());

    // North shore: rocks, some in the water's edge and some on the bank, no two a size.
    for (let i = 0; i < POND.rocks.count; i++) {
      const a = (POND.rocks.from + ((POND.rocks.to - POND.rocks.from) * (i + this.rand() * 0.8)) / POND.rocks.count) * deg;
      const [x, z] = onShore(a, -0.5 + this.rand() * 1.4);
      this.rock(x, z, POND.rocks.size[0] + (POND.rocks.size[1] - POND.rocks.size[0]) * this.rand() ** 1.6, true);
    }

    // On the shore south of the bay: a small wooden dock, run out east over the lake on posts. It can be walked on.
    const D = POND.dock;
    const dockZ = P.z + D.south;
    let shoreX = P.x - 14;
    while (shoreX < P.x + 14 && pondOut(shoreX, dockZ) > 0) shoreX += 0.05;
    const dockX0 = shoreX - D.onLand;
    const dockX1 = shoreX + D.length;
    const deck = level + D.above;
    const dockWood = applyPbr(new THREE.MeshStandardMaterial({ color: 0xb08a62, roughness: 0.92 }), 'bark', 1, 2);
    const dock = new THREE.Group();
    dock.name = 'prop:dock';
    const boards = Math.ceil((dockX1 - dockX0) / 0.3);
    for (let i = 0; i < boards; i++) {
      // boards laid across, each a little crooked and a little long or short
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.055, D.width + (this.rand() - 0.5) * 0.14), dockWood);
      board.position.set(dockX0 + (i + 0.5) * ((dockX1 - dockX0) / boards), deck + (this.rand() - 0.5) * 0.012, dockZ + (this.rand() - 0.5) * 0.05);
      board.castShadow = board.receiveShadow = true;
      dock.add(board);
    }
    for (const side of [-1, 1]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(dockX1 - dockX0, 0.12, 0.1), dockWood);
      beam.position.set((dockX0 + dockX1) / 2, deck - 0.085, dockZ + side * (D.width / 2 - 0.12));
      dock.add(beam);
      for (let x = dockX1 - 0.25; x > shoreX - 0.2; x -= 1.45) {
        const foot = terrainHeight(x, dockZ + side * (D.width / 2 - 0.05)) - 0.4;
        const top = deck + 0.28 + this.rand() * 0.2;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, top - foot, 7), dockWood);
        post.position.set(x, (top + foot) / 2, dockZ + side * (D.width / 2 - 0.02));
        post.rotation.x = (this.rand() - 0.5) * 0.06;
        dock.add(post);
      }
    }
    this.add(dock);
    // (walked on and off at its land end: from a little past the water's edge out, its sides are edges)
    this.surfaces.push({ x0: dockX0, x1: dockX1, z0: dockZ - D.width / 2, z1: dockZ + D.width / 2, height: () => deck + 0.03, walled: [shoreX + D.walledFrom, dockX1 + 1] });

    // The boat moored across the dock's end. It is two groups: the outer one is where it lies, the inner one is
    // what the water does to it (see `update`).
    const B = POND.boat;
    const boatDraco = new DRACOLoader().setDecoderPath('./draco/');
    new GLTFLoader()
      .setDRACOLoader(boatDraco)
      .loadAsync(B.file)
      .then((gltf) => {
        gltf.scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
          if (!mat?.isMeshStandardMaterial) return;
          mat.metalness = 0;
          mat.metalnessMap = null;
          mesh.castShadow = mesh.receiveShadow = true;
        });
        const mooring = new THREE.Group();
        mooring.name = 'prop:boat';
        mooring.position.set(dockX1 + B.off + B.beam / 2, level - B.draught, dockZ);
        // (the model's length lies along x: turned to lie across the dock's end)
        mooring.rotation.y = Math.PI / 2 + B.skew;
        mooring.add(gltf.scene);
        this.group.add(mooring);
        this.boat = gltf.scene;
      })
      .catch((err: Error) => console.warn(`[scene] the boat could not be loaded (${err.message}).`))
      .finally(() => boatDraco.dispose());

    // The Hanging Lotus: one great lotus right beside the dock, its bloom hanging over its own pad toward the boards
    // and glowing from inside (POND.lotus).
    const Lt = POND.lotus;
    const lotusX = dockX1 - Lt.fromEnd;
    // (where its middle will be, near enough, before the model is loaded and its own size known: for the lilies)
    let lotusZ = dockZ + Lt.side * (D.width / 2 + Lt.gap + 0.47 * Lt.scale);
    this.lotusAt = { x: lotusX, z: lotusZ };
    if (waterDepth(pondOut(lotusX, lotusZ)) < 0.2) console.warn(`[scene] the Hanging Lotus stands in water only ${waterDepth(pondOut(lotusX, lotusZ)).toFixed(2)} m deep.`);
    new GLTFLoader()
      .loadAsync(Lt.file)
      .then((gltf) => {
        const G = Lt.glow;
        const model = gltf.scene;
        const hearts: THREE.Mesh[] = [];
        const pulse = { value: 1 };
        model.updateMatrixWorld(true);
        model.traverse((o) => {
          const mesh = o as THREE.Mesh;
          const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
          if (!mat?.isMeshStandardMaterial) return;
          mat.metalness = 0;
          mat.metalnessMap = null;
          mesh.castShadow = mesh.receiveShadow = true;
          if (/花心/.test(mat.name)) hearts.push(mesh);
          // The delivered file has normals of no length (222 of them): lit, they come out as NaN, and the frame's
          // after-effects spread that into a black slab over half the screen. Those are made again from the faces
          // round them (straight up where even that gives nothing).
          const normal = mesh.geometry.getAttribute('normal');
          if (normal) {
            let made: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null = null;
            for (let i = 0; i < normal.count; i++) {
              if (Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) > 1e-6) continue;
              if (!made) {
                const again = mesh.geometry.clone();
                again.computeVertexNormals();
                made = again.getAttribute('normal');
              }
              const [x, y, z] = [made.getX(i), made.getY(i), made.getZ(i)];
              const len = Math.hypot(x, y, z);
              if (len > 1e-6) normal.setXYZ(i, x / len, y / len, z / len);
              else normal.setXYZ(i, 0, 1, 0);
              normal.needsUpdate = true;
            }
          }
        });
        // where the flower's heart is, in the model's own metres (the middle of the heart's own few faces)
        const heart = new THREE.Vector3(0, 0.1, 0);
        if (hearts.length) {
          const g = hearts[0].geometry;
          const pos = g.getAttribute('position');
          const idx = g.getIndex();
          const box = new THREE.Box3();
          const v = new THREE.Vector3();
          for (let i = 0, n = idx ? idx.count : pos.count; i < n; i++) box.expandByPoint(v.fromBufferAttribute(pos, idx ? idx.getX(i) : i));
          box.getCenter(heart);
        }
        // Lit from within: the petals round the heart give off the heart's warm light, the nearer the more, in their
        // own colour; the heart itself glows strongest. (Every part of the model is one geometry, so this goes by
        // how far each point is from the heart.)
        const glowColour = new THREE.Color(G.colour);
        model.traverse((o) => {
          const mesh = o as THREE.Mesh;
          const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
          if (!mat?.isMeshStandardMaterial) return;
          if (hearts.includes(mesh)) {
            mat.emissive = glowColour.clone();
            mat.emissiveIntensity = G.heart;
          }
          mat.onBeforeCompile = (shader) => {
            shader.uniforms.uLotusHeart = { value: heart };
            shader.uniforms.uLotusReach = { value: G.reach };
            shader.uniforms.uLotusGlow = { value: glowColour.clone().multiplyScalar(G.petals) };
            shader.uniforms.uLotusPulse = pulse;
            shader.vertexShader = shader.vertexShader
              .replace('#include <common>', '#include <common>\nvarying vec3 vLotusLocal;')
              .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLotusLocal = position;');
            shader.fragmentShader = shader.fragmentShader
              .replace('#include <common>', '#include <common>\nvarying vec3 vLotusLocal;\nuniform vec3 uLotusHeart;\nuniform float uLotusReach;\nuniform vec3 uLotusGlow;\nuniform float uLotusPulse;')
              .replace(
                '#include <emissivemap_fragment>',
                `#include <emissivemap_fragment>
                {
                  float lotusNear = 1.0 - smoothstep(0.0, uLotusReach, distance(vLotusLocal, uLotusHeart));
                  totalEmissiveRadiance += uLotusGlow * mix(vec3(1.0), diffuseColor.rgb, 0.6) * lotusNear * lotusNear * uLotusPulse;
                }`,
              );
          };
          mat.needsUpdate = true;
        });
        // the heart in the model's frame (the meshes may sit under a node of their own)
        const heartInModel = hearts.length ? heart.clone().applyMatrix4(hearts[0].matrixWorld) : heart.clone();
        const foot = new THREE.Box3().setFromObject(model).min.y;
        const holder = new THREE.Group();
        holder.name = 'prop:hangingLotus';
        const baseY = level - Lt.sunk - foot * Lt.scale;
        // turned so the bloom (which hangs to one side of the pad) leans toward the boards
        const turn = Math.atan2(0, -Lt.side) - Math.atan2(heartInModel.x, heartInModel.z) + Lt.turnMore;
        model.scale.setScalar(Lt.scale);
        model.rotation.y = turn;
        holder.add(model);
        holder.position.set(lotusX, baseY, lotusZ);
        holder.updateMatrixWorld(true);
        // and moved in until its nearest edge is `gap` off the dock's edge
        const reach = new THREE.Box3().setFromObject(model);
        const edge = Lt.side > 0 ? reach.min.z : reach.max.z;
        lotusZ += dockZ + Lt.side * (D.width / 2 + Lt.gap) - edge;
        holder.position.z = lotusZ;
        this.lotusAt = { x: lotusX, z: lotusZ };
        const heartAt = heartInModel.multiplyScalar(Lt.scale).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
        // a soft halo of its light round the bloom, and a pool of it on the water underneath
        const haloMat = new THREE.SpriteMaterial({ map: glowTexture(), color: G.colour, transparent: true, opacity: G.haloOpacity, blending: THREE.AdditiveBlending, depthWrite: false });
        const halo = new THREE.Sprite(haloMat);
        halo.name = 'lotus:halo';
        halo.position.copy(heartAt);
        halo.scale.setScalar(G.halo);
        holder.add(halo);
        const poolMat = new THREE.MeshBasicMaterial({ map: glowTexture(), color: G.colour, transparent: true, opacity: G.waterOpacity, blending: THREE.AdditiveBlending, depthWrite: false });
        const pool = new THREE.Mesh(new THREE.PlaneGeometry(G.water, G.water), poolMat);
        pool.name = 'lotus:onWater';
        pool.rotation.x = -Math.PI / 2;
        pool.position.set(heartAt.x, level + 0.03 - baseY, heartAt.z);
        pool.renderOrder = 3;
        holder.add(pool);
        this.group.add(holder);
        this.lotus = { holder, baseY, pulse, halo: haloMat, pool: poolMat };
        this.pickable('lotus', lotusX, lotusZ, PICKUP.items.lotus.reach, () => {
          holder.visible = false;
          this.carried.add('lotus');
        });
      })
      .catch((err: Error) => console.warn(`[scene] the Hanging Lotus could not be loaded (${err.message}).`));

    // South shore: reeds standing in the shallows and on the wet bank, thick in places and thin in others.
    const R = POND.reeds;
    const reedPos: number[] = [];
    const reedCol: number[] = [];
    const reedIdx: number[] = [];
    const heads: THREE.Matrix4[] = [];
    const green = new THREE.Color();
    const m4 = new THREE.Matrix4();
    for (let made = 0, tries = 0; made < R.count && tries < R.count * 12; tries++) {
      const a = (R.from + (R.to - R.from) * this.rand()) * deg;
      const [x, z] = onShore(a, -(R.inFromShore[0] + (R.inFromShore[1] - R.inFromShore[0]) * this.rand()));
      // in clumps: where this noise is low there are none; and none in the way of the dock
      if (valueNoise(x * 0.9 + 3.3, z * 0.9 + 7.7) < 0.36 || Math.abs(z - dockZ) < D.width / 2 + 0.5) continue;
      made++;
      const tall = R.height[0] + (R.height[1] - R.height[0]) * this.rand();
      const foot = Math.min(terrainHeight(x, z), level) - 0.1;
      const lean = [(this.rand() - 0.5) * 0.28 * tall, (this.rand() - 0.5) * 0.28 * tall];
      const turn = this.rand() * Math.PI;
      green.setHSL(0.2 + this.rand() * 0.07, 0.38 + this.rand() * 0.2, 0.24 + this.rand() * 0.12);
      // two thin blades crossed, wide at the foot and coming to a point
      for (const t of [turn, turn + Math.PI / 2]) {
        const base = reedPos.length / 3;
        const [wx, wz] = [Math.cos(t) * 0.035, Math.sin(t) * 0.035];
        reedPos.push(x - wx, foot, z - wz, x + wx, foot, z + wz, x + lean[0] * 0.45 + wx * 0.7, foot + tall * 0.55, z + lean[1] * 0.45 + wz * 0.7, x + lean[0] * 0.45 - wx * 0.7, foot + tall * 0.55, z + lean[1] * 0.45 - wz * 0.7, x + lean[0], foot + tall, z + lean[1]);
        for (let k = 0; k < 5; k++) reedCol.push(green.r * (k < 2 ? 0.6 : k < 4 ? 0.9 : 1.15), green.g * (k < 2 ? 0.6 : k < 4 ? 0.9 : 1.15), green.b * (k < 2 ? 0.6 : 0.9));
        reedIdx.push(base, base + 1, base + 2, base, base + 2, base + 3, base + 3, base + 2, base + 4);
      }
      // some carry a brown seed head near the top
      if (this.rand() < R.heads) heads.push(m4.makeTranslation(x + lean[0] * 0.8, foot + tall * 0.8, z + lean[1] * 0.8).clone());
    }
    const reedGeo = new THREE.BufferGeometry();
    reedGeo.setAttribute('position', new THREE.Float32BufferAttribute(reedPos, 3));
    reedGeo.setAttribute('color', new THREE.Float32BufferAttribute(reedCol, 3));
    reedGeo.setIndex(reedIdx);
    reedGeo.computeVertexNormals();
    const reeds = new THREE.Mesh(reedGeo, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 }));
    reeds.name = 'pond:reeds';
    reeds.castShadow = true;
    this.group.add(reeds);
    const headMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.032, 0.032, 0.2, 6), new THREE.MeshStandardMaterial({ color: 0x4a2f1c, roughness: 1 }), heads.length);
    heads.forEach((h, i) => headMesh.setMatrixAt(i, h));
    headMesh.name = 'pond:reedHeads';
    this.group.add(headMesh);

    // The stream's bed is dry: its line (W.stream) is still dug into the ground with gravel banks, but no water is
    // drawn in it. (A ribbon of water ran along it, and a fallen trunk lay across it, until 2026-12-13.)
  }

  /**
   * The Star Tree (STAR_TREE) where the Burnt Tree stood: its model stood up on the ground at the fire sign's spot,
   * its branches matte, its nebula and stardust as the file makes them. Until it has loaded (or if it never does)
   * nobody sees a tree there, but its trunk still stands in the way. (The Burnt Tree, its hand-shaped burn and the
   * fire rune stone under its roots were taken out on 2026-12-13.)
   */
  private buildStarTree(): void {
    const L = landmark('burntTree');
    const S = STAR_TREE;
    const base = terrainHeight(L.x, L.z);
    this.circle(L.x, L.z, S.trunk);
    // its chest, out of sight and not in the way until the guard is beaten (CHAPTER1.starChest; Story sets it)
    const SC = CHAPTER1.starChest;
    this.starChest = this.makeChest(SC.at.x, SC.at.z, SC.yaw);
    this.setStarChest('none');
    // the camera keeps out of the trunk, not the crown: it may come in under the branches
    const keepOut = new THREE.Mesh(new THREE.CylinderGeometry(S.trunk, S.trunk, S.trunkHeight, 12), new THREE.MeshBasicMaterial({ visible: false }));
    keepOut.position.set(L.x, base + S.trunkHeight / 2, L.z);
    keepOut.name = 'starTree:cameraKeepOut';
    this.group.add(keepOut);
    keepOut.updateMatrixWorld(true);
    this.cameraBlockers.push(keepOut);
    new GLTFLoader()
      .loadAsync(S.file)
      .then((gltf) => {
        const tree = gltf.scene;
        tree.name = 'landmark:starTree';
        const box = new THREE.Box3().setFromObject(tree);
        const scale = S.height / Math.max(0.01, box.max.y - box.min.y);
        tree.scale.setScalar(scale);
        tree.rotation.y = S.turn;
        tree.position.set(L.x, base - box.min.y * scale - S.sink, L.z);
        tree.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          // the nebula is see-through and the stardust is light: neither casts a shadow
          const solid = mat?.isMeshStandardMaterial && !mat.transparent && mat.emissiveIntensity * Math.max(mat.emissive.r, mat.emissive.g, mat.emissive.b) < 0.05;
          mesh.castShadow = solid;
          mesh.receiveShadow = solid;
          // No sky is reflected in this scene, so anything the file marks as metal would draw near black: all matte.
          if (mat?.isMeshStandardMaterial) {
            mat.metalness = 0;
            mat.metalnessMap = null;
          }
        });
        this.add(tree, false);
      })
      .catch((err: Error) => console.warn(`[scene] the Star Tree could not be loaded (${err.message}).`));
  }

  private buildCreekBed(): void {
    const L = landmark('creekBed');
    // (Three ripple rings were drawn on the ground here, round a dark water rune stone; both were taken out on
    // 2026-12-13.)
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + this.rand();
      this.rock(L.x + Math.cos(a) * 4.3, L.z + Math.sin(a) * 4.3, 0.3 + this.rand() * 0.35);
    }
  }

  private buildLightningTree(): void {
    const L = landmark('lightningTree');
    const g = new THREE.Group();
    g.name = 'landmark:lightningTree';
    const char = seeThrough(new THREE.MeshStandardMaterial({ color: 0x322a26, roughness: 1, side: THREE.DoubleSide }));
    for (const side of [-1, 1]) {
      const half = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.15, 6.5, 12, 1, false, side > 0 ? 0 : Math.PI, Math.PI), char);
      half.position.set(side * 0.55, 3.1, 0);
      half.rotation.z = -side * 0.24;
      g.add(half);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.6, 5), char);
      tip.position.set(side * 1.45, 6.7, 0);
      tip.rotation.z = -side * 0.5;
      g.add(tip);
    }
    const stone = runeStone('electric', 1.2, false);
    stone.position.set(0, 0, 0.35);
    stone.name = 'lightningTree:electricStone';
    g.add(stone);
    g.position.set(L.x, terrainHeight(L.x, L.z), L.z);
    this.add(g);
    // the one green leaf, with its glow (moved onto the Blender tree's branch when that tree is the one shown)
    this.buildLeaf();
    this.placeLeaf(LIGHTNING_LEAF.fallback.at, LIGHTNING_LEAF.fallback.out);
    // Nothing grows around it: the bare ring is how you spot this tree from far away.
    this.patch(L.x, L.z, 6, this.overlayMat(0x4a4038), 0.045);
    this.circle(L.x - 1.1, L.z, 0.75);
    this.circle(L.x + 1.1, L.z, 0.75);
  }

  // ================================================================ zone D/E: rune circle

  private buildRuneCircle(): void {
    const R = CHAPTER1.rune;
    const base = terrainHeight(R.x, R.z);
    // Only a small apron of worn ground: the circle is a ring in the grass, not a plaza.

    const g = new THREE.Group();
    g.name = 'landmark:runeCircle';
    // Carved into the ground, not laid on it: a stone slab sunk below a stone rim, its rings cut in as grooves.
    // Asleep it shows only the carving; the grooves take a faint blue light when the circle wakes.
    const discMat = new THREE.MeshStandardMaterial({
      map: runeDiscTexture(),
      bumpMap: runeDiscTexture(false, true),
      bumpScale: 2.2,
      color: 0xb9b3a2,
      roughness: 0.95,
      emissive: LOOK.runeGlow,
      emissiveMap: runeDiscTexture(true),
      emissiveIntensity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R.circleRadius, 64), discMat);
    disc.rotation.x = -Math.PI / 2;
    // Above the clearing's dirt, below the rim around it.
    disc.position.y = 0.045;
    disc.receiveShadow = true;
    this.rune.disc = discMat;
    const stone = new THREE.MeshStandardMaterial({ map: stoneTexture(), bumpMap: stoneTexture(), bumpScale: 1.2, color: 0xa9a393, roughness: 1 });
    const rim = new THREE.Mesh(new THREE.RingGeometry(R.circleRadius, R.circleRadius + 0.75, 72, 1), stone);
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.12;
    rim.receiveShadow = true;
    // The short wall where the slab drops below the rim.
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(R.circleRadius, R.circleRadius, 0.08, 72, 1, true), new THREE.MeshStandardMaterial({ color: 0x4f4a3f, roughness: 1, side: THREE.BackSide }));
    lip.position.y = 0.08;
    const timerMat = new THREE.MeshBasicMaterial({ map: dashRingTexture((R.circleRadius + 0.25) / (R.circleRadius + 0.55)), color: 0x3d3a30, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    const timer = new THREE.Mesh(new THREE.RingGeometry(R.circleRadius + 0.25, R.circleRadius + 0.55, 72), timerMat);
    timer.rotation.x = -Math.PI / 2;
    timer.position.y = 0.135;
    timer.name = 'rune:timerRing';
    this.rune.timerRing = timerMat;
    this.rune.timerMesh = timer;
    g.add(rim, lip);
    g.add(disc, timer);

    // The three stones wait underground until all clues are found. Their bearings never change.
    for (const s of R.stones) {
      const a = (s.angleDeg * Math.PI) / 180;
      const stone = runeStone(s.element, R.stoneHeight, false);
      stone.position.set(Math.sin(a) * R.stoneDistance, -R.stoneHeight - 0.4, -Math.cos(a) * R.stoneDistance);
      stone.rotation.y = Math.PI - a;
      stone.name = `rune:stone:${s.element}`;
      stone.visible = false;
      this.rune.stones.set(s.element, stone);
      g.add(stone);
      const block = this.circle(R.x + Math.sin(a) * R.stoneDistance, R.z - Math.cos(a) * R.stoneDistance, 0.5);
      block.on = false;
      this.rune.stoneColliders.set(s.element, block);
    }
    const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffc83a, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }));
    beacon.scale.set(22, 22, 1);
    beacon.position.set(0, 9, 0);
    beacon.name = 'rune:beacon';
    beacon.renderOrder = 20;
    beacon.visible = false;
    this.rune.beacon = beacon;
    g.add(beacon);

    // The letter hangs in a cocoon of light — present from the start, but unlit while the circle is locked.
    const cocoon = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.75, 1),
      new THREE.MeshStandardMaterial({ color: 0x9a8a55, roughness: 0.5, emissive: RUNE_GOLD, emissiveIntensity: 0.05, transparent: true, opacity: 0.82, flatShading: true }),
    );
    cocoon.scale.set(0.8, 1.2, 0.8);
    cocoon.position.y = 1.5;
    cocoon.name = 'rune:cocoon';
    cocoon.userData.baseY = 1.5;
    cocoon.userData.phase = 0;
    const letter = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.56), new THREE.MeshBasicMaterial({ color: 0xfff6dc, side: THREE.DoubleSide }));
    letter.name = 'rune:letter';
    cocoon.add(letter);
    this.rune.cocoon = cocoon;
    this.spin.push(cocoon);
    g.add(cocoon);
    g.position.set(R.x, base, R.z);
    this.add(g);

    // Thornmaw's ring is a separate circle in the north, with its own ground. It shares nothing with the rune circle.
    const A = CHAPTER1.arena;

    // Thornmaw's lair stands against the ring's north side, its mouth open on the ring; the way out runs into it.
    const lairDraco = new DRACOLoader().setDecoderPath('./draco/');
    new GLTFLoader()
      .setDRACOLoader(lairDraco)
      .loadAsync(LAIR.file)
      .then((gltf) => {
        const lair = gltf.scene;
        lair.name = 'landmark:lair';
        const at = { x: A.x, z: A.z - LAIR.back };
        lair.position.set(at.x, TERRAIN.arenaHeight - LAIR.sink, at.z);
        // matte, like everything built here: no sky is reflected in this scene
        lair.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (!mat?.isMeshStandardMaterial) return;
          mat.metalness = 0;
          mat.metalnessMap = null;
        });
        this.add(lair);
        const glow = new THREE.PointLight(LAIR.glow.colour, LAIR.glow.intensity, LAIR.glow.reach, 1.6);
        glow.position.set(at.x, TERRAIN.arenaHeight + LAIR.glow.height, at.z - LAIR.glow.inside);
        this.group.add(glow);
      })
      .catch((err: Error) => console.warn(`[scene] Thornmaw's lair could not be loaded (${err.message}).`))
      .finally(() => lairDraco.dispose());

    // Quiet thorn vines lie along the rim, no two alike (RING_LOOK.vines). They rise into the boss ring later, from
    // their foot. (They were 110 black arcs all the same until 2026-12-14.)
    const thorns = thornVines({ x: A.x, z: A.z }, A.radius, terrainHeight, TERRAIN.arenaHeight);
    this.group.add(thorns);
    this.thorns = thorns;
    // In the middle, a worn stone dais with Thornmaw's three runes, standing stones round it (RING_LOOK.heart).
    const heart = ringHeart({ x: A.x, y: terrainHeight(A.x, A.z), z: A.z }, glyphTexture);
    this.group.add(heart.group);
    this.ringRunes = heart.runes;
    for (const s of heart.stones) this.circle(s.x, s.z, s.r);
    const HR = RING_LOOK.heart.radius - 0.08;
    this.surfaces.push({ x0: A.x - HR, x1: A.x + HR, z0: A.z - HR, z1: A.z + HR, height: (x, z) => (Math.hypot(x - A.x, z - A.z) <= HR ? heart.top : -Infinity) });
    // The boss ring: shut on every side, including the two gaps in the tree wall. Off until the thorns rise.
    const ringSeg = 44;
    for (let i = 0; i < ringSeg; i++) {
      const a0 = (i / ringSeg) * Math.PI * 2;
      const a1 = ((i + 1) / ringSeg) * Math.PI * 2;
      const c = this.capsule(A.x + Math.sin(a0) * A.radius, A.z + Math.cos(a0) * A.radius, A.x + Math.sin(a1) * A.radius, A.z + Math.cos(a1) * A.radius, 0.7);
      c.on = false;
      this.thornColliders.push(c);
    }
  }

  // ================================================================ hidden spots

  /**
   * The great falls, on the big lake's east shore. Built in their own frame (the wall's foot at the origin, at
   * the water's level, its face looking down -x) and then stood on the shore and scaled, so every part keeps its
   * place against the rest.
   */
  private buildFalls(): void {
    const F = FALLS;
    const L = POND.lake;
    const level = TERRAIN.bedHeight + TERRAIN.waterDepth;
    const k = F.place.scale;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const falls = new THREE.Group();
    falls.name = 'landmark:falls';
    falls.position.set(L.eastEdge + F.place.back, level, L.z - F.place.north);
    falls.scale.setScalar(k);

    // ---- 1. The rock wall first, and high rock either side of it standing a little forward: a recess for the water.
    const wall = rockFace(F.wall.width, F.wall.height, F.wall.depth, F.tiers[0].width / 2);
    falls.add(wall);
    const creepers = new THREE.Mesh(vines(F.wall.width, F.wall.height, F.tiers[0].width / 2, 311), borrowedTreeMaterials().leaves);
    creepers.name = 'falls:vines';
    falls.add(creepers);
    const tops: { x: number; z: number; width: number; height: number; clear: number; built: boolean }[] = [{ x: 0, z: 0, width: F.wall.width, height: F.wall.height, clear: F.tiers[0].width / 2 + 0.6, built: true }];
    for (const wing of F.wings) {
      // (the low shoulders are not built while the canyon mountain stands behind; their tops' dice are still thrown)
      const built = !('low' in wing && wing.low) || F.lowShoulders;
      if (built) {
        const rock = rockFace(wing.width, wing.height, F.wall.depth, 0);
        rock.position.set(-wing.forward, 0, wing.along);
        rock.name = 'falls:rockWing';
        falls.add(rock);
      }
      tops.push({ x: -wing.forward, z: wing.along, width: wing.width, height: wing.height, clear: 0, built });
    }
    // Big mossy rocks half in the ground either side, beyond the wings.
    const stones: { x: number; z: number; y: number; s: number; tall: number; kind: number; turn: number }[] = [];
    for (const side of [-1, 1]) {
      // (beyond the outermost rock built on that side)
      const wing = tops.filter((w) => w.built && Math.sign(w.z) === side).sort((a, b) => Math.abs(b.z) - Math.abs(a.z))[0];
      const from = wing.z + (side * wing.width) / 2;
      for (let i = 0; i < F.flank.perSide; i++) {
        const size = F.flank.size[0] + (F.flank.size[1] - F.flank.size[0]) * this.rand();
        stones.push({ x: -0.4 - this.rand() * 2.2 + (i % 2) * 1.2, z: from + side * (0.6 + i * 1.7 + this.rand() * 0.8), y: -size * 0.3, s: size, tall: 0.8 + this.rand() * 0.5, kind: i % 3, turn: this.rand() * 6.28 });
      }
    }
    borrowedStones().forEach((geo, kind) => {
      const mine = stones.filter((t) => t.kind === kind);
      if (!mine.length) return;
      const mesh = new THREE.InstancedMesh(geo, borrowedStoneMaterial(), mine.length);
      mine.forEach((t, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, t.turn), new THREE.Vector3(t.s, t.s * t.tall, t.s))));
      mesh.castShadow = true;
      mesh.name = 'falls:boulders';
      falls.add(mesh);
    });
    // On top of the rock: small pines (not where the water comes over), bushes and ferns for its grass.
    if (SCENERY.ready) {
      const put = (name: TreeName, spots: [number, number, number, boolean][], size: () => number) => {
        const bark = SCENERY.trees[name].bark ?? Object.values(SCENERY.trees[name])[0]!;
        bark.computeBoundingBox();
        const tall = bark.boundingBox!.max.y || 1;
        // (every spot throws its dice, a top that is not built included; only the built ones are planted)
        const matrices = spots
          .map(([x, y, z, built]) => {
            const sc = size() / tall;
            const at = m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, this.rand() * 6.28), new THREE.Vector3(sc, sc, sc)).clone();
            return built ? at : null;
          })
          .filter((at): at is THREE.Matrix4 => at !== null);
        for (const mesh of instanceMatrices(name, matrices)) {
          mesh.name = 'falls:top';
          falls.add(mesh);
        }
      };
      const pines: [number, number, number, boolean][] = [];
      const bushes: [number, number, number, boolean][] = [];
      const ferns: [number, number, number, boolean][] = [];
      for (const top of tops) {
        const onTop = (count: number, list: [number, number, number, boolean][], clearOfWater: boolean) => {
          for (let made = 0, tries = 0; made < count && tries < 200; tries++) {
            const z = (this.rand() - 0.5) * (top.width - 1.2);
            if (clearOfWater && Math.abs(z) < top.clear) continue;
            list.push([top.x + F.wall.lean + 0.5 + this.rand() * (F.wall.depth - 1.0), top.height - 0.25, top.z + z, top.built]);
            made++;
          }
        };
        onTop(F.top.pines, pines, true);
        onTop(F.top.bushes, bushes, true);
        onTop(F.top.ferns, ferns, false);
      }
      put('spruce_c', pines, () => F.top.pineHeight[0] + (F.top.pineHeight[1] - F.top.pineHeight[0]) * this.rand());
      put('bush', bushes, () => 0.8 + this.rand() * 0.6);
      put('fern', ferns, () => 0.5 + this.rand() * 0.4);
    }

    // ---- 2. The water, hung on the rock, in tiers: off the top onto a rock, off that onto a larger one lower and
    // further out, and off that into the lake. Each tier is ONE curved sheet.
    const ledges: { x: number; y: number; sx: number; sy: number; sz: number }[] = [];
    let landX = 0;
    F.tiers.forEach((tier, i) => {
      const sheet = curtain(this.fallClock, tier.width, tier.from, tier.to, F.curtain.speed, tier);
      sheet.position.x = -tier.out;
      sheet.name = i === 0 ? 'water:mainFall' : 'water:fallTier';
      falls.add(sheet);
      landX = sheet.position.x - (tier.off + tier.bow * 0.6 + tier.throw);
      // the rock this tier lands on: a slab standing out of the face, its top just under where the water strikes
      if (tier.rock) ledges.push({ x: -tier.rock.out, y: tier.to - tier.rock.thick * 0.72, sx: tier.rock.out + 1.6, sy: tier.rock.thick, sz: tier.rock.across / 2 });
    });
    const ledgeMesh = new THREE.InstancedMesh(borrowedStones()[0], borrowedStoneMaterial(), ledges.length);
    ledges.forEach((t, i) => ledgeMesh.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, 0), q.setFromAxisAngle(up, 0.3 + i), new THREE.Vector3(t.sx, t.sy, t.sz))));
    ledgeMesh.castShadow = true;
    ledgeMesh.name = 'falls:ledges';
    falls.add(ledgeMesh);

    // ---- 3. Mist where it lands: eight large soft sheets, turning, breathing and drifting upward; and in it, with
    // the sun behind you, a rainbow.
    const spray = mist(this.fallClock, F.tiers[F.tiers.length - 1].width, 77, k);
    spray.position.x = landX + 0.4;
    falls.add(spray);
    const bow = rainbow(new THREE.Vector3(LOOK.sunOffset.x, LOOK.sunOffset.y, LOOK.sunOffset.z), k);
    bow.position.set(landX - F.rainbow.out, F.rainbow.up, 0);
    falls.add(bow);
    // (off (FALLS.shown), they are made only so that their dice are thrown: nothing of them is kept)
    if (!F.shown) return;
    this.group.add(falls);
    // (the water under it is the lake's surface: it is told where the fall lands, and foams there; see update)
    this.fallLands = new THREE.Vector2(falls.position.x + landX * k, falls.position.z);
  }

  /**
   * The canyon mountain across the big lake (CANYON): the mouth of its middle valley on the east shore, the valley
   * looking down the water at the boat, its cut-away plain sunk under the ground and the water. Seen only from afar.
   */
  private buildCanyon(): void {
    const C = CANYON;
    new GLTFLoader()
      .loadAsync(C.file)
      .then((gltf) => {
        const mountain = gltf.scene;
        mountain.name = 'landmark:canyon';
        mountain.scale.setScalar(C.scale);
        // (its valley's mouth `at` the shore, the valley looking at what it faces, its plain sunk `flood` under the lake)
        const frame = canyonFrame();
        mountain.rotation.y = frame.turn;
        mountain.position.set(frame.x, frame.y, frame.z);
        mountain.updateMatrixWorld(true);
        mountain.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          // it takes the light and shade of the land but casts none (it is far off, and east of everything)
          mesh.receiveShadow = true;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          // matte, like everything here; only its outside is ever seen
          mat.metalness = 0;
          mat.metalnessMap = null;
          mat.side = THREE.FrontSide;
          if (mat.map) mat.map.anisotropy = 8;
          // Its own shader is taught the rest (CanyonSnow.ts): snow on its tops down to a wandering snowline, dark rock
          // below, cold light and mist; only part of the scene's haze (CANYON.fog); and nothing of it more than
          // CANYON.under below the lake's surface (it would show through the water as dark shapes).
          const water = TERRAIN.bedHeight + TERRAIN.waterDepth;
          this.canyonClock = snowMaterial(mat, water);
          const dressing = snowDressing(mesh, water);
          this.canyonSnow = dressing.update;
          this.group.add(dressing.group);
        });
        this.group.add(mountain);
      })
      .catch((err: Error) => console.warn(`[scene] the canyon mountain could not be loaded (${err.message}).`));
  }

  /**
   * Across the lake the canyon mountain (the great falls that stood there are off: FALLS.shown), and on the near
   * shore the chest and diary page that were once in a chamber here.
   */
  private buildWaterfallCave(): void {
    // (The rock that stood in the pool, with its hidden chamber and the square of ground it stood on, was taken out:
    // the lake runs clean through there now. What was kept in the chamber is on the shore by the dock.)
    this.buildFalls();
    this.buildCanyon();

    // (a chest stood here by the dock, at CHAPTER1.keepsake, until 2026-12-16: the one behind the cracked wall is the only one now)
    this.diary(1);
  }

  /**
   * The three places in the south-east where the stone monsters gather (CHAPTER1.stoneSites): a heap of boulders, a
   * circle of broken standing stones, and a spread of gravel. The monsters stand round the middle of
   * each when they wake, so the middle is where the big stones are and they are solid.
   */
  private buildStoneSites(): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    // (its own dice, so the rest of the forest is planted exactly as before)
    let n = 0;
    const dice = () => {
      const v = Math.sin(++n * 127.1 + 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    const stoneAt = (x: number, z: number, s: number, lift = 0, long = 1, turn = dice() * 6) => {
      q.setFromEuler(new THREE.Euler((dice() - 0.5) * 0.5, turn, (dice() - 0.5) * 0.5));
      this.builtRocks.push(m.clone().compose(new THREE.Vector3(x, terrainHeight(x, z) + s * 0.3 + lift, z), q, new THREE.Vector3(s * long, s * (0.55 + dice() * 0.3), s * (0.8 + dice() * 0.4))));
    };
    for (const site of CHAPTER1.stoneSites) {
      if (site.look === 'pile') {
        // a heap: big ones at the foot, smaller ones thrown on top, and a litter of stones round it
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2 + dice();
          stoneAt(site.x + Math.cos(a) * (0.5 + dice() * 0.7), site.z + Math.sin(a) * (0.5 + dice() * 0.7), 0.8 + dice() * 0.5);
        }
        for (let i = 0; i < 5; i++) stoneAt(site.x + (dice() - 0.5) * 1.2, site.z + (dice() - 0.5) * 1.2, 0.5 + dice() * 0.4, 0.7 + dice() * 0.5);
        stoneAt(site.x + (dice() - 0.5) * 0.4, site.z + (dice() - 0.5) * 0.4, 0.55, 1.5);
        for (let i = 0; i < 16; i++) {
          const a = dice() * Math.PI * 2;
          const d = 2 + dice() * (site.stone - 1);
          stoneAt(site.x + Math.cos(a) * d, site.z + Math.sin(a) * d, 0.14 + dice() ** 2 * 0.4);
        }
        this.circle(site.x, site.z, 1.7);
      } else if (site.look === 'circle') {
        // a circle of broken standing stones, open the way `turn` says; the monsters stand in the middle of it
        const at = site;
        const circleDraco = new DRACOLoader().setDecoderPath('./draco/');
        new GLTFLoader()
          .setDRACOLoader(circleDraco)
          .loadAsync('./assets/yard/stonecircle.glb')
          .then((gltf) => {
            gltf.scene.traverse((o) => {
              const mesh = o as THREE.Mesh;
              const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
              if (!mat?.isMeshStandardMaterial) return;
              mat.metalness = 0;
              mat.metalnessMap = null;
              mesh.castShadow = mesh.receiveShadow = true;
            });
            gltf.scene.name = 'site:circle';
            // (set on the lowest ground under it, so no stone's foot hangs in the air)
            let low = Infinity;
            for (let i = 0; i < 8; i++) low = Math.min(low, terrainHeight(at.x + Math.cos(i * 0.785) * 4.4, at.z + Math.sin(i * 0.785) * 4.4));
            gltf.scene.position.set(at.x, low - CHAPTER1.circleSink, at.z);
            gltf.scene.rotation.y = at.turn;
            this.group.add(gltf.scene);
          })
          .catch((err: Error) => console.warn(`[scene] the standing stones could not be loaded (${err.message}).`))
          .finally(() => circleDraco.dispose());
        // solid: the standing wall, which runs round the back from 40° one side of the open front to 40° the other
        const c = Math.cos(site.turn);
        const s2 = Math.sin(site.turn);
        const onArc = (deg: number): [number, number] => {
          // (the model's own bearings: 90° is the back of the circle, -90° the middle of the open side)
          const lx = Math.cos((deg * Math.PI) / 180) * 4.4;
          const lz = -Math.sin((deg * Math.PI) / 180) * 4.4;
          return [site.x + lx * c + lz * s2, site.z - lx * s2 + lz * c];
        };
        for (let deg = -40; deg < 220; deg += 26) {
          const [x1, z1] = onArc(deg);
          const [x2, z2] = onArc(deg + 26);
          this.capsule(x1, z1, x2, z2, 0.75);
        }
        for (let i = 0; i < 14; i++) {
          const a = dice() * Math.PI * 2;
          const d = 5.4 + dice() * 2.2;
          stoneAt(site.x + Math.cos(a) * d, site.z + Math.sin(a) * d, 0.12 + dice() ** 2 * 0.3);
        }
      } else {
        // gravel: many small stones, thickest in the middle, and a few larger ones lying in it (nothing solid)
        for (let i = 0; i < 70; i++) {
          const a = dice() * Math.PI * 2;
          const d = dice() ** 0.7 * site.stone;
          stoneAt(site.x + Math.cos(a) * d, site.z + Math.sin(a) * d, 0.07 + dice() ** 2 * 0.24);
        }
        for (let i = 0; i < 5; i++) {
          const a = dice() * Math.PI * 2;
          const d = 2.6 + dice() * (site.stone - 2.6);
          stoneAt(site.x + Math.cos(a) * d, site.z + Math.sin(a) * d, 0.45 + dice() * 0.35);
        }
      }
    }
  }

  /**
   * The Green-Robed Elder (CHAPTER1.elder), beside the Unshadow Stones in the stone ring. His model plays its idle
   * loop and faces the end of the path that comes up into the clearing south of the ring. Until it has loaded (or if it never does) nobody is
   * drawn there, but the spot still can't be walked through.
   */
  private buildElder(): void {
    const E = CHAPTER1.elder;
    const path = trails().trails.find((t) => t.name === 'elder')?.pts;
    const end = path?.[path.length - 1];
    // (he faces what his place says, the courtyard's gate; else the end of the path into his clearing)
    const look = E.faces ? [E.faces.x, E.faces.z] : end;
    const yaw = look ? Math.atan2(look[0] - E.x, look[1] - E.z) : Math.PI / 2;
    this.circle(E.x, E.z, E.radius);
    this.diary(3);
    new GLTFLoader()
      .loadAsync(E.file)
      .then((gltf) => {
        const elder = gltf.scene;
        elder.name = 'npc:elder';
        const box = new THREE.Box3().setFromObject(elder);
        const scale = E.height / Math.max(0.01, box.max.y - box.min.y);
        elder.scale.setScalar(scale);
        elder.position.set(E.x, terrainHeight(E.x, E.z) - box.min.y * scale, E.z);
        elder.rotation.y = yaw;
        // No sky is reflected in this scene, so anything the file marks as metal would draw near black: all matte.
        elder.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (!mat?.isMeshStandardMaterial) return;
          mat.metalness = 0;
          mat.metalnessMap = null;
        });
        this.add(elder);
        this.elder = elder;
        this.elderHead = elder.getObjectByName('Head') ?? null;
        this.elderRestYaw = yaw;
        const clip = gltf.animations[0];
        if (clip) {
          this.elderMixer = new THREE.AnimationMixer(elder);
          this.elderMixer.clipAction(clip).play();
        }
      })
      .catch((err: Error) => console.warn(`[scene] the elder could not be loaded (${err.message}).`));
  }

  /**
   * The floating stone ring beside the elder (CHAPTER1.stoneRing). Its six pillars are moved out from the middle by
   * `spread`, and so is their bobbing (the loop moves each pillar up and down, at its own place), which leaves the
   * middle open. The gap lights in the file become glows riding with their pillars.
   */
  private buildStoneRing(): void {
    const S = CHAPTER1.stoneRing;
    new GLTFLoader()
      .loadAsync(S.file)
      .then((gltf) => {
        const ring = gltf.scene;
        ring.name = 'prop:stoneRing';
        const pillars = ring.children.filter((c) => /^Pillar_\d+$/.test(c.name));
        for (const p of pillars) {
          p.position.x *= S.spread;
          p.position.z *= S.spread;
        }
        const clip = gltf.animations[0];
        for (const track of clip?.tracks ?? []) {
          if (!track.name.endsWith('.position')) continue;
          for (let i = 0; i < track.values.length; i += 3) {
            track.values[i] *= S.spread;
            track.values[i + 2] *= S.spread;
          }
        }
        ring.scale.setScalar(S.scale);
        const base = terrainHeight(S.x, S.z);
        ring.position.set(S.x, base, S.z);
        // each pillar stands on the ground where it is, not on the ground at the middle: lift (or lower) it and its bobbing
        for (const p of pillars) {
          const lift = (terrainHeight(S.x + p.position.x * S.scale, S.z + p.position.z * S.scale) - base) / S.scale;
          p.position.y += lift;
          const track = clip?.tracks.find((t) => t.name === `${p.name}.position`);
          if (track) for (let i = 1; i < track.values.length; i += 3) track.values[i] += lift;
        }
        // No sky is reflected in this scene, so anything the file marks as metal would draw near black: all matte.
        ring.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (!mat?.isMeshStandardMaterial) return;
          mat.metalness = 0;
          mat.metalnessMap = null;
        });
        // Meshy bumps into each pillar (they only bob up and down, so where they stand never changes)
        ring.updateMatrixWorld(true);
        // ...and the camera keeps out of them (a plain column each, not the rocks themselves: cheaper to test against)
        const keepOut = new THREE.MeshBasicMaterial({ visible: false });
        for (const p of pillars) {
          const box = new THREE.Box3().setFromObject(p);
          const cx = (box.min.x + box.max.x) / 2;
          const cz = (box.min.z + box.max.z) / 2;
          const r = (Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2) * 0.8;
          this.circle(cx, cz, r);
          const column = new THREE.Mesh(new THREE.CylinderGeometry(r, r, box.max.y - box.min.y, 10), keepOut);
          column.position.set(cx, (box.min.y + box.max.y) / 2, cz);
          column.name = 'stoneRing:cameraKeepOut';
          this.group.add(column);
          column.updateMatrixWorld(true);
          this.cameraBlockers.push(column);
        }
        // the gap lights become glows of their colour, in the gaps they lit
        const lights: THREE.PointLight[] = [];
        ring.traverse((o) => {
          if ((o as THREE.PointLight).isPointLight) lights.push(o as THREE.PointLight);
        });
        const tex = glowTexture();
        for (const l of lights) {
          const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: l.color, transparent: true, opacity: S.glowOpacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
          glow.name = `glow:${l.parent?.name ?? ''}`;
          glow.position.copy(l.position);
          glow.scale.setScalar(Math.max(0.1, l.distance) * S.glow);
          l.parent?.add(glow);
          l.removeFromParent();
        }
        this.add(ring);
        if (clip) {
          this.ringMixer = new THREE.AnimationMixer(ring);
          this.ringMixer.clipAction(clip).play();
        }
      })
      .catch((err: Error) => console.warn(`[scene] the stone ring could not be loaded (${err.message}).`));
  }

  /** Where each altar stands (ALTARS): its middle, and its solid round. */
  private static altarSpotList: { id: string; file: string; x: number; z: number; r: number }[] | null = null;
  private static altarSpots(): { id: string; file: string; x: number; z: number; r: number }[] {
    const R = CHAPTER1.rune;
    // (worked out once: asked for every tuft of grass)
    return (Forest.altarSpotList ??= ALTARS.list.map((a) => {
      const b = (a.deg * Math.PI) / 180;
      return { id: a.id, file: a.file, x: R.x + Math.sin(b) * a.out, z: R.z - Math.cos(b) * a.out, r: 0.95 * ALTARS.scale * ALTARS.solid };
    }));
  }

  /** The three stone altars round the rune circle (ALTARS): each faces the circle's middle and is solid. */
  private buildAltars(): void {
    const R = CHAPTER1.rune;
    for (const spot of Forest.altarSpots()) {
      const g = new THREE.Group();
      g.name = `prop:altar:${spot.id}`;
      // (the models stand on their own middle, half a unit above their foot; their front is their +z)
      g.position.set(spot.x, terrainHeight(spot.x, spot.z) + 0.5 * ALTARS.scale - ALTARS.sink, spot.z);
      g.rotation.y = Math.atan2(R.x - spot.x, R.z - spot.z);
      this.add(g);
      this.circle(spot.x, spot.z, spot.r);
      const glow = { value: 0 };
      const wid = spot.id as 'fire' | 'water' | 'flower';
      this.wakers[wid] = { group: g, x: spot.x, z: spot.z, r: spot.r, lit: false, since: 0, glow, light: null };
      new GLTFLoader()
        .loadAsync(spot.file)
        .then((gltf) => {
          const model = gltf.scene;
          model.scale.setScalar(ALTARS.scale);
          model.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            // matte, like everything here (no sky is reflected in this scene); only its outside is seen
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (!mat?.isMeshStandardMaterial) return;
            mat.metalness = 0;
            mat.metalnessMap = null;
            mat.side = THREE.FrontSide;
            // An altar asleep is as it is painted. Awake (ALTARS.fire, ALTARS.water), what is painted on it as its
            // element comes alive, `glow` strong:
            //   fire    its flames, lava seams and embers (the warm, bright parts of its own picture) glow;
            //   water   its wave, pools and falls (the blue-green parts) glow and run: bright bands slide down them;
            //   flower  its roses and buds (the pink and white parts) swell open a little and glow.
            const water = spot.id === 'water';
            const gain = ALTARS[wid].glow;
            const clock = this.altarClock;
            mat.onBeforeCompile = (shader) => {
              shader.uniforms.altarGlow = glow;
              shader.uniforms.altarGlowGain = { value: gain };
              shader.uniforms.altarTime = clock;
              shader.uniforms.altarFlow = { value: new THREE.Vector2(ALTARS.water.flow.bands, ALTARS.water.flow.speed) };
              shader.uniforms.altarMap = { value: mat.map };
              shader.uniforms.altarSwell = { value: spot.id === 'flower' ? ALTARS.flower.swell : 0 };
              shader.vertexShader = `varying vec3 vAltarW;\nuniform sampler2D altarMap;\nuniform float altarGlow;\nuniform float altarSwell;\n${shader.vertexShader}`
                .replace(
                  '#include <begin_vertex>',
                  `#include <begin_vertex>
                  if (altarSwell > 0.0) {
                    // the flowers open: what is painted pink or white swells out along its own surface
                    vec3 fc = texture2D(altarMap, uv).rgb;
                    float petal = max(smoothstep(0.04, 0.2, fc.r - fc.g * 1.12) * smoothstep(0.35, 0.6, fc.r), smoothstep(0.62, 0.8, min(fc.r, min(fc.g, fc.b))));
                    transformed += normal * petal * altarGlow * altarSwell;
                  }`,
                )
                .replace('#include <project_vertex>', '#include <project_vertex>\n  vAltarW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
              shader.fragmentShader = `uniform float altarGlow;\nuniform float altarGlowGain;\nuniform float altarTime;\nuniform vec2 altarFlow;\nvarying vec3 vAltarW;\n${shader.fragmentShader}`.replace(
                '#include <emissivemap_fragment>',
                spot.id === 'flower'
                  ? `#include <emissivemap_fragment>
                {
                  vec3 c = diffuseColor.rgb;
                  float petal = max(smoothstep(0.04, 0.2, c.r - c.g * 1.12) * smoothstep(0.35, 0.6, c.r), smoothstep(0.62, 0.8, min(c.r, min(c.g, c.b))));
                  totalEmissiveRadiance += c * petal * altarGlow * altarGlowGain;
                }`
                  : water
                  ? `#include <emissivemap_fragment>
                {
                  vec3 c = diffuseColor.rgb;
                  float wet = smoothstep(0.03, 0.16, min(c.g, c.b) - c.r * 1.12) * smoothstep(0.12, 0.4, max(c.g, c.b));
                  // bands sliding down, broken sideways so no two falls run in step
                  float along = vAltarW.y * altarFlow.x + altarTime * altarFlow.y + sin(vAltarW.x * 3.1 + vAltarW.z * 2.7) * 2.0;
                  float run = (0.5 + 0.5 * sin(along)) * (0.6 + 0.4 * sin(along * 2.7 + 1.3));
                  totalEmissiveRadiance += c * wet * altarGlow * altarGlowGain * (0.3 + run);
                }`
                  : `#include <emissivemap_fragment>
                {
                  vec3 c = diffuseColor.rgb;
                  float fire = smoothstep(0.06, 0.3, c.r - max(c.g * 1.25, c.b * 1.6)) * smoothstep(0.12, 0.45, c.r);
                  totalEmissiveRadiance += c * fire * altarGlow * altarGlowGain;
                }`,
              );
            };
            mat.customProgramCacheKey = () => `altar-${spot.id}-wake`;
          });
          g.add(model);
        })
        .catch((err: Error) => console.warn(`[scene] the ${spot.id} altar could not be loaded (${err.message}).`));
    }
  }

  /**
   * The ground under a foot, for the sound of the step (STEP_SOUND): is it grass at all, how tall the grass grows
   * there (0 short to 1 tall), and how wet and how dry the ground is (0 to 1; fallen leaves count as dry).
   */
  surfaceAt(x: number, z: number): { grass: boolean; tall: number; wet: number; dry: number } {
    const m = this.ground.at(x, z);
    // (by the water's edge the ground is wet whatever the map of it says)
    const shore = Math.max(0, 1 - Math.max(0, pondOut(x, z)) / 2.5);
    const wet = Math.min(1, Math.max(m.wet, shore));
    return {
      grass: !this.bare(x, z, 0.6),
      // grass on worn or stony ground is short: the same measure the blades are grown by
      tall: Math.min(1, Math.max(0, 1 - Math.min(1, m.dirt * 1.2 + m.stone) * 2 * 0.5 - m.leaves * 0.3)),
      wet,
      dry: Math.min(1, m.leaves * 1.4) * (1 - wet),
    };
  }

  /** Where the lightning-crystal pits stand: they hum (MAP_SOUND.crystals). */
  private readonly crystalPits: { x: number; z: number }[] = [];
  /** Where the courtyard's campfire stands (for its sound), found once. */
  private yardSounds: { campfire: { x: number; z: number } | null } | null = null;

  /**
   * The map's sounds for where she stands (MAP_SOUND): the forest everywhere, and each source louder the nearer she
   * is to it. Of several sources of one kind (the crystal pits), the nearest is the one heard.
   */
  private updateSounds(at: THREE.Vector3): void {
    const S = MAP_SOUND;
    const heard = (s: { file: string; loud: number; boost: number; within: number }, id: string, metres: number) =>
      loopVolume(id, S.dir + s.file, s.loud * Math.max(0, 1 - metres / s.within) ** S.falloff, s.boost);
    loopVolume('forest', S.dir + S.forest.file, S.forest.loud, S.forest.boost);
    // (the wind is the base layer: a little of it everywhere, more toward the mountain)
    const toPeak = Math.hypot(at.x - CANYON.faces.x, at.z - CANYON.faces.z);
    loopVolume('wind', S.dir + S.wind.file, Math.max(S.wind.base, S.wind.loud * Math.max(0, 1 - toPeak / S.wind.within) ** S.falloff), S.wind.boost);
    heard(S.lake, 'lake', Math.max(0, pondOut(at.x, at.z)));
    heard(S.creek, 'creek', distToPolyline(at.x, at.z, CHAPTER1.water.stream));
    if (!this.yardSounds) {
      const spot = (model: string) => {
        const y = YARD.items.find((i) => i.model === model);
        return y ? { x: CHAPTER1.cabin.x + y.dx, z: CHAPTER1.cabin.z - YARD.court.north + y.dz } : null;
      };
      this.yardSounds = { campfire: spot('campfire') };
    }
    const far = 1e6;
    const to = (p: { x: number; z: number } | null | undefined) => (p ? Math.hypot(at.x - p.x, at.z - p.z) : far);
    heard(S.campfire, 'campfire', to(this.yardSounds.campfire));
    // (an altar sounds only once it is awake)
    heard(S.altarFire, 'altarFire', this.wakers.fire?.lit ? to(this.wakers.fire) : far);
    heard(S.altarWater, 'altarWater', this.wakers.water?.lit ? to(this.wakers.water) : far);
    heard(S.altarFlower, 'altarFlower', this.wakers.flower?.lit ? to(this.wakers.flower) : far);
    heard(S.crystals, 'crystals', this.crystalPits.reduce((d, p) => Math.min(d, to(p)), far));
  }

  /** Where the gathering places' props stand (GATHER), and how far each reaches on the ground. */
  private readonly gatherSpots: { x: number; z: number; r: number }[] = [];

  /**
   * What marks the places monsters gather (GATHER): bones, mushrooms, poison flowers, broken pillars or crystal
   * pits round each gathering point, one kind of thing to a point. Where each stands is settled here, at once (so the grass leaves it bare and she
   * bumps into it from the start); the models come in when they have loaded, one file a kind, shared by its copies.
   */
  private buildGathering(): void {
    const K = GATHER.keep;
    const placed: { kind: GatherModelId; x: number; z: number; turn: number }[] = [];
    // (its own dice, so the rest of the forest is planted exactly as before)
    let seed = GATHER.seed >>> 0;
    const dice = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const clear = (x: number, z: number, r: number): boolean => {
      if (Math.hypot(x - CHAPTER1.mid.x, z - CHAPTER1.mid.z) > CHAPTER1.mid.radius - 3) return false;
      if (this.pathEdge(x, z) < K.path + r) return false;
      if (pondOut(x, z) < K.water + r) return false;
      for (const t of this.trees) if (Math.hypot(x - t.x, z - t.z) < r + 0.36 * t.s + K.things) return false;
      for (const c of this.colliders) if (c.kind === 'circle' && Math.hypot(x - c.x, z - c.z) < r + c.r + K.things) return false;
      for (const s of this.gatherSpots) if (Math.hypot(x - s.x, z - s.z) < r + s.r + K.things) return false;
      return true;
    };
    // one group, one kind of thing; the groups dealt like cards, every one once before any comes round again
    let hand: string[] = [];
    const decks = new Map<string, GatherModelId[]>();
    for (const site of GATHER.sites) {
      const sp = CHAPTER1.spawnPoints.find((p) => p.id === site.at);
      if (!hand.length) {
        hand = Object.keys(GATHER.groups);
        for (let i = hand.length - 1; i > 0; i--) {
          const j = Math.floor(dice() * (i + 1));
          [hand[i], hand[j]] = [hand[j], hand[i]];
        }
      }
      const group = hand.pop()!;
      const count = GATHER.count[0] + Math.floor(dice() * (GATHER.count[1] - GATHER.count[0] + 1));
      const from = dice() * 360;
      for (let i = 0; i < count; i++) {
        // (every draw is made whether or not the prop finds ground: one site's luck does not move the next)
        // (a group's models are dealt too, so every model is seen somewhere before one comes round again)
        let deck = decks.get(group);
        if (!deck?.length) {
          deck = [...GATHER.groups[group]];
          for (let n = deck.length - 1; n > 0; n--) {
            const j = Math.floor(dice() * (n + 1));
            [deck[n], deck[j]] = [deck[j], deck[n]];
          }
          decks.set(group, deck);
        }
        const id = deck.pop()!;
        const deg = from + (i / count) * 360 + (dice() - 0.5) * 40;
        const far = site.out[0] + dice() * (site.out[1] - site.out[0]);
        const turn = dice() * Math.PI * 2;
        if (!sp) continue;
        const kind = GATHER.models[id];
        const r = kind.width / 2;
        let found = false;
        // the drawn place first, then round it a step either way and a little further out, until it is clear
        for (let n = 0; n < 60 && !found; n++) {
          const a = ((deg + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 14) * Math.PI) / 180;
          const out = far + Math.floor(n / 12) * 0.8;
          const x = sp.x + Math.sin(a) * out;
          const z = sp.z + Math.cos(a) * out;
          if (!clear(x, z, r)) continue;
          this.gatherSpots.push({ x, z, r: r * 0.85 });
          if (kind.solid > 0) this.circle(x, z, r * kind.solid);
          placed.push({ kind: id, x, z, turn });
          if (id === 'crystalPit') this.crystalPits.push({ x, z });
          found = true;
        }
        if (!found) console.warn(`[scene] no clear ground for the ${id} at ${site.at}.`);
      }
    }
    for (const id of Object.keys(GATHER.models) as GatherModelId[]) {
      const kind = GATHER.models[id];
      const spots = placed.filter((p) => p.kind === id);
      if (!spots.length) continue;
      new GLTFLoader()
        .loadAsync(kind.file)
        .then((gltf) => {
          const model = gltf.scene;
          model.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(model);
          const k = kind.width / Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
          model.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (!mat?.isMeshStandardMaterial) return;
            // (no sky is reflected in this scene: anything marked as metal would draw near black)
            mat.metalness = 0;
            mat.metalnessMap = null;
            if (kind.glow > 0) {
              mat.emissive = new THREE.Color(0xffffff);
              mat.emissiveMap = mat.map;
              mat.emissiveIntensity = kind.glow;
            }
            mat.needsUpdate = true;
          });
          for (const s of spots) {
            const one = model.clone();
            one.name = `prop:gather:${id}`;
            one.scale.setScalar(k);
            one.rotation.y = s.turn;
            one.position.set(s.x, terrainHeight(s.x, s.z) - box.min.y * k - kind.sink, s.z);
            this.add(one, false);
          }
        })
        .catch((err: Error) => console.warn(`[scene] the ${id} of the gathering places could not be loaded (${err.message}).`));
    }
  }

  /**
   * One stack of the Molten Stones (MOLTEN): three lava-cracked river stones, a clear crystal on top and a small flame
   * in it that flickers (the file's own clip). `then` is given the stack once it has loaded, `size` metres across.
   */
  private moltenStones(size: number, then: (stack: THREE.Object3D) => void): void {
    new GLTFLoader()
      .loadAsync(MOLTEN.file)
      .then((gltf) => {
        const stack = gltf.scene;
        stack.name = 'prop:moltenStones';
        stack.scale.setScalar(size / MOLTEN.width);
        stack.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mat = mesh.material as THREE.MeshPhysicalMaterial;
          if (!mat?.isMeshStandardMaterial) return;
          // No sky is reflected in this scene, so anything the file marks as metal would draw near black: all matte.
          mat.metalness = 0;
          mat.metalnessMap = null;
          if (mat.isMeshPhysicalMaterial && mat.transmission > 0) {
            // its crystal: drawn half see-through rather than as glass (glass here would show the far side of the scene
            // through it, without the flame inside)
            mat.transmission = 0;
            mat.thickness = 0;
            mat.transparent = true;
            mat.opacity = MOLTEN.crystalOpacity;
            mat.depthWrite = false;
            mesh.castShadow = false;
            mesh.renderOrder = 2;
            mat.needsUpdate = true;
          }
        });
        const clip = gltf.animations[0];
        if (clip) {
          const mixer = new THREE.AnimationMixer(stack);
          mixer.clipAction(clip).play();
          this.moltenMixers.push(mixer);
        }
        then(stack);
      })
      .catch((err: Error) => console.warn(`[scene] the Molten Stones could not be loaded (${err.message}).`));
  }

  /**
   * The Molten Stones in the middle of the floating stone ring (where the Unshadow Stones stood until 2026-12-16):
   * solid until Meshy takes them (PICKUP.items.stone), then gone from here and carried to the fire altar.
   */
  private buildUnshadowStones(): void {
    const { x, z } = CHAPTER1.stoneRing;
    this.moltenStones(MOLTEN.atRing, (stack) => {
      stack.position.set(x, terrainHeight(x, z) - MOLTEN.sink, z);
      this.add(stack, false);
      // Meshy bumps into it, and the camera keeps out of it
      stack.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(stack);
      const r = (Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2) * 0.9;
      const solid = this.circle(x, z, r);
      const keepOut = new THREE.Mesh(new THREE.CylinderGeometry(r, r, box.max.y - box.min.y, 12), new THREE.MeshBasicMaterial({ visible: false }));
      keepOut.position.set(x, (box.min.y + box.max.y) / 2, z);
      keepOut.name = 'moltenStones:cameraKeepOut';
      this.group.add(keepOut);
      keepOut.updateMatrixWorld(true);
      this.cameraBlockers.push(keepOut);
      // (she takes only its top piece, the crystal with the flame in it: the three stones stay, solid as before)
      void solid;
      this.pickable('stone', x, z, r + CHAPTER1.playerRadius + PICKUP.items.stone.reach, () => {
        stack.traverse((o) => {
          if (MOLTEN.top.includes(o.name)) o.visible = false;
        });
        this.carried.add('stone');
      });
    });
  }

  /**
   * Is Meshy carrying what an altar waits for, and within reach of it? Which altar, where it is, and what she would
   * set on it; or null.
   */
  altarWaiting(x: number, z: number): { id: 'fire' | 'water' | 'flower'; x: number; z: number; thing: string } | null {
    for (const [id, thing] of [['fire', 'stone'], ['water', 'leaf'], ['flower', 'lotus']] as const) {
      const a = this.wakers[id];
      if (!a || a.lit || !this.carried.has(thing)) continue;
      if (Math.hypot(x - a.x, z - a.z) <= a.r + CHAPTER1.playerRadius + ALTARS[id].reach) return { id, x: a.x, z: a.z, thing: PICKUP.items[thing].name };
    }
    return null;
  }

  /** Near an altar that is still asleep (ALTARS.hintWithin): the line that says what it waits for; else null. */
  altarHint(x: number, z: number): string | null {
    for (const [id, thing] of [['fire', 'stone'], ['water', 'leaf'], ['flower', 'lotus']] as const) {
      const a = this.wakers[id];
      if (!a || a.lit || Math.hypot(x - a.x, z - a.z) > a.r + CHAPTER1.playerRadius + ALTARS.hintWithin) continue;
      return this.carried.has(thing) ? ALTARS.hintCarrying[id] : ALTARS.hints[id];
    }
    return null;
  }

  /**
   * What she carries for altar `id` is set in its bowl, and the altar wakes (ALTARS.fire, ALTARS.water): what is
   * painted on it as its element comes alive and a light of its colour stands over it. Fire: the Molten Stones stand
   * in the bowl; returns their top, in the world (for a flame). Water: the Green Leaf lies in the bowl and the
   * altar's water starts to flow; returns the bowl's place.
   */
  wakeAltar(id: 'fire' | 'water' | 'flower'): THREE.Vector3 | null {
    const a = this.wakers[id];
    const thing = id === 'fire' ? 'stone' : id === 'water' ? 'leaf' : 'lotus';
    if (!a || a.lit || !this.carried.has(thing)) return null;
    this.carried.delete(thing);
    a.lit = true;
    const A = ALTARS[id];
    const at = new THREE.Vector3(A.bowl[0], A.bowl[1], A.bowl[2]).multiplyScalar(ALTARS.scale);
    const light = new THREE.PointLight(A.light.colour, 0, A.light.reach, 1.5);
    light.position.copy(at).setY(at.y + A.light.up);
    a.group.add(light);
    a.light = light;
    a.since = this.time;
    if (id === 'fire') {
      // only the top piece came with her: the crystal and its flame, `crystal` metres across, its foot in the bowl
      const k = ALTARS.fire.crystal / MOLTEN.crystal.width;
      this.moltenStones(MOLTEN.width * k, (stack) => {
        stack.traverse((o) => {
          if ((o as THREE.Mesh).isMesh && !MOLTEN.top.includes(o.name)) o.visible = false;
        });
        stack.position.copy(at).setY(at.y - MOLTEN.crystal.foot * k);
        a.group.add(stack);
      });
      return a.group.localToWorld(at.clone().setY(at.y + MOLTEN.crystal.height * k));
    }
    if (id === 'flower') {
      // the Hanging Lotus itself, off the lake, standing on the bowl's flowers: it opens as the altar wakes
      if (this.lotus) {
        const holder = this.lotus.holder;
        this.lotus.halo.opacity = ALTARS.flower.halo;
        this.lotus.pulse.value = ALTARS.flower.halo;
        this.lotus = null; // (it no longer rides the water)
        holder.getObjectByName('lotus:onWater')?.removeFromParent();
        holder.removeFromParent();
        holder.position.set(0, 0, 0);
        holder.rotation.set(0, 0, 0);
        holder.scale.setScalar(1);
        holder.updateMatrixWorld(true);
        const box = new THREE.Box3();
        holder.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) box.expandByObject(o);
        });
        const size = box.getSize(new THREE.Vector3());
        const k = ALTARS.flower.lotus / Math.max(0.01, size.x, size.z);
        holder.scale.setScalar(k);
        holder.position.set(-((box.min.x + box.max.x) / 2) * k, -box.min.y * k, -((box.min.z + box.max.z) / 2) * k);
        holder.visible = true;
        const bloom = new THREE.Group();
        bloom.name = 'altar:lotus';
        bloom.position.copy(at);
        bloom.scale.setScalar(ALTARS.flower.bud);
        bloom.add(holder);
        a.group.add(bloom);
        this.altarBloom = bloom;
      }
      // petals fall round it
      const P = ALTARS.flower.petals;
      // (a petal: a round leaf, longer than wide)
      const geo = new THREE.CircleGeometry(P.size / 2, 7).scale(1, 0.62, 1);
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: P.colour, side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false }), P.count);
      mesh.name = 'altar:petals';
      mesh.frustumCulled = false;
      mesh.count = 0;
      const seeds = new Float32Array(P.count * 4);
      for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
      a.group.add(mesh);
      this.altarPetals = { mesh, seeds };
      return a.group.localToWorld(at.clone());
    }
    // the leaf itself, off its branch, lying in the bowl (it goes on stirring a little)
    if (this.leaf) {
      const pivot = this.leaf.pivot;
      a.group.add(pivot);
      // (the pivot is the stalk's foot: the blade's middle goes over the bowl's)
      const half = (LIGHTNING_LEAF.stalk + LIGHTNING_LEAF.length * 0.5) * ALTARS.water.leaf;
      pivot.rotation.set(0, ALTARS.water.leafTurn, 0);
      pivot.position.copy(at).add(new THREE.Vector3(-half, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), ALTARS.water.leafTurn));
      pivot.scale.setScalar(ALTARS.water.leaf);
      pivot.visible = true;
    }
    return a.group.localToWorld(at.clone());
  }

  /** The woken flower altar, `up` of the way awake (0..1): its lotus opens, and petals fall round it. */
  private bloomAltar(up: number): void {
    const A = ALTARS.flower;
    if (this.altarBloom) {
      // opening: slow at first, then spreading, settling with a little overshoot
      const e = up < 1 ? 1 - (1 - up) ** 3 : 1;
      this.altarBloom.scale.setScalar(A.bud + (1 - A.bud) * e * (1 + 0.06 * Math.sin(up * Math.PI)));
    }
    const petals = this.altarPetals;
    if (!petals) return;
    const P = A.petals;
    const { mesh, seeds } = petals;
    mesh.count = Math.round(P.count * up);
    for (let i = 0; i < mesh.count; i++) {
      const [sa, sr, st, sp] = [seeds[i * 4], seeds[i * 4 + 1], seeds[i * 4 + 2], seeds[i * 4 + 3]];
      // each falls from `top` to the altar's floor, over and over, drifting round as it goes
      const t = (this.time / (P.fall * (0.7 + 0.6 * sp)) + st) % 1;
      const a = sa * Math.PI * 2 + t * 1.4 + Math.sin(this.time * 0.6 + sp * 9) * 0.25;
      const r = P.spread * (0.25 + 0.75 * sr) * ALTARS.scale * 0.95;
      this.petalAt.set(Math.sin(a) * r, (P.top - (P.top - P.floor) * t) * ALTARS.scale, Math.cos(a) * r);
      this.petalQ.setFromEuler(this.petalTurn.set(t * 7 + sp * 6, sa * 6 + t * 3, sr * 6 + t * 5));
      const fade = Math.min(1, t * 8, (1 - t) * 6);
      mesh.setMatrixAt(i, this.petalM.compose(this.petalAt, this.petalQ, this.petalSize.setScalar(Math.max(0.001, fade))));
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * The one green leaf on the Lightning-Split Tree (LIGHTNING_LEAF): a blade folded along its midrib on a short stalk,
   * a faint glow of its own, and a soft green glow round it. `pivot` hangs it out along its branch; `blade` turns
   * about the stalk as it flutters.
   */
  private buildLeaf(): void {
    const F = LIGHTNING_LEAF;
    // (its blade is made by leafModel.ts, which the screen showing it when she picks it up shares)
    const blade = leafBlade();
    blade.rotation.x = F.roll;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: F.glow.colour, transparent: true, opacity: F.glow.opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(F.glow.size);
    glow.position.x = F.stalk + F.length * 0.45;
    const pivot = new THREE.Group();
    pivot.name = 'lightningTree:leaf';
    pivot.rotation.order = 'YZX';
    pivot.add(blade, glow);
    this.group.add(pivot);
    this.leaf = { pivot, blade, glow };
  }

  /** Open the treasure chest (its lid swings up and stays). False when there is none or it is open already. */
  openChest(): boolean {
    if (!this.chestAt || this.chestAt.opened) return false;
    this.chestAt.opened = true;
    this.mainChest?.lid?.reset().play();
    return true;
  }

  /**
   * The Star Tree's chest (CHAPTER1.starChest) as the save has it: not there (its guard not beaten), there and shut, or
   * there and open (its lid up). `rise`: it rises out of the ground as it appears.
   */
  setStarChest(state: 'none' | 'shut' | 'open', rise = false): void {
    const c = this.starChest;
    if (!c) return;
    c.group.visible = state !== 'none';
    c.collider.on = state !== 'none';
    c.at.opened = state === 'open';
    if (state === 'open') {
      if (c.lid) {
        c.lid.reset().play();
        c.lid.time = c.lid.getClip().duration;
      }
    } else c.lid?.stop();
    c.rise = rise && state !== 'none' ? 0 : null;
    if (c.rise === null) {
      c.group.scale.setScalar(1);
      c.group.position.y = c.at.y;
    }
  }

  /** Open the Star Tree's chest (its lid swings up and stays). False when it is not there or is open already. */
  openStarChest(): boolean {
    const c = this.starChest;
    if (!c || !c.group.visible || c.at.opened) return false;
    c.at.opened = true;
    c.lid?.reset().play();
    return true;
  }

  private pickable(id: keyof typeof PICKUP.items, x: number, z: number, reach: number, take: () => void): void {
    this.pickList.push({ id, x, z, reach, taken: false, take });
  }

  /** The nearest thing within reach of (x, z) that Meshy can pick up and has not yet (PICKUP), or null. */
  pickableNear(x: number, z: number): { id: keyof typeof PICKUP.items; x: number; z: number; take: () => void } | null {
    let best: (typeof this.pickList)[number] | null = null;
    let bestD = Infinity;
    for (const p of this.pickList) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (!p.taken && d <= p.reach && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    if (!best) return null;
    const item = best;
    return { id: item.id, x: item.x, z: item.z, take: () => { item.taken = true; item.take(); } };
  }

  /** Hang the leaf from (`at`, metres from the tree's spot, y up from the ground there), out along `out`. */
  private placeLeaf(at: readonly [number, number, number], out: number): void {
    if (!this.leaf) return;
    const L = landmark('lightningTree');
    this.leaf.pivot.position.set(L.x + at[0], terrainHeight(L.x, L.z) + at[1], L.z + at[2]);
    // the pivot's +x along `out`, dipped `droop` below level
    this.leaf.pivot.rotation.set(0, out - Math.PI / 2, -LIGHTNING_LEAF.droop);
    // (it hangs out of reach: she picks it up from under it, and it is gone from the branch)
    const pivot = this.leaf.pivot;
    const old = this.pickList.findIndex((p) => p.id === 'leaf');
    if (old >= 0) this.pickList.splice(old, 1);
    this.pickable('leaf', pivot.position.x, pivot.position.z, PICKUP.items.leaf.reach, () => {
      pivot.visible = false;
      this.carried.add('leaf');
    });
  }

  /** The leaf flutters about its stalk and its glow breathes. */
  private stirLeaf(): void {
    const F = LIGHTNING_LEAF;
    const { blade, glow } = this.leaf!;
    const t = this.time;
    blade.rotation.x = F.roll + Math.sin(t * F.flutter.speed) * F.flutter.angle + Math.sin(t * F.flutter.speed * 2.3 + 1.1) * F.flutter.angle * 0.35;
    blade.rotation.y = Math.sin(t * F.flutter.speed * 0.7 + 0.4) * F.flutter.angle * 0.5;
    (glow.material as THREE.SpriteMaterial).opacity = F.glow.opacity * (0.8 + 0.2 * Math.sin((t * 2 * Math.PI) / F.glow.period));
  }

  /**
   * While Meshy is within `talk.face` metres the elder turns to her: his head at once (up to `talk.headMax` degrees
   * either way, on top of what his idle loop does with it), his body after, at up to `talk.turn` radians a second.
   * When she has gone he turns back to face his path.
   */
  private turnElder(dt: number, focus: THREE.Vector3): void {
    const E = CHAPTER1.elder;
    const T = E.talk;
    const body = this.elder!;
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const dx = focus.x - E.x;
    const dz = focus.z - E.z;
    const near = Math.hypot(dx, dz) < T.face;
    const want = near ? Math.atan2(dx, dz) : this.elderRestYaw;
    const off = wrap(want - body.rotation.y);
    body.rotation.y = wrap(body.rotation.y + Math.sign(off) * Math.min(Math.abs(off), T.turn * dt));
    // the head takes up what the body has not turned yet
    const maxHead = THREE.MathUtils.degToRad(T.headMax);
    const headWant = near ? THREE.MathUtils.clamp(wrap(want - body.rotation.y), -maxHead, maxHead) : 0;
    this.elderHeadYaw += (headWant - this.elderHeadYaw) * (1 - Math.exp(-6 * dt));
    const head = this.elderHead;
    if (!head?.parent || Math.abs(this.elderHeadYaw) < 1e-4) return;
    // a turn about the world's up axis, put into the head's own frame (the idle loop has just set its pose this frame)
    const [parentQ, turn] = this.elderQ;
    head.parent.updateWorldMatrix(true, false);
    head.parent.getWorldQuaternion(parentQ);
    turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.elderHeadYaw);
    head.quaternion.premultiply(turn.premultiply(parentQ.clone().invert()).multiply(parentQ));
  }

  private buildCrackedWall(): void {
    const L = landmark('crackedWall');
    this.rockWall(L.x + 0.4, L.z - 2.1, L.x + 5.8, L.z - 2.1, 3);
    this.rockWall(L.x + 5.8, L.z - 2.1, L.x + 5.8, L.z + 2.1, 3);
    this.rockWall(L.x + 5.8, L.z + 2.1, L.x + 0.4, L.z + 2.1, 3);
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 3, 3.5),
      new THREE.MeshStandardMaterial({ map: crackTexture(), color: 0xb9b4a6, roughness: 1 }),
    );
    wall.position.set(L.x, 1.5, L.z);
    wall.name = 'landmark:crackedWall';
    wall.userData.hitsLeft = CHAPTER1.crackedWall.hits;
    this.add(wall);
    const c = this.capsule(L.x, L.z - 1.7, L.x, L.z + 1.7, 0.55);
    wall.userData.collider = c;
    this.wall = wall;
    this.chest(L.x + 3.8, L.z, -Math.PI / 2);
    this.diary(2);
  }

  private chest(x: number, z: number, yaw: number): void {
    const c = this.makeChest(x, z, yaw);
    this.mainChest = c;
    this.chestAt = c.at;
  }

  /**
   * A chest: the bronze-bound oak chest (CHEST: Meshy's 古铜橡木宝箱-可开启低模-v2.glb), its front (the model's +z) turned to
   * `yaw`. It is solid at once; the model comes when it has loaded. (It was a plain brown box with a gold band.)
   */
  private makeChest(x: number, z: number, yaw: number): ChestHandle {
    const g = new THREE.Group();
    g.name = 'prop:chest';
    g.position.set(x, terrainHeight(x, z) - CHEST.sink, z);
    g.rotation.y = yaw;
    this.add(g);
    const handle: ChestHandle = { at: { x, y: g.position.y, z, yaw, opened: false }, group: g, collider: this.circle(x, z, 0.6), mixer: null, lid: null, rise: null };
    this.chests.push(handle);
    new GLTFLoader()
      .loadAsync(CHEST.file)
      .then((gltf) => {
        const model = gltf.scene;
        model.scale.setScalar(CHEST.scale);
        model.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          // matte, like everything here: no sky is reflected in this scene, so its bronze as metal would draw near black
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (!mat?.isMeshStandardMaterial) return;
          mat.metalness = 0;
          mat.metalnessMap = null;
        });
        g.add(model);
        const clip = gltf.animations.find((c) => c.name === CHEST.clip);
        if (clip) {
          handle.mixer = new THREE.AnimationMixer(model);
          const a = handle.mixer.clipAction(clip);
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
          handle.lid = a;
          // (opened before the model came)
          if (handle.at.opened) {
            a.play();
            a.time = clip.duration;
          }
        }
      })
      .catch((err: Error) => console.warn(`[scene] the chest could not be loaded (${err.message}).`));
    return handle;
  }

  /** A glowing diary page, at its fixed spot from the chapter data. */
  private diary(n: number): void {
    const { x, y, z } = CHAPTER1.diaries.find((d) => d.n === n)!;
    const page = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.66), new THREE.MeshBasicMaterial({ color: 0xfff3c4, side: THREE.DoubleSide }));
    // `y` is the height above the ground.
    const py = terrainHeight(x, z) + y;
    page.position.set(x, py, z);
    page.name = `diary:${n}`;
    page.userData.baseY = py;
    page.userData.phase = n * 2.1;
    this.spin.push(page);
    this.group.add(page);
    this.diaries.set(n, page);
  }

  // ================================================================ zone F: exit

  private buildExit(): void {
    const E = CHAPTER1.exit;
    // (The way out used to run between two walls of tall rocks. Thornmaw's den (LAIR) stands over it now and its roots
    // are the walls: the rocks stood inside the den, so since 2026-12-14 they are not drawn. Their dice are still
    // thrown, so everything placed after them in the forest stays where it was.)
    const rocksBefore = this.builtRocks.length;
    for (const side of [-1, 1]) this.rockWall(side * (E.halfWidth + 1), E.z0 - 0.5, side * (E.halfWidth + 1), E.z1 - 1.5, 5.5, false);
    this.builtRocks.length = rocksBefore;
    const doorY = terrainHeight(0, E.z1);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(E.halfWidth * 2 + 1, 7), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 }));
    door.position.set(0, doorY + 3.5, E.z1 - 0.6);
    door.name = 'exit:lightDoor';
    const light = new THREE.PointLight(0xffffff, 40, 22, 1.4);
    light.position.set(0, doorY + 3, E.z1 + 1.5);
    this.group.add(door, light);
    const R = CHAPTER1.ending.ridge;
    const ridge = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff3a1a, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }));
    ridge.position.set(R.x, R.y, R.z);
    ridge.scale.set(11, 11, 1);
    ridge.name = 'exit:ridgeLight';
    ridge.renderOrder = 20;
    ridge.visible = false;
    this.ridgeLight = ridge;
    this.group.add(ridge);
  }

  // ================================================================ gates

  private buildGate(def: GateDef): void {
    const group = new THREE.Group();
    group.name = `gate:${def.id}`;
    const len = Math.hypot(def.x2 - def.x1, def.z2 - def.z1);
    const mx = (def.x1 + def.x2) / 2;
    const mz = (def.z1 + def.z2) / 2;
    const fogMats: THREE.MeshBasicMaterial[] = [];
    if (def.kind === 'vine') {
      const vineMat = new THREE.MeshStandardMaterial({ color: 0x3f6b2a, roughness: 1 });
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x587a3c, roughness: 0.9 });
      const n = Math.max(4, Math.round(len / 0.75));
      for (let i = 0; i <= n; i++) {
        const t = i / n - 0.5;
        const pts: THREE.Vector3[] = [];
        const h = 3.2 + this.rand() * 1.2;
        const ph = this.rand() * 6;
        for (let k = 0; k <= 5; k++) pts.push(new THREE.Vector3(t * len + Math.sin(ph + k * 1.3) * 0.28, (k / 5) * h, Math.cos(ph + k * 1.1) * 0.28));
        const vine = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.09 + this.rand() * 0.05, 5), vineMat);
        group.add(vine);
        for (let k = 1; k <= 3; k++) {
          const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 4), leafMat);
          leaf.position.copy(pts[k + 1]).add(new THREE.Vector3((this.rand() - 0.5) * 0.4, 0, (this.rand() - 0.5) * 0.4));
          leaf.rotation.set(this.rand() * 3, this.rand() * 3, this.rand() * 3);
          group.add(leaf);
        }
      }
    } else {
      const tex = fogTexture();
      for (let i = 0; i < 3; i++) {
        const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xeaf6ea, transparent: true, opacity: 0.5 - i * 0.1, side: THREE.DoubleSide, depthWrite: false });
        fogMats.push(mat);
        const sheet = new THREE.Mesh(new THREE.PlaneGeometry(len + 1.2, 4.6), mat);
        sheet.position.set(0, 2.3, (i - 1) * 0.55);
        group.add(sheet);
      }
    }
    group.position.set(mx, terrainHeight(mx, mz), mz);
    group.rotation.y = -Math.atan2(def.z2 - def.z1, def.x2 - def.x1);
    if (def.kind === 'vine') this.add(group);
    else this.group.add(group);
    const collider = this.capsule(def.x1, def.z1, def.x2, def.z2, def.kind === 'vine' ? 0.8 : 0.6);
    const gate: Gate = { def, group, collider, open: false, t: 0, fogMats };
    this.gates.set(def.id, gate);
    this.setGate(def.id, def.startsOpen);
    gate.t = gate.open ? 1 : 0;
    this.poseGate(gate);
  }

  // ================================================================ trees, rocks, grass

  /** Open ground nothing should grow on: landmarks, paths, the creek, the elder's clearing. */
  private keepClear(x: number, z: number, pad: number): boolean {
    const C = CHAPTER1;
    // nothing grows through Thornmaw's lair
    if (Math.hypot(x - C.arena.x, z - (C.arena.z - LAIR.back - LAIR.mound.north)) < LAIR.mound.radius + pad) return true;
    for (const l of C.landmarks) {
      // Clear ground: 12 round the rune circle, 7 round each of the two clue trees, the cabin's yard.
      const r = l.kind === 'rune' ? C.rune.clearRadius : l.id === 'cabin' ? 9 : l.id === 'lightningTree' || l.id === 'burntTree' ? 7 : 4.6;
      if (Math.hypot(x - l.x, z - l.z) < r + pad) return true;
    }
    if (inYard(x, z, pad)) return true;
    for (const site of C.stoneSites) if (Math.hypot(x - site.x, z - site.z) < site.clear + pad) return true;
    if (Math.hypot(x - C.arena.x, z - C.arena.z) < C.arena.radius + 1.5 + pad) return true;
    for (const m of [TERRAIN.testSlope, TERRAIN.steepKnoll]) if (Math.hypot(x - m.x, z - m.z) < m.foot + 1 + pad) return true;
    if (trailEdge(x, z) < TRAILS.clear + pad) return true;
    // The pool, the stream, the cliff and the chamber behind it.
    const W = C.water;
    if (pondOut(x, z) < 2.5 + pad) return true;
    if (distToPolyline(x, z, W.stream) < 2 + pad) return true;
    const wall = landmark('crackedWall');
    if (Math.hypot(x - (wall.x + 3), z - wall.z) < 4.6 + pad) return true;
    if (Math.hypot(x - C.clearing.x, z - C.clearing.z) < C.clearing.radius + pad) return true;
    if (Math.hypot(x - C.stoneRing.x, z - C.stoneRing.z) < C.stoneRing.outer + pad) return true;
    return false;
  }

  /** Signed distance (metres) beyond the worn middle of the nearest dirt path. Negative = on the path. */
  private pathEdge(x: number, z: number): number {
    // grass grows 0.3 to 0.5 m in over a path's edge, further in some places than others
    // ...and a faint path is half grown over: the less it is trodden, the further in the grass stands
    const V = TRAILS.verge;
    const near = trailNear(x, z);
    if (!near) return Infinity;
    return near.d - near.half + V[0] + (V[1] - V[0]) * valueNoise(x * 0.8 + 2.2, z * 0.8 + 9.1) + (1 - near.wear) * near.half * 1.3;
  }

  /** Ground where nothing grows. `intoPath` lets a few blades creep that far onto the edge of a dirt path. */
  private bare(x: number, z: number, intoPath = 0): boolean {
    const C = CHAPTER1;
    if (this.pathEdge(x, z) < -intoPath) return true;
    const W = C.water;
    if (pondOut(x, z) < 0.5) return true;
    if (distToPolyline(x, z, W.stream) < 0.8) return true;
    if (Math.hypot(x - C.rune.x, z - C.rune.z) < C.rune.circleRadius + 1) return true;
    // (nothing grows through the altars, nor through what marks a gathering place)
    for (const g of this.gatherSpots) if (Math.hypot(x - g.x, z - g.z) < g.r) return true;
    for (const a of Forest.altarSpots()) if (Math.hypot(x - a.x, z - a.z) < a.r + 0.2) return true;
    // (in Thornmaw's ring only its stone dais is bare: the rest grows as thin as the earth is worn)
    if (Math.hypot(x - C.arena.x, z - C.arena.z) < RING_LOOK.heart.radius + 0.15) return true;
    if (offPaving(x, z) < 0.15) return true;
    // (nor through the herb garden's beds, nor at the foot of the altar's elements)
    if (inGardenBed(x, z, 0.12)) return true;
    if (nearElementFoot(x, z)) return true;
    const lt = landmark('lightningTree');
    if (Math.hypot(x - lt.x, z - lt.z) < 6.1) return true;
    const cb = landmark('creekBed');
    if (Math.hypot(x - cb.x, z - cb.z) < 4.3) return true;
    const bt = landmark('burntTree');
    if (Math.hypot(x - bt.x, z - bt.z) < 3.3) return true;
    const cw = landmark('crackedWall');
    if (Math.hypot(x - (cw.x + 3), z - cw.z) < 2.5) return true;
    return false;
  }

  /** Trees inside the mid layer: dense enough to hide things, never close enough together to trap the player. */
  private scatterMidLayer(): void {
    const M = CHAPTER1.mid;
    const placed: TreeSpot[] = [];
    for (let tries = 0; tries < 20000 && placed.length < LOOK.midTreeCount; tries++) {
      const a = this.rand() * Math.PI * 2;
      const r = 15 + Math.sqrt(this.rand()) * (M.radius - 17);
      const x = M.x + Math.cos(a) * r;
      const z = M.z + Math.sin(a) * r;
      // Well back from paths and landmarks, so nothing stands over the places the player looks at.
      if (this.keepClear(x, z, 3)) continue;
      if (placed.some((t) => Math.hypot(t.x - x, t.z - z) < 9)) continue;
      // Low trees only where the player walks: the tall ones stand in the deep forest at the edge.
      const spot = { x, z, s: (0.9 + this.rand() * 0.6) * LOOK.midTreeScale, burnt: this.rand() < 0.12 };
      placed.push(spot);
      this.trees.push(spot);
      this.treeTrunks.push(this.circle(x, z, 0.36 * spot.s));
    }
    for (let i = 0; i < LOOK.midRockCount; i++) {
      const a = this.rand() * Math.PI * 2;
      const r = Math.sqrt(this.rand()) * (M.radius - 2);
      const x = M.x + Math.cos(a) * r;
      const z = M.z + Math.sin(a) * r;
      if (!this.keepClear(x, z, -0.6)) this.rock(x, z, 0.3 + this.rand() * 0.4);
    }
  }

  private underBorrowed(x: number, z: number): boolean {
    return this.borrowedTrunks.some((t) => Math.abs(t.x - x) < BORROWED.treeGap * 0.5 && Math.abs(t.z - z) < BORROWED.treeGap * 0.5);
  }

  /**
   * Broadleaf trees and boulders borrowed from Chapter 2's painted valley, in Chapter 1's dress (Borrowed.ts).
   * The trees stand about the open grassland, well back from paths and landmarks; a few are the valley's great
   * old tree, the rest its three smaller kinds. The boulders lie in loose groups, one or two big ones with small
   * ones round them, as they do in the valley. Placed from their own seed, so they are where they were last time.
   */
  private scatterBorrowed(): void {
    const B = BORROWED;
    const M = CHAPTER1.mid;
    const rand = mulberry32(2611);
    const kinds = borrowedTrees();
    const mats = borrowedTreeMaterials();
    const spots: { x: number; z: number; kind: number; s: number; turn: number }[] = [];
    for (let tries = 0; tries < 40000 && spots.length < B.trees; tries++) {
      const a = rand() * Math.PI * 2;
      const r = 20 + Math.sqrt(rand()) * (M.radius - 26);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const great = spots.length < B.greatTrees;
      const kind = great ? 0 : 1 + Math.floor(rand() * 3);
      const [lo, hi] = great ? B.greatScale : B.treeScale;
      const scale = lo + rand() * (hi - lo);
      // its whole crown stands clear of paths and of every landmark's own ground
      if (this.keepClear(x, z, kinds[kind].crown * scale * 0.6 + 1)) continue;
      if (spots.some((t) => Math.hypot(t.x - x, t.z - z) < B.treeGap + (great ? 6 : 0))) continue;
      if (terrainSlopeDeg(x, z) > 12) continue;
      spots.push({ x, z, kind, s: scale, turn: rand() * Math.PI * 2 });
      const trunk = { x, z, r: Math.max(0.4, kinds[kind].girth * scale * 1.1) };
      this.borrowedTrunks.push(trunk);
      this.circle(x, z, trunk.r);
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    kinds.forEach((tree, kind) => {
      const mine = spots.filter((t) => t.kind === kind);
      if (!mine.length) return;
      for (const [geo, mat, shadow] of [[tree.wood, mats.wood, true], [tree.leaves, mats.leaves, true], [tree.core!, mats.core, false]] as const) {
        const mesh = new THREE.InstancedMesh(geo, mat, mine.length);
        mine.forEach((t, i) => {
          q.setFromAxisAngle(up, t.turn);
          // (a little into the ground: the bole's roots spread below its foot)
          mesh.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, terrainHeight(t.x, t.z) - 0.15 * t.s, t.z), q, new THREE.Vector3(t.s, t.s, t.s)));
        });
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        mesh.name = 'borrowed:tree';
        for (const part of splitByRegion(mesh, LOOK.region)) {
          this.group.add(part);
          this.regions.push(part);
        }
        mesh.dispose();
      }
    });

    // Boulders.
    const stones: { x: number; z: number; size: number; kind: number; turn: number; tall: number; lean: number }[] = [];
    for (let g = 0, tries = 0; g < B.stoneGroups && tries < 4000; tries++) {
      const a = rand() * Math.PI * 2;
      const r = 16 + Math.sqrt(rand()) * (M.radius - 20);
      const gx = Math.cos(a) * r;
      const gz = Math.sin(a) * r;
      if (this.keepClear(gx, gz, 2)) continue;
      g++;
      const n = B.stonesPerGroup[0] + Math.floor(rand() * (B.stonesPerGroup[1] - B.stonesPerGroup[0] + 1));
      const spread = 3 + rand() * 5;
      for (let i = 0; i < n; i++) {
        const sa = rand() * Math.PI * 2;
        const d = spread * Math.sqrt(rand());
        const x = gx + Math.cos(sa) * d;
        const z = gz + Math.sin(sa) * d;
        // one or two big ones to a group, the rest small
        const [lo, hi] = i < 2 ? B.stoneBig : B.stoneSmall;
        const size = lo + rand() * (hi - lo);
        const spot = { x, z, size, kind: Math.floor(rand() * 3), turn: rand() * Math.PI * 2, tall: 0.7 + 0.5 * rand(), lean: (rand() - 0.5) * 0.3 };
        if (this.keepClear(x, z, size * 0.6 - 0.5) || this.bare(x, z) || this.underBorrowed(x, z)) continue;
        stones.push(spot);
        // the big ones are walked round, not through
        if (size > 0.85) this.circle(x, z, size * 0.72);
      }
    }
    const tilt = new THREE.Quaternion();
    const side = new THREE.Vector3(1, 0, 0);
    const addStones = (meshes: THREE.InstancedMesh[]) => {
      for (const mesh of meshes) {
        mesh.name = 'borrowed:stone';
        for (const part of splitByRegion(mesh, LOOK.region)) {
          this.group.add(part);
          this.regions.push(part);
        }
        mesh.dispose();
      }
    };
    // where each lies: sunk a little, as a stone that has lain there is
    const lie = (t: (typeof stones)[number]) => {
      q.setFromAxisAngle(up, t.turn).multiply(tilt.setFromAxisAngle(side, t.lean));
      return new THREE.Matrix4().compose(new THREE.Vector3(t.x, terrainHeight(t.x, t.z) + t.size * 0.08, t.z), q, new THREE.Vector3(t.size, t.size * t.tall, t.size));
    };
    const lying = stones.map(lie);
    // The collection's stones, every one a different shape and colour. (Should the file not load, the three mossy
    // boulders stand in, as before.)
    loadStones()
      .then((set) => addStones(stoneMeshes(set, lying)))
      .catch((err: Error) => {
        console.warn(`[scene] the stone collection could not be loaded (${err.message}) — keeping the old boulders.`);
        borrowedStones().forEach((geo, kind) => {
          const mine = lying.filter((_, i) => stones[i].kind === kind);
          if (!mine.length) return;
          const mesh = new THREE.InstancedMesh(geo, borrowedStoneMaterial(), mine.length);
          mine.forEach((mm, i) => mesh.setMatrixAt(i, mm));
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          addStones([mesh]);
        });
      });
  }

  /**
   * The trees. Six kinds, each planted where it belongs (WOODS): the great umbrella tree north of the middle;
   * oaks along the footpaths and round the courtyard; pines round Thornmaw's ring and in the groves of the outer
   * forest; birches and willows by the water; dead trees by the puzzle sites. They stand in clumps of three to
   * five with open ground between the clumps, the trees of a clump of different heights, and every tree takes
   * its own shade of green. From its own seed, so the forest is the same forest every time.
   */
  private plantWoods(): void {
    const Wd = WOODS;
    const C = CHAPTER1;
    const W = C.water;
    const A = C.arena;
    const rand = mulberry32(Wd.seed);
    const between = (lo: number, hi: number) => lo + (hi - lo) * rand();
    type Kind = Broadleaf | 'pine' | 'dead';
    const planted: { x: number; z: number; kind: Kind; height: number; turn: number; variant: number; shade: number }[] = [];
    const limit = ARENA.radius + 7;
    const shadeOf = (kind: Kind): number => {
      const odds = Wd.shades[kind] ?? [0, 1, 0, 0];
      let pick = rand();
      return Math.max(0, odds.findIndex((o) => (pick -= o) < 0));
    };
    /** May a trunk stand here? */
    const free = (x: number, z: number, apart: number): boolean => {
      // (the courtyard reaches past the map's round edge in the south: trees may stand round it there too)
      if ((Math.hypot(x, z) > limit && outsideCourt(x, z) > Wd.court.behindDeep[1] + 8) || this.keepClear(x, z, 0.4) || terrainSlopeDeg(x, z) > Wd.maxSlopeDeg) return false;
      // not in the way out
      if (Math.abs(x) < C.exit.halfWidth + 2.2 && z < C.exit.z0 + 2) return false;
      if (pondOut(x, z) < 1.2 || distToPolyline(x, z, W.stream) < 1.3) return false;
      // no tree round the pool and the rock behind it: that ground is kept open
      if (x > POND.open[0] && x < POND.open[1] && z > POND.open[2] && z < POND.open[3]) return false;
      return planted.every((t) => Math.hypot(t.x - x, t.z - z) >= apart);
    };
    const variants: Record<Kind, number> = { giant: CANOPY.giant.length, oak: CANOPY.oak.length, birch: CANOPY.birch.length, willow: CANOPY.willow.length, pine: 3, dead: 1 };
    const plant = (kind: Kind, x: number, z: number, height: number) => {
      planted.push({ x, z, kind, height, turn: rand() * Math.PI * 2, variant: Math.floor(rand() * variants[kind]), shade: shadeOf(kind) });
    };
    /** A clump of one kind round (cx, cz): three to five trees, no two the same size class running. */
    const sizes = ['big', 'medium', 'small'] as const;
    const clump = (kind: Kind, cx: number, cz: number) => {
      const n = Math.round(between(Wd.clump.trees[0], Wd.clump.trees[1]));
      let last = -1;
      for (let i = 0; i < n; i++) {
        // a size by the mix, but never the same as the tree before
        let cls = -1;
        for (let tries = 0; tries < 8 && (cls < 0 || cls === last); tries++) {
          let pick = rand();
          cls = [Wd.clump.mix.big, Wd.clump.mix.medium, Wd.clump.mix.small].findIndex((o) => (pick -= o) < 0);
        }
        cls = Math.max(0, cls);
        last = cls;
        const [lo, hi] = Wd.sizes[sizes[cls]];
        const height = between(lo, hi) * (kind === 'pine' ? Wd.pine.tall : 1);
        for (let tries = 0; tries < 14; tries++) {
          const a = rand() * Math.PI * 2;
          const d = i === 0 ? between(0, 1.5) : between(Wd.clump.spread[0], Wd.clump.spread[1]);
          const x = cx + Math.cos(a) * d;
          const z = cz + Math.sin(a) * d;
          if (!free(x, z, Wd.clump.apart)) continue;
          plant(kind, x, z, height);
          break;
        }
      }
    };
    /** `count` clumps at spots `pick` proposes, no two clumps (of any kind) closer than `apart`. */
    const centres: { x: number; z: number }[] = [];
    let frontClumps = 0;
    /** Before the court's north fence, the gate's side, and a little past its corners. */
    const inFront = (x: number, z: number) => {
      const north = COURT.z - COURT.halfZ;
      return z < north + 2 && z > north - Wd.court.frontDeep - Wd.clump.spread[1] && Math.abs(x - COURT.x) < COURT.halfX + 8;
    };
    const clumps = (kind: Kind, count: number, apart: number, pick: () => [number, number] | null) => {
      for (let made = 0, tries = 0; made < count && tries < count * 220; tries++) {
        const at = pick();
        if (!at) continue;
        const [x, z] = at;
        if (!free(x, z, Wd.clump.apart) || centres.some((c) => Math.hypot(c.x - x, c.z - z) < apart)) continue;
        // the court's front is kept open: only a clump or two before the gate's fence
        if (inFront(x, z)) {
          if (frontClumps >= Wd.court.front) continue;
          frontClumps++;
        }
        centres.push({ x, z });
        clump(kind, x, z);
        made++;
      }
    };
    const inMeadow = (x: number, z: number) => Math.hypot(x, z) < C.mid.radius - 3;

    // The great umbrella trees: landmarks, set by hand.
    for (const g of Wd.giants) {
      plant('giant', g.x, g.z, g.height);
      centres.push({ x: g.x, z: g.z });
    }

    // Dead, burnt trees by the puzzle sites: a few each, standing singly.
    for (const site of [landmark('burntTree'), landmark('lightningTree'), { x: C.rune.x, z: C.rune.z + 0 }]) {
      const want = Math.round(between(Wd.dead.perSite[0], Wd.dead.perSite[1]));
      const from = site.x === C.rune.x && site.z === C.rune.z ? C.rune.clearRadius + 3 : 0;
      for (let made = 0, tries = 0; made < want && tries < 200; tries++) {
        const a = rand() * Math.PI * 2;
        const d = from + between(Wd.dead.near[0], Wd.dead.near[1]);
        const x = site.x + Math.cos(a) * d;
        const z = site.z + Math.sin(a) * d;
        if (!free(x, z, 4) || !inMeadow(x, z)) continue;
        plant('dead', x, z, between(Wd.dead.height[0], Wd.dead.height[1]));
        centres.push({ x, z });
        made++;
      }
    }

    // Willows on the stream's bank, away from the pool (the one that stood on the pool's west shore was taken out).
    for (let made = 1, tries = 0; made < Wd.willow.count && tries < 400; tries++) {
      let x: number;
      let z: number;
      const off = between(Wd.willow.fromWater[0], Wd.willow.fromWater[1]);
      if (rand() < 0.6) {
        const a = Math.PI * (0.5 + rand());
        x = W.pond.x + Math.cos(a) * (pondRadius(a) + off);
        z = W.pond.z + Math.sin(a) * (pondRadius(a) + off);
      } else {
        const [p, q] = [W.stream[Math.floor(rand() * (W.stream.length - 1))], W.stream[1]];
        const t = rand();
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const side = rand() < 0.5 ? 1 : -1;
        x = p[0] + (q[0] - p[0]) * t + (-(q[1] - p[1]) / len) * side * (0.8 + off);
        z = p[1] + (q[1] - p[1]) * t + ((q[0] - p[0]) / len) * side * (0.8 + off);
      }
      // (and none between the pool's shore and the falls: they are to be seen across the water)
      if (x > POND.open[0] && x < POND.open[1] && z > POND.open[2] && z < POND.open[3]) continue;
      if (terrainSlopeDeg(x, z) > 24 || trailEdge(x, z) < 1 || planted.some((t) => Math.hypot(t.x - x, t.z - z) < Wd.willow.between)) continue;
      plant('willow', x, z, between(Wd.willow.height[0], Wd.willow.height[1]));
      centres.push({ x, z });
      made++;
    }

    // Birches near the pool and the stream.
    clumps('birch', Wd.birch.clumps, Wd.birch.between, () => {
      const a = rand() * Math.PI * 2;
      const d = between(Wd.birch.byPool[0], Wd.birch.byPool[1]);
      const x = W.pond.x + Math.cos(a) * d;
      const z = W.pond.z + Math.sin(a) * d;
      return [x, z];
    });

    // Pines round Thornmaw's ring.
    clumps('pine', Wd.pine.byRing, Wd.pine.between, () => {
      const a = rand() * Math.PI * 2;
      const d = between(Wd.pine.ringNear[0], Wd.pine.ringNear[1]);
      return [A.x + Math.cos(a) * d, A.z + Math.sin(a) * d];
    });

    // Oaks: along the footpaths (never in a row: a clump here, a gap, a clump on the other side), round the courtyard, a few in the open.
    const paths = trails().trails;
    const pathsLength = paths.reduce((sum, t) => sum + t.length, 0);
    clumps('oak', Wd.oak.byPaths, Wd.oak.between, () => {
      let pick = rand() * pathsLength;
      const t = paths.find((tr) => (pick -= tr.length) < 0) ?? paths[0];
      const i = Math.min(t.pts.length - 2, Math.floor(rand() * (t.pts.length - 1)));
      const [ax, az] = t.pts[i];
      const [bx, bz] = t.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const off = (t.half[i] + between(Wd.oak.nearPath[0], Wd.oak.nearPath[1])) * (rand() < 0.5 ? 1 : -1);
      const x = ax + (-(bz - az) / len) * off;
      const z = az + ((bx - ax) / len) * off;
      return inMeadow(x, z) ? [x, z] : null;
    });
    clumps('oak', Wd.oak.byCourt, 12, () => {
      const x = COURT.x + (rand() - 0.5) * 2 * (COURT.halfX + Wd.oak.courtWithin);
      const z = COURT.z + (rand() - 0.5) * 2 * (COURT.halfZ + Wd.oak.courtWithin);
      const out = outsideCourt(x, z);
      return out > YARD.clear + 1.5 && out < Wd.oak.courtWithin ? [x, z] : null;
    });
    // Hard by the fence, all round the court...
    clumps('oak', Wd.court.byFence, Wd.court.between, () => {
      const reach = Wd.court.near[1] + 1;
      const x = COURT.x + (rand() - 0.5) * 2 * (COURT.halfX + reach);
      const z = COURT.z + (rand() - 0.5) * 2 * (COURT.halfZ + reach);
      const out = outsideCourt(x, z);
      return out >= Wd.court.near[0] && out <= Wd.court.near[1] ? [x, z] : null;
    });
    // ...and thick behind the house: pines and oaks by turns along the south fence.
    for (const kind of ['pine', 'oak'] as const) {
      clumps(kind, Math.ceil(Wd.court.behind / 2), Wd.court.between, () => {
        const x = COURT.x + (rand() - 0.5) * 2 * (COURT.halfX + 6);
        const z = COURT.z + COURT.halfZ + between(Wd.court.behindDeep[0], Wd.court.behindDeep[1]);
        return [x, z];
      });
    }
    clumps('oak', Wd.oak.open, Wd.oak.between, () => {
      const a = rand() * Math.PI * 2;
      const d = 18 + Math.sqrt(rand()) * (C.mid.radius - 24);
      return [Math.cos(a) * d, Math.sin(a) * d];
    });

    // The outer forest: groves of pine with open ground between them, the odd grove oak or birch.
    const step = Wd.pine.ringStep;
    for (let gx = -limit; gx <= limit; gx += step) {
      for (let gz = -limit; gz <= limit; gz += step) {
        const x = gx + (rand() - 0.5) * step * 0.9;
        const z = gz + (rand() - 0.5) * step * 0.9;
        const r = Math.hypot(x, z);
        if (r < C.mid.radius + 1 || r > limit || !inGrove(x, z) || this.isWalkable(x, z, 2.5) || inFront(x, z)) continue;
        if (!free(x, z, Wd.clump.apart)) continue;
        const odd = rand();
        clump(odd < Wd.pine.mixed * 0.6 ? 'oak' : odd < Wd.pine.mixed ? 'birch' : 'pine', x, z);
      }
    }

    // ---- draw them: one instanced mesh per kind, shape and part, cut up by region so far ones are not drawn
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();
    const addMesh = (mesh: THREE.InstancedMesh) => {
      mesh.name = 'woods:tree';
      mesh.receiveShadow = true;
      for (const part of splitByRegion(mesh, LOOK.region)) {
        this.group.add(part);
        this.regions.push(part);
      }
      mesh.dispose();
    };
    const colour = (mesh: THREE.InstancedMesh, mine: typeof planted, darker = 1) => {
      mine.forEach((t, i) => {
        const [r, g, b] = Wd.tints[t.shade];
        // and no two of a shade quite alike
        const k = darker * (0.92 + 0.16 * (((t.x * 12.9898 + t.z * 78.233) % 1) + 1) % 1);
        mesh.setColorAt(i, tint.setRGB(r * k, g * k, b * k));
      });
    };
    const mats = borrowedTreeMaterials();
    const shapes = woodlandTrees();
    const pinesReady = SCENERY.ready;
    const trunkOf = new Map<(typeof planted)[number], number>();
    for (const kind of ['giant', 'oak', 'birch', 'willow'] as Broadleaf[]) {
      shapes[kind].forEach((tree, variant) => {
        // (with no pine model to hand, the pines are drawn as oaks rather than left out)
        const mine = planted.filter((t) => (t.kind === kind || (kind === 'oak' && !pinesReady && t.kind === 'pine')) && t.variant % shapes[kind].length === variant);
        if (!mine.length) return;
        // (the crowns in tiers of separate sprigs, CANOPY: no dark balls inside them any more)
        const parts: [THREE.BufferGeometry, THREE.Material, boolean, boolean][] = [
          [tree.wood, kind === 'birch' ? birchBarkMaterial() : mats.wood, true, false],
          [tree.leaves, canopyMaterial(), true, true],
        ];
        if (tree.core) parts.push([tree.core, mats.core, false, true]);
        if (tree.strands) parts.push([tree.strands, mats.leaves, true, true]);
        for (const [geo, mat, shadow, leafy] of parts) {
          const mesh = new THREE.InstancedMesh(geo, mat, mine.length);
          mine.forEach((t, i) => {
            const s = t.height / tree.height;
            // and each a little wider or narrower than the next, by where it stands
            const wide = CANOPY.width[0] + (CANOPY.width[1] - CANOPY.width[0]) * ((Math.abs(Math.sin(t.x * 12.9898 + t.z * 78.233)) * 43758.5453) % 1);
            q.setFromAxisAngle(up, t.turn);
            mesh.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, terrainHeight(t.x, t.z) - 0.15 * s, t.z), q, new THREE.Vector3(s * wide, s, s * wide)));
            trunkOf.set(t, Math.max(0.22, tree.girth * s * 1.1));
          });
          if (leafy) colour(mesh, mine);
          mesh.castShadow = shadow;
          addMesh(mesh);
        }
      });
    }
    if (pinesReady) {
      const models: [Kind, TreeName[]][] = [['pine', ['spruce_a', 'spruce_b', 'spruce_c']], ['dead', ['snag']]];
      for (const [kind, names] of models) {
        names.forEach((name, variant) => {
          const mine = planted.filter((t) => t.kind === kind && t.variant % names.length === variant);
          if (!mine.length) return;
          // the model's own height, to scale each tree to the height it was given
          const bark = SCENERY.trees[name].bark!;
          bark.computeBoundingBox();
          const tall = bark.boundingBox!.max.y || 1;
          const matrices = mine.map((t) => {
            const s = t.height / tall;
            q.setFromAxisAngle(up, t.turn);
            trunkOf.set(t, Math.max(0.22, 0.035 * t.height));
            return m.compose(new THREE.Vector3(t.x, terrainHeight(t.x, t.z), t.z), q, new THREE.Vector3(s, s, s)).clone();
          });
          for (const mesh of instanceMatrices(name, matrices)) {
            // pines are the dark trees of the forest
            if (mesh.userData.slot !== 'bark') colour(mesh, mine, 0.8);
            addMesh(mesh);
          }
        });
      }
    }
    // their trunks: to bump into where Meshy can walk, and for the earth and fallen leaves at their feet
    for (const t of planted) {
      const r = trunkOf.get(t);
      if (r === undefined) continue;
      this.borrowedTrunks.push({ x: t.x, z: t.z, r });
      if (this.isWalkable(t.x, t.z, 1.5)) this.circle(t.x, t.z, r);
    }
    const count = (k: Kind) => planted.filter((t) => t.kind === k).length;
    console.info(`[woods] ${planted.length} trees: ${(['giant', 'oak', 'pine', 'birch', 'willow', 'dead'] as Kind[]).map((k) => `${count(k)} ${k}`).join(', ')}; heights ${Math.min(...planted.map((t) => t.height)).toFixed(1)}-${Math.max(...planted.map((t) => t.height)).toFixed(1)} m`);
  }

  /** Everything outside the walkable area is solid forest: that is the tree wall the boundary ring sits in. */
  private fillDeepForest(): void {
    const step = 3.3;
    const limit = ARENA.radius + 7;
    for (let gx = -limit; gx <= limit; gx += step) {
      for (let gz = -limit; gz <= limit; gz += step) {
        const x = gx + (this.rand() - 0.5) * step * 0.8;
        const z = gz + (this.rand() - 0.5) * step * 0.8;
        if (Math.hypot(x, z) > limit) continue;
        if (this.isWalkable(x, z, 1.3)) continue;
        // Groves with open ground between them: the land goes on past the grassland, it is not walled in.
        if (!inGrove(x, z) && this.rand() > HORIZON.loners) continue;
        if (Math.hypot(x, z - CHAPTER1.cabin.z) < 5.5) continue;
        if (Math.abs(x) < CHAPTER1.exit.halfWidth + 2.2 && z < CHAPTER1.exit.z0 + 2) continue;
        // (inside the map's edge the trees are planted by plantWoods; this only keeps the old throw of the dice)
        this.rand();
      }
    }
    // Past the map's edge the groves go on, thinner the further out, until the far haze has them.
    const far = HORIZON.grovesTo;
    const wide = HORIZON.farGroveStep;
    for (let gx = -far; gx <= far; gx += wide) {
      for (let gz = -far; gz <= far; gz += wide) {
        const x = gx + (this.rand() - 0.5) * wide * 0.9;
        const z = gz + (this.rand() - 0.5) * wide * 0.9;
        const r = Math.hypot(x, z);
        if (r <= limit || r > far || !inGrove(x, z) || pondOut(x, z, false) < 3) continue;
        // (nor where the great falls stand)
        if (x > POND.lake.eastEdge - 4 && x < POND.lake.eastEdge + 12 && Math.abs(z - (POND.lake.z - FALLS.place.north)) < 24) continue;
        if (this.rand() > 1 - (r - limit) / (far - limit)) continue;
        const [lo, hi] = LOOK.ringTreeScale;
        const s = (lo + this.rand() * (hi - lo)) * 1.15;
        // (nor in the water that runs up into the canyon mountain; its dice are thrown all the same)
        if (canyonLakeOut(x, z) < 3) continue;
        this.trees.push({ x, z, s, burnt: false, far: true });
      }
    }
  }

  /**
   * Land beyond the map, to look at only: a ring of ground from just inside the map's edge out to the far haze,
   * level with the map's rim where they meet and rolling gently further out. Without it the map would end in a
   * step, and the open view would show where.
   */
  private buildFarGround(): void {
    const from = ARENA.radius - 4;
    const to = HORIZON.farGround;
    const around = 160;
    const rings = 26;
    const pos: number[] = [];
    const idx: number[] = [];
    const edge = ARENA.groundRadius;
    for (let j = 0; j <= rings; j++) {
      // rings crowd toward the map and spread out with distance
      const r = from + (to - from) * Math.pow(j / rings, 2.4);
      for (let i = 0; i <= around; i++) {
        const a = (i / around) * Math.PI * 2;
        const x = Math.sin(a) * r;
        const z = Math.cos(a) * r;
        // where the map's own ground still covers it, a little under that ground; then its own slow swell
        const k = smooth((r - edge * 0.96) / 60);
        const rim = terrainHeight(Math.max(-edge, Math.min(edge, x)), Math.max(-edge, Math.min(edge, z)));
        const swell = (valueNoise(x / 190 + 7.7, z / 190 + 2.1) - 0.5) * 16 * smooth((r - edge) / 260);
        pos.push(x, rim * (1 - k) + (TERRAIN.edgeRise * 0.8) * k + swell - 0.3, z);
      }
    }
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < around; i++) {
        const a = j * (around + 1) + i;
        const b = a + around + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: HORIZON.farGroundColour, roughness: 1, metalness: 0 }));
    mesh.receiveShadow = false;
    mesh.name = 'chapter1:farGround';
    this.group.add(mesh);
  }

  /**
   * The flat ground past the map's edge, out to where the haze has it: a ring a little under the map's rim (the
   * endless arena's skirt, which until 2026-12-16 lay under the forest too: the far ground above faces down and is
   * not seen from above). Here it is the forest's own, so that where the lake runs up into the canyon mountain it
   * can be dug out: there it is the lake's bed, and its bank comes down to the water as round the lake. That wedge
   * is a fine grid of its own; the rest is the plain ring it was.
   */
  private buildSkirt(): void {
    const inner = ARENA.groundRadius - 0.5;
    const outer = ARENA.groundRadius + 90;
    const y = -0.02;
    const level = TERRAIN.bedHeight + TERRAIN.waterDepth;
    const bank = TERRAIN.bankBlend;
    const material = applyPbr(new THREE.MeshStandardMaterial({ color: 0x8a9a70, roughness: 1 }), 'leaves', 40);
    const wedge = canyonLakeWedge(bank + 6);
    const span = wedge.to - wedge.from;
    // the plain ring, all round but the wedge (three.js rings go round as atan2(-z, x) once laid flat)
    const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 64, 1, wedge.to, Math.PI * 2 - span), material);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = y;
    ring.receiveShadow = true;
    ring.name = 'chapter1:skirt';
    this.group.add(ring);
    // the wedge: about a metre a square, out as far as the water reaches
    const far = Math.max(outer, wedge.reach);
    const around = Math.ceil((span * far) / 1.2);
    const out = Math.ceil((far - inner) / 1.2);
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= out; j++) {
      const r = inner + ((far - inner) * j) / out;
      for (let i = 0; i <= around; i++) {
        const a = wedge.from + (span * i) / around;
        const x = Math.cos(a) * r;
        const z = -Math.sin(a) * r;
        let h = y;
        const wet = canyonLakeOut(x, z);
        if (wet < bank) h = wet >= 0 ? y + (level - y) * (1 - smooth(wet / bank)) : level - waterDepth(wet, true);
        pos.push(x, h, z);
        // (the ring's own way of laying its picture: across the ring's square)
        uv.push((x / outer + 1) / 2, (-z / outer + 1) / 2);
      }
    }
    for (let j = 0; j < out; j++) {
      for (let i = 0; i < around; i++) {
        const a = j * (around + 1) + i;
        const b = a + around + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const bed = new THREE.Mesh(geo, material);
    bed.receiveShadow = true;
    bed.name = 'chapter1:skirt:canyonLake';
    this.group.add(bed);
  }

  /** All trees become a handful of instanced draws. */
  private flushTrees(): void {
    const pines = this.trees.filter((t) => !t.burnt);
    const burnt = this.trees.filter((t) => t.burnt);
    if (SCENERY.ready) {
      this.flushBlenderTrees(pines, burnt);
      return;
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    const greens = [0x8fa58a, 0x7f9a7c, 0x9aae90, 0x86a082];

    const trunkMat = seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), 'bark', 2, 1));
    const leafMat = seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), 'foliage', 3, 2));
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.26, 0.42, 1.8, 8).translate(0, 0.9, 0), trunkMat, pines.length);
    const tiers = [0, 1, 2, 3].map(
      (k) => new THREE.InstancedMesh(new THREE.ConeGeometry(1.75 - k * 0.38, 1.7, 10, 2).translate(0, 1.9 + k * 0.85, 0), leafMat, pines.length),
    );
    pines.forEach((t, i) => {
      q.setFromAxisAngle(up, this.rand() * Math.PI * 2);
      m.compose(new THREE.Vector3(t.x, terrainHeight(t.x, t.z), t.z), q, new THREE.Vector3(t.s, t.s * (0.9 + this.rand() * 0.35), t.s));
      trunk.setMatrixAt(i, m);
      col.setHex(greens[Math.floor(this.rand() * greens.length)]);
      for (const tier of tiers) {
        tier.setMatrixAt(i, m);
        tier.setColorAt(i, col);
      }
    });
    for (const mesh of [trunk, ...tiers]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    // Burnt trees: a bare black trunk with two or three bright new shoots.
    const charMat = seeThrough(new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 1 }));
    const stump = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.42, 5, 7).translate(0, 2.5, 0), charMat, burnt.length);
    const limb = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.14, 1.8, 5).translate(0, 0.9, 0), charMat, burnt.length * 2);
    const shoots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.3, 0), seeThrough(new THREE.MeshStandardMaterial({ color: 0x6f8f4a, roughness: 0.8 })), burnt.length * 3);
    const e = new THREE.Euler();
    burnt.forEach((t, i) => {
      const y = terrainHeight(t.x, t.z);
      const hs = t.s * (0.85 + this.rand() * 0.4);
      q.setFromAxisAngle(up, this.rand() * Math.PI * 2);
      m.compose(new THREE.Vector3(t.x, y, t.z), q, new THREE.Vector3(t.s, hs, t.s));
      stump.setMatrixAt(i, m);
      for (let k = 0; k < 2; k++) {
        const a = this.rand() * Math.PI * 2;
        const at = (1.6 + this.rand() * 1.6) * hs;
        q.setFromEuler(e.set(Math.cos(a) * 0.95, 0, -Math.sin(a) * 0.95));
        m.compose(new THREE.Vector3(t.x, y + at, t.z), q, new THREE.Vector3(t.s, t.s, t.s));
        limb.setMatrixAt(i * 2 + k, m);
      }
      for (let k = 0; k < 3; k++) {
        const a = this.rand() * Math.PI * 2;
        const r = 0.25 + this.rand() * 0.5;
        const s = 0.7 + this.rand() * 0.7;
        q.identity();
        m.compose(new THREE.Vector3(t.x + Math.cos(a) * r, y + (0.5 + this.rand() * 3.6) * hs, t.z + Math.sin(a) * r), q, new THREE.Vector3(s, s, s));
        shoots.setMatrixAt(i * 3 + k, m);
      }
    });
    for (const mesh of [stump, limb, shoots]) {
      mesh.castShadow = true;
      this.group.add(mesh);
    }
  }

  /** Real trees: Blender-built spruces and dead snags, still only a few instanced draws. */
  private flushBlenderTrees(pines: TreeSpot[], burnt: TreeSpot[]): void {
    const groups: Partial<Record<TreeName, TreePlacement[]>> = { spruce_a: [], spruce_b: [], spruce_c: [], spruce_far: [], snag: [], oak_a: [], oak_b: [] };
    // Mostly spruce with oaks mixed in; the deep forest uses the light spruce plus the odd oak.
    const near: TreeName[] = ['spruce_a', 'spruce_a', 'spruce_b', 'spruce_b', 'spruce_c', 'oak_a', 'oak_b', 'oak_a'];
    for (const t of pines) {
      if (t.far) {
        // The far groves are not one tree repeated (HORIZON.farMix): each stretch of country leans to conifers or to
        // broadleaves, so a grove has a character and its neighbour another; within it the kinds are mixed, a few
        // stand dead, and ages run from saplings to old giants. (One throw of the dice a tree, as before; the rest
        // is read off where it stands.)
        const F = HORIZON.farMix;
        const dice = this.rand();
        const lean = valueNoise(t.x / F.stand + 3.1, t.z / F.stand + 8.4);
        const hash = (k: number): number => {
          const v = Math.sin(t.x * 12.9898 + t.z * 78.233 + k) * 43758.5453;
          return v - Math.floor(v);
        };
        const here = hash(0);
        const age = hash(4.7);
        const broadleaf = dice < F.broadleaf[0] + (F.broadleaf[1] - F.broadleaf[0]) * smooth((lean - 0.38) / 0.24);
        const name: TreeName =
          here < F.dead ? 'snag' : broadleaf ? (here < 0.5 ? 'oak_a' : 'oak_b') : here < 0.42 ? 'spruce_far' : here < 0.62 ? 'spruce_a' : here < 0.82 ? 'spruce_b' : 'spruce_c';
        // mostly middling, some saplings, now and then a giant
        const size = F.size[0] + (F.size[1] - F.size[0]) * age * age + (age > 0.82 ? F.giant * (age - 0.82) / 0.18 : 0);
        groups[name]!.push({ x: t.x, y: terrainHeight(t.x, t.z), z: t.z, scale: t.s * size * (name === 'spruce_c' ? 1 : name.startsWith('oak') ? 0.8 : 0.86) });
        continue;
      }
      const name = near[Math.floor(this.rand() * near.length)];
      groups[name]!.push({ x: t.x, y: terrainHeight(t.x, t.z), z: t.z, scale: t.s * (name === 'spruce_c' ? 1 : name.startsWith('oak') ? 0.8 : 0.86) });
    }
    for (const t of burnt) groups.snag!.push({ x: t.x, y: terrainHeight(t.x, t.z), z: t.z, scale: t.s * 0.95 });
    for (const name of Object.keys(groups) as TreeName[]) {
      for (const mesh of instanceTrees(name, groups[name]!, this.rand)) this.group.add(mesh);
    }
    this.scatterUndergrowth();
    // New shoots on the burnt trunks.
    const shoots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.24, 0), seeThrough(new THREE.MeshStandardMaterial({ color: 0x6f8f4a, roughness: 0.8 })), burnt.length * 3);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    burnt.forEach((t, i) => {
      for (let k = 0; k < 3; k++) {
        const a = this.rand() * Math.PI * 2;
        const r = 0.2 + this.rand() * 0.4;
        const s = 0.7 + this.rand() * 0.7;
        m.compose(new THREE.Vector3(t.x + Math.cos(a) * r, terrainHeight(t.x, t.z) + 0.6 + this.rand() * 3 * t.s, t.z + Math.sin(a) * r), q, new THREE.Vector3(s, s, s));
        shoots.setMatrixAt(i * 3 + k, m);
      }
    });
    shoots.castShadow = true;
    this.group.add(shoots);
  }

  /** Ferns and bushes on the forest floor. Decoration only: nothing here blocks the player. */
  private scatterUndergrowth(): void {
    const ferns: TreePlacement[] = [];
    const bushes: TreePlacement[] = [];
    const reach = ARENA.groundRadius - 2;
    // Where a trunk stands, by squares of 2.4: asked thousands of times, so not searched tree by tree.
    const shaded = new Set<string>();
    for (const t of this.trees) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) shaded.add(`${Math.round(t.x / 2.4) + i}|${Math.round(t.z / 2.4) + j}`);
    for (let tries = 0; tries < 36000 && ferns.length < LOOK.fernCount; tries++) {
      const r = Math.sqrt(this.rand()) * reach;
      const a = this.rand() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (this.bare(x, z) || gardenOut(x, z) < HERB_GARDEN.edging.pad + 0.6) continue;
      // Ferns like shade: keep most of them near a trunk.
      const nearTree = shaded.has(`${Math.round(x / 2.4)}|${Math.round(z / 2.4)}`);
      if (!nearTree && this.rand() < 0.75) continue;
      ferns.push({ x, y: terrainHeight(x, z), z, scale: 0.7 + this.rand() * 0.7 });
    }
    for (let tries = 0; tries < 18000 && bushes.length < LOOK.bushCount; tries++) {
      const r = Math.sqrt(this.rand()) * reach;
      const a = this.rand() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      // Keep bushes off anything the player needs to see or walk along.
      if (this.bare(x, z) || this.keepClear(x, z, -0.4) || gardenOut(x, z) < HERB_GARDEN.edging.pad + 0.6) continue;
      bushes.push({ x, y: terrainHeight(x, z), z, scale: LOOK.bushScale[0] + this.rand() * (LOOK.bushScale[1] - LOOK.bushScale[0]) });
    }
    for (const mesh of instanceTrees('fern', ferns, this.rand, false)) this.group.add(mesh);
    for (const mesh of instanceTrees('bush', bushes, this.rand)) this.group.add(mesh);
  }

  /** The ground as the scatter sees it. */
  private readonly scatterSite: ScatterSite = {
    // some flower patches are set on the verges of the footpaths, half on the grass and half on the worn edge
    verge: (rand) => {
      const list = trails().trails;
      const total = list.reduce((sum, t) => sum + t.length, 0);
      let pick = rand() * total;
      const t = list.find((tr) => (pick -= tr.length) < 0) ?? list[list.length - 1];
      const i = Math.min(t.pts.length - 2, Math.floor(rand() * (t.pts.length - 1)));
      const [ax, az] = t.pts[i];
      const [bx, bz] = t.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const off = (t.half[i] + rand() * 0.9 - 0.35) * (rand() < 0.5 ? 1 : -1);
      return [ax + (-(bz - az) / len) * off, az + ((bx - ax) / len) * off];
    },
    vergeShare: TRAILS.vergeFlowers,
    heightAt: terrainHeight,
    normalAt: terrainNormal,
    mix: (x, z) => this.ground.at(x, z),
    // (Thornmaw's ring is worn half-way all over, which would draw the map's pebbles to it like a path's verge)
    pebbles: (x, z) => (Math.hypot(x - CHAPTER1.arena.x, z - CHAPTER1.arena.z) < CHAPTER1.arena.groundRadius + 4 ? 0.32 : 1),
    open: (x, z) => {
      const C = CHAPTER1;
      const W = C.water;
      if (Math.hypot(x - C.rune.x, z - C.rune.z) < C.rune.circleRadius + 0.2) return false;
      if (pondOut(x, z) < 0.2) return false;
      if (distToPolyline(x, z, W.stream) < 0.55) return false;
      // (the herb garden is planted already; nothing grows up through the altar's boards)
      if (gardenOut(x, z) < HERB_GARDEN.edging.pad + 0.3) return false;
      const am = altarMiddle();
      if (ELEMENT_ALTAR.stage && Math.hypot(x - am.x, z - am.z) < deckRadius() + 0.4) return false;
      if (nearElementFoot(x, z, 0.3)) return false;
      return !nearCottage(x, z, 0.3);
    },
    radius: ARENA.radius + 3,
  };
  private leaves: THREE.InstancedMesh[] = [];

  /** Fallen leaves lie under whichever trees are standing; called again when the trees change. Same seed each time. */
  private layLeaves(trunks: { x: number; z: number; r: number }[]): void {
    for (const part of this.leaves) {
      this.group.remove(part);
      part.dispose();
    }
    this.regions = this.regions.filter((r) => !this.leaves.includes(r));
    const all = scatterLeaves(this.scatterSite, trunks, mulberry32(102));
    this.leaves = splitByRegion(all, LOOK.region);
    all.dispose();
    for (const part of this.leaves) {
      this.group.add(part);
      this.regions.push(part);
    }
  }

  /**
   * Grass and the small plants in it. The grass is all code (see src/grass/GrassField.ts): it grows wherever
   * the ground is not a path, the rune clearing, the creek bed or bare earth, thicker where the player can walk.
   */
  private scatterGrass(): void {
    const near = (x: number, z: number) => this.isWalkable(x, z, GRASS.nearMargin);
    const smooth01 = (t: number) => {
      const k = Math.min(1, Math.max(0, t));
      return k * k * (3 - 2 * k);
    };
    this.grass = new GrassField({
      canGrow: (x, z) => !this.bare(x, z, 0.6),
      heightAt: terrainHeight,
      normalAt: terrainNormal,
      // Grass on worn or stony ground is short; in clean meadow it reaches full height.
      vigour: (x, z) => {
        const m = this.ground.at(x, z);
        return 1 - 0.5 * Math.min(1, m.dirt * 1.2 + m.stone);
      },
      density: (x, z) => {
        const base = near(x, z) ? 1 : GRASS.farDensity;
        // Patches with thin ground between them, not an even carpet.
        const patch = GRASS.gapDensity + (1 - GRASS.gapDensity) * smooth01((valueNoise(x / GRASS.patchSize, z / GRASS.patchSize) - 0.36) / 0.26);
        // Density follows what the ground is: thick in grass, a few short blades on dirt, the odd one among stones.
        const m = this.ground.at(x, z);
        const soil = Math.max(0.03, 1 - m.dirt * 0.97) * Math.max(0.05, 1 - m.stone * 0.95) * m.grass;
        // Thickest just beyond the verge of a path, where nothing treads.
        const e = this.pathEdge(x, z);
        return base * soil * (e > 0 && e < GRASS.pathFade + 2.5 ? Math.max(patch, 0.9) : patch);
      },
      rand: this.rand,
    });
    this.group.add(this.grass.group);
    this.lowGrowth.push(this.grass.group);

    // The small things lying in it: stones, fallen leaves, flowers. Each kind is one instanced mesh, placed by the
    // same rules of ground and slope as the grass, each from its own fixed seed.
    this.group.add(scatterPebbles(this.scatterSite, mulberry32(101)));
    this.layLeaves([...this.trees.map((t) => ({ x: t.x, z: t.z, r: 0.36 * t.s })), ...this.borrowedTrunks]);
    const flowers = scatterFlowers(this.scatterSite, mulberry32(103));
    this.group.add(flowers);
    this.lowGrowth.push(flowers);
    // Wildflowers through Thornmaw's ring and along its worn edge (RING_LOOK.flowers): their own scatter, from their
    // own seed, so the meadow's stay where they were. Half stand on the worn ground's verges, half in its grass.
    {
      const A = CHAPTER1.arena;
      const H = RING_LOOK.heart;
      const ringSite: ScatterSite = {
        ...this.scatterSite,
        centre: [A.x, A.z],
        radius: A.groundRadius + RING_LOOK.ground.wander + 2,
        verge: (rand) => {
          let at: [number, number] = [A.x, A.z + A.groundRadius];
          for (let i = 0; i < 40; i++) {
            const r = H.radius + 1 + Math.sqrt(rand()) * (A.groundRadius + 1);
            const a = rand() * Math.PI * 2;
            at = [A.x + Math.cos(a) * r, A.z + Math.sin(a) * r];
            const m = this.ground.at(at[0], at[1]);
            if (m.dirt > 0.2 && m.dirt < 0.65 && m.stone < 0.05) break;
          }
          return at;
        },
        vergeShare: 0.55,
        open: (x, z) => this.scatterSite.open(x, z) && Math.hypot(x - A.x, z - A.z) > H.radius + 0.5,
      };
      const ringFlowers = scatterFlowers(ringSite, mulberry32(211), RING_LOOK.flowers);
      ringFlowers.name = 'ring:flowers';
      this.group.add(ringFlowers);
      this.lowGrowth.push(ringFlowers);
    }
    // Butterflies over a few of the fullest flower patches, by the places Meshy passes: the court's gate, along
    // the main way, the rune circle, the pool, the burnt tree.
    const main = trails().trails[0];
    const along = (share: number) => {
      const [x, z] = main.pts[Math.round(share * (main.pts.length - 1))];
      return { x, z };
    };
    const wanted = [along(0.06), along(0.3), along(0.55), along(0.8), { x: CHAPTER1.rune.x + 14, z: CHAPTER1.rune.z + 10 }, { x: CHAPTER1.water.pond.x - 16, z: CHAPTER1.water.pond.z + 4 }, landmark('burntTree')];
    this.butterflies = new Butterflies(flowers.userData.where as FlowerPatch[], wanted, terrainHeight, mulberry32(907));
    this.group.add(this.butterflies.group);
    console.info(`[butterflies] ${this.butterflies.group.userData.count} over ${(this.butterflies.group.userData.patches as number[][]).length} flower patches: ${(this.butterflies.group.userData.patches as number[][]).map(([x, z, n]) => `${n} at (${x.toFixed(0)}, ${z.toFixed(0)})`).join(', ')}`);
    // and a swarm of their own over the herb garden, one to three over every bed in flower (their own lot, so the
    // meadow's stay as they were)
    const garden = this.herbGarden?.flowerPatches() ?? [];
    if (garden.length) {
      const GB = HERB_GARDEN.butterflies;
      this.gardenButterflies = new Butterflies(garden, garden, terrainHeight, mulberry32(911), { ...GB, patches: garden.length, minFlowers: 1, within: 0.5, apart: 0.5 });
      this.group.add(this.gardenButterflies.group);
    }

    // Glowing mushrooms: a dozen or so groups in the shade at the foot of mid-layer trees.
    const shrooms: DecorSpot[] = [];
    const trunks = this.trees.filter((t) => !t.far && !t.burnt);
    for (let tries = 0; tries < 3000 && shrooms.length < DECOR.mushroom.count && trunks.length; tries++) {
      const t = trunks[Math.floor(this.rand() * trunks.length)];
      const a = this.rand() * Math.PI * 2;
      const x = t.x + Math.cos(a) * (0.9 + this.rand() * 0.5);
      const z = t.z + Math.sin(a) * (0.9 + this.rand() * 0.5);
      if (this.bare(x, z) || !this.isWalkable(x, z, 0.5)) continue;
      if (shrooms.some((s) => Math.hypot(s.x - x, s.z - z) < 7)) continue;
      shrooms.push({ x, y: terrainHeight(x, z), z, yaw: this.rand() * Math.PI * 2, scale: 0.9 + this.rand() * 0.5 });
    }
    for (const d of [new Decor('mushroom', shrooms)]) {
      this.decor.push(d);
      this.group.add(d.group);
    }
  }
}

// ==================================================================== placeholder art

/** An obelisk with an element glyph. Dark until the puzzle lights it. */
function runeStone(element: ElementKey, height: number, lit: boolean): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.5, height, 4), new THREE.MeshStandardMaterial({ color: 0x5d6068, roughness: 0.9, flatShading: true }));
  body.rotation.y = Math.PI / 4;
  body.position.y = height / 2;
  const color = ELEMENT_COLORS[element];
  const glyph = new THREE.Mesh(
    new THREE.PlaneGeometry(0.5, 0.5),
    new THREE.MeshBasicMaterial({ map: glyphTexture(element), color, transparent: true, opacity: lit ? 1 : 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
  );
  glyph.position.set(0, height * 0.6, 0.31);
  glyph.rotation.x = -0.07;
  glyph.name = 'glyph';
  g.add(body, glyph);
  g.userData.element = element;
  return g;
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function asTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const glyphCache = new Map<ElementKey, THREE.Texture>();

/** White glyph on transparent; the material tints it with the element colour. */
function glyphTexture(element: ElementKey): THREE.Texture {
  const cached = glyphCache.get(element);
  if (cached) return cached;
  const [c, x] = canvas(128, 128);
  x.strokeStyle = x.fillStyle = '#fff';
  x.lineWidth = 9;
  x.lineCap = x.lineJoin = 'round';
  if (element === 'fire') {
    x.beginPath();
    x.moveTo(64, 14);
    x.bezierCurveTo(98, 52, 104, 78, 88, 100);
    x.bezierCurveTo(76, 116, 52, 116, 40, 100);
    x.bezierCurveTo(24, 78, 44, 60, 50, 42);
    x.bezierCurveTo(58, 54, 66, 40, 64, 14);
    x.fill();
  } else if (element === 'water') {
    for (const r of [14, 30, 46]) {
      x.beginPath();
      x.arc(64, 64, r, 0, Math.PI * 2);
      x.stroke();
    }
  } else {
    x.beginPath();
    x.moveTo(78, 10);
    x.lineTo(40, 66);
    x.lineTo(66, 66);
    x.lineTo(48, 118);
    x.lineTo(92, 54);
    x.lineTo(66, 54);
    x.closePath();
    x.fill();
  }
  const t = asTexture(c);
  glyphCache.set(element, t);
  return t;
}

/** Three engraved rings with tick marks. `glow` gives the same lines on black for the emissive map. */
/**
 * The rune slab. Three versions of the same drawing: the stone with dark grooves (colour), the grooves alone
 * in white (what lights up), and a height map where the grooves are low (so the light catches their edges).
 */
function runeDiscTexture(glow = false, height = false): THREE.Texture {
  const [c, x] = canvas(512, 512);
  x.fillStyle = glow ? '#000' : height ? '#fff' : '#8f8a7c';
  x.fillRect(0, 0, 512, 512);
  if (!glow) {
    // Worn stone: speckle, a few hairline cracks, darker stains.
    const rand = mulberry32(height ? 91 : 90);
    for (let i = 0; i < 5200; i++) {
      const v = height ? 215 + rand() * 40 : 120 + rand() * 60;
      x.fillStyle = `rgba(${v},${v - (height ? 0 : 6)},${v - (height ? 0 : 18)},${height ? 0.5 : 0.35})`;
      x.fillRect(rand() * 512, rand() * 512, 1 + rand() * 3, 1 + rand() * 3);
    }
    if (!height) {
      for (let i = 0; i < 14; i++) {
        x.fillStyle = `rgba(60,55,45,${0.05 + rand() * 0.08})`;
        x.beginPath();
        x.ellipse(rand() * 512, rand() * 512, 30 + rand() * 70, 20 + rand() * 50, rand() * 3, 0, Math.PI * 2);
        x.fill();
      }
    }
    x.strokeStyle = height ? 'rgba(90,90,90,0.8)' : 'rgba(50,46,38,0.55)';
    x.lineWidth = 1.2;
    for (let i = 0; i < 9; i++) {
      let px = rand() * 512;
      let py = rand() * 512;
      x.beginPath();
      x.moveTo(px, py);
      for (let k = 0; k < 6; k++) {
        px += (rand() - 0.5) * 70;
        py += (rand() - 0.5) * 70;
        x.lineTo(px, py);
      }
      x.stroke();
    }
    if (height) {
      // Soft shoulders on the grooves read as cut depth rather than drawn lines.
      x.shadowColor = '#000';
      x.shadowBlur = 5;
    }
  }
  x.strokeStyle = glow ? '#fff' : height ? '#000' : '#3f3b30';
  x.lineCap = 'round';
  for (const [r, w] of [[236, 9], [178, 6], [110, 6]]) {
    x.lineWidth = w;
    x.beginPath();
    x.arc(256, 256, r, 0, Math.PI * 2);
    x.stroke();
  }
  x.lineWidth = 4;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r0 = i % 3 === 0 ? 184 : 204;
    x.beginPath();
    x.moveTo(256 + Math.cos(a) * r0, 256 + Math.sin(a) * r0);
    x.lineTo(256 + Math.cos(a) * 230, 256 + Math.sin(a) * 230);
    x.stroke();
  }
  // A triangle joining the three stone bearings.
  x.lineWidth = 5;
  x.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i / 3) * Math.PI * 2;
    x[i ? 'lineTo' : 'moveTo'](256 + Math.cos(a) * 176, 256 + Math.sin(a) * 176);
  }
  x.closePath();
  x.stroke();
  return asTexture(c);
}

function crackTexture(): THREE.Texture {
  const [c, x] = canvas(128, 128);
  x.fillStyle = '#c4bfb0';
  x.fillRect(0, 0, 128, 128);
  x.strokeStyle = '#4a463d';
  x.lineWidth = 3;
  x.lineJoin = 'round';
  x.beginPath();
  x.moveTo(60, 0);
  for (const [px, py] of [[52, 26], [70, 44], [58, 70], [74, 92], [62, 128]]) x.lineTo(px, py);
  x.moveTo(70, 44);
  x.lineTo(98, 52);
  x.moveTo(58, 70);
  x.lineTo(30, 84);
  x.stroke();
  return asTexture(c);
}


function fogTexture(): THREE.Texture {
  const [c, x] = canvas(256, 64);
  const g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,1)');
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 64);
  const rand = mulberry32(9);
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 26; i++) {
    x.fillStyle = `rgba(0,0,0,${0.1 + rand() * 0.2})`;
    x.beginPath();
    x.ellipse(rand() * 256, rand() * 50, 16 + rand() * 30, 5 + rand() * 9, 0, 0, Math.PI * 2);
    x.fill();
  }
  const t = asTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** A soft round glow, for far-off lights. */
function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Dashes round a ring, each brighter at its head, so the ring reads as light flowing when it turns. */
function dashRingTexture(innerRatio: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d')!;
  x.translate(256, 256);
  const mid = 256 * (1 + innerRatio) * 0.5;
  x.lineWidth = 256 * (1 - innerRatio) * 0.9;
  const dashes = 18;
  for (let i = 0; i < dashes; i++) {
    const a0 = (i / dashes) * Math.PI * 2;
    const span = ((Math.PI * 2) / dashes) * 0.78;
    for (let k = 0; k < 10; k++) {
      x.strokeStyle = `rgba(255,255,255,${0.25 + 0.75 * (k / 9)})`;
      x.beginPath();
      x.arc(0, 0, mid, a0 + (span * k) / 10, a0 + (span * (k + 1)) / 10 + 0.002);
      x.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Smooth 2D value noise in 0..1, for patchy ground and grass. */
function valueNoise(x: number, z: number): number {
  const hash = (i: number, j: number) => {
    const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz) + (hash(ix + 1, iz) - hash(ix, iz)) * fx;
  const b = hash(ix, iz + 1) + (hash(ix + 1, iz + 1) - hash(ix, iz + 1)) * fx;
  return a + (b - a) * fz;
}

let mottleCanvas: HTMLCanvasElement | null = null;

/**
 * Mottled ground, drawn pale so the material's colour tints it: uneven tone, darker damp blotches,
 * grit and small stones. Each caller gets its own texture object (own repeat) over one shared image.
 */
function mottleTexture(): THREE.Texture {
  if (!mottleCanvas) {
    const [c, x] = canvas(512, 512);
    const rand = mulberry32(57);
    x.fillStyle = '#e6e0d2';
    x.fillRect(0, 0, 512, 512);
    const blot = (colour: string, n: number, rMin: number, rMax: number) => {
      for (let i = 0; i < n; i++) {
        const px = rand() * 512;
        const py = rand() * 512;
        const rx = rMin + rand() * (rMax - rMin);
        const ry = rx * (0.5 + rand() * 0.6);
        // drawn again shifted by the tile size so the texture wraps without a seam
        for (const [ox, oy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) {
          const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, rx);
          g.addColorStop(0, colour);
          g.addColorStop(1, colour.replace(/[\d.]+\)$/, '0)'));
          x.fillStyle = g;
          x.beginPath();
          x.ellipse(px + ox, py + oy, rx, ry, rand() * 3, 0, Math.PI * 2);
          x.fill();
        }
      }
    };
    blot('rgba(255,250,235,0.5)', 26, 30, 90);
    blot('rgba(150,135,110,0.45)', 30, 30, 100);
    blot('rgba(70,62,50,0.24)', 7, 30, 80); // damp patches
    for (let i = 0; i < 9000; i++) {
      const v = 150 + rand() * 105;
      x.fillStyle = `rgba(${v},${v - 8},${v - 22},${0.25 + rand() * 0.3})`;
      x.fillRect(rand() * 512, rand() * 512, 1 + rand() * 2, 1 + rand() * 2);
    }
    for (let i = 0; i < 130; i++) {
      const px = rand() * 512;
      const py = rand() * 512;
      const r = 2 + rand() * 5;
      const v = 120 + rand() * 90;
      x.fillStyle = `rgb(${v},${v - 5},${v - 14})`;
      x.beginPath();
      x.ellipse(px, py, r, r * (0.6 + rand() * 0.3), rand() * 3, 0, Math.PI * 2);
      x.fill();
      x.fillStyle = 'rgba(40,34,26,0.35)';
      x.beginPath();
      x.ellipse(px + r * 0.25, py + r * 0.35, r, r * 0.5, 0, 0, Math.PI);
      x.fill();
    }
    mottleCanvas = c;
  }
  const t = new THREE.CanvasTexture(mottleCanvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Alpha for a round patch of ground: solid in the middle, a ragged, fading rim. */
function patchEdgeTexture(): THREE.Texture {
  const [c, x] = canvas(256, 256);
  const img = x.createImageData(256, 256);
  for (let py = 0; py < 256; py++) {
    for (let px = 0; px < 256; px++) {
      const dx = (px - 127.5) / 127.5;
      const dy = (py - 127.5) / 127.5;
      const d = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx);
      const rim = 0.78 + 0.06 * Math.sin(a * 5 + 0.7) + 0.045 * Math.sin(a * 11 + 2.1) + 0.03 * Math.sin(a * 23 + 4);
      const grit = Math.abs((Math.sin(px * 12.9898 + py * 78.233) * 43758.5453) % 1);
      let k = Math.min(1, Math.max(0, (rim - d) / 0.16 + 0.5));
      k = k * k * (3 - 2 * k);
      if (k > 0.02 && k < 0.98) k = Math.min(1, Math.max(0, k + grit * 0.3 - 0.15));
      const i = (py * 256 + px) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = k * 255;
      img.data[i + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

/** Plain weathered stone, for the rune circle's rim. */
function stoneTexture(): THREE.Texture {
  const [c, x] = canvas(256, 256);
  const rand = mulberry32(33);
  x.fillStyle = '#a39d8d';
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = 110 + rand() * 90;
    x.fillStyle = `rgba(${v},${v - 5},${v - 16},0.4)`;
    x.fillRect(rand() * 256, rand() * 256, 1 + rand() * 3, 1 + rand() * 3);
  }
  x.strokeStyle = 'rgba(40,36,30,0.6)';
  x.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rand() * 0.1;
    x.beginPath();
    x.moveTo(128 + Math.cos(a) * 20, 128 + Math.sin(a) * 20);
    x.lineTo(128 + Math.cos(a) * 190, 128 + Math.sin(a) * 190);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

import { CANYON, TERRAIN } from './data';
import { CANYON_LAKE } from './canyonLakeMask';

/**
 * Where the big lake runs up into the canyon mountain (CANYON): the mountain stands sunk so its valley floor and the
 * feet of its ridges are under the lake's surface, and the lake fills them, as if it were fed by the snow water off
 * the mountain. Which ground that is was read off the mountain once (tools/glb/canyon_lake.py, into
 * canyonLakeMask.ts, in the mountain's own units); here it is turned into the world: how far any point is outside
 * that water, so the ground can be dug out under it and the lake's sheet can reach over it.
 */

/** The lake's surface. */
const LEVEL = TERRAIN.bedHeight + TERRAIN.waterDepth;

/** The mountain's frame: its turn about the vertical, and where its own origin stands. */
export function canyonFrame(): { turn: number; x: number; y: number; z: number } {
  const C = CANYON;
  // its own +z runs down its middle valley to the mouth: turned so that it points at what it faces
  const turn = Math.atan2(C.faces.x - C.at.x, C.faces.z - C.at.z);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const mx = C.mouth.x * C.scale;
  const mz = C.mouth.z * C.scale;
  // (its own x, z turned by `turn`: x cos + z sin, -x sin + z cos); its plain sunk `flood` under the lake
  return { turn, x: C.at.x - (mx * c + mz * s), y: LEVEL - (C.flood + C.plainAt) * C.scale, z: C.at.z - (-mx * s + mz * c) };
}

const M = CANYON_LAKE;
if (M.flood !== CANYON.flood) {
  console.warn(`[scene] the canyon's lake was traced for flood ${M.flood} but CANYON.flood is ${CANYON.flood}: run tools/glb/canyon_lake.py again.`);
}

/**
 * Distance outside the water, in squares (negative inside), from two sweeps over the grid (8 neighbours, straight
 * steps 1 and slanting steps √2). Only so far out is wanted (the bank and a little more).
 */
const FAR = 48;
const field = ((): Float32Array => {
  const { nx, nz } = M;
  const wet = new Uint8Array(nx * nz);
  M.rows.forEach((runs, j) => {
    for (let k = 0; k < runs.length; k += 2) for (let i = runs[k]; i < runs[k] + runs[k + 1]; i++) wet[j * nx + i] = 1;
  });
  const sweep = (inside: boolean): Float32Array => {
    // distance to the nearest square of the other kind (the grid's border counts as dry)
    const d = new Float32Array(nx * nz);
    for (let k = 0; k < d.length; k++) d[k] = (wet[k] === 1) === inside ? FAR : 0;
    if (inside) {
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) d[j * nx + i] = Math.min(d[j * nx + i], 1);
    }
    const D2 = Math.SQRT2;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        let v = d[j * nx + i];
        if (i > 0) v = Math.min(v, d[j * nx + i - 1] + 1);
        if (j > 0) {
          v = Math.min(v, d[(j - 1) * nx + i] + 1);
          if (i > 0) v = Math.min(v, d[(j - 1) * nx + i - 1] + D2);
          if (i < nx - 1) v = Math.min(v, d[(j - 1) * nx + i + 1] + D2);
        }
        d[j * nx + i] = v;
      }
    }
    for (let j = nz - 1; j >= 0; j--) {
      for (let i = nx - 1; i >= 0; i--) {
        let v = d[j * nx + i];
        if (i < nx - 1) v = Math.min(v, d[j * nx + i + 1] + 1);
        if (j < nz - 1) {
          v = Math.min(v, d[(j + 1) * nx + i] + 1);
          if (i < nx - 1) v = Math.min(v, d[(j + 1) * nx + i + 1] + D2);
          if (i > 0) v = Math.min(v, d[(j + 1) * nx + i - 1] + D2);
        }
        d[j * nx + i] = v;
      }
    }
    return d;
  };
  const outside = sweep(false);
  const inside = sweep(true);
  const out = new Float32Array(nx * nz);
  // (the edge between a wet square and a dry one is half a square from each)
  for (let k = 0; k < out.length; k++) out[k] = wet[k] ? 0.5 - inside[k] : outside[k] - 0.5;
  return out;
})();

const frame = canyonFrame();
const COS = Math.cos(frame.turn);
const SIN = Math.sin(frame.turn);
/** Metres to one square. */
const SQUARE = M.cell * CANYON.scale;

/**
 * How far (x, z) is outside the water that runs up into the canyon mountain, in metres, negative in it. Far from it
 * (off its grid) it is simply far.
 */
export function canyonLakeOut(x: number, z: number): number {
  const dx = x - frame.x;
  const dz = z - frame.z;
  // into the mountain's own units, then squares of the grid
  const gx = ((dx * COS - dz * SIN) / CANYON.scale - M.x0) / M.cell - 0.5;
  const gz = ((dx * SIN + dz * COS) / CANYON.scale - M.z0) / M.cell - 0.5;
  if (gx < 0 || gz < 0 || gx > M.nx - 1 || gz > M.nz - 1) return FAR * SQUARE;
  const i = Math.min(M.nx - 2, Math.floor(gx));
  const j = Math.min(M.nz - 2, Math.floor(gz));
  const u = gx - i;
  const v = gz - j;
  const f = field;
  const n = M.nx;
  const a = f[j * n + i] + (f[j * n + i + 1] - f[j * n + i]) * u;
  const b = f[(j + 1) * n + i] + (f[(j + 1) * n + i + 1] - f[(j + 1) * n + i]) * u;
  return (a + (b - a) * v) * SQUARE;
}

/**
 * The wedge round the map's middle that the canyon's water (and `margin` metres more) lies in: bearings as
 * atan2(-z, x) (the way three.js's ring geometry goes round, laid flat), from `from` to `to`; and how far out it reaches.
 */
export function canyonLakeWedge(margin: number): { from: number; to: number; reach: number } {
  let from = Infinity;
  let to = -Infinity;
  let reach = 0;
  M.rows.forEach((runs, j) => {
    for (let k = 0; k < runs.length; k += 2) {
      for (const i of [runs[k], runs[k] + runs[k + 1] - 1]) {
        const mx = (M.x0 + (i + 0.5) * M.cell) * CANYON.scale;
        const mz = (M.z0 + (j + 0.5) * M.cell) * CANYON.scale;
        const x = frame.x + mx * COS + mz * SIN;
        const z = frame.z - mx * SIN + mz * COS;
        const r = Math.hypot(x, z);
        const a = Math.atan2(-z, x);
        const pad = Math.atan2(margin, r);
        from = Math.min(from, a - pad);
        to = Math.max(to, a + pad);
        reach = Math.max(reach, r + margin);
      }
    }
  });
  return { from, to, reach };
}

/**
 * For the lake's sheet: on each of `bins` bearings round (cx, cz) (0 east, then toward +z), how far out the canyon's
 * water reaches (0 where it does not), so the sheet can be cut to cover it.
 */
export function canyonLakeReach(cx: number, cz: number, bins: number): number[] {
  const reach = new Array<number>(bins).fill(0);
  M.rows.forEach((runs, j) => {
    for (let k = 0; k < runs.length; k += 2) {
      for (let i = runs[k]; i < runs[k] + runs[k + 1]; i++) {
        const mx = (M.x0 + (i + 0.5) * M.cell) * CANYON.scale;
        const mz = (M.z0 + (j + 0.5) * M.cell) * CANYON.scale;
        const x = frame.x + mx * COS + mz * SIN;
        const z = frame.z - mx * SIN + mz * COS;
        const a = Math.atan2(z - cz, x - cx);
        const b = ((Math.round((a / (Math.PI * 2)) * bins) % bins) + bins) % bins;
        reach[b] = Math.max(reach[b], Math.hypot(x - cx, z - cz));
      }
    }
  });
  return reach;
}

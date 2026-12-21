import * as THREE from 'three';
import { CANOPY, type CanopySpec } from './data';
import { seeThrough } from './sceneUtil';

/**
 * Chapter 1's broadleaf trees, grown in tiers (CANOPY in data.ts).
 *
 * A crown here is never one mass. The trunk runs up as a leader; at each tier a few limbs reach out from it, and at
 * each limb's end (and once or twice along it) sits a pad of leaves: a few loose bunches of sprigs, flattened, with
 * air between the bunches, between the pads of a tier and between one tier and the next. Each sprig is a card cut
 * from a picture of a twig with separate, pointed, toothed leaves (`leafAtlas`), turned its own way, its own size and
 * its own shade. It is lit from its own face, from both sides (`canopyMaterial`): the side to the sun bright, its
 * back dark, and from behind the sun shines through it. Inner and lower sprigs are painted darker than the outer
 * and upper ones, the way light falls into a real crown.
 */

export interface GrownTree {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  /** Radius of the crown and of the bole at the ground, and the tree's height, in the model's metres. */
  crown: number;
  girth: number;
  height: number;
}

const TAU = Math.PI * 2;
const V3 = THREE.Vector3;

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ wood

interface WoodBuffers {
  pos: number[];
  nor: number[];
  uv: number[];
  idx: number[];
}

/** A tube along `curve`, `r0` thick at its start and `r1` at its end; a bole (`root`) spreads into its roots. */
function tube(w: WoodBuffers, curve: THREE.Curve<THREE.Vector3>, rows: number, sides: number, r0: number, r1: number, phase: number, root = false): void {
  const frames = curve.computeFrenetFrames(rows, false);
  const along = curve.getLength();
  const first = w.pos.length / 3;
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    const p = curve.getPointAt(t);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * TAU;
      let r = r0 + (r1 - r0) * t;
      if (root) r *= 1 + 0.95 * Math.exp((-t * along) / 0.55) * (0.6 + 0.4 * Math.sin(a * 5 + phase)) + 0.06 * Math.sin(a * 3 + t * 7 + phase);
      const n = frames.normals[j].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[j], Math.sin(a));
      w.pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      w.nor.push(n.x, n.y, n.z);
      // round the limb, and metres along it: the bark photograph's uv
      w.uv.push((i / sides) * 2, t * along * 0.4);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < sides; i++) {
      const a = first + j * (sides + 1) + i;
      const b = a + sides + 1;
      w.idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
}

// ------------------------------------------------------------------ leaves

interface Pad {
  c: THREE.Vector3;
  r: number;
  /** 0 for the lowest tier, 1 for the top: lower tiers stand in the shade of the ones above. */
  tier: number;
}

const ATLAS = { cols: 4, rows: 2 };

/** Grows one tree standing at the origin, from its spec. */
export function growCanopy(spec: CanopySpec, deep: number, lit: number): GrownTree {
  const rand = mulberry(spec.seed);
  const between = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const H = spec.height;
  const T = spec.trunk;
  const crownH = H - T;
  const wood: WoodBuffers = { pos: [], nor: [], uv: [], idx: [] };

  // ---- the trunk, leaning a little and never straight, running up as a leader into the crown
  const leanA = rand() * TAU;
  const leanX = Math.cos(leanA) * spec.lean * H;
  const leanZ = Math.sin(leanA) * spec.lean * H;
  const topY = H * spec.leader;
  const wob = () => (rand() - 0.5) * spec.girth * 0.9;
  const trunk = new THREE.CatmullRomCurve3([
    new V3(0, -0.6, 0),
    new V3(leanX * 0.15 + wob(), topY * 0.3, leanZ * 0.15 + wob()),
    new V3(leanX * 0.55 + wob(), topY * 0.65, leanZ * 0.55 + wob()),
    new V3(leanX, topY, leanZ),
  ]);
  tube(wood, trunk, 16, 12, spec.girth, spec.girth * 0.16, rand() * TAU, true);
  /** Where on the trunk a limb leaves it, for a height `y`. */
  const trunkAt = (y: number) => trunk.getPointAt(THREE.MathUtils.clamp((y + 0.6) / (topY + 0.6), 0, 1));

  // ---- tiers of limbs, each ending in pads of leaves
  const pads: Pad[] = [];
  const full = rand() * TAU;
  const n = spec.profile.length;
  const spacing = (crownH * 0.8) / Math.max(1, n - 1);
  let crown = 0;
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0.5 : i / (n - 1);
    const y = T + crownH * 0.12 + i * spacing + (rand() - 0.5) * spacing * 0.15;
    const R = spec.radius * spec.profile[i] * between(0.9, 1.1);
    const top = i === n - 1;
    const k = Math.max(2, Math.round(between(spec.limbs[0], spec.limbs[1])) - (top ? 2 : 0));
    // each tier turned against the one below, so the gaps of one are not under the gaps of the next
    const a0 = i * 2.39996 + rand() * TAU;
    for (let j = 0; j < k; j++) {
      const a = a0 + ((j + 0.5 + (rand() - 0.5) * 0.55) / k) * TAU;
      const reach = R * between(0.68, 1.02) * (1 + spec.asym * Math.cos(a - full));
      const from = trunkAt(Math.min(y - spacing * between(0.3, 0.6), topY - 0.2));
      const end = new V3(from.x + Math.cos(a) * reach, y + (rand() - 0.5) * spacing * 0.2, from.z + Math.sin(a) * reach);
      const mid = from.clone().lerp(end, 0.5).add(new V3((rand() - 0.5) * reach * 0.15, reach * 0.1, (rand() - 0.5) * reach * 0.15));
      const limb = new THREE.CatmullRomCurve3([from, from.clone().lerp(mid, 0.5).add(new V3(0, reach * 0.06, 0)), mid, end]);
      tube(wood, limb, 7, 7, spec.girth * between(0.3, 0.4) * (1 - 0.45 * f), spec.girth * 0.05, rand() * TAU);
      const pr = spec.pad * between(0.8, 1.25) * (1 - 0.25 * f);
      pads.push({ c: end, r: pr, tier: f });
      crown = Math.max(crown, Math.hypot(end.x, end.z) + pr);
      // one or two smaller pads along the limb, on twigs off it
      const more = rand() < 0.7 ? 1 : 2;
      for (let m = 0; m < more; m++) {
        const at = limb.getPointAt(between(0.45, 0.75));
        const side = new V3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar((rand() < 0.5 ? -1 : 1) * pr * between(0.5, 0.9));
        const c = at.clone().add(side).add(new V3(0, between(0.1, 0.35) * pr, 0));
        tube(wood, new THREE.CatmullRomCurve3([at, at.clone().lerp(c, 0.5).add(new V3(0, 0.08, 0)), c]), 3, 5, spec.girth * 0.08, spec.girth * 0.025, 0);
        pads.push({ c, r: pr * between(0.5, 0.7), tier: f });
      }
    }
  }
  // the leader's own tuft at the top
  const crest = trunk.getPointAt(1);
  pads.push({ c: crest.clone().add(new V3(0, spec.pad * 0.25, 0)), r: spec.pad * 0.8, tier: 1 });

  // ---- sprigs: loose bunches in each pad, every one turned, sized and shaded its own way
  const lp: number[] = [];
  const ln: number[] = [];
  const luv: number[] = [];
  const lc: number[] = [];
  const li: number[] = [];
  const cDeep = new THREE.Color(deep);
  const cLit = new THREE.Color(lit);
  const warm = new THREE.Color(1.07, 1.03, 0.78);
  const cool = new THREE.Color(0.88, 1.0, 1.02);
  const col = new THREE.Color();
  const up = new V3(0, 1, 0);
  const p = new V3();
  const out = new V3();
  const nrm = new V3();
  const stem = new V3();
  const side = new V3();
  const light = new V3();
  const rv = () => new V3(rand() - 0.5, rand() - 0.5, rand() - 0.5);
  const cellW = 1 / ATLAS.cols;
  const cellH = 1 / ATLAS.rows;
  const inset = 0.004;
  for (const pad of pads) {
    const bunches = 3 + Math.floor(rand() * 3);
    const cards = Math.max(4, Math.round(spec.cards * (pad.r / spec.pad) ** 2));
    for (let b = 0; b < bunches; b++) {
      // a bunch somewhere in the pad, not at its middle: the pad's edge is ragged and has holes
      const ba = rand() * TAU;
      const bd = pad.r * Math.sqrt(rand()) * 0.62;
      const bc = new V3(pad.c.x + Math.cos(ba) * bd, pad.c.y + (rand() - 0.5) * pad.r * spec.flat * 0.8, pad.c.z + Math.sin(ba) * bd);
      const br = pad.r * between(0.42, 0.66);
      const count = Math.max(2, Math.round((cards / bunches) * between(0.75, 1.25)));
      for (let k = 0; k < count; k++) {
        // a point in the bunch, more of them toward its outside
        const d = rv().normalize();
        const s = Math.pow(rand(), 0.45);
        p.set(bc.x + d.x * br * s, bc.y + d.y * br * spec.flat * 1.4 * s, bc.z + d.z * br * s);
        // which way is out of the crown here: away from the pad's middle and from the trunk, and up
        out.set(p.x - pad.c.x, (p.y - pad.c.y) * 1.6, p.z - pad.c.z).addScaledVector(new V3(pad.c.x, 0, pad.c.z).normalize(), pad.r * 0.6).normalize();
        // the sprig's face: mostly up and out to the light, every one tipped its own way; hanging ones turn out
        nrm.copy(up).multiplyScalar(0.7 * (1 - spec.droop * 0.6)).addScaledVector(out, 0.55 + spec.droop * 0.3).add(rv().multiplyScalar(1.1)).normalize();
        // the twig's line: out from the crown, up a little, or hanging down
        stem.set(out.x, 0.35 - spec.droop * 1.1, out.z).add(rv().multiplyScalar(0.9));
        stem.addScaledVector(nrm, -stem.dot(nrm));
        if (stem.lengthSq() < 1e-4) stem.set(1, 0, 0).cross(nrm);
        stem.normalize();
        side.crossVectors(stem, nrm).normalize();
        const size = spec.card * between(0.6, 1.4);
        // the twig's foot sits at the point; the card runs out from there
        const cx = p.x + stem.x * size * 0.4;
        const cy = p.y + stem.y * size * 0.4;
        const cz = p.z + stem.z * size * 0.4;
        // lit as its own face, turned a little toward the pad's outside so a pad still has a lit and a shaded side
        light.copy(nrm).multiplyScalar(0.6).addScaledVector(out, 0.5).normalize();
        // painted: the inside and underside of a pad and the lower tiers darker, every sprig its own tone and hue
        const edge = THREE.MathUtils.clamp(Math.hypot(p.x - pad.c.x, p.z - pad.c.z) / pad.r, 0, 1);
        const rise = THREE.MathUtils.clamp((p.y - pad.c.y) / (pad.r * spec.flat * 1.4) * 0.5 + 0.5, 0, 1);
        const open = THREE.MathUtils.clamp(0.12 + 0.5 * edge + 0.38 * rise, 0, 1) * (0.62 + 0.38 * pad.tier);
        const tone = between(0.8, 1.15);
        col.copy(cDeep).lerp(cLit, THREE.MathUtils.clamp(open * tone, 0, 1));
        const hue = rand();
        if (hue < 0.3) col.multiply(warm);
        else if (hue > 0.75) col.multiply(cool);
        col.multiplyScalar(between(0.9, 1.08));
        const cell = Math.floor(rand() * ATLAS.cols);
        const u0 = cell * cellW + inset;
        const u1 = (cell + 1) * cellW - inset;
        const vTop = spec.leaf * cellH + inset;
        const vFoot = (spec.leaf + 1) * cellH - inset;
        const mirror = rand() < 0.5;
        const first = lp.length / 3;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          lp.push(cx + (side.x * sx + stem.x * sy) * size * 0.5, cy + (side.y * sx + stem.y * sy) * size * 0.5, cz + (side.z * sx + stem.z * sy) * size * 0.5);
          ln.push(light.x, light.y, light.z);
          const fu = (sx + 1) / 2;
          luv.push(mirror ? u1 - fu * (u1 - u0) : u0 + fu * (u1 - u0), sy < 0 ? vFoot : vTop);
          lc.push(col.r, col.g, col.b);
        }
        li.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
    }
  }

  const woodGeo = new THREE.BufferGeometry();
  woodGeo.setAttribute('position', new THREE.Float32BufferAttribute(wood.pos, 3));
  woodGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wood.nor, 3));
  woodGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wood.uv, 2));
  woodGeo.setIndex(wood.idx);
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(ln, 3));
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(luv, 2));
  leaves.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
  leaves.setIndex(li);
  leaves.computeBoundingSphere();
  return { wood: woodGeo, leaves, crown, girth: spec.girth, height: H };
}

// ------------------------------------------------------------------ the leaf picture

let atlas: THREE.Texture | null = null;

/**
 * Sprigs of leaves, painted in code: a row of four broad-leaved twigs (oak and the like: longer leaves, wavy-lobed
 * and toothed) over a row of four birch twigs (small, pointed, double-toothed leaves on a drooping stem). Every leaf
 * is drawn on its own, with air round it, a pointed tip, teeth along its edge, a lighter midrib and its own shade.
 * Light greys with a tint: the green comes from the sprig's colour.
 */
export function leafAtlas(): THREE.Texture {
  if (atlas) return atlas;
  const cell = 256;
  const W = cell * ATLAS.cols;
  const Hh = cell * ATLAS.rows;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = Hh;
  const g = canvas.getContext('2d')!;
  const rand = mulberry(9157);
  const between = (lo: number, hi: number) => lo + (hi - lo) * rand();

  /** One leaf from (x, y), pointing `angle`, `len` long: its outline toothed, its tip pointed. */
  const leaf = (x: number, y: number, angle: number, len: number, broad: boolean) => {
    const wid = len * (broad ? between(0.3, 0.38) : between(0.36, 0.46));
    const teeth = broad ? 7 + Math.floor(rand() * 3) : 6 + Math.floor(rand() * 3);
    const lobes = broad ? 3 + Math.floor(rand() * 2) : 0;
    const L = between(0.74, 1.04);
    const tint = rand();
    const [tr, tg, tb] = tint < 0.33 ? [1.05, 1.03, 0.8] : tint > 0.72 ? [0.9, 1.0, 1.0] : [1, 1, 0.94];
    const rgb = (k: number) => `rgb(${Math.min(255, Math.round(236 * L * tr * k))},${Math.min(255, Math.round(246 * L * tg * k))},${Math.min(255, Math.round(218 * L * tb * k))})`;
    // the outline: half-width along the leaf, widest a little below the middle, coming to a point
    const half = (s: number) => {
      let w = Math.pow(Math.sin(Math.PI * Math.pow(s, 0.85)), 0.85) * (1 - Math.pow(s, 6) * 0.2);
      if (lobes) w *= 0.7 + 0.3 * Math.abs(Math.sin(s * Math.PI * lobes + 0.4));
      return w * wid;
    };
    const steps = teeth * 2;
    const edge = (sideSign: number) => {
      const pts: [number, number][] = [];
      for (let k = 0; k <= steps; k++) {
        const s = k / steps;
        // every other point stands out as a tooth leaning toward the tip
        const tooth = k % 2 === 1 && s < 0.95 ? 1 + (broad ? 0.14 : 0.2) : 0.9;
        pts.push([s * len + (k % 2 === 1 ? len * 0.012 : 0), sideSign * half(s) * tooth]);
      }
      return pts;
    };
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    // the leaf stalk
    g.strokeStyle = 'rgba(150,140,96,1)';
    g.lineWidth = broad ? 2.2 : 1.6;
    g.beginPath();
    g.moveTo(-len * 0.1, 0);
    g.lineTo(0, 0);
    g.stroke();
    const grad = g.createLinearGradient(0, 0, len, 0);
    grad.addColorStop(0, rgb(0.84));
    grad.addColorStop(0.6, rgb(1));
    grad.addColorStop(1, rgb(1.06));
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(0, 0);
    for (const [px, py] of edge(-1)) g.lineTo(px, py);
    g.lineTo(len * 1.04, 0);
    for (const [px, py] of edge(1).reverse()) g.lineTo(px, py);
    g.closePath();
    g.fill();
    // midrib and a few side veins, lighter than the blade
    g.strokeStyle = 'rgba(255,252,220,0.5)';
    g.lineWidth = broad ? 1.6 : 1.1;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(len * 0.92, 0);
    g.stroke();
    g.strokeStyle = 'rgba(255,252,220,0.22)';
    g.lineWidth = 0.9;
    for (let v = 1; v <= (broad ? 5 : 4); v++) {
      const s = v / ((broad ? 5 : 4) + 1);
      for (const sg of [-1, 1]) {
        g.beginPath();
        g.moveTo(s * len, 0);
        g.lineTo(s * len + len * 0.12, sg * half(s + 0.08) * 0.8);
        g.stroke();
      }
    }
    g.restore();
  };

  for (let row = 0; row < ATLAS.rows; row++) {
    const broad = row === 0;
    for (let colN = 0; colN < ATLAS.cols; colN++) {
      const ox = colN * cell;
      const oy = row * cell;
      const margin = 5;
      /** A leaf no longer than will keep its tip (and most of its width) inside the cell. */
      const fit = (x: number, y: number, angle: number, len: number) => {
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        const pad = margin + len * 0.16;
        let room = Infinity;
        if (dx > 1e-3) room = Math.min(room, (ox + cell - pad - x) / dx);
        if (dx < -1e-3) room = Math.min(room, (ox + pad - x) / dx);
        if (dy > 1e-3) room = Math.min(room, (oy + cell - pad - y) / dy);
        if (dy < -1e-3) room = Math.min(room, (oy + pad - y) / dy);
        return Math.min(len, room * 0.96);
      };
      // a twig from the foot of the cell up toward its top, and two side twigs off it, left and right
      type Twig = { x0: number; y0: number; x1: number; y1: number; x2: number; y2: number };
      const main: Twig = {
        x0: ox + cell * 0.5 + between(-10, 10),
        y0: oy + cell - 4,
        x1: ox + cell * (0.5 + between(-0.18, 0.18)),
        y1: oy + cell * 0.55,
        x2: ox + cell * between(0.4, 0.6),
        y2: oy + cell * between(0.24, 0.3),
      };
      const at = (w: Twig, t: number): [number, number] => [(1 - t) ** 2 * w.x0 + 2 * (1 - t) * t * w.x1 + t * t * w.x2, (1 - t) ** 2 * w.y0 + 2 * (1 - t) * t * w.y1 + t * t * w.y2];
      const dir = (w: Twig, t: number) => {
        const [ax, ay] = at(w, Math.max(0, t - 0.01));
        const [bx, by] = at(w, Math.min(1, t + 0.01));
        return Math.atan2(by - ay, bx - ax);
      };
      const twigs: Twig[] = [main];
      for (const [t, sideSign] of [[between(0.3, 0.42), -1], [between(0.5, 0.64), 1]] as const) {
        const [bx, by] = at(main, t);
        const ex = ox + cell * (0.5 + sideSign * between(0.26, 0.32));
        const ey = by - cell * between(0.16, 0.3);
        twigs.push({ x0: bx, y0: by, x1: (bx + ex) / 2 + sideSign * 6, y1: (by + ey) / 2 + 8, x2: ex, y2: ey });
      }
      g.strokeStyle = 'rgba(140,124,92,1)';
      twigs.forEach((w, i) => {
        g.lineWidth = (broad ? 3.2 : 2.2) * (i === 0 ? 1 : 0.7);
        g.beginPath();
        g.moveTo(w.x0, w.y0);
        g.quadraticCurveTo(w.x1, w.y1, w.x2, w.y2);
        g.stroke();
      });
      twigs.forEach((w, i) => {
        const count = (broad ? 4 + Math.floor(rand() * 2) : 6 + Math.floor(rand() * 3)) - (i === 0 ? 0 : 1);
        for (let k = 0; k < count; k++) {
          const t = (i === 0 ? 0.16 : 0.28) + (1 - (i === 0 ? 0.16 : 0.28)) * (k / (count - 1)) + between(-0.03, 0.03);
          const [lx, ly] = at(w, Math.min(1, t));
          const last = k === count - 1;
          // leaves leave the twig to alternate sides, the last one on along its tip
          const angle = dir(w, Math.min(1, t)) + (last ? between(-0.15, 0.15) : (k % 2 === 0 ? 1 : -1) * between(0.55, 1.05));
          const len = (broad ? between(54, 80) : between(32, 48)) * (0.8 + 0.3 * t);
          leaf(lx, ly, angle, fit(lx, ly, angle, len), broad);
        }
      });
    }
  }

  // The picture as data, so the clear pixels can carry the leaves' colour (a canvas would make them black, and the
  // leaves' edges would darken as the picture shrinks with distance).
  const img = g.getImageData(0, 0, W, Hh);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) {
      d[i] = 200;
      d[i + 1] = 212;
      d[i + 2] = 180;
    }
  }
  const tex = new THREE.DataTexture(new Uint8Array(d.buffer.slice(0)), W, Hh, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  atlas = tex;
  return tex;
}

let leafMat: THREE.MeshStandardMaterial | null = null;

/**
 * The sprigs' material: the leaf picture cut out, coloured by each sprig's own colour, drawn from both sides. A
 * sprig's back is lit as its back (dark unless light reaches it); where the sun is behind a leaf, light comes
 * through it, the more so looking toward the sun, and only where the leaf is not in another's shadow. Far off the
 * cut-out eases, so leaves do not thin away as the picture blurs.
 */
export function canopyMaterial(): THREE.MeshStandardMaterial {
  if (leafMat) return leafMat;
  const mat = seeThrough(
    new THREE.MeshStandardMaterial({ map: leafAtlas(), vertexColors: true, alphaTest: CANOPY.cut[0], side: THREE.DoubleSide, roughness: 0.74, metalness: 0 }),
  );
  const theirs = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    theirs.call(mat, shader, renderer);
    shader.uniforms.uLeafThrough = { value: CANOPY.through };
    shader.uniforms.uLeafCut = { value: new THREE.Vector4(CANOPY.cut[0], CANOPY.cut[1], CANOPY.cutFar[0], CANOPY.cutFar[1]) };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLeafThrough;\nuniform vec4 uLeafCut;')
      .replace(
        '#include <lights_physical_pars_fragment>',
        `#include <lights_physical_pars_fragment>
        // the sun through a leaf: on its shaded side, the more so looking toward the sun (shadowed light gives none)
        void RE_Direct_Leaf( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
          RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
          float back = saturate( dot( -geometryNormal, directLight.direction ) );
          float toward = pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 3.0 );
          reflectedLight.directDiffuse += material.diffuseColor * directLight.color * back * ( 0.35 + 0.9 * toward ) * uLeafThrough;
        }
        #undef RE_Direct
        #define RE_Direct RE_Direct_Leaf`,
      )
      .replace('#include <alphatest_fragment>', 'if ( diffuseColor.a < mix( uLeafCut.x, uLeafCut.y, smoothstep( uLeafCut.z, uLeafCut.w, vSeeZ ) ) ) discard;');
  };
  leafMat = mat;
  return mat;
}

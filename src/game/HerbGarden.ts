import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { CHAPTER1, GROUND, HERB_GARDEN, YARD } from './data';
import { mulberry32, seeThrough } from './sceneUtil';
import { loadStones, stoneMeshes } from './Stones';
import type { FlowerPatch } from './Butterflies';

/**
 * The herb garden in the courtyard (HERB_GARDEN): the two wooden planters set out in rows, every bed planted with
 * one herb, edged with stones.
 *
 * The beds' places come from the settings alone (a seeded lot), so the ground, the grass and the walls know where
 * they are before any model has loaded. The herbs are made here: leaves, sprigs, flower spikes and flower heads
 * painted on one picture (herbAtlas), put together into clumps card by card, every clump its own, all of them one
 * mesh. They sway in the grass's wind, each leaf trembling a little on its own, and part round Meshy as she walks
 * between the beds.
 */

export type BoxKind = 'square' | 'long';
export type HerbId = keyof typeof HERB_GARDEN.herbs;

export interface Bed {
  kind: BoxKind;
  /** Its middle on the ground (world), and its turn about the vertical (as a yard model's). */
  x: number;
  z: number;
  turn: number;
  /** Half its width (along its own x) and depth (its own z) outside, metres. */
  hw: number;
  hd: number;
  herb: HerbId;
  /** A trough of two flowers: its middle clump is this one. */
  second?: HerbId;
}

interface Layout {
  beds: Bed[];
  /**
   * The ground the beds stand on (world); where the walkways between the rows come out on the east side (their z),
   * and where one crosses the first row to the north side (its x; null when none does).
   */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  northOpening: number | null;
  eastOpenings: number[];
}

const UP = new THREE.Vector3(0, 1, 0);

/** The garden's middle (world): HERB_GARDEN.at from the fountain, which stands in the court's middle. */
function middle(): [number, number] {
  return [CHAPTER1.cabin.x + HERB_GARDEN.at[0], CHAPTER1.cabin.z - YARD.court.north + HERB_GARDEN.at[1]];
}

let layout: Layout | null = null;

/**
 * Where the beds stand. Rows run east to west with a walkway between each two; along a row the beds stand in pairs
 * close together, or apart where a walkway crosses. Each herb is drawn by lot, never the same as a bed beside it.
 */
export function gardenLayout(): Layout {
  if (layout) return layout;
  const G = HERB_GARDEN;
  const L = G.layout;
  const rand = mulberry32(L.seed);
  const [cx, cz] = middle();
  const [W] = G.size;
  const half = (kind: BoxKind): [number, number] => [G.boxes[kind].half[0] * G.scale, G.boxes[kind].half[1] * G.scale];
  type Item = { kind: BoxKind; x: number; hw: number; hd: number; gapBefore: number };
  const rows: { items: Item[]; depth: number }[] = [];
  for (let r = 0; r < L.rows; r++) {
    const items: Item[] = [];
    let cursor = -W / 2;
    for (let tries = 0; tries < 16; tries++) {
      let kind: BoxKind = rand() < L.longShare ? 'long' : 'square';
      const gap = items.length ? (rand() < L.crossShare ? L.cross : L.pair) : 0;
      // (a trough that will not fit may still leave room for a box)
      if (cursor + gap + 2 * half(kind)[0] > W / 2) kind = 'square';
      const [hw, hd] = half(kind);
      if (cursor + gap + 2 * hw > W / 2) break;
      items.push({ kind, x: cursor + gap + hw, hw, hd, gapBefore: gap });
      cursor += gap + 2 * hw;
    }
    // the row stands in the middle, give or take some of what is left over
    const spare = W / 2 - cursor;
    const shift = spare / 2 + (rand() - 0.5) * spare * 0.6;
    for (const it of items) it.x += shift;
    rows.push({ items, depth: Math.max(...items.map((i) => i.hd)) * 2 });
  }
  const total = rows.reduce((sum, r) => sum + r.depth, 0) + L.walk * (rows.length - 1);
  let z = -total / 2;
  const beds: Bed[] = [];
  const walkways: number[] = [];
  rows.forEach((row, r) => {
    const rz = z + row.depth / 2;
    for (const it of row.items) {
      // turned end for end half the time (the grain and the nails differ), and off true by a little
      let turn = (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 2 * L.yaw;
      if (it.kind === 'square' && rand() < 0.5) turn += Math.PI / 2;
      const jx = (rand() - 0.5) * 2 * L.jitter;
      const jz = (rand() - 0.5) * 2 * L.jitter;
      beds.push({ kind: it.kind, x: cx + it.x + jx, z: cz + rz + jz, turn, hw: it.hw, hd: it.hd, herb: 'lavender' });
    }
    z += row.depth + L.walk;
    if (r < rows.length - 1) walkways.push(z - L.walk / 2);
  });
  // where the walkways come out: every one between the rows on the east side (toward the well and the house), and
  // on the north side where a walkway crosses the first row, if one does
  const first = rows[0].items;
  const crossing = first.findIndex((it, i) => i > 0 && it.gapBefore >= L.cross);
  const northOpening = crossing > 0 ? cx + first[crossing].x - first[crossing].hw - first[crossing].gapBefore / 2 : null;
  const eastOpenings = walkways.map((w) => cz + w);
  // what grows: `greens` of the beds a leafy herb, the rest flowers; each by lot, by its share, one already planted
  // much less likely again (so many kinds show), never the same as in a bed beside. A trough of a flower may get a
  // second flower in its middle.
  const plantRand = mulberry32(L.plants);
  const herbs = Object.entries(G.herbs) as [HerbId, number][];
  const used = new Map<HerbId, number>();
  const draw = (pool: [HerbId, number][]): HerbId => {
    const weights = pool.map(([h, w]) => w * Math.pow(L.again, used.get(h) ?? 0));
    let pick = plantRand() * weights.reduce((sum, w) => sum + w, 0);
    let got = pool[pool.length - 1][0];
    for (let i = 0; i < pool.length; i++) {
      if ((pick -= weights[i]) <= 0) {
        got = pool[i][0];
        break;
      }
    }
    used.set(got, (used.get(got) ?? 0) + 1);
    return got;
  };
  const greens = new Set(
    beds
      .map((_, i) => [plantRand(), i] as [number, number])
      .sort((a, b) => a[0] - b[0])
      .slice(0, Math.round(beds.length * L.greens))
      .map(([, i]) => i),
  );
  const placed: Bed[] = [];
  beds.forEach((b, i) => {
    const beside = new Set(placed.filter((o) => Math.abs(o.x - b.x) < o.hw + b.hw + 1.3 && Math.abs(o.z - b.z) < o.hd + b.hd + 1.3).flatMap((o) => (o.second ? [o.herb, o.second] : [o.herb])));
    const kind = herbs.filter(([h]) => HERBS[h].flowers !== greens.has(i));
    const open = kind.filter(([h]) => !beside.has(h));
    const pool = open.length ? open : kind;
    b.herb = draw(pool);
    if (b.kind === 'long' && HERBS[b.herb].flowers && plantRand() < L.mixed) {
      const others = pool.filter(([h]) => h !== b.herb && HERBS[h].flowers);
      if (others.length) b.second = draw(others);
    }
    placed.push(b);
  });
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const b of beds) {
    const ex = Math.abs(Math.cos(b.turn)) * b.hw + Math.abs(Math.sin(b.turn)) * b.hd;
    const ez = Math.abs(Math.sin(b.turn)) * b.hw + Math.abs(Math.cos(b.turn)) * b.hd;
    x0 = Math.min(x0, b.x - ex);
    x1 = Math.max(x1, b.x + ex);
    z0 = Math.min(z0, b.z - ez);
    z1 = Math.max(z1, b.z + ez);
  }
  layout = { beds, x0, x1, z0, z1, northOpening, eastOpenings };
  return layout;
}

/** How far (x, z) is outside the ground the beds stand on (its corners rounded); negative inside. */
export function gardenOut(x: number, z: number): number {
  const L = gardenLayout();
  const qx = Math.abs(x - (L.x0 + L.x1) / 2) - (L.x1 - L.x0) / 2;
  const qz = Math.abs(z - (L.z0 + L.z1) / 2) - (L.z1 - L.z0) / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
}

/** Is (x, z) within `pad` metres of a bed (inside its box, or that close to it)? */
export function inGardenBed(x: number, z: number, pad = 0): boolean {
  if (gardenOut(x, z) > pad) return false;
  for (const b of gardenLayout().beds) {
    const dx = x - b.x;
    const dz = z - b.z;
    const u = dx * Math.cos(b.turn) - dz * Math.sin(b.turn);
    const v = dx * Math.sin(b.turn) + dz * Math.cos(b.turn);
    if (Math.abs(u) < b.hw + pad && Math.abs(v) < b.hd + pad) return true;
  }
  return false;
}

/**
 * What to bump into: one bar down the middle of each bed, thin enough that she can walk the walkways between them.
 * (She is CHAPTER1.playerRadius round to the walls, wider than she looks: a bar the size of the box would leave
 * the walkways too narrow for her. This one stops her about a hand's breadth from a box's side.)
 */
export function gardenColliders(): { x1: number; z1: number; x2: number; z2: number; r: number }[] {
  const shrink = CHAPTER1.playerRadius - 0.33;
  return gardenLayout().beds.map((b) => {
    const alongX = b.hw >= b.hd;
    const r = Math.max(0.04, Math.min(b.hw, b.hd) - shrink);
    const s = Math.max(0, Math.max(b.hw, b.hd) - shrink - r);
    const ax = alongX ? Math.cos(b.turn) : Math.sin(b.turn);
    const az = alongX ? -Math.sin(b.turn) : Math.cos(b.turn);
    return { x1: b.x - ax * s, z1: b.z - az * s, x2: b.x + ax * s, z2: b.z + az * s, r };
  });
}

// ================================================================ the picture

const CELL = 256;
const COLS = 4;
const ROWS = 4;
const C_BASIL = 0;
const C_MINT = 1;
const C_SAGE = 2;
const C_PARSLEY = 3;
const C_NEEDLE = 4;
const C_SPIKE = 5;
const C_DAISY = 6;
const C_TANSY = 7;
const C_CALENDULA = 8;
const C_BORAGE = 9;
const C_CONEFLOWER = 10;
const C_CHIVES = 11;
const C_FOXGLOVE = 12;
const C_POPPY = 13;
const C_CORNFLOWER = 14;
const C_YARROW = 15;

type Ctx = CanvasRenderingContext2D;

/** A colour, `k` times as bright. */
function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  return `rgb(${Math.min(255, Math.round(c.r * 255 * k))},${Math.min(255, Math.round(c.g * 255 * k))},${Math.min(255, Math.round(c.b * 255 * k))})`;
}

interface LeafLook {
  /** Half the blade's width at its widest (px), and its outline from stalk (0) to tip (1) as a share of that. */
  width: number;
  outline: (s: number) => number;
  /** Teeth along each side, and how deep (px). */
  teeth: number;
  tooth: number;
  /** Base, middle and tip. */
  colours: [string, string, string];
  stalk: string;
  vein: string;
  veins: number;
  /** Veins sunk into a puckered blade (mint), a pale down (sage), a sheen (basil). */
  emboss: number;
  fuzz: number;
  gloss: number;
}

/** One leaf, its stalk at the bottom of the cell and its tip at the top. */
function paintLeaf(g: Ctx, x0: number, y0: number, rand: () => number, L: LeafLook): void {
  const cx = x0 + CELL / 2;
  const yBlade = y0 + CELL - 34;
  const yTip = y0 + 6;
  const yAt = (s: number) => yBlade + (yTip - yBlade) * s;
  const half = (s: number) => {
    let w = L.width * L.outline(s);
    if (L.teeth) w += L.tooth * (((s * L.teeth) % 1) - 0.5) * Math.min(1, Math.sin(Math.PI * s) * 3);
    return Math.max(0, w);
  };
  const outline = () => {
    g.beginPath();
    const n = 120;
    for (let k = 0; k <= n; k++) g.lineTo(cx + half(k / n), yAt(k / n));
    for (let k = n; k >= 0; k--) g.lineTo(cx - half(k / n), yAt(k / n));
    g.closePath();
  };
  g.lineCap = 'round';
  g.strokeStyle = L.stalk;
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(cx, y0 + CELL - 3);
  g.lineTo(cx, yBlade - 6);
  g.stroke();
  g.save();
  outline();
  g.clip();
  const grad = g.createLinearGradient(0, yBlade, 0, yTip);
  grad.addColorStop(0, L.colours[0]);
  grad.addColorStop(0.45, L.colours[1]);
  grad.addColorStop(1, L.colours[2]);
  g.fillStyle = grad;
  g.fillRect(x0, y0, CELL, CELL);
  // folded a little along the midrib: one half takes the light, the other a little less
  g.fillStyle = 'rgba(0,20,0,0.12)';
  g.fillRect(x0, y0, CELL / 2, CELL);
  // mottled, as no leaf is one flat green
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(255,255,225,0.05)' : 'rgba(0,30,0,0.07)';
    g.beginPath();
    g.arc(x0 + rand() * CELL, y0 + rand() * CELL, 1 + rand() * 3.5, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 1; i <= L.veins; i++) {
    const s = (i / (L.veins + 1)) * 0.9;
    const s2 = Math.min(0.98, s + 0.17);
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(cx, yAt(s));
      g.quadraticCurveTo(cx + side * half(s) * 0.55, yAt(s + 0.035), cx + side * half(s2) * 0.9, yAt(s2));
      if (L.emboss > 0) {
        g.strokeStyle = `rgba(15,45,12,${0.5 * L.emboss})`;
        g.lineWidth = 3.2;
        g.stroke();
        g.save();
        g.translate(1.6, -1.6);
        g.strokeStyle = `rgba(215,245,185,${0.28 * L.emboss})`;
        g.lineWidth = 1.4;
        g.stroke();
        g.restore();
      } else {
        g.strokeStyle = L.vein;
        g.lineWidth = 1.7;
        g.stroke();
      }
    }
  }
  g.strokeStyle = L.vein;
  g.lineWidth = 3.4;
  g.beginPath();
  g.moveTo(cx, yBlade);
  g.lineTo(cx, yAt(0.95));
  g.stroke();
  for (let i = 0; i < 2600 * L.fuzz; i++) {
    g.fillStyle = `rgba(232,240,222,${0.07 + rand() * 0.13})`;
    g.fillRect(x0 + rand() * CELL, y0 + rand() * CELL, 1 + rand() * 1.4, 1 + rand() * 1.4);
  }
  if (L.gloss) {
    const r = g.createRadialGradient(cx + 22, yAt(0.48), 4, cx + 22, yAt(0.48), L.width * 1.2);
    r.addColorStop(0, `rgba(255,255,235,${L.gloss})`);
    r.addColorStop(1, 'rgba(255,255,235,0)');
    g.fillStyle = r;
    g.fillRect(x0, y0, CELL, CELL);
  }
  g.restore();
  outline();
  g.strokeStyle = 'rgba(22,50,18,0.5)';
  g.lineWidth = 1.6;
  g.stroke();
}

/** A parsley sprig: a stalk forking in threes, every branch ending in toothed three-lobed leaflets. */
function paintParsley(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const greens = ['#3f7f2c', '#4c9033', '#5aa23c', '#46892f'];
  const leaflet = (x: number, y: number, r: number, a: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.beginPath();
    const n = 72;
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * Math.PI * 2;
      const lobe = 0.6 + 0.4 * Math.abs(Math.cos(t * 1.5));
      const tooth = 1 + 0.14 * (((t / (Math.PI * 2)) * 24) % 1);
      const rr = r * lobe * tooth;
      g.lineTo(Math.sin(t) * rr * 0.92, -Math.cos(t) * rr);
    }
    g.closePath();
    const grad = g.createRadialGradient(0, r * 0.35, 1, 0, 0, r * 1.15);
    grad.addColorStop(0, '#2c6420');
    grad.addColorStop(1, greens[Math.floor(rand() * greens.length)]);
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = 'rgba(18,45,14,0.4)';
    g.lineWidth = 1;
    g.stroke();
    g.strokeStyle = 'rgba(175,225,135,0.5)';
    g.lineWidth = 1.3;
    for (const la of [-1.05, 0, 1.05]) {
      g.beginPath();
      g.moveTo(0, r * 0.35);
      g.lineTo(Math.sin(la) * r * 0.78, -Math.cos(la) * r * 0.78);
      g.stroke();
    }
    g.restore();
  };
  const stalk = (ax: number, ay: number, bx: number, by: number, w: number) => {
    g.strokeStyle = '#5c9a3e';
    g.lineWidth = w;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(ax, ay);
    g.quadraticCurveTo((ax + bx) / 2 + (rand() - 0.5) * 12, (ay + by) / 2, bx, by);
    g.stroke();
  };
  const cx = x0 + 128;
  const fork: [number, number] = [cx, y0 + 150];
  stalk(cx, y0 + 254, fork[0], fork[1], 4.5);
  // a lower pair of leaves first, behind
  stalk(cx, y0 + 208, x0 + 70, y0 + 168, 2.6);
  leaflet(x0 + 66, y0 + 162, 21, -1.2);
  stalk(cx, y0 + 198, x0 + 188, y0 + 160, 2.6);
  leaflet(x0 + 192, y0 + 156, 21, 1.2);
  const ends: [number, number, number][] = [
    [x0 + 54, y0 + 80, -0.85],
    [cx, y0 + 40, 0],
    [x0 + 202, y0 + 80, 0.85],
  ];
  for (const [ex, ey, a] of ends) {
    stalk(fork[0], fork[1], ex, ey, 3);
    for (let k = 0; k < 3; k++) {
      const t = 0.42 + k * 0.2;
      leaflet(fork[0] + (ex - fork[0]) * t + (rand() - 0.5) * 16, fork[1] + (ey - fork[1]) * t + (rand() - 0.5) * 10, 15 + rand() * 5, a + (rand() - 0.5) * 1.8);
    }
    leaflet(ex - Math.cos(a) * 14, ey + 10, 19, a - 0.7);
    leaflet(ex + Math.cos(a) * 14, ey + 12, 19, a + 0.7);
    leaflet(ex, ey, 26 + rand() * 3, a);
  }
}

/** A sprig of needles (rosemary; lavender's and chamomile's leaves): a stalk with narrow leaves in pairs all up it. */
function paintNeedles(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const cx = x0 + 128;
  const P = (s: number): [number, number] => [cx + Math.sin(s * 2.4) * 6, y0 + 252 - s * 242];
  g.lineCap = 'round';
  g.strokeStyle = '#6a7a4a';
  for (let k = 0; k < 24; k++) {
    const [ax, ay] = P(k / 24);
    const [bx, by] = P((k + 1) / 24);
    g.lineWidth = 4.6 - (3 * k) / 24;
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.stroke();
  }
  const greens = ['#6f9062', '#7d9c6f', '#63845a', '#88a57a', '#5d7e54'];
  const needle = (x: number, y: number, a: number, len: number, w: number) => {
    const col = greens[Math.floor(rand() * greens.length)];
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.beginPath();
    g.ellipse(0, -len / 2, w, len / 2, 0, 0, Math.PI * 2);
    const grad = g.createLinearGradient(0, 0, 0, -len);
    grad.addColorStop(0, shade(col, 0.72));
    grad.addColorStop(1, col);
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = 'rgba(222,234,206,0.4)';
    g.lineWidth = 0.9;
    g.beginPath();
    g.moveTo(0, -2);
    g.lineTo(0, -len + 3);
    g.stroke();
    g.restore();
  };
  const n = 36;
  for (let k = 0; k < n; k++) {
    const s = 0.05 + (0.9 * k) / n;
    const [x, y] = P(s);
    const len = (46 - 24 * s) * (0.85 + rand() * 0.3);
    for (const side of [-1, 1]) needle(x, y, side * (0.5 + rand() * 0.45) * (1 - 0.3 * s), len, 2.7 + rand() * 1.1);
  }
  const [tx, ty] = P(0.97);
  for (let k = 0; k < 5; k++) needle(tx, ty, (rand() - 0.5) * 0.9, 16 + rand() * 8, 2.3);
}

/** A lavender stalk: a bare stem, then whorls of small purple flowers up its top half, coming to a point. */
function paintSpike(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const cx = x0 + 128;
  const P = (s: number): [number, number] => [cx + Math.sin(s * 3) * 3, y0 + 252 - s * 244];
  g.lineCap = 'round';
  g.strokeStyle = '#6e8a5a';
  for (let k = 0; k < 24; k++) {
    const [ax, ay] = P(k / 24);
    const [bx, by] = P((k + 1) / 24);
    g.lineWidth = 3.8 - (1.8 * k) / 24;
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.stroke();
  }
  const purples = ['#6b50b2', '#7d62c4', '#8e74d4', '#5c4499', '#9f88e0', '#7559bb'];
  const blob = (x: number, y: number, rx: number, ry: number, a: number) => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, a, 0, Math.PI * 2);
    g.fill();
  };
  const whorls = 15;
  for (let k = 0; k < whorls; k++) {
    const q = k / (whorls - 1);
    const s = 0.46 + 0.52 * Math.pow(q, 0.85);
    const [x, y] = P(s);
    const taper = 1 - 0.6 * Math.pow(q, 1.6);
    const tight = k < 3 ? 4 : 7;
    const m = 8 + Math.floor(rand() * 3);
    for (let j = 0; j < m; j++) {
      const ox = (rand() * 2 - 1) * 15 * taper;
      const oy = (rand() * 2 - 1) * tight;
      const rx = (5 + rand() * 3.5) * taper + 1.5;
      const ry = 4 + rand() * 2.5;
      const a = rand() * Math.PI;
      g.fillStyle = '#463764';
      blob(x + ox, y + oy + 2.2, rx * 0.8, ry * 0.9, a);
      g.fillStyle = purples[Math.floor(rand() * purples.length)];
      blob(x + ox, y + oy, rx, ry, a);
      g.fillStyle = 'rgba(236,226,255,0.38)';
      blob(x + ox - rx * 0.3, y + oy - ry * 0.3, rx * 0.36, ry * 0.3, a);
    }
  }
}

/** Chamomile: thin stems from one root, five small white daisies with yellow middles, a few buds. */
function paintDaisies(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const cx = x0 + 128;
  const heads: [number, number, number][] = [
    [x0 + 72, y0 + 66, 1],
    [x0 + 136, y0 + 34, 1.1],
    [x0 + 192, y0 + 84, 0.95],
    [x0 + 104, y0 + 124, 0.85],
    [x0 + 170, y0 + 140, 0.8],
  ];
  g.lineCap = 'round';
  const buds: [number, number][] = [
    [x0 + 42, y0 + 128],
    [x0 + 214, y0 + 150],
    [x0 + 150, y0 + 92],
  ];
  for (const [hx, hy] of [...heads, ...buds.map(([bx, by]) => [bx, by, 0] as [number, number, number])]) {
    const sx = cx + (rand() - 0.5) * 16;
    g.strokeStyle = '#6f9a48';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(sx, y0 + 254);
    g.quadraticCurveTo((sx + hx) / 2 + (rand() - 0.5) * 20, (y0 + 254 + hy) / 2, hx, hy);
    g.stroke();
    // feathery leaves low on the stem
    g.strokeStyle = '#7aa552';
    g.lineWidth = 1.5;
    for (let k = 0; k < 5; k++) {
      const t = 0.15 + k * 0.12;
      const px = sx + (hx - sx) * t;
      const py = y0 + 254 + (hy - y0 - 254) * t;
      const side = k % 2 ? 1 : -1;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + side * (9 + rand() * 7), py - 7 - rand() * 6);
      g.stroke();
    }
  }
  for (const [bx, by] of buds) {
    g.fillStyle = '#c9c45e';
    g.beginPath();
    g.arc(bx, by, 4.5, 0, Math.PI * 2);
    g.fill();
  }
  for (const [hx, hy, k] of heads) {
    g.save();
    g.translate(hx, hy);
    g.scale(1, 0.74);
    const petals = 15;
    for (let j = 0; j < petals; j++) {
      g.save();
      g.rotate((j / petals) * Math.PI * 2 + rand() * 0.1);
      g.beginPath();
      g.ellipse(0, -16 * k, 3.7 * k, 9.5 * k, 0, 0, Math.PI * 2);
      g.fillStyle = '#fbfbf2';
      g.fill();
      g.strokeStyle = 'rgba(185,185,165,0.6)';
      g.lineWidth = 0.8;
      g.stroke();
      g.restore();
    }
    const eye = g.createRadialGradient(-2, -2, 1, 0, 0, 7.5 * k);
    eye.addColorStop(0, '#ffe46a');
    eye.addColorStop(1, '#d39612');
    g.fillStyle = eye;
    g.beginPath();
    g.arc(0, 0, 7.5 * k, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}

/** Tansy: stems from one root, ferny leaves, flat-topped clusters of small yellow button flowers. */
function paintTansy(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const cx = x0 + 128;
  const clusters: [number, number][] = [
    [x0 + 74, y0 + 62],
    [x0 + 140, y0 + 40],
    [x0 + 192, y0 + 78],
    [x0 + 114, y0 + 104],
  ];
  g.lineCap = 'round';
  for (const [hx, hy] of clusters) {
    const sx = cx + (rand() - 0.5) * 14;
    g.strokeStyle = '#5f8c3c';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(sx, y0 + 254);
    g.quadraticCurveTo((sx + hx) / 2 + (rand() - 0.5) * 18, (y0 + 254 + hy) / 2 + 10, hx, hy + 12);
    g.stroke();
    // ferny leaves along it
    for (let k = 0; k < 4; k++) {
      const t = 0.2 + k * 0.16;
      const px = sx + (hx - sx) * t;
      const py = y0 + 254 + (hy + 12 - y0 - 254) * t;
      const side = k % 2 ? 1 : -1;
      g.strokeStyle = '#4f8232';
      g.lineWidth = 2;
      const ex = px + side * (22 + rand() * 8);
      const ey = py - 12 - rand() * 8;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(ex, ey);
      g.stroke();
      g.lineWidth = 3.4;
      for (let j = 1; j <= 5; j++) {
        const lx = px + (ex - px) * (j / 6);
        const ly = py + (ey - py) * (j / 6);
        g.beginPath();
        g.moveTo(lx, ly);
        g.lineTo(lx + side * 2 - 3, ly - 6);
        g.moveTo(lx, ly);
        g.lineTo(lx + side * 2 + 3, ly + 5);
        g.stroke();
      }
    }
  }
  for (const [hx, hy] of clusters) {
    const buttons: [number, number, number][] = [];
    const n = 16 + Math.floor(rand() * 6);
    for (let j = 0; j < n; j++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand());
      buttons.push([hx + Math.cos(a) * d * 26, hy + Math.sin(a) * d * 11 - (1 - d) * 5, 4.8 + rand() * 1.8]);
    }
    buttons.sort((a, b) => a[1] - b[1]);
    for (const [bx, by, r] of buttons) {
      const grad = g.createRadialGradient(bx - 1.5, by - 1.5, 0.5, bx, by, r);
      grad.addColorStop(0, '#fbe06a');
      grad.addColorStop(1, rand() < 0.5 ? '#e0a51c' : '#d9971a');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(bx, by, r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(120,80,10,0.45)';
      g.lineWidth = 0.8;
      g.stroke();
      g.fillStyle = 'rgba(150,100,10,0.55)';
      g.beginPath();
      g.arc(bx, by, r * 0.28, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/** A stem from (ax, ay) to (bx, by), bowed `bend` px sideways. */
function stalk(g: Ctx, ax: number, ay: number, bx: number, by: number, w: number, col: string, bend: number): void {
  g.strokeStyle = col;
  g.lineWidth = w;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(ax, ay);
  g.quadraticCurveTo((ax + bx) / 2 + bend, (ay + by) / 2, bx, by);
  g.stroke();
}

/** A small plain leaf from (x, y), turned `a`, `len` long. */
function leaflet(g: Ctx, x: number, y: number, a: number, len: number, wid: number, col: string): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.beginPath();
  g.ellipse(0, -len / 2, wid, len / 2, 0, 0, Math.PI * 2);
  g.fillStyle = col;
  g.fill();
  g.strokeStyle = 'rgba(20,50,15,0.35)';
  g.lineWidth = 0.8;
  g.stroke();
  g.strokeStyle = 'rgba(200,230,170,0.35)';
  g.beginPath();
  g.moveTo(0, -2);
  g.lineTo(0, -len + 3);
  g.stroke();
  g.restore();
}

/** Stems from the foot of the cell to each head, a leaf or two on each. */
function stemsTo(g: Ctx, x0: number, y0: number, heads: [number, number, number][], rand: () => number, col: string, leaf: string, w = 2.8): void {
  const cx = x0 + 128;
  for (const [hx, hy] of heads) {
    const sx = cx + (rand() - 0.5) * 20;
    const bend = (rand() - 0.5) * 26;
    stalk(g, sx, y0 + 254, hx, hy + 4, w, col, bend);
    for (let k = 0; k < 2; k++) {
      const t = 0.3 + k * 0.22 + rand() * 0.08;
      const px = sx + (hx - sx) * t + bend * 0.5 * Math.sin(Math.PI * t);
      const py = y0 + 254 + (hy - y0 - 254) * t;
      leaflet(g, px, py, (k % 2 ? 1 : -1) * (0.7 + rand() * 0.5), 22 + rand() * 12, 5 + rand() * 2, leaf);
    }
  }
}

/** Calendula: orange, many-petalled heads in two rings round a brown eye. */
function paintCalendula(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const heads: [number, number, number][] = [
    [x0 + 70, y0 + 70, 1],
    [x0 + 142, y0 + 40, 1.1],
    [x0 + 196, y0 + 94, 0.95],
    [x0 + 108, y0 + 132, 0.85],
  ];
  stemsTo(g, x0, y0, heads, rand, '#6a9a42', '#7aab4c', 3);
  for (const [bx, by] of [
    [x0 + 38, y0 + 124],
    [x0 + 222, y0 + 146],
  ]) {
    stalk(g, x0 + 128, y0 + 254, bx, by + 4, 2.4, '#6a9a42', 0);
    g.fillStyle = '#8fae4a';
    g.beginPath();
    g.arc(bx, by, 6.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f0a030';
    g.beginPath();
    g.arc(bx, by - 3, 3.5, 0, Math.PI * 2);
    g.fill();
  }
  for (const [hx, hy, k] of heads) {
    g.save();
    g.translate(hx, hy);
    g.scale(1, 0.78);
    const rings: [number, number, number, number, string[]][] = [
      [20, 15, 4.8, 12.5, ['#e47f16', '#f0951f', '#f6a82c']],
      [16, 9, 4.2, 9, ['#f7b33a', '#fbc44c', '#f2a42a']],
    ];
    rings.forEach(([n, dist, rx, ry, cols], ring) => {
      for (let j = 0; j < n; j++) {
        g.save();
        g.rotate((j / n) * Math.PI * 2 + ring * 0.2 + rand() * 0.08);
        g.beginPath();
        g.ellipse(0, -dist * k, rx * k, ry * k, 0, 0, Math.PI * 2);
        g.fillStyle = cols[Math.floor(rand() * cols.length)];
        g.fill();
        g.strokeStyle = 'rgba(150,70,0,0.45)';
        g.lineWidth = 0.8;
        g.stroke();
        g.restore();
      }
    });
    const eye = g.createRadialGradient(-1, -1, 1, 0, 0, 7 * k);
    eye.addColorStop(0, '#6b3008');
    eye.addColorStop(1, '#a8560e');
    g.fillStyle = eye;
    g.beginPath();
    g.arc(0, 0, 7 * k, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}

/** One five-pointed star of a flower (borage), `r` across, turned `rot`, nodding (squashed) a little. */
function starFlower(g: Ctx, x: number, y: number, r: number, rot: number, cols: string[], rand: () => number): void {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(1, 0.82);
  for (let j = 0; j < 5; j++) {
    const a = (j / 5) * Math.PI * 2 - Math.PI / 2;
    g.beginPath();
    g.moveTo(Math.cos(a - 0.45) * r * 0.22, Math.sin(a - 0.45) * r * 0.22);
    g.quadraticCurveTo(Math.cos(a - 0.22) * r * 0.85, Math.sin(a - 0.22) * r * 0.85, Math.cos(a) * r, Math.sin(a) * r);
    g.quadraticCurveTo(Math.cos(a + 0.22) * r * 0.85, Math.sin(a + 0.22) * r * 0.85, Math.cos(a + 0.45) * r * 0.22, Math.sin(a + 0.45) * r * 0.22);
    g.closePath();
    g.fillStyle = cols[Math.floor(rand() * cols.length)];
    g.fill();
    g.strokeStyle = 'rgba(30,40,110,0.4)';
    g.lineWidth = 0.8;
    g.stroke();
  }
  g.fillStyle = '#eef2ff';
  g.beginPath();
  g.arc(0, 0, r * 0.3, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2a1f3a';
  g.beginPath();
  g.ellipse(0, r * 0.06, r * 0.14, r * 0.24, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** Borage: hairy stems, clusters of nodding blue stars with black cones, pink buds. */
function paintBorage(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const clusters: [number, number, number][] = [
    [x0 + 78, y0 + 70, 1],
    [x0 + 150, y0 + 46, 1],
    [x0 + 192, y0 + 112, 1],
    [x0 + 104, y0 + 136, 1],
  ];
  stemsTo(g, x0, y0, clusters, rand, '#7c9c5c', '#6f9650', 3.2);
  // fine pale hairs along the stems
  g.strokeStyle = 'rgba(235,240,225,0.35)';
  g.lineWidth = 0.8;
  for (let i = 0; i < 160; i++) {
    const x = x0 + 60 + rand() * 140;
    const y = y0 + 60 + rand() * 190;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rand() - 0.5) * 4, y - 3);
    g.stroke();
  }
  const blues = ['#4a78de', '#5f8cf0', '#3f69cc', '#7aa0f5'];
  for (const [hx, hy] of clusters) {
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * Math.PI * 2 + rand();
      const fx = hx + Math.cos(a) * 15;
      const fy = hy + Math.sin(a) * 8 + 6;
      g.strokeStyle = '#7c9c5c';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(hx, hy);
      g.quadraticCurveTo(fx, hy - 4, fx, fy);
      g.stroke();
      if (j === 3) {
        g.fillStyle = '#c690d8';
        g.beginPath();
        g.ellipse(fx, fy + 3, 4, 6, 0, 0, Math.PI * 2);
        g.fill();
      } else starFlower(g, fx, fy + 5, 13 + rand() * 3, (rand() - 0.5) * 0.8, blues, rand);
    }
  }
}

/** Purple coneflower: pink petals hanging from a raised orange-brown cone. */
function paintConeflower(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const heads: [number, number, number][] = [
    [x0 + 74, y0 + 64, 1],
    [x0 + 150, y0 + 40, 1.05],
    [x0 + 200, y0 + 100, 0.9],
    [x0 + 110, y0 + 122, 0.85],
  ];
  stemsTo(g, x0, y0, heads, rand, '#5f8a3a', '#5a8a3c', 3.4);
  const pinks = ['#d4609f', '#e07bb0', '#c94f92', '#e88fbe'];
  for (const [hx, hy, k] of heads) {
    const n = 13;
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2 + rand() * 0.1;
      // the petals hang: those below the cone longer and further down
      const dx = Math.sin(a);
      const dy = Math.cos(a) * 0.55 + 0.55;
      g.save();
      g.translate(hx + dx * 15 * k, hy + dy * 13 * k);
      g.rotate(-Math.atan2(dx, dy));
      g.beginPath();
      g.ellipse(0, 0, 4.4 * k, 12.5 * k, 0, 0, Math.PI * 2);
      const grad = g.createLinearGradient(0, -12 * k, 0, 12 * k);
      const col = pinks[Math.floor(rand() * pinks.length)];
      grad.addColorStop(0, shade(col, 0.8));
      grad.addColorStop(1, shade(col, 1.12));
      g.fillStyle = grad;
      g.fill();
      g.restore();
    }
    const cone = g.createRadialGradient(hx - 2 * k, hy - 6 * k, 1, hx, hy - 3 * k, 10 * k);
    cone.addColorStop(0, '#e08a32');
    cone.addColorStop(1, '#7a3a12');
    g.fillStyle = cone;
    g.beginPath();
    g.ellipse(hx, hy - 3 * k, 9.5 * k, 8.5 * k, 0, 0, Math.PI * 2);
    g.fill();
    for (let j = 0; j < 26; j++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(70,30,8,0.7)' : 'rgba(240,160,60,0.6)';
      g.beginPath();
      g.arc(hx + (rand() - 0.5) * 15 * k, hy - 3 * k + (rand() - 0.5) * 13 * k, 1.1, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/** Chives in flower: a tuft of hollow leaves, stalks standing out of it with round purple heads. */
function paintChives(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const cx = x0 + 128;
  const foot = y0 + 254;
  for (let i = 0; i < 16; i++) {
    const sx = cx + (rand() - 0.5) * 30;
    const tx = cx + (rand() - 0.5) * 170;
    const ty = y0 + 90 + rand() * 70;
    stalk(g, sx, foot, tx, ty, 3.6, i % 2 ? '#4f8f3a' : '#5a9a42', (tx - sx) * 0.2);
    g.save();
    g.translate(-1, 0);
    stalk(g, sx, foot, tx, ty, 1, 'rgba(160,210,120,0.5)', (tx - sx) * 0.2);
    g.restore();
  }
  const heads: [number, number, number][] = [
    [x0 + 64, y0 + 62, 1],
    [x0 + 128, y0 + 30, 1.05],
    [x0 + 192, y0 + 66, 0.95],
    [x0 + 98, y0 + 110, 0.9],
    [x0 + 164, y0 + 116, 0.85],
  ];
  for (const [hx, hy] of heads) stalk(g, cx + (rand() - 0.5) * 20, foot, hx, hy + 8, 2.6, '#6aa048', 0);
  const purples = ['#b67ad6', '#c792e2', '#a564c6', '#d6a8ec', '#9d5cbf'];
  for (const [hx, hy, k] of heads) {
    const r = 17 * k;
    const bits: [number, number][] = [];
    for (let j = 0; j < 46; j++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * r;
      bits.push([hx + Math.cos(a) * d, hy + Math.sin(a) * d]);
    }
    bits.sort((a, b) => a[1] - b[1]);
    for (const [bx, by] of bits) {
      g.save();
      g.translate(bx, by);
      g.rotate(Math.atan2(by - hy, bx - hx) + Math.PI / 2);
      g.beginPath();
      g.ellipse(0, 0, 3, 4.6, 0, 0, Math.PI * 2);
      g.fillStyle = purples[Math.floor(rand() * purples.length)];
      g.fill();
      g.strokeStyle = 'rgba(80,30,100,0.4)';
      g.lineWidth = 0.6;
      g.stroke();
      g.restore();
    }
  }
}

/** Foxglove: one tall stalk hung with pink bells, speckled inside, green buds at its tip, broad leaves at its foot. */
function paintFoxglove(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const cx = x0 + 128;
  const P = (s: number): [number, number] => [cx + Math.sin(s * 2.2) * 5, y0 + 252 - s * 244];
  g.lineCap = 'round';
  g.strokeStyle = '#5f8a40';
  for (let k = 0; k < 24; k++) {
    const [ax, ay] = P(k / 24);
    const [bx, by] = P((k + 1) / 24);
    g.lineWidth = 4.4 - (2.4 * k) / 24;
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.stroke();
  }
  for (const a of [-1.15, -0.5, 0.45, 1.1]) leaflet(g, cx, y0 + 250, a, 56 + rand() * 12, 13, '#5f8f44');
  const bells = 14;
  for (let k = 0; k < bells; k++) {
    const q = k / (bells - 1);
    const [x, y] = P(0.32 + 0.56 * q);
    const size = 1 - 0.5 * q;
    const side = k % 3 === 0 ? -1 : k % 3 === 1 ? 1 : 0;
    g.save();
    g.translate(x + side * 9 * size, y);
    g.rotate(side * 0.55 + (rand() - 0.5) * 0.2);
    const len = 30 * size;
    g.beginPath();
    g.moveTo(-4 * size, 0);
    g.quadraticCurveTo(-8 * size, len * 0.6, -11 * size, len);
    g.lineTo(11 * size, len);
    g.quadraticCurveTo(8 * size, len * 0.6, 4 * size, 0);
    g.closePath();
    const grad = g.createLinearGradient(0, 0, 0, len);
    grad.addColorStop(0, '#b8457e');
    grad.addColorStop(1, '#e88abc');
    g.fillStyle = grad;
    g.fill();
    g.fillStyle = '#f6cde2';
    g.beginPath();
    g.ellipse(0, len, 11 * size, 4 * size, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#7a1f4a';
    for (let j = 0; j < 5; j++) {
      g.beginPath();
      g.arc((rand() - 0.5) * 12 * size, len - rand() * 3 * size, 1.1, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
  for (let k = 0; k < 6; k++) {
    const [x, y] = P(0.9 + k * 0.016);
    g.fillStyle = '#8fae5a';
    g.beginPath();
    g.ellipse(x + (k % 2 ? 4 : -4), y, 3.4 - k * 0.3, 5 - k * 0.4, 0, 0, Math.PI * 2);
    g.fill();
  }
}

/** Poppies: red cups with dark middles on thin hairy stems, and nodding buds. */
function paintPoppy(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const heads: [number, number, number][] = [
    [x0 + 80, y0 + 64, 1.05],
    [x0 + 172, y0 + 50, 1],
    [x0 + 130, y0 + 120, 0.85],
  ];
  const cx = x0 + 128;
  for (const [hx, hy] of heads) stalk(g, cx + (rand() - 0.5) * 16, y0 + 254, hx, hy + 12, 2.4, '#7b9c58', (rand() - 0.5) * 40);
  // lobed grey-green leaves low down
  for (const a of [-1.2, -0.6, 0.5, 1.15]) leaflet(g, cx, y0 + 250, a, 46, 9, '#7c9a68');
  for (const [bx, by, bend] of [
    [x0 + 42, y0 + 122, -30],
    [x0 + 216, y0 + 132, 30],
  ]) {
    stalk(g, cx, y0 + 254, bx, by - 10, 2.2, '#7b9c58', bend);
    g.fillStyle = '#7fa050';
    g.beginPath();
    g.ellipse(bx, by, 6, 9, bend > 0 ? 0.5 : -0.5, 0, Math.PI * 2);
    g.fill();
  }
  for (const [hx, hy, k] of heads) {
    const back = ['#b81e16', '#c7261c'];
    const front = ['#e3402a', '#ef4d30'];
    for (const [ox, oy, rx, ry, cols] of [
      [-10, -6, 21, 16, back],
      [10, -6, 21, 16, back],
      [-9, 5, 20, 15, front],
      [9, 5, 20, 15, front],
    ] as [number, number, number, number, string[]][]) {
      const px = hx + ox * k;
      const py = hy + oy * k;
      const grad = g.createRadialGradient(px, py + 6 * k, 2, px, py, rx * k);
      grad.addColorStop(0, shade(cols[0], 0.75));
      grad.addColorStop(1, cols[Math.floor(rand() * cols.length)]);
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(px, py, rx * k, ry * k, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(110,10,5,0.35)';
      g.lineWidth = 0.9;
      g.stroke();
    }
    g.fillStyle = '#1f1210';
    g.beginPath();
    g.ellipse(hx, hy - 6 * k, 8 * k, 4 * k, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#7a8a3a';
    g.beginPath();
    g.ellipse(hx, hy - 7 * k, 3.6 * k, 2.4 * k, 0, 0, Math.PI * 2);
    g.fill();
  }
}

/** Cornflowers: ragged blue heads on thin grey-green stems with narrow leaves. */
function paintCornflower(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const heads: [number, number, number][] = [
    [x0 + 68, y0 + 70, 1],
    [x0 + 130, y0 + 38, 1.05],
    [x0 + 192, y0 + 80, 0.95],
    [x0 + 100, y0 + 122, 0.85],
    [x0 + 170, y0 + 134, 0.8],
  ];
  stemsTo(g, x0, y0, heads, rand, '#7f9a6e', '#8aa47a', 2.2);
  const blues = ['#3d6be0', '#5a86f2', '#2f58c8', '#6f95f5'];
  for (const [hx, hy, k] of heads) {
    g.fillStyle = '#7a8a5a';
    g.beginPath();
    g.ellipse(hx, hy + 8 * k, 6 * k, 7 * k, 0, 0, Math.PI * 2);
    g.fill();
    g.save();
    g.translate(hx, hy);
    g.scale(1, 0.8);
    const n = 10;
    for (let j = 0; j < n; j++) {
      g.save();
      g.rotate((j / n) * Math.PI * 2 + rand() * 0.15);
      const r = 18 * k;
      g.beginPath();
      g.moveTo(-1.5 * k, -3 * k);
      g.lineTo(-6 * k, -r);
      g.lineTo(-3 * k, -r + 3 * k);
      g.lineTo(0, -r - 1 * k);
      g.lineTo(3 * k, -r + 3 * k);
      g.lineTo(6 * k, -r);
      g.lineTo(1.5 * k, -3 * k);
      g.closePath();
      g.fillStyle = blues[Math.floor(rand() * blues.length)];
      g.fill();
      g.strokeStyle = 'rgba(20,30,90,0.4)';
      g.lineWidth = 0.7;
      g.stroke();
      g.restore();
    }
    g.fillStyle = '#4a2a7a';
    g.beginPath();
    g.arc(0, 0, 5 * k, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}

/** Pink yarrow: branching stems, feathery leaves, flat clusters of small pink flowers. */
function paintYarrow(g: Ctx, x0: number, y0: number, rand: () => number): void {
  const cx = x0 + 128;
  const fork: [number, number] = [cx, y0 + 140];
  stalk(g, cx, y0 + 254, fork[0], fork[1], 3.4, '#6a8f48', 0);
  const clusters: [number, number][] = [
    [x0 + 72, y0 + 60],
    [x0 + 140, y0 + 40],
    [x0 + 194, y0 + 72],
  ];
  for (const [hx, hy] of clusters) stalk(g, fork[0], fork[1], hx, hy + 8, 2.4, '#6a8f48', (rand() - 0.5) * 20);
  // feathery leaves: a midrib with fine teeth along it
  for (const [a, len] of [
    [-1.0, 62],
    [0.9, 58],
    [-0.5, 50],
    [0.4, 48],
  ] as [number, number][]) {
    g.save();
    g.translate(cx, y0 + 236);
    g.rotate(a);
    g.strokeStyle = '#5f8f45';
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -len);
    g.stroke();
    g.lineWidth = 1.4;
    for (let j = 2; j < len; j += 4) {
      const w = 7 * (1 - j / len) + 2;
      g.beginPath();
      g.moveTo(-w, -j - 2);
      g.lineTo(w, -j + 2);
      g.stroke();
    }
    g.restore();
  }
  const pinks = ['#e795b6', '#f1b3cb', '#d97ea6', '#f6c6d6'];
  for (const [hx, hy] of clusters) {
    const bits: [number, number][] = [];
    for (let j = 0; j < 42; j++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand());
      bits.push([hx + Math.cos(a) * d * 30, hy + Math.sin(a) * d * 11 - (1 - d) * 5]);
    }
    bits.sort((a, b) => a[1] - b[1]);
    for (const [bx, by] of bits) {
      g.fillStyle = pinks[Math.floor(rand() * pinks.length)];
      g.beginPath();
      g.arc(bx, by, 3.8, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(120,40,70,0.35)';
      g.lineWidth = 0.6;
      g.stroke();
      g.fillStyle = '#f6e8c8';
      g.beginPath();
      g.arc(bx, by, 1.1, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/**
 * Carry each cell's colours out into its see-through parts, so where the picture is blurred far off (its smaller
 * copies mix see-through texels in) an edge stays leaf-coloured and does not go dark.
 */
function bleed(d: Uint8ClampedArray, W: number, H: number): void {
  const filled = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) filled[i] = d[i * 4 + 3] > 24 ? 1 : 0;
  const near = [1, -1, W, -W];
  for (let pass = 0; pass < 6; pass++) {
    const next = filled.slice();
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (filled[i]) continue;
        let r = 0;
        let gg = 0;
        let b = 0;
        let n = 0;
        for (const o of near) {
          const j = i + o;
          if (!filled[j]) continue;
          r += d[j * 4];
          gg += d[j * 4 + 1];
          b += d[j * 4 + 2];
          n++;
        }
        if (!n) continue;
        d[i * 4] = r / n;
        d[i * 4 + 1] = gg / n;
        d[i * 4 + 2] = b / n;
        next[i] = 1;
      }
    }
    filled.set(next);
  }
  // further out: the cell's own average
  for (let cy = 0; cy < H / CELL; cy++) {
    for (let cx = 0; cx < W / CELL; cx++) {
      let r = 0;
      let gg = 0;
      let b = 0;
      let n = 0;
      for (let y = cy * CELL; y < (cy + 1) * CELL; y++) {
        for (let x = cx * CELL; x < (cx + 1) * CELL; x++) {
          const i = y * W + x;
          if (d[i * 4 + 3] < 200) continue;
          r += d[i * 4];
          gg += d[i * 4 + 1];
          b += d[i * 4 + 2];
          n++;
        }
      }
      if (!n) continue;
      for (let y = cy * CELL; y < (cy + 1) * CELL; y++) {
        for (let x = cx * CELL; x < (cx + 1) * CELL; x++) {
          const i = y * W + x;
          if (filled[i]) continue;
          d[i * 4] = r / n;
          d[i * 4 + 1] = gg / n;
          d[i * 4 + 2] = b / n;
        }
      }
    }
  }
}

let atlas: THREE.DataTexture | null = null;

/**
 * Everything the herbs are made of, painted once: basil, mint and sage leaves, a parsley sprig, a sprig of
 * needles, a lavender stalk, chamomile, tansy; calendula, borage, coneflower, chives, foxglove, poppy, cornflower and
 * pink yarrow in flower. Each cell has the plant's foot at its bottom. Kept as raw texels
 * (a canvas would lose the colours `bleed` puts into the see-through parts), so row 0 is the canvas's top.
 */
function herbAtlas(): THREE.DataTexture {
  if (atlas) return atlas;
  const W = CELL * COLS;
  const H = CELL * ROWS;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const rand = mulberry32(4471);
  const at = (k: number): [number, number] => [(k % COLS) * CELL, Math.floor(k / COLS) * CELL];
  paintLeaf(g, ...at(C_BASIL), rand, {
    width: 86,
    outline: (s) => Math.pow(Math.sin(Math.PI * Math.pow(s, 0.8)), 0.75) * (1 - 0.1 * s),
    teeth: 0,
    tooth: 0,
    colours: ['#3d7a2a', '#68ac43', '#5b9c3a'],
    stalk: '#6e9e48',
    vein: 'rgba(188,232,148,0.55)',
    veins: 6,
    emboss: 0,
    fuzz: 0,
    gloss: 0.24,
  });
  paintLeaf(g, ...at(C_MINT), rand, {
    width: 76,
    outline: (s) => Math.pow(Math.sin(Math.PI * Math.pow(s, 0.85)), 0.8),
    teeth: 11,
    tooth: 7,
    colours: ['#2e6526', '#4e8f39', '#488636'],
    stalk: '#5b8a3e',
    vein: 'rgba(170,214,140,0.4)',
    veins: 7,
    emboss: 0.9,
    fuzz: 0,
    gloss: 0.08,
  });
  paintLeaf(g, ...at(C_SAGE), rand, {
    width: 46,
    outline: (s) => Math.pow(Math.sin(Math.PI * Math.pow(s, 0.9)), 0.9) * (1 - 0.15 * s),
    teeth: 0,
    tooth: 0,
    colours: ['#6c8263', '#91a588', '#889c80'],
    stalk: '#7d8f6d',
    vein: 'rgba(198,214,188,0.35)',
    veins: 8,
    emboss: 0.35,
    fuzz: 1,
    gloss: 0,
  });
  paintParsley(g, ...at(C_PARSLEY), rand);
  paintNeedles(g, ...at(C_NEEDLE), rand);
  paintSpike(g, ...at(C_SPIKE), rand);
  paintDaisies(g, ...at(C_DAISY), rand);
  paintTansy(g, ...at(C_TANSY), rand);
  paintCalendula(g, ...at(C_CALENDULA), rand);
  paintBorage(g, ...at(C_BORAGE), rand);
  paintConeflower(g, ...at(C_CONEFLOWER), rand);
  paintChives(g, ...at(C_CHIVES), rand);
  paintFoxglove(g, ...at(C_FOXGLOVE), rand);
  paintPoppy(g, ...at(C_POPPY), rand);
  paintCornflower(g, ...at(C_CORNFLOWER), rand);
  paintYarrow(g, ...at(C_YARROW), rand);
  const img = g.getImageData(0, 0, W, H);
  bleed(img.data, W, H);
  const tex = new THREE.DataTexture(new Uint8Array(img.data.buffer), W, H, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  atlas = tex;
  return tex;
}

// ================================================================ the herbs, card by card

/** A unit vector `lean` radians off the vertical, leaning toward compass angle `theta`. */
function leaning(theta: number, lean: number): THREE.Vector3 {
  return new THREE.Vector3(Math.sin(lean) * Math.cos(theta), Math.cos(lean), Math.sin(lean) * Math.sin(theta));
}
function flat(theta: number): THREE.Vector3 {
  return new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
}
/** Across a card pointing `d`: level, square to it (or toward `theta` when it points straight up). */
function across(d: THREE.Vector3, theta: number): THREE.Vector3 {
  const s = new THREE.Vector3().crossVectors(UP, d);
  return s.lengthSq() > 0.04 ? s.normalize() : flat(theta + Math.PI / 2);
}

class Mesher {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly root: number[] = [];
  readonly sway: number[] = [];
  readonly idx: number[] = [];
  /** The root of the clump being made. */
  readonly r = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly tint = new THREE.Color();
  /** Every card made now is this colour as well as its clump's (a flower's own leaves, greener than its flowers). */
  readonly cardTint = new THREE.Color(1, 1, 1);
  private height = 0.3;
  private reach = 0.3;
  private phase = 0;
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly d = new THREE.Vector3();
  private readonly sph = new THREE.Vector3();

  constructor(readonly rand: () => number) {}

  /** Start a clump at `root` (on the soil), about `height` tall and `reach` round. */
  clump(root: THREE.Vector3, height: number, reach: number, tint: THREE.Color): void {
    this.r.copy(root);
    this.height = height;
    this.reach = reach;
    this.phase = this.rand();
    this.tint.copy(tint);
    this.mid.copy(root).addScaledVector(UP, height * 0.2);
  }

  /** A random spot on the soil within `r` of the clump's root. */
  near(r: number): THREE.Vector3 {
    const a = this.rand() * Math.PI * 2;
    const d = Math.sqrt(this.rand()) * r;
    return this.r.clone().add(new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d));
  }

  /**
   * One card from `base`, pointing `dir`, `len` long and `wid` across (`side` says which way across), showing atlas
   * cell `cell`; it bows `droop` (share of its length) toward its tip and its edges lift `fold` (a leaf folded at
   * its midrib). Lit as part of the clump's round, darker deep inside it and near the soil.
   */
  card(base: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, len: number, wid: number, cell: number, droop: number, fold: number, tone = 1): void {
    const { p, q, n, s, d, sph } = this;
    d.copy(dir).normalize();
    s.copy(side).addScaledVector(d, -side.dot(d)).normalize();
    n.crossVectors(s, d).normalize();
    if (n.y < 0) n.negate();
    const col = cell % COLS;
    const row = Math.floor(cell / COLS);
    const pad = 3 / CELL;
    const first = this.pos.length / 3;
    const phase = this.rand();
    const lit = tone * (0.88 + this.rand() * 0.24);
    const rows = 4;
    for (let j = 0; j < rows; j++) {
      const t = j / (rows - 1);
      p.copy(base).addScaledVector(d, len * t);
      p.y -= droop * len * t * t;
      const lift = fold * wid * 0.3 * Math.sin(Math.PI * Math.min(1, t * 1.15));
      for (let i = 0; i < 3; i++) {
        const u = i / 2;
        q.copy(p).addScaledVector(s, (u - 0.5) * wid);
        if (i !== 1) q.addScaledVector(n, lift);
        this.pos.push(q.x, q.y, q.z);
        sph.subVectors(q, this.mid).normalize();
        sph.multiplyScalar(0.65).addScaledVector(n, 0.35).normalize();
        this.nor.push(sph.x, sph.y, sph.z);
        this.uv.push((col + pad + u * (1 - 2 * pad)) / COLS, (row + 1 - (pad + t * (1 - 2 * pad))) / ROWS);
        const out = Math.hypot(q.x - this.r.x, q.z - this.r.z);
        const up = Math.min(1, Math.max(0, (q.y - this.r.y) / this.height));
        const ao = (0.5 + 0.5 * Math.pow(up, 0.75)) * (0.82 + 0.18 * Math.min(1, out / this.reach));
        this.col.push(this.tint.r * this.cardTint.r * lit * ao, this.tint.g * this.cardTint.g * lit * ao, this.tint.b * this.cardTint.b * lit * ao);
        this.root.push(this.r.x, this.r.z, this.phase);
        const bend = Math.pow(Math.min(1.3, Math.max(0, (q.y - this.r.y + 0.35 * out) / this.height)), 1.5);
        this.sway.push(bend, phase);
      }
    }
    for (let j = 0; j < rows - 1; j++) {
      const a = first + j * 3;
      this.idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4);
    }
  }

  /** Two cards crossed along `dir`, so a stalk has body seen from any side. */
  crossed(base: THREE.Vector3, dir: THREE.Vector3, len: number, wid: number, cell: number, droop: number, tone = 1): void {
    const a = this.rand() * Math.PI;
    const d = dir.clone().normalize();
    const s1 = flat(a).addScaledVector(d, -flat(a).dot(d)).normalize();
    const s2 = new THREE.Vector3().crossVectors(d, s1).normalize();
    this.card(base, d, s1, len, wid, cell, droop, 0, tone);
    this.card(base, d, s2, len, wid, cell, droop, 0, tone);
  }

  geometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('aRoot', new THREE.Float32BufferAttribute(this.root, 3));
    geo.setAttribute('aSway', new THREE.Float32BufferAttribute(this.sway, 2));
    geo.setIndex(this.idx);
    geo.computeBoundingSphere();
    // (room for the sway)
    geo.boundingSphere!.radius += 0.3;
    return geo;
  }
}

interface Leafy {
  stems: [number, number];
  lean: [number, number];
  height: number;
  nodes: number;
  leaf: [number, number];
  /** The card's width to its length (the leaf's own shape is in the picture: 1 shows it as painted). */
  ratio: number;
  cell: number;
  droop: number;
  fold: number;
  /** One leaf to a node, side to side (sage), instead of pairs turned a quarter each node (basil, mint). */
  alternate: boolean;
}

/** A bushy herb: stems leaning out from the root, leaves standing out from them in pairs, small ones at the tips. */
function leafy(m: Mesher, reach: number, o: Leafy): void {
  const rand = m.rand;
  const n = o.stems[0] + Math.floor(rand() * (o.stems[1] - o.stems[0] + 1));
  for (let k = 0; k < n; k++) {
    const theta = (k / n) * Math.PI * 2 + rand() * 0.7;
    const lean = o.lean[0] + rand() * (o.lean[1] - o.lean[0]);
    const L = o.height * (0.72 + rand() * 0.42);
    // (stems come up all over the soil, not from one point: a bed grown full)
    const start = m.near(reach * 0.45);
    const sd = leaning(theta, lean);
    for (let j = 0; j < o.nodes; j++) {
      const t = (j + 1) / o.nodes;
      const at = start.clone().addScaledVector(sd, L * t);
      at.y -= L * 0.12 * t * t * Math.sin(lean);
      const size = (o.leaf[1] + (o.leaf[0] - o.leaf[1]) * t) * (0.85 + rand() * 0.3);
      const psi = theta + Math.PI / 2 + (o.alternate ? 0 : ((j % 2) * Math.PI) / 2) + (rand() - 0.5) * 0.5;
      const sides = o.alternate ? [j % 2 ? 1 : -1] : [-1, 1];
      for (const side of sides) {
        const ld = flat(psi).multiplyScalar(side * 0.8).addScaledVector(UP, 0.22 + 0.45 * t).addScaledVector(sd, 0.4).normalize();
        m.card(at, ld, across(ld, psi), size, size * o.ratio, o.cell, o.droop, o.fold);
      }
    }
    const tip = start.clone().addScaledVector(sd, L * 1.03);
    for (const side of [-1, 1]) {
      const ld = flat(theta + Math.PI / 2).multiplyScalar(side * 0.4).add(UP).addScaledVector(sd, 0.3).normalize();
      const size = o.leaf[0] * (0.5 + rand() * 0.2);
      m.card(tip, ld, across(ld, theta), size, size * o.ratio, o.cell, o.droop * 0.5, o.fold);
    }
  }
}

/**
 * Cards standing out of the root: `count` of them, `len` long (least, most), leaning `lean` radians (least, most)
 * from upright toward their own side of the clump, `wid` across. Crossed for stalks seen from any side.
 */
function sprigs(m: Mesher, reach: number, count: number, len: [number, number], lean: [number, number], wid: number, cell: number, droop: number, crossed: boolean, spread = 0.35, tone = 1): void {
  const rand = m.rand;
  for (let k = 0; k < count; k++) {
    const base = m.near(reach * spread);
    const off = Math.hypot(base.x - m.r.x, base.z - m.r.z);
    const theta = (off > 0.01 ? Math.atan2(base.z - m.r.z, base.x - m.r.x) : rand() * Math.PI * 2) + (rand() - 0.5) * 0.9;
    const tilt = lean[0] + rand() * (lean[1] - lean[0]) + (off / Math.max(0.05, reach)) * 0.25;
    const d = leaning(theta, tilt);
    const l = len[0] + rand() * (len[1] - len[0]);
    if (crossed) m.crossed(base, d, l, wid, cell, droop, tone);
    else m.card(base, d, across(d, theta), l, wid, cell, droop, 0.25, tone);
  }
}

/** A flower's own leaves: `hex` over its flower's colours, then back to plain. */
function leaves(m: Mesher, hex: number, make: () => void): void {
  m.cardTint.setHex(hex);
  make();
  m.cardTint.setRGB(1, 1, 1);
}

/**
 * Each herb and flower: how tall it grows (for its sway), whether it flowers (butterflies come to it, and a trough
 * of it may have a second flower in its middle), and how a clump of it is made.
 */
const HERBS: Record<HerbId, { height: number; tint: number; flowers: boolean; build: (m: Mesher, reach: number) => void }> = {
  lavender: {
    height: 0.6,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => {
      // grey-green needles low down, then the flower stalks standing up out of them
      sprigs(m, reach, Math.round(20 + reach * 50), [0.16, 0.26], [0.45, 1.05], 0.09, C_NEEDLE, 0.22, false, 0.35, 1.06);
      sprigs(m, reach, Math.round(50 + reach * 120), [0.38, 0.6], [0.04, 0.32], 0.075, C_SPIKE, 0.06, true, 0.55);
    },
  },
  rosemary: {
    height: 0.5,
    tint: 0xd2dfd8,
    flowers: false,
    build: (m, reach) => sprigs(m, reach, Math.round(70 + reach * 150), [0.18, 0.38], [0.05, 0.95], 0.15, C_NEEDLE, 0.12, true, 0.65, 0.95),
  },
  basil: {
    height: 0.36,
    tint: 0xffffff,
    flowers: false,
    build: (m, reach) => leafy(m, reach, { stems: [16, 22], lean: [0.2, 1.15], height: 0.34, nodes: 6, leaf: [0.09, 0.16], ratio: 1, cell: C_BASIL, droop: 0.4, fold: 0.7, alternate: false }),
  },
  mint: {
    height: 0.32,
    tint: 0xffffff,
    flowers: false,
    build: (m, reach) => leafy(m, reach, { stems: [22, 30], lean: [0.15, 1.1], height: 0.3, nodes: 7, leaf: [0.07, 0.12], ratio: 1, cell: C_MINT, droop: 0.3, fold: 0.45, alternate: false }),
  },
  sage: {
    height: 0.36,
    tint: 0xffffff,
    flowers: false,
    build: (m, reach) => leafy(m, reach, { stems: [16, 22], lean: [0.3, 1.15], height: 0.34, nodes: 7, leaf: [0.11, 0.17], ratio: 1, cell: C_SAGE, droop: 0.3, fold: 0.35, alternate: true }),
  },
  parsley: {
    height: 0.32,
    tint: 0xffffff,
    flowers: false,
    build: (m, reach) => sprigs(m, reach, Math.round(30 + reach * 70), [0.22, 0.36], [0.2, 1.15], 0.2, C_PARSLEY, 0.4, false, 0.25),
  },
  chamomile: {
    height: 0.42,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => {
      sprigs(m, reach, Math.round(24 + reach * 40), [0.14, 0.22], [0.4, 1.05], 0.08, C_NEEDLE, 0.25, false, 0.4, 1.18);
      sprigs(m, reach, Math.round(24 + reach * 50), [0.26, 0.4], [0.05, 0.38], 0.2, C_DAISY, 0.04, true, 0.5);
    },
  },
  tansy: {
    height: 0.5,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => {
      sprigs(m, reach, Math.round(18 + reach * 30), [0.2, 0.3], [0.5, 1.15], 0.18, C_PARSLEY, 0.4, false, 0.3, 0.82);
      sprigs(m, reach, Math.round(14 + reach * 30), [0.34, 0.5], [0.05, 0.32], 0.24, C_TANSY, 0.04, true, 0.5);
    },
  },
  calendula: {
    height: 0.45,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => {
      leaves(m, 0xc4e8a8, () => sprigs(m, reach, Math.round(18 + reach * 30), [0.12, 0.2], [0.55, 1.15], 0.15, C_SAGE, 0.35, false, 0.4));
      sprigs(m, reach, Math.round(16 + reach * 36), [0.26, 0.4], [0.05, 0.42], 0.21, C_CALENDULA, 0.05, true, 0.5);
    },
  },
  borage: {
    height: 0.52,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => {
      leaves(m, 0xb8e0a0, () => sprigs(m, reach, Math.round(14 + reach * 24), [0.16, 0.26], [0.6, 1.2], 0.22, C_SAGE, 0.35, false, 0.4));
      sprigs(m, reach, Math.round(12 + reach * 30), [0.32, 0.48], [0.05, 0.45], 0.25, C_BORAGE, 0.06, true, 0.5);
    },
  },
  coneflower: {
    height: 0.62,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => {
      leaves(m, 0xa8d090, () => sprigs(m, reach, Math.round(12 + reach * 20), [0.14, 0.22], [0.6, 1.15], 0.17, C_SAGE, 0.3, false, 0.4));
      sprigs(m, reach, Math.round(12 + reach * 28), [0.42, 0.6], [0.04, 0.3], 0.26, C_CONEFLOWER, 0.04, true, 0.5);
    },
  },
  chives: {
    height: 0.46,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => sprigs(m, reach, Math.round(16 + reach * 34), [0.3, 0.46], [0.04, 0.4], 0.23, C_CHIVES, 0.05, true, 0.5),
  },
  foxglove: {
    height: 0.85,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => {
      leaves(m, 0xd8ecc8, () => sprigs(m, reach, Math.round(12 + reach * 18), [0.16, 0.26], [0.85, 1.3], 0.22, C_BASIL, 0.3, false, 0.35));
      sprigs(m, reach, Math.round(7 + reach * 16), [0.62, 0.88], [0.02, 0.22], 0.23, C_FOXGLOVE, 0.04, true, 0.5);
    },
  },
  poppy: {
    height: 0.56,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => {
      leaves(m, 0xb8ccb0, () => sprigs(m, reach, Math.round(10 + reach * 18), [0.14, 0.22], [0.6, 1.15], 0.17, C_PARSLEY, 0.35, false, 0.35));
      sprigs(m, reach, Math.round(12 + reach * 26), [0.38, 0.56], [0.05, 0.4], 0.27, C_POPPY, 0.05, true, 0.5);
    },
  },
  cornflower: {
    height: 0.56,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => {
      leaves(m, 0xd0dcc8, () => sprigs(m, reach, Math.round(14 + reach * 22), [0.16, 0.26], [0.4, 1.0], 0.09, C_NEEDLE, 0.2, false, 0.4));
      sprigs(m, reach, Math.round(14 + reach * 32), [0.34, 0.5], [0.05, 0.4], 0.22, C_CORNFLOWER, 0.05, true, 0.5);
    },
  },
  yarrow: {
    height: 0.56,
    tint: 0xffffff,
    flowers: true,
    build: (m, reach) => {
      leaves(m, 0xc8e0c0, () => sprigs(m, reach, Math.round(12 + reach * 20), [0.16, 0.24], [0.55, 1.15], 0.16, C_PARSLEY, 0.35, false, 0.35));
      sprigs(m, reach, Math.round(10 + reach * 26), [0.38, 0.55], [0.05, 0.35], 0.27, C_YARROW, 0.04, true, 0.5);
    },
  },
};

// ================================================================ the wind

const [WX, WZ] = GROUND.wind;
const WIND_GLSL = /* glsl */ `
attribute vec3 aRoot;
attribute vec2 aSway;
uniform float uTime;
uniform float uWindStrength;
uniform vec4 uPart;
uniform vec3 uHerbWind;
// A point of a herb (world), moved by the wind: the soil stays, the tops go furthest. The whole bed leans with the
// wave that crosses the lawn, each clump sways in its own time, each leaf trembles; and they lean out of her way.
vec3 herbWind( vec3 p ) {
  float b = aSway.x;
  vec2 dir = vec2( ${WX.toFixed(4)}, ${WZ.toFixed(4)} );
  vec2 side = vec2( -dir.y, dir.x );
  float t = uTime * uHerbWind.z;
  float wave = 0.5 + 0.5 * sin( dot( aRoot.xy, dir ) * 0.45 - t * 1.3 );
  float own = sin( t * 2.1 + aRoot.z * 6.2832 ) * 0.6 + sin( t * 3.4 + aRoot.z * 19.0 + aSway.y * 1.7 ) * 0.3;
  float sway = ( wave * 0.75 + own * 0.55 - 0.3 ) * uWindStrength;
  vec3 o = vec3( 0.0 );
  o.xz += ( dir * sway + side * own * 0.4 * uWindStrength ) * uHerbWind.x * b;
  o.y -= abs( sway ) * uHerbWind.x * 0.3 * b;
  float f = sin( t * 7.7 + aSway.y * 43.0 ) * 0.6 + sin( t * 12.3 + aSway.y * 77.0 ) * 0.4;
  o += vec3( f, 0.6 * f, -0.8 * f ) * uHerbWind.y * b * ( 0.35 + 0.65 * uWindStrength );
  vec2 away = p.xz - uPart.xy;
  float d = length( away );
  float push = uPart.w * b * ( 1.0 - smoothstep( uPart.z * 0.3, uPart.z, d ) );
  o.xz += away / max( d, 0.001 ) * push;
  o.y -= push * 0.4;
  return p + o;
}
`;
const PROJECT = THREE.ShaderChunk.project_vertex.replace(
  'mvPosition = modelViewMatrix * mvPosition;',
  'mvPosition = viewMatrix * vec4( herbWind( ( modelMatrix * mvPosition ).xyz ), 1.0 );',
);

type Uniforms = Record<string, THREE.IUniform>;

/**
 * The herbs' material: the picture cut out, coloured by each card's colour, drawn from both sides and lit as the
 * round of its clump (a card's back is not dark: its normal is the clump's). Sun behind a leaf comes through it.
 */
function herbMaterial(map: THREE.Texture, uniforms: Uniforms): THREE.MeshStandardMaterial {
  const mat = seeThrough(new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.78, metalness: 0 }));
  const theirs = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    theirs.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms, { uThrough: { value: 0.85 } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${WIND_GLSL}`).replace('#include <project_vertex>', PROJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uThrough;')
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
      .replace(
        '#include <lights_physical_pars_fragment>',
        `#include <lights_physical_pars_fragment>
        void RE_Direct_Herb( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
          RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
          float back = saturate( dot( -geometryNormal, directLight.direction ) );
          float toward = pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 3.0 );
          reflectedLight.directDiffuse += material.diffuseColor * directLight.color * back * ( 0.3 + 0.9 * toward ) * uThrough;
        }
        #undef RE_Direct
        #define RE_Direct RE_Direct_Herb`,
      );
  };
  mat.customProgramCacheKey = () => 'wildbond-herbs';
  return mat;
}

/** Their shadows sway with them. */
function herbDepth(map: THREE.Texture, uniforms: Uniforms): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.45, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${WIND_GLSL}`).replace('#include <project_vertex>', PROJECT);
  };
  mat.customProgramCacheKey = () => 'wildbond-herbs-depth';
  return mat;
}

// ================================================================ the garden

export class HerbGarden {
  readonly group = new THREE.Group();
  private readonly uniforms = {
    uTime: { value: 0 },
    uWindStrength: { value: 1 },
    uPart: { value: new THREE.Vector4(0, 0, HERB_GARDEN.part.radius, HERB_GARDEN.part.push) },
    uHerbWind: { value: new THREE.Vector3(HERB_GARDEN.wind.sway, HERB_GARDEN.wind.flutter, HERB_GARDEN.wind.speed) },
  };
  /** How many leaves, sprigs and stalks (cards) the herbs are made of. */
  readonly cards: number;

  constructor(private readonly heightAt: (x: number, z: number) => number) {
    this.group.name = 'herbGarden';
    const G = HERB_GARDEN;
    const m = new Mesher(mulberry32(G.layout.seed * 31 + 7));
    const tint = new THREE.Color();
    for (const b of gardenLayout().beds) {
      const box = G.boxes[b.kind];
      const soil = this.heightAt(b.x, b.z) - G.sink + box.top * G.scale;
      // a box holds one clump; a trough three in a line (the middle one its second flower, if it has one)
      const along = b.kind === 'long' ? [-0.56, 0, 0.56] : [0];
      // (each reaching a little past the soil, over the rim, as a bed grown full does)
      const reach = b.kind === 'long' ? 0.34 : box.soil[0] * G.scale * 1.18;
      for (const a of along) {
        const H = HERBS[a === 0 && b.second ? b.second : b.herb];
        const j = (m.rand() - 0.5) * 0.06;
        const root = new THREE.Vector3(b.x + Math.cos(b.turn) * (a + j), soil, b.z - Math.sin(b.turn) * (a + j));
        tint.setHex(H.tint).multiply(new THREE.Color(0.92 + m.rand() * 0.16, 0.92 + m.rand() * 0.16, 0.92 + m.rand() * 0.16));
        m.clump(root, H.height, reach, tint);
        H.build(m, reach);
      }
    }
    this.cards = m.idx.length / 12;
    const map = herbAtlas();
    const mesh = new THREE.Mesh(m.geometry(), herbMaterial(map, this.uniforms));
    mesh.customDepthMaterial = herbDepth(map, this.uniforms);
    mesh.name = 'herbGarden:herbs';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** The boxes and the stones round them (the herbs are there already). */
  async load(): Promise<void> {
    const G = HERB_GARDEN;
    const beds = gardenLayout().beds;
    const draco = new DRACOLoader().setDecoderPath('./draco/');
    const loader = new GLTFLoader().setDRACOLoader(draco);
    try {
      const kinds: BoxKind[] = ['square', 'long'];
      const gltfs = await Promise.all(kinds.map((k) => loader.loadAsync(`${YARD.files}${G.files[k]}.glb`)));
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const p = new THREE.Vector3();
      const sc = new THREE.Vector3(G.scale, G.scale, G.scale);
      kinds.forEach((kind, i) => {
        const mine = beds.filter((b) => b.kind === kind);
        if (!mine.length) return;
        const scene = gltfs[i].scene;
        scene.updateMatrixWorld(true);
        scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          // matte, like the rest of the yard: no sky is reflected here
          if (mat.isMeshStandardMaterial) {
            mat.metalness = 0;
            mat.metalnessMap = null;
          }
          const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, mine.length);
          inst.name = `herbGarden:${kind}`;
          mine.forEach((b, k) => {
            p.set(b.x, this.heightAt(b.x, b.z) - G.sink, b.z);
            q.setFromAxisAngle(UP, b.turn);
            inst.setMatrixAt(k, m.compose(p, q, sc).multiply(mesh.matrixWorld));
          });
          inst.castShadow = true;
          inst.receiveShadow = true;
          inst.computeBoundingSphere();
          this.group.add(inst);
        });
      });
      const stones = await loadStones();
      for (const mesh of stoneMeshes(stones, this.edging())) {
        mesh.name = 'herbGarden:edging';
        this.group.add(mesh);
      }
    } finally {
      draco.dispose();
    }
  }

  /** The edging stones, end to end round the beds' ground, `pad` out, with its corners rounded. */
  private edging(): THREE.Matrix4[] {
    const E = HERB_GARDEN.edging;
    const L = gardenLayout();
    const rand = mulberry32(HERB_GARDEN.layout.seed + 101);
    const cx = (L.x0 + L.x1) / 2;
    const cz = (L.z0 + L.z1) / 2;
    const hx = (L.x1 - L.x0) / 2 + E.pad;
    const hz = (L.z1 - L.z0) / 2 + E.pad;
    const rc = Math.min(E.corner, hx, hz);
    // the line, a point every 2 cm, clockwise (seen from above, north up) from the middle of the north side
    const pts: [number, number][] = [];
    const line = (ax: number, az: number, bx: number, bz: number) => {
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.02));
      for (let k = 0; k < n; k++) pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    };
    const arc = (ox: number, oz: number, a0: number, a1: number) => {
      const n = Math.max(2, Math.ceil((rc * Math.abs(a1 - a0)) / 0.02));
      for (let k = 0; k < n; k++) {
        const a = a0 + ((a1 - a0) * k) / n;
        pts.push([ox + Math.cos(a) * rc, oz + Math.sin(a) * rc]);
      }
    };
    line(cx, cz - hz, cx + hx - rc, cz - hz);
    arc(cx + hx - rc, cz - hz + rc, -Math.PI / 2, 0);
    line(cx + hx, cz - hz + rc, cx + hx, cz + hz - rc);
    arc(cx + hx - rc, cz + hz - rc, 0, Math.PI / 2);
    line(cx + hx - rc, cz + hz, cx - hx + rc, cz + hz);
    arc(cx - hx + rc, cz + hz - rc, Math.PI / 2, Math.PI);
    line(cx - hx, cz + hz - rc, cx - hx, cz - hz + rc);
    arc(cx - hx + rc, cz - hz + rc, Math.PI, Math.PI * 1.5);
    line(cx - hx + rc, cz - hz, cx, cz - hz);
    const at = (s: number): [number, number, number, number] => {
      const i = Math.min(pts.length - 1, Math.max(0, Math.round(s / 0.02)));
      const [ax, az] = pts[Math.max(0, i - 2)];
      const [bx, bz] = pts[Math.min(pts.length - 1, i + 2)];
      return [pts[i][0], pts[i][1], bx - ax, bz - az];
    };
    const total = (pts.length - 1) * 0.02;
    const out: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    for (let s = 0; s < total; ) {
      const long = E.long[0] + rand() * (E.long[1] - E.long[0]);
      const wide = E.wide[0] + rand() * (E.wide[1] - E.wide[0]);
      const [x, z, tx, tz] = at(s + long / 2);
      const flip = rand() < 0.5 ? Math.PI : 0;
      const yaw = Math.atan2(-tz, tx) + flip + (rand() - 0.5) * 0.25;
      const tipped = (rand() - 0.5) * 0.12;
      s += long + E.gap;
      // the walkways come out here: no stone across them
      const northSide = z < cz - hz + 0.05;
      const eastSide = x > cx + hx - 0.05;
      if ((northSide && L.northOpening !== null && Math.abs(x - L.northOpening) < E.opening / 2) || (eastSide && L.eastOpenings.some((o) => Math.abs(z - o) < E.opening / 2))) continue;
      q.setFromEuler(e.set(tipped, yaw, (rand() - 0.5) * 0.12, 'YXZ'));
      out.push(new THREE.Matrix4().compose(new THREE.Vector3(x, this.heightAt(x, z) + 0.01, z), q, new THREE.Vector3(long / 2, wide * E.tall, wide / 2)));
    }
    return out;
  }

  /** Every bed in flower, for butterflies (a trough counts for more than a box). */
  flowerPatches(): FlowerPatch[] {
    return gardenLayout()
      .beds.filter((b) => HERBS[b.herb].flowers || (b.second && HERBS[b.second].flowers))
      .map((b) => ({ x: b.x, z: b.z, flowers: b.kind === 'long' ? 18 : 10 }));
  }

  /** Each frame: the grass's wind, and where Meshy is (the herbs part round her). */
  update(focus: THREE.Vector3, windTime: number, windStrength: number): void {
    this.uniforms.uTime.value = windTime;
    this.uniforms.uWindStrength.value = windStrength;
    this.uniforms.uPart.value.x = focus.x;
    this.uniforms.uPart.value.y = focus.z;
  }
}

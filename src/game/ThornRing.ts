import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ELEMENT_COLORS, RING_LOOK, type ElementKey } from './data';
import { canopyMaterial } from './Canopy';
import { borrowedStoneMaterial, borrowedStones } from './Borrowed';
import { applyPbr, mulberry32, seeThrough } from './sceneUtil';

/**
 * Thornmaw's ring, dressed (RING_LOOK): the worn stone dais in its middle with Thornmaw's three runes, and the thorn
 * vines along its rim. Both made in code, each from its own seed, so the ring is the same ring every time.
 */

const TAU = Math.PI * 2;
const lerp = (r: readonly [number, number], t: number) => r[0] + (r[1] - r[0]) * t;

// ------------------------------------------------------------------ the dais

export interface RingHeart {
  group: THREE.Group;
  /** The runes' glow, for their slow breath. */
  runes: THREE.MeshBasicMaterial[];
  /** The standing stones' footprints, to bump into. */
  stones: { x: number; z: number; r: number }[];
  /** The height of its top, to walk on. */
  top: number;
}

/**
 * A low dais of worn stone in the ring's middle: a round slab in a ring of blocks and an outer ring of blocks, every
 * block a little off true (its own height, tilt and settling), a few of the outer ones gone. Thornmaw's three runes
 * (fire, water, lightning) are cut into the outer ring on the bearings of the rune circle's stones (north, then a
 * third of the way round each time), glowing faintly. Standing stones lean round it, one fallen, and rubble lies about.
 */
export function ringHeart(at: { x: number; y: number; z: number }, glyph: (e: ElementKey) => THREE.Texture): RingHeart {
  const H = RING_LOOK.heart;
  const rand = mulberry32(4471);
  const group = new THREE.Group();
  group.name = 'ring:heart';
  group.position.set(at.x, at.y, at.z);

  // ---- the blocks
  const parts: THREE.BufferGeometry[] = [];
  const stone = new THREE.Color(0xd6d0c2);
  const moss = new THREE.Color(0x6f7d45);
  const c = new THREE.Color();
  const centroid = new THREE.Vector3();
  const block = (shape: THREE.Shape, height: number) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.03, bevelSegments: 1, curveSegments: 4 });
    g.rotateX(-Math.PI / 2);
    // each block a little off true, about its own middle, and settled into the ground a little
    g.computeBoundingBox();
    g.boundingBox!.getCenter(centroid);
    g.translate(-centroid.x, 0, -centroid.z);
    g.rotateX((rand() - 0.5) * 0.06);
    g.rotateZ((rand() - 0.5) * 0.06);
    g.translate(centroid.x, -0.03 - rand() * 0.04, centroid.z);
    // its own shade, some greened with moss
    c.copy(stone).multiplyScalar(0.78 + rand() * 0.3).lerp(moss, rand() < 0.35 ? 0.2 + rand() * 0.35 : rand() * 0.08);
    const n = g.getAttribute('position').count;
    const colour = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colour.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    parts.push(g);
  };
  // the round slab in the middle, its edge not quite round
  const disc = new THREE.Shape();
  for (let k = 0; k <= 22; k++) {
    const a = (k / 22) * TAU;
    const r = H.inner * (0.96 + rand() * 0.06);
    if (k === 0) disc.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else disc.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  block(disc, H.height * 1.08);
  // two rings of blocks; the runes' bearings (north, then each third of the way round) are never the missing ones
  const mid = (H.inner + H.radius) / 2;
  const bands: [number, number][] = [
    [H.inner + 0.06, mid + 0.02],
    [mid + 0.08, H.radius],
  ];
  const runeAt = [0, 120, 240].map((d) => (d * Math.PI) / 180);
  // (a bearing a on the dais: x = sin a, z = -cos a; in the shape's own plane that is (sin a, cos a))
  const bearing = (x: number, y: number) => Math.atan2(x, y);
  const offRunes = (a: number) => runeAt.every((r) => Math.abs(Math.atan2(Math.sin(a - r), Math.cos(a - r))) > 0.45);
  let gone = 0;
  bands.forEach(([r0, r1], ring) => {
    const n = H.rings[ring];
    const a0 = rand() * TAU;
    for (let j = 0; j < n; j++) {
      const gap = 0.035;
      const from = a0 + (j / n) * TAU + gap / 2 + (rand() - 0.5) * 0.04;
      const to = a0 + ((j + 1) / n) * TAU - gap / 2 + (rand() - 0.5) * 0.04;
      const outer = r1 * (ring === 1 ? 0.93 + rand() * 0.1 : 1);
      const inner = r0 + rand() * 0.03;
      const midA = (from + to) / 2;
      // some of the outer ones are gone, grass in their places
      if (ring === 1 && gone < H.missing && rand() < H.missing / n + 0.08 && offRunes(bearing(Math.cos(midA), Math.sin(midA)))) {
        gone++;
        continue;
      }
      const shape = new THREE.Shape();
      shape.moveTo(Math.cos(from) * inner, Math.sin(from) * inner);
      for (let k = 0; k <= 4; k++) {
        const a = from + ((to - from) * k) / 4;
        shape.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      }
      for (let k = 4; k >= 0; k--) {
        const a = from + ((to - from) * k) / 4;
        shape.lineTo(Math.cos(a) * inner, Math.sin(a) * inner);
      }
      block(shape, H.height * (0.78 + rand() * 0.34) * (ring === 1 && rand() < 0.25 ? 0.65 : 1));
    }
  });
  // (the forest's rock photograph, as its boulders wear)
  const daisMat = seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0 }), 'rock', 0.55));
  const dais = new THREE.Mesh(mergeGeometries(parts, false)!, daisMat);
  dais.name = 'ring:dais';
  dais.castShadow = dais.receiveShadow = true;
  group.add(dais);
  for (const p of parts) p.dispose();

  // ---- Thornmaw's three runes, cut into the outer ring
  const runes: THREE.MeshBasicMaterial[] = [];
  (['fire', 'water', 'electric'] as ElementKey[]).forEach((el, i) => {
    const a = runeAt[i];
    const r = (bands[1][0] + bands[1][1]) / 2 - 0.05;
    const mat = new THREE.MeshBasicMaterial({ map: glyph(el), color: ELEMENT_COLORS[el], transparent: true, opacity: H.runes.glow, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const rune = new THREE.Mesh(new THREE.PlaneGeometry(H.runes.size, H.runes.size), mat);
    rune.rotation.set(-Math.PI / 2, 0, -a);
    rune.position.set(Math.sin(a) * r, H.height - 0.02, -Math.cos(a) * r);
    rune.name = `ring:rune:${el}`;
    group.add(rune);
    runes.push(mat);
  });

  // ---- standing stones round it, leaning, one fallen; rubble about it
  const kinds = borrowedStones();
  const sizes = kinds.map((g) => {
    g.computeBoundingBox();
    return g.boundingBox!.getSize(new THREE.Vector3());
  });
  const stoneMat = borrowedStoneMaterial();
  const stones: RingHeart['stones'] = [];
  const fallen = Math.floor(rand() * H.stones);
  for (let i = 0; i < H.stones; i++) {
    const k = Math.floor(rand() * kinds.length);
    const a = ((i + 0.5 + (rand() - 0.5) * 0.7) / H.stones) * TAU;
    const r = lerp(H.stoneAt, rand());
    const tall = lerp(H.stoneHeight, rand());
    const wide = 0.38 + rand() * 0.24;
    const deep = 0.28 + rand() * 0.16;
    const s = sizes[k];
    const m = new THREE.Mesh(kinds[k], stoneMat);
    m.scale.set(wide / s.x, tall / s.y, deep / s.z);
    const x = Math.sin(a) * r;
    const z = -Math.cos(a) * r;
    if (i === fallen) {
      // lying on its side, half in the grass
      m.rotation.set(0, rand() * TAU, Math.PI / 2 - 0.15);
      m.position.set(x, wide * 0.3 - 0.08, z);
    } else {
      m.rotation.set((rand() - 0.5) * 0.25, rand() * TAU, (rand() - 0.5) * 0.45);
      m.position.set(x, -0.12, z);
    }
    m.castShadow = m.receiveShadow = true;
    m.name = 'ring:stone';
    group.add(m);
    stones.push({ x: at.x + x, z: at.z + z, r: Math.max(wide, deep) * 0.55 + (i === fallen ? tall * 0.25 : 0) });
  }
  for (let i = 0; i < H.rubble; i++) {
    const k = Math.floor(rand() * kinds.length);
    const s = sizes[k];
    const size = 0.1 + rand() * rand() * 0.28;
    const a = rand() * TAU;
    const r = H.radius + 0.2 + rand() * 2.4;
    const m = new THREE.Mesh(kinds[k], stoneMat);
    m.scale.set(size / s.x, (size * (0.5 + rand() * 0.4)) / s.y, (size * (0.7 + rand() * 0.5)) / s.z);
    m.rotation.set((rand() - 0.5) * 0.6, rand() * TAU, (rand() - 0.5) * 0.6);
    m.position.set(Math.sin(a) * r, -size * 0.2, -Math.cos(a) * r);
    m.receiveShadow = true;
    m.name = 'ring:rubble';
    group.add(m);
  }
  return { group, runes, stones, top: at.y + H.height };
}

// ------------------------------------------------------------------ the vines

interface Buffers {
  pos: number[];
  nor: number[];
  uv: number[];
  col: number[];
  idx: number[];
}
const buffers = (): Buffers => ({ pos: [], nor: [], uv: [], col: [], idx: [] });

function geometry(b: Buffers, uv = true): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setIndex(b.idx);
  g.computeBoundingSphere();
  return g;
}

/** A tube along `curve`, `r0` thick at its foot and thinning to `r1`; its colour darker at the foot. */
function tube(b: Buffers, curve: THREE.Curve<THREE.Vector3>, rows: number, sides: number, r0: number, r1: number, colour: THREE.Color): void {
  const frames = curve.computeFrenetFrames(rows, false);
  const first = b.pos.length / 3;
  const along = curve.getLength();
  const c = new THREE.Color();
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    const p = curve.getPointAt(t);
    const r = r0 + (r1 - r0) * t;
    c.copy(colour).multiplyScalar(0.8 + 0.25 * Math.sin(t * Math.PI));
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * TAU;
      const n = frames.normals[j].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[j], Math.sin(a));
      b.pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      b.nor.push(n.x, n.y, n.z);
      b.uv.push(i / sides, t * along * 2);
      b.col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < sides; i++) {
      const a = first + j * (sides + 1) + i;
      const d = a + sides + 1;
      b.idx.push(a, d, a + 1, a + 1, d, d + 1);
    }
  }
}

/** A thorn: a four-sided cone from `base` (on the vine's skin) to `tip`, `r` across at its foot. */
function thorn(b: Buffers, base: THREE.Vector3, tip: THREE.Vector3, r: number, colour: THREE.Color): void {
  const axis = tip.clone().sub(base).normalize();
  const side = new THREE.Vector3(1, 0, 0).cross(axis);
  if (side.lengthSq() < 1e-4) side.set(0, 0, 1).cross(axis);
  side.normalize();
  const up = axis.clone().cross(side);
  const first = b.pos.length / 3;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU;
    const n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
    b.pos.push(base.x + n.x * r, base.y + n.y * r, base.z + n.z * r);
    b.nor.push(n.x, n.y, n.z);
    b.col.push(colour.r * 0.85, colour.g * 0.85, colour.b * 0.85);
  }
  b.pos.push(tip.x, tip.y, tip.z);
  b.nor.push(axis.x, axis.y, axis.z);
  b.col.push(colour.r * 1.15, colour.g * 1.12, colour.b * 1.05);
  for (let k = 0; k < 4; k++) b.idx.push(first + k, first + ((k + 1) % 4), first + 4);
}

/** A small wild rose: five rounded petals round a yellow heart, facing `face`. */
function rose(b: Buffers, at: THREE.Vector3, face: THREE.Vector3, size: number, petal: THREE.Color, rand: () => number): void {
  const n = face.clone().normalize();
  const x = new THREE.Vector3(1, 0, 0).cross(n);
  if (x.lengthSq() < 1e-4) x.set(0, 0, 1).cross(n);
  x.normalize();
  const y = n.clone().cross(x);
  const heart = new THREE.Color(0xf2c84b);
  const turn = rand() * TAU;
  const add = (p: THREE.Vector3, c: THREE.Color) => {
    b.pos.push(p.x, p.y, p.z);
    b.nor.push(n.x, n.y, n.z);
    b.col.push(c.r, c.g, c.b);
    return b.pos.length / 3 - 1;
  };
  const centre = add(at.clone().addScaledVector(n, size * 0.12), heart);
  for (let k = 0; k < 5; k++) {
    const a0 = turn + (k / 5) * TAU;
    // a petal: a fan of three points out from the heart, cupped a little
    const pts = [-0.32, 0, 0.32].map((da) => {
      const a = a0 + da;
      const reach = size * (da === 0 ? 1 : 0.82);
      return at.clone().addScaledVector(x, Math.cos(a) * reach).addScaledVector(y, Math.sin(a) * reach).addScaledVector(n, size * 0.18);
    });
    const c = petal.clone().multiplyScalar(0.92 + rand() * 0.14);
    const i0 = add(pts[0], c);
    const i1 = add(pts[1], c);
    const i2 = add(pts[2], c);
    b.idx.push(centre, i0, i1, centre, i1, i2);
  }
}

/**
 * The thorn vines along the rim of the ring, standing `base` high in the group's frame so the group can be raised
 * from its foot (they rise into the fight's wall). No two alike: each its own span, height, thickness, turn and lean,
 * some half buried, some broken off in the air, the spacing uneven; each with thorns along it, leaves, and on some a
 * few small wild roses. A thinner tendril winds round some of them.
 */
export function thornVines(centre: { x: number; z: number }, radius: number, ground: (x: number, z: number) => number, base: number): THREE.Group {
  const V = RING_LOOK.vines;
  const rand = mulberry32(7331);
  const wood = buffers();
  const spikes = buffers();
  const leaves = buffers();
  const flowers = buffers();
  const barkA = new THREE.Color(0x5e4a33);
  const barkB = new THREE.Color(0x59683a);
  const thornCol = new THREE.Color(0xb59a6a);
  const leafA = new THREE.Color(0x2f4a22);
  const leafB = new THREE.Color(0x6f8a3a);
  const petals = [new THREE.Color(0xf0a3b6), new THREE.Color(0xf6efe4), new THREE.Color(0xa8263c), new THREE.Color(0xe98aa0)];
  const vineCol = new THREE.Color();
  const leafCol = new THREE.Color();
  const p = new THREE.Vector3();
  const T = new THREE.Vector3();
  const d = new THREE.Vector3();
  const cellW = 1 / 4;
  const inset = 0.004;
  let a = rand() * 0.2;
  let made = 0;
  const step = TAU / V.count;
  while (a < TAU - step * 0.3) {
    // uneven spacing: now crowded, now a gap
    a += step * (rand() < 0.2 ? 1.8 + rand() * 1.4 : 0.35 + rand() * 0.9);
    if (a >= TAU) break;
    made++;
    // (bearing a: x = sin a, z = cos a; the way in is south, a = 0, the way out north, a = π)
    const gateOff = Math.min(Math.abs(Math.atan2(Math.sin(a), Math.cos(a))), Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))));
    const atGate = gateOff < V.gate;
    const r = radius + (rand() - 0.5) * V.spread;
    const cx = centre.x + Math.sin(a) * r;
    const cz = centre.z + Math.cos(a) * r;
    const k = rand();
    const span = lerp(V.span, k) * (atGate ? 0.7 : 1);
    const height = lerp(V.height, rand()) * (0.65 + 0.35 * k) * (atGate ? 0.4 : 1);
    // its line on the ground: along the rim, turned a little or a lot
    const yaw = a + Math.PI / 2 + (rand() - 0.5) * 2 * V.turn;
    const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const perp = new THREE.Vector3(dir.z, 0, -dir.x);
    const lean = (rand() - 0.5) * 2 * V.lean * (atGate ? 1.6 : 1);
    const sink = rand() < V.buried || atGate ? height * (0.3 + rand() * 0.35) : 0.03;
    const broken = rand() < V.broken;
    const upto = broken ? 0.5 + rand() * 0.3 : 1;
    const wobble = rand() * 10;
    const pts: THREE.Vector3[] = [];
    const n = 9;
    for (let s = 0; s <= n; s++) {
      const t = (s / n) * upto;
      const alongT = (t - 0.5) * span;
      const up = Math.sin(t * Math.PI) * height;
      const sway = (Math.sin(t * 5.3 + wobble) * 0.5 + Math.sin(t * 11.7 + wobble * 2) * 0.25) * span * 0.06;
      const px = cx + dir.x * alongT + perp.x * (up * Math.sin(lean) + sway);
      const pz = cz + dir.z * alongT + perp.z * (up * Math.sin(lean) + sway);
      let py = ground(px, pz) - base - sink + up * Math.cos(lean);
      // a broken end droops a little
      if (broken && s === n) py -= height * 0.12;
      pts.push(new THREE.Vector3(px - centre.x, py, pz - centre.z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const thick = lerp(V.thick, Math.pow(rand(), 0.8)) * (atGate ? 0.75 : 1);
    vineCol.copy(barkA).lerp(barkB, rand() * 0.7).multiplyScalar(0.85 + rand() * 0.3);
    tube(wood, curve, 16, 6, thick, thick * (broken ? 0.55 : 0.35), vineCol);
    // one or two thinner tendrils winding round it: a tangle, not one wire
    const tendrils = 1 + (rand() < 0.55 ? 1 : 0);
    for (let w = 0; w < tendrils; w++) {
      const turns = 1.5 + rand() * 2.5;
      const twist = rand() * TAU;
      const frames = curve.computeFrenetFrames(24, false);
      const wind: THREE.Vector3[] = [];
      for (let s = 0; s <= 24; s++) {
        const t = s / 24;
        const q = curve.getPointAt(t);
        const ang = twist + t * TAU * turns;
        const off = thick * (1.3 + w * 0.5);
        wind.push(q.clone().addScaledVector(frames.normals[s], Math.cos(ang) * off).addScaledVector(frames.binormals[s], Math.sin(ang) * off));
      }
      tube(wood, new THREE.CatmullRomCurve3(wind), 24, 4, thick * (0.42 - w * 0.1), thick * 0.2, vineCol.clone().multiplyScalar(1.05 + w * 0.1));
    }
    const length = curve.getLength();
    // thorns, every so often, pointing every way off the vine and hooked a little toward its tip
    for (let s = lerp(V.thornEvery, rand()) * 0.5; s < length; s += lerp(V.thornEvery, rand())) {
      const t = s / length;
      curve.getPointAt(t, p);
      curve.getTangentAt(t, T);
      d.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(T).normalize();
      const rr = thick + (thick * (broken ? 0.55 : 0.35) - thick) * t;
      const len = rr * (2.6 + rand() * 2.4) + 0.03;
      const foot = p.clone().addScaledVector(d, rr * 0.8);
      thorn(spikes, foot, foot.clone().addScaledVector(d, len).addScaledVector(T, len * 0.3), rr * 0.45, thornCol);
    }
    // leaves: sprigs from the canopy's leaf picture, off the vine every so often
    for (let s = lerp(V.leafEvery, rand()) * 0.6; s < length; s += lerp(V.leafEvery, rand())) {
      const t = s / length;
      curve.getPointAt(t, p);
      curve.getTangentAt(t, T);
      const pairs = 1 + Math.floor(rand() * 2.6);
      for (let q = 0; q < pairs; q++) {
        d.set(rand() - 0.5, rand() * 0.8, rand() - 0.5).cross(T).normalize();
        if (d.y < -0.2) d.y = -d.y;
        const size = 0.18 + rand() * 0.18;
        const stem = d.clone().addScaledVector(T, (rand() - 0.5) * 0.8).normalize();
        const face = stem.clone().cross(T).normalize();
        if (face.y < 0) face.negate();
        const side = stem.clone().cross(face).normalize();
        const foot = p.clone().addScaledVector(d, thick);
        const mid = foot.clone().addScaledVector(stem, size * 0.45);
        const cell = Math.floor(rand() * 4);
        const u0 = cell * cellW + inset;
        const u1 = (cell + 1) * cellW - inset;
        leafCol.copy(leafA).lerp(leafB, rand()).multiplyScalar(0.85 + rand() * 0.3);
        const first = leaves.pos.length / 3;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          leaves.pos.push(mid.x + (side.x * sx + stem.x * sy) * size * 0.5, mid.y + (side.y * sx + stem.y * sy) * size * 0.5, mid.z + (side.z * sx + stem.z * sy) * size * 0.5);
          leaves.nor.push(face.x, face.y, face.z);
          leaves.uv.push(u0 + ((sx + 1) / 2) * (u1 - u0), sy < 0 ? 0.5 - inset : inset);
          leaves.col.push(leafCol.r, leafCol.g, leafCol.b);
        }
        leaves.idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
    }
    // a few small wild roses on some of them
    if (rand() < V.flowerShare) {
      const petal = petals[Math.floor(rand() * petals.length)];
      const count = 2 + Math.floor(rand() * 4);
      for (let f = 0; f < count; f++) {
        const t = 0.2 + rand() * 0.6 * upto;
        curve.getPointAt(Math.min(1, t), p);
        curve.getTangentAt(Math.min(1, t), T);
        // facing up and out, at right angles to the vine
        d.set(rand() - 0.5, 1.2, rand() - 0.5);
        d.addScaledVector(T, -d.dot(T)).normalize();
        rose(flowers, p.clone().addScaledVector(d, thick * 1.1), d, 0.06 + rand() * 0.06, petal, rand);
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'rune:thornRing';
  group.position.set(centre.x, base, centre.z);
  const woodMat = seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92, metalness: 0 }), 'bark', 0.5, 1));
  const thornMat = seeThrough(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, flatShading: true }));
  const flowerMat = seeThrough(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, side: THREE.DoubleSide }));
  const meshes: [THREE.BufferGeometry, THREE.Material, string][] = [
    [geometry(wood), woodMat, 'thorn:vines'],
    [geometry(spikes, false), thornMat, 'thorn:thorns'],
    [geometry(leaves), canopyMaterial(), 'thorn:leaves'],
    [geometry(flowers, false), flowerMat, 'thorn:roses'],
  ];
  for (const [geo, mat, name] of meshes) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = name !== 'thorn:roses';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.userData.count = made;
  return group;
}

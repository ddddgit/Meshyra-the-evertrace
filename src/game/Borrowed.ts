import * as THREE from 'three';
import { BORROWED, CANOPY, LOOK, WOODS } from './data';
import { growCanopy } from './Canopy';
import { applyPbr, seeThrough } from './sceneUtil';
import { stoneGeometry } from '../vendor/painted-valley/valley/dressing.js';
import { growTree, leafTexture } from '../vendor/painted-valley/valley/trees.js';

/**
 * Shapes borrowed from Chapter 2's painted valley (src/vendor/painted-valley) and re-dressed for Chapter 1.
 *
 * The valley makes its trees, boulders and water in code and paints them with shaders of its own: flat colour,
 * its own sun and sky, its own haze, drawn through its own frame. None of that belongs in the forest. So only the
 * shapes are taken — the broadleaf trees grown by `growTree`, the cut boulders of `stoneGeometry`, the way its
 * tarn is painted — and each is given what everything else in Chapter 1 has: the forest's bark and rock
 * photographs, its dark quiet greens, real light and shadow from its low sun, and its mist.
 */

// ------------------------------------------------------------------ trees

export interface BorrowedTree {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  /** The valley's dark balls under its leaf sprays (its own trees only: Chapter 1's tiered crowns have none). */
  core?: THREE.BufferGeometry;
  /** Radius of the crown and of the bole at the ground, and the tree's height, before scaling. */
  crown: number;
  girth: number;
  height: number;
  /** A willow's hanging branches: drawn with the leaves. */
  strands?: THREE.BufferGeometry;
}

let trees: BorrowedTree[] | null = null;

/** The valley's four trees (the great old one first, then its three smaller kinds), as Chapter 1 geometry. */
export function borrowedTrees(): BorrowedTree[] {
  if (trees) return trees;
  const cards = BORROWED.cards;
  const specs = [
    { seed: 11, trunk: 3.6, girth: 0.92, crown: 11.5, rise: 12.5, limbs: 6, clump: 2.7, fill: 26, cards: Math.round(92 * cards), spray: 1.05 },
    { seed: 23, trunk: 2.6, girth: 0.42, crown: 5.6, rise: 8.2, limbs: 4, clump: 1.9, fill: 9, cards: Math.round(48 * cards), spray: 1.15 },
    { seed: 37, trunk: 3.3, girth: 0.36, crown: 4.6, rise: 9.6, limbs: 4, clump: 1.7, fill: 10, cards: Math.round(48 * cards), spray: 1.1 },
    { seed: 51, trunk: 2.2, girth: 0.5, crown: 6.6, rise: 7.2, limbs: 5, clump: 2.1, fill: 8, cards: Math.round(48 * cards), spray: 1.15 },
  ];
  trees = specs.map((spec) => grow(spec, BORROWED.leafDeep, BORROWED.leafLit));
  return trees;
}

interface GrowSpec {
  seed: number;
  trunk: number;
  girth: number;
  crown: number;
  rise: number;
  limbs: number;
  clump: number;
  fill: number;
  cards: number;
  spray: number;
}

/** One of the valley's grown trees as Chapter 1 geometry, its leaves coloured between `leafDeep` (inside the crown) and `leafLit`. */
function grow({ seed, ...o }: GrowSpec, leafDeep: number, leafLit: number): BorrowedTree {
  const deep = new THREE.Color(leafDeep);
  const lit = new THREE.Color(leafLit);
  const c = new THREE.Color();
  {
    const t = growTree(seed, o);
    // Wood: the valley keys its bark by (round the limb, metres along it); that is the forest's bark photograph's uv.
    const bark = t.wood.getAttribute('aBark');
    const uv = new Float32Array(bark.count * 2);
    for (let i = 0; i < bark.count; i++) {
      uv[i * 2] = bark.getX(i) * 2;
      uv[i * 2 + 1] = bark.getY(i) * 0.4;
    }
    t.wood.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    t.wood.deleteAttribute('aBark');
    // Leaves and the dark balls under them: lit as the ball they sit on (so a crown shades as one round mass, not
    // as a thousand cards facing every way), and coloured by how deep in the crown they are — the valley's rule,
    // in the forest's greens.
    for (const g of [t.leaves, t.core]) {
      const ball = g.getAttribute('aBall');
      const rand = g.getAttribute('aRand');
      const colour = new Float32Array(ball.count * 3);
      for (let i = 0; i < ball.count; i++) {
        const tone = rand.getX(i);
        const open = rand.getZ(i);
        c.copy(deep).lerp(lit, open * (0.55 + 0.45 * tone));
        // the balls are the dark inside of the crown, seen between the sprays: never the lit surface
        if (g === t.core) c.copy(deep).multiplyScalar(0.5 + 0.3 * open);
        colour.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(ball.array), 3));
      g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
      g.deleteAttribute('aBall');
      g.deleteAttribute('aRand');
    }
    // Each spray is drawn from both sides as two faces sharing the ball's normal. (A two-sided material would turn
    // the normal round on the far face, and half the crown would be lit as if from inside: black.)
    const index = Array.from(t.leaves.getIndex()!.array);
    const both = index.slice();
    for (let i = 0; i < index.length; i += 3) both.push(index[i], index[i + 2], index[i + 1]);
    t.leaves.setIndex(both);
    // Smaller, so the sprays stand proud of them.
    const cp = t.core.getAttribute('position');
    const cn = t.core.getAttribute('normal');
    for (let i = 0; i < cp.count; i++) cp.setXYZ(i, cp.getX(i) - cn.getX(i) * 0.25 * o.clump, cp.getY(i) - cn.getY(i) * 0.25 * o.clump, cp.getZ(i) - cn.getZ(i) * 0.25 * o.clump);
    return { wood: t.wood, leaves: t.leaves, core: t.core, crown: t.crown, girth: o.girth, height: t.height };
  }
}

// ------------------------------------------------------------------ the forest's own kinds

export type Broadleaf = 'giant' | 'oak' | 'birch' | 'willow';

let woodland: Record<Broadleaf, BorrowedTree[]> | null = null;

/**
 * The broadleaf kinds of Chapter 1's forest, grown in tiers of leaf pads by src/game/Canopy.ts (CANOPY): the great
 * umbrella tree, oaks (broad, spreading, three or four tiers), birches (tall and narrow, small hanging sprigs) and a
 * willow (a low crown with branches hanging to the ground all round it). Until 2026-12-13 they were grown by the
 * valley's `growTree`, whose crowns are clumps lit as solid balls.
 */
export function woodlandTrees(): Record<Broadleaf, BorrowedTree[]> {
  if (woodland) return woodland;
  const L = WOODS.leaf;
  const oak = CANOPY.oak.map((spec) => growCanopy(spec, L.oak[0], L.oak[1]));
  const birch = CANOPY.birch.map((spec) => growCanopy(spec, L.birch[0], L.birch[1]));
  const giant = CANOPY.giant.map((spec) => growCanopy(spec, BORROWED.leafDeep, BORROWED.leafLit));
  const willow = CANOPY.willow.map((spec) => {
    const tree: BorrowedTree = growCanopy(spec, L.willow[0], L.willow[1]);
    tree.strands = willowStrands(spec.seed, spec.trunk, spec.radius, spec.height - spec.trunk, L.willow[0], L.willow[1]);
    return tree;
  });
  woodland = { giant, oak, birch, willow };
  return woodland;
}

/**
 * A willow's hanging branches: ribbons of leaf spray let down from all round the crown, each a little different
 * in length, most reaching nearly to the ground (and so, at the water's edge, to the water).
 */
function willowStrands(seed: number, trunk: number, crown: number, rise: number, leafDeep: number, leafLit: number): THREE.BufferGeometry {
  let state = seed * 9301 + 49297;
  const rand = () => ((state = (state * 233280 + 12345) % 2147483647) / 2147483647 + 1) % 1;
  const deep = new THREE.Color(leafDeep);
  const lit = new THREE.Color(leafLit);
  const c = new THREE.Color();
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const W = WOODS.willow;
  for (let k = 0; k < W.strands; k++) {
    const a = (k / W.strands) * Math.PI * 2 + rand() * 0.3;
    // hung from the outer part of the crown, at about the crown's middle height
    const r = crown * (0.55 + 0.5 * rand());
    const top = trunk + rise * (0.3 + 0.3 * rand());
    const foot = W.clearance[0] + (W.clearance[1] - W.clearance[0]) * rand() ** 2;
    const width = W.width * (0.7 + 0.6 * rand());
    const out = [Math.cos(a), Math.sin(a)];
    const across = [-out[1], out[0]];
    const base = pos.length / 3;
    const rows = 6;
    const tone = rand();
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      // it leaves the crown outward and then hangs straight: most of the fall is near the top
      const swing = r + crown * 0.22 * Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5);
      const y = top + (foot - top) * t;
      for (const sideways of [-0.5, 0.5]) {
        pos.push(out[0] * swing + across[0] * width * sideways, y, out[1] * swing + across[1] * width * sideways);
        nor.push(out[0] * 0.8, 0.6, out[1] * 0.8);
        uv.push(sideways + 0.5, (t * (top - foot)) / (width * 1.4));
        c.copy(deep).lerp(lit, 0.45 + 0.55 * tone * (1 - t * 0.4));
        col.push(c.r, c.g, c.b);
      }
      if (j < rows) {
        const o = base + j * 2;
        // both faces, sharing the outward normal (see the leaves above)
        index.push(o, o + 2, o + 1, o + 1, o + 2, o + 3, o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

let birchBark: THREE.Material | null = null;

/** A birch's bark: white, with the dark dashes a birch has, over the forest's bark relief. */
export function birchBarkMaterial(): THREE.Material {
  if (birchBark) return birchBark;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#e9e5da';
  g.fillRect(0, 0, 128, 256);
  let state = 4242;
  const rand = () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(28, 24, 20, ${0.35 + rand() * 0.5})`;
    const w = 6 + rand() * 30;
    g.fillRect(rand() * 128 - w / 2, rand() * 256, w, 1.2 + rand() * 3.2);
  }
  for (let i = 0; i < 10; i++) {
    g.fillStyle = `rgba(40, 34, 28, ${0.4 + rand() * 0.3})`;
    g.beginPath();
    g.ellipse(rand() * 128, rand() * 256, 5 + rand() * 7, 3 + rand() * 4, 0, 0, Math.PI * 2);
    g.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  birchBark = seeThrough(new THREE.MeshStandardMaterial({ map, color: 0xffffff, roughness: 0.8, metalness: 0 }));
  return birchBark;
}

let treeMats: { wood: THREE.Material; leaves: THREE.Material; core: THREE.Material } | null = null;

export function borrowedTreeMaterials(): { wood: THREE.Material; leaves: THREE.Material; core: THREE.Material } {
  if (treeMats) return treeMats;
  // The valley's leaf spray is a mask on black (green: leaf or not; red: how light). Here it becomes a picture
  // with its own cut-out, grey so the vertex colours give the green.
  const src = leafTexture().image as HTMLCanvasElement;
  const canvas = document.createElement('canvas');
  canvas.width = src.width;
  canvas.height = src.height;
  const g = canvas.getContext('2d')!;
  g.drawImage(src, 0, 0);
  const img = g.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const light = 150 + (img.data[i] / 255) * 105;
    img.data[i + 3] = img.data[i + 1];
    img.data[i] = img.data[i + 1] = img.data[i + 2] = light;
  }
  g.putImageData(img, 0, 0);
  const spray = new THREE.CanvasTexture(canvas);
  spray.colorSpace = THREE.SRGBColorSpace;
  spray.anisotropy = 4;
  spray.wrapS = spray.wrapT = THREE.RepeatWrapping;
  treeMats = {
    wood: seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: BORROWED.bark, roughness: 0.95 }), 'bark', 1, 1)),
    leaves: seeThrough(new THREE.MeshStandardMaterial({ map: spray, alphaTest: 0.45, vertexColors: true, roughness: 0.88, metalness: 0 })),
    core: seeThrough(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 })),
  };
  return treeMats;
}

// ------------------------------------------------------------------ boulders

let stones: THREE.BufferGeometry[] | null = null;

/** The valley's three boulders, with the forest's rock photograph laid round them and moss where they face the sky. */
export function borrowedStones(): THREE.BufferGeometry[] {
  if (stones) return stones;
  const moss = new THREE.Color(BORROWED.moss);
  const c = new THREE.Color();
  stones = [0, 1, 2].map((kind) => {
    const g = stoneGeometry(11 + kind * 17);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const uv = new Float32Array(p.count * 2);
    const colour = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      // wrapped round like a label: the seam is one line down the back
      uv[i * 2] = (Math.atan2(p.getZ(i), p.getX(i)) / (Math.PI * 2)) * 2;
      uv[i * 2 + 1] = p.getY(i) * 0.7;
      const up = THREE.MathUtils.smoothstep(n.getY(i) + Math.sin(p.getX(i) * 7 + p.getZ(i) * 5) * 0.12, 0.45, 0.85);
      // green where it looks at the sky, dark where it stands in the grass
      c.setRGB(1, 1, 1).lerp(moss, up * 0.7).multiplyScalar(0.55 + 0.45 * THREE.MathUtils.smoothstep(p.getY(i), -0.3, 0.15));
      colour.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    return g;
  });
  return stones;
}

let stoneMat: THREE.Material | null = null;
export function borrowedStoneMaterial(): THREE.Material {
  return (stoneMat ??= seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, metalness: 0 }), 'rock', 1.2)));
}

// ------------------------------------------------------------------ water

/**
 * Still water painted the way the valley's tarn is — it holds the sky, shows its bed where it is looked down
 * into, wears a dark line where it meets the bank, and carries small travelling ripples and the sun's path in
 * sparks — but holding Chapter 1's sky: the dusk dome's pink overhead and warm orange low down, the low western
 * sun, and the forest's mist over all of it.
 * `radius` is the pool's: the water deepens from its rim inward. Pass 0 for a shallow run (the stream).
 */
export function duskWater(centre: { x: number; z: number }, radius: number): THREE.ShaderMaterial {
  const sun = new THREE.Vector3(LOOK.sunOffset.x, LOOK.sunOffset.y, LOOK.sunOffset.z).normalize();
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: { value: 0 },
      uPool: { value: new THREE.Vector3(centre.x, centre.z, radius) },
      uSkyTop: { value: new THREE.Color(LOOK.skyTop) },
      uSkyLow: { value: new THREE.Color(LOOK.skyHorizon) },
      uSun: { value: sun },
      uSunColor: { value: new THREE.Color(LOOK.sun) },
      uBedShallow: { value: new THREE.Color(BORROWED.water.bedShallow) },
      uBedDeep: { value: new THREE.Color(BORROWED.water.bedDeep) },
      uBank: { value: new THREE.Color(BORROWED.water.bank) },
      uSheen: { value: BORROWED.water.sheen },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uPool, uSkyTop, uSkyLow, uSun, uSunColor, uBedShallow, uBedDeep, uBank;
      uniform float uSheen;
      varying vec3 vWorld;
      #include <fog_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        vec2 xz = vWorld.xz;
        // how deep the water is here: from the rim of the pool inward, or shallow all along a run
        float depth = uPool.z > 0.0 ? clamp((uPool.z - distance(xz, uPool.xy)) * 0.45, 0.0, 1.5) : 0.22;
        vec3 V = normalize(cameraPosition - vWorld);
        float dist = distance(cameraPosition, vWorld);
        // small ripples travelling on the evening wind
        vec2 flow = vec2(0.6, 0.35) * uTime;
        vec2 r1 = vec2(noise((xz - flow * 0.5) * 1.3), noise((xz - flow * 0.5) * 1.3 + 17.0)) - 0.5;
        vec2 r2 = vec2(noise((xz.yx + flow * 0.7) * 4.1 + 3.0), noise((xz.yx + flow * 0.7) * 4.1 + 29.0)) - 0.5;
        vec2 rip = (r1 + r2 * 0.6) * 0.09 * smoothstep(0.0, 0.4, depth) / (1.0 + dist * 0.02);
        vec3 N = normalize(vec3(rip.x, 1.0, rip.y));
        vec3 R = reflect(-V, N);
        R.y = abs(R.y);
        // it holds the sky, as the mist lets it be seen: warm low down, pink-purple overhead, and dimmed
        vec3 mirror = mix(uSkyLow, uSkyTop, smoothstep(0.0, 0.6, pow(R.y, 0.8))) * uSheen;
        // what stands low on the far side is mirrored too: the dark of the trees
        float shore = 1.0 - smoothstep(0.02, 0.14, R.y + r1.x * 0.04);
        mirror = mix(mirror, uBank, shore * 0.85);
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 bed = mix(uBedShallow, uBedDeep, smoothstep(0.0, 1.1, depth));
        vec3 col = mix(bed, mirror, clamp(fres * 0.9 + 0.07, 0.0, 1.0));
        // the low sun's path on it, in sparks
        col += uSunColor * pow(max(dot(R, uSun), 0.0), 260.0) * 0.9;
        // a dark line where the bank meets the water
        col = mix(uBank, col, smoothstep(0.03, 0.28, depth));
        gl_FragColor = vec4(col, uPool.z > 0.0 ? smoothstep(0.0, 0.08, depth) * 0.94 : 0.9);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

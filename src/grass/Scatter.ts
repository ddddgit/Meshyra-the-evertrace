import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GROUND } from '../game/data';
import type { GroundMix } from '../game/Ground';

/** What the small things on the ground need to know about it — the same questions the grass asks. */
export interface ScatterSite {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  /** What the ground is made of there. */
  mix(x: number, z: number): GroundMix;
  /** May anything lie or grow there at all (not in the water, not on the rune disc)? */
  open(x: number, z: number): boolean;
  /** Radius within which things are scattered, round `centre` (the map's middle unless given). */
  radius: number;
  centre?: [number, number];
  /** Fewer pebbles here than the ground alone would say (1 as many, 0 none). */
  pebbles?(x: number, z: number): number;
  /** A spot on the verge of a footpath, and the share of flower patches that are set on such spots. */
  verge?(rand: () => number): [number, number];
  vergeShare?: number;
}

const up = new THREE.Vector3(0, 1, 0);
const normal = new THREE.Vector3();
const lean = new THREE.Quaternion();
const spin = new THREE.Quaternion();
const tilt = new THREE.Euler();
const obj = new THREE.Object3D();

/**
 * Seat something on the ground at (x, z): it stands on the slope (its up is the ground's normal), turned `yaw`,
 * lifted `lift` along that normal (negative sinks it in), and optionally tipped a little.
 */
function seat(site: ScatterSite, x: number, z: number, yaw: number, lift: number, tip = 0, tipDir = 0): void {
  site.normalAt(x, z, normal);
  obj.position.set(x, site.heightAt(x, z), z).addScaledVector(normal, lift);
  obj.quaternion.setFromUnitVectors(up, normal).multiply(spin.setFromAxisAngle(up, yaw));
  if (tip) obj.quaternion.multiply(lean.setFromEuler(tilt.set(Math.cos(tipDir) * tip, 0, Math.sin(tipDir) * tip)));
}

function somewhere(site: ScatterSite, rand: () => number): [number, number] {
  const r = Math.sqrt(rand()) * site.radius;
  const a = rand() * Math.PI * 2;
  const [cx, cz] = site.centre ?? [0, 0];
  return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
}

/**
 * Small grey stones, low-poly, every one its own size and turn. Thick along the edges of the dirt paths and on
 * stony ground, rare out in the grass. One draw call.
 */
export function scatterPebbles(site: ScatterSite, rand: () => number): THREE.InstancedMesh {
  const max = GROUND.pebbles;
  const mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, flatShading: true }), max);
  const c = new THREE.Color();
  let n = 0;
  for (let tries = 0; tries < max * 60 && n < max; tries++) {
    const [x, z] = somewhere(site, rand);
    if (!site.open(x, z)) continue;
    const m = site.mix(x, z);
    // Most where dirt meets grass (the verge of a path), plenty on stone, a few on bare dirt, hardly any in grass.
    const verge = m.dirt * (1 - m.dirt) * 4;
    if (rand() > (0.004 + 0.9 * verge + 0.45 * m.stone + 0.1 * m.dirt) * (site.pebbles?.(x, z) ?? 1)) continue;
    const size = 0.035 + rand() * rand() * 0.1;
    obj.scale.set(size, size * (0.5 + rand() * 0.3), size * (0.75 + rand() * 0.6));
    // Sitting in the ground by a third of its height, never floating on a slope.
    seat(site, x, z, rand() * Math.PI * 2, size * 0.12, rand() * 0.5, rand() * 6.28);
    obj.updateMatrix();
    mesh.setMatrixAt(n, obj.matrix);
    mesh.setColorAt(n, c.setHSL(0.09 + rand() * 0.06, 0.03 + rand() * 0.07, 0.24 + rand() * 0.2));
    n++;
  }
  mesh.count = n;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'ground:pebbles';
  mesh.computeBoundingSphere();
  return mesh;
}

/** A fallen leaf: a small pointed blade, folded a little along its midrib so it catches the light unevenly. */
function leafGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  // midrib from stalk (−z) to tip (+z), two wings lifted slightly
  const pos = [0, 0, -0.5, 0, 0, 0.5, -0.32, 0.07, 0.02, 0.32, 0.07, -0.02, 0, 0.0, 0.12];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex([0, 4, 2, 4, 1, 2, 0, 3, 4, 4, 3, 1]);
  g.computeVertexNormals();
  return g;
}

/**
 * Fallen leaves: small brown and yellow blades lying on the ground. Most lie under the trees, drifted a little
 * downwind of the trunk; the rest gather where the ground already carries leaf litter (the foot of walls, the
 * forest floor at the rim). None are spread evenly over the open grass. One draw call.
 */
export function scatterLeaves(site: ScatterSite, trunks: { x: number; z: number; r: number }[], rand: () => number): THREE.InstancedMesh {
  const max = GROUND.leafCount;
  const mesh = new THREE.InstancedMesh(leafGeometry(), new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), max);
  const c = new THREE.Color();
  const [wx, wz] = GROUND.wind;
  const near = trunks.filter((t) => Math.hypot(t.x, t.z) < site.radius);
  let n = 0;
  const lay = (x: number, z: number) => {
    const size = 0.09 + rand() * 0.08;
    obj.scale.set(size * (0.8 + rand() * 0.5), size, size * (1.1 + rand() * 0.6));
    seat(site, x, z, rand() * Math.PI * 2, 0.012 + rand() * 0.01, (rand() - 0.5) * 0.7, rand() * 6.28);
    obj.updateMatrix();
    mesh.setMatrixAt(n, obj.matrix);
    // brown through rust to dull yellow
    mesh.setColorAt(n, c.setHSL(0.06 + rand() * 0.075, 0.5 + rand() * 0.3, 0.3 + rand() * 0.28));
    n++;
  };
  // Under the trees.
  const underTrees = near.length ? Math.round(max * 0.62) : 0;
  for (let tries = 0; tries < underTrees * 6 && n < underTrees; tries++) {
    const t = near[Math.floor(rand() * near.length)];
    const a = rand() * Math.PI * 2;
    // Close to the trunk more often than far from it, and carried downwind.
    const d = t.r + 0.25 + rand() * rand() * GROUND.treeLeaves * 1.25;
    const drift = 0.3 + rand() * 1.1;
    const x = t.x + Math.cos(a) * d + wx * drift;
    const z = t.z + Math.sin(a) * d + wz * drift;
    if (!site.open(x, z)) continue;
    const m = site.mix(x, z);
    if (rand() < m.dirt * 0.8 + m.stone * 0.6) continue;
    lay(x, z);
  }
  // Where litter already lies.
  for (let tries = 0; tries < max * 80 && n < max; tries++) {
    const [x, z] = somewhere(site, rand);
    if (!site.open(x, z)) continue;
    if (rand() > site.mix(x, z).leaves * 1.1) continue;
    lay(x, z);
  }
  mesh.count = n;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'ground:leaves';
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * Give every vertex one colour. `tinted` parts (petals, seed heads, leaves) take the colour each plant is given
 * when it is placed; the rest (stems, the eye of a daisy) keep the colour painted here.
 */
function paint(geo: THREE.BufferGeometry, hex: number, tinted = false): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const g = geo.index ? geo.toNonIndexed() : geo;
  const count = g.attributes.position.count;
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(count).fill(tinted ? 1 : 0), 1));
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'color' && name !== 'aTint') g.deleteAttribute(name);
  return g;
}

type PlantShape = 'daisy' | 'buttercup' | 'spike' | 'poppy' | 'umbel' | 'seedgrass' | 'broadleaf';

/** A thin stem 1 unit tall that bends a little; `lean` is how far its top ends up forward. */
function stemGeometry(halfWidth: number, lean: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const rows = 4;
  for (let r = 0; r <= rows; r++) {
    const y = r / rows;
    const bend = lean * y * y;
    pos.push(-halfWidth, y, bend, halfWidth, y, bend);
    if (r > 0) {
      const o = (r - 1) * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** One pointed petal lying along +z from the origin, `long` by `wide`, its tip lifted by `cup`. */
function petalGeometry(long: number, wide: number, cup: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -wide / 2, cup * 0.5, long * 0.55, wide / 2, cup * 0.5, long * 0.55, 0, cup, long], 3));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  return g;
}

/**
 * One plant, 1 unit tall, its coloured parts white so each can be tinted when placed:
 *   daisy      a wide ring of narrow petals round a yellow eye, turned up toward the sky
 *   buttercup  five short round petals, cupped
 *   spike      a tall stem whose upper part carries a spire of small florets (lupin, lavender, foxglove)
 *   poppy      four broad cupped petals round a dark eye
 *   umbel      a flat head of many tiny florets on a branching top (yarrow, cow parsley)
 *   seedgrass  a tall thin grass stalk that arches over under a feathery seed head
 *   broadleaf  no flower: a low rosette of broad leaves (dock, plantain)
 */
function plantGeometry(shape: PlantShape): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stemGreen = 0x4a7430;
  if (shape === 'broadleaf') {
    const leaves = 7;
    for (let k = 0; k < leaves; k++) {
      const long = 0.75 + (k % 3) * 0.14;
      const wide = 0.2 + (k % 2) * 0.06;
      const rise = 0.5 + (k % 3) * 0.2;
      const g = new THREE.BufferGeometry();
      // stalk → widest part → tip, arching up and then over
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -wide, rise * 0.75, long * 0.5, wide, rise * 0.75, long * 0.5, 0, rise * 0.8, long * 0.62, 0, rise * 0.6, long], 3));
      g.setIndex([0, 1, 3, 0, 3, 2, 1, 4, 3, 3, 4, 2]);
      g.rotateY((k / leaves) * Math.PI * 2 + (k % 2) * 0.3);
      parts.push(paint(g, 0xffffff, true));
    }
  } else if (shape === 'seedgrass') {
    parts.push(paint(stemGeometry(0.004, 0.22), 0x8f9a4a));
    // the seed head: short florets up the top third, alternate sides, close to the stalk
    const n = 14;
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1);
      const y = 0.68 + t * 0.32;
      const f = petalGeometry(0.05 * (1 - t * 0.5), 0.016, 0.045);
      f.rotateY(k * Math.PI + (k % 3) * 0.5);
      f.translate(0, y, 0.22 * y * y);
      parts.push(paint(f, 0xffffff, true));
    }
  } else if (shape === 'spike') {
    parts.push(paint(stemGeometry(0.007, 0.06), stemGreen));
    // florets climb the top 45% of the stem, turning as they go, smaller toward the tip
    const n = 22;
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1);
      const y = 0.55 + t * 0.45;
      const size = 0.06 * (1 - t * 0.6);
      const f = petalGeometry(size, size * 0.9, size * 0.5);
      f.rotateY(k * 2.4);
      f.translate(0, y, 0.06 * y * y);
      parts.push(paint(f, 0xffffff, true));
    }
  } else if (shape === 'umbel') {
    parts.push(paint(stemGeometry(0.007, 0.05), stemGreen));
    // a flat table of tiny florets, in two rings
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      const r = k % 2 ? 0.035 : 0.085;
      const f = petalGeometry(0.05, 0.05, 0.004);
      f.rotateY(a * 3.1);
      f.translate(Math.cos(a) * r, 1, 0.05 + Math.sin(a) * r);
      parts.push(paint(f, 0xffffff, true));
    }
  } else {
    const daisy = shape === 'daisy';
    const poppy = shape === 'poppy';
    parts.push(paint(stemGeometry(0.008, 0.1), stemGreen));
    const petals = daisy ? 13 : poppy ? 4 : 5;
    const long = daisy ? 0.085 : poppy ? 0.08 : 0.045;
    const wide = daisy ? 0.03 : poppy ? 0.1 : 0.045;
    for (let k = 0; k < petals; k++) {
      const f = petalGeometry(long, wide, daisy ? 0.004 : poppy ? 0.04 : 0.02);
      f.translate(0, 0, daisy ? 0.018 : 0.004);
      f.rotateY((k / petals) * Math.PI * 2);
      f.rotateX(0.5);
      f.translate(0, 1, 0.1);
      parts.push(paint(f, 0xffffff, true));
    }
    if (daisy || poppy) {
      const eye = new THREE.SphereGeometry(daisy ? 0.024 : 0.016, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2);
      eye.scale(1, 0.6, 1);
      eye.rotateX(0.5);
      eye.translate(0, 1.002, 0.1);
      parts.push(paint(eye, daisy ? 0xf2b01e : 0x1c140f));
    }
  }
  const geo = mergeGeometries(parts, false)!;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Petals and leaves are thin and let the light through, so a plant is never dark on its far side: it is drawn in
 * its own colour, dimmed a little, rather than lit like a solid thing. Fog still applies. The colour a plant is
 * given when placed reaches only its tinted parts, so a red poppy keeps a green stem.
 */
function plantMaterial(): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, color: 0xd9d4c8 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTint;')
      .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb = color.rgb * mix(vec3(1.0), instanceColor.rgb, aTint);\n#endif');
  };
  mat.customProgramCacheKey = () => 'wildbond-plant';
  return mat;
}

interface PlantKind {
  shape: PlantShape;
  tints: number[];
  /** Height range, metres. */
  height: [number, number];
  perPatch: [number, number];
  /** Radius of a patch, metres. */
  reach: number;
  /** Share of all patches that are this kind. */
  share: number;
}

/** Everything that grows in the meadow besides the grass itself. */
const PLANTS: Record<string, PlantKind> = {
  daisy: { shape: 'daisy', tints: [0xffffff, 0xfbf6e6], height: [0.62, 0.86], perPatch: [5, 12], reach: 0.9, share: 0.1 },
  pinkDaisy: { shape: 'daisy', tints: [0xf7a8c8, 0xf08db8, 0xfbc4da], height: [0.66, 0.9], perPatch: [5, 11], reach: 0.9, share: 0.07 },
  cornflower: { shape: 'daisy', tints: [0x4f7df0, 0x3f68e0, 0x6f93f5], height: [0.7, 0.95], perPatch: [5, 12], reach: 1.0, share: 0.08 },
  buttercup: { shape: 'buttercup', tints: [0xffd21f, 0xf7c318], height: [0.7, 0.96], perPatch: [6, 15], reach: 1.1, share: 0.1 },
  poppy: { shape: 'poppy', tints: [0xe8361e, 0xf04a22, 0xff7a1f], height: [0.72, 1.0], perPatch: [5, 11], reach: 1.1, share: 0.09 },
  lupin: { shape: 'spike', tints: [0x9b7be0, 0x8466cf, 0xb08ee8], height: [0.85, 1.2], perPatch: [6, 14], reach: 0.8, share: 0.1 },
  foxglove: { shape: 'spike', tints: [0xe86aa8, 0xd9508f, 0xf28fc0], height: [0.9, 1.25], perPatch: [5, 10], reach: 0.8, share: 0.07 },
  bluebell: { shape: 'spike', tints: [0x4a6fe8, 0x5f84f2, 0x3d5bd0], height: [0.6, 0.85], perPatch: [7, 15], reach: 0.9, share: 0.07 },
  yarrow: { shape: 'umbel', tints: [0xfffdf2, 0xf6f0d0, 0xf9e27a], height: [0.75, 1.05], perPatch: [5, 10], reach: 1.0, share: 0.08 },
  seedgrass: { shape: 'seedgrass', tints: [0xe0c06a, 0xcfa850, 0xe9d38c], height: [0.95, 1.4], perPatch: [6, 14], reach: 1.3, share: 0.12 },
  dock: { shape: 'broadleaf', tints: [0x4c7a2c, 0x426c28, 0x5a8a34, 0x3a6226], height: [0.2, 0.36], perPatch: [4, 9], reach: 1.2, share: 0.12 },
};

/**
 * The meadow's other plants, in patches, growing only in grass: daisies (white and pink), cornflowers, buttercups,
 * poppies, lupins, foxgloves, bluebells, yarrow, tall seeding grasses and low broad-leaved docks. A patch is one
 * kind, a handful to fifteen together within about a metre, the flowers standing in and just above the grass.
 * Far fewer than the grass they stand in. One draw call per kind, each kind from the same fixed seed.
 */
export function scatterFlowers(site: ScatterSite, rand: () => number, patchCount = GROUND.flowerPatches): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ground:flowers';
  const c = new THREE.Color();
  const mat = plantMaterial();
  const shapes = new Map<PlantShape, THREE.BufferGeometry>();
  const kinds: Record<string, number> = {};
  let total = 0;
  let patchTotal = 0;
  const where: { x: number; z: number; flowers: number }[] = [];
  for (const [name, F] of Object.entries(PLANTS)) {
    const want = Math.round(patchCount * F.share);
    if (!shapes.has(F.shape)) shapes.set(F.shape, plantGeometry(F.shape));
    const mesh = new THREE.InstancedMesh(shapes.get(F.shape)!, mat, want * F.perPatch[1]);
    let n = 0;
    let patches = 0;
    for (let tries = 0; tries < want * 60 && patches < want; tries++) {
      // most patches stand in open grass; some line the verges of the footpaths, half onto the worn edge
      const onVerge = site.verge !== undefined && rand() < (site.vergeShare ?? 0);
      const [px, pz] = onVerge ? site.verge!(rand) : somewhere(site, rand);
      const here = site.mix(px, pz);
      if (!site.open(px, pz) || here.stone > 0.05 || (!onVerge && (here.grass < 0.9 || here.dirt > 0.05))) continue;
      const count = F.perPatch[0] + Math.floor(rand() * (F.perPatch[1] - F.perPatch[0] + 1));
      let placed = 0;
      for (let k = 0; k < count * 6 && placed < count; k++) {
        const a = rand() * Math.PI * 2;
        const d = Math.sqrt(rand()) * (onVerge ? Math.min(F.reach, 0.8) : F.reach);
        const x = px + Math.cos(a) * d;
        const z = pz + Math.sin(a) * d;
        const m = site.mix(x, z);
        if (!site.open(x, z) || (onVerge ? m.dirt > 0.75 : m.grass < 0.7 || m.dirt > 0.2)) continue;
        const h = F.height[0] + rand() * (F.height[1] - F.height[0]);
        obj.scale.set(h, h, h);
        seat(site, x, z, rand() * Math.PI * 2, -0.02, (rand() - 0.5) * 0.35, rand() * 6.28);
        obj.updateMatrix();
        mesh.setMatrixAt(n, obj.matrix);
        mesh.setColorAt(n, c.setHex(F.tints[Math.floor(rand() * F.tints.length)]).multiplyScalar(0.9 + rand() * 0.1));
        n++;
        placed++;
      }
      if (placed) {
        patches++;
        where.push({ x: px, z: pz, flowers: placed });
      }
    }
    mesh.count = n;
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    mesh.name = `ground:plants:${name}`;
    mesh.computeBoundingSphere();
    group.add(mesh);
    kinds[name] = n;
    total += n;
    patchTotal += patches;
  }
  group.userData.count = total;
  group.userData.patches = patchTotal;
  group.userData.kinds = kinds;
  /** Every patch: its middle and how many flowers stand in it (butterflies are set over the fullest). */
  group.userData.where = where;
  return group;
}

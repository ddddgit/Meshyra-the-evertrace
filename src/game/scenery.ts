import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyPbr, seeThrough } from './sceneUtil';

/**
 * Trees and grass made in Blender (see tools/blender/). The GLBs carry only geometry with two
 * material slots, "bark" and "needles"; textures come from public/textures/.
 * If anything fails to load, the maps keep their simple cone trees and painted grass.
 */

export type TreeName = 'spruce_a' | 'spruce_b' | 'spruce_c' | 'spruce_far' | 'snag' | 'oak_a' | 'oak_b' | 'fern' | 'bush' | 'rock_a' | 'rock_b' | 'rock_c';
const TREE_NAMES: TreeName[] = ['spruce_a', 'spruce_b', 'spruce_c', 'spruce_far', 'snag', 'oak_a', 'oak_b', 'fern', 'bush', 'rock_a', 'rock_b', 'rock_c'];
export const ROCK_NAMES: TreeName[] = ['rock_a', 'rock_b', 'rock_c'];

/** Material slots a Blender model can use. */
type Slot = 'bark' | 'needles' | 'leaves' | 'fern' | 'rock';
const SLOTS: Slot[] = ['bark', 'needles', 'leaves', 'fern', 'rock'];
type TreeModel = Partial<Record<Slot, THREE.BufferGeometry>>;

export interface TreePlacement {
  x: number;
  y: number;
  z: number;
  scale: number;
}

export const SCENERY = {
  ready: false,
  trees: {} as Record<TreeName, TreeModel>,
  grass: null as THREE.Texture | null,
};

const slotMats: Partial<Record<Slot | 'char', THREE.MeshStandardMaterial>> = {};
const cardTex: Partial<Record<Slot, THREE.Texture>> = {};

function loadTexture(url: string, flipY: boolean): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.flipY = flipY;
        t.anisotropy = 8;
        t.needsUpdate = true;
        resolve(t);
      },
      undefined,
      reject,
    );
  });
}

/**
 * Leaf cards are flat, so real face normals would light each one like a sheet of paper.
 * Give every vertex a normal that leans away from the middle of the plant, darken the inside,
 * and add back faces that share those normals so both sides are lit the same way.
 */
function prepareCards(geo: THREE.BufferGeometry, slot: Slot): THREE.BufferGeometry {
  const g = geo.index ? geo : mergeGeometries([geo])!;
  const p = g.attributes.position;
  const normals = new Float32Array(p.count * 3);
  const colors = new Float32Array(p.count * 3);
  g.computeBoundingBox();
  const box = g.boundingBox!;
  const height = box.max.y || 1;
  const centre = box.getCenter(new THREE.Vector3());
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const r = Math.hypot(x, z);
    let shade: number;
    if (slot === 'needles') {
      v.set(x * 0.75, 0.55 + r * 0.35, z * 0.75).normalize();
      const crownRadius = 0.35 + 2.1 * (1 - y / height);
      shade = 0.5 + 0.5 * Math.min(1, r / crownRadius) * (0.82 + 0.18 * (y / height));
    } else if (slot === 'fern') {
      v.set(x * 0.5, 1, z * 0.5).normalize();
      shade = 0.55 + 0.45 * Math.min(1, r / 0.7);
    } else {
      // Round crown: light it like a ball, with the top brighter than the underside.
      v.set((x - centre.x) / half.x, (y - centre.y) / half.y + 0.35, (z - centre.z) / half.z).normalize();
      const out = Math.min(1, Math.hypot((x - centre.x) / half.x, (y - centre.y) / half.y, (z - centre.z) / half.z));
      shade = 0.5 + 0.5 * out * (0.75 + 0.25 * Math.min(1, Math.max(0, (y - box.min.y) / (height - box.min.y))));
    }
    normals.set([v.x, v.y, v.z], i * 3);
    colors.set([shade, shade, shade], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (g.index) {
    const front = Array.from(g.index.array);
    const back: number[] = [];
    for (let i = 0; i < front.length; i += 3) back.push(front[i], front[i + 2], front[i + 1]);
    g.setIndex([...front, ...back]);
  }
  return g;
}

/** Load every Blender-made asset. Resolves false (and leaves the fallbacks in place) if any is missing. */
export async function loadScenery(): Promise<boolean> {
  try {
    const loader = new GLTFLoader();
    const [branch, leaves, frond, grass, ...gltfs] = await Promise.all([
      loadTexture('./textures/pine_branch.png', false),
      loadTexture('./textures/leaf_cluster.png', false),
      loadTexture('./textures/fern_frond.png', false),
      loadTexture('./textures/grass_tuft.png', true),
      ...TREE_NAMES.map((n) => loader.loadAsync(`./scenery/${n}.glb`)),
    ]);
    cardTex.needles = branch;
    cardTex.leaves = leaves;
    cardTex.fern = frond;
    SCENERY.grass = grass;
    TREE_NAMES.forEach((name, i) => {
      const parts: Partial<Record<Slot, THREE.BufferGeometry[]>> = {};
      gltfs[i].scene.updateMatrixWorld(true);
      gltfs[i].scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const matName = (mesh.material as THREE.Material).name;
        const slot = SLOTS.find((k) => matName.startsWith(k)) ?? 'bark';
        const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        for (const attr of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(attr)) g.deleteAttribute(attr);
        (parts[slot] ??= []).push(g);
      });
      const model: TreeModel = {};
      for (const slot of SLOTS) {
        const list = parts[slot];
        if (!list?.length) continue;
        const merged = mergeGeometries(list)!;
        model[slot] = slot === 'bark' || slot === 'rock' ? merged : prepareCards(merged, slot);
      }
      SCENERY.trees[name] = model;
    });
    SCENERY.ready = true;
    return true;
  } catch (err) {
    console.warn('[scenery] Blender trees / grass not loaded — using the simple shapes.', err);
    return false;
  }
}

/**
 * Multiplied over the bark photo and the leaf cards so trunks read as brown (#5C4033) and crowns as a
 * dark, quiet green (#2F4A2A) — never a bright lime.
 */
const TREE_TINT = { bark: 0x9a7560, canopy: 0x9db097, leaves: 0x6f8468 };

function slotMaterial(slot: Slot, name: TreeName): THREE.MeshStandardMaterial {
  if (slot === 'bark' && name === 'snag') {
    return (slotMats.char ??= seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: 0x4a3f38, roughness: 1 }), 'bark', 1, 1)));
  }
  if (slot === 'bark') return (slotMats.bark ??= seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: TREE_TINT.bark, roughness: 0.95 }), 'bark', 1, 1)));
  if (slot === 'rock') return (slotMats.rock ??= seeThrough(applyPbr(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), 'rock', 1.2)));
  return (slotMats[slot] ??= seeThrough(
    new THREE.MeshStandardMaterial({ color: slot === 'fern' ? 0xb4c2a4 : slot === 'leaves' ? TREE_TINT.leaves : TREE_TINT.canopy, map: cardTex[slot], alphaTest: slot === 'needles' ? 0.3 : 0.4, vertexColors: true, roughness: 0.85, metalness: 0 }),
  ));
}

/** Instanced copies of one model, each with its own full transform (used for rocks). */
export function instanceMatrices(name: TreeName, matrices: THREE.Matrix4[], shadows = true): THREE.InstancedMesh[] {
  if (!matrices.length) return [];
  const model = SCENERY.trees[name];
  const out: THREE.InstancedMesh[] = [];
  for (const slot of SLOTS) {
    const geo = model[slot];
    if (!geo) continue;
    const mesh = new THREE.InstancedMesh(geo, slotMaterial(slot, name), matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.userData.slot = slot;
    out.push(mesh);
  }
  return out;
}

/** Instanced copies of one tree or plant, upright with a random turn. Returns the meshes to add to a scene or group. */
export function instanceTrees(name: TreeName, spots: TreePlacement[], rand: () => number, shadows = true): THREE.InstancedMesh[] {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const matrices = spots.map((s) => {
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    return m.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(s.scale, s.scale * (0.9 + rand() * 0.25), s.scale)).clone();
  });
  const meshes = instanceMatrices(name, matrices, shadows);
  const tint = new THREE.Color();
  for (const mesh of meshes) {
    const slot = mesh.userData.slot as Slot;
    if (slot === 'bark' || slot === 'rock') continue;
    // Each plant leans a little warmer, cooler, lighter or darker than its neighbours.
    for (let i = 0; i < spots.length; i++) {
      const hue = slot === 'needles' ? 0.27 + (rand() - 0.5) * 0.09 : 0.2 + rand() * 0.1;
      mesh.setColorAt(i, tint.setHSL(hue, 0.22 + rand() * 0.2, 0.76 + rand() * 0.22));
    }
  }
  return meshes;
}

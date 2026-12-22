import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ARENA } from './data';
/**
 * The terrain's height, as exported from the Blender scene (tools/blender/scene/07_export.py):
 * public/scene/chapter1-scene-manifest.json + chapter1-height.bin.
 *
 * Blender is where the ground is shaped; the game only samples it. `terrainHeight()` in Forest.ts asks
 * `sampleHeight()` first and falls back to its own formula only when these files are missing, so the game
 * still runs without them.
 */
export interface SceneMarker {
  position: [number, number, number];
  [key: string]: unknown;
}

export interface SceneManifest {
  heightmap: { resolution: number; extent: { x_min: number; x_max: number; z_min: number; z_max: number }; min_height: number; max_height: number };
  markers: Record<string, SceneMarker>;
  lighting: Record<string, unknown>;
  files: { height_bin: string; scene: string; colliders: string };
}

let field: { n: number; x0: number; z0: number; perX: number; perZ: number; lo: number; span: number; data: Uint16Array } | null = null;
let manifest: SceneManifest | null = null;
let loaded: { scene: THREE.Object3D; trunks: { x: number; z: number; r: number }[] } | null = null;

/** The Blender scenery once it has loaded (a fresh copy of the scene each call), or null. `?codeScenery` in the address keeps the built-in scenery. */
export function blenderScenery(): { scene: THREE.Object3D; trunks: { x: number; z: number; r: number }[] } | null {
  if (!loaded || new URLSearchParams(location.search).has('codeScenery')) return null;
  return { scene: loaded.scene.clone(true), trunks: loaded.trunks };
}

/** Fetch the exported height data. Resolves either way; on any failure the game keeps its built-in terrain. */
export async function loadTerrainData(base = './scene/'): Promise<boolean> {
  try {
    const res = await fetch(`${base}chapter1-scene-manifest.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`manifest ${res.status}`);
    const m = (await res.json()) as SceneManifest;
    // An export made for a map of another size is of the wrong ground and the wrong trees: it is not used.
    const reach = m.heightmap.extent.x_max;
    if (Math.abs(reach - ARENA.radius) > 1) throw new Error(`it is of a map ${reach} in radius; the map is now ${ARENA.radius} — re-run tools/blender/scene`);
    const bin = await fetch(`${base}${m.files.height_bin}`, { cache: 'no-cache' });
    if (!bin.ok) throw new Error(`height data ${bin.status}`);
    const data = new Uint16Array(await bin.arrayBuffer());
    const h = m.heightmap;
    const n = h.resolution;
    if (data.length !== n * n) throw new Error(`height data has ${data.length} samples, expected ${n * n}`);
    field = { n, x0: h.extent.x_min, z0: h.extent.z_min, perX: (n - 1) / (h.extent.x_max - h.extent.x_min), perZ: (n - 1) / (h.extent.z_max - h.extent.z_min), lo: h.min_height, span: (h.max_height - h.min_height) / 65535, data };
    manifest = m;
    console.info(`[scene] terrain height from the Blender export: ${n}×${n}, ${h.min_height.toFixed(2)} to ${h.max_height.toFixed(2)}, ${Object.keys(m.markers).length} markers`);
    return true;
  } catch (err) {
    field = null;
    manifest = null;
    console.warn(`[scene] no Blender scene export (${(err as Error).message}) — using the built-in terrain.`);
    return false;
  }
}

/** Height at (x, z) from the exported data, bilinear; null when there is no export. */
export function sampleHeight(x: number, z: number): number | null {
  const f = field;
  if (!f) return null;
  const c = Math.min(Math.max((x - f.x0) * f.perX, 0), f.n - 1);
  const r = Math.min(Math.max((z - f.z0) * f.perZ, 0), f.n - 1);
  const c0 = Math.min(Math.floor(c), f.n - 2);
  const r0 = Math.min(Math.floor(r), f.n - 2);
  const fc = c - c0;
  const fr = r - r0;
  const i = r0 * f.n + c0;
  const d = f.data;
  return f.lo + f.span * (d[i] * (1 - fc) * (1 - fr) + d[i + 1] * fc * (1 - fr) + d[i + f.n] * (1 - fc) * fr + d[i + f.n + 1] * fc * fr);
}

export function sceneManifest(): SceneManifest | null {
  return manifest;
}

export function terrainFromExport(): boolean {
  return field !== null;
}

/**
 * The scenery and the tree trunks from the Blender export. Null when there is no export or a file fails to
 * load — the game then keeps drawing its own scenery.
 */
export async function loadBlenderScenery(base = './scene/'): Promise<{ scene: THREE.Object3D; trunks: { x: number; z: number; r: number }[] } | null> {
  const m = manifest;
  if (!m) return null;
  try {
    const loader = new GLTFLoader();
    const [scenery, colliders] = await Promise.all([loader.loadAsync(`${base}${m.files.scene}`), loader.loadAsync(`${base}${m.files.colliders}`)]);
    const trunks: { x: number; z: number; r: number }[] = [];
    colliders.scene.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    colliders.scene.traverse((o) => {
      if (!o.name.startsWith('COL_trunk_')) return;
      o.getWorldPosition(p);
      // each trunk collider carries its own radius; ordinary trees are about half a metre, the landmark trees much more
      const r = typeof o.userData.radius === 'number' ? o.userData.radius : 0.55;
      trunks.push({ x: p.x, z: p.z, r: Math.max(0.4, r - 0.05) });
    });
    loaded = { scene: scenery.scene, trunks };
    return loaded;
  } catch (err) {
    console.warn(`[scene] the Blender scenery could not be loaded (${(err as Error).message}) — keeping the built-in scenery.`);
    return null;
  }
}

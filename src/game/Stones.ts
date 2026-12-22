import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { seeThrough } from './sceneUtil';

/**
 * The forest's loose stones: a collection of scanned stones (public/assets/stones.glb, made by
 * tools/blender/stones/build.py), every one a different shape and colour, sharing one material.
 *
 * Each is a "unit stone": its widest half-width is 1, its middle is on the origin sideways, and its origin is a
 * little under a third of the way up from its underside, so that much of it is in the ground where it is set down
 * at the ground's height.
 */
export const STONES_FILE = './assets/stones.glb';

export interface StoneSet {
  shapes: THREE.BufferGeometry[];
  material: THREE.Material;
}

let loading: Promise<StoneSet> | null = null;

/** The stones, loaded once and shared. Rejects if the file cannot be read (the caller keeps its old stones). */
export function loadStones(): Promise<StoneSet> {
  if (loading) return loading;
  const draco = new DRACOLoader().setDecoderPath('./draco/');
  loading = new GLTFLoader()
    .setDRACOLoader(draco)
    .loadAsync(STONES_FILE)
    .then((gltf) => {
      const shapes: THREE.BufferGeometry[] = [];
      let material: THREE.MeshStandardMaterial | null = null;
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.computeBoundingBox();
        // (one piece of the collection did not come apart as a stone: it stands far taller than it is wide)
        if (mesh.geometry.boundingBox!.max.y > 1.5) return;
        shapes.push(mesh.geometry);
        material ??= mesh.material as THREE.MeshStandardMaterial;
      });
      if (!shapes.length || !material) throw new Error('no stones in the file');
      const mat = material as THREE.MeshStandardMaterial;
      // the scene has no environment map: a metal reads black
      mat.metalness = 0;
      mat.metalnessMap = null;
      mat.roughness = 1;
      return { shapes, material: seeThrough(mat) };
    })
    .finally(() => draco.dispose());
  return loading;
}

/**
 * Draw `matrices` as stones, the shapes shared out among them (the same spot always gets the same shape). Returns
 * one instanced mesh per shape in use.
 */
export function stoneMeshes(set: StoneSet, matrices: THREE.Matrix4[]): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  set.shapes.forEach((shape, k) => {
    // (shared out by a scramble of the index, so neighbours in a group are not all one stone)
    const mine = matrices.filter((_, i) => (i * 7 + ((i * 2654435761) >>> 28)) % set.shapes.length === k);
    if (!mine.length) return;
    const mesh = new THREE.InstancedMesh(shape, set.material, mine.length);
    mine.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'stones:scatter';
    out.push(mesh);
  });
  return out;
}

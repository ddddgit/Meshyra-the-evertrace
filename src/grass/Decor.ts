import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DECOR } from '../game/data';

export type DecorKind = keyof typeof DECOR;

export interface DecorSpot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}

/**
 * Small plants dotted through the grass: wildflower clumps and glowing mushrooms.
 * Each kind starts as a placeholder made from basic shapes, drawn as instances. If a GLB with the
 * kind's file name (see DECOR in data.ts) is in public/assets/, `useGlbIfPresent()` swaps it in at
 * the same spots — static mesh, no skeleton, no animation.
 */
export class Decor {
  readonly group = new THREE.Group();
  private readonly matrices: THREE.Matrix4[];

  constructor(readonly kind: DecorKind, spots: DecorSpot[]) {
    this.group.name = `decor:${kind}`;
    const o = new THREE.Object3D();
    this.matrices = spots.map((s) => {
      o.position.set(s.x, s.y, s.z);
      o.rotation.set(0, s.yaw, 0);
      o.scale.setScalar(s.scale);
      o.updateMatrix();
      return o.matrix.clone();
    });
    this.show(kind === 'flower' ? flowerPlaceholder() : mushroomPlaceholder());
  }

  /** Draw one mesh per part at every spot. Parts are unit-sized (the kind's height) with y = 0 at the ground. */
  private show(parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[]): void {
    this.group.clear();
    for (const p of parts) {
      const mesh = new THREE.InstancedMesh(p.geo, p.mat, this.matrices.length);
      this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
  }

  /** `available` = file names present in public/assets/ (null when the list cannot be read: then just try). */
  async useGlbIfPresent(available: Set<string> | null): Promise<boolean> {
    const def = DECOR[this.kind];
    if (available && !available.has(def.file)) return false;
    try {
      const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('./draco/'));
      const gltf = await loader.loadAsync(`./assets/${def.file}`);
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      // Stand it on the ground, centred, and scale it to the height the design asks for.
      const fit = new THREE.Matrix4()
        .makeScale(def.height / size.y, def.height / size.y, def.height / size.y)
        .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
      const parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
      gltf.scene.traverse((n) => {
        const mesh = n as THREE.Mesh;
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).applyMatrix4(fit);
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (def.glow > 0 && mat.emissive) {
          // The model need not carry its own light: the glow is added here.
          mat.emissive.setHex(0x4aa8ff);
          mat.emissiveMap = mat.map;
          mat.emissiveIntensity = def.glow;
        }
        parts.push({ geo, mat });
      });
      if (!parts.length) return false;
      this.show(parts);
      console.info(`[decor] using public/assets/${def.file}`);
      return true;
    } catch (err) {
      console.warn(`[decor] ${def.file} failed to load — keeping the placeholder.`, err);
      return false;
    }
  }
}

function paint(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo.index ? geo.toNonIndexed() : geo;
}

/** A clump of thin stems with small purple and white blossoms, about 0.3 tall. */
function flowerPlaceholder(): { geo: THREE.BufferGeometry; mat: THREE.Material }[] {
  const H = DECOR.flower.height;
  const parts: THREE.BufferGeometry[] = [];
  const stems: [number, number, number, number][] = [
    [0, 0, 1, 0xb48cf0],
    [0.07, 0.03, 0.8, 0xffffff],
    [-0.06, 0.05, 0.9, 0xb48cf0],
    [0.02, -0.07, 0.7, 0xffffff],
    [-0.05, -0.04, 0.6, 0xd9c2ff],
  ];
  for (const [x, z, h, colour] of stems) {
    const stem = new THREE.CylinderGeometry(0.004, 0.006, H * h, 4);
    stem.translate(x, (H * h) / 2, z);
    parts.push(paint(stem, 0x4f8a34));
    const bloom = new THREE.IcosahedronGeometry(0.028, 0);
    bloom.scale(1, 0.6, 1);
    bloom.translate(x, H * h, z);
    parts.push(paint(bloom, colour));
    const eye = new THREE.IcosahedronGeometry(0.011, 0);
    eye.translate(x, H * h + 0.013, z);
    parts.push(paint(eye, 0xffd166));
  }
  return [{ geo: mergeGeometries(parts, false)!, mat: new THREE.MeshLambertMaterial({ vertexColors: true }) }];
}

/** Three smooth-capped mushrooms that glow blue, about 0.25 tall. */
function mushroomPlaceholder(): { geo: THREE.BufferGeometry; mat: THREE.Material }[] {
  const H = DECOR.mushroom.height;
  const stalks: THREE.BufferGeometry[] = [];
  const caps: THREE.BufferGeometry[] = [];
  for (const [x, z, h] of [[0, 0, 1], [0.1, 0.05, 0.68], [-0.08, 0.07, 0.5]]) {
    const stalk = new THREE.CylinderGeometry(0.018 * h, 0.026 * h, H * h * 0.72, 6);
    stalk.translate(x, H * h * 0.36, z);
    stalks.push(stalk);
    const cap = new THREE.SphereGeometry(0.075 * h, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.scale(1, 0.75, 1);
    cap.translate(x, H * h * 0.7, z);
    caps.push(cap);
  }
  return [
    { geo: mergeGeometries(stalks, false)!, mat: new THREE.MeshLambertMaterial({ color: 0xe8eef7 }) },
    { geo: mergeGeometries(caps, false)!, mat: new THREE.MeshStandardMaterial({ color: 0x3aa0ff, emissive: 0x3aa0ff, emissiveIntensity: DECOR.mushroom.glow, roughness: 0.35 }) },
  ];
}

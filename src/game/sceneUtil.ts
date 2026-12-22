import * as THREE from 'three';

const textureLoader = new THREE.TextureLoader();

/** Load a colour + normal + roughness set from public/textures and put it on a material. */
export function applyPbr<T extends THREE.MeshStandardMaterial>(mat: T, name: string, repeatX: number, repeatY = repeatX): T {
  const load = (suffix: string, srgb: boolean, assign: (t: THREE.Texture) => void) =>
    textureLoader.load(
      `./textures/${name}_${suffix}.jpg`,
      (t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repeatX, repeatY);
        t.anisotropy = 8;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        assign(t);
        mat.needsUpdate = true;
      },
      undefined,
      () => console.warn(`[arena] texture ${name}_${suffix}.jpg missing — using flat colour`),
    );
  load('diff', true, (t) => (mat.map = t));
  load('nor', false, (t) => (mat.normalMap = t));
  load('rough', false, (t) => (mat.roughnessMap = t));
  return mat;
}

/** Push vertices in and out a little so a rock is not a perfect ball. */
export function roughen(geo: THREE.BufferGeometry, rand: () => number, amount: number): void {
  const p = geo.attributes.position;
  const seen = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let k = seen.get(key);
    if (k === undefined) seen.set(key, (k = 1 + (rand() - 0.5) * 2 * amount));
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  geo.computeVertexNormals();
}

/** Small seeded RNG so the arena layout is the same every run. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shared uniforms for the see-through hole: fragments that sit between the camera and the
 * player, inside a circle around the player on screen, are cut away so trees and walls never hide them.
 */
export const SEE_THROUGH = {
  focus: { value: new THREE.Vector2(0.5, 0.5) },
  depth: { value: 0 },
  res: { value: new THREE.Vector2(1, 1) },
  /** Fraction of the screen height. 0 turns the effect off. */
  radius: { value: 0 },
};

const projected = new THREE.Vector3();

/** Call once per frame with the point to keep visible (the player's chest). */
export function updateSeeThrough(camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, target: THREE.Vector3 | null, radius = 0.17): void {
  if (!target) {
    SEE_THROUGH.radius.value = 0;
    return;
  }
  projected.copy(target).applyMatrix4(camera.matrixWorldInverse);
  SEE_THROUGH.depth.value = -projected.z;
  projected.applyMatrix4(camera.projectionMatrix);
  SEE_THROUGH.focus.value.set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
  renderer.getDrawingBufferSize(SEE_THROUGH.res.value);
  SEE_THROUGH.radius.value = radius;
}

/** Make a material take part in the see-through hole. */
export function seeThrough<T extends THREE.Material>(mat: T): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSeeFocus = SEE_THROUGH.focus;
    shader.uniforms.uSeeDepth = SEE_THROUGH.depth;
    shader.uniforms.uSeeRes = SEE_THROUGH.res;
    shader.uniforms.uSeeRadius = SEE_THROUGH.radius;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSeeZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSeeZ = -mvPosition.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSeeZ;\nuniform vec2 uSeeFocus;\nuniform float uSeeDepth;\nuniform vec2 uSeeRes;\nuniform float uSeeRadius;')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (uSeeRadius > 0.0 && vSeeZ < uSeeDepth - 0.9) {
          vec2 seeD = gl_FragCoord.xy / uSeeRes - uSeeFocus;
          seeD.x *= uSeeRes.x / uSeeRes.y;
          float seeR = length(seeD) / uSeeRadius;
          // Solid hole in the middle, checkerboard fringe so the edge is soft.
          if (seeR < 0.72 || (seeR < 1.0 && mod(floor(gl_FragCoord.x * 0.5) + floor(gl_FragCoord.y * 0.5), 2.0) < 1.0)) discard;
        }`,
      );
  };
  return mat;
}


/**
 * One instanced mesh covering a whole map, cut into one per square of ground (`cell` across). Each piece has
 * its own bounds, so the renderer can skip the pieces that are off screen, and `userData.region` says where its
 * square is, so far ones can be switched off. Geometry and material are shared; the pieces keep the original's
 * name, shadow settings and per-instance colours.
 */
export function splitByRegion(mesh: THREE.InstancedMesh, cell: number): THREE.InstancedMesh[] {
  const buckets = new Map<string, number[]>();
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    const key = `${Math.floor(m.elements[12] / cell)}|${Math.floor(m.elements[14] / cell)}`;
    let list = buckets.get(key);
    if (!list) buckets.set(key, (list = []));
    list.push(i);
  }
  const out: THREE.InstancedMesh[] = [];
  for (const [key, list] of buckets) {
    const part = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
    list.forEach((from, k) => {
      mesh.getMatrixAt(from, m);
      part.setMatrixAt(k, m);
      if (mesh.instanceColor) {
        mesh.getColorAt(from, c);
        part.setColorAt(k, c);
      }
    });
    part.name = mesh.name;
    part.castShadow = mesh.castShadow;
    part.receiveShadow = mesh.receiveShadow;
    part.renderOrder = mesh.renderOrder;
    part.customDepthMaterial = mesh.customDepthMaterial;
    const [ix, iz] = key.split('|').map(Number);
    part.userData = { ...mesh.userData, region: { x: (ix + 0.5) * cell, z: (iz + 0.5) * cell } };
    part.computeBoundingSphere();
    out.push(part);
  }
  return out;
}

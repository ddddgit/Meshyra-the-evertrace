import {
  BufferGeometry,
  ClampToEdgeWrapping,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearMipmapNearestFilter,
  MirroredRepeatWrapping,
  NearestFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader
} from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

/**
 * Loads one effect from a local kfang-fx library entry, as the dev server
 * serves it under `/kfx/<entry>/extracted/` (see vite.config.js):
 *
 *   prefabs/<id>.json      the particle-system hierarchy
 *   materials/<name>.json  shader keywords, textures, floats, colours
 *   textures/<name>.png    what the materials sample
 *   meshes/<name>.obj      what mesh particles draw, and MeshRenderers
 *   texture_meta.json      per texture: sRGB or linear, mips, wrap, filter
 *
 * Nothing is bundled: if the library is not on this machine the promise
 * rejects and the caller decides what to do.
 */

export const KFX_ROOT = '/kfx';

const _cache = new Map();
const _textureLoader = new TextureLoader();
const _objLoader = new OBJLoader();

/**
 * The extractor writes with Python's json, which spells Unity's infinite
 * curve tangents (stepped keys, as in Energy Ball's electric arcs) as bare
 * `Infinity` and `-Infinity`: not JSON, so a plain parse refuses the whole
 * prefab. They are read back as numbers too large for a double (exactly
 * ±Infinity once parsed; evalCurve treats them as a step), and NaN as null.
 */
const NON_JSON_NUMBER = /([:,[]\s*)(-?Infinity|NaN)(?=\s*[,\]}])/g;

async function fetchJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch (error) {
    if (!/Infinity|NaN/.test(text)) throw error;
    return JSON.parse(
      text.replace(NON_JSON_NUMBER, (_, lead, word) => lead + (word === 'NaN' ? 'null' : word.replace('Infinity', '1e999')))
    );
  }
}

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.text();
}

/** Every node of the prefab, depth first, root included. */
export function walkPrefab(node, visit, parent = null) {
  visit(node, parent);
  for (const child of node.children || []) walkPrefab(child, visit, node);
}

/** The ParticleSystem / ParticleSystemRenderer pair on a node, if any. */
export function particleComponents(node) {
  const components = node.components || {};
  return {
    system: components.ParticleSystem?.[0] || null,
    renderer: components.ParticleSystemRenderer?.[0] || null
  };
}

/**
 * The MeshFilter / MeshRenderer pair on a node, if any: a plain mesh drawn
 * where the node is (宝箱开启's treasure chest stands in its aura).
 */
export function meshComponents(node) {
  const components = node.components || {};
  return {
    filter: components.MeshFilter?.[0] || null,
    renderer: components.MeshRenderer?.[0] || null
  };
}

/** Unity TextureWrapMode → three. */
const WRAP = [RepeatWrapping, ClampToEdgeWrapping, MirroredRepeatWrapping, MirroredRepeatWrapping];

/** "textures/Default-Particle_2.png" → its entry in texture_meta.json. */
function metaFor(meta, path) {
  const stem = path.split('/').pop().replace(/\.png$/i, '');
  return meta[stem] || meta[stem.replace(/_\d+$/, '')] || null;
}

function loadTexture(url, meta, colorSpace = 'linear') {
  return new Promise((resolve, reject) => {
    _textureLoader.load(
      url,
      (texture) => {
        const m = meta || { srgb: true, mips: true, wrapU: 0, wrapV: 0, filter: 1 };
        // Unity samples an sRGB texture through the hardware's sRGB decode in
        // a linear project; a linear one (masks, some flares) as stored.
        texture.colorSpace = m.srgb && colorSpace !== 'gamma' ? SRGBColorSpace : NoColorSpace;
        texture.wrapS = WRAP[m.wrapU] ?? RepeatWrapping;
        texture.wrapT = WRAP[m.wrapV] ?? RepeatWrapping;
        if (m.filter === 0) {
          texture.magFilter = NearestFilter;
          texture.minFilter = NearestFilter;
          texture.generateMipmaps = false;
        } else {
          texture.magFilter = LinearFilter;
          texture.generateMipmaps = !!m.mips;
          texture.minFilter = !m.mips
            ? LinearFilter
            : m.filter === 2
              ? LinearMipmapLinearFilter
              : LinearMipmapNearestFilter;
        }
        texture.needsUpdate = true;
        resolve(texture);
      },
      undefined,
      () => reject(new Error(`texture ${url}`))
    );
  });
}

/**
 * Meshes that ship with Unity, which bundles only point at; the extractor
 * writes them as "builtin:<Name>". In Unity's own data, like every other mesh
 * here. Only the ones a pack has needed so far.
 */
const BUILTIN_MESHES = {
  // 1×1 in XY, facing -Z
  Quad() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3));
    g.setAttribute('normal', new Float32BufferAttribute([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
    g.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
    g.setIndex([0, 3, 1, 3, 0, 2]);
    g.computeBoundingBox();
    return g;
  }
};

/**
 * An OBJ written by UnityPy, put back the way Unity holds the mesh.
 *
 * UnityPy mirrors X and reverses each triangle when it writes an OBJ. The
 * player treats Unity's numbers as three.js numbers throughout (see
 * UnityFxEffect), so the mesh goes back to Unity's own data: X un-mirrored,
 * winding restored.
 */
function parseUnityObj(text) {
  const parts = parseUnityObjParts(text);
  if (!parts.length) throw new Error('OBJ has no geometry');
  return parts[0];
}

/**
 * Every submesh of an OBJ, in order: UnityPy writes submesh i as group
 * "<name>_i" (after one group holding only the vertices), and three's
 * OBJLoader makes a mesh of each group that has faces. A MeshRenderer draws
 * submesh i with its material i.
 */
function parseUnityObjParts(text) {
  const group = _objLoader.parse(text);
  return group.children.filter((child) => child.geometry).map((mesh) => unmirror(mesh.geometry));
}

function unmirror(geometry) {
  const swapTriangles = (attribute) => {
    if (!attribute) return;
    const { array, itemSize } = attribute;
    for (let tri = 0; tri < attribute.count; tri += 3) {
      const a = tri * itemSize;
      const c = (tri + 2) * itemSize;
      for (let k = 0; k < itemSize; k++) {
        const tmp = array[a + k];
        array[a + k] = array[c + k];
        array[c + k] = tmp;
      }
    }
  };
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  for (let i = 0; i < position.count; i++) position.array[i * 3] *= -1;
  if (normal) for (let i = 0; i < normal.count; i++) normal.array[i * 3] *= -1;
  swapTriangles(position);
  swapTriangles(normal);
  swapTriangles(geometry.attributes.uv);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Load an effect and everything it references.
 *
 * @param {string} entry   library entry id (a folder under the library)
 * @param {string} prefab  path of the prefab JSON inside `extracted/`
 * @returns {Promise<{prefab, materials: Map, textures: Map, meshes: Map, meshParts: Map}>}
 *   (`meshParts`: a MeshRenderer's mesh as its submeshes, by path)
 */
/**
 * @param {string} entry   library entry id
 * @param {string} prefab  path under extracted/
 * @param {object} [options]
 * @param {'linear'|'gamma'} [options.colorSpace='linear']  the colour space the
 *   pack was made in. Most (the URP packs) are linear. Older built-in packs were
 *   made in Gamma: their textures are sampled as stored and their colours used
 *   as authored, so the shaders work in Unity's gamma values. That matches
 *   where colours clip (the bright cores); faint additive halos come out a
 *   little brighter than Unity's gamma-space blending, which a linear pipeline
 *   cannot reproduce exactly. UnityFxEffect reads it from the assets.
 */
export function loadUnityFx(entry, prefab, { colorSpace = 'linear' } = {}) {
  const key = `${entry}/${prefab}/${colorSpace}`;
  if (!_cache.has(key)) {
    const promise = load(entry, prefab, colorSpace);
    promise.catch(() => _cache.delete(key));
    _cache.set(key, promise);
  }
  return _cache.get(key);
}

async function load(entry, prefabPath, colorSpace) {
  const base = `${KFX_ROOT}/${entry}/extracted/`;
  const [prefab, meta] = await Promise.all([
    fetchJSON(base + prefabPath),
    fetchJSON(base + 'texture_meta.json').catch(() => ({}))
  ]);

  const materialPaths = new Set();
  const meshPaths = new Set();
  const partPaths = new Set();
  walkPrefab(prefab, (node) => {
    const still = meshComponents(node);
    if (still.filter?.m_Mesh && still.renderer?.m_Enabled) {
      partPaths.add(still.filter.m_Mesh);
      for (const path of still.renderer.m_Materials || []) if (path) materialPaths.add(path);
    }
    const { system, renderer } = particleComponents(node);
    // a Mesh shape emits from a mesh (红焰·锥形裂地's spikes walk a wedge's edges)
    const shape = system?.ShapeModule;
    if (shape?.enabled && shape.type === 6 && shape.m_Mesh) meshPaths.add(shape.m_Mesh);
    if (!renderer) return;
    for (const path of renderer.m_Materials || []) if (path) materialPaths.add(path);
    if (renderer.m_RenderMode === 4 && renderer.m_Mesh) meshPaths.add(renderer.m_Mesh);
  });

  const materials = new Map();
  await Promise.all(
    [...materialPaths].map(async (path) => materials.set(path, await fetchJSON(base + path)))
  );

  const texturePaths = new Set();
  for (const material of materials.values()) {
    for (const slot of Object.values(material.textures || {})) {
      if (slot?.texture && slot.texture.endsWith('.png')) texturePaths.add(slot.texture);
    }
  }

  const textures = new Map();
  const meshes = new Map();
  const meshParts = new Map();
  await Promise.all([
    ...[...partPaths].map(async (path) => meshParts.set(path, parseUnityObjParts(await fetchText(base + path)))),
    ...[...texturePaths].map(async (path) =>
      textures.set(path, await loadTexture(base + path, metaFor(meta, path), colorSpace))
    ),
    ...[...meshPaths].map(async (path) => {
      if (path.startsWith('builtin:')) {
        const build = BUILTIN_MESHES[path.slice(8)];
        if (build) meshes.set(path, build());
        return;
      }
      meshes.set(path, parseUnityObj(await fetchText(base + path)));
    })
  ]);

  return { entry, prefab, materials, textures, meshes, meshParts, colorSpace };
}

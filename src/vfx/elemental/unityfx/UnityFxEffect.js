import {
  Box3,
  BufferGeometry,
  DataTexture,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  RGBAFormat,
  SRGBColorSpace,
  Vector3
} from 'three';
import { walkPrefab, particleComponents, meshComponents } from './UnityFxAssets.js';
import { createUberFxMaterial, RenderMode } from './UberFxMaterial.js';
import { createWarpMaterial } from './WarpMaterial.js';
import { legacyParticleMaterial } from './LegacyParticleMaterial.js';
import { shootHitMaterial, createShootHitModelingMaterial } from './ShootHitMaterial.js';
import { createPbrSimpleMaterial, createPbrFxMaterial, pbrLightsWith } from './PbrFxMaterial.js';
import { ShurikenEmitter, streamPlan } from './ShurikenEmitter.js';
import { ShurikenTrails } from './ShurikenTrails.js';
import { maxOfMinMax } from './curves.js';

/**
 * A Unity particle prefab, playing in three.js.
 *
 * **Coordinates.** Unity is left-handed, three.js right-handed, and both have
 * +Y up. Rather than convert every position, rotation and mesh, the player
 * uses Unity's numbers *as* three.js numbers: transforms, quaternions, shape
 * rotations and particle positions go straight through. That draws the mirror
 * image of the Unity effect (Z flipped), which leaves anything symmetric
 * exactly as authored and only reverses the winding of triangles; the
 * material accounts for that when it picks which side to cull. Meshes are
 * loaded back into Unity's own data for the same reason (UnityFxAssets).
 *
 * **Ground.** Where a layer lies flat (a horizontal billboard, a flat disc
 * mesh), soft-particle fading is turned off: it fades against the depth of
 * whatever is behind, and a layer lying on the floor would fade to nothing.
 * The reference scene these packs are shown in has no floor in its depth.
 *
 * Usage:
 *
 *   const effect = new UnityFxEffect(assets);
 *   scene.add(effect.root);
 *   effect.play();
 *   // every frame
 *   effect.update(dt);
 */

/**
 * The shaders the player has ported, by Unity shader name. A layer drawn with
 * any other shader is left out and named in `unsupported`.
 */
/** Whether a system's SubModule names any system to fire. */
function drivesSubEmitters(system) {
  const sub = system.SubModule;
  return !!sub?.enabled && (sub.subEmitters || []).some((link) => typeof link.emitter === 'string');
}

/** The geometry a Mesh-shaped system emits from, or null. */
function shapeMeshOf(system, assets) {
  const shape = system.ShapeModule;
  if (!shape?.enabled || shape.type !== 6 || !shape.m_Mesh) return null;
  return assets.meshes.get(shape.m_Mesh) ?? null;
}

/** What an undrawn system is simulated with: no streams, nothing visible. */
const HIDDEN_RENDERER = { m_RenderMode: RenderMode.NONE, m_Enabled: false };
const HIDDEN_MATERIAL = new MeshBasicMaterial({ visible: false });

const SHADERS = {
  'Piloto Studio/UberFXSG': createUberFxMaterial,
  // Refraction: drawn into the distortion buffer, only if there is one.
  'Piloto Studio/Piloto Warp': createWarpMaterial,
  // The Stormsurge pack ships the same two graphs under its own name, plus a
  // "portal clock" that stands in for time when _UsePortalClock is on (it is
  // off in every material seen so far; reported if not).
  'CubeRift/Stormsurge/UberFXSG': createUberFxMaterial,
  'CubeRift/Stormsurge/Piloto Warp': createWarpMaterial,
  // and its two lit graphs (雷暴·地面电裂's rocks and crack decal)
  'CubeRift/Stormsurge/Piloto PBR Simple': createPbrSimpleMaterial,
  'CubeRift/Stormsurge/PBR FX': createPbrFxMaterial,
  // the 拾取与增益 pack's copy of the Simple graph (byte for byte the same
  // programs): 宝箱开启's treasure chest and coins
  'Piloto Studio/Piloto PBR Simple': createPbrSimpleMaterial,
  // Unity's built-in particle shaders, used by older and stylised packs
  'Mobile/Particles/Additive': legacyParticleMaterial('additive'),
  'Mobile/Particles/Alpha Blended': legacyParticleMaterial('alpha'),
  'Legacy Shaders/Particles/Alpha Blended Premultiply': legacyParticleMaterial('premultiply'),
  // the stylised Shoot & Hit Vol.2 pack's two graphs (Energy Ball)
  'Shader Graphs/Fx_Shoot&Hit_Particle_add': shootHitMaterial('add'),
  'Shader Graphs/Fx_Shoot&Hit_Particle_apb': shootHitMaterial('apb'),
  'Shader Graphs/Fx_Shoot&HitVol2_Modeling': createShootHitModelingMaterial
};

let _white = null;
function whiteTexture() {
  if (!_white) {
    _white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
    _white.colorSpace = SRGBColorSpace;
    _white.needsUpdate = true;
  }
  return _white;
}

let _quad = null;
/** The billboard quad: corners at ±0.5, uv 0..1, facing +Z. */
function quadGeometry() {
  if (!_quad) {
    _quad = new BufferGeometry();
    _quad.setAttribute('position', new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    _quad.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    _quad.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    _quad.setIndex([0, 1, 2, 0, 2, 3]);
  }
  return _quad;
}

/** A mesh with no thickness along one axis lies flat. */
function isFlatMesh(geometry) {
  const box = geometry.boundingBox;
  if (!box) return false;
  const size = box.max.clone().sub(box.min);
  return Math.min(size.x, size.y, size.z) < 1e-3 * Math.max(size.x, size.y, size.z, 1e-6);
}

export class UnityFxEffect {
  /**
   * @param {object} assets  what loadUnityFx() resolved to
   * @param {object} [options]
   * @param {number} [options.renderOrder=20]  base renderOrder for the layers
   * @param {number} [options.layer]           three.js layer for every mesh
   * @param {number} [options.distortionLayer] three.js layer of the screen
   *   distortion buffer; refraction layers (Piloto Warp) are drawn there, and
   *   left out when it is not given
   * @param {object} [options.pbrLights]       this effect's own stand-in lights
   *   for the lit PBR graphs ({key, keyDir, ambient, reflect}, any of them;
   *   see PbrFxMaterial's PBR_LIGHTS)
   * @param {string[]} [options.omit]           layers not to play, by node name
   *   or node id (for a name several nodes share); their transforms stay, so
   *   children are placed as before. An omitted undrawn system fires none of
   *   its sub-emitters, and they don't play on their own either.
   */
  constructor(assets, { renderOrder = 20, layer, distortionLayer, omit = [], pbrLights } = {}) {
    this._lights = pbrLights ? pbrLightsWith(pbrLights) : undefined;
    const omitted = new Set(omit.map(String));
    const isOmitted = (node) => omitted.has(node.name) || (node.id !== undefined && omitted.has(String(node.id)));
    this._omittedIds = new Set();
    this.assets = assets;
    this.root = new Group();
    this.root.name = `UnityFx:${assets.prefab.name}`;
    this.emitters = [];
    this.materials = [];
    /** MeshRenderers: plain meshes drawn where their nodes are. */
    this.staticMeshes = [];
    this._sinking = [];
    this.unsupported = new Set();

    const groups = new Map();
    const groupById = new Map();
    const emitterById = new Map();
    const withSubEmitters = [];
    let index = 0;
    walkPrefab(assets.prefab, (node, parent) => {
      const group = new Group();
      group.name = node.name;
      const t = node.transform;
      if (t) {
        group.position.set(t.position.x, t.position.y, t.position.z);
        group.quaternion.set(t.rotation.x, t.rotation.y, t.rotation.z, t.rotation.w);
        group.scale.set(t.scale.x, t.scale.y, t.scale.z);
      }
      group.visible = node.active !== false;
      (parent ? groups.get(parent) : this.root).add(group);
      groups.set(node, group);
      if (node.id !== undefined) groupById.set(String(node.id), group);

      const still = meshComponents(node);
      if (still.filter && still.renderer?.m_Enabled && !isOmitted(node)) {
        this._addStatic(node, still, group, renderOrder, assets);
      }

      const { system, renderer } = particleComponents(node);
      const order = index++;
      if (system?.SubModule?.enabled) withSubEmitters.push(node);
      if (!system) return;
      const drawn = renderer && renderer.m_Enabled && renderer.m_RenderMode !== RenderMode.NONE;
      if (!drawn) {
        if (isOmitted(node)) {
          this._omittedIds.add(String(node.id));
          return;
        }
        // Render mode None with the Trails module on draws the trails alone:
        // 雷暴·环形电弹's lightning bolts are the trails of particles never drawn.
        const trailsOnly =
          !!renderer?.m_Enabled &&
          renderer.m_RenderMode === RenderMode.NONE &&
          !!system.TrailModule?.enabled;
        // Undrawn, but it may be what fires the layers that are: 红焰·锥形裂地's
        // spikes, flames and smoke are Birth sub-emitters of two hidden systems.
        if (trailsOnly || drivesSubEmitters(system)) {
          const emitter = this._addHidden(system, renderer, node, group, order, assets, emitterById);
          if (trailsOnly) {
            const sortingOrder = Math.max(-100, Math.min(100, renderer.m_SortingOrder ?? 0));
            emitter.mesh.renderOrder = renderOrder + sortingOrder * 0.004 + Math.min(order, 99) * 0.00000002;
            this._addTrails(emitter, system, renderer, node.name, assets, layer);
          }
        }
        return;
      }
      if (isOmitted(node)) return;
      const materialPath = (renderer.m_Materials || []).find(Boolean);
      const json = materialPath && assets.materials.get(materialPath);
      if (!json) return;
      const createMaterial = SHADERS[json.shader ?? 'Piloto Studio/UberFXSG'];
      if (!createMaterial) {
        this.unsupported.add(`shader "${json.shader}" (${node.name})`);
        return;
      }
      if (json.floats?._UsePortalClock) this.unsupported.add(`portal clock (${node.name})`);
      const distortion = createMaterial === createWarpMaterial;
      if (distortion && distortionLayer === undefined) {
        this.unsupported.add(`refraction without a distortion layer (${node.name})`);
        return;
      }

      const mode = renderer.m_RenderMode;
      const mesh = mode === RenderMode.MESH ? assets.meshes.get(renderer.m_Mesh) : null;
      if (mode === RenderMode.MESH && !mesh) {
        this.unsupported.add(`mesh ${renderer.m_Mesh ?? '(none)'} (${node.name})`);
        return;
      }
      const flat = mode === RenderMode.HORIZONTAL || (mesh && isFlatMesh(mesh));

      // Vertex offset reads TEXCOORD1.z: only worth compiling if something is packed there.
      const vertexOffset = streamPlan(renderer)[4] !== null;
      const material = createMaterial(
        json,
        assets.textures,
        {
          renderMode: mode,
          alignment: renderer.m_RenderAlignment ?? 0,
          pivot: renderer.m_Pivot,
          lengthScale: renderer.m_LengthScale,
          velocityScale: renderer.m_VelocityScale,
          vertexOffset,
          soft: !flat,
          lights: this._lights
        },
        whiteTexture()
      );
      // Max Particle Size (Unity's default 0.5 when a prefab leaves it out);
      // the particle vertex stage reads it for billboards.
      if (material.uniforms?.uPivot) material.uniforms.uMaxSize = { value: renderer.m_MaxParticleSize ?? 0.5 };
      const emitter = new ShurikenEmitter(system, renderer, material, mesh || quadGeometry(), order);
      emitter.shapeMesh = shapeMeshOf(system, assets);
      // a pack made in Gamma colour space keeps its colours as authored (see loadUnityFx)
      emitter.gamma = assets.colorSpace === 'gamma';
      emitter.layerName = node.name; // the prefab node's name, for sound cues
      for (const name of emitter.unsupportedModules()) this.unsupported.add(name);

      // Unity sorts transparent renderers by sorting layer (one here), then
      // the renderer's Order in Layer, then render queue, then distance, which
      // ties for layers sharing a centre: darkening layers go under the glows
      // then. Lexicographic in one number: Order in Layer steps 0.004 (±100),
      // queue 1.5e-5 a unit (±100 about 3000), additive 4e-6, node order 2e-8;
      // each key's whole range sits inside one step of the key before it.
      const queue = material.userData.renderQueue;
      const sortingOrder = Math.max(-100, Math.min(100, renderer.m_SortingOrder ?? 0));
      emitter.mesh.renderOrder =
        renderOrder +
        sortingOrder * 0.004 +
        Math.max(-100, Math.min(100, queue - 3000)) * 0.000015 +
        (material.userData.additive ? 0.000004 : 0) +
        Math.min(order, 99) * 0.00000002;
      const meshLayer = distortion ? distortionLayer : layer;
      if (meshLayer !== undefined) emitter.mesh.layers.set(meshLayer);
      group.add(emitter.mesh);
      this._addTrails(emitter, system, renderer, node.name, assets, meshLayer);

      this.emitters.push(emitter);
      this.materials.push(material);
      if (node.id !== undefined) emitterById.set(String(node.id), emitter);
    });
    this._linkSubEmitters(withSubEmitters, emitterById);
    this._linkCollisionPlanes(groupById);

    if (layer !== undefined) {
      this.root.traverse((o) => {
        if (!o.material?.userData.distortion) o.layers.set(layer);
      });
    }

    this._measureSinking();

    /** Seconds after play() when the last particle is gone. */
    this.duration = Math.max(0, ...this.emitters.map((e) => e.endTime).filter(Number.isFinite));
    /** Whether some layer emits for ever (looping): then `duration` covers only the rest. */
    this.loops = this.emitters.some((e) => !Number.isFinite(e.lastEmitTime));
    this.time = 0;
    this.playing = false;
  }

  /**
   * Sub-emitters: a system another one triggers plays only when told. The
   * extractor writes each target as "ParticleSystem@<node id>". Birth,
   * Collision and Death are played (see ShurikenEmitter._trigger); Trigger
   * and Manual are reported. Unity lets Collision and Death sub-emitters
   * emit one burst each and nothing over time.
   */
  _linkSubEmitters(nodes, emitterById) {
    const TYPES = ['birth', 'collision', 'death', 'trigger', 'manual'];
    for (const node of nodes) {
      const { system } = particleComponents(node);
      const parent = emitterById.get(String(node.id));
      for (const link of system.SubModule.subEmitters || []) {
        const ref = typeof link.emitter === 'string' ? link.emitter : '';
        if (!ref.startsWith('ParticleSystem@')) {
          if (link.emitter) this.unsupported.add(`sub-emitter ${link.emitter} (${node.name}; re-run the extractor)`);
          continue; // null: an empty slot
        }
        const target = emitterById.get(ref.slice('ParticleSystem@'.length));
        if (!target) continue; // not drawn: nothing to show either way
        // whatever happens below, it does not play on its own
        target.parentEmitter = parent ?? target.parentEmitter ?? { lastEmitTime: 0 };
        if (!parent) {
          if (!this._omittedIds.has(String(node.id))) this.unsupported.add(`sub-emitter of an undrawn system (${node.name})`);
          continue;
        }
        const list = [parent.subEmitters, parent.collisionSubEmitters, parent.deathSubEmitters][link.type ?? 0];
        if (!list) {
          this.unsupported.add(`sub-emitter on ${TYPES[link.type] ?? link.type} (${node.name})`);
          continue;
        }
        if (link.type) target.parentTrigger = true;
        if (link.properties & (4 | 8)) this.unsupported.add(`sub-emitter inherit rotation/lifetime (${node.name})`);
        // Collision and Death sub-emitters play one burst in Unity too
        const emission = target.system.EmissionModule;
        if (
          !link.type &&
          emission?.enabled &&
          (maxOfMinMax(emission.rateOverTime) > 0 || (emission.m_Bursts || []).some((b) => b.time > 1e-4))
        )
          this.unsupported.add(`sub-emitter emission over time (${node.name})`);
        list.push({ emitter: target, properties: link.properties ?? 0, probability: link.emitProbability ?? 1 });
      }
    }
  }

  /**
   * Collision module, Planes type: the extractor writes each plane as
   * "Transform@<node id>", a node of the prefab whose up axis is the normal.
   * World type (against the scene's colliders) collides with the floor: the
   * sandbox's ground, world y = 0, facing up (a node outside the scene, so
   * its world matrix is the identity). The studio's previews stand on a
   * flat floor too: 雷暴·地面电裂's rocks land and roll on it. Not a plane
   * through the root, which would float at the impact height under a
   * projectile's hit (Venom Shot's impact sparks collide with the world).
   */
  _linkCollisionPlanes(groupById) {
    for (const emitter of this.emitters) {
      const c = emitter.system.CollisionModule;
      if (!c?.enabled) continue;
      if (c.type !== 0) {
        if (!this._floorPlane) {
          this._floorPlane = new Group();
          this._floorPlane.name = 'world-collision-floor';
        }
        emitter.collisionPlanes.push(this._floorPlane);
        continue;
      }
      for (const ref of c.m_Planes || []) {
        const group = typeof ref === 'string' && ref.startsWith('Transform@') && groupById.get(ref.slice(10));
        if (group) emitter.collisionPlanes.push(group);
        else if (ref) this.unsupported.add(`collision plane ${ref} (${emitter.mesh.name}; re-run the extractor)`);
      }
    }
  }

  /** The latest start delay of any layer: when the effect's last beat begins. */
  get lastDelay() {
    return Math.max(0, ...this.emitters.map((e) => e.delay));
  }

  /**
   * A system with nothing to draw that fires sub-emitters: simulated like any
   * other, its mesh never shown, so its particles' births and deaths fire the
   * layers that are drawn.
   */
  _addHidden(system, renderer, node, group, order, assets, emitterById) {
    const emitter = new ShurikenEmitter(system, renderer ?? HIDDEN_RENDERER, HIDDEN_MATERIAL, quadGeometry(), order);
    emitter.shapeMesh = shapeMeshOf(system, assets);
    emitter.gamma = assets.colorSpace === 'gamma';
    emitter.layerName = node.name;
    emitter.mesh.visible = false;
    group.add(emitter.mesh);
    this.emitters.push(emitter);
    if (node.id !== undefined) emitterById.set(String(node.id), emitter);
    return emitter;
  }

  /**
   * The Trails module (Particles mode): a ribbon behind each particle, drawn
   * with the renderer's second material, sorted just after the particles.
   * Ribbon mode, and trail materials other than UberFX, are reported.
   */
  _addTrails(emitter, system, renderer, name, assets, meshLayer) {
    const trail = system.TrailModule;
    if (!trail?.enabled) return;
    if (trail.mode && trail.mode !== 0) {
      this.unsupported.add(`ribbon trails (${name})`);
      return;
    }
    const path = (renderer.m_Materials || [])[1];
    const json = path && assets.materials.get(path);
    if (!json || SHADERS[json.shader ?? 'Piloto Studio/UberFXSG'] !== createUberFxMaterial) {
      this.unsupported.add(`trail material ${path ?? '(none)'} (${name})`);
      return;
    }
    const material = createUberFxMaterial(
      json,
      assets.textures,
      { renderMode: RenderMode.TRAIL, alignment: 0, soft: true },
      whiteTexture()
    );
    emitter.trails = new ShurikenTrails(emitter, trail, material);
    emitter.trails.mesh.renderOrder = emitter.mesh.renderOrder + 0.00000001;
    if (meshLayer !== undefined) emitter.trails.mesh.layers.set(meshLayer);
    emitter.mesh.parent.add(emitter.trails.mesh);
    this.materials.push(material);
  }

  /**
   * Play another effect as part of this one: its layers move under this root
   * and share its clock, placement and controls (Ice Lance's hit is two
   * prefabs, a frost hit and a water hit, landing together). `other` is spent.
   */
  absorb(other) {
    for (const child of [...other.root.children]) this.root.add(child);
    this.emitters.push(...other.emitters);
    this.materials.push(...other.materials);
    this.staticMeshes.push(...other.staticMeshes);
    this._sinking.push(...other._sinking);
    for (const name of other.unsupported) this.unsupported.add(name);
    this.duration = Math.max(this.duration, other.duration);
    this.loops = this.loops || other.loops;
    other.emitters = [];
    other.materials = [];
    other.staticMeshes = [];
    other._sinking = [];
    return this;
  }

  /** Start from the beginning. Each play rolls its own randoms. */
  play(seed = (Math.random() * 0xffffffff) >>> 0) {
    this.setFade(1);
    for (const emitter of this.emitters) emitter.reset(seed);
    this.time = 0;
    this.playing = true;
    this.root.visible = true;
  }

  /** Stop emitting; what is alive plays out. */
  stop() {
    this.playing = false;
  }

  /**
   * Stop emitting and remove what moves with the root (local-space layers);
   * what was left in the world plays out. A bullet without a hit effect ends
   * this way: its body goes, its trail lingers.
   */
  release() {
    for (const emitter of this.emitters) {
      if (emitter.worldSpace) continue;
      // a world-space trail stays and fades where it was laid
      const orphans = emitter.trails?.detach();
      emitter.reset(1);
      emitter.trails?.adopt(orphans);
    }
    this.playing = false;
  }

  /**
   * A MeshRenderer: the node's mesh, submesh i drawn with material i, lit
   * and opaque as the material says. Only shaders that can draw a plain
   * mesh (`factory.staticMesh`: the PBR graphs) are played; others are
   * reported.
   */
  _addStatic(node, { filter, renderer }, group, renderOrder, assets) {
    const parts = assets.meshParts?.get(filter.m_Mesh);
    if (!parts?.length) {
      this.unsupported.add(`mesh ${filter.m_Mesh} (${node.name})`);
      return;
    }
    const paths = renderer.m_Materials || [];
    parts.forEach((geometry, i) => {
      const json = paths[i] && assets.materials.get(paths[i]);
      if (!json) return;
      const createMaterial = SHADERS[json.shader];
      if (!createMaterial?.staticMesh) {
        this.unsupported.add(`shader "${json.shader}" on a mesh (${node.name})`);
        return;
      }
      const material = createMaterial(
        json,
        assets.textures,
        { renderMode: RenderMode.MESH, alignment: 0, staticMesh: true, soft: false, lights: this._lights },
        whiteTexture()
      );
      const mesh = new Mesh(geometry, material);
      mesh.name = `Mesh:${node.name}:${i}`;
      mesh.castShadow = !!renderer.m_CastShadows;
      const queue = material.userData.renderQueue;
      mesh.renderOrder = renderOrder + Math.max(-100, Math.min(100, queue - 3000)) * 0.000015;
      group.add(mesh);
      this.staticMeshes.push(mesh);
      this.materials.push(material);
    });
  }

  /**
   * How far each outermost MeshRenderer node sinks as the effect fades
   * (setFade): its whole height, with what hangs under it, so an opaque mesh
   * that cannot fade goes into the floor instead.
   */
  _measureSinking() {
    if (!this.staticMeshes.length) return;
    const nodes = new Set(this.staticMeshes.map((m) => m.parent));
    this.root.updateMatrixWorld(true);
    const box = new Box3();
    const scale = new Vector3();
    for (const group of nodes) {
      let outer = true;
      for (let p = group.parent; p && p !== this.root; p = p.parent) if (nodes.has(p)) outer = false;
      if (!outer) continue;
      box.setFromObject(group);
      group.parent.getWorldScale(scale);
      const depth = (box.max.y - box.min.y) * 1.05 / Math.max(1e-6, Math.abs(scale.y));
      this._sinking.push({ group, y: group.position.y, depth });
    }
  }

  /**
   * Fade the whole effect out: 1 as authored, 0 gone. Transparent layers
   * fade (uFade); opaque meshes sink into the floor, eased in.
   */
  setFade(value) {
    const f = Math.max(0, Math.min(1, value));
    // an opaque mesh only sinks: fading its colour drew the chest as a
    // black box under the glow
    for (const m of this.materials) if (m.uniforms.uFade) m.uniforms.uFade.value = m.transparent ? f : 1;
    const sink = (1 - f) * (1 - f);
    for (const s of this._sinking) s.group.position.y = s.y - sink * s.depth;
  }

  /** Remove every particle at once. */
  clear() {
    for (const emitter of this.emitters) emitter.reset(1);
    this.playing = false;
  }

  /** @param {number} dt seconds of effect time */
  update(dt) {
    this.time += dt;
    for (const emitter of this.emitters) emitter.update(dt, this.playing);
  }

  get isAlive() {
    return this.emitters.some((e) => e.isAlive);
  }

  get particleCount() {
    let n = 0;
    for (const e of this.emitters) n += e.liveCount;
    return n;
  }

  /** Brightness multiplier on every layer. */
  setIntensity(value) {
    for (const m of this.materials) m.uniforms.uIntensity.value = value;
  }

  /** Scales every soft-particle fade distance; 0 turns soft fading off. */
  setSoftScale(value) {
    for (const m of this.materials) m.uniforms.uSoftScale.value = value;
  }

  /** Per-channel ceiling on every fragment's colour, as an 8-bit target has; 0 = none. */
  setColorClip(value) {
    for (const m of this.materials) m.uniforms.uColorClip.value = value;
  }

  dispose() {
    for (const e of this.emitters) e.dispose();
    for (const m of this.materials) m.dispose();
    this.root.parent?.remove(this.root);
  }
}

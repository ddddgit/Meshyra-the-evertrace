import {
  DynamicDrawUsage,
  Euler,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix3,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3
} from 'three';
import {
  createRandom,
  evalMinMax,
  evalMinMaxGradient,
  gammaToLinear,
  maxOfMinMax
} from './curves.js';

/**
 * One Unity ParticleSystem, simulated on the CPU the way Shuriken does it,
 * and drawn as one instanced mesh.
 *
 * Covered, because this pack uses them: the main module (start lifetime,
 * speed, size and 3D size, rotation and 3D rotation, colour, delay, duration,
 * looping, simulation speed), emission (rate over time and bursts), shape
 * (sphere, hemisphere, circle, cone, box, mesh, with the shape's own transform),
 * velocity over lifetime (linear, orbital, radial, speed modifier), noise,
 * size, rotation and colour over lifetime, texture-sheet animation and custom
 * data, packed into the renderer's custom vertex streams exactly as Unity
 * packs them.
 *
 * Also gravity, force over lifetime, limit velocity, simulation space World,
 * rate over distance, and Birth sub-emitters (their opening bursts, with
 * inherited size and colour; UnityFxEffect links them).
 *
 * Trails (Particles mode) are drawn by ShurikenTrails, attached by
 * UnityFxEffect with the renderer's trail material.
 *
 * Not covered: other sub-emitter triggers, ribbon trails, lights,
 * external forces, the "by speed" modules. They are skipped silently;
 * `unsupportedModules()` lists what a prefab enabled.
 *
 * Unity's numbers are used as three.js numbers (see UnityFxEffect): positions
 * and velocities here are in the system's local space, and the mesh hangs off
 * the node's Object3D, so its matrix places them.
 */

/** ParticleSystemShapeType */
const Shape = {
  SPHERE: 0,
  SPHERE_SHELL: 1,
  HEMISPHERE: 2,
  HEMISPHERE_SHELL: 3,
  CONE: 4,
  BOX: 5,
  CONE_SHELL: 7,
  CONE_VOLUME: 8,
  MESH: 6,
  CIRCLE: 10,
  CIRCLE_EDGE: 11,
  EDGE: 12,
  DONUT: 17,
  RECTANGLE: 18
};

/**
 * ShapeModule arc modes: where round the arc each new particle starts.
 * Random picks anywhere; Loop walks round the arc at `arc.speed` turns per
 * second of system time (Deathfrost Rune writes its runes round the circle
 * one after another this way); Ping-pong walks back and forth; Burst spread
 * spaces the particles of one burst evenly. `arc.spread` > 0 snaps every mode
 * to steps of that fraction of the arc.
 */
const ArcMode = { RANDOM: 0, LOOP: 1, PING_PONG: 2, BURST_SPREAD: 3 };

/** Floats each ParticleSystemVertexStream occupies in the TEXCOORD channels. */
const STREAM_FLOATS = {
  4: 2, 5: 2, 6: 2, 7: 2, // UV..UV4
  8: 1, 9: 1, // AnimBlend, AnimFrame
  10: 3, 11: 1, // Center, VertexID
  12: 1, 13: 2, 14: 3, // SizeX..XYZ
  15: 1, 16: 3, 17: 1, 18: 3, // Rotation, Rotation3D, RotationSpeed, RotationSpeed3D
  19: 3, 20: 1, 21: 1, 22: 1, // Velocity, Speed, AgePercent, InvStartLifetime
  23: 1, 24: 2, 25: 3, 26: 4, // StableRandom X..XYZW
  27: 1, 28: 2, 29: 3, 30: 4, // VaryingRandom X..XYZW
  31: 1, 32: 2, 33: 3, 34: 4, // Custom1 X..XYZW
  35: 1, 36: 2, 37: 3, 38: 4 // Custom2 X..XYZW
};

/**
 * Where each of TEXCOORD0.zw, TEXCOORD1.xyzw and TEXCOORD2.x comes from, for
 * a renderer.
 *
 * Unity packs the renderer's custom vertex streams back to back into the
 * TEXCOORD channels, four floats each, after POSITION, NORMAL, TANGENT and
 * COLOR, which have their own. UberFX reads TEXCOORD0.zw and TEXCOORD1.xyz,
 * whatever was packed there, so the same packing has to be reproduced. The
 * Shoot & Hit shaders also read TEXCOORD1.w (intensity) and TEXCOORD2.x
 * (soft-fade distance).
 *
 * @returns {Array<{id: number, k: number}|null>} seven slots: T0.z, T0.w, T1.x, T1.y, T1.z, T1.w, T2.x
 */
export function streamPlan(renderer) {
  const streams = renderer.m_UseCustomVertexStreams ? renderer.m_VertexStreams : [0, 1, 3, 4];
  const flat = []; // one entry per float, in TEXCOORD order
  for (const id of streams) {
    if (id <= 3) continue;
    const floats = STREAM_FLOATS[id] ?? 0;
    for (let k = 0; k < floats; k++) flat.push({ id, k });
  }
  return [2, 3, 4, 5, 6, 7, 8].map((i) => flat[i] || null);
}

const MODULES_SUPPORTED = new Set([
  'InitialModule',
  'EmissionModule',
  'ShapeModule',
  'VelocityModule',
  'NoiseModule',
  'SizeModule',
  'RotationModule',
  'ColorModule',
  'UVModule',
  'CustomDataModule',
  'ForceModule',
  'ClampVelocityModule',
  'CollisionModule',
  'SubModule', // Birth only; UnityFxEffect reports the rest
  'TrailModule' // Particles mode, by ShurikenTrails; UnityFxEffect reports ribbons
]);

/** Physics.gravity, world space. */
const GRAVITY = new Vector3(0, -9.81, 0);
/**
 * Limit Velocity's dampen is the share of the excess speed removed per frame;
 * Unity makes it frame-rate independent by treating it as a per-frame amount
 * at this rate (an approximation of its exact curve).
 */
const DAMPEN_FPS = 30;
/** Metres/second a system is assumed to move at most, to size rate-over-distance pools. */
const MAX_TRAVEL_SPEED = 40;
/** The shader's name for each of `attributes`. */
const ATTRIBUTE_NAMES = {
  position: 'iPosition',
  size: 'iSize',
  rotation: 'iRotation',
  color: 'iColor',
  custom: 'iCustom',
  customZ: 'iCustomZ',
  customW: 'iCustomW',
  frame: 'iFrame',
  velocity: 'iVelocity'
};
/** Most particles one system holds, whatever its Max Particles says. */
const MAX_CAPACITY = 4000;

/** Per-particle random draws, one per property that can be "random between". */
const R = {
  LIFE: 0, SPEED: 1, SIZE: 2, SIZE_Y: 3, SIZE_Z: 4, ROT: 5, ROT_X: 6, ROT_Y: 7,
  COLOR: 8, VEL_X: 9, VEL_Y: 10, VEL_Z: 11, ORBIT: 12, RADIAL: 13, SPEED_MOD: 14,
  SIZE_OL: 15, ROT_OL: 16, COLOR_OL: 17, FRAME: 18, START_FRAME: 19, ROW: 20,
  CUSTOM: 21, NOISE: 29, FLIP: 30, STABLE: 31, // STABLE takes four: 31..34
  GRAVITY: 35, LIMIT: 36, FORCE: 37
};
const RANDOMS = 38;

const _meshA = new Vector3();
const _meshB = new Vector3();
const _meshC = new Vector3();

const _euler = new Euler();
const _quat = new Quaternion();
const _scale = new Vector3();
const _pos = new Vector3();
const _dir = new Vector3();
const _m3 = new Matrix3();
const _dir2 = new Vector3();
const _m4 = new Matrix4();
const _back = new Vector3();
const _fwd = new Vector3();
const _up = new Vector3();
const _zero = new Vector3();
const _look = new Matrix4();
const _turn = new Quaternion();
const _turn2 = new Quaternion();
const _color = { r: 1, g: 1, b: 1, a: 1 };

/** The rotation whose +Z is `dir` (a unit vector), +Y kept as near up as it goes (Unity's LookRotation). */
function lookRotation(dir, out) {
  _up.set(0, 1, 0);
  if (Math.abs(dir.y) > 0.999) _up.set(1, 0, 0);
  _look.lookAt(dir, _zero, _up);
  return out.setFromRotationMatrix(_look);
}
const _custom = { r: 1, g: 1, b: 1, a: 1 };

/** Cheap smooth 3D value noise in [-1, 1]. */
function hash3(x, y, z) {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return h - Math.floor(h);
}
function valueNoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const lerp = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  const x00 = lerp(c(0, 0, 0), c(1, 0, 0), u), x10 = lerp(c(0, 1, 0), c(1, 1, 0), u);
  const x01 = lerp(c(0, 0, 1), c(1, 0, 1), u), x11 = lerp(c(0, 1, 1), c(1, 1, 1), u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w) * 2 - 1;
}

function rotateAbout(p, axis, angle) {
  // Rodrigues about a unit axis through the origin.
  if (angle === 0) return;
  const c = Math.cos(angle), s = Math.sin(angle);
  const [kx, ky, kz] = axis;
  const dot = kx * p[0] + ky * p[1] + kz * p[2];
  const cx = ky * p[2] - kz * p[1];
  const cy = kz * p[0] - kx * p[2];
  const cz = kx * p[1] - ky * p[0];
  p[0] = p[0] * c + cx * s + kx * dot * (1 - c);
  p[1] = p[1] * c + cy * s + ky * dot * (1 - c);
  p[2] = p[2] * c + cz * s + kz * dot * (1 - c);
}

const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export class ShurikenEmitter {
  /**
   * @param {object} system     the ParticleSystem JSON
   * @param {object} renderer   the ParticleSystemRenderer JSON
   * @param {ShaderMaterial} material
   * @param {BufferGeometry} base  a quad (billboards) or the particle mesh
   * @param {number} index      position in the prefab, seeds the randoms
   */
  constructor(system, renderer, material, base, index) {
    this.system = system;
    this.renderer = renderer;
    this.index = index;
    this.renderMode = renderer.m_RenderMode;

    const main = system.InitialModule;
    /** Colours as authored, for a pack made in Gamma colour space (UnityFxEffect sets it). */
    this.gamma = false;
    this.capacity = this._estimateCapacity();

    this._buildShapeMatrix();
    this._plan = streamPlan(renderer);
    this._usesCustom2 = this._plan.some((slot) => slot && slot.id >= 35);

    const n = this.capacity;
    this.age = new Float32Array(n);
    this.life = new Float32Array(n);
    this.alive = new Uint8Array(n);
    this.pos = new Float32Array(n * 3);
    /** Base velocity: start velocity plus gravity and forces so far. */
    this.vel = new Float32Array(n * 3);
    /** Gravity modifier, rolled at birth. */
    this.gravity = new Float32Array(n);
    /** Gravity and world-space forces, brought into the system's space each step. */
    this._gravityLocal = GRAVITY.clone();
    this._toLocal = new Matrix3();
    /** Current velocity, kept for stretched billboards. */
    this.motion = new Float32Array(n * 3);
    this.size0 = new Float32Array(n * 3);
    this.rot = new Float32Array(n * 3);
    this.color0 = new Float32Array(n * 4);
    this.rand = new Float32Array(n * RANDOMS);
    this.flipRot = new Int8Array(n);
    this.count = 0;

    const geometry = new InstancedBufferGeometry();
    geometry.index = base.index;
    for (const name of Object.keys(base.attributes)) geometry.setAttribute(name, base.attributes[name]);
    const attr = (name, size) => {
      const a = new InstancedBufferAttribute(new Float32Array(n * size), size);
      a.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    this.attributes = {
      position: attr('iPosition', 3),
      size: attr('iSize', 3),
      rotation: attr('iRotation', 3),
      color: attr('iColor', 4),
      custom: attr('iCustom', 4),
      customZ: attr('iCustomZ', 1),
      customW: attr('iCustomW', 2),
      frame: attr('iFrame', 4),
      velocity: attr('iVelocity', 3)
    };
    geometry.instanceCount = 0;
    this.geometry = geometry;

    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.name = `Shuriken:${material.name}`;

    /**
     * Simulation space World: particles are placed in world space at birth,
     * through the node's matrix at that moment, so a moving system leaves
     * them behind (a projectile's trail). Their mesh then draws with an
     * identity world matrix, though it stays under the node for visibility.
     * Mesh particles aligned to Local follow the world axes instead.
     */
    this.worldSpace = system.moveWithTransform === 1;
    /** The node's world position at the last step and now (rate over distance). */
    this._moveFrom = new Vector3();
    this._moveTo = new Vector3();
    this._moveKnown = false;
    const emission = system.EmissionModule;
    this._emitsByDistance = !!emission?.enabled && maxOfMinMax(emission.rateOverDistance) > 0;
    /** Where along this step's path the particle being spawned is born, 0..1. */
    this._along = 1;

    /**
     * Sub-emitters. `subEmitters` are the systems this one triggers when a
     * particle is born ({ emitter, properties, probability }), and
     * `collisionSubEmitters` / `deathSubEmitters` when one hits a collision
     * plane or dies. A system that is one (`parentEmitter` set) never emits
     * on its own, only when told; `parentTrigger` is set when it fires on
     * Collision or Death, so it can outlast its parent's last birth.
     * Linked by UnityFxEffect from the prefab's SubModule.
     */
    this.subEmitters = [];
    this.collisionSubEmitters = [];
    this.deathSubEmitters = [];
    this.parentEmitter = null;
    this.parentTrigger = false;
    /**
     * Collision module, Planes type: the plane nodes (Object3D, their up axis
     * the normal), set by UnityFxEffect, and each step's planes in particle
     * space as flat [nx, ny, nz, d, ...].
     */
    this.collisionPlanes = [];
    this._planes = [];
    this._pending = [];
    this._subOrigin = null;
    this._spawnMatrix = new Matrix4();
    this._spawnBasis = new Matrix3();
    this._spawnScale = 1;
    if (this.worldSpace) {
      const identity = function () {
        this.matrixWorld.identity();
      };
      this.mesh.matrixAutoUpdate = false;
      this.mesh.updateMatrixWorld = identity;
      this.mesh.updateWorldMatrix = identity;
    }

    /**
     * Unity's Max Particles. The buffers start at the estimate above and
     * grow up to this when they fill: a sub-emitter fired by every death of
     * a busy parent (Icicle Rain's impacts) needs far more than one play of
     * its own bursts.
     */
    this.maxParticles = Math.min(main.maxNumParticles || 1000, MAX_CAPACITY);
    /** @type {import('./ShurikenTrails.js').ShurikenTrails|null} set by UnityFxEffect */
    this.trails = null;
    this.reset(1);
  }

  /** Modules the prefab enabled that this player ignores. */
  unsupportedModules() {
    return Object.keys(this.system).filter(
      (k) => k.endsWith('Module') && this.system[k]?.enabled && !MODULES_SUPPORTED.has(k)
    );
  }

  /** Seconds after play() when the last particle of this system dies. */
  get endTime() {
    const life = maxOfMinMax(this.system.InitialModule.startLifetime);
    // a Birth sub-emitter fires when its parent's last particle is born, a
    // Death or Collision one at the latest when it dies
    if (this.parentEmitter) {
      const parentEnd = this.parentTrigger ? this.parentEmitter.endTime : undefined;
      return (parentEnd ?? this.parentEmitter.lastEmitTime) + life;
    }
    return this.lastEmitTime + life;
  }

  /** Seconds after play() of the last emission, the latest start delay included. */
  get lastEmitTime() {
    const s = this.system;
    if (s.looping) return Infinity;
    if (this.parentEmitter) return this.parentEmitter.lastEmitTime;
    return maxOfMinMax(s.startDelay) + this._lastEmitLocal();
  }

  /**
   * System time of the last emission: the duration if it emits over time or
   * distance, otherwise its last burst. A one-shot burst system has finished
   * emitting long before a 25 s duration runs out.
   */
  _lastEmitLocal() {
    if (this._lastEmitCache !== undefined) return this._lastEmitCache;
    const s = this.system;
    const emission = s.EmissionModule;
    let lastEmit = 0;
    if (emission?.enabled) {
      if (maxOfMinMax(emission.rateOverTime) > 0 || maxOfMinMax(emission.rateOverDistance) > 0)
        lastEmit = s.lengthInSec;
      for (const b of emission.m_Bursts || []) {
        const cycles = Math.max(1, b.cycleCount || 1);
        const t = Math.min(s.lengthInSec, b.time + (cycles - 1) * b.repeatInterval);
        lastEmit = Math.max(lastEmit, t);
      }
    }
    this._lastEmitCache = lastEmit;
    return lastEmit;
  }

  _estimateCapacity() {
    const s = this.system;
    const emission = s.EmissionModule;
    const life = Math.max(0.01, maxOfMinMax(s.InitialModule.startLifetime));
    let n = 4;
    if (emission?.enabled) {
      const window = s.looping ? life : Math.min(life, s.lengthInSec);
      n += Math.ceil(maxOfMinMax(emission.rateOverTime) * window) + 1;
      // rate over distance: room for a system moving up to MAX_TRAVEL_SPEED
      n += Math.ceil(maxOfMinMax(emission.rateOverDistance) * MAX_TRAVEL_SPEED * window);
      for (const b of emission.m_Bursts || []) {
        const count = maxOfMinMax(b.countCurve);
        const cycles = Math.max(1, b.cycleCount || 1);
        const overlap = b.repeatInterval > 0 ? Math.min(cycles, Math.ceil(life / b.repeatInterval) + 1) : cycles;
        n += Math.ceil(count * overlap);
      }
    }
    const cap = s.InitialModule.maxNumParticles || 1000;
    return Math.max(1, Math.min(cap, n, MAX_CAPACITY));
  }

  _buildShapeMatrix() {
    const shape = this.system.ShapeModule;
    this.shapeMatrix = new Matrix4();
    this.shapeRotation = new Matrix4();
    this.shapeScale = new Vector3(1, 1, 1);
    if (!shape?.enabled) return;
    const deg = Math.PI / 180;
    // Unity Euler: Z, then X, then Y — three's 'YXZ' order.
    _euler.set(shape.m_Rotation.x * deg, shape.m_Rotation.y * deg, shape.m_Rotation.z * deg, 'YXZ');
    _quat.setFromEuler(_euler);
    _pos.set(shape.m_Position.x, shape.m_Position.y, shape.m_Position.z);
    _scale.set(shape.m_Scale.x, shape.m_Scale.y, shape.m_Scale.z);
    this.shapeMatrix.compose(_pos, _quat, _scale);
    this.shapeRotation.makeRotationFromQuaternion(_quat);
    this.shapeScale = _scale.clone();
  }

  /** Start over: clear particles, roll the delay, rewind the clock. */
  reset(seed) {
    // A system with Auto Random Seed off draws from its own fixed seed, so in
    // Unity two systems that share one (and are built alike) draw the same
    // numbers: 剧毒·飞弹攻击's trail systems follow its dart heads' random curved
    // paths exactly that way. Unity also replays such a system identically
    // every time; the play's seed is mixed in here so each cast still varies,
    // while systems with the same fixed seed stay in step within it.
    const own = this.system.autoRandomSeed === false
      ? (this.system.randomSeed >>> 0) * 40503 + 0x632be5ab
      : this.index * 40503;
    this.random = createRandom((seed * 2654435761 + own) >>> 0);
    // Rolls that are not the particle's own (a trail's ratio and random, a
    // sub-emitter's probability) come from a side stream, so a trail system
    // or one with sub-emitters keeps its particles' draws in step with a
    // system built alike that has neither: 剧毒·飞弹攻击's dart heads (with a
    // Birth sub-emitter) and their three trail systems.
    this.sideRandom = createRandom((seed * 2654435761 + own) ^ 0x5bd1e995);
    this.alive.fill(0);
    this.count = 0;
    this.geometry.instanceCount = 0;
    const delay = Math.max(0, evalMinMax(this.system.startDelay, 0, this.random()));
    // Prewarm (looping only) starts as though a cycle had already played; Unity
    // ignores the start delay then. Simulated at the first update, when the
    // node's matrices are current.
    this._needsPrewarm = !!this.system.prewarm && !!this.system.looping;
    this.delay = this._needsPrewarm ? 0 : delay;
    this.time = -this.delay;
    this.prevTime = this.time - 1e-6;
    this.rateCarry = 0;
    this.distanceCarry = 0;
    this._moveKnown = false;
    this._pending.length = 0;
    this.finishedEmitting = false;
    this.trails?.reset();
  }

  /** Seconds of system time since it started, delay included. */
  get elapsed() {
    return this.time + this.delay;
  }

  get liveCount() {
    return this.count;
  }

  get isAlive() {
    if (this.parentEmitter) return this.count > 0 || this._pending.length > 0;
    return !this.finishedEmitting || this.count > 0;
  }

  /**
   * Advance by `dt` seconds of effect time.
   * @param {number} dt
   * @param {boolean} [emit=true] false to let what is alive finish but spawn nothing
   */
  update(dt, emit = true) {
    const s = this.system;
    const step = dt * (s.simulationSpeed ?? 1);
    if (step <= 0) {
      this._write();
      this.trails?.write();
      return;
    }
    if (this._needsPrewarm) this._prewarm();
    const from = this.time;
    const to = from + step;
    this.time = to;

    this._updateWorldToLocal();
    if (this.collisionPlanes.length) this._updatePlanes();
    this._trackMotion();
    this._simulate(step);
    if (this.parentEmitter) {
      this.finishedEmitting = true;
      this._emitPending();
    } else if (emit) this._emit(from, to);
    else this.finishedEmitting = true;
    if (this.trails) this.trails.update();
    this._write();
    this.trails?.write();
  }

  /**
   * Particles live in the system's own space (its transform, under the effect
   * root), but gravity points down in the world: bring it, and any world-space
   * force, into that space, scale included. Uses last frame's matrices.
   */
  _updateWorldToLocal() {
    const parent = this.mesh.parent;
    if (!parent) return;
    if (this.worldSpace) {
      // particles already live in the world; new ones are placed through the
      // node's matrix as it is now, not as it was at the last render
      parent.updateWorldMatrix(true, false);
      const m = parent.matrixWorld;
      const e = m.elements;
      this._spawnMatrix.copy(m);
      this._spawnBasis.setFromMatrix4(m);
      this._spawnScale =
        (Math.hypot(e[0], e[1], e[2]) + Math.hypot(e[4], e[5], e[6]) + Math.hypot(e[8], e[9], e[10])) / 3;
      this._toLocal.identity();
      this._gravityLocal.copy(GRAVITY);
      return;
    }
    _m3.setFromMatrix4(parent.matrixWorld);
    if (Math.abs(_m3.determinant()) < 1e-12) return;
    this._toLocal.copy(_m3).invert();
    this._gravityLocal.copy(GRAVITY).applyMatrix3(this._toLocal);
  }

  /**
   * Prewarm: play one full cycle, unseen, before the first frame. Only the
   * cycle's last min(duration, longest lifetime) seconds can leave anything
   * alive, so only that is simulated, at 30 steps a second. Playback then
   * carries on at the start of the next cycle (its time-0 bursts fire).
   * Plasma Bolt's comet tail is this: a steady stream already flowing back
   * from the ball when it leaves the hand.
   */
  _prewarm() {
    this._needsPrewarm = false;
    this._prewarming = true;
    const s = this.system;
    const duration = Math.max(1e-4, s.lengthInSec);
    const window = Math.min(duration, Math.max(1e-3, maxOfMinMax(s.InitialModule.startLifetime)));
    const steps = Math.ceil(window * 30);
    const h = window / steps;
    this.time = duration - window;
    this.prevTime = this.time - 1e-6;
    this._updateWorldToLocal();
    for (let k = 0; k < steps; k++) {
      const from = this.time;
      this.time = from + h;
      this._simulate(h);
      this._emit(from, this.time);
    }
    this.time = duration;
    this.prevTime = duration - 1e-6;
    this._prewarming = false;
  }

  /**
   * Where the node was at the last step and is now, in the world, for rate
   * over distance. Only tracked for systems that emit by distance.
   */
  _trackMotion() {
    const parent = this.mesh.parent;
    if (!parent || !this._emitsByDistance) return;
    if (!this.worldSpace) parent.updateWorldMatrix(true, false);
    const e = parent.matrixWorld.elements;
    if (this._moveKnown) this._moveFrom.copy(this._moveTo);
    this._moveTo.set(e[12], e[13], e[14]);
    if (!this._moveKnown) this._moveFrom.copy(this._moveTo);
    this._moveKnown = true;
  }

  /* ------------------------------------------------------------------ */
  /* Emission                                                            */
  /* ------------------------------------------------------------------ */

  _emit(from, to) {
    const s = this.system;
    const emission = s.EmissionModule;
    const duration = Math.max(1e-4, s.lengthInSec);
    if (to < 0 || !emission?.enabled) {
      if (!emission?.enabled) this.finishedEmitting = true;
      return;
    }
    const start = Math.max(0, from);
    const end = s.looping ? to : Math.min(to, duration);
    if (!s.looping && (from >= duration || from > this._lastEmitLocal())) {
      this.finishedEmitting = true;
      return;
    }

    // Rate over time, spread across the step so a slow frame does not clump.
    const tNorm = (s.looping ? start % duration : start) / duration;
    if (end > start) {
      const rate = evalMinMax(emission.rateOverTime, tNorm, this.random());
      this.rateCarry += rate * (end - start);
      const n = Math.floor(this.rateCarry);
      this.rateCarry -= n;
      for (let i = 0; i < n; i++) {
        const at = start + ((i + 0.5) / n) * (end - start);
        this._spawn(at, to - at);
      }
    }

    // Rate over distance: per metre the node moved in the world this step.
    // Each is born where the node was at its moment along the path, and
    // aged accordingly, so a fast system lays an even trail.
    const travelled = end > start && this._moveKnown ? this._moveFrom.distanceTo(this._moveTo) : 0;
    if (travelled > 0) {
      this.distanceCarry += evalMinMax(emission.rateOverDistance, tNorm, this.random()) * travelled;
      const n = Math.floor(this.distanceCarry);
      this.distanceCarry -= n;
      for (let i = 0; i < n; i++) {
        this._along = (i + 1) / n;
        const at = start + this._along * (end - start);
        this._spawn(at, to - at);
      }
      this._along = 1;
    }

    // Bursts, once per loop for a looping system.
    const firstLoop = s.looping ? Math.floor(Math.max(0, this.prevTime) / duration) : 0;
    const lastLoop = s.looping ? Math.floor(to / duration) : 0;
    for (const b of emission.m_Bursts || []) {
      const cycles = b.cycleCount > 0 ? b.cycleCount : 1;
      const interval = Math.max(1e-4, b.repeatInterval);
      for (let loop = firstLoop; loop <= lastLoop; loop++) {
        for (let c = 0; c < cycles; c++) {
          const local = b.time + c * interval;
          if (local > duration) break;
          const at = loop * duration + local;
          if (at > to) break;
          if (at <= this.prevTime || at < 0) continue;
          if (this.random() > (b.probability ?? 1)) continue;
          const count = Math.round(evalMinMax(b.countCurve, local / duration, this.random()));
          this._burstCount = count;
          for (let i = 0; i < count; i++) {
            this._burstIndex = i;
            this._spawn(at, to - at);
          }
          this._burstCount = 0;
          // sound cues listen for bursts (src/audio/SfxTrack); not while prewarming unseen
          if (count > 0 && this.sfxListeners?.size && !this._prewarming) {
            for (const fn of this.sfxListeners) fn('burst', count, null);
          }
        }
      }
    }
    this.prevTime = to;
    if (!s.looping && to >= duration) this.finishedEmitting = true;
  }

  _spawn(atTime, initialAge) {
    if (this.count >= this.maxParticles) return;
    const i = this._freeSlot();
    if (i < 0) return;

    const s = this.system;
    const main = s.InitialModule;
    const rnd = this.rand;
    const ro = i * RANDOMS;
    for (let k = 0; k < RANDOMS; k++) rnd[ro + k] = this.random();
    const tSys = Math.min(1, Math.max(0, atTime / Math.max(1e-4, s.lengthInSec)));

    const life = Math.max(1e-3, evalMinMax(main.startLifetime, tSys, rnd[ro + R.LIFE]));
    if (initialAge >= life) return;
    this.alive[i] = 1;
    this.count++;
    this.trails?.born(i);
    this.age[i] = initialAge;
    this.life[i] = life;

    // size
    const s3 = i * 3;
    const size = evalMinMax(main.startSize, tSys, rnd[ro + R.SIZE]);
    if (main.size3D) {
      this.size0[s3] = size;
      this.size0[s3 + 1] = evalMinMax(main.startSizeY, tSys, rnd[ro + R.SIZE_Y]);
      this.size0[s3 + 2] = evalMinMax(main.startSizeZ, tSys, rnd[ro + R.SIZE_Z]);
    } else {
      this.size0[s3] = this.size0[s3 + 1] = this.size0[s3 + 2] = size;
    }

    // rotation (Unity's 2D rotation is about Z)
    const flip = rnd[ro + R.FLIP] < (main.randomizeRotationDirection || 0) ? -1 : 1;
    this.flipRot[i] = flip;
    this.rot[s3] = main.rotation3D ? evalMinMax(main.startRotationX, tSys, rnd[ro + R.ROT_X]) * flip : 0;
    this.rot[s3 + 1] = main.rotation3D ? evalMinMax(main.startRotationY, tSys, rnd[ro + R.ROT_Y]) * flip : 0;
    this.rot[s3 + 2] = evalMinMax(main.startRotation, tSys, rnd[ro + R.ROT]) * flip;

    // colour, kept in gamma like Unity; converted when written
    evalMinMaxGradient(main.startColor, tSys, rnd[ro + R.COLOR], _color);
    const c4 = i * 4;
    this.color0[c4] = _color.r;
    this.color0[c4 + 1] = _color.g;
    this.color0[c4 + 2] = _color.b;
    this.color0[c4 + 3] = _color.a;

    // position and direction from the shape
    this._spawnTime = atTime;
    this._sampleShape(_pos, _dir);
    const speed = evalMinMax(main.startSpeed, tSys, rnd[ro + R.SPEED]);
    this.pos[s3] = _pos.x;
    this.pos[s3 + 1] = _pos.y;
    this.pos[s3 + 2] = _pos.z;
    this.vel[s3] = _dir.x * speed;
    this.vel[s3 + 1] = _dir.y * speed;
    this.vel[s3 + 2] = _dir.z * speed;
    this.gravity[i] = evalMinMax(main.gravityModifier, tSys, rnd[ro + R.GRAVITY]);
    this.motion[s3] = _dir.x * Math.max(speed, 1e-5);
    this.motion[s3 + 1] = _dir.y * Math.max(speed, 1e-5);
    this.motion[s3 + 2] = _dir.z * Math.max(speed, 1e-5);
    if (this.worldSpace) this._toWorld(s3);
    if (this._subOrigin) this._placeAtParent(s3, c4, this._subOrigin);

    // catch up on the part of the step it already lived through
    if (initialAge > 0) this._advanceParticle(i, initialAge);

    // Birth sub-emitters fire for every particle born
    if (this.subEmitters.length) this._fireSubEmitters(this.subEmitters, i, initialAge);
  }

  /**
   * A particle of `parent` was just born (Unity's Birth sub-emitter): this
   * system emits its opening bursts where that particle is. Queued, and
   * spawned after this system's own step, so they are not aged twice.
   *
   * `properties` is Unity's inherit mask: 1 colour, 2 size (the parent
   * particle's current size multiplies the start size), 4 rotation,
   * 8 lifetime, 16 duration. Colour and size are applied.
   */
  _trigger(parent, i, properties, initialAge) {
    const s3 = i * 3;
    const origin = new Vector3(parent.pos[s3], parent.pos[s3 + 1], parent.pos[s3 + 2]);
    if (!parent.worldSpace && parent.mesh.parent) {
      parent.mesh.parent.updateWorldMatrix(true, false);
      origin.applyMatrix4(parent.mesh.parent.matrixWorld);
    }
    // sound cues hear each trigger (an icicle landing), where it happens in the world
    if (this.sfxListeners?.size && !parent._prewarming) {
      for (const fn of this.sfxListeners) fn('trigger', 1, origin);
    }
    // Unity aims a sub-emitter along its parent particle's velocity: a
    // shapeless one fires the way the parent is going. 雷暴·环形电弹's 15
    // bolts fly out round the ring because their parents drift outward at
    // 0.07 m/s. A parent at rest leaves the sub-emitter as it is.
    let heading = parent._velocityNow(i, new Vector3());
    if (heading.lengthSq() < 1e-12) heading = null;
    else if (!parent.worldSpace && parent.mesh.parent) heading.transformDirection(parent.mesh.parent.matrixWorld);
    else heading.normalize();
    if (!this.worldSpace && this.mesh.parent) {
      this.mesh.parent.updateWorldMatrix(true, false);
      origin.applyMatrix4(_m4.copy(this.mesh.parent.matrixWorld).invert());
      heading?.transformDirection(_m4);
    }
    const c4 = i * 4;
    this._pending.push({
      origin,
      heading,
      age: initialAge,
      size: properties & 2 ? parent._currentSize(i) : 1,
      color:
        properties & 1
          ? [parent.color0[c4], parent.color0[c4 + 1], parent.color0[c4 + 2], parent.color0[c4 + 3]]
          : null
    });
  }

  _emitPending() {
    if (!this._pending.length) return;
    const emission = this.system.EmissionModule;
    for (const p of this._pending) {
      this._subOrigin = p;
      for (const b of emission?.enabled ? emission.m_Bursts || [] : []) {
        if (b.time > 1e-4) continue; // later bursts and rate over time: not played back
        if (this.random() > (b.probability ?? 1)) continue;
        const count = Math.round(evalMinMax(b.countCurve, 0, this.random()));
        for (let k = 0; k < count; k++) this._spawn(0, p.age);
      }
    }
    this._subOrigin = null;
    this._pending.length = 0;
  }

  /**
   * A sub-emitted particle: the system sits where the parent particle is, so
   * its own origin moves there (its shape and rotation still apply).
   */
  _placeAtParent(s3, c4, sub) {
    if (this.worldSpace) {
      const e = this._spawnMatrix.elements;
      this.pos[s3] -= e[12];
      this.pos[s3 + 1] -= e[13];
      this.pos[s3 + 2] -= e[14];
    }
    if (sub.heading) this._turnToHeading(s3, sub.heading);
    this.pos[s3] += sub.origin.x;
    this.pos[s3 + 1] += sub.origin.y;
    this.pos[s3 + 2] += sub.origin.z;
    if (sub.size !== 1) {
      this.size0[s3] *= sub.size;
      this.size0[s3 + 1] *= sub.size;
      this.size0[s3 + 2] *= sub.size;
    }
    if (sub.color) for (let k = 0; k < 4; k++) this.color0[c4 + k] *= sub.color[k];
  }

  /**
   * A sub-emitted particle, turned with its system so that the system's
   * forward points along `heading` (the parent's velocity, in simulation
   * space): its offset from the system, its velocity and its motion.
   */
  _turnToHeading(s3, heading) {
    _fwd.set(0, 0, 1);
    if (this.worldSpace) _fwd.applyMatrix3(this._spawnBasis).normalize();
    lookRotation(heading, _turn).multiply(lookRotation(_fwd, _turn2).invert());
    for (const v of [this.pos, this.vel, this.motion]) {
      _dir2.set(v[s3], v[s3 + 1], v[s3 + 2]).applyQuaternion(_turn);
      v[s3] = _dir2.x;
      v[s3 + 1] = _dir2.y;
      v[s3 + 2] = _dir2.z;
    }
  }

  /**
   * Particle `i`'s velocity now, in simulation space: its start velocity and
   * the forces so far, plus Velocity over Lifetime's linear and radial terms
   * and speed modifier (orbital, noise and limits are left out).
   */
  _velocityNow(i, out) {
    const s3 = i * 3;
    out.set(this.vel[s3], this.vel[s3 + 1], this.vel[s3 + 2]);
    const vol = this.system.VelocityModule;
    if (!vol?.enabled) return out;
    const ro = i * RANDOMS;
    const rnd = this.rand;
    const t = Math.min(1, this.age[i] / this.life[i]);
    _dir2.set(
      evalMinMax(vol.x, t, rnd[ro + R.VEL_X]),
      evalMinMax(vol.y, t, rnd[ro + R.VEL_Y]),
      evalMinMax(vol.z, t, rnd[ro + R.VEL_Z])
    );
    if (this.worldSpace) {
      if (!vol.inWorldSpace) _dir2.applyMatrix3(this._spawnBasis);
    } else if (vol.inWorldSpace) _dir2.applyMatrix3(this._toLocal);
    out.add(_dir2);
    const radial = evalMinMax(vol.radial, t, rnd[ro + R.RADIAL]);
    if (radial !== 0) {
      const e = this.worldSpace ? this._spawnMatrix.elements : null;
      _dir2.set(
        this.pos[s3] - (e ? e[12] : 0),
        this.pos[s3 + 1] - (e ? e[13] : 0),
        this.pos[s3 + 2] - (e ? e[14] : 0)
      );
      const len = _dir2.length();
      if (len > 1e-6) out.addScaledVector(_dir2, radial / len);
    }
    return out.multiplyScalar(evalMinMax(vol.speedModifier, t, rnd[ro + R.SPEED_MOD]));
  }

  /** A particle's size now: start size times size over lifetime (X). */
  /** Particle `i`'s colour now (start colour times colour over lifetime), as authored. */
  _currentColor(i, out) {
    const c4 = i * 4;
    out.r = this.color0[c4];
    out.g = this.color0[c4 + 1];
    out.b = this.color0[c4 + 2];
    out.a = this.color0[c4 + 3];
    const colorModule = this.system.ColorModule;
    if (colorModule?.enabled) {
      const t = Math.min(1, this.age[i] / this.life[i]);
      evalMinMaxGradient(colorModule.gradient, t, this.rand[i * RANDOMS + R.COLOR_OL], _color);
      out.r *= _color.r;
      out.g *= _color.g;
      out.b *= _color.b;
      out.a *= _color.a;
    }
    return out;
  }

  _currentSize(i) {
    const sizeModule = this.system.SizeModule;
    let k = 1;
    if (sizeModule?.enabled) {
      const t = Math.min(1, this.age[i] / this.life[i]);
      k = evalMinMax(sizeModule.curve, t, this.rand[i * RANDOMS + R.SIZE_OL]);
    }
    return this.size0[i * 3] * k;
  }

  /** A new particle of a world-space system, from the node's space into the world's. */
  _toWorld(s3) {
    const k = this._spawnScale;
    _dir2.set(this.pos[s3], this.pos[s3 + 1], this.pos[s3 + 2]).applyMatrix4(this._spawnMatrix);
    // born earlier in the step: back along the path the node took
    if (this._along < 1) _dir2.addScaledVector(_back.copy(this._moveFrom).sub(this._moveTo), 1 - this._along);
    this.pos[s3] = _dir2.x;
    this.pos[s3 + 1] = _dir2.y;
    this.pos[s3 + 2] = _dir2.z;
    for (const v of [this.vel, this.motion]) {
      _dir2.set(v[s3], v[s3 + 1], v[s3 + 2]).applyMatrix3(this._spawnBasis);
      v[s3] = _dir2.x;
      v[s3 + 1] = _dir2.y;
      v[s3 + 2] = _dir2.z;
    }
    // sizes scale with the hierarchy, as Unity's default scaling mode does
    this.size0[s3] *= k;
    this.size0[s3 + 1] *= k;
    this.size0[s3 + 2] *= k;
  }

  _freeSlot() {
    for (let i = 0; i < this.capacity; i++) if (!this.alive[i]) return i;
    if (this.capacity >= this.maxParticles) return -1;
    const first = this.capacity;
    this._grow(Math.min(this.maxParticles, this.capacity * 2));
    return first;
  }

  /** Room for `n` particles: every per-particle array, and the GPU's copy. */
  _grow(n) {
    const old = this.capacity;
    const larger = (array, width) => {
      const next = new array.constructor(n * width);
      next.set(array);
      return next;
    };
    for (const [key, width] of [
      ['age', 1], ['life', 1], ['alive', 1], ['pos', 3], ['vel', 3], ['gravity', 1], ['motion', 3],
      ['size0', 3], ['rot', 3], ['color0', 4], ['rand', RANDOMS], ['flipRot', 1]
    ]) {
      this[key] = larger(this[key], width);
    }
    // the old GPU buffers are left to three.js; growth doubles, so it is rare
    for (const [key, a] of Object.entries(this.attributes)) {
      const next = new InstancedBufferAttribute(new Float32Array(n * a.itemSize), a.itemSize);
      next.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute(ATTRIBUTE_NAMES[key], next);
      this.attributes[key] = next;
    }
    // three.js notes the most instances a geometry can draw the first time it
    // binds it, and clamps every draw to that until the geometry is disposed:
    // without this, an emitter that grew still drew only its first estimate
    // (红焰·锥形裂地's 80 spikes, Birth sub-emitters estimated at one burst,
    // drew 7).
    delete this.geometry._maxInstanceCount;
    this.capacity = n;
    return old;
  }

  /**
   * How far round the shape's arc (0..1) the particle being spawned starts,
   * by the arc's mode. Random mode draws exactly one random number, as
   * before arc modes were played, so random-arc effects are unchanged.
   */
  _arcFraction(rand) {
    const arcData = this.system.ShapeModule.arc || {};
    const mode = arcData.mode ?? ArcMode.RANDOM;
    let f;
    if (mode === ArcMode.LOOP || mode === ArcMode.PING_PONG) {
      const t = this._spawnTime || 0;
      const tNorm = Math.min(1, Math.max(0, t / Math.max(1e-4, this.system.lengthInSec)));
      const phase = t * evalMinMax(arcData.speed, tNorm, 0.5);
      f = phase - Math.floor(phase);
      if (mode === ArcMode.PING_PONG && Math.floor(phase) % 2 !== 0) f = 1 - f;
    } else if (mode === ArcMode.BURST_SPREAD && this._burstCount > 0) {
      f = this._burstIndex / this._burstCount;
    } else {
      f = rand();
    }
    const spread = arcData.spread || 0;
    if (spread > 0) f = Math.floor(f / spread + 1e-6) * spread;
    return f;
  }

  /** A point and an emission direction in system space. */
  _sampleShape(pos, dir) {
    const shape = this.system.ShapeModule;
    if (!shape?.enabled) {
      pos.set(0, 0, 0);
      dir.set(0, 0, 1);
      return;
    }
    const rand = this.random;
    const radius = shape.radius?.value ?? 1;
    const thickness = shape.radiusThickness ?? 1;
    const arc = ((shape.arc?.value ?? 360) * Math.PI) / 180;
    const arcMode = shape.arc?.mode ?? ArcMode.RANDOM;

    switch (shape.type) {
      case Shape.SPHERE:
      case Shape.SPHERE_SHELL:
      case Shape.HEMISPHERE:
      case Shape.HEMISPHERE_SHELL: {
        const z = rand() * 2 - 1;
        const a = arcMode === ArcMode.RANDOM ? rand() * Math.PI * 2 : this._arcFraction(rand) * arc;
        const rr = Math.sqrt(1 - z * z);
        dir.set(rr * Math.cos(a), rr * Math.sin(a), z);
        if (shape.type >= Shape.HEMISPHERE) dir.z = Math.abs(dir.z);
        const shell = shape.type === Shape.SPHERE_SHELL || shape.type === Shape.HEMISPHERE_SHELL;
        const inner = shell ? 1 : 1 - thickness;
        const r = radius * Math.cbrt(inner ** 3 + (1 - inner ** 3) * rand());
        pos.copy(dir).multiplyScalar(r);
        break;
      }
      case Shape.CIRCLE:
      case Shape.CIRCLE_EDGE: {
        const a = this._arcFraction(rand) * arc;
        const inner = shape.type === Shape.CIRCLE_EDGE ? 1 : 1 - thickness;
        const r = radius * Math.sqrt(inner ** 2 + (1 - inner ** 2) * rand());
        dir.set(Math.cos(a), Math.sin(a), 0);
        pos.copy(dir).multiplyScalar(r);
        break;
      }
      case Shape.CONE:
      case Shape.CONE_SHELL:
      case Shape.CONE_VOLUME: {
        const a = this._arcFraction(rand) * arc;
        const inner = 1 - thickness;
        const r = Math.sqrt(inner ** 2 + (1 - inner ** 2) * rand());
        const angle = ((shape.angle ?? 25) * Math.PI) / 180;
        const ca = Math.cos(a), sa = Math.sin(a);
        pos.set(ca * r * radius, sa * r * radius, 0);
        const spread = Math.sin(angle) * r;
        dir.set(ca * spread, sa * spread, Math.cos(angle * r)).normalize();
        if (shape.type === Shape.CONE_VOLUME) pos.addScaledVector(dir, rand() * (shape.length ?? 5));
        break;
      }
      case Shape.BOX:
        pos.set(rand() - 0.5, rand() - 0.5, rand() - 0.5);
        dir.set(0, 0, 1);
        break;
      case Shape.EDGE:
        pos.set((rand() * 2 - 1) * radius, 0, 0);
        dir.set(0, 1, 0);
        break;
      case Shape.RECTANGLE:
        pos.set(rand() - 0.5, rand() - 0.5, 0);
        dir.set(0, 0, 1);
        break;
      case Shape.MESH:
        this._sampleMesh(shape, pos, dir);
        break;
      default:
        pos.set(0, 0, 0);
        dir.set(0, 0, 1);
    }

    const randomPos = shape.randomPositionAmount || 0;
    if (randomPos > 0) pos.x += (rand() * 2 - 1) * randomPos, pos.y += (rand() * 2 - 1) * randomPos, pos.z += (rand() * 2 - 1) * randomPos;
    const spherical = shape.sphericalDirectionAmount || 0;
    if (spherical > 0 && pos.lengthSq() > 1e-10) dir.lerp(_scale.copy(pos).normalize(), spherical).normalize();
    const randomDir = shape.randomDirectionAmount || 0;
    if (randomDir > 0) {
      const z = rand() * 2 - 1, a = rand() * Math.PI * 2, rr = Math.sqrt(1 - z * z);
      dir.lerp(_scale.set(rr * Math.cos(a), rr * Math.sin(a), z), randomDir).normalize();
    }

    pos.applyMatrix4(this.shapeMatrix);
    // A shape scaled to nothing (some packs use a zero-size box as a point)
    // still emits the way it faces: scaling the direction to zero would leave
    // the particle no velocity, and a stretched billboard no direction.
    _dir2.copy(dir).multiply(this.shapeScale);
    if (_dir2.lengthSq() > 1e-12) dir.copy(_dir2);
    dir.applyMatrix4(this.shapeRotation).normalize();
  }

  /**
   * The Mesh shape (`shapeMesh`, set by UnityFxEffect): a point on one of the
   * mesh's vertices (placement 0), edges (1) or triangles (2), emitting along
   * the surface normal there. Edges are walked by `m_MeshSpawn` as an arc is
   * (Random, Loop, Ping-pong, Burst spread, with its speed and spread), over
   * the edges laid end to end by length; triangles are picked by area.
   */
  _sampleMesh(shape, pos, dir) {
    const mesh = this._meshSampler();
    const rand = this.random;
    if (!mesh) {
      pos.set(0, 0, 0);
      dir.set(0, 0, 1);
      return;
    }
    const placement = shape.placementMode ?? 2;
    const P = mesh.positions, N = mesh.normals;
    const at = (k, out) => out.set(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]);
    const normalAt = (k, out) => (N ? out.set(N[k * 3], N[k * 3 + 1], N[k * 3 + 2]) : out.set(0, 1, 0));
    if (placement === 0) {
      const k = Math.min(mesh.count - 1, Math.floor(rand() * mesh.count));
      at(k, pos);
      normalAt(k, dir);
    } else if (placement === 1 && mesh.edges.length) {
      const f = this._spawnFraction(shape.m_MeshSpawn, rand) * mesh.edgeLength;
      const e = mesh.edges, c = mesh.edgeCumulative;
      let lo = 0, hi = c.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (c[mid] < f) lo = mid + 1;
        else hi = mid;
      }
      const a = e[lo * 2], b = e[lo * 2 + 1];
      const before = lo ? c[lo - 1] : 0;
      const t = (f - before) / Math.max(1e-6, c[lo] - before);
      at(a, pos).lerp(at(b, _meshB), t);
      normalAt(a, dir).lerp(normalAt(b, _meshB), t);
    } else {
      const f = rand() * mesh.area;
      const c = mesh.triangleCumulative;
      let lo = 0, hi = c.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (c[mid] < f) lo = mid + 1;
        else hi = mid;
      }
      const [i0, i1, i2] = [mesh.index[lo * 3], mesh.index[lo * 3 + 1], mesh.index[lo * 3 + 2]];
      let u = rand(), v = rand();
      if (u + v > 1) (u = 1 - u), (v = 1 - v);
      at(i0, pos);
      pos.addScaledVector(at(i1, _meshB).sub(at(i0, _meshC)), u);
      pos.addScaledVector(at(i2, _meshB).sub(at(i0, _meshC)), v);
      normalAt(i0, dir);
    }
    if (dir.lengthSq() < 1e-10) dir.set(0, 0, 1);
    dir.normalize();
    pos.addScaledVector(dir, shape.m_MeshNormalOffset || 0);
  }

  /** How far (0..1) along the mesh's edges, by the spawn mode (see `_arcFraction`). */
  _spawnFraction(spawn, rand) {
    const mode = spawn?.mode ?? ArcMode.RANDOM;
    let f;
    if (mode === ArcMode.LOOP || mode === ArcMode.PING_PONG) {
      const t = this._spawnTime || 0;
      const tNorm = Math.min(1, Math.max(0, t / Math.max(1e-4, this.system.lengthInSec)));
      const phase = t * evalMinMax(spawn.speed, tNorm, 0.5);
      f = phase - Math.floor(phase);
      if (mode === ArcMode.PING_PONG && Math.floor(phase) % 2 !== 0) f = 1 - f;
    } else if (mode === ArcMode.BURST_SPREAD && this._burstCount > 0) {
      f = this._burstIndex / this._burstCount;
    } else {
      f = rand();
    }
    const spread = spawn?.spread || 0;
    if (spread > 0) f = Math.floor(f / spread + 1e-6) * spread;
    return Math.min(1 - 1e-6, f);
  }

  /** The shape mesh as arrays to sample: unique edges and triangles, by length and area. */
  _meshSampler() {
    if (this._meshCache !== undefined) return this._meshCache;
    const geometry = this.shapeMesh;
    if (!geometry?.attributes?.position) return (this._meshCache = null);
    const positions = geometry.attributes.position.array;
    const normals = geometry.attributes.normal?.array ?? null;
    const count = geometry.attributes.position.count;
    const index = geometry.index ? geometry.index.array : Array.from({ length: count }, (_, k) => k);
    // edges shared by two triangles are one edge; vertices split for normals
    // or UVs are one point
    const key = (k) =>
      `${positions[k * 3].toFixed(5)},${positions[k * 3 + 1].toFixed(5)},${positions[k * 3 + 2].toFixed(5)}`;
    const seen = new Set();
    const edges = [];
    const edgeCumulative = [];
    let edgeLength = 0;
    const triangleCumulative = [];
    let area = 0;
    for (let t = 0; t + 2 < index.length; t += 3) {
      const tri = [index[t], index[t + 1], index[t + 2]];
      _meshB.set(positions[tri[1] * 3], positions[tri[1] * 3 + 1], positions[tri[1] * 3 + 2]);
      _meshC.set(positions[tri[2] * 3], positions[tri[2] * 3 + 1], positions[tri[2] * 3 + 2]);
      _meshA.set(positions[tri[0] * 3], positions[tri[0] * 3 + 1], positions[tri[0] * 3 + 2]);
      _meshB.sub(_meshA);
      _meshC.sub(_meshA);
      area += _meshB.cross(_meshC).length() / 2;
      triangleCumulative.push(area);
      for (const [a, b] of [[tri[0], tri[1]], [tri[1], tri[2]], [tri[2], tri[0]]]) {
        const ka = key(a), kb = key(b);
        const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const length = Math.hypot(
          positions[a * 3] - positions[b * 3],
          positions[a * 3 + 1] - positions[b * 3 + 1],
          positions[a * 3 + 2] - positions[b * 3 + 2]
        );
        if (length < 1e-6) continue;
        edges.push(a, b);
        edgeLength += length;
        edgeCumulative.push(edgeLength);
      }
    }
    this._meshCache = { positions, normals, count, index, edges, edgeCumulative, edgeLength, triangleCumulative, area };
    return this._meshCache;
  }

  /* ------------------------------------------------------------------ */
  /* Simulation                                                          */
  /* ------------------------------------------------------------------ */

  _simulate(dt) {
    const collides = this._planes.length > 0;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.alive[i]) continue;
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this._die(i);
        continue;
      }
      this._advanceParticle(i, dt);
      if (collides) this._collide(i);
    }
  }

  /** Particle `i` is gone: its Death sub-emitters fire where it was. */
  _die(i) {
    if (this.deathSubEmitters.length) this._fireSubEmitters(this.deathSubEmitters, i);
    this.trails?.died(i);
    this.alive[i] = 0;
    this.count--;
  }

  _fireSubEmitters(links, i, initialAge = 0) {
    for (const link of links) {
      if (link.probability >= 1 || this.sideRandom() <= link.probability) link.emitter._trigger(this, i, link.properties, initialAge);
    }
  }

  /**
   * The collision planes (Unity's Planes type) in this system's space, as
   * n·p + d = 0 with n the plane node's up axis. Normals go through the
   * transpose of the node's world matrix, so a scaled hierarchy keeps them
   * perpendicular.
   */
  _updatePlanes() {
    const parent = this.mesh.parent;
    this._planes.length = 0;
    if (!parent) return;
    if (!this.worldSpace) {
      parent.updateWorldMatrix(true, false);
      _m4.copy(parent.matrixWorld).invert();
      _m3.setFromMatrix4(parent.matrixWorld).transpose();
    }
    for (const plane of this.collisionPlanes) {
      plane.updateWorldMatrix(true, false);
      const e = plane.matrixWorld.elements;
      _pos.set(e[12], e[13], e[14]);
      _dir.set(e[4], e[5], e[6]);
      if (!this.worldSpace) {
        _pos.applyMatrix4(_m4);
        _dir.applyMatrix3(_m3);
      }
      if (_dir.lengthSq() < 1e-12) continue;
      _dir.normalize();
      this._planes.push(_dir.x, _dir.y, _dir.z, -_dir.dot(_pos));
    }
  }

  /**
   * A particle whose sphere (half its size times Radius Scale) crosses a
   * plane is put back on it and fires its Collision sub-emitters there. It
   * then loses Lifetime Loss of its lifetime: at 1 it dies on the spot, and
   * its Death sub-emitters fire too. A survivor bounces: the part of its base
   * velocity into the plane reverses, times Bounce, and Dampen bleeds speed.
   * Velocity over Lifetime keeps pushing after a bounce (an approximation).
   */
  _collide(i) {
    const c = this.system.CollisionModule;
    const planes = this._planes;
    const pos = this.pos;
    const s3 = i * 3;
    const radius = this._currentSize(i) * 0.5 * (c.radiusScale ?? 1);
    for (let k = 0; k < planes.length; k += 4) {
      const nx = planes[k], ny = planes[k + 1], nz = planes[k + 2];
      const depth = nx * pos[s3] + ny * pos[s3 + 1] + nz * pos[s3 + 2] + planes[k + 3] - radius;
      if (depth >= 0) continue;
      pos[s3] -= nx * depth;
      pos[s3 + 1] -= ny * depth;
      pos[s3 + 2] -= nz * depth;
      if (this.collisionSubEmitters.length) this._fireSubEmitters(this.collisionSubEmitters, i);

      const t = Math.min(1, this.age[i] / this.life[i]);
      const loss = c.m_EnergyLossOnCollision ? evalMinMax(c.m_EnergyLossOnCollision, t, 0.5) : 0;
      this.age[i] += loss * this.life[i];
      if (this.age[i] >= this.life[i]) {
        this._die(i);
        return;
      }
      const bounce = c.m_Bounce ? evalMinMax(c.m_Bounce, t, 0.5) : 1;
      const keep = 1 - (c.m_Dampen ? evalMinMax(c.m_Dampen, t, 0.5) : 0);
      const v = this.vel;
      const into = nx * v[s3] + ny * v[s3 + 1] + nz * v[s3 + 2];
      if (into < 0) {
        v[s3] -= (1 + bounce) * into * nx;
        v[s3 + 1] -= (1 + bounce) * into * ny;
        v[s3 + 2] -= (1 + bounce) * into * nz;
      }
      v[s3] *= keep;
      v[s3 + 1] *= keep;
      v[s3 + 2] *= keep;
      const m = this.motion;
      const speed = Math.hypot(m[s3], m[s3 + 1], m[s3 + 2]) * keep;
      if (speed < (c.minKillSpeed ?? 0) || speed > (c.maxKillSpeed ?? Infinity)) {
        this._die(i);
        return;
      }
    }
  }

  /** Move particle `i` forward by `dt` (its age is already advanced). */
  _advanceParticle(i, dt) {
    const s = this.system;
    const s3 = i * 3;
    const ro = i * RANDOMS;
    const rnd = this.rand;
    const t = Math.min(1, this.age[i] / this.life[i]);
    const vel = this.vel;

    // gravity and Force over Lifetime accumulate into the base velocity
    const g = this.gravity[i];
    if (g) {
      vel[s3] += this._gravityLocal.x * g * dt;
      vel[s3 + 1] += this._gravityLocal.y * g * dt;
      vel[s3 + 2] += this._gravityLocal.z * g * dt;
    }
    const force = s.ForceModule;
    if (force?.enabled) {
      const r = force.randomizePerFrame ? this.random() : rnd[ro + R.FORCE];
      _dir.set(evalMinMax(force.x, t, r), evalMinMax(force.y, t, r), evalMinMax(force.z, t, r));
      if (this.worldSpace) {
        if (!force.inWorldSpace) _dir.applyMatrix3(this._spawnBasis);
      } else if (force.inWorldSpace) _dir.applyMatrix3(this._toLocal);
      vel[s3] += _dir.x * dt;
      vel[s3 + 1] += _dir.y * dt;
      vel[s3 + 2] += _dir.z * dt;
    }

    let vx = vel[s3];
    let vy = vel[s3 + 1];
    let vz = vel[s3 + 2];
    let speedMod = 1;

    const vol = s.VelocityModule;
    if (vol?.enabled) {
      // the module's own axes (local unless "World" is ticked) into the
      // space the particles live in, as the Force module does. Torrent
      // Beam's smoke (World simulation, local velocity) flew backward when
      // the beam was turned to its aim.
      _dir.set(
        evalMinMax(vol.x, t, rnd[ro + R.VEL_X]),
        evalMinMax(vol.y, t, rnd[ro + R.VEL_Y]),
        evalMinMax(vol.z, t, rnd[ro + R.VEL_Z])
      );
      if (this.worldSpace) {
        if (!vol.inWorldSpace) _dir.applyMatrix3(this._spawnBasis);
      } else if (vol.inWorldSpace) _dir.applyMatrix3(this._toLocal);
      vx += _dir.x;
      vy += _dir.y;
      vz += _dir.z;
      const radial = evalMinMax(vol.radial, t, rnd[ro + R.RADIAL]);
      if (radial !== 0) {
        // out from the system's centre: its node's position for a world-space system
        const e = this.worldSpace ? this._spawnMatrix.elements : null;
        const px = this.pos[s3] - (e ? e[12] : 0), py = this.pos[s3 + 1] - (e ? e[13] : 0), pz = this.pos[s3 + 2] - (e ? e[14] : 0);
        const len = Math.hypot(px, py, pz);
        if (len > 1e-6) {
          vx += (px / len) * radial;
          vy += (py / len) * radial;
          vz += (pz / len) * radial;
        }
      }
      speedMod = evalMinMax(vol.speedModifier, t, rnd[ro + R.SPEED_MOD]);
      const ox = evalMinMax(vol.orbitalX, t, rnd[ro + R.ORBIT]);
      const oy = evalMinMax(vol.orbitalY, t, rnd[ro + R.ORBIT]);
      const oz = evalMinMax(vol.orbitalZ, t, rnd[ro + R.ORBIT]);
      if (ox || oy || oz) {
        const p = [this.pos[s3], this.pos[s3 + 1], this.pos[s3 + 2]];
        rotateAbout(p, AXES[0], ox * dt * speedMod);
        rotateAbout(p, AXES[1], oy * dt * speedMod);
        rotateAbout(p, AXES[2], oz * dt * speedMod);
        this.pos[s3] = p[0];
        this.pos[s3 + 1] = p[1];
        this.pos[s3 + 2] = p[2];
      }
    }
    vx *= speedMod;
    vy *= speedMod;
    vz *= speedMod;

    // Limit Velocity: speed above the limit is bled off by `dampen`, and the
    // loss comes out of the base velocity so it carries forward; drag slows
    // everything. Separate-axis limits are not implemented (whole speed only).
    const limit = s.ClampVelocityModule;
    if (limit?.enabled) {
      let k = 1;
      const speed = Math.hypot(vx, vy, vz);
      const max = evalMinMax(limit.magnitude, t, rnd[ro + R.LIMIT]);
      if (speed > max && speed > 1e-6) {
        const keep = Math.pow(1 - Math.min(1, Math.max(0, limit.dampen ?? 0)), dt * DAMPEN_FPS);
        k = (max + (speed - max) * keep) / speed;
      }
      const drag = limit.drag ? evalMinMax(limit.drag, t, rnd[ro + R.LIMIT]) : 0;
      if (drag > 0) k *= Math.max(0, 1 - drag * dt);
      if (k !== 1) {
        vel[s3] -= vx * (1 - k);
        vel[s3 + 1] -= vy * (1 - k);
        vel[s3 + 2] -= vz * (1 - k);
        vx *= k;
        vy *= k;
        vz *= k;
      }
    }

    const noise = s.NoiseModule;
    if (noise?.enabled) {
      const strength = evalMinMax(noise.strength, t, rnd[ro + R.NOISE]) * evalMinMax(noise.positionAmount, t, 0);
      if (strength !== 0) {
        const f = noise.frequency || 1;
        const scroll = evalMinMax(noise.scrollSpeed, t, 0) * this.elapsed;
        // one field shared by every particle, scrolling over time, as in Unity
        const px = this.pos[s3] * f + scroll, py = this.pos[s3 + 1] * f, pz = this.pos[s3 + 2] * f;
        vx += valueNoise(px, py, pz) * strength;
        vy += valueNoise(px + 31.4, py + 17.2, pz) * strength;
        vz += valueNoise(px, py + 47.9, pz + 23.1) * strength;
      }
    }

    this.pos[s3] += vx * dt;
    this.pos[s3 + 1] += vy * dt;
    this.pos[s3 + 2] += vz * dt;

    // stretched billboards point along the current velocity; when it stops,
    // they keep the last direction it had
    const speed = Math.hypot(vx, vy, vz);
    const m = this.motion;
    if (speed > 1e-6) {
      m[s3] = vx;
      m[s3 + 1] = vy;
      m[s3 + 2] = vz;
    } else {
      const last = Math.hypot(m[s3], m[s3 + 1], m[s3 + 2]) || 1;
      m[s3] *= 1e-6 / last;
      m[s3 + 1] *= 1e-6 / last;
      m[s3 + 2] *= 1e-6 / last;
    }

    const rol = s.RotationModule;
    if (rol?.enabled) {
      const flip = this.flipRot[i];
      const r = rnd[ro + R.ROT_OL];
      if (rol.separateAxes) {
        this.rot[s3] += evalMinMax(rol.x, t, r) * dt * flip;
        this.rot[s3 + 1] += evalMinMax(rol.y, t, r) * dt * flip;
      }
      this.rot[s3 + 2] += evalMinMax(rol.curve, t, r) * dt * flip;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Output                                                              */
  /* ------------------------------------------------------------------ */

  _customVector(module, mode, prefix, t, ro, out) {
    if (!module?.enabled || mode === 0) {
      out.r = out.g = out.b = out.a = 0;
      return out;
    }
    if (mode === 2) return evalMinMaxGradient(module[prefix.replace('vector', 'color')], t, this.rand[ro + R.CUSTOM], out);
    const rnd = this.rand;
    out.r = evalMinMax(module[`${prefix}_0`], t, rnd[ro + R.CUSTOM]);
    out.g = evalMinMax(module[`${prefix}_1`], t, rnd[ro + R.CUSTOM + 1]);
    out.b = evalMinMax(module[`${prefix}_2`], t, rnd[ro + R.CUSTOM + 2]);
    out.a = evalMinMax(module[`${prefix}_3`], t, rnd[ro + R.CUSTOM + 3]);
    return out;
  }

  _write() {
    const s = this.system;
    const a = this.attributes;
    const P = a.position.array, S = a.size.array, Rt = a.rotation.array, C = a.color.array;
    const U = a.custom.array, UZ = a.customZ.array, UW = a.customW.array, F = a.frame.array, V = a.velocity.array;
    const sizeModule = s.SizeModule;
    const colorModule = s.ColorModule;
    const uvModule = s.UVModule;
    const custom = s.CustomDataModule;
    const plan = this._plan;
    const c2 = { r: 0, g: 0, b: 0, a: 0 };

    let n = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.alive[i]) continue;
      const t = Math.min(1, this.age[i] / this.life[i]);
      const s3 = i * 3, c4 = i * 4, ro = i * RANDOMS;
      const o3 = n * 3, o4 = n * 4;

      P[o3] = this.pos[s3];
      P[o3 + 1] = this.pos[s3 + 1];
      P[o3 + 2] = this.pos[s3 + 2];

      let sx = 1, sy = 1, sz = 1;
      if (sizeModule?.enabled) {
        const r = this.rand[ro + R.SIZE_OL];
        if (sizeModule.separateAxes) {
          sx = evalMinMax(sizeModule.curve, t, r);
          sy = evalMinMax(sizeModule.y, t, r);
          sz = evalMinMax(sizeModule.z, t, r);
        } else {
          sx = sy = sz = evalMinMax(sizeModule.curve, t, r);
        }
      }
      S[o3] = this.size0[s3] * sx;
      S[o3 + 1] = this.size0[s3 + 1] * sy;
      S[o3 + 2] = this.size0[s3 + 2] * sz;

      Rt[o3] = this.rot[s3];
      Rt[o3 + 1] = this.rot[s3 + 1];
      Rt[o3 + 2] = this.rot[s3 + 2];

      let cr = this.color0[c4], cg = this.color0[c4 + 1], cb = this.color0[c4 + 2], ca = this.color0[c4 + 3];
      if (colorModule?.enabled) {
        evalMinMaxGradient(colorModule.gradient, t, this.rand[ro + R.COLOR_OL], _color);
        cr *= _color.r;
        cg *= _color.g;
        cb *= _color.b;
        ca *= _color.a;
      }
      // a linear project turns its colours linear; a gamma one uses them as authored
      C[o4] = this.gamma ? cr : gammaToLinear(cr);
      C[o4 + 1] = this.gamma ? cg : gammaToLinear(cg);
      C[o4 + 2] = this.gamma ? cb : gammaToLinear(cb);
      C[o4 + 3] = ca;

      // custom vertex streams, packed as the renderer packs them
      const c1 = this._customVector(custom, custom?.mode0 ?? 0, 'vector0', t, ro, _custom);
      if (this._usesCustom2) this._customVector(custom, custom?.mode1 ?? 0, 'vector1', t, ro + 4, c2);
      const value = (slot) => {
        if (!slot) return 0;
        const { id, k } = slot;
        if (id >= 31 && id <= 34) return [c1.r, c1.g, c1.b, c1.a][k];
        if (id >= 35 && id <= 38) return [c2.r, c2.g, c2.b, c2.a][k];
        if (id === 21) return t;
        if (id === 22) return 1 / this.life[i];
        if (id >= 23 && id <= 26) return this.rand[ro + R.STABLE + k];
        return 0;
      };
      U[o4] = value(plan[0]);
      U[o4 + 1] = value(plan[1]);
      U[o4 + 2] = value(plan[2]);
      U[o4 + 3] = value(plan[3]);
      UZ[n] = value(plan[4]);
      UW[n * 2] = value(plan[5]);
      UW[n * 2 + 1] = value(plan[6]);

      // texture sheet
      if (uvModule?.enabled && uvModule.mode === 0) {
        const tx = Math.max(1, uvModule.tilesX), ty = Math.max(1, uvModule.tilesY);
        const singleRow = uvModule.animationType === 1;
        const frames = singleRow ? tx : tx * ty;
        const cycles = uvModule.cycles || 1;
        const local = (t * cycles) % 1;
        const f =
          evalMinMax(uvModule.frameOverTime, local, this.rand[ro + R.FRAME]) +
          evalMinMax(uvModule.startFrame, 0, this.rand[ro + R.START_FRAME]);
        const idx = ((Math.floor(f * frames) % frames) + frames) % frames;
        let row;
        let col;
        if (singleRow) {
          row = uvModule.rowMode === 1
            ? Math.floor(this.rand[ro + R.ROW] * ty)
            : Math.min(ty - 1, uvModule.rowIndex || 0);
          col = idx;
        } else {
          row = Math.floor(idx / tx);
          col = idx % tx;
        }
        F[o4] = col / tx;
        F[o4 + 1] = 1 - (row + 1) / ty;
        F[o4 + 2] = 1 / tx;
        F[o4 + 3] = 1 / ty;
      } else {
        F[o4] = 0;
        F[o4 + 1] = 0;
        F[o4 + 2] = 1;
        F[o4 + 3] = 1;
      }

      V[o3] = this.motion[s3];
      V[o3 + 1] = this.motion[s3 + 1];
      V[o3 + 2] = this.motion[s3 + 2];
      n++;
    }

    this.geometry.instanceCount = n;
    if (n > 0) {
      for (const attribute of Object.values(a)) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, n * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.geometry.dispose();
    this.trails?.dispose();
  }
}


import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector3 } from 'three';
import { evalMinMax, evalMinMaxGradient, gammaToLinear } from './curves.js';

/**
 * Unity's Trails module, in Particles mode: each particle drags a ribbon
 * through the places it has been. Played here because the red-flame packs
 * draw their bullets' streaks with it (红焰·弹道拖尾 is nothing but two
 * trails), and the fireballs' and orbs' sparks carry them too.
 *
 * Each particle keeps its recent positions: a new one when it has moved
 * `minVertexDistance` from the last, each living `lifetime` × the particle's
 * lifetime. The ribbon runs from the particle (the head) back through them;
 * along it (0 at the head, 1 at the tail) `widthOverTrail` scales the width
 * and `colorOverTrail` the colour, and `colorOverLifetime` follows the
 * particle's age. Width is the particle's size when `sizeAffectsWidth`, and
 * the colour the particle's when `inheritParticleColor`. The strip is built
 * here and drawn with the renderer's trail material (its second), the sides
 * turned to the camera in the vertex shader (UberFxMaterial, RENDER_MODE 6).
 *
 * `worldSpace` trails stay where they were laid (a bullet's streak); local
 * ones move with the system. `dieWithParticles` off lets a dead particle's
 * trail fade out on its own. Ribbon mode (one strip through all particles)
 * is not played.
 */

const MAX_POINTS = 48;
const TextureMode = { STRETCH: 0, TILE: 1, DISTRIBUTE_PER_SEGMENT: 2, REPEAT_PER_SEGMENT: 3 };

const _head = new Vector3();
const _color = { r: 1, g: 1, b: 1, a: 1 };
const _trailColor = { r: 1, g: 1, b: 1, a: 1 };
const _alongColor = { r: 1, g: 1, b: 1, a: 1 };

/** One particle's trail: its points, newest last, in trail space. */
function createSlot() {
  return {
    n: 0,
    x: new Float32Array(MAX_POINTS),
    y: new Float32Array(MAX_POINTS),
    z: new Float32Array(MAX_POINTS),
    t: new Float32Array(MAX_POINTS),
    life: 1, // seconds each point lives
    width: 1, // the particle's width when it died (an orphan keeps it)
    color: [1, 1, 1, 1], // likewise its colour
    rand: 0,
    on: true // whether this particle carries a trail (`ratio` of them do)
  };
}

export class ShurikenTrails {
  /**
   * @param {import('./ShurikenEmitter.js').ShurikenEmitter} emitter
   * @param {object} trail     the system's TrailModule JSON
   * @param {import('three').ShaderMaterial} material  the trail material
   */
  constructor(emitter, trail, material) {
    this.emitter = emitter;
    this.trail = trail;
    /** Points kept in world space: the trail mesh then draws with an identity matrix. */
    this.inWorld = !!trail.worldSpace || emitter.worldSpace;
    this.slots = [];
    this.orphans = [];
    this._vertexCapacity = 0;
    this._scale = 1;

    this.geometry = new BufferGeometry();
    this._allocate(256);
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.name = `Trail:${material.name}`;
    if (this.inWorld) {
      const identity = function () {
        this.matrixWorld.identity();
      };
      this.mesh.matrixAutoUpdate = false;
      this.mesh.updateMatrixWorld = identity;
      this.mesh.updateWorldMatrix = identity;
    }
  }

  _allocate(vertices) {
    const attr = (name, size) => {
      const a = new BufferAttribute(new Float32Array(vertices * size), size);
      a.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute(name, a);
      return a;
    };
    this.position = attr('position', 3);
    this.tangent = attr('normal', 3); // the direction along the trail, for the camera-facing sides
    this.uv = attr('uv', 2);
    this.color = attr('trailColor', 4);
    this.width = attr('trailWidth', 1);
    const index = new BufferAttribute(new Uint32Array(vertices * 3), 1);
    index.setUsage(DynamicDrawUsage);
    this.geometry.setIndex(index);
    this._vertexCapacity = vertices;
  }

  reset() {
    for (const slot of this.slots) if (slot) slot.n = 0;
    this.orphans.length = 0;
    this.geometry.setDrawRange(0, 0);
  }

  /** Particle `i` was just born: its trail starts empty. */
  born(i) {
    const slot = (this.slots[i] ??= createSlot());
    const ratio = this.trail.ratio ?? 1;
    slot.n = 0;
    // the side stream: the particle's own draws stay in step with its emitter's twins
    slot.rand = this.emitter.sideRandom();
    slot.on = ratio >= 1 || this.emitter.sideRandom() < ratio;
  }

  /** Particle `i` died: its trail goes with it, or fades out on its own. */
  died(i) {
    const slot = this.slots[i];
    if (!slot || slot.n === 0) return;
    if (!this.trail.dieWithParticles) {
      slot.width = this._baseWidth(i);
      this._particleColor(i, slot.color);
      this.orphans.push(slot);
      this.slots[i] = createSlot();
    } else {
      slot.n = 0;
    }
  }

  /**
   * Every trail, unhooked from its particle, to fade out where it lies (a
   * world-space trail outlives the system being cleared: a bullet released
   * at its hit leaves its streak). Hand them back with `adopt` after the reset.
   */
  detach() {
    const e = this.emitter;
    const out = this.inWorld ? [...this.orphans] : [];
    if (this.inWorld) {
      for (let i = 0; i < e.capacity; i++) {
        const slot = this.slots[i];
        if (!e.alive[i] || !slot?.on || slot.n < 2) continue;
        slot.width = this._baseWidth(i);
        this._particleColor(i, slot.color);
        out.push(slot);
        this.slots[i] = createSlot();
      }
    }
    return out;
  }

  adopt(orphans) {
    if (orphans?.length) this.orphans.push(...orphans);
  }

  /** The particle's size (if it sets the width), in trail space. */
  _baseWidth(i) {
    const e = this.emitter;
    const size = this.trail.sizeAffectsWidth === false ? 1 : e._currentSize(i);
    return size * this._scale;
  }

  /** The particle's colour now (its start colour and colour over lifetime), as authored. */
  _particleColor(i, out) {
    const e = this.emitter;
    if (this.trail.inheritParticleColor === false) {
      out[0] = out[1] = out[2] = out[3] = 1;
      return out;
    }
    e._currentColor(i, _color);
    out[0] = _color.r;
    out[1] = _color.g;
    out[2] = _color.b;
    out[3] = _color.a;
    return out;
  }

  /**
   * After the particles moved: lay new points, drop old ones. Uses the
   * node's matrix as it is now, so the head sits on the particle as drawn.
   */
  update() {
    const e = this.emitter;
    const trail = this.trail;
    const now = e.time;
    const node = e.mesh.parent;
    const toWorld = this.inWorld && !e.worldSpace && node;
    if (node) node.updateWorldMatrix(true, false);
    // trail space to world: the node's scale for a local system's points
    this._scale = !e.worldSpace && node ? new Vector3().setFromMatrixColumn(node.matrixWorld, 0).length() : 1;
    const minStep = (trail.minVertexDistance ?? 0.2) * (this.inWorld ? this._scale : 1);
    const minStep2 = minStep * minStep;

    for (let i = 0; i < e.capacity; i++) {
      const slot = this.slots[i];
      if (!e.alive[i] || !slot?.on) continue;
      const s3 = i * 3;
      _head.set(e.pos[s3], e.pos[s3 + 1], e.pos[s3 + 2]);
      if (toWorld) _head.applyMatrix4(node.matrixWorld);
      const lifetime = evalMinMax(trail.lifetime, Math.min(1, e.age[i] / e.life[i]), slot.rand);
      slot.life = Math.max(1e-3, lifetime * e.life[i]);
      this._expire(slot, now);
      const last = slot.n - 1;
      const dx = last >= 0 ? _head.x - slot.x[last] : 0;
      const dy = last >= 0 ? _head.y - slot.y[last] : 0;
      const dz = last >= 0 ? _head.z - slot.z[last] : 0;
      if (last < 0 || dx * dx + dy * dy + dz * dz >= minStep2) this._push(slot, _head, now);
    }
    for (let k = this.orphans.length - 1; k >= 0; k--) {
      const slot = this.orphans[k];
      this._expire(slot, now);
      if (slot.n < 2) this.orphans.splice(k, 1);
    }
  }

  _expire(slot, now) {
    let drop = 0;
    while (drop < slot.n && now - slot.t[drop] > slot.life) drop++;
    if (!drop) return;
    slot.x.copyWithin(0, drop, slot.n);
    slot.y.copyWithin(0, drop, slot.n);
    slot.z.copyWithin(0, drop, slot.n);
    slot.t.copyWithin(0, drop, slot.n);
    slot.n -= drop;
  }

  _push(slot, p, now) {
    if (slot.n === MAX_POINTS) {
      slot.x.copyWithin(0, 1);
      slot.y.copyWithin(0, 1);
      slot.z.copyWithin(0, 1);
      slot.t.copyWithin(0, 1);
      slot.n--;
    }
    slot.x[slot.n] = p.x;
    slot.y[slot.n] = p.y;
    slot.z[slot.n] = p.z;
    slot.t[slot.n] = now;
    slot.n++;
  }

  /** Build the strips: the head, then the points newest to oldest. */
  write() {
    const e = this.emitter;
    const node = e.mesh.parent;
    const toWorld = this.inWorld && !e.worldSpace && node;
    let vertices = 0;
    for (let i = 0; i < e.capacity; i++) if (e.alive[i] && this.slots[i]) vertices += 2 * (this.slots[i].n + 1);
    for (const slot of this.orphans) vertices += 2 * slot.n;
    if (vertices > this._vertexCapacity) this._allocate(Math.max(vertices, this._vertexCapacity * 2));

    this._v = 0;
    this._i = 0;
    const color = [1, 1, 1, 1];
    for (let i = 0; i < e.capacity; i++) {
      const slot = this.slots[i];
      if (!e.alive[i] || !slot || slot.n === 0) continue;
      const s3 = i * 3;
      _head.set(e.pos[s3], e.pos[s3 + 1], e.pos[s3 + 2]);
      if (toWorld) _head.applyMatrix4(node.matrixWorld);
      this._strip(slot, _head, this._baseWidth(i), this._particleColor(i, color), Math.min(1, e.age[i] / e.life[i]));
    }
    for (const slot of this.orphans) this._strip(slot, null, slot.width, slot.color, 1);

    for (const a of [this.position, this.tangent, this.uv, this.color, this.width, this.geometry.index]) {
      a.clearUpdateRanges();
      a.needsUpdate = true;
    }
    this.geometry.setDrawRange(0, this._i);
  }

  /**
   * One ribbon: `head` (the particle, or null for an orphan) and the slot's
   * points, newest first. Writes two vertices per point and the triangles.
   */
  _strip(slot, head, width, particleColor, age) {
    const trail = this.trail;
    const P = [];
    if (head) P.push(head.x, head.y, head.z);
    for (let k = slot.n - 1; k >= 0; k--) {
      const x = slot.x[k], y = slot.y[k], z = slot.z[k];
      const m = P.length;
      // the newest point is often where the head is: skip the zero-length segment
      if (m && Math.abs(P[m - 3] - x) + Math.abs(P[m - 2] - y) + Math.abs(P[m - 1] - z) < 1e-5) continue;
      P.push(x, y, z);
    }
    const count = P.length / 3;
    if (count < 2) return;

    const along = new Float32Array(count);
    for (let k = 1; k < count; k++) {
      const dx = P[k * 3] - P[k * 3 - 3], dy = P[k * 3 + 1] - P[k * 3 - 2], dz = P[k * 3 + 2] - P[k * 3 - 1];
      along[k] = along[k - 1] + Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    const total = Math.max(1e-6, along[count - 1]);

    evalMinMaxGradient(trail.colorOverLifetime, age, slot.rand, _trailColor);
    const gamma = this.emitter.gamma;
    const mode = trail.textureMode ?? TextureMode.STRETCH;
    const tile = trail.textureScale?.x ?? 1;
    const pos = this.position.array, tan = this.tangent.array, uv = this.uv.array;
    const col = this.color.array, wid = this.width.array, idx = this.geometry.index.array;
    const first = this._v;

    for (let k = 0; k < count; k++) {
      const a = along[k] / total; // 0 at the head, 1 at the tail
      const w = width * evalMinMax(trail.widthOverTrail, a, slot.rand);
      evalMinMaxGradient(trail.colorOverTrail, a, slot.rand, _alongColor);
      const r = particleColor[0] * _trailColor.r * _alongColor.r;
      const g = particleColor[1] * _trailColor.g * _alongColor.g;
      const b = particleColor[2] * _trailColor.b * _alongColor.b;
      const al = particleColor[3] * _trailColor.a * _alongColor.a;
      const u =
        mode === TextureMode.TILE ? along[k] * tile
        : mode === TextureMode.DISTRIBUTE_PER_SEGMENT ? k / (count - 1)
        : mode === TextureMode.REPEAT_PER_SEGMENT ? k
        : a;
      // along the trail, by the neighbours on either side
      const kp = Math.max(0, k - 1), kn = Math.min(count - 1, k + 1);
      let tx = P[kp * 3] - P[kn * 3], ty = P[kp * 3 + 1] - P[kn * 3 + 1], tz = P[kp * 3 + 2] - P[kn * 3 + 2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      for (let side = 0; side < 2; side++) {
        const v = this._v++;
        pos[v * 3] = P[k * 3];
        pos[v * 3 + 1] = P[k * 3 + 1];
        pos[v * 3 + 2] = P[k * 3 + 2];
        tan[v * 3] = tx;
        tan[v * 3 + 1] = ty;
        tan[v * 3 + 2] = tz;
        uv[v * 2] = u;
        uv[v * 2 + 1] = side;
        col[v * 4] = gamma ? r : gammaToLinear(r);
        col[v * 4 + 1] = gamma ? g : gammaToLinear(g);
        col[v * 4 + 2] = gamma ? b : gammaToLinear(b);
        col[v * 4 + 3] = al;
        wid[v] = w;
      }
      if (k > 0) {
        const a0 = first + (k - 1) * 2, b0 = first + k * 2;
        idx[this._i++] = a0;
        idx[this._i++] = a0 + 1;
        idx[this._i++] = b0;
        idx[this._i++] = b0;
        idx[this._i++] = a0 + 1;
        idx[this._i++] = b0 + 1;
      }
    }
  }

  dispose() {
    this.geometry.dispose();
  }
}

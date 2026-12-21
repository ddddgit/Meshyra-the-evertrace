import * as THREE from 'three';
import { STRAND_HAIR } from './data';

/**
 * Hair that moves strand by strand. Every strand (a card in the hair, POINTS points from root to tip) is simulated on
 * its own each frame, in world space: its root rides on her head, every other point falls, swings and streams in the
 * air, keeps its segment's length, is pulled back toward the strand's styled shape (more at the root, less at the
 * tip) and is kept out of her body. Gravity is balanced against the styled shape with her head held up, so the hair
 * hangs as styled when she stands straight and falls as she tilts her head. After the way the any-hair WebGPU demo
 * moves its strands (github.com/baitouwuya/any-hair, Apache-2.0); written for the CPU here, as the game draws with
 * WebGL. Settings: STRAND_HAIR in data.ts. The strands come from tools/blender/meshyra/groom.py (MOTION 'strands').
 */

/** What groom.py writes ('MHS1'). Positions are Blender world space on her rest pose. */
export interface StrandData {
  strands: number;
  points: number;
  /** Card width at the root and at the tip, Blender units. */
  width: [number, number];
  /** Her head bone (three.js's name for it). */
  head: string;
  /** The middle of her skull: the cards face out from it. */
  skull: number[];
  /** Where some of her bones are (their joints), to find how Blender's space sits in the model's. */
  bones: Record<string, number[]>;
  /** Her body, to keep the hair out of: capsules (two points and a radius), each carried by a bone. */
  colliders: { bone: string; a: number[]; b: number[]; r: number }[];
  texture: string;
  /** strands × points × (x, y, z). */
  pos: Float32Array;
  /** Each strand's strip of the texture. */
  u0: Float32Array;
  map: THREE.Texture | null;
}

/** Load a strand file. Null if there is none or it is broken (the heroine then has only what her GLB has). */
export async function loadStrands(url: string): Promise<StrandData | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'MHS1') throw new Error('not a strand file');
    const len = new DataView(buf).getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len)));
    const off = 8 + len;
    const n = head.strands * head.points * 3;
    const pos = new Float32Array(buf, off, n);
    const u0 = new Float32Array(buf, off + n * 4, head.strands);
    const map = await new THREE.TextureLoader().loadAsync(head.texture).catch(() => null);
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
    }
    return { ...head, pos, u0, map };
  } catch (err) {
    console.warn(`[hair] ${url} could not be read — no moving strands.`, err);
    return null;
  }
}

/** Everything about the strands that is the same for every copy of the model: in the model's bind space. */
interface Rest {
  /** Every point where it is styled, bind space. */
  pos: Float32Array;
  /** Each segment's length (point k − 1 to k), bind space; index 0 unused. */
  len: Float32Array;
  skull: THREE.Vector3;
  colliders: { bone: string; a: THREE.Vector3; b: THREE.Vector3; r: number }[];
  /** For each strand, the colliders near it (`near[start[i] .. start[i + 1]]`), and for each of those and each point
   *  how near the point may come (bind space): the collider plus the margin, or no nearer than it is styled. */
  start: Int32Array;
  near: Int32Array;
  allowed: Float32Array;
  /** Card width at the root and the tip, bind space. */
  width: [number, number];
  /** Bind-space units per metre of the model as it is first shown (for the margin and reach). */
  perMetre: number;
}

const restCache = new WeakMap<StrandData, Rest>();

/** The model's skinned mesh that carries her head bone. */
function skinnedWith(visual: THREE.Object3D, bone: string): THREE.SkinnedMesh | null {
  let found: THREE.SkinnedMesh | null = null;
  visual.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!found && m.isSkinnedMesh && m.skeleton.bones.some((b) => b.name === bone)) found = m;
  });
  return found;
}

/**
 * Blender's space (z up) to the model's bind space: the bones' joints matched (z up to y up, then the turn about the
 * vertical, the scale and the shift that fit them best). Its error is the fit's mean miss as a share of her height.
 */
function blenderToBind(data: StrandData, skel: THREE.Skeleton): { map: (p: ArrayLike<number>, i?: number) => THREE.Vector3; scale: number; error: number } | null {
  const B: THREE.Vector3[] = [];
  const G: THREE.Vector3[] = [];
  const m = new THREE.Matrix4();
  for (const [name, p] of Object.entries(data.bones)) {
    const i = skel.bones.findIndex((b) => b.name === name);
    if (i < 0) continue;
    B.push(new THREE.Vector3(p[0], p[2], -p[1]));
    G.push(new THREE.Vector3().setFromMatrixPosition(m.copy(skel.boneInverses[i]).invert()));
  }
  if (B.length < 4) return null;
  const bc = B.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(B.length);
  const gc = G.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(G.length);
  let best: { q: THREE.Quaternion; s: number; err: number } | null = null;
  for (let k = 0; k < 4; k++) {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, (k * Math.PI) / 2);
    let num = 0;
    let den = 0;
    const rb = B.map((b) => b.clone().sub(bc).applyQuaternion(q));
    rb.forEach((r, i) => {
      num += r.dot(G[i].clone().sub(gc));
      den += r.lengthSq();
    });
    const s = num / den;
    let err = 0;
    rb.forEach((r, i) => (err += r.clone().multiplyScalar(s).add(gc).distanceToSquared(G[i])));
    if (s > 0 && (!best || err < best.err)) best = { q, s, err };
  }
  if (!best) return null;
  const { q, s } = best;
  const height = Math.max(...G.map((g) => g.y)) - Math.min(...G.map((g) => g.y));
  const map = (p: ArrayLike<number>, i = 0) =>
    new THREE.Vector3(p[i], p[i + 2], -p[i + 1]).sub(bc).applyQuaternion(q).multiplyScalar(s).add(gc);
  return { map, scale: s, error: Math.sqrt(best.err / B.length) / Math.max(height, 1e-9) };
}

function closestOnSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const ab = SEG.ab.subVectors(b, a);
  const t = Math.max(0, Math.min(1, SEG.ap.subVectors(p, a).dot(ab) / Math.max(ab.lengthSq(), 1e-12)));
  return out.copy(a).addScaledVector(ab, t);
}
const SEG = { ab: new THREE.Vector3(), ap: new THREE.Vector3() };

function buildRest(data: StrandData, skel: THREE.Skeleton, perMetre: number): Rest | null {
  const fit = blenderToBind(data, skel);
  if (!fit) return null;
  if (fit.error > 0.02) console.warn(`[hair] the strands sit ${(fit.error * 100).toFixed(1)}% of her height off her bones`);
  const S = data.strands;
  const K = data.points;
  const pos = new Float32Array(S * K * 3);
  const len = new Float32Array(S * K);
  const v = new THREE.Vector3();
  for (let i = 0; i < S * K; i++) {
    fit.map(data.pos, i * 3).toArray(pos, i * 3);
    if (i % K) len[i] = v.fromArray(pos, i * 3).distanceTo(TMP.v3.fromArray(pos, (i - 1) * 3));
  }
  // (the hips and legs are hair.py's for its long back hair: these strands do not reach them)
  const colliders = data.colliders
    .filter((c) => !/Hips|UpLeg/.test(c.bone))
    .map((c) => {
      const grow = Object.entries(STRAND_HAIR.colliderScale).find(([part]) => c.bone.endsWith(part))?.[1] ?? 1;
      return { bone: c.bone, a: fit.map(c.a), b: fit.map(c.b), r: c.r * fit.scale * grow };
    });
  const margin = STRAND_HAIR.margin * perMetre;
  const reach = 0.15 * perMetre;
  const start = new Int32Array(S + 1);
  const near: number[] = [];
  const allowed: number[] = [];
  const q = new THREE.Vector3();
  for (let i = 0; i < S; i++) {
    start[i] = near.length;
    colliders.forEach((c, ci) => {
      const d: number[] = [];
      let closest = Infinity;
      for (let k = 0; k < K; k++) {
        v.fromArray(pos, (i * K + k) * 3);
        const dist = v.distanceTo(closestOnSegment(v, c.a, c.b, q));
        closest = Math.min(closest, dist - c.r);
        d.push(Math.min(c.r + margin, dist * 0.98));
      }
      if (closest < reach) {
        near.push(ci);
        allowed.push(...d);
      }
    });
  }
  start[S] = near.length;
  return {
    pos,
    len,
    skull: fit.map(data.skull),
    colliders,
    start,
    near: Int32Array.from(near),
    allowed: Float32Array.from(allowed),
    width: [data.width[0] * fit.scale, data.width[1] * fit.scale],
    perMetre,
  };
}

/** A model's moving hair: build it on her (once her model is made), then update it each frame after her pose is final. */
export class StrandHair {
  readonly mesh: THREE.Mesh;
  private readonly rest: Rest;
  private readonly K: number;
  private readonly S: number;
  private readonly head: THREE.Bone;
  private readonly headInv: THREE.Matrix4;
  private readonly carriers: { bone: THREE.Bone; inv: THREE.Matrix4 }[];
  private readonly p: Float32Array;
  private readonly v: Float32Array;
  private readonly prevTarget: Float32Array;
  private readonly target: Float32Array;
  private readonly old: Float32Array;
  private readonly corr: Float32Array;
  /** One strand's styled points this step. */
  private readonly tg: Float32Array;
  private readonly local: Float32Array;
  private readonly global: Float32Array;
  private readonly ends: Float32Array;
  private primed = false;
  private readonly lastHead = new THREE.Vector3();
  /** Time the last update took (ms), for the debug readout. */
  cost = 0;
  /** …of which: placing it on her (ms), moving the strands, drawing them. */
  readonly stages = [0, 0, 0];

  /** Null when the model does not have the bones the strands need. */
  static on(data: StrandData, visual: THREE.Object3D, parent: THREE.Object3D): StrandHair | null {
    const skinned = skinnedWith(visual, data.head);
    if (!skinned) return null;
    const skel = skinned.skeleton;
    const hi = skel.bones.findIndex((b) => b.name === data.head);
    visual.updateMatrixWorld(true);
    const skin = new THREE.Matrix4().multiplyMatrices(skel.bones[hi].matrixWorld, skel.boneInverses[hi]);
    let rest = restCache.get(data);
    if (!rest) {
      const built = buildRest(data, skel, 1 / scaleOf(skin));
      if (!built) return null;
      restCache.set(data, (rest = built));
    }
    const carriers = rest.colliders.map((c) => {
      const i = skel.bones.findIndex((b) => b.name === c.bone);
      return i < 0 ? null : { bone: skel.bones[i], inv: skel.boneInverses[i] };
    });
    if (carriers.some((c) => !c)) return null;
    return new StrandHair(data, rest, skel.bones[hi], skel.boneInverses[hi], carriers as { bone: THREE.Bone; inv: THREE.Matrix4 }[], parent);
  }

  private constructor(
    data: StrandData,
    rest: Rest,
    head: THREE.Bone,
    headInv: THREE.Matrix4,
    carriers: { bone: THREE.Bone; inv: THREE.Matrix4 }[],
    parent: THREE.Object3D,
  ) {
    this.rest = rest;
    this.K = data.points;
    this.S = data.strands;
    this.head = head;
    this.headInv = headInv;
    this.carriers = carriers;
    const n = this.S * this.K * 3;
    this.p = new Float32Array(n);
    this.v = new Float32Array(n);
    this.prevTarget = new Float32Array(n);
    this.target = new Float32Array(n);
    this.old = new Float32Array(this.K * 3);
    this.corr = new Float32Array(this.K * 3);
    this.tg = new Float32Array(this.K * 3);
    this.local = new Float32Array(this.K);
    this.global = new Float32Array(this.K);
    this.ends = new Float32Array(carriers.length * 7);

    // two vertices a point (either side of the strand), each strand a strip of the texture, root at the top
    const K = this.K;
    const geo = new THREE.BufferGeometry();
    const verts = this.S * K * 2;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(verts * 2);
    const index = new Uint32Array(this.S * (K - 1) * 6);
    for (let i = 0, w = 0; i < this.S; i++) {
      const u0 = data.u0[i];
      for (let k = 0; k < K; k++) {
        const a = (i * K + k) * 2;
        const t = 1 - k / (K - 1);
        uv.set([u0, t, u0 + 0.25, t], a * 2);
        if (k < K - 1) {
          index.set([a, a + 1, a + 3, a, a + 3, a + 2], w);
          w += 6;
        }
      }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    const mat = new THREE.MeshStandardMaterial({ map: data.map, roughness: 0.7, metalness: 0, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'strandHair';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    // its vertices are in world space: it stays where it is (under her, so it is hidden with her)
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.onBeforeRender = (_r, _s, camera) => this.beforeRender(camera);
    parent.add(this.mesh);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  /** Put the hair back on her as styled, at rest. */
  reset(): void {
    this.primed = false;
  }

  update(dt: number): void {
    const t0 = performance.now();
    const H = STRAND_HAIR;
    const { K, S, p, v, rest } = this;
    dt = Math.min(dt, 1 / 30);
    if (dt <= 0) return;

    // where her head and her colliders are now (bind space → world)
    this.head.updateWorldMatrix(true, false);
    const skin = TMP.m1.multiplyMatrices(this.head.matrixWorld, this.headInv);
    const e = skin.elements;
    const scale = scaleOf(skin);
    const headPos = TMP.v4.setFromMatrixPosition(this.head.matrixWorld);
    const jumped = this.primed && headPos.distanceTo(this.lastHead) > H.resetJump;
    this.lastHead.copy(headPos);
    this.prevTarget.set(this.target);
    const rp = rest.pos;
    for (let j = 0; j < S * K * 3; j += 3) {
      const x = rp[j], y = rp[j + 1], z = rp[j + 2];
      this.target[j] = e[0] * x + e[4] * y + e[8] * z + e[12];
      this.target[j + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      this.target[j + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    if (!this.primed || jumped) {
      p.set(this.target);
      v.fill(0);
      this.prevTarget.set(this.target);
      this.primed = true;
    }
    // each collider's ends now, and 1 / its length² (for the nearest point on it)
    this.carriers.forEach((c, ci) => {
      c.bone.updateWorldMatrix(true, false);
      const m = TMP.m2.multiplyMatrices(c.bone.matrixWorld, c.inv);
      const col = rest.colliders[ci];
      TMP.v1.copy(col.a).applyMatrix4(m).toArray(this.ends, ci * 7);
      TMP.v2.copy(col.b).applyMatrix4(m).toArray(this.ends, ci * 7 + 3);
      this.ends[ci * 7 + 6] = 1 / Math.max(TMP.v1.distanceToSquared(TMP.v2), 1e-12);
    });
    // gravity, less what the styled shape already holds up with her head as it is now (see STRAND_HAIR.balance)
    const down = TMP.v5.set(-e[4], -e[5], -e[6]).normalize();
    const ax = -H.balance * H.gravity * down.x;
    const ay = -H.gravity - H.balance * H.gravity * down.y;
    const az = -H.balance * H.gravity * down.z;

    const t1 = performance.now();
    const N = H.substeps;
    const h = dt / N;
    const decay = Math.exp(-H.air * h);
    const maxV = H.maxSpeed;
    const { old, corr, ends } = this;
    // each point's pull toward its shape (STRAND_HAIR's lists, the last value on to the tip)
    const local = this.local;
    const global = this.global;
    for (let k = 0; k < K; k++) {
      local[k] = H.local[Math.min(k, H.local.length - 1)];
      global[k] = H.global[Math.min(k, H.global.length - 1)];
    }
    const tg = this.tg;
    for (let step = 0; step < N; step++) {
      const f = (step + 1) / N;
      for (let i = 0; i < S; i++) {
        const base = i * K * 3;
        // where it is styled on her head this step (her head moving through the frame)
        for (let j = 0; j < K * 3; j++) tg[j] = this.prevTarget[base + j] + (this.target[base + j] - this.prevTarget[base + j]) * f;
        // the root rides on her head
        p[base] = tg[0];
        p[base + 1] = tg[1];
        p[base + 2] = tg[2];
        // fall and fly on
        for (let k = 1; k < K; k++) {
          const j = base + k * 3;
          old[k * 3] = p[j];
          old[k * 3 + 1] = p[j + 1];
          old[k * 3 + 2] = p[j + 2];
          v[j] = (v[j] + ax * h) * decay;
          v[j + 1] = (v[j + 1] + ay * h) * decay;
          v[j + 2] = (v[j + 2] + az * h) * decay;
          p[j] += v[j] * h;
          p[j + 1] += v[j + 1] * h;
          p[j + 2] += v[j + 2] * h;
        }
        // back toward its shape. Each segment keeps its bend from the segment before it (the styled segment, turned
        // as the one before it has turned from its styled way), so the strand keeps its curve but swings freely; the
        // first is held to her head. And every point is drawn a little toward where it is styled on her head.
        for (let k = 1; k < K; k++) {
          const j = base + k * 3;
          const t = k * 3;
          const sl = local[k];
          const sg = global[k];
          let rx = tg[t] - tg[t - 3], ry = tg[t + 1] - tg[t - 2], rz = tg[t + 2] - tg[t - 1];
          if (k >= 2) {
            // the turn from the styled segment before to the live one: r' = r + w×r + w×(w×r)/(1 + c)
            let ax = tg[t - 3] - tg[t - 6], ay = tg[t - 2] - tg[t - 5], az = tg[t - 1] - tg[t - 4];
            let bx = p[j - 3] - p[j - 6], by = p[j - 2] - p[j - 5], bz = p[j - 1] - p[j - 4];
            const al = Math.sqrt(ax * ax + ay * ay + az * az) || 1, bl = Math.sqrt(bx * bx + by * by + bz * bz) || 1;
            ax /= al; ay /= al; az /= al;
            bx /= bl; by /= bl; bz /= bl;
            const c = ax * bx + ay * by + az * bz;
            if (c > -0.95) {
              const wx = ay * bz - az * by, wy = az * bx - ax * bz, wz = ax * by - ay * bx;
              const ux = wy * rz - wz * ry, uy = wz * rx - wx * rz, uz = wx * ry - wy * rx;
              const k1 = 1 / (1 + c);
              const vx = wy * uz - wz * uy, vy = wz * ux - wx * uz, vz = wx * uy - wy * ux;
              rx += ux + vx * k1;
              ry += uy + vy * k1;
              rz += uz + vz * k1;
            }
          }
          p[j] += (p[j - 3] + rx - p[j]) * sl + (tg[t] - p[j]) * sg;
          p[j + 1] += (p[j - 2] + ry - p[j + 1]) * sl + (tg[t + 1] - p[j + 1]) * sg;
          p[j + 2] += (p[j - 1] + rz - p[j + 2]) * sl + (tg[t + 2] - p[j + 2]) * sg;
        }
        // every segment its own length, root to tip (follow the leader)
        for (let k = 1; k < K; k++) {
          const j = base + k * 3;
          const dx = p[j] - p[j - 3], dy = p[j + 1] - p[j - 2], dz = p[j + 2] - p[j - 1];
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const L = rest.len[i * K + k] * scale;
          const s = d > 1e-9 ? L / d : 0;
          const nx = p[j - 3] + dx * s, ny = p[j - 2] + dy * s, nz = p[j - 1] + dz * s;
          corr[k * 3] = nx - p[j];
          corr[k * 3 + 1] = ny - p[j + 1];
          corr[k * 3 + 2] = nz - p[j + 2];
          p[j] = nx;
          p[j + 1] = ny;
          p[j + 2] = nz;
        }
        // out of her body (once a frame, on its last step)
        if (step === N - 1) {
          for (let n = rest.start[i]; n < rest.start[i + 1]; n++) {
            const e7 = rest.near[n] * 7;
            const ax = ends[e7], ay = ends[e7 + 1], az = ends[e7 + 2];
            const bx = ends[e7 + 3] - ax, by = ends[e7 + 4] - ay, bz = ends[e7 + 5] - az;
            const inv = ends[e7 + 6];
            for (let k = 1; k < K; k++) {
              const j = base + k * 3;
              const px = p[j] - ax, py = p[j + 1] - ay, pz = p[j + 2] - az;
              let u = (px * bx + py * by + pz * bz) * inv;
              u = u < 0 ? 0 : u > 1 ? 1 : u;
              const dx = px - bx * u, dy = py - by * u, dz = pz - bz * u;
              const d2 = dx * dx + dy * dy + dz * dz;
              const allowed = rest.allowed[n * K + k] * scale;
              if (d2 < allowed * allowed && d2 > 1e-14) {
                const s = allowed / Math.sqrt(d2) - 1;
                p[j] += dx * s;
                p[j + 1] += dy * s;
                p[j + 2] += dz * s;
              }
            }
          }
        }
        // what it moved is its speed, less the part of the next point's length fix it passes back
        for (let k = 1; k < K; k++) {
          const j = base + k * 3;
          for (let c = 0; c < 3; c++) {
            const back = k < K - 1 ? corr[(k + 1) * 3 + c] * H.follow : 0;
            v[j + c] = (p[j + c] - old[k * 3 + c] - back) / h;
          }
          const sp = Math.sqrt(v[j] * v[j] + v[j + 1] * v[j + 1] + v[j + 2] * v[j + 2]);
          if (sp > maxV) {
            const s = maxV / sp;
            v[j] *= s;
            v[j + 1] *= s;
            v[j + 2] *= s;
          }
        }
      }
    }
    // the cards, facing the camera where it was last rendered from (a frame ago: its turning is too slow to show)
    this.skullNow.copy(rest.skull).applyMatrix4(skin);
    this.scaleNow = scale;
    if (!this.seen) this.eye.copy(this.skullNow).add(TMP.v1.set(0, 0, 3));
    const t2 = performance.now();
    this.draw(this.eye);
    const t3 = performance.now();
    this.stages[0] = t1 - t0;
    this.stages[1] = t2 - t1;
    this.stages[2] = t3 - t2;
    this.cost = t3 - t0;
  }

  private readonly skullNow = new THREE.Vector3();
  private scaleNow = 1;
  /** Where the camera was the last time she was rendered. */
  private readonly eye = new THREE.Vector3();
  private seen = false;

  private beforeRender(camera: THREE.Camera): void {
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.seen = true;
  }

  /**
   * The cards, from where the strands are now: each a ribbon turned to face the camera about its own length (so no
   * strand is ever seen edge on, as a dark spike), wide at the root, lit as if round (its normal out from her skull,
   * square to the strand).
   */
  private draw(eye: THREE.Vector3): void {
    const { K, S, p } = this;
    const geo = this.mesh.geometry;
    const P = geo.attributes.position.array as Float32Array;
    const Nn = geo.attributes.normal.array as Float32Array;
    const skull = this.skullNow;
    const w0 = this.rest.width[0] * this.scaleNow * 0.5;
    const w1 = this.rest.width[1] * this.scaleNow * 0.5;
    for (let i = 0; i < S; i++) {
      const base = i * K * 3;
      let sx = 1, sy = 0, sz = 0;
      for (let k = 0; k < K; k++) {
        const j = base + k * 3;
        const jn = base + Math.min(k + 1, K - 1) * 3;
        const jp = base + Math.max(k - 1, 0) * 3;
        let tx = p[jn] - p[jp], ty = p[jn + 1] - p[jp + 1], tz = p[jn + 2] - p[jp + 2];
        const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
        tx /= tl;
        ty /= tl;
        tz /= tl;
        // side = tangent × toward the camera
        const ex = eye.x - p[j], ey = eye.y - p[j + 1], ez = eye.z - p[j + 2];
        const cx = ty * ez - tz * ey, cy = tz * ex - tx * ez, cz = tx * ey - ty * ex;
        const cl = Math.sqrt(cx * cx + cy * cy + cz * cz);
        if (cl > 1e-9) {
          sx = cx / cl;
          sy = cy / cl;
          sz = cz / cl;
        }
        // normal: half out from her skull, half toward the camera, square to the strand (out alone left the strands
        // on her far side, seen through the gaps, dark)
        const ol = Math.sqrt((p[j] - skull.x) ** 2 + (p[j + 1] - skull.y) ** 2 + (p[j + 2] - skull.z) ** 2) || 1;
        const el = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1;
        const ox = (p[j] - skull.x) / ol + ex / el, oy = (p[j + 1] - skull.y) / ol + ey / el, oz = (p[j + 2] - skull.z) / ol + ez / el;
        const along = ox * tx + oy * ty + oz * tz;
        let nx = ox - tx * along, ny = oy - ty * along, nz = oz - tz * along;
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= nl;
        ny /= nl;
        nz /= nl;
        const w = w0 + (w1 - w0) * (k / (K - 1));
        const vtx = (i * K + k) * 6;
        P[vtx] = p[j] - sx * w;
        P[vtx + 1] = p[j + 1] - sy * w;
        P[vtx + 2] = p[j + 2] - sz * w;
        P[vtx + 3] = p[j] + sx * w;
        P[vtx + 4] = p[j + 1] + sy * w;
        P[vtx + 5] = p[j + 2] + sz * w;
        Nn[vtx] = Nn[vtx + 3] = nx;
        Nn[vtx + 1] = Nn[vtx + 4] = ny;
        Nn[vtx + 2] = Nn[vtx + 5] = nz;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
  }
}

/** The size a matrix gives (its first axis's length). */
function scaleOf(m: THREE.Matrix4): number {
  const e = m.elements;
  return Math.hypot(e[0], e[1], e[2]);
}

const UP = new THREE.Vector3(0, 1, 0);
const TMP = {
  m1: new THREE.Matrix4(),
  m2: new THREE.Matrix4(),
  v1: new THREE.Vector3(),
  v2: new THREE.Vector3(),
  v3: new THREE.Vector3(),
  v4: new THREE.Vector3(),
  v5: new THREE.Vector3(),
  v6: new THREE.Vector3(),
};

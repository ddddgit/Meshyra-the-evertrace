import * as THREE from 'three';
import { SPRING } from './data';

type GroupName = keyof typeof SPRING.groups;
/** What a group may also say (see SPRING in data.ts); a group without them behaves as groups always have. */
interface Extras {
  damping?: number;
  vary?: number;
  soft?: number[];
  smooth?: number;
  inertia?: number;
  calm?: number;
  capsules?: Record<string, number>;
  outside?: boolean;
}

interface Joint {
  bone: THREE.Bone;
  group: GroupName;
  /** The bone's own rotation in the pose it was modelled in. */
  rest: THREE.Quaternion;
  /** Which way the bone points, in its own frame, and how long it is (in its own units). */
  axis: THREE.Vector3;
  length: number;
  /** Where its far end is and was, in world space. */
  tail: THREE.Vector3;
  prev: THREE.Vector3;
  /** Where the pose alone had its far end at the last step: how the body moved it since. */
  restPrev: THREE.Vector3;
  /** Which chain of its group it is in, and its own two chance numbers (-1..1) for `vary`. */
  chain: number;
  r1: number;
  r2: number;
  /** The rotation it is shown with, when its group is smoothed. */
  shown: THREE.Quaternion;
  /** A damped group: how far its far end is from where the pose has it, how fast that is changing (m/s), and the
   *  pose's own speed there with the quick part (a footfall's bounce) taken out. */
  off: THREE.Vector3;
  offVel: THREE.Vector3;
  calm: THREE.Vector3;
}

interface Capsule {
  a: THREE.Object3D;
  b: THREE.Object3D;
  radius: number;
  /** The bone it starts at, less its side (`UpLeg`, `Leg`, `Hips`): a group may give its own radius for it. */
  key: string;
  /** World positions this step. */
  pa: THREE.Vector3;
  pb: THREE.Vector3;
}

const head = new THREE.Vector3();
const restDir = new THREE.Vector3();
const next = new THREE.Vector3();
const push = new THREE.Vector3();
const closest = new THREE.Vector3();
const seg = new THREE.Vector3();
const parentQ = new THREE.Quaternion();
const worldRest = new THREE.Quaternion();
const swing = new THREE.Quaternion();
const scaleV = new THREE.Vector3();
const from = new THREE.Vector3();
const vel = new THREE.Vector3();
const lateral = new THREE.Vector3();
const hipsAt = new THREE.Vector3();
const restTail = new THREE.Vector3();
const target = new THREE.Quaternion();
/** A fixed number from -1 to 1 for `n`: the same strand is the same every time. */
const chance = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };

/**
 * Spring bones: the parts of a character that are not animated but follow along — a skirt, a train, loose hair,
 * a tassel. The model names them `spring_<group>_<chain>_<segment>` (see tools/blender/maiden/spring_bones.py);
 * how each group behaves is in SPRING in data.ts.
 *
 * Each bone's far end is a point with its own momentum in the world. Every step it
 *   keeps most of the motion it had (the rest is lost to the air, which is what makes cloth trail behind a runner),
 *   is pulled back toward where the pose would put it (stiffness) and down (gravity),
 *   is kept out of the legs and hips (capsules round the leg bones: cloth does not pass through a leg),
 *   and is held at the bone's length from its root and within a set angle of its rest direction.
 * The bone is then turned to point at it. Chains are solved root first, so each bone hangs from wherever its
 * parent ended up. Nothing is baked: walk and the skirt sways late, run and it streams back, turn and it swings
 * wide and settles.
 *
 * One step every frame, of that frame's length (2026-12-10). It was fixed 1/60 s steps, none on a frame that came
 * early: but the points live in the world, so on such a frame the body moved on and the cloth stayed where it was,
 * then caught up on the next. On a 120 Hz screen that is every other frame, and at a walk a 9 cm hair bone is left
 * 2 cm behind each time: the hair shook, fast and regularly, limit to limit.
 *
 * A group with `damping` is solved another way (hair: Meshyra's bob). Its far end is a damped spring about where the
 * pose has it, in the body's own frame, and what moves it is the body speeding up, slowing and turning with the
 * quick part taken out (`calm`): it rides a footfall's bounce with her head instead of being left behind by it
 * (which is a shake at the pace of her steps), lags a start, swings past once on a stop, and settles. Its chains
 * differ (`soft`, `vary`) and it is shown rounded off (`smooth`).
 */
export class SpringBones {
  readonly count: number;
  private readonly joints: Joint[] = [];
  private readonly capsules: Capsule[] = [];
  private readonly anchor = new THREE.Vector3();
  private readonly lastAnchor = new THREE.Vector3();
  private primed = false;
  /** Hip and head bones: the distance between them says how big she stands in the world. */
  private readonly hips: THREE.Object3D | null;
  private readonly headBone: THREE.Object3D | null;
  /** World metres per metre of the model as authored. Forces and collider sizes are given in authored metres. */
  private unit = 1;
  /** Hips to head on this rig as authored. */
  private hipsToHead: number = SPRING.hipsToHead;
  private lastH = 0;
  /** Debug switch: false leaves every spring bone in its modelled pose. */
  enabled = true;

  constructor(private readonly visual: THREE.Object3D) {
    const bones: THREE.Bone[] = [];
    visual.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone);
    });
    // Parents come before children in a traversal, so this order is already root-first along every chain.
    for (const bone of bones) {
      const m = /^spring_([A-Za-z]+)_\d+_\d+$/.exec(bone.name);
      if (!m || !(m[1] in SPRING.groups)) continue;
      const child = bone.children.find((c) => (c as THREE.Bone).isBone && c.name.startsWith('spring_'));
      const up = bone.parent && /^spring_/.test(bone.parent.name) ? (bone.parent as THREE.Bone) : null;
      // A bone points at its child; the last in a chain has none and carries on the way its parent was going,
      // for as long as its parent was.
      const axis = child ? child.position.clone() : new THREE.Vector3(0, up ? bone.position.length() : 6, 0);
      const length = axis.length() || 0.05;
      const [chain, segment] = bone.name.split('_').slice(-2).map(Number);
      this.joints.push({
        bone, group: m[1] as GroupName, rest: bone.quaternion.clone(), axis: axis.normalize(), length, tail: new THREE.Vector3(), prev: new THREE.Vector3(),
        restPrev: new THREE.Vector3(), chain, r1: chance(chain * 7 + segment + 1), r2: chance(chain * 13 + segment * 5 + 3), shown: bone.quaternion.clone(),
        off: new THREE.Vector3(), offVel: new THREE.Vector3(), calm: new THREE.Vector3(),
      });
      const own = (SPRING.hipsToHeadFor as Record<string, number>)[m[1]];
      if (own) this.hipsToHead = own;
    }
    this.count = this.joints.length;
    const find = (end: string) => bones.find((b) => b.name.endsWith(end) && !b.name.startsWith('spring_'));
    this.hips = find('Hips') ?? null;
    this.headBone = find('Head') ?? null;
    for (const c of SPRING.capsules) {
      for (const side of c.sides) {
        const a = find(side + c.from);
        const or = (c as { or?: string }).or;
        const b = find(side + c.to) ?? (or ? find(side + or) : undefined);
        if (a && b) this.capsules.push({ a, b, radius: c.radius, key: c.from, pa: new THREE.Vector3(), pb: new THREE.Vector3() });
      }
    }
  }

  /** Put every spring bone back where its pose has it, with no motion (after a teleport, or when switched off). */
  private settle(): void {
    for (const j of this.joints) j.bone.quaternion.copy(j.rest);
    this.visual.updateMatrixWorld(true);
    for (const j of this.joints) {
      j.tail.copy(j.axis).multiplyScalar(j.length).applyMatrix4(j.bone.matrixWorld);
      j.prev.copy(j.tail);
      j.restPrev.copy(j.tail);
      j.shown.copy(j.rest);
      j.off.set(0, 0, 0);
      j.offVel.set(0, 0, 0);
      j.calm.set(0, 0, 0);
    }
    this.lastH = 0;
    this.primed = true;
  }

  /** Call once a frame, after the animation, the lean and the leg IK have posed the body. */
  update(dt: number): void {
    if (!this.count || dt <= 0) return;
    this.visual.updateMatrixWorld(true);
    this.visual.getWorldPosition(this.anchor);
    // Moved further in one frame than anything runs: she was placed somewhere new, so nothing should whip across.
    const jumped = this.primed && this.anchor.distanceTo(this.lastAnchor) > SPRING.teleport;
    this.lastAnchor.copy(this.anchor);
    if (!this.enabled || !this.primed || jumped) {
      this.settle();
      return;
    }
    for (const c of this.capsules) {
      c.a.getWorldPosition(c.pa);
      c.b.getWorldPosition(c.pb);
    }
    // her own left-to-right, and where her hips are: which side of her a thing is on (`outside`)
    if (this.hips) {
      lateral.setFromMatrixColumn(this.hips.matrixWorld, 0).normalize();
      this.hips.getWorldPosition(hipsAt);
    }
    // Her spine does not stretch, so hips-to-head measures her size whatever the pose.
    if (this.hips && this.headBone) this.unit = this.hips.getWorldPosition(head).distanceTo(this.headBone.getWorldPosition(push)) / this.hipsToHead;
    // One step, this frame long (a long frame counts as `maxSteps` steps: a hitch does not fling anything).
    const h = Math.min(dt, SPRING.step * SPRING.maxSteps);
    this.step(h, this.lastH || h);
    this.lastH = h;
  }

  /** One step of `h` seconds; the one before was `hPrev` long. Forces are per step of SPRING.step, scaled to `h`. */
  private step(h: number, hPrev: number): void {
    const e = h / SPRING.step;
    for (const j of this.joints) {
      const G = SPRING.groups[j.group] as (typeof SPRING.groups)[GroupName] & Extras;
      // this chain's own softness, and its own share more or less of stiffness and damping
      const soft = G.soft?.[j.chain] ?? 1;
      const vary = G.vary ?? 0;
      const stiffness = (G.stiffness / soft) * (1 + vary * j.r1);
      const damping = Math.min(0.9, (G.damping ?? 0) * (1 + vary * j.r2));
      const drag = Math.min(0.9, G.drag * soft);
      const parent = j.bone.parent!;
      parent.updateWorldMatrix(false, false);
      parent.getWorldQuaternion(parentQ);
      parent.getWorldScale(scaleV);
      const scale = scaleV.y;
      head.copy(j.bone.position).applyMatrix4(parent.matrixWorld);
      worldRest.copy(parentQ).multiply(j.rest);
      restDir.copy(j.axis).applyQuaternion(worldRest);
      const length = j.length * scale;

      // momentum, less what the air takes; then the pull back to the pose, and gravity
      restTail.copy(head).addScaledVector(restDir, length);
      if (G.damping !== undefined) {
        // how fast the pose is carrying this point, and that with the quick part taken out: its change is what the
        // hair feels (the body speeding up or slowing), and at speed the air leans it back
        vel.subVectors(restTail, j.restPrev).divideScalar(h);
        from.copy(j.calm);
        j.calm.lerp(vel, 1 - Math.exp(-h / ((G.calm ?? 0.1) * (1 + vary * j.r1))));
        from.subVectors(j.calm, from).divideScalar(h);
        const w2 = stiffness / (SPRING.step * j.length);
        const c = damping / SPRING.step;
        j.offVel.addScaledVector(j.off, -w2 * h).addScaledVector(from, -(G.inertia ?? 0.1) * soft * soft * h).addScaledVector(j.calm, -drag * w2 * h);
        j.offVel.y -= (G.gravity * this.unit * h) / SPRING.step;
        j.offVel.divideScalar(1 + c * h);
        next.copy(restTail).add(j.off).addScaledVector(j.offVel, h);
      } else {
        vel.copy(j.tail).sub(j.prev).multiplyScalar((h / hPrev) * Math.pow(1 - drag, e));
        next.copy(j.tail).add(vel);
        next.addScaledVector(restDir, stiffness * SPRING.step * this.unit * e * e);
        next.y -= G.gravity * SPRING.step * this.unit * e * e;
      }
      j.restPrev.copy(restTail);
      // hold the bone's length
      next.sub(head).setLength(length).add(head);

      let pushed = false;
      if (G.collide) {
        // (`outside`: cloth that hangs down the outside of a leg stays on the outside of it. A leg swung far out to
        // the side would otherwise leave it underneath, hanging between her legs.)
        const mySide = G.outside && this.hips ? Math.sign(from.subVectors(restTail, hipsAt).dot(lateral)) : 0;
        for (const c of this.capsules) {
          seg.subVectors(c.pb, c.pa);
          const t = THREE.MathUtils.clamp(push.subVectors(next, c.pa).dot(seg) / Math.max(seg.lengthSq(), 1e-9), 0, 1);
          closest.copy(c.pa).addScaledVector(seg, t);
          const reach = ((G.capsules?.[c.key] ?? c.radius) + G.radius) * this.unit;
          const d = push.subVectors(next, closest).length();
          let under = false;
          if (mySide) {
            const legSide = from.subVectors(closest, hipsAt).dot(lateral);
            const out = push.dot(lateral) * mySide;
            if (Math.abs(legSide) > 0.04 * this.unit && Math.sign(legSide) === mySide && out < 0 && d < 2.5 * reach) {
              push.addScaledVector(lateral, -2 * out * mySide);
              under = true;
            }
          }
          if ((d < reach || under) && d > 1e-6) {
            next.copy(closest).addScaledVector(push, Math.max(reach, d) / d);
            next.sub(head).setLength(length).add(head);
            pushed = true;
          }
        }
      }
      // never further than this from where the pose points it: cloth swings, it does not fold back through her
      const limit = THREE.MathUtils.degToRad(G.maxDeg * soft);
      from.subVectors(next, head).normalize();
      const angle = from.angleTo(restDir);
      // (a leg that has pushed it out past its limit keeps it there: back at the limit it would be inside the leg)
      if (angle > limit && !(pushed && G.outside)) {
        push.crossVectors(restDir, from);
        if (push.lengthSq() > 1e-10) {
          from.copy(restDir).applyAxisAngle(push.normalize(), limit);
          next.copy(head).addScaledVector(from, length);
        }
      }
      j.prev.copy(j.tail);
      j.tail.copy(next);
      if (G.damping !== undefined) {
        // (held by its length and its limit: it keeps only the motion that was allowed)
        vel.subVectors(next, restTail);
        j.offVel.subVectors(vel, j.off).divideScalar(h);
        j.off.copy(vel);
      }

      // turn the bone to point at its far end
      from.subVectors(j.tail, head).normalize();
      swing.setFromUnitVectors(restDir, from);
      target.copy(parentQ).invert().multiply(swing).multiply(worldRest);
      // shown a little late and rounded off, in her own frame (so it is never left behind): no sharp turns
      // (each strand by its own amount, up to six times `vary` more: they do not all turn at the same moment)
      if (G.smooth) j.bone.quaternion.copy(j.shown.slerp(target, 1 - Math.exp(-h / (G.smooth * (1 + 6 * vary * Math.abs(j.r2))))));
      else j.bone.quaternion.copy(target);
      j.bone.updateMatrix();
      j.bone.matrixWorld.multiplyMatrices(parent.matrixWorld, j.bone.matrix);
    }
  }

  /** Largest angle any bone of a group is off its pose right now, in degrees (for checks and the debug readout). */
  swingDeg(group: GroupName): number {
    let most = 0;
    for (const j of this.joints) {
      if (j.group !== group) continue;
      most = Math.max(most, 2 * Math.acos(Math.min(1, Math.abs(swing.copy(j.rest).invert().multiply(j.bone.quaternion).w))));
    }
    return THREE.MathUtils.radToDeg(most);
  }
}

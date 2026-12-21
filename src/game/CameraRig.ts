import * as THREE from 'three';
import { CAMERA, FEEL, GROUNDING } from './data';

const DEG = Math.PI / 180;
export const PITCH_MIN = CAMERA.pitchMinDeg * DEG;
export const PITCH_MAX = CAMERA.pitchMaxDeg * DEG;
export const PITCH_DEFAULT = CAMERA.pitchDefaultDeg * DEG;

/**
 * Orbit camera driven by pointer-lock mouse deltas.
 *  - yaw:   turns around the player (mouse X)
 *  - pitch: elevation above the ground plane, clamped 10°–90° (mouse Y)
 *  - distance: zoom (scroll wheel)
 * Orientation is set directly from yaw/pitch (Euler 'YXZ'), so a full 90°
 * top-down view is exact and never degenerates the way lookAt() would.
 */
export class CameraRig {
  yaw = 0;
  pitch = PITCH_DEFAULT;
  distance = CAMERA.distance;
  private targetDistance = CAMERA.distance;
  private readonly focus = new THREE.Vector3();
  /** What is actually on screen: `yaw` and `pitch` are where the mouse has pointed the camera, these glide after them. */
  private viewYaw = 0;
  private viewPitch = PITCH_DEFAULT;
  private shake = 0;
  /** Solid things the camera must not sit behind or inside (the cabin, the cliff). Set by the map. */
  blockers: THREE.Object3D[] = [];
  /** Height of the ground under a point (the map's own height function). Null on the flat free-mode arena. */
  ground: ((x: number, z: number) => number) | null = null;
  private readonly ray = new THREE.Raycaster();
  private readonly rayFrom = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  /** Distance actually used this frame: the wanted distance, or less when something solid is in the way. */
  private clear = CAMERA.distance;

  constructor(readonly camera: THREE.PerspectiveCamera) {
    camera.rotation.order = 'YXZ';
  }

  reset(): void {
    this.yaw = 0;
    this.pitch = PITCH_DEFAULT;
    this.targetDistance = CAMERA.distance;
  }

  /** A run's first view: which way it looks, its tilt and its distance (within the player's own limits). */
  frame(yaw: number, pitch: number, distance: number): void {
    this.yaw = yaw;
    this.pitch = THREE.MathUtils.clamp(pitch, PITCH_MIN, PITCH_MAX);
    this.targetDistance = THREE.MathUtils.clamp(distance, CAMERA.distanceMin, CAMERA.distanceMax);
  }

  /** movementX turns (yaw), movementY tilts (pitch). */
  orbit(dx: number, dy: number): void {
    this.yaw -= dx * CAMERA.yawPerPixel;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * CAMERA.pitchPerPixel, PITCH_MIN, PITCH_MAX);
  }

  zoom(wheelDeltaY: number): void {
    this.targetDistance = THREE.MathUtils.clamp(
      this.targetDistance + wheelDeltaY * CAMERA.zoomPerWheel,
      CAMERA.distanceMin,
      CAMERA.distanceMax,
    );
  }

  /** Cutscenes: ease toward a set shot. The mouse does not steer while one is held. */
  easeTo(yaw: number, pitch: number, distance: number, dt: number): void {
    const k = 1 - Math.pow(0.06, dt);
    this.yaw += Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) * k;
    this.pitch += (THREE.MathUtils.clamp(pitch, PITCH_MIN, PITCH_MAX) - this.pitch) * k;
    // Cutscene shots may pull back further than the player can zoom.
    this.targetDistance = THREE.MathUtils.clamp(distance, 2, 60);
  }

  addShake(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  /** Jump straight to a focus point (run start), no easing. */
  snapTo(target: THREE.Vector3): void {
    this.focus.copy(target);
    this.viewYaw = this.yaw;
    this.viewPitch = this.pitch;
    this.distance = this.targetDistance;
    this.shake = 0;
    this.apply(0);
  }

  /**
   * Rotate a raw input vector (x = right, z = back, as in screen space) by the
   * camera yaw, so W always moves away from the camera and D to its right.
   */
  toWorld(inputX: number, inputZ: number, out: THREE.Vector3): THREE.Vector3 {
    // Movement follows what is on screen, so W is always "away from the camera" even mid-glide.
    const s = Math.sin(this.viewYaw);
    const c = Math.cos(this.viewYaw);
    return out.set(c * inputX + s * inputZ, 0, -s * inputX + c * inputZ);
  }

  update(dt: number, target: THREE.Vector3): void {
    // A soft follow: she can drift a little off centre and the camera catches her up.
    this.focus.lerp(target, 1 - Math.exp(-dt / FEEL.cameraFollowSeconds));
    // Height is followed quickly, so steps and ramps do not bob the picture late.
    this.focus.y += (target.y - this.focus.y) * (1 - Math.exp(-dt / 0.08));
    const turn = 1 - Math.exp(-dt / FEEL.cameraTurnSeconds);
    this.viewYaw += Math.atan2(Math.sin(this.yaw - this.viewYaw), Math.cos(this.yaw - this.viewYaw)) * turn;
    this.viewPitch += (this.pitch - this.viewPitch) * turn;
    this.distance += (this.targetDistance - this.distance) * (1 - Math.pow(0.0005, dt));
    this.shake = Math.max(0, this.shake - dt);
    this.apply(this.shake);
  }

  /** Slow orbit around Meshy on the start screen. */
  showcase(time: number): void {
    const yaw = time * 0.18;
    const pitch = 20 * DEG;
    const dist = 7.5;
    const c = this.camera;
    c.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, 0.9 + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    c.rotation.set(-pitch, yaw, 0, 'YXZ');
  }

  /**
   * Camera collision: if a wall or roof stands between Meshy and where the camera wants to be, the camera
   * comes in front of it instead of looking through it. Trees are not handled here — they are cut away
   * around her by the see-through shader, so they never hide her either.
   */
  private clearDistance(dirX: number, dirY: number, dirZ: number): number {
    this.rayFrom.set(this.focus.x, this.focus.y + CAMERA.lookHeight, this.focus.z);
    this.rayDir.set(dirX, dirY, dirZ);
    this.ray.set(this.rayFrom, this.rayDir);
    this.ray.far = this.distance + 0.7;
    // A hill between Meshy and the camera: stop in front of it instead of looking through the ground.
    let limit = this.distance;
    if (this.ground) {
      for (let i = 1; i <= 6; i++) {
        const t = (i / 6) * this.distance;
        if (this.rayFrom.y + dirY * t < this.ground(this.rayFrom.x + dirX * t, this.rayFrom.z + dirZ * t) + 0.35) {
          limit = Math.max(1.6, t - this.distance / 6);
          break;
        }
      }
    }
    if (!this.blockers.length) return limit;
    const hit = this.ray.intersectObjects(this.blockers, true)[0];
    // Stop well short of the surface, so it does not fill the bottom of the picture either.
    return hit ? Math.min(limit, Math.max(1.6, hit.distance - 0.7)) : limit;
  }

  private apply(shake: number): void {
    const cp = Math.cos(this.viewPitch);
    const c = this.camera;
    const dx = Math.sin(this.viewYaw) * cp;
    const dy = Math.sin(this.viewPitch);
    const dz = Math.cos(this.viewYaw) * cp;
    // Come in at once when blocked; ease back out when the way is clear again.
    const want = this.clearDistance(dx, dy, dz);
    this.clear = want < this.clear ? want : this.clear + (want - this.clear) * 0.12;
    c.position.set(this.focus.x + dx * this.clear, this.focus.y + CAMERA.lookHeight + dy * this.clear, this.focus.z + dz * this.clear);
    // Never lower than a little above the ground it is over.
    if (this.ground) c.position.y = Math.max(c.position.y, this.ground(c.position.x, c.position.z) + GROUNDING.cameraClearance);
    if (shake > 0) {
      c.position.x += (Math.random() - 0.5) * shake * 2.2;
      c.position.z += (Math.random() - 0.5) * shake * 2.2;
    }
    c.rotation.set(-this.viewPitch, this.viewYaw, 0, 'YXZ');
  }
}

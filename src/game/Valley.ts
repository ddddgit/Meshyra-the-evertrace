import * as THREE from 'three';
import { CHAPTER2 } from './data';
import type { World } from './Forest';
import { createValley, HERO, REACH, START, type Valley as PaintedValley } from '../vendor/painted-valley/index.js';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Chapter 2's map: the painted valley (src/vendor/painted-valley), as a place the game can stand in.
 * It is built once, the first time the chapter is opened, and kept. The valley draws its own frames — its
 * colour, haze and brush-mark finish are a pass of its own — so while it is on, Game renders through `render`.
 */
export class ValleyMap implements World {
  readonly group: THREE.Group;
  /** Where she starts, and which way the valley runs from there (our facing: atan2(x, z)). */
  readonly start = new THREE.Vector3();
  readonly facing = Math.atan2(HERO[0], HERO[1]);
  private stride = 0;
  private foot = 1;

  private constructor(private readonly valley: PaintedValley) {
    this.group = valley.group;
    this.start.set(START[0], valley.heightAt(START[0], START[1]), START[1]);
  }

  static async load(renderer: THREE.WebGLRenderer, onStage: (share: number, label: string) => void): Promise<ValleyMap> {
    const valley = await createValley(renderer, {
      quality: CHAPTER2.quality,
      hour: CHAPTER2.hour,
      paint: CHAPTER2.paint,
      // (Chapter II has no way in since v1.0; its four ground textures are in backups/unused-assets-v1.0-2026-12-20/public/assets/textures/valley/:
      // put them back here before starting it)
      textures: './assets/textures/valley/',
      onStage,
    });
    return new ValleyMap(valley);
  }

  /** Shaders to the GPU, once the group is in the scene. */
  compile(scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    return this.valley.compile(scene, camera);
  }

  get sunDir(): THREE.Vector3 {
    return this.valley.sunDir;
  }

  ground(x: number, z: number): number {
    return this.valley.heightAt(x, z);
  }

  // ---------------------------------------------------------------- World

  heightAt(x: number, z: number): number {
    return this.valley.heightAt(x, z);
  }

  normalAt(x: number, z: number, _y: number, out: THREE.Vector3): THREE.Vector3 {
    const d = 0.6;
    const h = this.valley.heightAt;
    return out.set(h(x - d, z) - h(x + d, z), 2 * d, h(x, z - d) - h(x, z + d)).normalize();
  }

  slopeAt(x: number, z: number, y: number): number {
    return THREE.MathUtils.radToDeg(this.normalAt(x, z, y, TMP).angleTo(UP));
  }

  /** Not through a tree or a boulder, not into the tarn, and not past where the meadow is made. */
  constrain(prevX: number, prevZ: number, pos: THREE.Vector3): void {
    const v = this.valley;
    const now = v.tarnDistance(pos.x, pos.z);
    if (now < CHAPTER2.shore && now < v.tarnDistance(prevX, prevZ)) {
      pos.x = prevX;
      pos.z = prevZ;
    }
    for (const [sx, sz, gap] of v.solids) {
      const dx = pos.x - sx;
      const dz = pos.z - sz;
      if (Math.abs(dx) > gap || Math.abs(dz) > gap) continue;
      const d = Math.hypot(dx, dz);
      if (d < gap && d > 1e-4) {
        pos.x = sx + (dx / d) * gap;
        pos.z = sz + (dz / d) * gap;
      }
    }
    const r = Math.hypot(pos.x, pos.z);
    if (r > REACH) {
      pos.x *= REACH / r;
      pos.z *= REACH / r;
    }
  }

  // ---------------------------------------------------------------- frame

  /** Every frame: the meadow parts round her, her feet press it down, the clouds and trees move. */
  update(dt: number, camera: THREE.Camera, walker: { pos: THREE.Vector3; vel: THREE.Vector3 } | null): void {
    if (walker) {
      const pace = Math.hypot(walker.vel.x, walker.vel.z);
      this.stride += pace * dt;
      if (this.stride > CHAPTER2.stride && pace > 0.05) {
        this.stride = 0;
        this.foot = -this.foot;
        const side = 0.12 * this.foot;
        this.valley.step(walker.pos.x - (walker.vel.z / pace) * side, walker.pos.z + (walker.vel.x / pace) * side, walker.vel.x, walker.vel.z);
      }
    }
    this.valley.update(dt, camera, walker ? walker.pos : null);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.valley.render(scene, camera);
  }
}

const TMP = new THREE.Vector3();

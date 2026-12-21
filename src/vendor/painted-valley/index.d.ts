import type { Camera, Group, Scene, Vector3, WebGLRenderer } from 'three';

export const EXTENT: number;
/** Metres from the middle of the valley that can be walked. */
export const REACH: number;
/** The way the valley runs from the start, a unit vector (x, z). */
export const HERO: [number, number];
export const START: [number, number];
export const SUNSET: number;

export interface Valley {
  group: Group;
  /** What cannot be walked through: [x, z, radius]. */
  solids: [number, number, number][];
  heightAt(x: number, z: number): number;
  /** 0 in the middle of the tarn, 1 at its shore, more outside. */
  tarnDistance(x: number, z: number): number;
  readonly sunDir: Vector3;
  readonly hour: number;
  setHour(hour: number): void;
  compile(scene: Scene, camera: Camera, onStep?: (done: number, of: number) => void): Promise<void>;
  update(dt: number, camera: Camera, walker?: { x: number; y: number; z: number } | null): void;
  step(x: number, z: number, vx: number, vz: number, amount?: number): void;
  render(scene: Scene, camera: Camera): void;
  /** The far country from one spot as five finished square pictures; see index.js. */
  panorama(eye: Vector3, size?: number, options?: { buildings?: boolean }): { faces: Record<'px' | 'nx' | 'pz' | 'nz' | 'py', HTMLCanvasElement>; sunDir: Vector3; haze: number[] };
  frame: { paint: number; exposure: number; bloom: number };
}

export function createValley(
  renderer: WebGLRenderer,
  options?: { quality?: 'low' | 'medium' | 'high'; hour?: number; textures?: string; paint?: number; wind?: number; onStage?: (share: number, label: string) => void },
): Promise<Valley>;

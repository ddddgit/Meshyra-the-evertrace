import type { BufferGeometry, CanvasTexture } from 'three';

/** One tree standing at the origin: its wood, its leaf sprays, and the dark balls the sprays stand on. */
export interface GrownTree {
  wood: BufferGeometry;
  leaves: BufferGeometry;
  core: BufferGeometry;
  crown: number;
  crownY: number;
  height: number;
}
export function growTree(seed: number, o: { trunk: number; girth: number; crown: number; rise: number; limbs: number; clump: number; fill: number; cards: number; spray: number }): GrownTree;
/** A spray of leaves on black: green is where there is leaf, red how light it is painted. */
export function leafTexture(): CanvasTexture;

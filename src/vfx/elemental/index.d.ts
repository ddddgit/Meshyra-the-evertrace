import type { Camera, Group, Scene, Vector3 } from 'three';

/** The look of one of the game's Fireballs: moved every frame, ended once. */
export interface FireballHandle {
  moveTo(position: Vector3, velocity: Vector3): void;
  /** 'none' = the flame just goes out; 'ring' = the circle of fire only; 'full' (default) = the whole explosion. */
  explode(position: Vector3, radius: number, style?: 'full' | 'ring' | 'none'): void;
}

/** One of Thornmaw's attacks on screen. It ends by itself; `cancel()` fades it out early. */
export interface BossFxHandle {
  cancel(): void;
  /** Charge only: turn the marked line while it is still taking aim. */
  aim?(dx: number, dz: number): void;
}
/** Where an attack is (x, z, and the ground's height y), its colour, and what the fight knows of its timing, in seconds. */
export type BossFx =
  | { kind: 'sweep'; x: number; y: number; z: number; tint: number; radius: number; windup: number }
  | { kind: 'breath'; x: number; y: number; z: number; tint: number; yaw: number; range: number; halfAngle: number; windup: number; seconds: number }
  | { kind: 'puddle'; x: number; y: number; z: number; tint: number; startRadius: number; maxRadius: number; growSeconds: number; life: number }
  | { kind: 'charge'; x: number; y: number; z: number; tint: number; dx: number; dz: number; length: number; width: number; windup: number; dashTime: number }
  | { kind: 'strike'; x: number; y: number; z: number; tint: number; radius: number; warn: number };

export type ElementName = 'ice' | 'thunder' | 'meteor' | 'beam' | 'snare' | 'glacier' | 'blades' | 'rain' | 'wall' | 'orb' | 'vortex' | 'sigil' | 'chain' | 'wave' | 'well' | 'helix' | 'lotus' | 'fan' | 'cone' | 'astral' | 'stormSigil' | 'tideRune' | 'venom' | 'plasma' | 'shield' | 'torrent' | 'necroVortex' | 'frostrune'
  // the sandbox's five skill rows
  | 'shatter' | 'voltring' | 'stormfield' | 'shockrift'
  | 'venombubble' | 'venomnova' | 'venomdarts' | 'venomburst' | 'venomray'
  | 'emberbolt' | 'conehit' | 'firehand' | 'fireorbs' | 'firebeam' | 'fireslam' | 'flamethrower' | 'firerune' | 'fissure' | 'fireportal'
  | 'icelance' | 'frostorb' | 'icenova' | 'iceshield' | 'icebeam' | 'frozenground' | 'iceslash' | 'icerune';
export const ELEMENTS: ElementName[];
export const EFFECT_LABELS: Record<ElementName, string>;
/** forms.js's effects that gave their place in her list to one of the sandbox's: `form` (castForm), its name, what took its place. */
export const GAVE_WAY: { form: string; label: string; to: string }[];

export class ElementalCasting {
  constructor(scene: Scene, camera: Camera, hooks?: { shake?: (amount: number) => void; ground?: (x: number, z: number) => number; character?: () => { position: { x: number; y: number; z: number }; handPoint?: (out: Vector3) => boolean } | null });
  /** A route's hand flame: the sandbox's Hand Flame in that route's colour, burning until disposed; place `root` in the world. */
  routeFlame(route: RouteFlameName, scale?: number): RouteFlameHandle;
  /** A treasure chest's aura: the sandbox's Mythic Chest without its own chest, playing until `open()`; place `root` at the chest's foot. */
  chestAura(size?: number, light?: number): { readonly root: import('three').Group; open(): void; dispose(): void };
  /** Her evolve aura: the sandbox's Evolve round her, following her for its 8 s, then fading out; `size` times the sandbox's (0.9). */
  evolveAura(size?: number): { readonly root: import('three').Group; dispose(): void };
  /** The sandbox's sounds at the game's level, 0..1 (0: off). */
  setSoundLevel(level: number): void;
  /** A skill's one-shot sound is being heard right now. */
  readonly skillSoundPlaying: boolean;
  /** Fetch every ability's effect and sounds now. */
  preloadAll(): Promise<void>;
  readonly root: Group;
  readonly activeCount: number;
  setGlow(value: number): void;
  /** `size`: the effect drawn this many times as large (a route skill's Lv 3), where it is placed once. */
  cast(element: ElementName, from: { x: number; z: number }, direction: { x: number; z: number }, distance: number, groundY?: number, size?: number): unknown;
  range(element: ElementName): number;
  /** One of forms.js's own effects by its name there (GAVE_WAY's `form`), as `cast`. */
  castForm(form: string, from: { x: number; z: number }, direction: { x: number; z: number }, distance: number, groundY?: number): unknown;
  formRange(form: string): number;
  /** Torrent Beam while it charges: its gathering water at the hand of whoever stands at `from`, aimed along `direction`. */
  steer(ability: unknown, from: { x: number; z: number }, direction: { x: number; z: number }): void;
  pressedGrass(): { x: number; z: number; radius: number; core?: number }[];
  fireball(scale?: number): FireballHandle;
  fireRing(position: Vector3, radius: number): FireballHandle;
  boss<K extends BossFx['kind']>(kind: K, params: Omit<Extract<BossFx, { kind: K }>, 'kind'>): BossFxHandle;
  update(dt: number, width: number, height: number): void;
  /** Draw the game's picture through the sandbox's renderer from now on (then call `render` instead of renderer.render). */
  attachRenderer(renderer: import('three').WebGLRenderer, notInDepth?: () => import('three').Object3D[]): void;
  render(): void;
  setSize(width: number, height: number, pixelRatio: number): void;
  clear(): void;
}

/** The five routes' flame colours (routeFlames.js). */
export type RouteFlameName = 'thunder' | 'water' | 'poison' | 'fire' | 'frost';
export interface RouteFlameHandle {
  readonly root: import('three').Group;
  readonly route: RouteFlameName;
  visible: boolean;
  setRoute(route: RouteFlameName): void;
  dispose(): void;
}

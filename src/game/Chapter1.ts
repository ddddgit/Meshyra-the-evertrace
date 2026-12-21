import { CHAPTER1, ROUTE_ORDER, SAVE_KEY, type ElementKey, type LandmarkId, type PathId, type RouteId } from './data';

/** The rune circle's five states. The names are part of the design and are used as written. */
export type RuneState = 'Locked' | 'Ready' | 'Solving' | 'Solved' | 'Reset';

export type SceneId = 'opening' | 'burntTree' | 'creekBed' | 'lightningTree' | 'runeCircle' | 'playback' | 'guardian' | 'ending' | 'elder' | 'openingVideo' | 'emberVideo' | 'lotusVideo' | 'leafVideo' | 'bossVideo' | 'bossDownVideo';

/** Everything Chapter 1 remembers between sessions. Scene code reads and sets it; it holds no scene objects. */
export interface Chapter1Save {
  visited: LandmarkId[];
  clues: Record<ElementKey, boolean>;
  runeState: RuneState;
  /** How many stones of the fire → water → electric order are lit and correct. */
  prefix: number;
  /** Wrong-order count. Kept across reloads, so reloading never buys back the gentle first hint. */
  mistakes: number;
  diaries: boolean[];
  fireRouteUnlocked: boolean;
  bossDefeated: boolean;
  /** Story scenes already played. */
  scenes: SceneId[];
  firstWaveCleared: boolean;
  wallBroken: boolean;
  /** The Fire Shard has been picked up (the first route slot carries its gold fire pattern). */
  shardTaken: boolean;
  /** The Star Tree's chest (CHAPTER1.starChest): not yet (its guard not beaten), there and shut, or opened (its letter read). */
  starChest: 'none' | 'shut' | 'open';
  /** The Evertrace Album's memories she has treasured (the heart; album.ts ids), in the order she marked them. */
  album: string[];
  completed: boolean;
  /** The route she took on the stone stage (her flame and starting skill); null until she takes one. */
  path: PathId | null;
}

/** Per-route progress outside runs. Only Fire can be unlocked in this build; the rest is scaffolding. */
export interface RouteSave {
  level: number;
  xp: number;
}

export interface SaveFile {
  version: 1;
  chapter1: Chapter1Save;
  routes: Record<RouteId, RouteSave>;
}

function freshChapter(): Chapter1Save {
  return {
    visited: [],
    clues: { fire: false, water: false, electric: false },
    runeState: 'Locked',
    prefix: 0,
    mistakes: 0,
    diaries: Array.from({ length: CHAPTER1.diaryCount }, () => false),
    fireRouteUnlocked: false,
    bossDefeated: false,
    scenes: [],
    firstWaveCleared: false,
    wallBroken: false,
    shardTaken: false,
    starChest: 'none',
    album: [],
    completed: false,
    path: null,
  };
}

function freshRoutes(): Record<RouteId, RouteSave> {
  return Object.fromEntries(ROUTE_ORDER.map((id) => [id, { level: 1, xp: 0 }])) as Record<RouteId, RouteSave>;
}

/** Chapter progress: clues, puzzle state, hint count, collectibles and story beats — all under one localStorage key. */
export class Chapter1 {
  data: Chapter1Save = freshChapter();
  routes: Record<RouteId, RouteSave> = freshRoutes();

  constructor() {
    this.load();
  }

  get cluesFound(): number {
    return Object.values(this.data.clues).filter(Boolean).length;
  }

  get allClues(): boolean {
    return this.cluesFound === 3;
  }

  get diariesFound(): number {
    return this.data.diaries.filter(Boolean).length;
  }

  /** True once anything at all has happened, so the start screen can offer "Continue". */
  get started(): boolean {
    return this.data.scenes.length > 0;
  }

  routeUnlocked(id: RouteId): boolean {
    return id === 'fire' && this.data.fireRouteUnlocked;
  }

  played(scene: SceneId): boolean {
    return this.data.scenes.includes(scene);
  }

  markPlayed(scene: SceneId): void {
    if (this.played(scene)) return;
    this.data.scenes.push(scene);
    this.save();
  }

  hasVisited(id: LandmarkId): boolean {
    return this.data.visited.includes(id);
  }

  /** Returns true the first time a landmark is reached. */
  visit(id: LandmarkId): boolean {
    if (this.hasVisited(id)) return false;
    this.data.visited.push(id);
    this.save();
    return true;
  }

  restart(): void {
    this.data = freshChapter();
    this.save();
  }

  save(): void {
    try {
      const file: SaveFile = { version: 1, chapter1: this.data, routes: this.routes };
      localStorage.setItem(SAVE_KEY, JSON.stringify(file));
    } catch {
      // Storage can be blocked (private window); the chapter still plays, it just will not resume.
    }
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      const file = JSON.parse(raw) as Partial<SaveFile>;
      this.data = { ...freshChapter(), ...(file.chapter1 ?? {}) };
      this.routes = { ...freshRoutes(), ...(file.routes ?? {}) };
      // A puzzle is never restored mid-reset or mid-timer: it comes back steady, with its lit stones kept.
      if (this.data.runeState === 'Reset' || this.data.runeState === 'Solving') this.data.runeState = 'Ready';
    } catch {
      this.data = freshChapter();
      this.routes = freshRoutes();
    }
  }
}

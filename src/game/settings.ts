/**
 * Player settings from the title screen's Settings panel: volume, music, sound effects and full screen for the game,
 * and embers, parallax and reduce motion for the title screen itself.
 * Remembered in this browser (localStorage); anything unreadable falls back to the defaults below.
 */
export interface Settings {
  /** Master volume, 0–100. */
  volume: number;
  music: boolean;
  sfx: boolean;
  /** Play full screen: entered when the game takes the mouse, and right away when switched on. Off by default (v1.0). */
  fullscreen: boolean;
  /** Title screen: sparks drifting up off the valley floor. */
  embers: boolean;
  /** Title screen: the layers of the valley shift with the pointer. */
  parallax: boolean;
  /** Title screen: no drifting at all (embers and parallax stop). Starts on when the system asks for less motion. */
  calm: boolean;
}

const KEY = 'magicMeshy.settings';
/**
 * Set once full screen has been switched off for v1.0 in this browser (2026-12-20, "by default switch full screen
 * setting to off"). Settings are saved whole whenever one changes, so a saved `fullscreen: true` was mostly the old
 * default kept along with another change: it is turned off once too, and stays as the player sets it after that.
 */
const FULLSCREEN_OFF_KEY = 'magicMeshy.settings.fullscreenOff';
const DEFAULTS: Settings = {
  volume: 70,
  music: true,
  sfx: true,
  fullscreen: false,
  embers: true,
  parallax: true,
  calm: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
};
const SWITCHES = ['music', 'sfx', 'fullscreen', 'embers', 'parallax', 'calm'] as const;

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Settings> | null;
    if (!raw || typeof raw !== 'object') {
      localStorage.setItem(FULLSCREEN_OFF_KEY, '1');
      return { ...DEFAULTS };
    }
    const out: Settings = {
      ...DEFAULTS,
      volume: typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 100 ? Math.round(raw.volume) : DEFAULTS.volume,
    };
    for (const key of SWITCHES) if (typeof raw[key] === 'boolean') out[key] = raw[key];
    if (localStorage.getItem(FULLSCREEN_OFF_KEY) !== '1') {
      out.fullscreen = false;
      localStorage.setItem(KEY, JSON.stringify(out));
      localStorage.setItem(FULLSCREEN_OFF_KEY, '1');
    }
    return out;
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings: Settings = load();
const listeners = new Set<(s: Settings) => void>();

/** Change some settings, remember them, and tell everyone who listens (the audio, the menu). */
export function updateSettings(change: Partial<Settings>): void {
  Object.assign(settings, change);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // private window or storage blocked: the change still applies until the page is closed
  }
  for (const fn of listeners) fn(settings);
}

export function onSettings(fn: (s: Settings) => void): void {
  listeners.add(fn);
}

// ---- the route picked under New Game (kept for the chapter; Chapter 1 plays the same for each route so far)

const ROUTE_KEY = 'magicMeshy.route';

export function savedRoute(): string | null {
  try {
    return localStorage.getItem(ROUTE_KEY);
  } catch {
    return null;
  }
}

export function saveRoute(route: string): void {
  try {
    localStorage.setItem(ROUTE_KEY, route);
  } catch {
    // not remembered; the choice still holds for this session
  }
}

// ---- which heroine she plays as (HEROINE in data.ts), picked in Settings or on the pause screen

const HEROINE_KEY = 'magicMeshy.heroine';

export function savedHeroine(): string | null {
  try {
    return localStorage.getItem(HEROINE_KEY);
  } catch {
    return null;
  }
}

export function saveHeroine(key: string): void {
  try {
    localStorage.setItem(HEROINE_KEY, key);
  } catch {
    // not remembered; the pick still holds until the page is closed
  }
}

// ---- Endless: the route its runs are on, and the best run (the longest)

const ENDLESS_ROUTE_KEY = 'magicMeshy.endlessRoute';
const ENDLESS_BEST_KEY = 'magicMeshy.endlessBest';

export interface EndlessRun {
  /** Seconds she lasted. */
  seconds: number;
  /** Her level, and the monsters'. */
  level: number;
  monsterLevel: number;
  kills: number;
}

export function savedEndlessRoute(): string | null {
  try {
    return localStorage.getItem(ENDLESS_ROUTE_KEY);
  } catch {
    return null;
  }
}

export function saveEndlessRoute(route: string): void {
  try {
    localStorage.setItem(ENDLESS_ROUTE_KEY, route);
  } catch {
    // not remembered; the choice still holds for this session
  }
}

export function endlessBest(): EndlessRun | null {
  try {
    const r = JSON.parse(localStorage.getItem(ENDLESS_BEST_KEY) ?? 'null') as Partial<EndlessRun> | null;
    if (!r || typeof r.seconds !== 'number' || typeof r.level !== 'number' || typeof r.kills !== 'number') return null;
    return { seconds: r.seconds, level: r.level, monsterLevel: typeof r.monsterLevel === 'number' ? r.monsterLevel : r.level, kills: r.kills };
  } catch {
    return null;
  }
}

export function saveEndlessBest(run: EndlessRun): void {
  try {
    localStorage.setItem(ENDLESS_BEST_KEY, JSON.stringify(run));
  } catch {
    // not remembered past this session
  }
}

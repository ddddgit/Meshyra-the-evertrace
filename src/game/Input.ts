/**
 * Keyboard + Pointer Lock + mouse movement.
 *
 * Pointer lock is the ONLY way the mouse drives the camera: there is no
 * click-and-drag and no cursor-position steering. While locked, mouse
 * movementX / movementY are accumulated and handed to the camera each frame.
 *
 * Esc handling (the only way out of the lock):
 *  - While locked, the browser reserves Esc to exit pointer lock and usually
 *    swallows the keydown. That exit arrives as `pointerlockchange`, which is
 *    reported to the game as an *unintentional* unlock → the game pauses.
 *  - When not locked, Esc keydown/keyup are handled directly. One physical
 *    press fires `onEscape` once, even though keydown and keyup both arrive,
 *    and the keyup belonging to the press that exited the lock is swallowed.
 *  - Intentional unlocks (level-up, build panel, game over, pause) go through
 *    `releaseLock()`, which marks them so they never look like an Esc press.
 */

export interface InputHandlers {
  /** A non-Escape key went down. `repeat` is true for auto-repeat. */
  onKeyDown?(code: string, repeat: boolean): void;
  /** One physical Esc press while the pointer is not locked. */
  onEscape?(): void;
  /** Pointer lock gained or lost. `intentional` is true when the game released it on purpose. */
  onLockChange?(locked: boolean, intentional: boolean): void;
  /**
   * The browser refused a lock request. `withClick`: it was asked for inside a click or key press (refused anyway:
   * it does so briefly after Esc); false when there was none to show for it (the run starting by itself).
   */
  onLockError?(withClick: boolean): void;
}

import { settings } from './settings';

const MOVE_KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
};

const PREVENT_DEFAULT = new Set(['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
/** Ignore single mousemove spikes some platforms report right after locking. */
const MAX_MOUSE_STEP = 250;

export class Input {
  handlers: InputHandlers = {};
  private readonly held = new Set<string>();
  /** Shift and Alt (Option) as they were on the last key pressed (the sandbox skill list's frost and fire rows). */
  readonly mods = { shift: false, alt: false };
  private mouseDX = 0;
  private mouseDY = 0;
  private wheelDY = 0;
  private _locked = false;
  private releasingOnPurpose = false;
  private escDown = false;
  private swallowEscKeyup = false;
  private lastUnintentionalUnlockAt = -1e9;
  private lastEscapeAt = -1e9;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.handleKeyDown, true);
    window.addEventListener('keyup', this.handleKeyUp, true);
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('wheel', this.handleWheel, { passive: false });
    document.addEventListener('pointerlockchange', this.handleLockChange);
    document.addEventListener('pointerlockerror', this.handleLockError);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get locked(): boolean {
    return this._locked;
  }

  /** Must be called from inside a click / key handler (a user gesture). */
  /**
   * The game plays full screen. Browsers only allow this from a click or key press, which is exactly when the
   * pointer is locked, so the two are asked for together. Esc leaves both (and pauses); the next click returns.
   * Add ?windowed to the address to stay in the window.
   */
  private goFullScreen(): void {
    // (Settings → Full screen off, or ?windowed in the address: the game stays in its window)
    if (!settings.fullscreen || document.fullscreenElement || new URLSearchParams(location.search).has('windowed')) return;
    const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    try {
      if (root.requestFullscreen) void root.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
      else root.webkitRequestFullscreen?.();
    } catch {
      // not allowed here (no user gesture, or an embedded frame): the game simply stays in its window
    }
  }

  requestLock(): void {
    if (this._locked) return;
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    this.askedWithClick = activation ? activation.isActive : true;
    this.goFullScreen();
    try {
      // Chrome returns a Promise; older engines return undefined and report via pointerlockerror.
      const result = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => this.handlers.onLockError?.(this.askedWithClick));
      }
    } catch {
      this.handlers.onLockError?.(this.askedWithClick);
    }
  }

  /** Was the last lock request made inside a click or key press? */
  private askedWithClick = true;

  /** Release the lock on purpose (level-up, build panel, pause, game over). */
  releaseLock(): void {
    if (!document.pointerLockElement) return;
    this.releasingOnPurpose = true;
    document.exitPointerLock();
  }

  isDown(code: string): boolean {
    return this.held.has(code);
  }

  /** Raw WASD / arrows vector: x = right, z = toward the camera (W gives z = -1). */
  moveAxis(): { x: number; z: number } {
    const any = (codes: string[]) => codes.some((c) => this.held.has(c));
    let x = 0;
    let z = 0;
    if (any(MOVE_KEYS.up)) z -= 1;
    if (any(MOVE_KEYS.down)) z += 1;
    if (any(MOVE_KEYS.left)) x -= 1;
    if (any(MOVE_KEYS.right)) x += 1;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return { x, z };
  }

  consumeMouse(): { dx: number; dy: number } {
    const out = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = this.mouseDY = 0;
    return out;
  }

  consumeWheel(): number {
    const out = this.wheelDY;
    this.wheelDY = 0;
    return out;
  }

  /** Drop held keys and pending mouse motion (pause, menus, focus loss). */
  clear(): void {
    this.held.clear();
    this.mouseDX = this.mouseDY = this.wheelDY = 0;
  }

  // ------------------------------------------------------------ handlers

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' || e.key === 'Escape') {
      e.preventDefault();
      if (e.repeat) return;
      this.escDown = true;
      this.swallowEscKeyup = false;
      // Same physical press that just made the browser exit pointer lock.
      if (performance.now() - this.lastUnintentionalUnlockAt < 500) return;
      this.fireEscape();
      return;
    }
    // On the title screen Tab, Space and the arrows keep their usual jobs (move between buttons, press one, slide the volume).
    const onTitle = e.target instanceof Element && e.target.closest('#intro') !== null;
    if (PREVENT_DEFAULT.has(e.code) && !onTitle) e.preventDefault();
    this.held.add(e.code);
    this.mods.shift = e.shiftKey;
    this.mods.alt = e.altKey;
    this.handlers.onKeyDown?.(e.code, e.repeat);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' || e.key === 'Escape') {
      e.preventDefault();
      if (this.escDown) {
        // Already handled on keydown — one press, one toggle.
        this.escDown = false;
        return;
      }
      if (this.swallowEscKeyup) {
        // keyup of the press that exited pointer lock (its keydown never reached us).
        this.swallowEscKeyup = false;
        return;
      }
      // Browser delivered only the keyup for this press.
      this.fireEscape();
      return;
    }
    this.held.delete(e.code);
  };

  private fireEscape(): void {
    const now = performance.now();
    // Anything Esc-like right after the browser's own Esc-unlock belongs to that same press.
    if (now - this.lastUnintentionalUnlockAt < 500) return;
    if (now - this.lastEscapeAt < 250) return;
    this.lastEscapeAt = now;
    this.handlers.onEscape?.();
  }

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this._locked) return;
    const dx = e.movementX || 0;
    const dy = e.movementY || 0;
    if (Math.abs(dx) > MAX_MOUSE_STEP || Math.abs(dy) > MAX_MOUSE_STEP) return;
    this.mouseDX += dx;
    this.mouseDY += dy;
  };

  private handleWheel = (e: WheelEvent): void => {
    if (!this._locked && e.target !== this.canvas) return;
    e.preventDefault();
    // Normalise line / page deltas to pixels.
    const scale = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    this.wheelDY += e.deltaY * scale;
  };

  private handleLockChange = (): void => {
    const locked = document.pointerLockElement === this.canvas;
    const intentional = !locked && this.releasingOnPurpose;
    if (!locked) this.releasingOnPurpose = false;
    if (!locked && !intentional) {
      this.lastUnintentionalUnlockAt = performance.now();
      this.swallowEscKeyup = !this.escDown;
    }
    this._locked = locked;
    this.mouseDX = this.mouseDY = 0;
    this.handlers.onLockChange?.(locked, intentional);
  };

  private handleLockError = (): void => {
    this._locked = false;
    this.handlers.onLockError?.(this.askedWithClick);
  };
}

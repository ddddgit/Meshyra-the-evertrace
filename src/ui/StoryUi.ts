import { LINES, SCENES, type Line, type LineId } from '../game/dialogue';
import { el } from './Menus';
import { ItemView, type ItemKind } from './ItemView';
import { settings } from '../game/settings';

interface Spoken {
  id: LineId;
  /** Seconds left on screen. */
  left: number;
  /** While this returns true the line waits, hidden (the player walked away from a standing scene). */
  hold?: () => boolean;
  ticket: number;
}

type MemoryBeat = { at: number; run: () => void };

/** How long a line stays up: a base plus reading time per character, within sensible limits. */
function readingTime(text: string): number {
  return Math.min(10, Math.max(2.6, 1.5 + text.length * 0.17));
}

/**
 * Everything the story puts on screen during play: the subtitle box, the interact prompt, the
 * control hint line, the gold memory playback, the letter and the fade.
 * It only ever shows text by line id — the words live in dialogue.ts.
 */
/** How a full-screen video comes and goes (CHAPTER1.openingVideo), in seconds. */
export interface VideoTimes {
  skipAfter: number;
  endFade: number;
  skipFade: number;
  lift: number;
}

interface PlayingVideo {
  done: () => void;
  onSkipClick?: () => void;
  opts: VideoTimes;
  ready: boolean;
  timers: number[];
  /** When it was skipped (ms), fading out since. */
  skipping: number | null;
  /** Its volume, at full. */
  base: number;
  raf: number;
}

export class StoryUi {
  private readonly rootEl: HTMLElement;
  private readonly box: HTMLElement;
  private readonly who: HTMLElement;
  private readonly txt: HTMLElement;
  private readonly promptEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly fadeEl: HTMLElement;
  private readonly memoryEl: HTMLElement;
  private readonly letterEl: HTMLElement;
  /** The screen that shows a thing as she picks it up (the Ember, the lotus, the leaf), its turning picture, and when it opened (ms). */
  private readonly revealEl: HTMLElement;
  private revealView: ItemView | null = null;
  private revealAt = -1;
  private readonly mapEl: HTMLElement;
  /** The full-screen video (the opening): its screen, its player, and what is to happen when it is over. */
  private readonly videoEl: HTMLElement;
  private readonly videoPlayer: HTMLVideoElement;
  private video: PlayingVideo | null = null;
  private readonly queue: Spoken[] = [];
  private current: Spoken | null = null;
  private ticket = 0;
  private finished = 0;
  private promptText = '';
  private hintText = '';

  private memory: { t: number; beats: MemoryBeat[]; done: (() => void) | null; wait: (() => boolean) | null } | null = null;
  private letter: { t: number; min: number; auto: number } | null = null;

  constructor(root: HTMLElement) {
    this.rootEl = el(`
      <div id="storyUi">
        <div id="memory" class="hidden">
          <div class="mem-grain"></div>
          <div class="mem-stage">
            <div class="mem-circle"></div>
            <div class="mem-fig teacher"><i class="head"></i><i class="hair"></i><i class="robe"></i></div>
            <div class="mem-fig child"><i class="head"></i><i class="bun l"></i><i class="bun r"></i><i class="robe"></i></div>
            <div class="mem-crystal fire"></div>
            <div class="mem-crystal water"></div>
            <div class="mem-crystal electric"></div>
          </div>
          <button id="memSkip" class="o-btn hidden">Skip</button>
        </div>
        <div id="mapPanel" class="hidden">
          <div class="lift"><div class="sheet"><img class="front" alt="An old map: a ring of stone pillars, a lotus on water, a tree with a drop falling from it" /><img class="back" alt="Its back: a small map, the rune circle and its three altars in the middle, the tree to the north-west, the stone ring to the south-west, the lotus on the lake to the east" /></div></div>
          <div class="cont"><kbd>E</kbd><span>turn it over</span></div>
        </div>
        <div id="revealPanel" class="hidden" role="dialog" aria-modal="true" aria-labelledby="revealTitle">
          <div class="rv-stage"><div class="rv-glow"></div><canvas class="rv-view" aria-hidden="true"></canvas></div>
          <h2 class="rv-title" id="revealTitle"></h2>
          <div class="rv-rule" aria-hidden="true"><i></i><b></b><i></i></div>
          <p class="rv-lines"></p>
          <div class="cont"><kbd>E</kbd><span>continue</span></div>
        </div>
        <div id="letterPanel" class="hidden">
          <div class="paper"><p></p><div class="cont"><kbd>E</kbd> continue</div></div>
        </div>
        <div id="fadeLayer"></div>
<div id="dialogue" class="hidden">
          <!-- (the box is a picture, public/assets/ui/dialog-box.webp; the arrow at its foot is drawn here, shown while more lines are to come) -->
          <svg class="dl-next" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="dlGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbe3a2"/><stop offset=".55" stop-color="#d8a956"/><stop offset="1" stop-color="#9c7232"/></linearGradient></defs><path d="M4 5 L12 11.5 L20 5 L17 5 L12 9 L7 5 Z" fill="url(#dlGold)"/><path d="M6 11 L12 16.5 L18 11 L15.5 11 L12 14 L8.5 11 Z" fill="url(#dlGold)"/></svg>
          <div class="who"><span class="nm"></span></div>
          <div class="txt" lang="zh"></div>
        </div>
        <div id="prompt" class="hidden"><kbd></kbd><span></span></div>
        <div id="opHint" class="hidden"></div>
        <div id="videoPanel" class="hidden">
          <video playsinline preload="auto"></video>
          <button class="cont" type="button"><kbd>E</kbd><span>skip</span></button>
        </div>
      </div>`);
    root.append(this.rootEl);
    const q = <T extends HTMLElement>(s: string) => this.rootEl.querySelector<T>(s)!;
    this.box = q('#dialogue');
    this.who = q('.who');
    this.txt = q('.txt');
    this.promptEl = q('#prompt');
    this.hintEl = q('#opHint');
    this.fadeEl = q('#fadeLayer');
    this.memoryEl = q('#memory');
    this.letterEl = q('#letterPanel');
    this.revealEl = q('#revealPanel');
    this.mapEl = q('#mapPanel');
    this.videoEl = q('#videoPanel');
    this.videoPlayer = q<HTMLVideoElement>('#videoPanel video');
    q('#memSkip').addEventListener('click', () => this.skipMemory());
    this.videoEl.querySelector('.cont')!.addEventListener('click', () => this.skipVideo(true));
    this.videoPlayer.addEventListener('ended', () => this.endVideo());
    // (a video that cannot be played must not hold the game: it ends at once)
    this.videoPlayer.addEventListener('error', () => this.endVideo());
  }

  // ------------------------------------------------------------ dialogue

  /**
   * Queue lines by id. Returns a check that turns true once the last of them has left the screen.
   * `hold` pauses these lines (and hides the box) while it returns true.
   */
  say(ids: LineId[], hold?: () => boolean): () => boolean {
    let last = 0;
    for (const id of ids) {
      last = ++this.ticket;
      const line: Line = LINES[id];
      this.queue.push({ id, left: line.stay ?? readingTime(line.text), hold, ticket: last });
    }
    return () => this.finished >= last;
  }

  get speaking(): boolean {
    return this.current !== null || this.queue.length > 0;
  }

  /** Drop everything on screen and waiting (chapter restart, leaving for the menu). */
  clear(): void {
    this.queue.length = 0;
    this.current = null;
    this.finished = this.ticket;
    this.box.classList.add('hidden');
    this.setPrompt(null);
    this.setHint(null);
    this.fade(null);
    this.memory = null;
    this.memoryEl.classList.add('hidden');
    this.letter = null;
    this.letterEl.classList.add('hidden');
    this.closeReveal();
    this.closeVideo();
  }

  // ------------------------------------------------------------ a video, full screen (the opening)

  /**
   * Play a video over everything, the whole of it in view (black round it where its shape is not the screen's), with
   * its sound, at the game's volume. "E skip" shows `skipAfter` seconds after it starts, and then E (Story.interact) or
   * a click on it skips (`onSkipClick` is called at once on a click: a gesture, which may take the mouse lock). Its
   * picture and sound fade out over its last `endFade` seconds, or over `skipFade` once skipped, to black; then
   * `done()`, and the black lifts off the game over `lift` seconds. (Sound with it needs the page to have been clicked:
   * if the browser still says no, it plays without.)
   */
  playVideo(src: string, opts: VideoTimes, done: () => void, onSkipClick?: () => void): void {
    this.closeVideo();
    const v = this.videoPlayer;
    const state: PlayingVideo = { done, onSkipClick, opts, ready: false, timers: [], skipping: null, base: Math.max(0, Math.min(1, settings.volume / 100)), raf: 0 };
    this.video = state;
    this.videoEl.className = '';
    this.videoEl.style.transitionDuration = '';
    v.style.opacity = '1';
    v.src = src;
    v.muted = false;
    v.volume = state.base;
    v.currentTime = 0;
    void v.play().catch(() => {
      if (this.video !== state) return;
      v.muted = true;
      void v.play().catch(() => this.endVideo());
    });
    // ("E skip" from when it really starts: the run's first frames can hold it at its start for a second or two)
    v.addEventListener(
      'playing',
      () => {
        if (this.video !== state) return;
        state.timers.push(
          window.setTimeout(() => {
            state.ready = true;
            this.videoEl.classList.add('ready');
          }, opts.skipAfter * 1000),
        );
      },
      { once: true },
    );
    // picture and sound down to nothing over its end (or once skipped), frame by frame
    const tick = () => {
      if (this.video !== state) return;
      let k = 1;
      if (state.skipping !== null) k = Math.max(0, 1 - (performance.now() - state.skipping) / (opts.skipFade * 1000));
      else if (Number.isFinite(v.duration) && v.duration > 0) k = Math.max(0, Math.min(1, (v.duration - v.currentTime) / opts.endFade));
      v.style.opacity = k.toFixed(3);
      v.volume = state.base * k;
      if (state.skipping !== null && k <= 0) {
        this.endVideo();
        return;
      }
      state.raf = requestAnimationFrame(tick);
    };
    state.raf = requestAnimationFrame(tick);
  }

  /** A video is on the screen (not lifting away). */
  get videoOpen(): boolean {
    return this.video !== null;
  }

  /** Skip it (once "E skip" shows): it fades out, then ends. */
  skipVideo(byClick = false): void {
    const state = this.video;
    if (!state?.ready || state.skipping !== null) return;
    if (byClick) state.onSkipClick?.();
    state.skipping = performance.now();
    this.videoEl.classList.remove('ready');
  }

  /** Held while the game is paused (Esc): stopped and out of sight, the pause menu over the game; on again after. */
  holdVideo(held: boolean): void {
    if (!this.video) return;
    this.videoEl.classList.toggle('held', held);
    if (held) this.videoPlayer.pause();
    else void this.videoPlayer.play().catch(() => undefined);
  }

  /** Over (ended, skipped, or could not play): `done()`, and its black lifts off the game. */
  private endVideo(): void {
    const state = this.video;
    if (!state) return;
    this.video = null;
    cancelAnimationFrame(state.raf);
    for (const t of state.timers) clearTimeout(t);
    this.videoPlayer.pause();
    this.videoPlayer.style.opacity = '0';
    this.videoEl.style.transitionDuration = `${state.opts.lift}s`;
    this.videoEl.classList.add('fading');
    window.setTimeout(() => {
      if (this.video) return;
      this.dropVideo();
    }, state.opts.lift * 1000 + 100);
    state.done();
  }

  /** Put away a video without its `done` (leaving the run). */
  closeVideo(): void {
    if (this.video) {
      cancelAnimationFrame(this.video.raf);
      for (const t of this.video.timers) clearTimeout(t);
    }
    this.video = null;
    this.dropVideo();
  }

  private dropVideo(): void {
    this.videoPlayer.pause();
    this.videoPlayer.removeAttribute('src');
    this.videoPlayer.load();
    this.videoPlayer.style.opacity = '';
    this.videoEl.style.transitionDuration = '';
    this.videoEl.className = 'hidden';
  }

  update(dt: number): void {
    if (!this.current && this.queue.length) {
      this.current = this.queue.shift()!;
      const l = LINES[this.current.id] as { who: string; text: string; style?: string };
      const nm = this.who.querySelector<HTMLElement>('.nm')!;
      // (no name, as an inscription: a small gold star on the plate, which is part of the picture)
      nm.textContent = l.who || '✦';
      this.who.classList.toggle('empty', !l.who);
      // a long name ("Meshy（自言自语）") is made smaller until it fits on the plate
      nm.style.fontSize = '';
      requestAnimationFrame(() => {
        const room = this.who.clientWidth;
        const need = nm.scrollWidth;
        if (room && need > room) nm.style.fontSize = `calc(var(--dl-name) * ${(room / need).toFixed(3)})`;
      });
      this.txt.textContent = l.text;
      // (a line in English is marked so, for its line breaking: the story's own lines are Chinese)
      this.txt.lang = /[\u3000-\u9fff\uff00-\uffef]/.test(l.text) ? 'zh' : 'en';
      this.box.className = l.style ? `style-${l.style}` : '';
      // (the gold arrow at its foot: more lines are to come)
      this.box.classList.toggle('more', this.queue.length > 0);
    }
    const c = this.current;
    if (c) {
      const held = !!c.hold && c.hold();
      this.box.classList.toggle('hidden', held);
      if (!held) {
        c.left -= dt;
        if (c.left <= 0) {
          this.finished = c.ticket;
          this.current = null;
          if (!this.queue.length) this.box.classList.add('hidden');
        }
      }
    }
    this.updateMemory(dt);
    if (this.letter) {
      this.letter.t += dt;
      this.letterEl.classList.toggle('ready', this.letter.t >= this.letter.min);
    }
  }

  // ------------------------------------------------------------ prompt, hint, fade

  /** "[E] Activate the rune stone" above the skill bar; null hides it. */
  setPrompt(text: string | null, key = 'E'): void {
    const t = text ?? '';
    if (t === this.promptText) return;
    this.promptText = t;
    this.promptEl.classList.toggle('hidden', !t);
    this.promptEl.querySelector('kbd')!.textContent = key;
    this.promptEl.querySelector('span')!.textContent = t;
  }

  /** One small line of control help at the bottom of the screen; null hides it. */
  setHint(text: string | null): void {
    const t = text ?? '';
    if (t === this.hintText) return;
    this.hintText = t;
    this.hintEl.classList.toggle('hidden', !t);
    this.hintEl.textContent = t;
  }

  /** Fade the screen to 'gold' / 'white' / 'black', or back (null). */
  fade(to: 'gold' | 'white' | 'black' | null): void {
    this.fadeEl.className = to ? `on ${to}` : '';
  }

  // ------------------------------------------------------------ memory playback (scene 6)

  /**
   * The gold projection: the teacher is only ever a voice and a figure seen from behind.
   * First the lesson with small Meshy, then the picture turns: the teacher alone at the circle,
   * sending the three crystals away. `skippable` is for re-watching from the menu.
   */
  playMemory(skippable: boolean, done: () => void): void {
    this.memoryEl.className = '';
    this.memoryEl.querySelector('#memSkip')!.classList.toggle('hidden', !skippable);
    const m = (this.memory = { t: 0, beats: [] as MemoryBeat[], done: done as (() => void) | null, wait: null as (() => boolean) | null });
    const stage = this.memoryEl;
    // Beats run in order; a beat that speaks holds the next ones until its lines are over.
    const speak = (ids: LineId[]) => () => (m.wait = this.say(ids));
    m.beats = [
      { at: 0.1, run: () => stage.classList.add('show', 'lesson') },
      { at: 1.6, run: speak(SCENES.playbackLesson) },
      { at: 0.6, run: () => stage.classList.replace('lesson', 'seal') },
      { at: 3.4, run: speak(SCENES.playbackSeal) },
      { at: 1.2, run: () => stage.classList.remove('show') },
      { at: 1.1, run: () => this.endMemory() },
    ];
  }

  get memoryPlaying(): boolean {
    return this.memory !== null;
  }

  skipMemory(): void {
    if (!this.memory) return;
    this.queue.length = 0;
    this.current = null;
    this.finished = this.ticket;
    this.box.classList.add('hidden');
    this.endMemory();
  }

  private endMemory(): void {
    const m = this.memory;
    if (!m) return;
    this.memory = null;
    this.memoryEl.classList.add('hidden');
    m.done?.();
  }

  private updateMemory(dt: number): void {
    const m = this.memory;
    if (!m) return;
    if (m.wait) {
      if (!m.wait()) return;
      m.wait = null;
      m.t = 0;
    }
    m.t += dt;
    const next = m.beats[0];
    if (next && m.t >= next.at) {
      m.beats.shift();
      m.t = 0;
      next.run();
    }
  }

  // ------------------------------------------------------------ the map on the rune stone table

  /** Show the map full screen (RUNE_MAP), its front up. */
  openMap(front: string, back: string): void {
    const set = (sel: string, src: string) => {
      const img = this.mapEl.querySelector<HTMLImageElement>(sel)!;
      if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    };
    set('img.front', front);
    set('img.back', back);
    this.mapEl.querySelector('.sheet')!.classList.remove('flipped');
    this.mapEl.querySelector('.cont span')!.textContent = 'turn it over';
    this.mapEl.classList.remove('hidden');
  }

  /** Turn the sheet over, to its back with the small map on it (what E does next is put it down). */
  flipMap(): void {
    if (!this.mapOpen) return;
    this.mapEl.querySelector('.sheet')!.classList.add('flipped');
    this.mapEl.querySelector('.cont span')!.textContent = 'put it down';
  }

  /** Is its back up? */
  get mapFlipped(): boolean {
    return this.mapEl.querySelector('.sheet')!.classList.contains('flipped');
  }

  closeMap(): void {
    this.mapEl.classList.add('hidden');
  }

  get mapOpen(): boolean {
    return !this.mapEl.classList.contains('hidden');
  }

  // ------------------------------------------------------------ a thing she has found (the Ember, the lotus, the leaf)

  /**
   * Show what she has just picked up: it turning in a glow of `glow` (an "r, g, b" colour), its name and its lines.
   * Play holds while it is up (Game).
   */
  openReveal(kind: ItemKind, title: string, lines: readonly string[], glow: string): void {
    this.revealEl.style.setProperty('--rv-glow', glow);
    this.revealEl.querySelector('.rv-title')!.textContent = title;
    const p = this.revealEl.querySelector('.rv-lines')!;
    p.replaceChildren(...lines.flatMap((line, i) => (i ? [document.createElement('br'), document.createTextNode(line)] : [document.createTextNode(line)])));
    this.setPrompt(null);
    this.setHint(null);
    this.revealView?.dispose();
    // a fresh canvas each time: the last one's picture was let go of as its screen closed (its context lost for good)
    const old = this.revealEl.querySelector<HTMLCanvasElement>('.rv-view')!;
    const canvas = document.createElement('canvas');
    canvas.className = old.className;
    canvas.setAttribute('aria-hidden', 'true');
    old.replaceWith(canvas);
    this.revealView = new ItemView(canvas, kind);
    this.revealEl.classList.remove('hidden', 'on');
    void this.revealEl.offsetWidth;
    this.revealEl.classList.add('on');
    this.revealAt = performance.now();
  }

  get revealOpen(): boolean {
    return !this.revealEl.classList.contains('hidden');
  }

  /** Seconds it has been up. */
  get revealAge(): number {
    return this.revealOpen ? (performance.now() - this.revealAt) / 1000 : 0;
  }

  closeReveal(): void {
    this.revealEl.classList.add('hidden');
    this.revealEl.classList.remove('on');
    this.revealView?.dispose();
    this.revealView = null;
  }

  // ------------------------------------------------------------ the letter (ending)

  /** Show the letter in full. Returns a check that is true once it has been put away. */
  showLetter(text: string): () => boolean {
    this.letterEl.querySelector('p')!.textContent = text;
    this.letterEl.className = '';
    this.letter = { t: 0, min: 4, auto: readingTime(text) + 14 };
    return () => this.letter === null;
  }

  get letterOpen(): boolean {
    return this.letter !== null;
  }

  /** Interact key while the letter is up: put it away once there has been time to read it. */
  continueLetter(force = false): void {
    if (!this.letter || (!force && this.letter.t < this.letter.min)) return;
    this.letter = null;
    this.letterEl.classList.add('hidden');
  }

  /** The letter closes on its own if nobody presses anything. */
  letterTimedOut(): boolean {
    return !!this.letter && this.letter.t >= this.letter.auto;
  }
}

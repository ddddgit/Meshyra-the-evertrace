import type { Chapter1 } from '../game/Chapter1';
import type { EverydayDef } from '../game/everyday';
import { CHAPTER1, HEROINE, type GameMode, type HeroineKey, type PathId, type RouteId } from '../game/data';
import { DIARY } from '../game/dialogue';
import { Album } from './Album';
import { Intro } from './Intro';

export interface MenuCallbacks {
  /** Continue / Resume / Walk again are user clicks: pointer lock is requested from them. */
  onStart(): void;
  /** New Game → Begin (a click): erase chapter progress and start from the opening, on this route. */
  onBegin(route: RouteId): void;
  /** Endless → Enter (a click): an Endless run on this route. */
  onEndless(path: PathId): void;
  /** The title screen's card is up: build the forest now if it is not built yet. */
  onPrepare(): void;
  /** The Chapter 2 button: its map is built on the first press. */
  onChapter2(): void;
  onResume(): void;
  onRestart(): void;
  onToMenu(): void;
  onLockClick(): void;
  onMode(mode: GameMode): void;
  /** Re-watch the memory playback (skippable). `done` is called when it ends. */
  onRewatch(done: () => void): void;
  /** Play a story video again from the album (skippable, the page out of sight). `done` is called when it ends. */
  onRewatchVideo(src: string, done: () => void): void;
  onSound(): void;
  /** Settings or the pause screen: play as this heroine (HEROINE.choices), now and on later visits. */
  onHeroine(key: HeroineKey): void;
}

export interface RunSummary {
  time: string;
  level: number;
  kills: number;
  wave: number;
  /** What `wave` is ("Wave" unless set: Endless shows the monster level). */
  waveLabel?: string;
  /** A line under the numbers (Endless: the best run). */
  note?: string;
}

export function el<T extends HTMLElement = HTMLElement>(html: string): T {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as T;
}

/**
 * A menu's head, as the level-up screen has it (styles.css, "the menus"): small wide capitals, the title between
 * gold hairlines, an italic line under it, the gold diamond. `tone` 'red' for a loss.
 */
export function oHead(eyebrow: string, title: string, lead = '', o: { tone?: 'red'; leadId?: string } = {}): string {
  return `<div class="o-head">
    <div class="o-eyebrow${o.tone ? ` ${o.tone}` : ''}">${eyebrow}</div>
    <div class="o-title"><i></i><h2>${title}</h2><i></i></div>
    ${lead || o.leadId ? `<p class="o-lead"${o.leadId ? ` id="${o.leadId}"` : ''}>${lead}</p>` : ''}
    <div class="o-divider"><i></i><b></b><i></i></div>
  </div>`;
}

/** A line of italic small print between two gold hairlines. */
export function oHelp(html: string, id = ''): string {
  return `<p class="o-help"${id ? ` id="${id}"` : ''}><i></i><span>${html}</span><i></i></p>`;
}

/** Start screen, pause, chapter results, the Evertrace Album (src/ui/Album.ts) and the pointer-lock prompt. */
export class Menus {
  /** The title screen (src/ui/Intro.ts). */
  private readonly intro: Intro;
  private readonly pause: HTMLElement;
  private readonly over: HTMLElement;
  private readonly results: HTMLElement;
  /** The Evertrace Album (since 2026-12-20; the page was "Letter, diary and memory"). */
  private readonly album: Album;
  private readonly lock: HTMLElement;
  private mode: GameMode = 'chapter1';

  constructor(root: HTMLElement, private readonly chapter: Chapter1, private readonly cb: MenuCallbacks) {
    this.intro = new Intro(root, chapter, {
      onBegin: (route) => cb.onBegin(route),
      onContinue: () => cb.onStart(),
      onEndless: (route) => cb.onEndless(route),
      onPrepare: () => cb.onPrepare(),
      onCollection: () => this.openCollection(),
      onSound: () => cb.onSound(),
      onHeroine: (key) => cb.onHeroine(key),
    });
    this.pause = el(`
      <div class="overlay o-screen hidden" id="pauseOverlay">
        <div class="o-wrap" style="--o-w:820px">
          ${oHead('Paused', 'The Forest Waits', 'The mouse is free. Resume when you’re ready.')}
          ${HEROINE.choices.length > 1 ? `<div class="heroPick" role="group" aria-labelledby="pauseHeroLbl">
            <span class="heroPick-label" id="pauseHeroLbl">Playing as</span>
            ${HEROINE.choices.map((c) => `<button type="button" class="o-btn" data-heroine="${c.key}" aria-pressed="false" title="${c.name}: ${c.look}">${c.name}</button>`).join('')}
          </div>` : ''}
          <div class="o-actions">
            <button class="o-btn primary" id="resumeBtn"><span class="o-key">Esc</span>Resume</button>
            <button class="o-btn" id="pauseMenuBtn">Title screen</button>
          </div>
          ${oHelp('Chapter progress is saved as you go.')}
        </div>
      </div>`);

    this.over = el(`
      <div class="overlay o-screen hidden" id="overOverlay">
        <div class="o-wrap" style="--o-w:980px">
          ${oHead('Run ended', 'Meshyra Fell', '', { tone: 'red' })}
          <div class="o-stats">
            <div class="o-stat"><b id="finalTime">00:00</b><span>Survived</span></div>
            <div class="o-stat"><b id="finalLvl">1</b><span>Level</span></div>
            <div class="o-stat"><b id="finalKills">0</b><span>Kills</span></div>
            <div class="o-stat"><b id="finalWave">1</b><span id="finalWaveLbl">Wave</span></div>
          </div>
          ${oHelp('', 'finalNote')}
          <div class="o-actions">
            <button class="o-btn primary" id="againBtn">Play again</button>
            <button class="o-btn" id="overMenuBtn">Title screen</button>
          </div>
        </div>
      </div>`);

    this.results = el(`
      <div class="overlay o-screen hidden" id="resultsOverlay">
        <div class="o-wrap" style="--o-w:1000px">
          ${oHead('Chapter I · Wildbond Forest', 'Chapter Complete', 'The first lesson is done. The letter points to Ember Hollow.')}
          <div class="o-list" id="resultRows"></div>
          <div class="o-paper hidden" id="resultDiary" lang="zh"></div>
          <div class="o-actions">
            <button class="o-btn primary" id="resCollectionBtn">The Evertrace Album</button>
            <button class="o-btn" id="resRevisitBtn">Walk the forest again</button>
            <button class="o-btn" id="resMenuBtn">Title screen</button>
          </div>
          ${oHelp('Chapter 2 is not in this build. The forest stays open for the fragments you missed.')}
        </div>
      </div>`);

    this.lock = el(`
      <div class="overlay o-screen hidden" id="lockPrompt">
        <div class="o-wrap" style="--o-w:760px">
          <svg class="o-mouse" viewBox="0 0 40 60" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <rect x="3" y="3" width="34" height="54" rx="17" /><path d="M20 3v18M3 21h34" /><rect x="17.5" y="9" width="5" height="8" rx="2.5" fill="currentColor" stroke="none" />
          </svg>
          ${oHead('The mouse', 'Click to Lock the Mouse', '', { leadId: 'lockMsg' })}
          ${oHelp('<span class="o-key">Esc</span>&ensp;pauses the game')}
        </div>
      </div>`);

    root.append(this.pause, this.over, this.results, this.lock);
    this.album = new Album(root, chapter, {
      onSound: () => cb.onSound(),
      onWatchVideo: (src, done) => cb.onRewatchVideo(src, done),
      onWatchMemory: (done) => cb.onRewatch(done),
    });

    for (const b of this.pause.querySelectorAll<HTMLButtonElement>('[data-heroine]')) {
      b.addEventListener('click', () => {
        cb.onSound();
        cb.onHeroine(b.dataset.heroine as HeroineKey);
      });
    }
    this.q('#resumeBtn').addEventListener('click', () => cb.onResume());
    this.q('#pauseMenuBtn').addEventListener('click', () => cb.onToMenu());
    this.q('#againBtn').addEventListener('click', () => cb.onRestart());
    this.q('#overMenuBtn').addEventListener('click', () => cb.onToMenu());
    this.q('#resCollectionBtn').addEventListener('click', () => this.openCollection());
    this.q('#resRevisitBtn').addEventListener('click', () => cb.onStart());
    this.q('#resMenuBtn').addEventListener('click', () => cb.onToMenu());
    this.lock.addEventListener('click', () => cb.onLockClick());
  }

  /**
   * Chapter 2 is locked on the title screen (Continue lists it as locked), so nothing shows its loading any more;
   * Game.startChapter2 still reports it here, and it goes to the console.
   */
  setChapter2Label(text: string | null): void {
    if (text) console.info(`[chapter 2] ${text}`);
  }

  get selectedMode(): GameMode {
    return this.mode;
  }

  /** Free mode has no place on the title screen (TIMED_BOSS_FREE_MODE is off): the mode is Chapter 1. */
  setMode(mode: GameMode, notify: boolean): void {
    this.mode = mode;
    if (notify) this.cb.onMode(mode);
  }

  // ------------------------------------------------------------ title screen

  /** Begin and Continue wait for Meshy's model. */
  setLoading(loading: boolean): void {
    this.intro.setLoading(loading);
  }

  /** Where Meshy's model came from (a developer's note: the title screen shows nothing but the menu). */
  setModelNote(html: string): void {
    console.info(`[models] ${html.replace(/<[^>]+>/g, '')}`);
  }

  showStart(): void {
    this.intro.show();
  }

  /** True while the title screen covers the 3D picture (the game then need not draw it). */
  get coversScreen(): boolean {
    return this.intro.visible;
  }

  hideAll(): void {
    this.intro.hide();
    for (const o of [this.pause, this.over, this.results, this.lock]) o.classList.add('hidden');
    this.album.close();
  }

  showPause(): void {
    this.pause.classList.remove('hidden');
  }

  /** Mark which heroine is playing (and which, if any, is still loading) on the pause screen and in Settings. */
  setHeroine(active: HeroineKey, loading: HeroineKey | null = null): void {
    for (const b of this.pause.querySelectorAll<HTMLButtonElement>('[data-heroine]')) {
      b.setAttribute('aria-pressed', String(b.dataset.heroine === active));
      b.setAttribute('aria-busy', String(b.dataset.heroine === loading));
    }
    this.intro.setHeroine(active, loading);
  }

  hidePause(): void {
    this.pause.classList.add('hidden');
  }

  showGameOver(s: RunSummary): void {
    this.q('#finalTime').textContent = s.time;
    this.q('#finalLvl').textContent = String(s.level);
    this.q('#finalKills').textContent = String(s.kills);
    this.q('#finalWave').textContent = String(s.wave);
    this.q('#finalWaveLbl').textContent = s.waveLabel ?? 'Wave';
    const note = this.q('#finalNote');
    note.querySelector('span')!.textContent = s.note ?? '';
    note.classList.toggle('hidden', !s.note);
    this.over.classList.remove('hidden');
  }

  // ------------------------------------------------------------ chapter results

  /** The four things the chapter results must show together, plus the play time. */
  showResults(time: string): void {
    const c = this.chapter;
    const d = c.data;
    const all = c.diariesFound === CHAPTER1.diaryCount;
    const row = (ok: boolean, icon: string, title: string, sub: string) =>
      `<div class="o-card${ok ? ' lit' : ''}"><div class="o-top"><span class="o-ic">${icon}</span>` +
      `<div class="o-txt"><h4>${title}</h4><p class="o-note">${sub}</p></div>` +
      `<span class="o-badge ${ok ? 'done' : 'todo'}" aria-label="${ok ? 'done' : 'not yet'}">${ok ? '✓' : '—'}</span></div></div>`;
    this.q('#resultRows').innerHTML =
      row(d.completed, '📖', 'Chapter complete', `Wildbond Forest · ${time}`) +
      row(d.fireRouteUnlocked, '🔴', 'Route slot 1 lit', d.shardTaken ? 'The Fire Shard set a fine gold fire pattern around it' : 'The first of three slots burns red') +
      row(d.fireRouteUnlocked, '🔥', 'Fire route unlocked', 'Fireball (burst) and Burning Mark (damage over time)') +
      row(all, '📜', `Diary fragments ${c.diariesFound}/${CHAPTER1.diaryCount}`, all ? 'The page is whole — read it below' : 'Optional. The forest stays open to look for the rest');
    const diary = this.q('#resultDiary');
    // (no page while the diary's text is empty: taken out with the story's lines, 2026-12-19)
    diary.classList.toggle('hidden', !all || !DIARY);
    diary.textContent = all ? DIARY : '';
    this.results.classList.remove('hidden');
  }

  // ------------------------------------------------------------ collection

  /** An Everyday memory was found while playing: the album's note (src/game/everyday.ts). */
  announceMemory(d: EverydayDef): void {
    this.album.announce(d);
  }

  private openCollection(): void {
    this.album.open();
  }

  /** True while the album (or a memory re-watched from it), or a title-screen panel, is open: Esc closes it. */
  get overlayOpen(): boolean {
    return this.album.busy || this.album.isOpen || this.intro.panelOpen;
  }

  closeOverlay(): void {
    if (this.album.busy) return;
    if (this.album.isOpen) this.album.back();
    else this.intro.back();
  }

  // ------------------------------------------------------------ pointer-lock prompt

  showLockPrompt(refused: boolean): void {
    this.q('#lockMsg').textContent = refused
      ? 'The browser did not lock it that time: it briefly refuses right after Esc. Click anywhere to lock it and keep playing.'
      : 'The camera turns with the mouse. Click anywhere to capture it.';
    this.lock.classList.remove('hidden');
  }

  hideLockPrompt(): void {
    this.lock.classList.add('hidden');
  }

  get lockPromptVisible(): boolean {
    return !this.lock.classList.contains('hidden');
  }

  private q(sel: string): HTMLElement {
    const root = [this.pause, this.over, this.results, this.lock].find((r) => r.querySelector(sel));
    return root!.querySelector<HTMLElement>(sel)!;
  }
}

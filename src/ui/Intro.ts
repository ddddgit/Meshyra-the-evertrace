import type { Chapter1 } from '../game/Chapter1';
import { HEROINE, PATHS, PATH_CARDS, PATH_ORDER, PATH_ULTS, SKILL_ICONS, type HeroineKey, type PathId, type RouteId } from '../game/data';
import { endlessBest, onSettings, savedEndlessRoute, savedRoute, settings, updateSettings } from '../game/settings';

/**
 * The title screen, after the design in "Magic Meshy Intro.html": behind it a video (public/video/title.mp4: Meshy
 * on a flowered hillside looking out at snowy mountains under a sunset sky, since 2026-12-19; the one before, her on a
 * hill above a green valley, is in backups/title-video-2026-12-19/) that plays over and over and shifts a little with the
 * pointer, specks of light drifting up, the title at the top and the menu at the foot of the screen.
 * New Game, Continue, Endless, How to Play, Settings and Credits open as panels over it; Close, Back or Esc returns.
 *
 * Begin (New Game, after a route is picked), Chapter One (Continue) or Start Endless fades to the card. Its Enter
 * button starts the run (inside that click, so the game can take the mouse) and the card fades into it.
 */
export interface IntroCallbacks {
  /** New Game → Begin → Enter the Valley. A click. Erases chapter progress. */
  onBegin(route: RouteId): void;
  /** Continue → Chapter One → Enter the Valley. A click. Keeps chapter progress. */
  onContinue(): void;
  /** Endless → Start → Enter the Field. A click. An Endless run on this route. */
  onEndless(path: PathId): void;
  /** The letter, diary and memory found so far. */
  onCollection(): void;
  /** The card is up: get the forest ready now (it takes a few seconds the first time), while it is being read. */
  onPrepare(): void;
  onSound(): void;
  /** Settings → Heroine: play as this one from now on (remembered). */
  onHeroine(key: HeroineKey): void;
}

// (How to Play was taken off the menu, and its panel with it, on 2026-12-19)
type Panel = 'new' | 'continue' | 'endless' | 'settings' | 'credits';
type CardMode = 'begin' | 'continue' | 'endless';

/** What the card says for each way in. */
const CARD: Record<CardMode, { eyebrow: string; title: string; text: string; from: Panel }> = {
  begin: {
    eyebrow: 'Chapter One',
    title: 'The Rune Valley',
    text: "The sun is going down over the valley and the rune circle is still asleep. South gate behind you, Thornmaw's field to the north. Wake the runes at the center.",
    from: 'new',
  },
  continue: {
    eyebrow: 'Chapter One',
    title: 'The Rune Valley',
    text: "The sun is going down over the valley and the rune circle is still asleep. South gate behind you, Thornmaw's field to the north. Wake the runes at the center.",
    from: 'continue',
  },
  endless: {
    eyebrow: 'Endless',
    title: 'The Open Field',
    text: 'No story out here, only the clearing and whatever comes out of the trees. They start small and grow as she does: every level she gains, they gain one too. Learn, grow, and last.',
    from: 'endless',
  },
};

const ROUTES: { id: RouteId; name: string; text: string; style: string; color: string; rune: string }[] = [
  {
    id: 'fire',
    name: 'Fire',
    text: "Bursts and burning ground. Hits the hardest up close and leaves Thornmaw's vines smouldering.",
    style: 'Burst · Burn',
    color: '#ff8a3d',
    rune: 'M20,3 q9,12 9,21 a9,10 0 1 1 -18,0 q0,-5 4,-10 q1,4 4,5 q-2,-8 1,-16 Z',
  },
  {
    id: 'water',
    name: 'Water',
    text: 'The balanced path. Slows packs with cold currents and mends Meshyra between fights.',
    style: 'Control · Heal',
    color: '#6fd3e7',
    rune: 'M20,4 q11,14 11,22 a11,11 0 1 1 -22,0 q0,-8 11,-22 Z',
  },
  {
    id: 'electric',
    name: 'Electric',
    text: 'Fast hands, faster lightning. Bolts leap from monster to monster and reward quick feet.',
    style: 'Speed · Chain · Crit',
    color: '#ffd94d',
    rune: 'M23,2 L8,23 h8 L13,38 L30,15 h-9 Z',
  },
];
const ROUTE = Object.fromEntries(ROUTES.map((r) => [r.id, r])) as Record<RouteId, (typeof ROUTES)[number]>;

/** The chapter card, in seconds: the veil darkens, the card follows; Enter the Valley fades both out. */
export const TITLE_CARD = { veil: 0.95, fadeOut: 1.0 };
/** The loading page (the chapter card): seconds she takes to run the last of the bar once everything is loaded. (Its
 *  other timings, and the running picture, are in styles.css under `.cc-load`.) */
const LOADING = { finish: 0.6 };

/**
 * The title screen's moving picture (public/video/): Meshy on a flowered hillside before the mountains at sunset, the
 * camera still, the clouds and her robe moving; 10 s, 1280 × 720, played muted and over and over. Its last frame is not its first, so each pass dissolves into the next over `fade` seconds (the CSS
 * transition on `.tv` is the same length). `poster` is its first frame, shown until it plays and under Reduce motion.
 */
const TITLE_VIDEO = { src: './video/title.mp4', poster: './video/title-poster.jpg', fade: 1.2 };

export class Intro {
  readonly el: HTMLElement;
  private readonly veil: HTMLElement;
  private readonly card: HTMLElement;
  private readonly menuBtns: HTMLButtonElement[];
  private readonly motion: SceneMotion;
  private panel: Panel | null = null;
  private opener: HTMLElement | null = null;
  private route: RouteId | null;
  /** The route picked under Endless (remembered apart from New Game's). */
  /** The element picked on the Endless page (one of the five routes, PATHS). */
  private endlessPath: PathId | null = null;
  private loading = true;
  private cardMode: CardMode | null = null;
  private leaving = false;
  private cardTimer = 0;
  private toastTimer = 0;
  private sel = 0;

  constructor(root: HTMLElement, private readonly chapter: Chapter1, private readonly cb: IntroCallbacks) {
    this.el = document.createElement('section');
    this.el.id = 'intro';
    this.el.setAttribute('aria-label', 'Meshyra: The Evertrace title screen');
    this.el.innerHTML = `${scene()}${ui()}${panels()}<div class="im-toast" role="status"></div>`;
    this.veil = document.createElement('div');
    this.veil.id = 'introVeil';
    this.card = document.createElement('div');
    this.card.id = 'chapterCard';
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-modal', 'true');
    this.card.setAttribute('aria-labelledby', 'ccTitle');
    this.card.innerHTML = `
      <div class="ch-eyebrow" id="ccEyebrow"></div>
      <div class="o-title"><i></i><h2 id="ccTitle"></h2><i></i></div>
      <div class="o-divider"><i></i><b></b><i></i></div>
      <p id="ccText"></p>
      <div class="cc-load" id="ccLoad" data-stage="0" role="progressbar" aria-label="Loading" aria-valuetext="Loading">
        <div class="cc-runner"><div class="cc-run"><img class="cc-run-strip" id="ccRunStrip" alt="" draggable="false" decoding="sync"></div></div>
        <div class="cc-track"><div class="cc-fill"></div></div>
      </div>
      <div class="cc-status" id="ccStatus" aria-live="polite">Loading</div>`;
    // (no buttons: the run begins by itself once she reaches the end of the bar; Esc goes back to the menu)
    this.card.tabIndex = -1;
    root.append(this.el, this.veil, this.card);
    // Her running picture is fetched and decoded now, on the title screen, so it is there the moment the loading page
    // opens. (It used to be asked for only as the page opened, two frames before the forest's build held the page
    // for seconds: it could not be drawn until the build was over, and she appeared only as loading finished.)
    const strip = this.q<HTMLImageElement>('#ccRunStrip');
    strip.src = './assets/ui/meshy-run.webp';
    this.runReady = strip.decode().catch(() => undefined);
    this.motion = new SceneMotion(this.el);

    // ---- the menu: hover, focus or ↑ ↓ choose; click or Enter opens
    this.menuBtns = [...this.el.querySelectorAll<HTMLButtonElement>('.menu-btn')];
    this.menuBtns.forEach((b, i) => {
      b.addEventListener('mouseenter', () => this.select(i));
      b.addEventListener('focus', () => this.select(i));
      b.addEventListener('click', () => {
        // New Game and Continue both open the world map: what its button does is the difference
        const to = b.dataset.open as Panel;
        if (to === 'new' || to === 'continue') this.openMap(to, b);
        else this.open(to, b);
      });
    });
    this.select(0);
    window.addEventListener('keydown', (e) => {
      if (this.el.hidden || this.panel || this.cardMode || this.leaving) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      // (from the button that has the focus, else from the one chosen by hover)
      const at = this.menuBtns.indexOf(document.activeElement as HTMLButtonElement);
      this.focusMenu((at >= 0 ? at : this.sel) + (e.key === 'ArrowDown' ? 1 : -1));
    });

    // ---- panels close from ✕ Close, Back, a click outside, or Esc (Game → Menus → back())
    this.el.querySelectorAll<HTMLButtonElement>('[data-close]').forEach((b) => b.addEventListener('click', () => this.closePanel()));
    this.el.querySelectorAll<HTMLElement>('.panel-wrap').forEach((w) =>
      w.addEventListener('click', (e) => {
        if (e.target === w) this.closePanel();
      }),
    );

    // ---- New Game: pick a route, then Begin
    const saved = savedRoute();
    this.route = saved && saved in ROUTE ? (saved as RouteId) : null;
    this.el.querySelectorAll<HTMLButtonElement>('[data-panel="new"] .route-card').forEach((c) =>
      c.addEventListener('click', () => {
        this.route = c.dataset.route as RouteId;
        this.cb.onSound();
        this.refreshBegin();
      }),
    );
    this.q('#ipBegin').addEventListener('click', () => {
      if (this.route) this.openCard('begin');
    });

    // ---- Endless: the five elements on one page; a click on one starts the run with it
    const savedEndless = savedEndlessRoute();
    this.endlessPath = savedEndless && savedEndless in PATHS ? (savedEndless as PathId) : null;
    this.el.querySelectorAll<HTMLButtonElement>('[data-panel="endless"] .el-card').forEach((c) =>
      c.addEventListener('click', () => {
        this.endlessPath = c.dataset.path as PathId;
        this.refreshEndless();
        this.openCard('endless');
      }),
    );

    // ---- Continue: Chapter One (a route first, if none was ever picked)
    // (New Game from the map begins the chapter afresh; Continue picks it up. Her route is chosen in the valley now,
    //  at the courtyard altar: the menu's own route, kept for the card's line, is the last one picked or the first.)
    const continueChapter1 = () => {
      this.route ??= ROUTES[0].id;
      this.openCard(this.mapMode === 'new' ? 'begin' : 'continue');
    };
    this.q('#ipChapter1').addEventListener('click', continueChapter1);
    // (the Continue button on the map itself, where the painting says PLAYABLE under Chapter 1)
    this.q('#wmContinue').addEventListener('click', (e) => {
      e.stopPropagation();
      continueChapter1();
    });
    this.q('#ipCollection').addEventListener('click', () => this.cb.onCollection());
    this.bindWorldMap();

    // ---- the chapter card

    // ---- Settings: every control acts at once and is remembered
    const vol = this.q<HTMLInputElement>('#ipVolume');
    vol.addEventListener('input', () => updateSettings({ volume: Number(vol.value) }));
    vol.addEventListener('change', () => this.cb.onSound());
    for (const key of SWITCHES) {
      const box = this.q<HTMLInputElement>(`#ip-${key}`);
      box.addEventListener('change', () => {
        updateSettings({ [key]: box.checked });
        if (key === 'fullscreen') setFullScreen(box.checked);
        if (key !== 'music') this.cb.onSound();
      });
    }
    onSettings(() => this.refreshSettings());
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('.hero-pick button')) {
      b.addEventListener('click', () => {
        this.cb.onSound();
        this.cb.onHeroine(b.dataset.heroine as HeroineKey);
      });
    }

    this.refreshBegin();
    this.refreshSettings();
    this.refreshChapters();
    this.motion.start();
  }

  // ------------------------------------------------------------ menu and panels

  private select(i: number): void {
    this.sel = (i + this.menuBtns.length) % this.menuBtns.length;
    this.menuBtns.forEach((b, j) => b.classList.toggle('selected', j === this.sel));
  }

  private focusMenu(i: number): void {
    this.select(i);
    this.menuBtns[this.sel].focus();
  }

  /** What the world map was opened for: its button reads New Game or Continue, and does that. */
  private mapMode: 'new' | 'continue' = 'continue';

  private openMap(mode: 'new' | 'continue', from: HTMLElement): void {
    this.mapMode = mode;
    this.open('continue', from);
    if (mode === 'continue' && !this.chapter.started) this.toast('Nothing saved yet: Continue starts the chapter from its beginning.');
  }

  /** The map's button, the Chapter 1 card's button and the map's title, for New Game or for Continue. */
  private refreshMapMode(): void {
    const fresh = this.mapMode === 'new';
    const label = fresh ? 'New Game' : 'Continue';
    this.q('#wmContinue').textContent = label;
    this.q('#ipChapter1').textContent = label;
    this.q('#ip-continue-title').textContent = label;
    if (fresh) this.q('#ipProgress').hidden = true;
    // (a new game writes over the chapter's saved progress: said on its card when there is any)
    this.q('#wmNewNote').hidden = !(fresh && this.chapter.started);
    this.q('#ipCollection').hidden = fresh || !this.chapter.started;
  }

  private open(panel: Panel, from: HTMLElement): void {
    this.cb.onSound();
    this.closePanel(false);
    this.panel = panel;
    this.opener = from;
    if (panel === 'continue') {
      this.refreshChapters();
      this.refreshMapMode();
      this.chooseChapter(0);
    }
    if (panel === 'new') this.refreshBegin();
    if (panel === 'endless') this.refreshEndless();
    if (panel === 'settings') this.refreshSettings();
    const wrap = this.q(`.panel-wrap[data-panel="${panel}"]`);
    wrap.classList.add('open');
    wrap.querySelector<HTMLElement>('button, input')?.focus();
  }

  private closePanel(refocus = true): void {
    if (!this.panel) return;
    this.el.querySelectorAll('.panel-wrap.open').forEach((w) => w.classList.remove('open'));
    this.panel = null;
    if (!refocus || !this.opener) return;
    const i = this.menuBtns.indexOf(this.opener as HTMLButtonElement);
    if (i >= 0) this.focusMenu(i);
    else this.opener.focus();
  }

  /** Esc: the chapter card back to the menu, or the open panel closed. */
  back(): void {
    if (this.cardMode) this.closeCard();
    else this.closePanel();
  }

  /** A panel or the chapter card is up (Esc belongs to it). */
  get panelOpen(): boolean {
    return (this.panel !== null && !this.el.hidden) || this.cardMode !== null;
  }

  private toast(message: string): void {
    const t = this.q('.im-toast');
    t.textContent = message;
    t.classList.add('on');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('on'), 2400);
  }

  // ------------------------------------------------------------ New Game → Begin, Continue → the chapter card

  private refreshBegin(): void {
    this.el.querySelectorAll<HTMLButtonElement>('[data-panel="new"] .route-card').forEach((c) =>
      c.setAttribute('aria-pressed', String(c.dataset.route === this.route)),
    );
    const begin = this.q<HTMLButtonElement>('#ipBegin');
    begin.disabled = !this.route;
    begin.textContent = this.route ? `Begin Chapter One — ${ROUTE[this.route].name}` : 'Begin Chapter One';
    this.q('#ipNewNote').hidden = !this.chapter.started;
  }

  private refreshEndless(): void {
    // (the one played last is marked)
    this.el.querySelectorAll<HTMLButtonElement>('[data-panel="endless"] .el-card').forEach((c) =>
      c.classList.toggle('last', c.dataset.path === this.endlessPath),
    );
    const best = endlessBest();
    this.q('#ipEndlessBest').textContent = best
      ? `Best run: ${clock(best.seconds)}. Meshyra reached Lv ${best.level}, the monsters Lv ${best.monsterLevel}, ${best.kills} defeated.`
      : 'No run yet. The first one sets the mark.';
  }

  private openCard(mode: CardMode): void {
    const route = mode === 'endless' ? this.endlessPath : this.route;
    if (!route || this.cardMode || this.leaving) return;
    this.cb.onSound();
    this.closePanel(false);
    this.cardMode = mode;
    const c = CARD[mode];
    this.q('#ccEyebrow').textContent = c.eyebrow;
    this.q('#ccTitle').textContent = c.title;
    this.q('#ccText').textContent = c.text;
    // (the "Route — Water" line under the title was taken off, 2026-12-20)
    this.refreshCard();
    this.veil.classList.add('on');
    window.clearTimeout(this.cardTimer);
    this.prepared = false;
    this.loadStage(0);
    this.cardTimer = window.setTimeout(() => {
      this.card.classList.add('open');
      // (the focus leaves the menu button that opened it, so Enter or Space cannot press that again)
      this.card.focus({ preventScroll: true });
      // she sets off along the bar at once (drawn by the compositor, so she keeps running while the forest is built)
      void this.card.offsetWidth;
      this.loadStage(1);
      // once the card has been drawn with her on it (her picture decoded, then two frames on; not waited for longer
      // than a second and a half), the forest is built behind it: a few seconds, all at once
      const mode = this.cardMode;
      void Promise.race([this.runReady, new Promise<void>((done) => window.setTimeout(done, 1500))]).then(() =>
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (!this.cardMode || this.cardMode !== mode) return;
          this.cb.onPrepare();
          this.prepared = true;
          this.loadCheck();
        })),
      );
    }, calm() ? 60 : TITLE_CARD.veil * 1000);
  }

  private refreshCard(): void {
    this.loadCheck();
  }

  /** Her running picture has been decoded (or cannot be: the loading page goes on without it). */
  private runReady: Promise<void> = Promise.resolve();
  /** The forest has been built behind the loading page (her models may still be on their way: `loading`). */
  private prepared = false;
  private loadTimer = 0;

  /**
   * How far along the loading bar she runs (CSS, `data-stage` on #ccLoad): 0 at the start; 1 while the forest is
   * built (she runs most of the way, slowing); 2 the forest built but her models still loading (she creeps on); 3 all
   * loaded (she runs to the end, and the run begins). Nothing here measures progress: building the forest is one long
   * step that cannot report how far it has got.
   */
  private loadStage(stage: 0 | 1 | 2 | 3): void {
    const bar = this.q('#ccLoad');
    bar.dataset.stage = String(stage);
    const ready = stage === 3;
    bar.setAttribute('aria-valuetext', ready ? 'Ready' : 'Loading');
    this.q('#ccStatus').textContent = ready ? 'Ready' : 'Loading';
    if (stage < 3) window.clearTimeout(this.loadTimer);
  }

  /** Is everything loaded? Then she runs to the end of the bar, and the run begins. */
  private loadCheck(): void {
    if (!this.cardMode || !this.prepared) return;
    const stage = Number(this.q('#ccLoad').dataset.stage);
    if (stage >= 3) return;
    if (this.loading) {
      this.loadStage(2);
      return;
    }
    this.loadStage(3);
    this.loadTimer = window.setTimeout(() => {
      // The run starts by itself as she reaches the end. (While the click that brought her here still counts as the
      // player's, about five seconds, the browser gives the game the mouse at once; after that the game asks for one
      // click to take it: Game's click-to-lock prompt.)
      if (this.cardMode) this.enter();
    }, calm() ? 80 : LOADING.finish * 1000);
  }

  /** Into the Valley (or the Field), once loading is done: the run starts, and the card fades into it. */
  private enter(): void {
    if (!this.cardMode || this.loading || !this.prepared || this.leaving) return;
    window.clearTimeout(this.loadTimer);
    const mode = this.cardMode;
    const route = mode === 'endless' ? this.endlessPath : this.route;
    if (!route) return;
    this.cardMode = null;
    this.leaving = true;
    // (the game hides the title screen as the run starts: Game.startRun → Menus.hideAll → hide())
    if (mode === 'begin') this.cb.onBegin(route as RouteId);
    else if (mode === 'endless') this.cb.onEndless(route as PathId);
    else this.cb.onContinue();
    this.card.classList.add('out');
    this.veil.classList.remove('on');
    window.setTimeout(() => {
      this.card.classList.remove('open', 'out');
      this.leaving = false;
    }, calm() ? 60 : TITLE_CARD.fadeOut * 1000);
  }

  /** ← Back to Menu (or Esc) from the card. */
  private closeCard(): void {
    if (!this.cardMode) return;
    const mode = this.cardMode;
    this.cardMode = null;
    window.clearTimeout(this.cardTimer);
    window.clearTimeout(this.loadTimer);
    this.card.classList.remove('open');
    this.veil.classList.remove('on');
    this.focusMenu(this.menuBtns.findIndex((b) => b.dataset.open === CARD[mode].from));
  }

  // ------------------------------------------------------------ Continue

  /** Which country each point of the map is (1, 2, 3; 0 outside the frame), read once from regions.png. */
  private mapRegions: { w: number; h: number; px: Uint8ClampedArray } | null = null;

  /**
   * The world map: the country under the pointer lights (CSS does the lighting, from `data-hover` on the map), and a
   * click chooses its chapter, whose card then shows beside the map.
   */
  private bindWorldMap(): void {
    const map = this.q('#wmMap');
    for (const c of WORLD_MAP) {
      for (const [cls, box] of [['.wm-node', c.node], ['.wm-name', c.name_], ['.wm-hit', [c.node[0], (c.node[1] + c.name_[1]) / 2, Math.max(c.node[2], c.name_[2]), c.name_[1] - c.node[1] + c.node[3] / 2 + c.name_[3] / 2 + c.node[3] / 2]]] as const) {
        const el = map.querySelector<HTMLElement>(`${cls}[data-ch="${c.n}"]`)!;
        el.style.left = `${(box[0] - box[2] / 2) * 100}%`;
        el.style.top = `${(box[1] - box[3] / 2) * 100}%`;
        el.style.width = `${box[2] * 100}%`;
        el.style.height = `${box[3] * 100}%`;
      }
      map.querySelectorAll<HTMLElement>(`[data-ch="${c.n}"]`).forEach((el) => el.style.setProperty('--c', c.color));
    }
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = img.naturalWidth;
      cv.height = img.naturalHeight;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      this.mapRegions = { w: cv.width, h: cv.height, px: ctx.getImageData(0, 0, cv.width, cv.height).data };
    };
    img.src = './assets/ui/regions.png';
    const at = (e: MouseEvent): number => {
      const hit = (e.target as HTMLElement).closest<HTMLElement>('.wm-hit');
      if (hit) return Number(hit.dataset.ch);
      const R = this.mapRegions;
      if (!R) return 0;
      const b = map.getBoundingClientRect();
      const x = Math.floor(((e.clientX - b.left) / b.width) * R.w);
      const y = Math.floor(((e.clientY - b.top) / b.height) * R.h);
      if (x < 0 || y < 0 || x >= R.w || y >= R.h) return 0;
      const i = (y * R.w + x) * 4;
      return R.px[i] > 127 ? 1 : R.px[i + 1] > 127 ? 2 : R.px[i + 2] > 127 ? 3 : 0;
    };
    const hover = (n: number) => {
      if (n) map.dataset.hover = String(n);
      else delete map.dataset.hover;
    };
    map.addEventListener('mousemove', (e) => hover(at(e)));
    map.addEventListener('mouseleave', () => hover(0));
    map.addEventListener('click', (e) => {
      const n = at(e);
      if (n) this.chooseChapter(n);
    });
    map.querySelectorAll<HTMLButtonElement>('.wm-hit').forEach((b) => {
      b.addEventListener('focus', () => hover(Number(b.dataset.ch)));
      b.addEventListener('blur', () => hover(0));
    });
  }

  /** The chapter chosen on the map (0: none): its mark stays ringed, and its card shows beside the map. */
  private chooseChapter(n: number): void {
    const map = this.q('#wmMap');
    if (n) map.dataset.sel = String(n);
    else delete map.dataset.sel;
    this.q('#wmHint').hidden = n > 0;
    this.el.querySelectorAll<HTMLElement>('.wm-card').forEach((c) => (c.hidden = Number(c.dataset.ch) !== n));
  }

  private refreshChapters(): void {
    const c = this.chapter;
    const d = c.data;
    const clues = [d.clues.fire, d.clues.water, d.clues.electric].filter(Boolean).length;
    const circle = d.runeState === 'Solved' ? 'open' : c.allClues ? 'awake' : 'still asleep';
    const progress = this.q('#ipProgress');
    progress.hidden = !c.started;
    progress.textContent = d.completed
      ? 'Complete. Thornmaw is at rest.'
      : `${clues} of 3 clues found. The rune circle is ${circle}.`;
    this.q('#ipCollection').hidden = !c.started;
  }

  // ------------------------------------------------------------ Settings

  private refreshSettings(): void {
    const vol = this.q<HTMLInputElement>('#ipVolume');
    if (Number(vol.value) !== settings.volume) vol.value = String(settings.volume);
    this.q('#ipVolumeOut').textContent = `${settings.volume}%`;
    for (const key of SWITCHES) this.q<HTMLInputElement>(`#ip-${key}`).checked = settings[key];
  }

  // ------------------------------------------------------------ shown / hidden

  setLoading(loading: boolean): void {
    this.loading = loading;
    this.refreshCard();
  }

  /** Settings → Heroine: which one is playing, and which (if any) is still loading. */
  setHeroine(active: HeroineKey, loading: HeroineKey | null = null): void {
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('.hero-pick button')) {
      b.setAttribute('aria-pressed', String(b.dataset.heroine === active));
      b.setAttribute('aria-busy', String(b.dataset.heroine === loading));
    }
  }

  show(): void {
    this.el.hidden = false;
    this.closePanel(false);
    if (!this.leaving) {
      this.cardMode = null;
      this.card.classList.remove('open', 'out');
      this.veil.classList.remove('on');
    }
    this.refreshBegin();
    this.refreshChapters();
    this.select(0);
    this.motion.start();
  }

  /** Hidden by the game when play starts (the chapter card, outside the title screen, fades on by itself). */
  hide(): void {
    this.el.hidden = true;
    this.closePanel(false);
    this.motion.stop();
  }

  get visible(): boolean {
    return !this.el.hidden;
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    return (this.el.querySelector<T>(sel) ?? this.card.querySelector<T>(sel))!;
  }
}

const SWITCHES = ['music', 'sfx', 'fullscreen', 'embers', 'calm'] as const;

/** Seconds as m:ss (or h:mm:ss). */
function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Reduce motion (the setting, which starts on when the system asks for less motion). */
function calm(): boolean {
  return settings.calm;
}

/** Full screen now (a click), or back to the window. */
function setFullScreen(on: boolean): void {
  try {
    if (on && !document.fullscreenElement) void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
    else if (!on && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  } catch {
    // not allowed here (an embedded frame): the setting still decides what the game asks for
  }
}

// ================================================================ the valley moving: the video and the embers

interface Ember {
  x: number;
  y: number;
  r: number;
  s: number;
  drift: number;
  a: number;
}

/**
 * While the title screen is up: the video plays (each pass dissolving into the next) and specks of light drift up
 * (Drifting motes). Reduce motion holds it all still. (The picture followed the pointer a little, Parallax, until
 * 2026-12-19: that needed it drawn 7% larger than the screen to have room to move, and it is now shown at its own
 * size, asked: "use original video ratio... do not zoom in".)
 */
class SceneMotion {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly embers: Ember[] = [];
  /** The two copies of the title video, which of them is showing, and whether one is dissolving into the other. */
  private readonly videos: HTMLVideoElement[];
  private front = 0;
  private fading = false;
  private raf = 0;
  private last = 0;

  constructor(root: HTMLElement) {
    this.canvas = root.querySelector<HTMLCanvasElement>('.im-embers')!;
    this.ctx = this.canvas.getContext('2d');
    this.videos = [...root.querySelectorAll<HTMLVideoElement>('video.tv')];
    window.addEventListener('resize', () => this.size());
  }

  start(): void {
    if (this.raf) return;
    this.size();
    if (!this.embers.length) {
      for (let i = 0; i < 42; i++) {
        const p = this.spawn();
        p.y = Math.random() * this.canvas.height;
        this.embers.push(p);
      }
    }
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    // (the game is on: the title video stops decoding)
    for (const v of this.videos) v.pause();
  }

  /** Each frame: keep the video playing, and near the end of a pass dissolve into the other copy from its start. */
  private loopVideo(): void {
    const [a, b] = [this.videos[this.front], this.videos[1 - this.front]];
    if (!a || !b) return;
    if (settings.calm) {
      // Reduce motion: the picture holds still where it is
      a.pause();
      b.pause();
      return;
    }
    if (a.paused && !this.fading) void a.play().catch(() => undefined);
    const d = a.duration;
    if (this.fading || !isFinite(d) || d <= 0 || a.currentTime < d - TITLE_VIDEO.fade) return;
    this.fading = true;
    b.currentTime = 0;
    void b.play().catch(() => undefined);
    // the CSS transition on .tv's opacity is the dissolve
    b.classList.add('on');
    a.classList.remove('on');
    window.setTimeout(() => {
      a.pause();
      this.front = 1 - this.front;
      this.fading = false;
    }, TITLE_VIDEO.fade * 1000);
  }

  private size(): void {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  private spawn(): Ember {
    return {
      x: Math.random() * this.canvas.width,
      y: this.canvas.height * (0.55 + Math.random() * 0.45),
      r: 0.8 + Math.random() * 1.9,
      s: 0.25 + Math.random() * 0.7,
      drift: Math.random() * Math.PI * 2,
      a: 0.25 + Math.random() * 0.55,
    };
  }

  private readonly tick = (now: number): void => {
    // (the design's steps are per 60 Hz frame; k keeps the pace the same on faster screens)
    const k = Math.min(3, (now - this.last) / (1000 / 60));
    this.last = now;
    const still = settings.calm;
    this.loopVideo();
    const ctx = this.ctx;
    if (ctx) {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      if (settings.embers && !still) {
        for (const p of this.embers) {
          p.y -= p.s * k;
          p.drift += 0.012 * k;
          p.x += Math.sin(p.drift) * 0.35 * k;
          if (p.y < this.canvas.height * 0.3) Object.assign(p, this.spawn());
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          // specks of sunlit pollen over the meadow (they were sunset embers, orange, on the old painted valley)
          ctx.fillStyle = `rgba(255, 248, 222, ${p.a * 0.75})`;
          ctx.fill();
        }
      }
    }
    this.raf = requestAnimationFrame(this.tick);
  };
}

// ================================================================ markup

function scene(): string {
  // Two copies of the video: the clip does not end where it starts, so each pass dissolves into the next (SceneMotion).
  return `
  <div class="scene" aria-hidden="true">
    <div class="layer title-video">
      <video class="tv on" muted playsinline preload="auto" poster="${TITLE_VIDEO.poster}" src="${TITLE_VIDEO.src}"></video>
      <video class="tv" muted playsinline preload="auto" src="${TITLE_VIDEO.src}"></video>
    </div>
    <canvas class="im-embers"></canvas>
    <div class="vignette"></div>
  </div>`;
}

function ui(): string {
  const item = (open: Panel, label: string, primary = false) =>
    `<button class="menu-btn${primary ? ' primary' : ''}" data-open="${open}"><span class="chev" aria-hidden="true">▸</span>${label}</button>`;
  return `
  <div class="ui">
    <div class="title-block">
      <!-- (the logo since 2026-12-19: silver MESHYRA under a silver tree, THE EVERTRACE in #a83c0e, cut out of its
           dark backdrop by tools/ui/title_logo.py; the logos before it that day, the rune mark, the lettered MAGIC
           MESHY and the "Chapter One · The Rune Valley" line are in backups/title-2026-12-19/) -->
      <h1 class="game-title"><img class="title-logo" src="./assets/ui/title-meshyra.webp" alt="Meshyra: The Evertrace" width="2036" height="957" draggable="false"></h1>
    </div>
    <div class="spacer"></div>
    <nav class="menu" aria-label="Main menu">
      ${item('new', 'New Game', true)}
      ${item('continue', 'Continue')}
      ${item('endless', 'Endless')}
      ${item('settings', 'Settings')}
      ${item('credits', 'Credits')}
    </nav>
    <div class="footer-bar">
      <span>Chapter 1 build · v1.0</span>
    </div>
  </div>`;
}

/**
 * The Continue menu's world map (public/assets/ui/world-map.webp, painted west to east: the green valley, the lava
 * wastes, the ice; its masks are made by tools/ui/world_map_masks.py). Each chapter's country lights under the
 * pointer in its own colour. `node` and `name` are where the painting has the chapter's mark and its name: centre x,
 * centre y, width, height, as shares of the picture. (Moved 2026-12-19 for the new painting; the one before ran south
 * to north with a dashed path, and is in backups/world-map-2026-12-17/.)
 */
const WORLD_MAP = [
  { n: 1, name: 'The Rune Valley', state: 'Playable', text: 'Solve the Fire → Water → Electric rune circle, then face Thornmaw in the north field.', color: '#ffcf6a', node: [0.2336, 0.6236, 0.0523, 0.0931], name_: [0.2332, 0.69, 0.12, 0.054] },
  { n: 2, name: 'The Ember Wastes', state: 'Locked', text: "The road past Thornmaw's field. Not built yet.", color: '#ff5a2a', node: [0.5, 0.4375, 0.0414, 0.0736], name_: [0.5027, 0.5139, 0.1, 0.028] },
  { n: 3, name: 'The Frozen Crown', state: 'Locked', text: 'Unwritten.', color: '#8fd0ff', node: [0.8395, 0.4375, 0.0414, 0.0736], name_: [0.8414, 0.5174, 0.104, 0.03] },
] as const;
/** Where the painting says PLAYABLE under Chapter 1: the Continue button lies over it (centre x, y, width, height). */
const WORLD_MAP_GO = [0.2328, 0.7479, 0.0672, 0.0278];

function panel(name: Panel, title: string, body: string, actions = ''): string {
  return `
  <div class="panel-wrap" data-panel="${name}" role="dialog" aria-modal="true" aria-labelledby="ip-${name}-title">
    <div class="ip${name === 'credits' ? ' ip-credits' : name === 'continue' ? ' ip-map' : name === 'endless' ? ' ip-wide' : ''}">
      <div class="ip-head">
        <h2 id="ip-${name}-title">${title}</h2>
        <button class="close-btn" data-close>✕ Close</button>
      </div>
      ${body}
      <div class="panel-actions">${actions}<button class="ghost-btn" data-close>Back</button></div>
    </div>
  </div>`;
}

function setting(id: string, label: string, desc: string, control: string): string {
  return `<div class="setting-row"><label for="${id}">${label}<span class="s-desc">${desc}</span></label>${control}</div>`;
}

function toggle(key: (typeof SWITCHES)[number], label: string, desc: string): string {
  return setting(`ip-${key}`, label, desc, `<span class="sw"><input type="checkbox" id="ip-${key}"><span class="sw-track"></span></span>`);
}

function panels(): string {
  const routes = () => ROUTES.map(
    (r) => `
      <button class="route-card" data-route="${r.id}" aria-pressed="false" style="--rc:${r.color}">
        <svg class="rune" viewBox="0 0 40 40" aria-hidden="true"><path d="${r.rune}" fill="${r.color}"/></svg>
        <h3>${r.name}</h3>
        <p>${r.text}</p>
        <span class="style">${r.style}</span>
      </button>`,
  ).join('');

  /** A skill's picture (SKILL_ICONS, public/icons/), as the in-game route card shows it. */
  const icon = (key: string) => (SKILL_ICONS[key] ? `<img src="${import.meta.env.BASE_URL}${SKILL_ICONS[key]}.jpg" alt="" draggable="false">` : '');
  /**
   * The five elements (Chapter 1's routes, PATHS), each on a card that says what the in-game route card says: what it
   * is about, the skill it starts her with, the skills it teaches and its Ultimate. A click on one starts Endless.
   */
  const elements = () =>
    PATH_ORDER.map((id) => {
      const r = PATHS[id];
      const cards = PATH_CARDS[id];
      const ult = PATH_ULTS[id];
      return `
      <button class="el-card" data-path="${id}" style="--c:${r.color}" aria-label="Start Endless with ${r.name}: ${r.intro}">
        <span class="el-top"><span class="el-flame">${icon(`hand:${id}`)}</span><span><span class="el-tag">Route</span><h3>${r.name}</h3></span></span>
        <p class="el-intro">${r.intro}</p>
        <span class="el-row"><span class="el-ic">${icon(r.starter.element)}</span><span><span class="el-tag">Starts with</span><b>${r.starter.name}</b></span></span>
        <span class="el-learn"><span class="el-tag">Learns as she levels</span><span class="el-icons">${cards.map((c) => `<span class="el-ic small" title="${c.name}">${icon(c.id)}</span>`).join('')}</span></span>
        <span class="el-row"><span class="el-ic">${icon(ult.id)}</span><span><span class="el-tag">Ultimate · R</span><b>${ult.name}</b></span></span>
        <span class="el-go">Start Endless</span>
      </button>`;
    }).join('');

  return [
    panel(
      'new',
      'Choose Your Route',
      `<p class="ip-sub">Every run, Meshyra walks one route and levels it on its own. Pick the magic she carries into the valley — you can walk the other routes on your next run.</p>
      <div class="route-grid" role="group" aria-label="Magic route">${routes()}</div>
      <p class="ip-sub ip-note" id="ipNewNote" hidden>Beginning replaces the Chapter One progress saved in this browser.</p>`,
      `<button class="cta" id="ipBegin" disabled>Begin Chapter One</button>`,
    ),
    panel(
      'endless',
      'Endless',
      `<p class="ip-sub">Monsters without end. They start small, Gloom Slimes and Mossback Guardians, and level up as Meshyra does: every level she gains, they gain one too, and new kinds join the hunt. Choose her element: a click starts the run with it.</p>
      <div class="el-grid" role="group" aria-label="Element for Endless">${elements()}</div>
      <p class="ip-sub ip-note" id="ipEndlessBest"></p>`,
    ),
    panel(
      'continue',
      'Continue',
      `<p class="ip-sub">Pick up where the valley left you. Choose a chapter on the map.</p>
      <div class="wm">
        <div class="wm-map" id="wmMap">
          <img class="wm-base" src="./assets/ui/world-map.webp" alt="A painted map, west to east: a green valley with a lake and a village, lava wastes with a dark fortress and a burning bridge, and a crown of ice spires, each with its chapter mark." draggable="false">
          ${WORLD_MAP.map((c) => `<div class="wm-lit" data-ch="${c.n}"><div></div></div><div class="wm-name" data-ch="${c.n}"></div><div class="wm-node" data-ch="${c.n}"></div>`).join('')}
          ${WORLD_MAP.map((c) => `<button class="wm-hit" data-ch="${c.n}" aria-label="Chapter ${c.n}: ${c.name}. ${c.state}."></button>`).join('')}
          <button class="wm-go" id="wmContinue" style="left:${(WORLD_MAP_GO[0] - WORLD_MAP_GO[2] / 2) * 100}%;top:${(WORLD_MAP_GO[1] - WORLD_MAP_GO[3] / 2) * 100}%;width:${WORLD_MAP_GO[2] * 100}%;height:${WORLD_MAP_GO[3] * 100}%">Continue</button>
        </div>
        <div class="wm-side" aria-live="polite">
          <p class="wm-hint" id="wmHint">Hover a country to light it. Click a chapter to choose it.</p>
          ${WORLD_MAP.map(
            (c) => `<div class="chapter-row wm-card${c.n === 1 ? '' : ' is-locked'}" data-ch="${c.n}" hidden>
            <span class="wm-card-head"><span class="ch-num">${c.n}</span><span class="state">${c.state}</span></span>
            <h3>${c.name}</h3><p>${c.text}</p>
            ${c.n === 1 ? '<p class="ch-progress" id="ipProgress" hidden></p><p class="ch-progress" id="wmNewNote" hidden>Beginning replaces the Chapter One progress saved in this browser.</p><button class="cta" id="ipChapter1">Continue</button>' : ''}
          </div>`,
          ).join('')}
        </div>
      </div>`,
      `<button class="ghost-btn" id="ipCollection" hidden>The Evertrace Album</button>`,
    ),
    panel(
      'settings',
      'Settings',
      `<p class="ip-sub">These take effect right away and are remembered in this browser.</p>
      ${HEROINE.choices.length > 1 ? `<div class="setting-row">
        <span class="s-label" id="ipHeroineLbl">Heroine<span class="s-desc">Who you play as, in every mode. You can also switch on the pause screen.</span></span>
        <span class="hero-pick" role="group" aria-labelledby="ipHeroineLbl">${HEROINE.choices
          .map((c) => `<button type="button" data-heroine="${c.key}" aria-pressed="false" title="${c.name}: ${c.look}">${c.name}</button>`)
          .join('')}</span>
      </div>` : ''}
      ${setting(
        'ipVolume',
        'Volume',
        'Everything the game plays.',
        `<span class="vol"><input type="range" id="ipVolume" min="0" max="100" step="1"><span class="vol-val" id="ipVolumeOut">70%</span></span>`,
      )}
      ${toggle('music', 'Music', 'The theme on this screen.')}
      ${toggle('sfx', 'Sound effects', 'Spells, monsters and the menu.')}
      ${toggle('fullscreen', 'Full screen', 'Play full screen. Esc leaves it until your next click.')}
      ${toggle('embers', 'Drifting motes', 'Specks of light drifting over the meadow.')}
      ${toggle('calm', 'Reduce motion', 'Holds the picture still and stops the motes.')}`,
    ),
    panel(
      'credits',
      'Credits',
      `<span class="role">Game</span>
      <p>Meshyra: The Evertrace</p>
      <span class="role">A game by</span>
      <p>Leah — design, world, and the long list of notes that became the valley.</p>
      <span class="role">3D models</span>
      <p>Every 3D model in the game — Meshyra, the elder, every monster, Thornmaw, the manor and the treasures along the way — was made with Meshy AI, the leading AI 3D generation tool.</p>
      <span class="role">Protagonist</span>
      <p>Meshyra. Modelled in Meshy AI and dressed for the valley, bare hands — she has never needed a staff.</p>`,
    ),
  ].join('');
}

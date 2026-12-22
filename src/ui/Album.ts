/**
 * The Evertrace Album (2026-12-20, "rework entire album, follow this file: .../3dpage/StarAlbum/index.html"): the
 * user's Star Album design, in English. A night sky (the design's gradients, and its 1,550 faint stars drawn the same
 * way) and the Starflow tree across it (public/assets/album/tree.mp4: the user's animation as a video,
 * tools/album/star_album.py). Hanging from its branches on gold threads, a pendant for each series of memories: its
 * first picture found in a ring, a star round its top for each memory (lit once found), its name and how many are
 * found beneath it. Along the top the album's name, its tabs and how many are found; along the foot the series chosen,
 * how many of it are found, and its button.
 *
 * The tabs: Everyday (eight series of five, EVERYDAY_SERIES in src/game/album.ts; the page opens here, as the design
 * does), All (Journey, Everyday and Bonds, a pendant each: Everyday's opens its tab), Journey (its six memories each
 * a pendant of its own, in the story's order: 2026-12-20, "for journey, unfold all six, make all six hangs from the
 * tree"), Bonds (a series) and Treasured (the memories she keeps, Chapter1Save.album, in their series). A pendant
 * opens its series over the page (one of Journey's six: the Journey series, at that memory): a memory large, its
 * name, its two lines (not found yet: what finds it), ♡ Treasure, and the series in a strip; ‹ › and ← → step through
 * it. An Everyday picture also has ⤢ Full screen (and the picture itself, clicked): it alone, filling the window, over
 * a blurred copy of itself; ‹ › and ← → step through the series' found pictures; ✕, Esc or a click on it go back
 * (2026-12-20, "add a button to full screen pictures in everyday"). Beside Treasure, the game's own: "Watch again" plays its video again (the page out of
 * sight meanwhile) and "Read the letter" opens its letter. Ⅱ pauses the tree (and the pendants' sway): its still
 * picture instead, as from the start under Reduce motion. ✕ and Esc close: the letter, the series, then the page.
 *
 * The page is 1920 x 1080 (the design's 16:9, 1vw = 19.2 px) scaled to fit the window (`--al-s`); its sky, and the
 * shade behind an open series, reach past it to the window's edges. The tree is screened onto the sky (only its light
 * shows), which is why the sky is on the page rather than behind it.
 *
 * Found while playing, an Everyday memory's note shows at the side of the screen (`announce`).
 */
import { ALBUM, EVERYDAY_SERIES, type MemoryDef, type MemoryGlyph } from '../game/album';
import type { Chapter1 } from '../game/Chapter1';
import type { EverydayDef } from '../game/everyday';
import { settings } from '../game/settings';

type Tab = 'all' | 'journey' | 'everyday' | 'bonds' | 'treasured';

const TABS: { id: Tab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'journey', label: 'Journey' },
  { id: 'everyday', label: 'Everyday' },
  { id: 'bonds', label: 'Bonds' },
  { id: 'treasured', label: 'Treasured' },
];

/** The page's size, and 1vw of the design in its pixels. */
const PAGE = { w: 1920, h: 1080 };
const VW = PAGE.w / 100;

const TREE_VIDEO = './assets/album/tree.mp4';
const TREE_STILL = './assets/album/tree-still.webp';

/** How long the note that a memory was found stays up, seconds. */
const NOTE_SECONDS = 4;

/** The pendants' places on the tree (the design's): x and y in % of the page, and the thread's length (× .56vw). */
const COORDS: ReadonlyArray<readonly [number, number, number]> = [
  [9, 51, 10], [20, 65, 18], [31, 53, 10], [42, 43, 13], [65, 46, 12], [75, 65, 19], [84, 51, 8], [93, 65, 10],
];

/**
 * A pendant: a series, its name and its memories (ALBUM indices). `opens`: a tab, instead of the series (All's
 * Everyday). `series` and `at`: one memory of a series, hung on its own (Journey's six), opening that series there.
 */
interface Group {
  name: string;
  items: number[];
  opens?: Tab;
  series?: Group;
  at?: number;
}

/** A memory hung on its own: its place in its series, under its name. */
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

function indexOf(id: string): number {
  const i = ALBUM.findIndex((m) => m.id === id);
  if (i < 0) throw new Error(`album: no memory "${id}"`);
  return i;
}
const DAILY: Group[] = EVERYDAY_SERIES.map((s) => ({ name: s.name, items: s.ids.map(indexOf) }));
const JOURNEY: Group = { name: 'Journey', items: ALBUM.flatMap((m, i) => (m.tab === 'journey' ? [i] : [])) };
const BONDS: Group = { name: 'Bonds', items: ALBUM.flatMap((m, i) => (m.tab === 'bonds' ? [i] : [])) };
/** Every series, in the design's order (Treasured's are these, each with only what she keeps). */
const GROUPS: Group[] = [...DAILY, JOURNEY, BONDS];
{
  // (each Everyday memory in one series, once)
  const inSeries = DAILY.flatMap((g) => g.items);
  const daily = ALBUM.flatMap((m, i) => (m.tab === 'everyday' ? [i] : []));
  if (new Set(inSeries).size !== inSeries.length || inSeries.length !== daily.length || daily.some((i) => !inSeries.includes(i))) {
    console.error('album: EVERYDAY_SERIES does not hold each Everyday memory once');
  }
}

const EMPTY = 'No treasured memories yet. Go to All and pick one.';

/** The design's padlock. */
const LOCK =
  '<svg class="al-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" aria-hidden="true" focusable="false">' +
  '<rect x="4" y="10" width="16" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v4"/></svg>';

const pad = (n: number) => String(n).padStart(2, '0');

const svg = (inner: string, view = '0 0 48 48', cls = '') =>
  `<svg class="${cls}" viewBox="${view}" aria-hidden="true" focusable="false">${inner}</svg>`;

/** A four-pointed star, drawn round 0,0, `r` across. */
const starPath = (r: number) => {
  const k = r * 0.12;
  return `M0 ${-r}C${k} ${-k * 1.6} ${k * 1.6} ${-k} ${r} 0C${k * 1.6} ${k} ${k} ${k * 1.6} 0 ${r}C${-k} ${k * 1.6} ${-k * 1.6} ${k} ${-r} 0C${-k * 1.6} ${-k} ${-k} ${-k * 1.6} 0 ${-r}Z`;
};

/** The signs drawn in a memory's medallion, in gold (the First Ember keeps the old design's own flame). */
const GLYPHS: Record<Exclude<MemoryGlyph, 'flame'>, string> = {
  scroll:
    '<path d="M15 13h19a4 4 0 0 1 0 8h-3v14a4 4 0 0 1-4 4H13a4 4 0 0 1 0-8h3V17a4 4 0 0 1 4-4"/><path d="M16 31h11a4 4 0 0 1 0 8"/><path d="M21 21h6M21 26h6"/>',
  lotus:
    '<path d="M24 37c-7-2-11-8-11-15 5 1 9 4 11 9 2-5 6-8 11-9 0 7-4 13-11 15z"/><path d="M24 31c-3-4-3-11 0-17 3 6 3 13 0 17z"/><path d="M9 38c4 2 9 3 15 3s11-1 15-3"/>',
  leaf: '<path d="M11 37c0-15 10-24 26-26 0 16-10 26-26 26z"/><path d="M11 37l18-18"/><path d="M36 33.5c0 2-1.4 3.5-3 3.5s-3-1.5-3-3.5 3-6 3-6 3 4 3 6z" class="fill"/>',
  rune: '<circle cx="24" cy="24" r="14"/><circle cx="24" cy="24" r="7.5"/><circle cx="24" cy="10" r="2.6" class="fill"/><circle cx="36.1" cy="31" r="2.6" class="fill"/><circle cx="11.9" cy="31" r="2.6" class="fill"/>',
  frost:
    '<path d="M24 9v30M11 16.5l26 15M11 31.5l26-15"/><path d="M20 11l4 4 4-4M20 37l4-4 4 4M11.5 21.5l5.5-1.5-1.5-5.5M36.5 26.5l-5.5 1.5 1.5 5.5M11.5 26.5l5.5 1.5-1.5 5.5M36.5 21.5l-5.5-1.5 1.5-5.5"/>',
  star: `<g transform="translate(24 24)"><path d="${starPath(17)}" class="fill"/><circle r="3" class="fill"/></g>`,
  letter:
    '<rect x="10" y="14" width="28" height="20" rx="2"/><path d="M10 15l14 11 14-11"/><g transform="translate(24 31)"><path d="' +
    starPath(6) +
    '" class="fill"/></g>',
  // (the Everyday memories')
  bolt: '<path d="M27 6L13 27h10l-3 15 15-22H25z"/>',
  drop: '<path d="M24 7c6 9 11 15 11 21a11 11 0 0 1-22 0c0-6 5-12 11-21z"/><path d="M18.5 30a5.5 5.5 0 0 0 5.5 5.5"/>',
  venom:
    '<path d="M21 10c5 8 9 13 9 18a9 9 0 0 1-18 0c0-5 4-10 9-18z"/><circle cx="34" cy="15" r="3.2"/><circle cx="37" cy="25" r="2.1" class="fill"/><circle cx="30.5" cy="7.5" r="1.7" class="fill"/>',
  paths:
    '<path d="M24 25V12M24 25l12.4-4M24 25l7.6 10.5M24 25l-7.6 10.5M24 25l-12.4-4"/><circle cx="24" cy="25" r="3"/>' +
    [[24, 11], [37.3, 20.7], [32.2, 36.3], [15.8, 36.3], [10.7, 20.7]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" class="fill"/>`).join(''),
  burst:
    '<circle cx="24" cy="24" r="5.5" class="fill"/><path d="M24 5v9M24 34v9M5 24h9M34 24h9M10.6 10.6l6.4 6.4M31 31l6.4 6.4M37.4 10.6L31 17M17 31l-6.4 6.4"/>',
  claw: '<path d="M12 33c4-9 10-17 20-24M17 38c4-9 10-17 20-24M22 42c3-7 8-13 15-18"/>',
  crown: '<path d="M9 34L7 15l10 8 7-12 7 12 10-8-2 19z"/><path d="M10 40h28"/><circle cx="24" cy="27" r="2.4" class="fill"/>',
  book: '<path d="M24 14c-4-3-9-4-14-3v25c5-1 10 0 14 3 4-3 9-4 14-3V11c-5-1-10 0-14 3z"/><path d="M24 14v25"/>',
  shield: '<path d="M24 6l14 5v10c0 9.5-6 16.5-14 20-8-3.5-14-10.5-14-20V11z"/><path d="M18 23.5l4.5 4.5 8-9"/>',
  heart: '<path d="M24 39S9 30.5 9 19a7.5 7.5 0 0 1 15-2.5A7.5 7.5 0 0 1 39 19c0 11.5-15 20-15 20z"/><path d="M13 24h6l2.5-5 3.5 9 2.5-4H35"/>',
  feather: '<path d="M37 8C22 10 14 21 13 36c11-1 22-9 24-28z"/><path d="M13 36l15-19M8 41l5-5M19 29h7M23 23h7"/>',
  wing: '<path d="M7 31c11 0 23-6 34-21-2 15-11 25-23 27-5 1-9-1-11-6z"/><path d="M16 32c6-1 12-5 17-10M21 36c5-1 9-4 12-7"/>',
  rise: '<path d="M13 25l11-11 11 11M13 36l11-11 11 11"/>',
  gem: '<path d="M16 11h16l7 9-15 18L9 20z"/><path d="M9 20h30M20 11l-4 9 8 18 8-18-4-9"/>',
  dumpling: '<path d="M8 31c0-9 7-15 16-15s16 6 16 15c0 3.5-4 5.5-16 5.5S8 34.5 8 31z"/><path d="M17 18.5c1.2 3 1.2 5.5 0 8M24 16v9M31 18.5c-1.2 3-1.2 5.5 0 8"/>',
  hourglass: '<path d="M13 7h22M13 41h22M16 7c0 9 8 11 8 17s-8 8-8 17M32 7c0 9-8 11-8 17s8 8 8 17"/><path d="M19.5 37c2-3 7-3 9 0z" class="fill"/>',
  moon:
    '<path d="M28 8a17 17 0 1 0 12 25A14 14 0 0 1 28 8z"/><g transform="translate(14 13)"><path d="' + starPath(5) + '" class="fill"/></g>',
  lantern: '<path d="M20 9h8M24 5v4M16.5 14h15L29 34H19z"/><path d="M15 34h18M20 39h8"/><path d="M24 19c2.4 3.2 2.4 6.6 0 9.8-2.4-3.2-2.4-6.6 0-9.8z" class="fill"/>',
};

/** A small medallion with its sign (the note; and a memory found without a picture, which none is now). */
const medalHtml = (glyph: MemoryGlyph) =>
  glyph === 'flame'
    ? '<img src="./assets/album/medal-ember.webp" alt="" draggable="false" />'
    : `<img src="./assets/album/medal.webp" alt="" draggable="false" />${svg(GLYPHS[glyph])}`;

/** "37 / 100", or in minutes for time ("12 / 60 min"). */
function progressText(m: MemoryDef): string {
  if (!m.progress) return '';
  const [have, of] = m.progress();
  if (of <= 1) return '';
  if (m.time) return `${Math.floor(have / 60)} / ${Math.round(of / 60)} min`;
  return `${have.toLocaleString('en-US')} / ${of.toLocaleString('en-US')}`;
}

/** A memory's picture, as an <img> (or its medallion, if found without one). */
function pictureEl(m: MemoryDef, alt: string): HTMLElement {
  if (!m.picture) {
    const mm = document.createElement('span');
    mm.className = 'al-mm';
    mm.innerHTML = medalHtml(m.deed.glyph);
    return mm;
  }
  const img = document.createElement('img');
  img.src = m.picture;
  img.alt = alt;
  img.draggable = false;
  img.style.objectPosition = m.tall ? '50% 22%' : `${m.focus}% 50%`;
  return img;
}

/** Full screen: four corners opening outwards (drawn, not a font's glyph, so it shows everywhere). */
const EXPAND =
  '<svg class="al-expand" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5M4 4l6 6M20 4l-6 6M4 20l6-6M20 20l-6-6"/></svg>';

/** The design's sky: 1,550 faint stars on a 1920 x 1080 canvas, from its own seed. */
function drawStars(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  let seed = 98;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1550; i++) {
    const x = rand() * PAGE.w;
    const y = rand() * PAGE.h;
    const r = rand() ** 4 * 1.7 + 0.3;
    ctx.fillStyle = `rgba(241,220,185,${rand() * 0.44})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
  }
}

export interface AlbumCallbacks {
  onSound(): void;
  /** Play a memory's video again (the page is out of sight meanwhile); `done` once it is over. */
  onWatchVideo(src: string, done: () => void): void;
  /** Play the rune circle's memory again; `done` once it is over. */
  onWatchMemory(done: () => void): void;
}

export class Album {
  readonly el: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly video: HTMLVideoElement;
  private readonly still: HTMLImageElement;
  private tab: Tab = 'everyday';
  /** The series on the tree under the open tab, the one chosen, and the memory on show in it when it is open. */
  private vis: Group[] = [];
  private sel = 0;
  private pos = 0;
  /** The series open over the page (the chosen pendant's, or the series its memory is in). */
  private series: Group | null = null;
  /** An open series over the page, and the letter over that. */
  private layer: 'none' | 'series' | 'letter' | 'full' = 'none';
  private watching = false;
  /** The tree still: from the start of each visit under Reduce motion (the game's, or the system's); Ⅱ for this one. */
  private paused = false;
  private readonly onResize = () => this.fit();
  private readonly onKey = (e: KeyboardEvent) => this.key(e);
  /** The note that a memory was found, and those waiting to be shown after it. */
  private readonly note: HTMLElement;
  private noteQueue: EverydayDef[] = [];
  private noteTimer = 0;

  constructor(
    root: HTMLElement,
    private readonly chapter: Chapter1,
    private readonly cb: AlbumCallbacks,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'overlay al-overlay hidden';
    this.el.id = 'collectionOverlay';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', 'The Evertrace Album');
    this.el.innerHTML = `
      <svg width="0" height="0" style="position:absolute" aria-hidden="true">
        <defs>
          <linearGradient id="alGold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#fff4d2"/><stop offset=".5" stop-color="#e6c684"/><stop offset="1" stop-color="#b58a45"/>
          </linearGradient>
        </defs>
      </svg>
      <div class="al-stage">
        <div class="al-sky al-win"><canvas width="${PAGE.w}" height="${PAGE.h}"></canvas></div>
        <img class="al-tree al-tree-s" alt="" draggable="false" />
        <video class="al-tree al-tree-v" muted loop playsinline preload="none" disablepictureinpicture aria-hidden="true"></video>

        <header class="al-head">
          <div class="al-brand"><b>Evertrace Album</b><small>Meshyra: The Evertrace</small></div>
          <nav class="al-tabs" role="tablist" aria-label="Memories">
            ${TABS.map((t) => `<button type="button" role="tab" class="al-tab" data-tab="${t.id}">${t.label}</button>`).join('')}
          </nav>
          <div class="al-stats">
            <span>Collected</span><strong class="al-n"></strong>
            <button type="button" class="al-round al-pause"></button>
            <button type="button" class="al-round al-x" aria-label="Close the album">✕</button>
          </div>
        </header>

        <section class="al-nodes" aria-label="Series"></section>
        <div class="al-empty al-band" hidden>${EMPTY}</div>

        <footer class="al-foot">
          <div><small class="al-num"></small><h2 class="al-sname"></h2></div>
          <div><div class="al-quote"></div><div class="al-desc"></div></div>
          <div class="al-actions"><button type="button" class="al-btn gold al-open">View memories&ensp;›</button></div>
        </footer>

        <div class="al-shade al-win hidden"></div>
        <div class="al-dlg hidden" role="dialog" aria-modal="true" aria-labelledby="alHeading">
          <button type="button" class="al-dclose" aria-label="Close the series">✕</button>
          <div class="al-heading" id="alHeading"></div>
          <div class="al-photo"></div>
          <button type="button" class="al-prev" aria-label="The memory before">‹</button>
          <button type="button" class="al-next" aria-label="The next memory">›</button>
          <div class="al-caption"><span class="al-ctitle"></span><button type="button" class="al-like"></button><button type="button" class="al-act"></button><button type="button" class="al-fs">${EXPAND}Full screen</button></div>
          <div class="al-dnote"></div>
          <div class="al-strip"></div>
        </div>
        <div class="al-letter al-win hidden" role="dialog" aria-label="The letter">
          <div class="al-paper"><p></p><button type="button" class="al-putaway">Put it away</button></div>
        </div>
        <div class="al-full al-win hidden" role="dialog" aria-modal="true" aria-labelledby="alFullTitle">
          <img class="al-fbg" alt="" aria-hidden="true" draggable="false">
          <img class="al-fimg" alt="" draggable="false">
          <div class="al-fcap"><b id="alFullTitle"></b><small></small></div>
          <button type="button" class="al-fprev" aria-label="The picture before">‹</button>
          <button type="button" class="al-fnext" aria-label="The next picture">›</button>
          <button type="button" class="al-fclose" aria-label="Leave full screen">✕</button>
        </div>
      </div>`;
    root.appendChild(this.el);
    this.stage = this.q('.al-stage');
    this.video = this.q<HTMLVideoElement>('.al-tree-v');
    this.still = this.q<HTMLImageElement>('.al-tree-s');
    drawStars(this.q<HTMLCanvasElement>('.al-sky canvas'));
    // (the video's first frame is in: it takes the still's place)
    this.video.addEventListener('playing', () => this.el.classList.add('al-live'));

    this.note = document.createElement('div');
    this.note.className = 'al-note';
    this.note.setAttribute('role', 'status');
    this.note.innerHTML = '<div class="al-mm"></div><div class="al-note-txt"><small>New memory in the album</small><b></b></div>';
    root.appendChild(this.note);

    for (const b of this.el.querySelectorAll<HTMLButtonElement>('.al-tab')) {
      b.addEventListener('click', () => this.setTab(b.dataset.tab as Tab));
    }
    this.q('.al-pause').addEventListener('click', () => {
      this.cb.onSound();
      this.paused = !this.paused;
      this.motion();
    });
    this.q('.al-x').addEventListener('click', () => this.close());
    this.q('.al-open').addEventListener('click', () => this.enter(this.sel));
    this.q('.al-shade').addEventListener('click', () => this.closeSeries());
    this.q('.al-dclose').addEventListener('click', () => this.closeSeries());
    this.q('.al-prev').addEventListener('click', () => this.stepMemory(-1));
    this.q('.al-next').addEventListener('click', () => this.stepMemory(1));
    this.q('.al-like').addEventListener('click', () => this.treasure());
    this.q('.al-act').addEventListener('click', () => this.main());
    this.q('.al-letter').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeLetter();
    });
    this.q('.al-putaway').addEventListener('click', () => this.closeLetter());
    this.q('.al-fs').addEventListener('click', () => this.openFull());
    this.q('.al-photo').addEventListener('click', () => this.openFull());
    this.q('.al-fprev').addEventListener('click', () => this.stepFull(-1));
    this.q('.al-fnext').addEventListener('click', () => this.stepFull(1));
    this.q('.al-fclose').addEventListener('click', () => this.closeFull());
    // (a click on the picture, or beside it, goes back too: anywhere but ‹ › ✕)
    this.q('.al-full').addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('button')) this.closeFull();
    });
  }

  get isOpen(): boolean {
    return !this.el.classList.contains('hidden');
  }

  /** Its video or memory is playing again (the page out of sight). */
  get busy(): boolean {
    return this.watching;
  }

  open(): void {
    this.cb.onSound();
    // (the design opens on Everyday, at its first series)
    this.tab = 'everyday';
    this.sel = 0;
    this.pos = 0;
    this.layer = 'none';
    for (const s of ['.al-shade', '.al-dlg', '.al-letter', '.al-full']) this.q(s).classList.add('hidden');
    this.el.classList.remove('hidden');
    // (Reduce motion: the tree still, from the start; fetched only once the album opens)
    this.paused = settings.calm || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!this.still.getAttribute('src')) this.still.src = TREE_STILL;
    this.fit();
    this.render();
    this.motion();
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKey);
    this.q<HTMLButtonElement>('.al-tab.on').focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.classList.add('hidden');
    this.layer = 'none';
    this.motion();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKey);
  }

  /** Esc: the letter or the full-screen picture first, then the series, then the page. */
  back(): void {
    if (this.watching) return;
    if (this.layer === 'full') this.closeFull();
    else if (this.layer === 'letter') this.closeLetter();
    else if (this.layer === 'series') this.closeSeries();
    else this.close();
  }

  // ------------------------------------------------------------ the page

  private fit(): void {
    const W = this.el.clientWidth || window.innerWidth;
    const H = this.el.clientHeight || window.innerHeight;
    const s = Math.min(W / PAGE.w, H / PAGE.h);
    // (the sky, the shade and the letter's dimming reach the window's edges: its size in the page's pixels)
    const w = W / s + 4;
    const h = H / s + 4;
    const st = this.stage.style;
    st.setProperty('--al-s', s.toFixed(4));
    st.setProperty('--al-wx', `${((PAGE.w - w) / 2).toFixed(1)}px`);
    st.setProperty('--al-wy', `${((PAGE.h - h) / 2).toFixed(1)}px`);
    st.setProperty('--al-ww', `${w.toFixed(1)}px`);
    st.setProperty('--al-wh', `${h.toFixed(1)}px`);
  }

  /** The tree: playing, or still (Ⅱ, Reduce motion); held while a series is open over it, or the page is shut. */
  private motion(): void {
    this.el.classList.toggle('al-still', this.paused);
    const p = this.q('.al-pause');
    p.textContent = this.paused ? '▷' : 'Ⅱ';
    p.setAttribute('aria-label', this.paused ? 'Play the tree' : 'Hold the tree still');
    const live = this.isOpen && !this.paused && !this.watching;
    if (live && !this.video.getAttribute('src')) this.video.src = TREE_VIDEO;
    if (live && this.layer === 'none') void this.video.play().catch(() => {});
    else this.video.pause();
  }

  private setTab(tab: Tab): void {
    if (tab === this.tab) return;
    this.cb.onSound();
    this.tab = tab;
    this.sel = 0;
    this.render();
  }

  /** The series on the tree under the open tab (the design's). */
  private groups(): Group[] {
    switch (this.tab) {
      case 'everyday':
        return DAILY;
      case 'all':
        return [JOURNEY, { name: 'Everyday', items: DAILY.flatMap((g) => g.items), opens: 'everyday' }, BONDS];
      case 'treasured': {
        const kept = this.chapter.data.album;
        return GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => kept.includes(ALBUM[i].id)) })).filter((g) => g.items.length);
      }
      case 'journey':
        // (each memory a pendant of its own: its name once found; the story's names are kept until then)
        return JOURNEY.items.map((k, at) => ({
          name: this.found(k) || ALBUM[k].named ? ALBUM[k].title : 'Not yet found',
          items: [k],
          series: JOURNEY,
          at,
        }));
      default:
        return [BONDS];
    }
  }

  private found(i: number): boolean {
    return ALBUM[i].found(this.chapter);
  }

  private count(items: number[]): string {
    return `${items.filter((i) => this.found(i)).length} / ${items.length}`;
  }

  private render(): void {
    this.vis = this.groups();
    const all = this.vis.flatMap((g) => g.items);
    this.sel = Math.min(this.sel, Math.max(0, this.vis.length - 1));
    this.q('.al-n').textContent = this.count(all);

    for (const b of this.el.querySelectorAll<HTMLButtonElement>('.al-tab')) {
      const on = b.dataset.tab === this.tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    }

    // the pendants: where the design hangs them, for one, up to three, and more series (six: its places but the two
    // outermost, three to a side of the trunk)
    const nodes = this.q('.al-nodes');
    nodes.replaceChildren();
    const count = this.vis.length;
    this.vis.forEach((g, i) => {
      let [x, y, l] = COORDS[count === 1 ? 2 : count <= 3 ? [1, 2, 5][i] : count === 6 ? i + 1 : i % 8];
      if (i >= 8) [x, y, l] = i === 8 ? [40, 67, 25] : [63, 67, 24];
      const got = g.items.filter((k) => this.found(k));
      const n = got.length;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `al-node${g.series ? ' al-one' : ''}${i === this.sel ? ' active' : ''}${!n ? ' locked' : n === g.items.length ? ' full' : ''}`;
      b.style.cssText = `left:${x}%;top:${y}%;--line:${(l * 0.56 * VW).toFixed(1)}px;animation-delay:-${i}s`;
      b.setAttribute('aria-label', g.series ? `${g.series.name} ${g.at! + 1}: ${g.name}` : `${g.name}: ${n} of ${g.items.length} found`);
      // (its picture: the first found that has one)
      const icon = got.map((k) => ALBUM[k]).find((m) => m.picture) ?? (n ? ALBUM[got[0]] : null);
      if (icon) {
        const pic = pictureEl(icon, '');
        pic.classList.add('al-pic');
        b.appendChild(pic);
      } else b.insertAdjacentHTML('beforeend', LOCK);
      // (a star round its top for each memory, lit once found: for up to six, as Journey has)
      if (g.items.length <= 6) {
        const step = g.items.length > 5 ? 30 : 33;
        g.items.forEach((k, j) => {
          const gem = document.createElement('b');
          const lit = this.found(k);
          gem.className = lit ? 'al-gem lit' : 'al-gem';
          gem.style.setProperty('--rot', `${(j - (g.items.length - 1) / 2) * step}deg`);
          gem.textContent = lit ? '✦' : '◇';
          gem.setAttribute('aria-hidden', 'true');
          b.appendChild(gem);
        });
      }
      const label = document.createElement('span');
      label.textContent = g.name;
      const em = document.createElement('em');
      em.textContent = g.series ? ROMAN[g.at!] : this.count(g.items);
      label.appendChild(em);
      b.appendChild(label);
      b.addEventListener('click', () => this.enter(i));
      nodes.appendChild(b);
    });

    // the foot: the series chosen (none under Treasured while nothing is kept: its note instead)
    const empty = !all.length;
    this.q('.al-empty').hidden = !empty;
    this.q('.al-foot').hidden = empty;
    if (empty) return;
    const g = this.vis[this.sel];
    const n = g.items.filter((i) => this.found(i)).length;
    const label = TABS.find((t) => t.id === this.tab)!.label;
    this.q('.al-num').textContent = `Album ${pad(this.sel + 1)} / ${label}`;
    this.q('.al-sname').textContent = g.name;
    if (g.series) {
      // (a memory on its own: its lines, or what finds it; and how far along its series is)
      const m = ALBUM[g.items[0]];
      this.q('.al-quote').textContent = n ? m.lines.join('\n') : `To unlock: ${m.deed.note}`;
      this.q('.al-desc').textContent = `${g.series.name}: ${this.count(g.series.items)} found`;
      return;
    }
    this.q('.al-quote').textContent = `Collected ${this.count(g.items)}${n === g.items.length ? '\u2003✦ Series complete' : ''}`;
    const left = DAILY.flatMap((d) => d.items).filter((i) => !this.found(i)).length;
    this.q('.al-desc').textContent =
      this.tab !== 'everyday'
        ? 'Choose a pendant on the tree to see its memories.'
        : left
          ? `All forty Everyday memories\u2003✧\u2003${left} still to find`
          : 'All forty Everyday memories found\u2003✦';
  }

  /** A pendant: its series opened over the page, at its first memory (one of Journey's six: at it; All's Everyday: that tab). */
  private enter(i: number): void {
    const g = this.vis[i];
    if (!g) return;
    this.cb.onSound();
    if (g.opens) {
      this.tab = g.opens;
      this.sel = 0;
      this.render();
      this.q<HTMLButtonElement>('.al-tab.on').focus({ preventScroll: true });
      return;
    }
    this.sel = i;
    this.series = g.series ?? g;
    this.pos = g.at ?? 0;
    this.render();
    this.layer = 'series';
    this.q('.al-shade').classList.remove('hidden');
    this.q('.al-dlg').classList.remove('hidden');
    this.renderSeries();
    this.motion();
    this.q<HTMLButtonElement>('.al-dclose').focus({ preventScroll: true });
  }

  private closeSeries(): void {
    if (this.layer === 'none') return;
    this.cb.onSound();
    this.layer = 'none';
    for (const s of ['.al-shade', '.al-dlg', '.al-letter', '.al-full']) this.q(s).classList.add('hidden');
    this.motion();
    this.nodeEl(this.sel)?.focus({ preventScroll: true });
  }

  private nodeEl(i: number): HTMLButtonElement | null {
    return this.el.querySelectorAll<HTMLButtonElement>('.al-node')[i] ?? null;
  }

  private current(): MemoryDef | null {
    const g = this.series;
    return g ? (ALBUM[g.items[this.pos]] ?? null) : null;
  }

  /** Stepping through Journey's series: its pendant behind follows (chosen, and the foot with it). */
  private follow(): void {
    const k = this.vis.findIndex((v) => v.series && v.series === this.series && v.at === this.pos);
    if (k < 0 || k === this.sel) return;
    this.sel = k;
    this.render();
  }

  /** The open series: the memory on show, its words and buttons, and the strip. */
  private renderSeries(): void {
    const g = this.series;
    const m = this.current();
    if (!g || !m) return;
    const c = this.chapter;
    const open = m.found(c);
    const tall = m.tab === 'everyday';
    const many = g.items.length > 1;

    const heading = this.q('.al-heading');
    heading.textContent = g.name;
    const sep = document.createElement('i');
    sep.textContent = '✦';
    heading.append(sep, `${pad(this.pos + 1)} / ${pad(g.items.length)}`);

    const photo = this.q('.al-photo');
    photo.className = `al-photo${open ? '' : ' secret'}${tall ? ' tall' : ''}`;
    photo.style.setProperty('--ar', String(m.aspect ?? (tall ? 2 / 3 : 683 / 384)));
    photo.replaceChildren();
    if (open) photo.appendChild(pictureEl(m, m.title));
    else photo.innerHTML = `${LOCK}<div>Not yet found</div>`;

    this.q('.al-ctitle').textContent = open || m.named ? m.title : 'A memory not yet found';
    const like = this.q<HTMLButtonElement>('.al-like');
    const kept = c.data.album.includes(m.id);
    like.hidden = !open;
    like.textContent = kept ? '♥ Treasured' : '♡ Treasure';
    like.setAttribute('aria-pressed', String(kept));
    const act = this.q<HTMLButtonElement>('.al-act');
    act.hidden = !open || (!m.letter && !m.watch);
    act.textContent = m.letter ? '✉ Read the letter' : '▷ Watch again';
    const full = this.canFull(m);
    this.q<HTMLButtonElement>('.al-fs').hidden = !full;
    photo.classList.toggle('zoom', full);

    const prog = open ? '' : progressText(m);
    this.q('.al-dnote').textContent = open ? m.lines.join('\n') : `To unlock: ${m.deed.note}${prog ? `\u2003·\u2003${prog}` : ''}`;

    this.q('.al-prev').hidden = !many;
    this.q('.al-next').hidden = !many;
    const strip = this.q('.al-strip');
    strip.replaceChildren();
    g.items.forEach((k, j) => {
      const t = ALBUM[k];
      const got = t.found(c);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `${j === this.pos ? 'sel' : ''}${tall ? ' tall' : ''}`;
      b.setAttribute('aria-label', got || t.named ? t.title : 'A memory not yet found');
      b.setAttribute('aria-current', String(j === this.pos));
      if (got) b.appendChild(pictureEl(t, ''));
      else b.innerHTML = LOCK;
      b.addEventListener('click', () => {
        if (j === this.pos) return;
        this.cb.onSound();
        this.pos = j;
        this.follow();
        this.renderSeries();
      });
      strip.appendChild(b);
    });
  }

  private stepMemory(d: number): void {
    const g = this.series;
    if (!g || g.items.length < 2) return;
    this.cb.onSound();
    this.pos = (this.pos + d + g.items.length) % g.items.length;
    this.follow();
    this.renderSeries();
  }

  /** ← →: the full-screen pictures, the memories of an open series, else the pendants. */
  private key(e: KeyboardEvent): void {
    if (this.watching || this.layer === 'letter') return;
    if (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return;
    e.preventDefault();
    const d = e.code === 'ArrowLeft' ? -1 : 1;
    if (this.layer === 'full') {
      this.stepFull(d);
      return;
    }
    if (this.layer === 'series') {
      this.stepMemory(d);
      return;
    }
    if (!this.vis.length) return;
    this.cb.onSound();
    this.sel = (this.sel + d + this.vis.length) % this.vis.length;
    this.render();
    this.nodeEl(this.sel)?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ a memory's buttons

  private treasure(): void {
    const m = this.current();
    if (!m?.found(this.chapter)) return;
    this.cb.onSound();
    const kept = this.chapter.data.album;
    const at = kept.indexOf(m.id);
    if (at >= 0) kept.splice(at, 1);
    else kept.push(m.id);
    this.chapter.save();
    // (taken off under Treasured: the series closes on the page as it now is, as the design does)
    if (this.tab === 'treasured') {
      this.closeSeries();
      this.render();
      this.nodeEl(this.sel)?.focus({ preventScroll: true });
    } else this.renderSeries();
  }

  /** Its letter, or its video (or the rune circle's memory) again. */
  private main(): void {
    const m = this.current();
    if (!m?.found(this.chapter)) return;
    if (m.letter) {
      this.cb.onSound();
      this.q('.al-letter p').textContent = m.letter();
      this.layer = 'letter';
      this.q('.al-letter').classList.remove('hidden');
      this.q<HTMLButtonElement>('.al-putaway').focus({ preventScroll: true });
      return;
    }
    if (!m.watch) return;
    this.cb.onSound();
    this.watching = true;
    this.el.classList.add('hidden');
    this.motion();
    const back = () => {
      this.watching = false;
      this.el.classList.remove('hidden');
      this.fit();
      this.motion();
      this.q<HTMLButtonElement>('.al-act').focus({ preventScroll: true });
    };
    if (m.watch === 'memory') this.cb.onWatchMemory(back);
    else this.cb.onWatchVideo(m.watch.video, back);
  }

  // ------------------------------------------------------------ an Everyday picture, full screen

  /** An Everyday memory found: its picture can fill the window. */
  private canFull(m: MemoryDef | null): m is MemoryDef {
    return !!m && m.tab === 'everyday' && !!m.picture && m.found(this.chapter);
  }

  /** The series' memories that can be shown full screen (where they are in it). */
  private fullList(): number[] {
    const g = this.series;
    if (!g) return [];
    return g.items.map((k, j) => (this.canFull(ALBUM[k]) ? j : -1)).filter((j) => j >= 0);
  }

  private openFull(): void {
    if (this.layer !== 'series' || !this.canFull(this.current())) return;
    this.cb.onSound();
    this.layer = 'full';
    this.renderFull();
    this.q('.al-full').classList.remove('hidden');
    this.q<HTMLButtonElement>('.al-fclose').focus({ preventScroll: true });
  }

  private renderFull(): void {
    const g = this.series;
    const m = this.current();
    if (!g || !m) return;
    for (const s of ['.al-fbg', '.al-fimg']) this.q<HTMLImageElement>(s).src = m.picture;
    this.q<HTMLImageElement>('.al-fimg').alt = m.title;
    this.q('#alFullTitle').textContent = m.title;
    this.q('.al-fcap small').textContent = `${g.name}\u2003✦\u2003${pad(this.pos + 1)} / ${pad(g.items.length)}`;
    const many = this.fullList().length > 1;
    this.q('.al-fprev').hidden = !many;
    this.q('.al-fnext').hidden = !many;
  }

  /** The found picture before or after (the series' locked memories passed over); the series behind follows. */
  private stepFull(d: number): void {
    const list = this.fullList();
    if (list.length < 2) return;
    const i = list.indexOf(this.pos);
    this.cb.onSound();
    this.pos = list[(i + d + list.length) % list.length];
    this.follow();
    this.renderSeries();
    this.renderFull();
  }

  private closeFull(): void {
    if (this.layer !== 'full') return;
    this.cb.onSound();
    this.layer = 'series';
    this.q('.al-full').classList.add('hidden');
    this.q<HTMLButtonElement>('.al-fs').focus({ preventScroll: true });
  }

  private closeLetter(): void {
    if (this.layer !== 'letter') return;
    this.layer = 'series';
    this.q('.al-letter').classList.add('hidden');
    this.q<HTMLButtonElement>('.al-act').focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ found while playing

  /** An Everyday memory was found: a note at the side of the screen for a few seconds (one after another). */
  announce(d: EverydayDef): void {
    this.noteQueue.push(d);
    if (!this.noteTimer) this.nextNote();
  }

  private nextNote(): void {
    const d = this.noteQueue.shift();
    if (!d) {
      this.noteTimer = 0;
      return;
    }
    this.note.querySelector('.al-mm')!.innerHTML = medalHtml(d.glyph);
    this.note.querySelector('b')!.textContent = d.title;
    this.note.classList.remove('show');
    void this.note.offsetWidth;
    this.note.classList.add('show');
    this.noteTimer = window.setTimeout(() => {
      this.note.classList.remove('show');
      this.noteTimer = window.setTimeout(() => this.nextNote(), 450);
    }, NOTE_SECONDS * 1000);
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    return this.el.querySelector<T>(sel)!;
  }
}

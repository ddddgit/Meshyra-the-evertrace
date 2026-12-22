/**
 * The Evertrace Album's memories (2026-12-20, "letter, diary and memory, rework this page, here is the design"): the
 * page that was "Letter, diary and memory" (src/ui/Album.ts). One memory per moment of Chapter 1 that has a picture:
 * the six videos (a still from each, tools/album/build_album.py), the rune circle's memory and the Star Tree's letter
 * (a shot of the game each). In the order they come in the story; `tab` is the tab it is under (and Treasured holds
 * the ones she marks with the heart, Chapter1Save.album). Every memory with a video is under Journey (2026-12-20,
 * "move all videos to the journey").
 *
 * The words: the First Ember's are the design's own (掌心微光: 捧起它的时候，我才发现，光也有温度), in English; the
 * opening's are the user's (the map's words); the rest are written in the same voice, to be changed freely. A memory
 * not yet found shows its deed (what finds it) without its words.
 *
 * The forty Everyday memories after them are earned by playing (kills, falls, paths, ...): src/game/everyday.ts.
 *
 * The Star Album (2026-12-20, "rework entire album, follow this file: .../3dpage/StarAlbum/index.html"): the page is a
 * tree with a pendant for each series of memories (src/ui/Album.ts). Journey's memories are one series, Bonds' another,
 * and the forty Everyday ones are eight series of five (`EVERYDAY_SERIES`, the user's choice: their own pictures and
 * goals kept, grouped by what finds them). Five of the story memories have the design's own pictures now
 * (public/assets/album/story/, cut from its photos.png by tools/album/star_album.py): the opening (reading by the
 * window), the First Ember (the light in her hands), the lotus, the beast's fall (her forehead to the mossy beast's)
 * and the Star Tree's letter (the Star Tree). The others keep their stills. The beast's fall has the design's words
 * for that picture (无声的约定, "A Silent Promise": the old ones, of the beast lying still and her left standing, did
 * not fit a picture of her resting her head on it).
 *
 * (The teacher's letter and diary, on the old page, have had no text since the story's lines were taken out,
 * 2026-12-19: when they have it again, each becomes a memory here with `letter`.)
 */
import type { Chapter1 } from './Chapter1';
import { CHAPTER1 } from './data';
import { SECRET_LETTER } from './dialogue';
import { EVERYDAY, everyday } from './everyday';
import { EVERYDAY_PICTURES } from './everydayPictures';

export type AlbumTab = 'journey' | 'everyday' | 'bonds';

/** The sign drawn in a memory's medallion (src/ui/Album.ts GLYPHS); 'flame' is the design's own medallion. */
export type MemoryGlyph =
  | 'scroll' | 'flame' | 'lotus' | 'leaf' | 'rune' | 'frost' | 'star' | 'letter'
  // (the Everyday memories', src/game/everyday.ts)
  | 'bolt' | 'drop' | 'venom' | 'paths' | 'burst' | 'claw' | 'crown' | 'book' | 'shield' | 'heart' | 'feather'
  | 'wing' | 'rise' | 'gem' | 'dumpling' | 'hourglass' | 'moon' | 'lantern';

export interface MemoryDef {
  id: string;
  tab: AlbumTab;
  title: string;
  /** Its two lines under the title. */
  lines: [string, string];
  /**
   * Its picture (public/assets/album/<id>.webp; '' while an Everyday memory has none yet: its medallion is shown) and
   * where its thumbnail looks along it (0 left … 100 right).
   */
  picture: string;
  focus: number;
  /** What finds it: its medallion's sign, a name and a line (shown, while it is not found yet, as "To unlock: …"). */
  deed: { glyph: MemoryGlyph; name: string; note: string };
  found(c: Chapter1): boolean;
  /** "Watch again": its video again (`video`), or the rune circle's memory (`'memory'`, StoryUi.playMemory). */
  watch?: { video: string } | 'memory';
  /** "Read the letter": its letter. */
  letter?: () => string;
  /** An Everyday memory: how far along she is (have, of), and whether that is seconds (shown in minutes). */
  progress?: () => [number, number];
  time?: boolean;
  /** An Everyday memory's name is shown before it is found (it is a goal, not the story's secret). */
  named?: boolean;
  /**
   * Its picture is a portrait (the user's Everyday pictures): its round and small pictures look at its top, where her
   * face is.
   */
  tall?: boolean;
  /** Its picture's width over its height, when known (the Everyday pictures'): the album shows it whole, that shape. */
  aspect?: number;
}

/** A pendant on the album's tree: a series of memories (ALBUM ids), in its order. */
export interface AlbumSeries {
  name: string;
  ids: string[];
}

/**
 * The forty Everyday memories as the album's eight series, five each, left to right along its tree (2026-12-20, the
 * Star Album; the user chose these over the design's own series, which had pictures and goals the game does not
 * have). Grouped by what finds them; in each, in the order they are likely to be found.
 */
export const EVERYDAY_SERIES: AlbumSeries[] = [
  { name: 'Five Paths', ids: ['pathThunder', 'pathWater', 'pathPoison', 'pathFire', 'pathFrost'] },
  { name: 'Growing Light', ids: ['level5', 'evolve1', 'evolve2', 'level20', 'skillMax'] },
  { name: 'Starfire', ids: ['firstUltimate', 'ultimates50', 'allPaths', 'dashes500', 'gems1000'] },
  { name: 'The Hunt', ids: ['kill1', 'kill100', 'slimes200', 'kill1000', 'kill5000'] },
  { name: 'Great Foes', ids: ['elite', 'stormLizard', 'bestiary', 'flawlessLizard', 'flawlessThornmaw'] },
  { name: 'Rising Again', ids: ['fall1', 'closeCall', 'comeback', 'falls10', 'falls50'] },
  { name: 'Long Nights', ids: ['endless5', 'endless15', 'endless30', 'endlessKills500', 'hours5'] },
  { name: 'Quiet Days', ids: ['elder', 'mapReader', 'dumpling', 'dumplingBoth', 'hour1'] },
];

const pic = (id: string) => `./assets/album/${id}.webp`;
/** (the design's own pictures, 2026-12-20) */
const story = (id: string) => `./assets/album/story/${id}.webp`;

export const ALBUM: MemoryDef[] = [
  {
    id: 'opening',
    tab: 'journey',
    title: 'The Message He Left',
    lines: ['He never leaves without saying goodbye.', 'Maybe this is the message he left me.'],
    picture: story('opening'),
    focus: 50,
    deed: { glyph: 'scroll', name: 'Three Signs', note: 'Find the map on his desk' },
    found: (c) => c.played('openingVideo'),
    watch: { video: CHAPTER1.openingVideo.file },
  },
  {
    id: 'ember',
    tab: 'journey',
    title: 'Light in My Hands',
    lines: ['When I held it in my hands,', 'I learned that light is warm too.'],
    picture: story('ember'),
    focus: 50,
    deed: { glyph: 'flame', name: 'First Ember', note: 'Wake the ember in the stone ring' },
    found: (c) => c.played('emberVideo'),
    watch: { video: CHAPTER1.pickupVideos.stone.file },
  },
  {
    id: 'lotus',
    tab: 'journey',
    title: 'A Lotus Under the Moon',
    lines: ['The water lay so still', 'that I could walk across the moon.'],
    picture: story('lotus'),
    focus: 52,
    deed: { glyph: 'lotus', name: 'Hanging Lotus', note: 'Find the lotus above still water' },
    found: (c) => c.played('lotusVideo'),
    watch: { video: CHAPTER1.pickupVideos.lotus.file },
  },
  {
    id: 'leaf',
    tab: 'journey',
    title: 'The Last Green Leaf',
    lines: ['Everything here had burned.', 'This one leaf would not let go.'],
    picture: pic('leaf'),
    focus: 30,
    deed: { glyph: 'leaf', name: 'Green Leaf', note: 'Find the leaf on the lightning tree' },
    found: (c) => c.played('leafVideo'),
    watch: { video: CHAPTER1.pickupVideos.leaf.file },
  },
  {
    id: 'lesson',
    tab: 'bonds',
    title: 'The First Lesson',
    lines: ['The stones kept a memory for me', 'and gave it back in gold.'],
    picture: pic('lesson'),
    focus: 52,
    deed: { glyph: 'rune', name: 'The Rune Circle', note: 'Light the three stones in order' },
    found: (c) => c.played('playback'),
    watch: 'memory',
  },
  {
    id: 'thornmaw',
    tab: 'journey',
    title: 'Frost Against Thorns',
    lines: ['The thorns came for me,', 'and the cold in my hands answered.'],
    picture: pic('thornmaw'),
    focus: 30,
    deed: { glyph: 'frost', name: 'Thornmaw', note: 'Face the thorn beast' },
    found: (c) => c.played('bossVideo'),
    watch: { video: CHAPTER1.bossVideo.file },
  },
  {
    id: 'thornmawDown',
    tab: 'journey',
    title: 'A Silent Promise',
    lines: ['It bowed its head to me,', 'the way my teacher used to.'],
    picture: story('thornmawDown'),
    focus: 48,
    deed: { glyph: 'star', name: 'The Beast Falls', note: 'Bring Thornmaw down' },
    found: (c) => c.played('bossDownVideo'),
    watch: { video: CHAPTER1.bossDownVideo.file },
  },
  {
    id: 'starLetter',
    tab: 'bonds',
    title: 'Under the Star Tree',
    lines: ['Someone hid a letter here for me,', 'sealed with a small silver star.'],
    picture: story('starLetter'),
    focus: 40,
    deed: { glyph: 'letter', name: "The Star Tree's Chest", note: "Beat the Star Tree's guardian" },
    found: (c) => c.data.starChest === 'open',
    letter: () => SECRET_LETTER,
  },

  // ---- Everyday: forty earned by playing (src/game/everyday.ts), 2026-12-20
  ...EVERYDAY.map((d): MemoryDef => {
    const size = EVERYDAY_PICTURES[d.id];
    return {
      id: d.id,
      tab: 'everyday',
      title: d.title,
      lines: d.lines,
      picture: size ? `./assets/album/everyday/${d.id}.webp` : '',
      focus: 50,
      tall: !!size && size[0] / size[1] < 1.6,
      aspect: size ? size[0] / size[1] : undefined,
      deed: { glyph: d.glyph, name: d.name, note: d.note },
      found: () => everyday.has(d.id),
      progress: () => everyday.progress(d),
      time: d.goal.time,
      named: true,
    };
  }),
];

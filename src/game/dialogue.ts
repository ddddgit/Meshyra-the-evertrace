/**
 * Every line said in the dialogue box, keyed by line id.
 *
 * 2026-12-19 ("remove all these, we will rework the story, by insert short video at each scene"): the story's own
 * lines were all taken out (the seven scenes, the inscriptions, the puzzle hints, the boss fight, the ending, the
 * elder's lines in Chinese), and the teacher's letter and the diary page with them. The scenes still play where they
 * did (Story.ts), with no lines: those are the places for the videos. What is left are the two lines given since, in
 * English. The old text, word for word: backups/story-lines-2026-12-19/dialogue.ts.
 */

export interface Line {
  /** Speaker, on the box's name plate. Empty for an inscription. */
  who: string;
  text: string;
  /** How the box draws it. */
  style?: 'voice' | 'inscription' | 'soft';
  /** Seconds it stays on screen, when set; otherwise as long as its length asks (StoryUi's readingTime). */
  stay?: number;
}

export const LINES = {
  // The Green-Robed Elder, when she presses E beside him (Story.atElder); he never speaks of himself.
  'elder.stones': { who: 'Elder', text: 'Something is stirring in the stone circle down the left fork ahead. Why not take a look there first?' },
  // Meshy to herself, each time she puts the map on the rune stone table down with E (Story.afterMap): one box, the
  // second sentence on a line of its own, 5 s on screen.
  'map.words': { who: 'Meshyra', text: 'He never leaves without saying goodbye.\nMaybe this is the message he left me.', style: 'soft', stay: 5 },
} satisfies Record<string, Line>;

export type LineId = keyof typeof LINES;

/** The story's scenes, as line-id lists: all empty since 2026-12-19 (see above). Each still plays at its place. */
export const SCENES = {
  opening: [],
  burntTree: [],
  creekBed: [],
  lightningTree: [],
  runeCircle: [],
  playbackLesson: [],
  playbackSeal: [],
  afterPlayback: [],
  guardian: [],
} satisfies Record<string, LineId[]>;

/** The teacher's first letter (read on the path out) and the diary page: empty since 2026-12-19; not shown while so. */
export const LETTER = '';
export const DIARY = '';
/**
 * The secret letter in the Star Tree's chest (CHAPTER1.starChest; asked 2026-12-20). PLACEHOLDER: its words are to come
 * from the user; this only stands in until then.
 */
export const SECRET_LETTER = 'A letter, sealed with a small silver star.\n\n(Its words are still to be written.)';

export function line(id: LineId): Line {
  return LINES[id];
}

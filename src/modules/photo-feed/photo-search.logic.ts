/*
 * Pure pieces of photo search: what the words typed could mean, and the
 * page cursor. No I/O here.
 */

export interface NamedLabel {
  id: string;
  name: string;
  localName: string | null;
}

/** A crop also goes by its other names ("Bhindi"). */
export interface CropName extends NamedLabel {
  aliases: string[];
}

/** Everything one typed word could mean; a photo matches the word when any of it fits. */
export interface SearchTerm {
  word: string;
  cropIds: string[];
  zoneIds: string[];
  /** Calendar months, 1-12. */
  months: number[];
  year: number | null;
}

/** Most words read from a search. */
export const MAX_WORDS = 8;

/** English, then Hindi (with the common other spellings). */
const MONTHS: string[][] = [
  ['january', 'जनवरी'],
  ['february', 'फरवरी', 'फ़रवरी'],
  ['march', 'मार्च'],
  ['april', 'अप्रैल'],
  ['may', 'मई'],
  ['june', 'जून'],
  ['july', 'जुलाई'],
  ['august', 'अगस्त'],
  ['september', 'सितंबर', 'सितम्बर'],
  ['october', 'अक्टूबर', 'अक्तूबर'],
  ['november', 'नवंबर', 'नवम्बर'],
  ['december', 'दिसंबर', 'दिसम्बर'],
];

/** Words people type that say nothing about a photo. */
const FILLER = new Set(['a', 'all', 'and', 'from', 'in', 'of', 'photo', 'photos', 'picture', 'pictures', 'the', 'फोटो', 'फ़ोटो']);

/** Lower-case words: letters (Hindi vowel signs too) and digits only, so nothing in them means anything to SQL. */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFC')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
}

/** "okr" and "okras" both find "okra". */
function fits(typed: string, word: string): boolean {
  return word.startsWith(typed) || typed === `${word}s` || typed === `${word}es`;
}

const idsOf = <T extends NamedLabel>(typed: string, list: T[], names: (x: T) => (string | null)[]) =>
  list.filter((x) => names(x).some((n) => n !== null && wordsOf(n).some((w) => fits(typed, w)))).map((x) => x.id);

function monthsOf(typed: string): number[] {
  // Three letters at least ("oct"), so "ma" isn't March and May.
  if ([...typed].length < 3 && typed !== 'मई') return [];
  return MONTHS.flatMap((names, i) => (names.some((n) => n.startsWith(typed)) ? [i + 1] : []));
}

/** What each word could mean. Every term must match a photo, so "okra oct" narrows. */
export function toTerms(q: string, crops: CropName[], zones: NamedLabel[]): SearchTerm[] {
  return wordsOf(q)
    .filter((w) => !FILLER.has(w))
    .slice(0, MAX_WORDS)
    .map((word) => ({
      word,
      cropIds: idsOf(word, crops, (c) => [c.name, c.localName, ...c.aliases]),
      zoneIds: idsOf(word, zones, (z) => [z.name, z.localName]),
      months: monthsOf(word),
      year: /^20\d\d$/.test(word) ? Number(word) : null,
    }));
}

/** Where a page of photos ends (newest day first, then kind and id, both down). */
export interface PhotoCursor {
  day: string;
  kind: string;
  photoId: bigint;
}

export function encodePhotoCursor(c: PhotoCursor): string {
  return Buffer.from(`${c.day}.${c.kind}.${c.photoId}`).toString('base64url');
}

/** Null when it isn't one of ours. */
export function decodePhotoCursor(cursor: string): PhotoCursor | null {
  const m = /^(\d{4}-\d{2}-\d{2})\.(work|harvest|record)\.(\d{1,18})$/.exec(Buffer.from(cursor, 'base64url').toString());
  return m && { day: m[1], kind: m[2], photoId: BigInt(m[3]) };
}

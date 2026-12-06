// How the book says things. Pure: no DOM, no React.
//
// IM Fell has old-style figures only: its 1 is a small-cap I and its 0 a small
// o, so "11" reads "II" and "10 fed" reads "Io fed". Nothing printed therefore
// carries a figure under twenty-one: counts are words, patches and dates are
// ordinals. Numbers that are still moving (the tally, points, line numbers)
// are written in by hand, and the hand has plain figures.

import { TRAITS, traitIndices } from '../shared/species.ts';
import type { Who } from '../shared/log.ts';

const WORDS = [
  'no',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
] as const;

const ORDINALS = [
  '',
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
  'thirteenth',
  'fourteenth',
  'fifteenth',
  'sixteenth',
  'seventeenth',
  'eighteenth',
  'nineteenth',
  'twentieth',
] as const;

const TENS = [
  '',
  '',
  'twent',
  'thirt',
  'fort',
  'fift',
  'sixt',
  'sevent',
  'eight',
  'ninet',
] as const;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** "four", "twelve", "23": a printed count. */
export const count = (n: number): string =>
  Number.isInteger(n) && n >= 0 && n < WORDS.length
    ? (WORDS[n] ?? String(n))
    : String(n);

/** First letter up. */
export const cap = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** "Four", "No": a count that begins a sentence. */
export const Count = (n: number): string => cap(count(n));

/** "fourteenth", "twenty-first", "thirtieth": a printed ordinal, to 99. */
export const ordinal = (n: number): string => {
  if (n >= 0 && n < ORDINALS.length) return ORDINALS[n] ?? String(n);
  if (n > 99 || n < 0 || !Number.isInteger(n)) return `${n}th`;
  const unit = n % 10;
  const tens = TENS[Math.floor(n / 10)] ?? '';
  return unit ? `${tens}y-${ORDINALS[unit] ?? ''}` : `${tens}ieth`;
};

/** "Patch the Fourteenth": how a patch number is printed. */
export const patchName = (no: number): string =>
  `Patch the ${cap(ordinal(no))}`;

/** "the Fifteenth": a patch named in running text. */
export const patchShort = (no: number): string => `the ${cap(ordinal(no))}`;

export const plural = (n: number, one: string, many: string): string =>
  n === 1 ? one : many;

/** "the ninth of December" from "2026-12-09". */
export const dateWords = (date: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return date;
  const month = MONTHS[Number(match[2]) - 1] ?? '';
  return `the ${ordinal(Number(match[3]))} of ${month}`;
};

/** "Wednesday" from "2026-12-09" (UTC). */
export const weekdayOf = (date: string): string => {
  const at = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(at)) return '';
  return WEEKDAYS[new Date(at).getUTCDay()] ?? '';
};

// --- mushrooms ---------------------------------------------------------------

const valueOf = (id: number, slot: number): string => {
  const t = TRAITS[slot];
  const v = traitIndices(id)[slot];
  if (t === undefined || v === undefined) return '';
  const word: string | undefined = t.values[v];
  return word ?? '';
};

/** "slate striped funnel cap": the head of a tag. */
export const shortName = (id: number): string =>
  `${valueOf(id, 1)} ${valueOf(id, 2)} ${valueOf(id, 0)} cap`;

/** ", slender stem, ringed, pores": the rest of it. */
export const restOfName = (id: number): string =>
  `, ${valueOf(id, 3)} stem, ${valueOf(id, 4)}, ${valueOf(id, 5)}`;

/** The Log's abbreviated tag as words, one per trait, in reading order. */
export type TagWord = { slot: number; word: string };

/** "slate scaly bell, crooked, bare, pores", word by word. */
export const tagWords = (id: number): TagWord[] => [
  { slot: 1, word: valueOf(id, 1) },
  { slot: 2, word: valueOf(id, 2) },
  { slot: 0, word: valueOf(id, 0) },
  { slot: 3, word: valueOf(id, 3) },
  { slot: 4, word: valueOf(id, 4) },
  { slot: 5, word: valueOf(id, 5) },
];

/** The separator printed after each tag word (after the cap, a comma). */
export const tagJoin = (index: number): string =>
  index >= 5 ? '' : index >= 2 ? ', ' : ' ';

/** "a striped funnel cap", "an ochre dome cap": for epitaphs. */
export const aMushroom = (id: number): string => {
  const marks = valueOf(id, 2);
  const lead = marks === 'plain' ? valueOf(id, 1) : marks;
  return `${articleFor(lead)} ${lead} ${valueOf(id, 0)} cap`;
};

/** "the striped funnel cap". */
export const theMushroom = (id: number): string =>
  `the ${aMushroom(id).replace(/^an? /, '')}`;

export const articleFor = (word: string): string =>
  /^[aeiou]/i.test(word) ? 'an' : 'a';

/** The colour word of a species: "slate". */
export const colourOf = (id: number): string => valueOf(id, 1);

// --- people ------------------------------------------------------------------

/** How a forager is named: old-timers plainly, everybody else as u/name. */
/**
 * How a forager who took their name out of the Log is signed. The server
 * writes exactly this in place of the name (src/server/game/keys.ts,
 * FORAGER); no Reddit name has a space in it, so it is never taken for one.
 */
export const FORAGER = 'a forager';

export const nameOf = (who: Pick<Who, 'name' | 'oldTimer'>): string =>
  who.oldTimer === true || who.name.startsWith('u/') || who.name === FORAGER
    ? who.name
    : `u/${who.name}`;

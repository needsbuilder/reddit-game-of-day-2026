// Which drafted line goes where. The lines themselves are in lines.ts (a
// human edits them); this only chooses, and always the same way for the same
// row, so a death reads the same on the stage, in the Log and on a reload.

import { hashString } from '../../shared/prng.ts';
import { traitIndices } from '../../shared/species.ts';
import {
  Count,
  aMushroom,
  cap,
  colourOf,
  plural,
  theMushroom,
} from '../words.ts';
import { EPITAPHS, SURVIVAL_LINES } from './lines.ts';
import type { Epitaph } from './lines.ts';

/** What the choice of an epitaph may depend on. */
export type DeathFacts = {
  /** A stable key for the row: its seq and flush, say. */
  key: string;
  /** How the forager is named in it. */
  who: string;
  species: number;
  /** 0 for the forager's first bite of the sitting, 1 for the second... */
  biteIndex: number;
};

const holds = (epitaph: Epitaph, facts: DeathFacts): boolean => {
  const [, , marks, , ring] = traitIndices(facts.species);
  switch (epitaph.when) {
    case undefined:
      return true;
    case 'ringed':
      return ring === 0;
    case 'bare':
      return ring === 1;
    case 'spotted':
      return marks === 1;
    case 'not spotted':
      return marks !== 1;
    case 'first bite':
      return facts.biteIndex === 0;
    case 'second bite or later':
      return facts.biteIndex > 0;
    default:
      return false;
  }
};

/** The epitaphs that may be said of this death, in file order. */
export const epitaphsFor = (facts: DeathFacts): Epitaph[] =>
  EPITAPHS.filter((epitaph) => holds(epitaph, facts));

/** Fill an epitaph's slots. */
export const fillEpitaph = (text: string, facts: DeathFacts): string =>
  text
    .replaceAll('{who}', facts.who)
    .replaceAll('{a}', aMushroom(facts.species))
    .replaceAll('{the}', theMushroom(facts.species))
    .replaceAll('{colour}', colourOf(facts.species));

/** The one epitaph for this death, filled in. */
export const epitaphFor = (facts: DeathFacts): string => {
  const usable = epitaphsFor(facts);
  const chosen = usable[hashString(`epitaph:${facts.key}`) % usable.length];
  return fillEpitaph(chosen?.text ?? '{who} has stopped foraging.', facts);
};

const startsWithName = (epitaph: Epitaph): boolean =>
  epitaph.text.startsWith('{who}');

/** A first letter put up, unless the text opens with a u/name. */
const capUnlessName = (text: string): string =>
  text.startsWith('u/') ? text : cap(text);

/**
 * The epitaph as the keeper pencils it under a Log row, where the name is
 * already signed, so the remark never names the forager again: "Said it
 * smelled fine.", "Went back for seconds.". When the row's own epitaph
 * begins with the name, it is that epitaph with the name taken off;
 * otherwise one of the epitaphs that begin with the name, chosen the same
 * way every time for the row.
 */
export const remarkFor = (facts: DeathFacts): string => {
  const usable = epitaphsFor(facts);
  const own = usable[hashString(`epitaph:${facts.key}`) % usable.length];
  const nameless = usable.filter(startsWithName);
  const chosen =
    own !== undefined && startsWithName(own)
      ? own
      : nameless[hashString(`remark:${facts.key}`) % nameless.length];
  if (chosen === undefined) return 'Has stopped foraging.';
  const rest = chosen.text.slice('{who}'.length).replace(/^[.,]?\s+/, '');
  return capUnlessName(fillEpitaph(rest, facts));
};

/** The line printed under "You lived.", the same for the same bite. */
export const survivalLineFor = (key: string): string =>
  SURVIVAL_LINES[hashString(`survival:${key}`) % SURVIVAL_LINES.length] ??
  'You live.';

/** The keeper's remark under a correct call. */
export const RIGHT_CALL_REMARK = 'And is not saying what it is.';

/**
 * The keeper's remark under a wrong call: what it took from the caller's
 * bank ("Two points the poorer."), or, when there was nothing to take, a
 * plain line in the same voice.
 */
export const wrongCallRemark = (lost: number): string =>
  lost > 0
    ? `${Count(lost)} ${plural(lost, 'point', 'points')} the poorer.`
    : 'Had nothing to lose.';

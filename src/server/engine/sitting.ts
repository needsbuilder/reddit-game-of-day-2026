// The rules of the table: what a forager may still do in their sitting, asked
// before an action is judged. The fold enforces the same rules after the fact
// (it voids what breaks them), so a route that checks here first and a Log
// that was raced past the check end up agreeing.

import type { LogEntry, Sitting } from '../../shared/log.ts';
import type { Rule } from '../../shared/rules.ts';
import { MAX_BITES, guessStatus } from './fold.ts';
import type { Fold } from './fold.ts';

/**
 * The one uid every logged-out visitor plays under. Guests share a single
 * plate per flush and their bites are not logged, so all guests together can
 * learn at most five fates the Log does not show. Never deal a guest hand by
 * a per-visitor id (a cookie-dropping script would get a fresh plate, and
 * fresh fates, on every request).
 */
export const GUEST_UID = 'guest';

export type TastingCheck =
  'ok' | 'not-in-hand' | 'already-eaten' | 'dead' | 'full';

/** May this forager eat this species now? hand is their dealt five. */
export const checkTasting = (
  sitting: Sitting,
  hand: readonly number[],
  species: number
): TastingCheck => {
  if (!hand.includes(species)) return 'not-in-hand';
  if (sitting.dead) return 'dead';
  if (sitting.eaten.includes(species)) return 'already-eaten';
  if (sitting.eaten.length >= MAX_BITES) return 'full';
  return 'ok';
};

export type CallCheck = 'ok' | 'cracked' | 'already-called' | 'not-a-theory';

/**
 * May this forager make this call now? The dead may (a posthumous call).
 * 'not-a-theory' is a guess no flush of this form could hide: it can never be
 * right and would strike nothing, so it should not cost the player their one
 * call. A guess the Log has already ruled out is still 'ok' here; whether to
 * warn about it is the route's choice (guessStatus tells).
 */
export const checkCall = (
  fold: Fold,
  sitting: Sitting,
  guess: Rule
): CallCheck => {
  if (fold.cracked) return 'cracked';
  if (sitting.called) return 'already-called';
  return guessStatus(fold, guess) === 'not-a-theory' ? 'not-a-theory' : 'ok';
};

/**
 * For account deletion and reports: the same Log with one forager's name
 * taken off it. Their rows keep species, fate and order, so the flush folds
 * exactly as before (deleting the rows instead can un-crack a closed flush
 * and move the honours). Every row of theirs gets the same anonymous who, so
 * the rules of the table still see one forager. Returns only the rows that
 * changed, ready to be written back.
 */
export const anonymiseForager = (
  entries: readonly LogEntry[],
  uid: string
): LogEntry[] => {
  const theirs = entries.filter((entry) => entry.who.uid === uid);
  const first = Math.min(...theirs.map((entry) => entry.seq));
  return theirs.map((entry): LogEntry => ({
    ...entry,
    who: { uid: `gone:${first}`, name: '[deleted]' },
  }));
};

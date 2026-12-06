// The rules of the table: what a forager may still do in their sitting, asked
// before an action is judged. The fold enforces the same rules after the fact
// (it voids what breaks them), so a route that checks here first and a Log
// that was raced past the check end up agreeing. One rule is asked here only:
// a call needs a bite first ('eat-first'). It concerns one forager's own
// rows, which never race (the server runs each player's actions under a
// lock), and leaving it out of the fold keeps every Log already written
// folding as it did.

import { MAX_BITES } from '../../shared/log.ts';
import type { LogEntry, Sitting } from '../../shared/log.ts';
import type { Rule } from '../../shared/rules.ts';
import { guessStatus, refutedBy } from './fold.ts';
import type { Fold } from './fold.ts';

/**
 * The one uid every logged-out visitor plays under. Guests do not play
 * today's flush at all: they play the day's practice flush, a puzzle of its
 * own opened from practiceSalt(salt), so nothing a guest is told says
 * anything about a real flush. One shared plate per day, dealt from the
 * practice flush's opening; their bites are judged and never logged.
 */
export const GUEST_UID = 'guest';

export type TastingCheck =
  'ok' | 'not-in-hand' | 'dead' | 'called' | 'already-eaten' | 'full';

/**
 * May this forager eat this species now? hand is the five they were dealt
 * when the sitting began (the stored hand, not a fresh deal).
 */
export const checkTasting = (
  sitting: Sitting,
  hand: readonly number[],
  species: number
): TastingCheck => {
  if (!hand.includes(species)) return 'not-in-hand';
  if (sitting.dead) return 'dead';
  if (sitting.called) return 'called';
  if (sitting.eaten.includes(species)) return 'already-eaten';
  if (sitting.eaten.length >= MAX_BITES) return 'full';
  return 'ok';
};

/**
 * 'ok', or why not. The last two are refusals of the guess, not of the
 * caller: they cost nothing and the call is still there to make.
 *   'not-a-theory'  no flush of this form could hide such a rule
 *   'ruled-out'     the Log already contradicts it; `by` is the first entry
 *                   that does ("Hester ate one and lived"), or null when it
 *                   was barred before the first entry (an earlier page of the
 *                   field guide excludes it)
 */
export type CallCheck =
  | {
      verdict:
        'ok' | 'cracked' | 'already-called' | 'eat-first' | 'not-a-theory';
    }
  | { verdict: 'ruled-out'; by: LogEntry | null };

/**
 * May this forager make this call now? Only after a bite, alive or dead
 * ('eat-first'): every call then follows a tasting with a risk in it, so a
 * handful of fresh accounts cannot settle a flush by calling alone. The dead
 * may call (a posthumous call). A guess that cannot be right is refused
 * before it is spent: a wrong call costs half the bank, so the game does not
 * take one it already knows is wrong. `by` is client-safe: it is a Log entry.
 */
export const checkCall = (
  fold: Fold,
  sitting: Sitting,
  guess: Rule
): CallCheck => {
  if (fold.cracked) return { verdict: 'cracked' };
  if (sitting.called) return { verdict: 'already-called' };
  if (sitting.eaten.length === 0) return { verdict: 'eat-first' };
  const status = guessStatus(fold, guess);
  if (status === 'not-a-theory') return { verdict: 'not-a-theory' };
  if (status === 'ruled-out') {
    return { verdict: 'ruled-out', by: refutedBy(fold, guess) };
  }
  return { verdict: 'ok' };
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

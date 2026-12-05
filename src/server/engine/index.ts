// The rule engine's public surface. Server routes import from here and nowhere
// else in this folder.
//
// Everything is pure: no Devvit, no Redis, no clock, no Math.random. Give the
// same arguments, get the same answer. Nothing exported here may be sent to a
// client except where a line below says so.
//
// TWO SECRETS OF AN INSTALLATION
//   salt     randomBytes(32).toString('hex'), written once with a
//            set-if-absent. Every random choice is keyed by it. The engine
//            throws RangeError on a salt shorter than 32 characters, so a
//            missing one cannot quietly read as ''.
//   launch   the installation's first day, 'YYYY-MM-DD' (UTC). Not secret,
//            but fixed: it is what gives a day number its weekday and tier.
//
// ONE RECORD PER FLUSH
//   const opened = openFlush({ salt, launch, day, flush }, now);
//   hSetNX(dayMeta, `open:${flush}`, JSON.stringify(opened))
//   That hSetNX is the single act of opening a flush. Every later request
//   reads the record back with parseOpenedFlush and never calls openFlush for
//   that flush again, so a deploy that changes the generator cannot change a
//   rule, a seed or a hand under the players. `opened` holds the hidden rule:
//   send a client publicFlush(opened), never the record.
//
// THE LOG
//   The seeds live in the record, not in the Log hash. Rows start at
//   FIRST_PLAYER_SEQ: seq = MAX_SEEDS + incrBy(counter, 1). Read rows with
//   parseLogEntry (src/shared/log.ts) and fold with
//     const fold = foldFlush(opened, rows);
//   on every request. Nothing derived is stored. The fold applies rows in seq
//   order whatever order they arrive in, and is the referee: a row the game
//   forbids (a bite by the dead, the same mushroom twice, a fourth bite, a
//   second call, a call after the crack) is voided where it stands
//   (Step.voided) and counts for nothing. A row that is not visible yet (seq
//   comes from incrBy, the row from a later hSet) can only make steps and
//   honours differ for a moment; the standing set never depends on order.
//   If fold.contradicted, stop and fail loudly: the Log disagrees with itself.
//
// A REQUEST
//   const sitting = sittingOf(fold, uid);           // eaten, dead, called, points
//   const hand = dealHand(opened, { salt, day, flush, uid });
//   const dots = hand.map((id) => eatPay(id, fold.standing));
//   respond with publicFlush(opened), publicFold(fold), hand, dots, sitting
//
//   POST /api/eat    checkTasting(sitting, hand, species) === 'ok', then
//                    row = judgeTasting({ rule: opened.rule, before: fold, ... })
//   POST /api/call   guess = parseRule(body.rule);
//                    checkCall(fold, sitting, guess) === 'ok', then
//                    row = judgeCall({ rule: opened.rule, before: fold, ... }).entry
//   Append the row, fold again, answer from the new fold. A per-user
//   set-if-absent lock around eat and call is still worth having; the fold
//   covers whatever gets past it.
//
//   Scores come from the fold, not from the row: sittingOf(fold, uid).banked
//   (surviving bites; 0 once dead) and .callPay (a correct call). The pay
//   stored on a row and the pay judgeCall returns are what the writer saw, and
//   can differ by a point when two requests race. For "called it with N
//   standing" show the entry's Step.standingBefore.
//
// CRACKING AND CLOSING
//   fold.cracked: close with hSetNX and open the next flush. fold.survivor is
//   then the rule and publicFold(fold) is the field-guide page (rule, tallies
//   at the crack, honours). A cracked flush takes no calls (checkCall says
//   'cracked', judgeCall throws, the fold voids one that slips in), but a
//   sitting already begun may finish its bites.
//   A closed flush's page can be re-folded at any time, provided rows are
//   never deleted: removing one forager's rows can un-crack a flush. For
//   account deletion and reports use anonymiseForager(entries, uid) and write
//   the returned rows back. (Storing publicFold(fold) at close is an equally
//   valid choice; it is plain JSON.)
//
// GUESTS
//   Logged-out visitors all play as GUEST_UID: one shared plate per flush,
//   bites not logged. Never key a guest hand by a per-visitor id, and show no
//   hand before the sitting is recorded.
//
// OLD-TIMERS AFTER THE OPENING
//   for (const k of oldTimerDripDue(opened, key, now))
//     if (hSetNX(dayMeta, `ot:${flush}:${k}`, 1)) {
//       const t = nextOldTimerTasting(opened, key, k, rows, { mayCrack: false });
//       if (t !== null) append judgeTasting({ rule: opened.rule, ... t });
//     }
//   OLD_TIMER_DRIP is the budget per tier (0 / 3 / 3). With mayCrack: false an
//   old-timer never eats the mushroom that would crack the flush. A
//   stall-breaker, if wanted: when fold.idle >= STALL_AFTER, one more tasting
//   with mayCrack: true and a k of its own (say 1000 + the last seq).
//
// Calendar
//   dayNumber(launch, atMs)           day number of an instant; day 1 = launch
//   dateOfDay(launch, day)            'YYYY-MM-DD'
//   flushTier(launch, day, flushNo)   1 | 2 | 3: weekday tier, +1 per flush
//   baseTier(weekday)                 Mon-Tue 1, Wed-Fri 2, Sat-Sun 3
//
// Opening and dealing
//   openFlush(ref, openedAt)          OpenedFlush { tier, rule, seeds, barred,
//                                     openedAt }; SECRET (it holds the rule)
//   parseOpenedFlush(unknown)         the record back from Redis, or null
//   publicFlush(opened)               { tier, seeds, openedAt } (client-safe)
//   dealHand(opened, handKey)         5 species ids (client-safe, own hand only)
//   platePreview({ salt, day })       3 species ids for the feed card (public)
//   oldTimerDripDue / nextOldTimerTasting   see above
//
// The Log
//   foldFlush(opened, rows)           Fold: standing theories, tallies, steps,
//                                     cracked, contradicted, honours, sittings
//   publicFold(fold)                  PublicFold (client-safe, JSON-safe)
//   sittingOf(fold, uid)              Sitting (client-safe for that uid)
//   checkTasting / checkCall          may this forager do this now?
//   guessStatus(fold, rule)           'not-a-theory' | 'ruled-out' | 'standing'
//   judgeTasting / judgeCall          build the Log row for an action
//   anonymiseForager(entries, uid)    rows with one forager's name removed
//   eatPay(speciesId, fold.standing)  1..5, safe to show as ink dots
//   callPay(standing)                 5 + 3 x ceil(log2(standing))
//   isTheory(tier, rule)              could a flush of this tier hide it?
//   theoryRules(tier)                 every rule a tier could hide (public:
//                                     for greying impossible chip pairs)
//   theoryCount(tier)                 how many there are (public)
//
// Shared with the client (import from src/shared, not from here): Rule,
// parseRule, describeRule, ruleKills, LogEntry, parseLogEntry, traitStats,
// Step, PublicFold, PublicFlush, Sitting, OLD_TIMERS.

import type { Tier } from '../../shared/rules.ts';
import { theorySet } from './theories.ts';

export { baseTier, dateOfDay, dayNumber, flushTier } from './calendar.ts';
export {
  FIRST_PLAYER_SEQ,
  MAX_SEEDS,
  OLD_TIMER_DRIP,
  SEED_BAND,
  foldFlush,
  nextOldTimerTasting,
  oldTimerDripDue,
  openFlush,
  parseOpenedFlush,
  publicFlush,
} from './flush.ts';
export type { FlushKey, FlushRef, OpenedFlush } from './flush.ts';
export { MAX_BITES, guessStatus, publicFold, sittingOf } from './fold.ts';
export type { Fold, GuessStatus } from './fold.ts';
export { HAND_SIZE, PLATE_SIZE, dealHand, platePreview } from './hand.ts';
export type { HandKey } from './hand.ts';
export { MIN_SALT_LENGTH } from './keyed.ts';
export { callPay, eatPay } from './scoring.ts';
export {
  GUEST_UID,
  anonymiseForager,
  checkCall,
  checkTasting,
} from './sitting.ts';
export type { CallCheck, TastingCheck } from './sitting.ts';
export { isTheory, theoryRules } from './theories.ts';
export type { Standing } from './theories.ts';
export { judgeCall, judgeTasting } from './verdict.ts';

/** After this many player tastings in a row rule nothing out, a flush has stalled. */
export const STALL_AFTER = 3;

/** How many theories a flush of this tier starts from (before barring and seeds). */
export const theoryCount = (tier: Tier): number =>
  theorySet(tier).theories.length;

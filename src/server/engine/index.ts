// The rule engine's public surface. Server routes import from here and nowhere
// else in this folder.
//
// Everything is pure: no Devvit, no Redis, no clock, no Math.random. Give the
// same arguments, get the same answer. Nothing exported here may be sent to a
// client except where a line below says so.
//
// TWO FACTS OF AN INSTALLATION
//   salt     randomBytes(32).toString('hex'), written once with a
//            set-if-absent. Secret. Every random choice is keyed by it. The
//            engine throws RangeError on a salt shorter than 32 characters,
//            so a missing one cannot quietly read as ''.
//   launch   the installation's first day, 'YYYY-MM-DD' (UTC). Not secret,
//            but fixed: it is what gives a day number its weekday and tier.
//
// THE DAY
//   day = dayNumber(launch, now): the UTC clock day, on every request. Every
//   post, old or new, is a door to today's patch; a post's own day (from its
//   postData) only chooses which past page it can show. The engine never
//   reads a post.
//
// ONE RECORD PER FLUSH
//   const opened = openFlush({ salt, launch, day, flush }, now);
//   hSetNX(dayMeta, `open:${flush}`, JSON.stringify(opened))
//   That hSetNX is the single act of opening a flush. Every later request
//   reads the record back with parseOpenedFlush and never calls openFlush for
//   that flush again, so a deploy that changes the generator cannot change a
//   rule or a seed under the players. `opened` holds the hidden rule: send a
//   client publicFlush(opened), never the record.
//
// THE LOG
//   The seeds live in the record, not in the Log hash. Rows start at
//   FIRST_PLAYER_SEQ: seq = MAX_SEEDS + incrBy(counter, 1). Read rows with
//   parseLogEntry (src/shared/log.ts) and fold with
//     const fold = foldFlush(opened, rows);
//   on every request. Nothing derived is stored. fold.entries is the whole
//   Log in seq order (seeds first), fold.steps[i] says what entries[i] did.
//   The fold applies rows in seq order whatever order they arrive in, and is
//   the referee: a row the game forbids is voided where it stands
//   (Step.voided: do not show it) and counts for nothing. Voided are
//     a bite by the dead, a bite after that forager's call, the same
//     mushroom twice, a player's fourth bite, a second call, a call after
//     the crack, and a wrong call whose guess was not standing when it
//     landed (not a theory, or already ruled out). (A call before any bite
//     is refused by checkCall and not voided by the fold: a player's eat and
//     call never race, since both run under the player's lock.)
//   A row that is not visible yet (seq comes from incrBy, the row from a
//   later hSet) can only make steps and honours differ for a moment; the
//   standing set never depends on order.
//   If fold.contradicted, stop and fail loudly: the Log disagrees with itself.
//
// OLD-TIMERS FIRST (THE DRIP)
//   On every request for a flush, before anything else:
//     for (const due of oldTimerDripDue(opened, key, rows, now)) {
//       if (!hSetNX(dayMeta, `drip:${flush}:${due.k}`, '1')) continue;
//       const t = nextOldTimerTasting(opened, key, due.k, rows,
//                                     { mayCrack: false });
//       if (t === null) break;
//       const row = judgeTasting({
//         rule: opened.rule, before: foldFlush(opened, rows), seq,
//         who: t.who, species: t.species, ts: due.at });
//       append row; rows.push(row);
//     }
//   key is { salt, day, flush }. Old-timers taste at times fixed when the
//   flush opens: the first 20 to 40 minutes in, then every 40 to 90 minutes,
//   OLD_TIMER_DRIP_MAX at most. They never crack a flush, and they stop for
//   good once DRIP_UNTIL (4) or fewer theories stand or none of them is left
//   alive; oldTimerDripDue is then empty. Date each row ts: due.at, so a
//   patch nobody opened for six hours shows tastings spread over those
//   hours; a tasting already in rows with that ts is not offered again. The
//   drip needs no scheduler job of its own: a patch nobody requests has
//   nobody to notice the gap, and the first request catches it up.
//   What it buys: after the drip one visitor can crack the flush alone (the
//   DRIP rows of tools/sim/balance.ts say how often).
//
// A SITTING
//   One per player per day: one hand of five, up to MAX_BITES bites, at most
//   one call. It belongs to the flush that was open when it began, and stays
//   there: if that flush cracks meanwhile, the player finishes the hand
//   against the old flush. So a player's sitting, hand, dots, bites and call
//   are always worked out on the fold of the sitting's own flush, whatever
//   flush the patch has moved on to.
//   To begin one:
//     const fold = foldFlush(opened, rows);            // the open flush, now
//     const hand = dealHand(fold, { salt, day, flush, uid });
//     set-if-absent  user:{uid}:{day}  =  JSON { flush, hand }
//   and from then on read the stored record (parseHand(record.hand)); never
//   deal again. The stored record is also what makes it one sitting a day:
//   the fold only knows one flush. The hand is built from the Log as it stood at that moment,
//   so a later deal gives a different five. dealHand sees no rule: it takes
//   the fold, which is made of public facts, and the salt. Under every
//   theory standing at the deal the five hold at least 2 safe and 1 deadly,
//   at least two of them pay 3 dots or more, none is already in the Log, and
//   with DRIP_UNTIL or fewer theories standing the five can finish the job.
//   (src/server/engine/hand.ts has the full list and what happens when it
//   cannot all be had, which in measurement is never.)
//
// A REQUEST
//   const sitting = sittingOf(fold, uid);
//     // { eaten, dead, called, banked, callPay, lost }
//   const dots = hand.map((id) => eatPay(id, fold.standing));  // as of now
//   respond with publicFlush(opened), publicFold(fold), hand, dots, sitting,
//   dayPoints(sitting), bitesLeft(sitting)
//
//   POST /api/eat    checkTasting(sitting, hand, species) === 'ok', then
//                    row = judgeTasting({ rule: opened.rule, before: fold, ... })
//   POST /api/call   guess = parseRule(body.rule);
//                    check = checkCall(fold, sitting, guess);
//                    check.verdict === 'ok', then
//                    row = judgeCall({ rule: opened.rule, before: fold, ... }).entry
//   Append the row, fold again, answer from the new fold. A per-user
//   set-if-absent lock around eat and call is still worth having; the fold
//   covers whatever gets past it. If the step of the row just written comes
//   back voided, the action was refused after the fact (somebody's row landed
//   first): answer with the check as it reads against the new fold.
//
//   checkTasting says 'ok' | 'not-in-hand' | 'dead' | 'called' |
//   'already-eaten' | 'full'. checkCall's verdict is 'ok' | 'cracked' |
//   'already-called' | 'eat-first' | 'not-a-theory' | 'ruled-out'.
//   'eat-first': a call needs at least one bite of the sitting, alive or
//   dead, so that every call follows a public tasting with a risk in it (a
//   free call would let a few fresh accounts settle a flush). The last two
//   refuse the
//   guess, not the caller, and cost nothing: 'not-a-theory' is a sentence no
//   flush of this form could hide; 'ruled-out' comes with `by`, the first Log
//   entry that contradicts the guess (client-safe; "Hester ate one and
//   lived"), or by: null when the field guide already excludes it (barred).
//
// SCORES AND THE STAKE
//   A surviving bite banks its dots. Dying empties the bank. A call comes
//   after at least one bite and ends the sitting: nothing is eaten after it. A correct call pays
//   callPay(theories standing); a wrong one is published struck through
//   (ruled out for everyone) and halves the caller's bank, rounded down
//   (sitting.lost is what it took). The dead may still call once: nothing to
//   lose, paid if right. The day's score is
//     dayPoints(sitting) = sitting.banked + sitting.callPay
//   always read from the fold, never from a row: the pay stored on a row and
//   the pay judgeCall returns are what the writer saw, and can differ by a
//   point when two requests race. For "called it with N standing" show the
//   entry's Step.standingBefore.
//
// CRACKING AND CLOSING
//   fold.cracked: close with hSetNX and open the next flush. fold.survivor is
//   then the rule and publicFold(fold) is the field-guide page (rule, tallies
//   at the crack, honours): plain JSON, stored at close and kept. A flush may
//   crack within a few bites; that is fine, and there is no close by Log
//   length. A cracked flush takes no calls (checkCall says 'cracked',
//   judgeCall throws, the fold voids one that slips in), but a sitting
//   already begun may finish its bites.
//   Log rows hold a uid and a name and nothing else of a person, and go when
//   the day's keys expire (30 days); the stored page is what stays. To take
//   one forager's name off a Log that is still wanted, use
//   anonymiseForager(entries, uid) and write the returned rows back; deleting
//   rows instead can un-crack a flush.
//
// GUESTS
//   Logged-out visitors do not play today's flush: every fate a guest is told
//   off the Log would be a fate of the hidden rule told to nobody in
//   particular, without limit. They play the day's practice flush instead, a
//   puzzle of its own, opened exactly like a real one but keyed by a salt of
//   its own:
//     const practice = openFlush(
//       { salt: practiceSalt(salt), launch, day, flush: 1 }, dayStart);
//   It shares nothing with any real rule. Its seeds are its Log. All guests
//   play as GUEST_UID from one plate a day, dealt from its opening,
//     dealHand(foldFlush(practice, []),
//              { salt: practiceSalt(salt), day, flush: 1, uid: GUEST_UID })
//   and their bites are judged against its rule and written nowhere. Once a
//   guest's practice sitting is over (dead, or no bites left) the practice
//   rule is told to them (SittingState.practiceRule): it is the one hidden
//   rule that ever leaves the server while its flush is open, and it says
//   nothing about any real rule.
//
// STALL-BREAKER (optional; the hook is unchanged)
//   When fold.idle >= STALL_AFTER (player tastings in a row that ruled
//   nothing out), one more old-timer tasting with mayCrack: true and a k of
//   its own (say 1000 + the last seq):
//     nextOldTimerTasting(opened, key, k, rows, { mayCrack: true })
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
//   dealHand(fold, handKey)           5 species ids (client-safe, own hand only)
//   practiceSalt(salt)                the salt of the day's practice flush
//   parseHand(unknown)                a stored hand back from Redis, or null
//   platePreview({ salt, day })       3 species ids for the feed card (public)
//   oldTimerDripDue(opened, key, rows, atMs)      DripDue { k, at }[]
//   nextOldTimerTasting(opened, key, k, rows, { mayCrack })
//                                     { who, species } | null
//
// The Log
//   foldFlush(opened, rows)           Fold: entries, standing theories,
//                                     tallies, steps, cracked, contradicted,
//                                     honours, sittings, idle
//   publicFold(fold)                  PublicFold (client-safe, JSON-safe)
//   sittingOf(fold, uid)              Sitting (client-safe for that uid)
//   dayPoints(sitting)                banked + callPay
//   bitesLeft(sitting)                0..MAX_BITES
//   checkTasting(sitting, hand, species)          may this forager eat this?
//   checkCall(fold, sitting, guess)   CallCheck { verdict, by? }
//   guessStatus(fold, rule)           'not-a-theory' | 'ruled-out' | 'standing'
//   refutedBy(fold, rule)             the first entry that contradicts it
//   judgeTasting / judgeCall          build the Log row for an action
//   anonymiseForager(entries, uid)    rows with one forager's name removed
//   eatPay(speciesId, fold.standing)  1..5, safe to show as ink dots
//   callPay(standing)                 5 + 3 x ceil(log2(standing))
//   isTheory(tier, rule)              could a flush of this tier hide it?
//   theoryRules(tier)                 every rule a tier could hide (public:
//                                     for greying impossible chip pairs)
//   theoryCount(tier)                 how many there are: 21 / 266 / 134
//
// Shared with the client (import from src/shared, not from here): Rule,
// parseRule, describeRule ("Deadly if it is slate and has no ring."),
// chipLabel(literal), callChips(), traitChips(trait), ruleJoiner(tier),
// ruleKills, LogEntry, parseLogEntry, traitStats, Step, PublicFold,
// PublicFlush, Sitting, dayPoints, bitesLeft, MAX_BITES, OLD_TIMERS.

import type { Tier } from '../../shared/rules.ts';
import { derivedSalt } from './keyed.ts';
import { theorySet } from './theories.ts';

export { baseTier, dateOfDay, dayNumber, flushTier } from './calendar.ts';
export {
  DRIP_UNTIL,
  FIRST_PLAYER_SEQ,
  MAX_SEEDS,
  OLD_TIMER_DRIP_MAX,
  SEED_BAND,
  foldFlush,
  nextOldTimerTasting,
  oldTimerDripDue,
  openFlush,
  parseOpenedFlush,
  publicFlush,
} from './flush.ts';
export type { DripDue, FlushKey, FlushRef, OpenedFlush } from './flush.ts';
export { guessStatus, publicFold, refutedBy, sittingOf } from './fold.ts';
export type { Fold, GuessStatus } from './fold.ts';
export {
  HAND_SIZE,
  PLATE_SIZE,
  dealHand,
  parseHand,
  platePreview,
} from './hand.ts';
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
export { MAX_BITES, bitesLeft, dayPoints } from '../../shared/log.ts';

/** After this many player tastings in a row rule nothing out, a flush has stalled. */
export const STALL_AFTER = 3;

/** How many theories a flush of this tier starts from (before barring and seeds). */
export const theoryCount = (tier: Tier): number =>
  theorySet(tier).theories.length;

/**
 * The salt of the day's practice flush, the one logged-out visitors play. It
 * is SECRET like the salt: it keys the practice rule.
 */
export const practiceSalt = (salt: string): string =>
  derivedSalt(salt, 'practice');

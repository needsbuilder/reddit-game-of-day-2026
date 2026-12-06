// Logged-out visitors. They do not play today's flush: a fate told to a
// guest is told to nobody in particular, as often as anybody likes to ask,
// and five of them name the rule of most tier 1 flushes. Guests play the
// day's practice flush instead: opened by the engine exactly like a real
// flush (same day, same tier as the day's first) but keyed by a salt of its
// own (practiceSalt), so it is a puzzle of its own and shares nothing with
// any real rule. Its seeds are its Log.
//
// All guests play as GUEST_UID from one plate a day, dealt from the practice
// flush's opening. A guest's bites are judged against the practice rule and
// written nowhere: not to any Log, not to the board, not to any key. Their
// sitting lives in a token the client carries, and the server believes none
// of it: on every request the bites are replayed through the practice fold
// (at most three, no repeats, none after a death), so fates and dots are the
// server's own. The practice flush is stored once a day (hSetNX), so a
// deploy cannot change it under a guest; if the store will not take it, it
// is worked out again, which gives the same flush.

import type { Bite, GuestSitting } from '../../shared/api.ts';
import { parseGuest } from '../../shared/api.ts';
import type { LogEntry, Sitting } from '../../shared/log.ts';
import {
  GUEST_UID,
  MAX_SEEDS,
  checkTasting,
  dealHand,
  foldFlush,
  judgeTasting,
  openFlush,
  parseOpenedFlush,
  practiceSalt,
  sittingOf,
} from '../engine/index.ts';
import type { OpenedFlush } from '../engine/index.ts';
import { describeError } from './errors.ts';
import { DAY, KEYS, dayStartMs } from './keys.ts';
import type { Deps, FlushView, Patch } from './patch.ts';
import { parseJson } from './records.ts';
import { bitesOf } from './state.ts';

/** The practice flush's number, in its own key space and in guest tokens. */
export const PRACTICE_FLUSH = 1;

/** A guest's sitting, replayed. */
export type GuestSeat = {
  /** The token as the server accepts it: only the bites that stand. */
  token: GuestSitting;
  /** The practice flush with this guest's bites folded in as its Log. */
  view: FlushView;
  hand: number[];
  sitting: Sitting;
  bites: Bite[];
};

const practiceRef = (patch: Pick<Patch, 'cfg' | 'day'>) => ({
  salt: practiceSalt(patch.cfg.salt),
  launch: patch.cfg.launch,
  day: patch.day,
  flush: PRACTICE_FLUSH,
});

/**
 * The day's practice flush: the stored one, or a fresh one stored now. A
 * store that refuses the write costs nothing: the flush is worked out again
 * from the same facts, so it is the same flush.
 */
export const practiceOf = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day' | 'meta'>
): Promise<OpenedFlush> => {
  const stored = parseOpenedFlush(parseJson(patch.meta[DAY.practice]));
  if (stored !== null) return stored;
  const fresh = openFlush(
    practiceRef(patch),
    dayStartMs(patch.cfg.launch, patch.day)
  );
  const key = KEYS.day(patch.day);
  try {
    await deps.store.hSetNX(key, DAY.practice, JSON.stringify(fresh));
    const text = await deps.store.hGet(key, DAY.practice);
    const back = parseOpenedFlush(parseJson(text));
    if (text !== undefined && back !== null) {
      patch.meta[DAY.practice] = text;
      return back;
    }
  } catch (error) {
    console.error(
      `[guest] the practice flush was not stored: ${describeError(error)}`
    );
  }
  return fresh;
};

/** The one plate every guest of a day shares. */
export const guestHand = (
  patch: Pick<Patch, 'cfg' | 'day'>,
  practice: OpenedFlush
): number[] =>
  dealHand(foldFlush(practice, []), {
    salt: practiceSalt(patch.cfg.salt),
    day: patch.day,
    flush: PRACTICE_FLUSH,
    uid: GUEST_UID,
  });

/**
 * Replay a guest's claimed bites through the practice fold. A bite the
 * table would not allow ends the replay: it and everything after it are
 * dropped. Nothing of the token is believed but the species and their order.
 */
export const replayGuest = (
  patch: Pick<Patch, 'cfg' | 'day'>,
  practice: OpenedFlush,
  claimed: GuestSitting
): GuestSeat => {
  const hand = guestHand(patch, practice);
  const rows: LogEntry[] = [];
  let fold = foldFlush(practice, rows);
  for (const bite of claimed.bites) {
    const sitting = sittingOf(fold, GUEST_UID);
    if (checkTasting(sitting, hand, bite.species) !== 'ok') break;
    rows.push(
      judgeTasting({
        rule: practice.rule,
        before: fold,
        seq: MAX_SEEDS + rows.length + 1,
        who: { uid: GUEST_UID, name: 'you' },
        species: bite.species,
        ts: practice.openedAt,
      })
    );
    fold = foldFlush(practice, rows);
  }
  const bites = bitesOf(fold, GUEST_UID);
  return {
    token: {
      day: patch.day,
      flush: PRACTICE_FLUSH,
      bites: bites.map((bite) => ({ species: bite.species, pay: bite.pay })),
    },
    view: { flush: PRACTICE_FLUSH, opened: practice, rows, fold },
    hand,
    sitting: sittingOf(fold, GUEST_UID),
    bites,
  };
};

/**
 * The guest's seat for a token, or null when the token is missing,
 * malformed, from another day, or not for the practice flush.
 */
export const seatGuest = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day' | 'meta'>,
  text: string | null
): Promise<GuestSeat | null> => {
  const claimed = parseGuest(text);
  if (claimed === null || claimed.day !== patch.day) return null;
  if (claimed.flush !== PRACTICE_FLUSH) return null;
  return replayGuest(patch, await practiceOf(deps, patch), claimed);
};

/** A fresh guest sitting: today's practice plate, no bites yet. */
export const newGuestSitting = (patch: Pick<Patch, 'day'>): GuestSitting => ({
  day: patch.day,
  flush: PRACTICE_FLUSH,
  bites: [],
});

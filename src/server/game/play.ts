// What a visitor can do at the patch: sit down, eat, call it. (Sharing is in
// share.ts.)
//
// Each action runs the pass (patch.ts), checks that the request names the
// day and the flush of the sitting it was made from (or answers 'stale' and
// does nothing), checks the move against the fold, writes at most one Log
// row, and answers with the complete state read afresh. The row is the
// commit point: until it is written nothing has happened, and once it is
// written everything else (score, board, streak, life list, the crack and
// the next flush) follows from the Log on the next read by anybody. The
// move is checked and judged on the Log exactly as it stands when the row is
// committed (patch.ts, appendRow), so a row of somebody else's that lands
// first is taken into account, never overtaken.
//
// An eat and a call each run under the player's lock from start to finish,
// the last read included. What the action answers (its outcome) is
// read off the very fold the state beside it was built from: the player's
// own row is looked up in it by seq. So the two always agree. (Rows are
// published in seq order, so no row of somebody else's can land before the
// player's after it was written; the fold would cope if one did.)

import type {
  CallOutcome,
  CallRequest,
  EatOutcome,
  EatRequest,
  PatchState,
  ShareRequest,
} from '../../shared/api.ts';
import { encodeGuest } from '../../shared/api.ts';
import type { LogEntry } from '../../shared/log.ts';
import type { Rule } from '../../shared/rules.ts';
import {
  GUEST_UID,
  checkCall,
  checkTasting,
  dealHand,
  foldFlush,
  judgeCall,
  judgeTasting,
  sittingOf,
} from '../engine/index.ts';
import type { CallCheck, Fold } from '../engine/index.ts';
import type { ViewerId } from '../reddit.ts';
import {
  PRACTICE_FLUSH,
  newGuestSitting,
  replayGuest,
  seatGuest,
} from './guest.ts';
import { FORAGER, KEYS, LOG, NAMES, SIT } from './keys.ts';
import { appendRow, loadPatch } from './patch.ts';
import type { Deps, Patch, RowPlan } from './patch.ts';
import {
  readSeat,
  renewForager,
  saveFace,
  touchDay,
  withLock,
} from './player.ts';
import type { Seat } from './player.ts';
import { parseFace, parseSittingRecord } from './records.ts';
import type { SittingRecord } from './records.ts';
import { readFull, readState } from './read.ts';
import type { Req } from './read.ts';
import { lineAt, unnameLine } from './state.ts';
import { describeError } from './errors.ts';

/** An eat as the request names it: the mushroom and the sitting it is for. */
export type EatMove = Pick<EatRequest, 'species' | 'day' | 'flush'>;
/** A call as the request names it. */
export type CallMove = CallRequest;
/** A share as the request names it. */
export type ShareMove = ShareRequest;

// --- sitting down -----------------------------------------------------------------

/**
 * Begin today's sitting: deal the viewer's hand against the flush that is
 * open now and store it. Calling it again changes nothing. The hSetNX is what
 * makes it one sitting a day: two taps deal twice and store once.
 */
export const startSitting = async (
  deps: Deps,
  req: Req
): Promise<PatchState> => {
  const { viewer } = req;
  if (viewer === null) {
    // A guest's sitting is only a token: today's practice plate, and no
    // bites yet.
    const patch = await loadPatch(deps, req.now);
    const seat = await seatGuest(deps, patch, req.guest);
    const guest = encodeGuest(seat?.token ?? newGuestSitting(patch));
    return readState(deps, { ...req, guest });
  }
  // Under the player's lock, like every other forage: sitting down is
  // written into their record (renewForager), and the record is only ever
  // written under the lock.
  return withLock(deps, viewer.uid, req.now, async () => {
    const { store } = deps;
    const patch = await loadPatch(deps, req.now);
    const key = KEYS.sittings(patch.day);
    const field = SIT.sitting(viewer.uid);
    const existing = await store.hGet(key, field);
    if (parseSittingRecord(existing) === null) {
      // A hand is dealt against an open flush. This one is cracked and the
      // store has not let it be closed yet: the player tries again in a
      // moment.
      if (patch.closing) {
        throw new Error('the open flush is cracked and not yet closed');
      }
      // The hash gets its expiry before the record that names the player.
      await touchDay(deps, patch, req.now);
      const record: SittingRecord = {
        flush: patch.open.flush,
        hand: dealHand(patch.open.fold, {
          salt: patch.cfg.salt,
          day: patch.day,
          flush: patch.open.flush,
          uid: viewer.uid,
        }),
        at: req.now,
      };
      const text = JSON.stringify(record);
      // An unreadable record is replaced; a missing one is raced for.
      if (existing === undefined) await store.hSetNX(key, field, text);
      else await store.hSet(key, { [field]: text });
      // Their name and avatar for the day's Log, asking Reddit for the
      // avatar if the request did not bring one. Only here, once: if this is
      // lost, the next read saves the name without it (read.ts).
      await saveFace(deps, patch, viewer, req.now, true);
      // Sitting down is foraging: what the player keeps lives 30 days from
      // now, and their record says so.
      try {
        await renewForager(deps, viewer.uid, req.now);
      } catch (error) {
        console.error(
          `[play] a forager's expiries were not renewed: ${describeError(error)}`
        );
      }
    }
    await touchDay(deps, patch, req.now);
    return (await readFull(deps, req, true)).state;
  });
};

// --- eating -----------------------------------------------------------------------

// What an action did under the lock, before the state is read: the seq of
// the row it wrote, or why it wrote none.
type Tried<Refusal> = { seq: number } | { refused: Refusal };

// The name a player's rows of today are signed with: theirs, or FORAGER once
// they have taken their name out of the Log (forget.ts).
const signedAs = async (
  deps: Deps,
  patch: Pick<Patch, 'day'>,
  viewer: ViewerId
): Promise<string> => {
  const face = parseFace(
    await deps.store.hGet(KEYS.names(patch.day), NAMES.forager(viewer.uid))
  );
  return face !== null && face.name === FORAGER && face.avatar === null
    ? FORAGER
    : viewer.name;
};

// Write one player's row to their flush's Log, planned on the Log as it
// stands at the commit. Answers its seq, or the plan's refusal.
const commit = async <R>(
  deps: Deps,
  patch: Patch,
  seat: Seat,
  now: number,
  plan: (rows: LogEntry[], seq: number) => RowPlan<R>
): Promise<Tried<R>> => {
  // The day's hashes that name this player get their expiry before the row
  // that names them is written.
  await touchDay(deps, patch, now);
  const added = await appendRow(
    deps,
    patch.cfg,
    patch.day,
    seat.view.flush,
    now,
    plan
  );
  return 'refused' in added
    ? { refused: added.refused }
    : { seq: added.row.seq };
};

// A row and what it did, in a fold. null if it is not there or was voided.
const standingRow = (fold: Fold, seq: number) => {
  const at = fold.entries.findIndex((e) => e.seq === seq);
  const entry = fold.entries[at];
  const step = fold.steps[at];
  if (entry === undefined || step === undefined || step.voided) return null;
  return { entry, step };
};

// A guest's bite, at the practice flush: judged by replaying their token
// with the bite added, and written nowhere.
const eatAsGuest = async (
  deps: Deps,
  req: Req,
  move: EatMove
): Promise<{ state: PatchState; eat: EatOutcome }> => {
  const { species } = move;
  const patch = await loadPatch(deps, req.now);
  // A guest's practice plate is the day's, and always flush 1.
  if (move.day !== patch.day || move.flush !== PRACTICE_FLUSH) {
    return { state: await readState(deps, req), eat: { verdict: 'stale' } };
  }
  const seat = await seatGuest(deps, patch, req.guest);
  if (seat === null) {
    return {
      state: await readState(deps, { ...req, guest: null }),
      eat: { verdict: 'no-sitting' },
    };
  }
  const check = checkTasting(seat.sitting, seat.hand, species);
  if (check !== 'ok') {
    return {
      state: await readState(deps, { ...req, guest: encodeGuest(seat.token) }),
      eat: { verdict: check },
    };
  }
  const after = replayGuest(patch, seat.view.opened, {
    ...seat.token,
    bites: [...seat.token.bites, { species, pay: 0 }],
  });
  const { fold } = after.view;
  const at = fold.entries.findIndex(
    (e) => e.kind === 'eat' && e.who.uid === GUEST_UID && e.species === species
  );
  const entry = fold.entries[at];
  const step = fold.steps[at];
  const state = await readState(deps, {
    ...req,
    guest: encodeGuest(after.token),
  });
  if (entry === undefined || step === undefined || entry.kind !== 'eat') {
    return { state, eat: { verdict: 'already-eaten' } };
  }
  return {
    state,
    eat: {
      verdict: 'ok',
      species,
      fate: entry.fate,
      pay: step.pay,
      eliminated: step.eliminated,
      cracked: fold.crackedAt?.seq === entry.seq,
    },
  };
};

// The check and the commit of an eat.
const tryEat = async (
  deps: Deps,
  req: Req,
  viewer: ViewerId,
  move: EatMove
): Promise<Tried<EatOutcome>> => {
  const { species } = move;
  const patch = await loadPatch(deps, req.now);
  if (move.day !== patch.day) return { refused: { verdict: 'stale' } };
  const seat = await readSeat(deps, patch, viewer.uid);
  if (seat === null) return { refused: { verdict: 'no-sitting' } };
  if (seat.record.flush !== move.flush) {
    return { refused: { verdict: 'stale' } };
  }
  const { view, record } = seat;
  const first = checkTasting(
    sittingOf(view.fold, viewer.uid),
    record.hand,
    species
  );
  if (first !== 'ok') return { refused: { verdict: first } };
  const name = await signedAs(deps, patch, viewer);
  return commit<EatOutcome>(deps, patch, seat, req.now, (rows, seq) => {
    const fold = foldFlush(view.opened, rows);
    const check = checkTasting(
      sittingOf(fold, viewer.uid),
      record.hand,
      species
    );
    if (check !== 'ok') return { refused: { verdict: check } };
    return {
      field: LOG.row(seq),
      row: judgeTasting({
        rule: view.opened.rule,
        before: fold,
        seq,
        who: { uid: viewer.uid, name },
        species,
        ts: req.now,
      }),
    };
  });
};

// What the bite did, read off the fold the state was built from.
const eatOutcome = (
  seat: Seat | null,
  uid: string,
  seq: number,
  species: number
): EatOutcome => {
  if (seat === null) return { verdict: 'no-sitting' };
  const { fold } = seat.view;
  const mine = standingRow(fold, seq);
  if (mine === null || mine.entry.kind !== 'eat') {
    // Refused after the fact: somebody's row landed first.
    const again = checkTasting(sittingOf(fold, uid), seat.record.hand, species);
    return { verdict: again === 'ok' ? 'already-eaten' : again };
  }
  return {
    verdict: 'ok',
    species,
    fate: mine.entry.fate,
    pay: mine.step.pay,
    eliminated: mine.step.eliminated,
    cracked: fold.crackedAt?.seq === seq,
  };
};

/** Eat one mushroom of the viewer's hand. */
export const eat = async (
  deps: Deps,
  req: Req,
  move: EatMove
): Promise<{ state: PatchState; eat: EatOutcome }> => {
  const { viewer } = req;
  if (viewer === null) return eatAsGuest(deps, req, move);
  return withLock(deps, viewer.uid, req.now, async () => {
    const tried = await tryEat(deps, req, viewer, move);
    const { state, seat } = await readFull(deps, req, true);
    return {
      state,
      eat:
        'seq' in tried
          ? eatOutcome(seat, viewer.uid, tried.seq, move.species)
          : tried.refused,
    };
  });
};

// --- calling it -----------------------------------------------------------------------

const refusal = (fold: Fold, check: CallCheck): CallOutcome => {
  if (check.verdict === 'ruled-out') {
    return {
      verdict: 'ruled-out',
      by: check.by === null ? null : lineAt(fold, check.by.seq),
    };
  }
  // 'ok' cannot reach here; if it did, the call would be spent twice.
  return {
    verdict: check.verdict === 'ok' ? 'already-called' : check.verdict,
  };
};

// The check and the commit of a call.
const tryCall = async (
  deps: Deps,
  req: Req,
  viewer: ViewerId,
  move: CallMove
): Promise<Tried<CallOutcome>> => {
  const guess = move.rule;
  const patch = await loadPatch(deps, req.now);
  if (move.day !== patch.day) return { refused: { verdict: 'stale' } };
  const seat = await readSeat(deps, patch, viewer.uid);
  if (seat === null) return { refused: { verdict: 'no-sitting' } };
  if (seat.record.flush !== move.flush) {
    return { refused: { verdict: 'stale' } };
  }
  const { view } = seat;
  // A sitting cannot move to the new flush, and a closed one has published
  // its rule: there is nothing left to call. (One that is cracked and not
  // yet closed says so in its fold, and checkCall refuses it.)
  if (seat.closed) return { refused: { verdict: 'cracked' } };
  const first = checkCall(view.fold, sittingOf(view.fold, viewer.uid), guess);
  if (first.verdict !== 'ok') return { refused: refusal(view.fold, first) };
  const name = await signedAs(deps, patch, viewer);
  return commit<CallOutcome>(deps, patch, seat, req.now, (rows, seq) => {
    const fold = foldFlush(view.opened, rows);
    const check = checkCall(fold, sittingOf(fold, viewer.uid), guess);
    if (check.verdict !== 'ok') return { refused: refusal(fold, check) };
    return {
      field: LOG.row(seq),
      row: judgeCall({
        rule: view.opened.rule,
        before: fold,
        seq,
        who: { uid: viewer.uid, name },
        guess,
        ts: req.now,
      }).entry,
    };
  });
};

// What the call did, read off the fold the state was built from.
const callOutcome = (
  seat: Seat | null,
  uid: string,
  seq: number,
  guess: Rule
): CallOutcome => {
  if (seat === null) return { verdict: 'no-sitting' };
  const { fold } = seat.view;
  const mine = standingRow(fold, seq);
  if (mine === null || mine.entry.kind !== 'call') {
    // Refused after the fact (the flush cracked first, or the guess was
    // ruled out first): nothing was spent, and the answer says why.
    return refusal(fold, checkCall(fold, sittingOf(fold, uid), guess));
  }
  return {
    verdict: 'ok',
    correct: mine.entry.correct,
    pay: mine.step.pay,
    lost: sittingOf(fold, uid).lost,
    standingBefore: mine.step.standingBefore,
  };
};

/**
 * Call it: name the rule. One a day, and it ends the sitting. A guess that
 * cannot be right is refused and costs nothing; a wrong one is struck through
 * for everyone and halves the caller's bank; a right one pays.
 */
export const call = async (
  deps: Deps,
  req: Req,
  move: CallMove
): Promise<{ state: PatchState; call: CallOutcome }> => {
  const { viewer } = req;
  if (viewer === null) {
    return {
      state: await readState(deps, req),
      call: { verdict: 'login-required' },
    };
  }
  return withLock(deps, viewer.uid, req.now, async () => {
    const tried = await tryCall(deps, req, viewer, move);
    const { state, seat, unname } = await readFull(deps, req, true);
    const outcome =
      'seq' in tried
        ? callOutcome(seat, viewer.uid, tried.seq, move.rule)
        : tried.refused;
    // The line that rules a guess out may be a forgotten forager's.
    return {
      state,
      call:
        outcome.verdict === 'ruled-out' && outcome.by !== null
          ? { verdict: 'ruled-out', by: unnameLine(outcome.by, unname) }
          : outcome,
    };
  });
};

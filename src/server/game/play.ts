// What a visitor can do at the patch: sit down, eat, call it, share.
//
// Each action runs the pass (patch.ts), checks the move against the fold,
// writes at most one Log row, and answers with the complete state read
// afresh. The row is the commit point: until it is written nothing has
// happened, and once it is written everything else (score, board, streak,
// life list, the crack and the next flush) follows from the Log on the next
// read by anybody.
//
// An eat, a call and a share each run under the player's lock from start to
// finish, the last read included. What the action answers (its outcome) is
// read off the very fold the state beside it was built from: the player's
// own row is looked up in it by seq. So the two always agree, even when a row
// of somebody else's with an earlier seq landed in between and changed what
// the player's row was worth, or voided it.

import type {
  CallOutcome,
  EatOutcome,
  PatchState,
  ShareOutcome,
} from '../../shared/api.ts';
import { encodeGuest } from '../../shared/api.ts';
import type { LogEntry } from '../../shared/log.ts';
import type { Rule } from '../../shared/rules.ts';
import {
  GUEST_UID,
  checkCall,
  checkTasting,
  dealHand,
  judgeCall,
  judgeTasting,
  sittingOf,
} from '../engine/index.ts';
import type { CallCheck, Fold } from '../engine/index.ts';
import type { ViewerId } from '../reddit.ts';
import { GameError, describeError } from './errors.ts';
import { newGuestSitting, replayGuest, seatGuest } from './guest.ts';
import { DAY, KEYS, LOG, SIT } from './keys.ts';
import { loadPatch, nextSeq } from './patch.ts';
import type { Deps, FlushView, Patch } from './patch.ts';
import { persist } from './persist.ts';
import { readSeat, saveFace, touchDay, withLock } from './player.ts';
import type { Seat } from './player.ts';
import { parseSittingRecord, parseUserState } from './records.ts';
import type { SittingRecord } from './records.ts';
import { readFull, readState, shareStanding } from './read.ts';
import type { Req } from './read.ts';
import { lineAt, playerSittingState } from './state.ts';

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
  const { store } = deps;
  const patch = await loadPatch(deps, req.now);
  const { viewer } = req;

  if (viewer === null) {
    // A guest's sitting is only a token: today's practice plate, and no
    // bites yet.
    const seat = await seatGuest(deps, patch, req.guest);
    const guest = encodeGuest(seat?.token ?? newGuestSitting(patch));
    return readState(deps, { ...req, guest });
  }

  const key = KEYS.sittings(patch.day);
  const field = SIT.sitting(viewer.uid);
  const existing = await store.hGet(key, field);
  if (parseSittingRecord(existing) === null) {
    // A hand is dealt against an open flush. This one is cracked and the
    // store has not let it be closed yet: the player tries again in a moment.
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
    // Their name and avatar for the day's Log, asking Reddit for the avatar
    // if the request did not bring one. Only here, once: if this is lost,
    // the next read saves the name without it (read.ts).
    await saveFace(deps, patch, viewer, req.now, true);
  }
  await touchDay(deps, patch, req.now);
  return readState(deps, req);
};

// --- eating -----------------------------------------------------------------------

// What an action did under the lock, before the state is read: the seq of
// the row it wrote, or why it wrote none.
type Tried<Refusal> = { seq: number } | { refused: Refusal };

// Write one player's row to their flush's Log. Answers its seq.
const commit = async (
  deps: Deps,
  patch: Patch,
  view: FlushView,
  now: number,
  judge: (seq: number) => LogEntry
): Promise<number> => {
  // The day's hashes that name this player get their expiry before the row
  // that names them is written.
  await touchDay(deps, patch, now);
  const seq = await nextSeq(deps.store, patch.cfg, patch.day, view.flush, now);
  await deps.store.hSet(KEYS.log(patch.day, view.flush), {
    [LOG.row(seq)]: JSON.stringify(judge(seq)),
  });
  return seq;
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
  species: number
): Promise<{ state: PatchState; eat: EatOutcome }> => {
  const patch = await loadPatch(deps, req.now);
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
  species: number
): Promise<Tried<EatOutcome>> => {
  const patch = await loadPatch(deps, req.now);
  const seat = await readSeat(deps, patch, viewer.uid);
  if (seat === null) return { refused: { verdict: 'no-sitting' } };
  const { view, record } = seat;
  const check = checkTasting(
    sittingOf(view.fold, viewer.uid),
    record.hand,
    species
  );
  if (check !== 'ok') return { refused: { verdict: check } };
  const seq = await commit(deps, patch, view, req.now, (at) =>
    judgeTasting({
      rule: view.opened.rule,
      before: view.fold,
      seq: at,
      who: { uid: viewer.uid, name: viewer.name },
      species,
      ts: req.now,
    })
  );
  return { seq };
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
  species: number
): Promise<{ state: PatchState; eat: EatOutcome }> => {
  const { viewer } = req;
  if (viewer === null) return eatAsGuest(deps, req, species);
  return withLock(deps, viewer.uid, req.now, async () => {
    const tried = await tryEat(deps, req, viewer, species);
    const { state, seat } = await readFull(deps, req, true);
    return {
      state,
      eat:
        'seq' in tried
          ? eatOutcome(seat, viewer.uid, tried.seq, species)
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
  guess: Rule
): Promise<Tried<CallOutcome>> => {
  const patch = await loadPatch(deps, req.now);
  const seat = await readSeat(deps, patch, viewer.uid);
  if (seat === null) return { refused: { verdict: 'no-sitting' } };
  const { view } = seat;
  // A sitting cannot move to the new flush, and a closed one has published
  // its rule: there is nothing left to call. (One that is cracked and not
  // yet closed says so in its fold, and checkCall refuses it.)
  if (seat.closed) return { refused: { verdict: 'cracked' } };
  const check = checkCall(view.fold, sittingOf(view.fold, viewer.uid), guess);
  if (check.verdict !== 'ok') return { refused: refusal(view.fold, check) };
  const seq = await commit(
    deps,
    patch,
    view,
    req.now,
    (at) =>
      judgeCall({
        rule: view.opened.rule,
        before: view.fold,
        seq: at,
        who: { uid: viewer.uid, name: viewer.name },
        guess,
        ts: req.now,
      }).entry
  );
  return { seq };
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
  guess: Rule
): Promise<{ state: PatchState; call: CallOutcome }> => {
  const { viewer } = req;
  if (viewer === null) {
    return {
      state: await readState(deps, req),
      call: { verdict: 'login-required' },
    };
  }
  return withLock(deps, viewer.uid, req.now, async () => {
    const tried = await tryCall(deps, req, viewer, guess);
    const { state, seat } = await readFull(deps, req, true);
    return {
      state,
      call:
        'seq' in tried
          ? callOutcome(seat, viewer.uid, tried.seq, guess)
          : tried.refused,
    };
  });
};

// --- sharing ----------------------------------------------------------------------------

/**
 * The share reply: one fixed line built from the Log and nothing the player
 * typed. It gives nothing away (no species, no rule) and holds only letters,
 * digits, spaces and ". , :", so no character in it means anything to
 * Markdown. It names nobody, so it reads the same whoever Reddit posts it as.
 * Draft copy.
 *   "Patch No. 14: ate 3 and lived, called it, 20 points. Streak: 4 days."
 */
export const resultLine = (args: {
  no: number;
  bites: number;
  dead: boolean;
  points: number;
  callCorrect: boolean | null;
  streak: number;
}): string => {
  const whole = (n: number): number =>
    Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const bites = whole(args.bites);
  const ate =
    bites === 0
      ? 'ate nothing'
      : `ate ${bites} and ${args.dead ? 'died' : 'lived'}`;
  const called =
    args.callCorrect === null
      ? ''
      : args.callCorrect
        ? ', called it'
        : ', called it wrong';
  const points = whole(args.points);
  const streak = whole(args.streak);
  return (
    `Patch No. ${whole(args.no)}: ${ate}${called}, ` +
    `${points === 1 ? '1 point' : `${points} points`}. ` +
    `Streak: ${streak === 1 ? '1 day' : `${streak} days`}.`
  );
};

// The streak as it stands once today counts: the player has foraged today
// (they have something to share), whether or not their record says so yet.
const streakWithToday = (
  user: { day: number; streak: number },
  today: number
): number => {
  if (user.day === today) return Math.max(1, user.streak);
  if (user.day === today - 1) return user.streak + 1;
  return 1;
};

// The share itself, under the player's lock.
const tryShare = async (
  deps: Deps,
  req: Req,
  viewer: ViewerId
): Promise<ShareOutcome['verdict']> => {
  const { store } = deps;
  const patch = await loadPatch(deps, req.now);
  const seat = await readSeat(deps, patch, viewer.uid);
  if (seat === null) return 'nothing-to-share';
  const sitting = sittingOf(seat.view.fold, viewer.uid);
  if (sitting.eaten.length === 0 && !sitting.called) return 'nothing-to-share';
  const thread = patch.meta[DAY.comment];
  if (thread === undefined) return 'no-thread';

  const key = KEYS.sittings(patch.day);
  const field = SIT.share(viewer.uid);
  // A mark that says "being posted" and was never given back or replaced by
  // the reply's id is a reply nobody can vouch for either way. It counts as
  // made: one reply a day at most, never two.
  const standing = shareStanding(await store.hGet(key, field), req.now);
  if (standing === 'shared') return 'already-shared';
  if (standing === 'in-flight') return 'in-flight';
  const user = parseUserState(await store.get(KEYS.user(viewer.uid)));
  // Under the player's lock, so a plain write is a fair claim. The hash has
  // its expiry before the mark that names the player goes in.
  await touchDay(deps, patch, req.now);
  await store.hSet(key, { [field]: `pending:${req.now}` });

  const mine = playerSittingState({
    view: seat.view,
    closed: seat.closed,
    hand: seat.record.hand,
    uid: viewer.uid,
    shared: false,
  });
  const line = resultLine({
    no: patch.day,
    bites: mine.bites.length,
    dead: mine.dead,
    points: mine.points,
    callCorrect: mine.callCorrect,
    streak: streakWithToday(user, patch.day),
  });
  let id: string;
  try {
    id = await deps.reddit.replyAsUser(thread, line);
  } catch (error) {
    // Reddit said no (no consent to post as the player, a locked or removed
    // thread, a banned account) or did not answer. The claim is given back:
    // they may try again. Should the reply have been made after all, a
    // second try makes a second one; a refusal is far the likelier case.
    console.error(
      `[share] Reddit did not take a reply: ${describeError(error)}`
    );
    try {
      await store.hDel(key, [field]);
    } catch {
      // The mark stays, and in a minute reads as shared.
    }
    throw new GameError('share-refused', 'Reddit did not take the reply');
  }
  // The reply exists. If its id cannot be recorded the mark stays as it is,
  // which reads as shared (see above).
  await persist(deps, () => store.hSet(key, { [field]: id }));
  return 'ok';
};

/**
 * Reply under today's pinned comment on the player's behalf with their
 * result line. Only ever called from its own button, once a day, and never
 * needed to go on playing. A refusal by Reddit is GameError 'share-refused'.
 */
export const share = async (
  deps: Deps,
  req: Req
): Promise<{ state: PatchState; share: ShareOutcome }> => {
  const { viewer } = req;
  if (viewer === null) {
    return {
      state: await readState(deps, req),
      share: { verdict: 'login-required' },
    };
  }
  return withLock(deps, viewer.uid, req.now, async () => {
    const verdict = await tryShare(deps, req, viewer);
    const { state } = await readFull(deps, req, true);
    return { state, share: { verdict } };
  });
};

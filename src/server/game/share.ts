// Sharing: one reply a day under today's pinned comment, on the player's
// behalf, holding a fixed result line the server writes from the Log.
//
// The reply is asked for as the player (runAs USER). Until Reddit has
// approved the app, or while a player has not let it post for them, Reddit
// may post it under the app account's name instead, and a score comment from
// the app account is against the Devvit Rules. So the name Reddit says the
// reply came out under is compared with the player's. If it is not theirs:
//   - the reply is deleted at once (it is the app's own comment), tried
//     twice; if it will not go, its id is recorded in `strays` and the
//     half-hourly tick deletes it (sweepStrays);
//   - the day's share is given back unspent;
//   - an installation-wide cooldown starts (KEYS.asApp, AS_APP_COOLDOWN_MS):
//     until it ends nobody's share is tried, POST /api/share answers
//     'not-as-you' at once and sitting.canShare reads false for everyone;
//   - the answer is 'not-as-you'.
// A reply whose author Reddit does not name is treated the same way: nothing
// may stay up that cannot be vouched for as the player's.
//
// The share runs under the player's lock. A 'pending:{ms}' mark claims it
// before Reddit is asked, and is replaced by the reply's id once the reply is
// known to be the player's. A mark that is never replaced or given back
// counts as a reply made once its request must be over (records.ts,
// shareStanding): one reply a day at most, never two.

import type { PatchState, ShareOutcome } from '../../shared/api.ts';
import { sittingOf } from '../engine/index.ts';
import type { ViewerId } from '../reddit.ts';
import { GameError, describeError } from './errors.ts';
import { AS_APP_COOLDOWN_MS, DAY, KEYS, SIT } from './keys.ts';
import { loadPatch } from './patch.ts';
import type { Deps } from './patch.ts';
import { persist } from './persist.ts';
import { readSeat, touchDay, withLock } from './player.ts';
import { asAppCooling, parseUserState, shareStanding } from './records.ts';
import { readFull, readState } from './read.ts';
import type { Req } from './read.ts';
import { playerSittingState } from './state.ts';

/**
 * The share reply: one fixed line built from the Log and nothing the player
 * typed. It gives nothing away (no species, no rule) and holds only letters,
 * digits, spaces and ". , :", so no character in it means anything to
 * Markdown. It names nobody. Draft copy.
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

// Reddit names are not case-sensitive, and may come with their "u/".
const nameKey = (name: string): string =>
  name.replace(/^\/?u\//i, '').toLowerCase();

/** Did Reddit post the reply under the player's own name? */
export const postedAsViewer = (
  author: string | null,
  viewerName: string
): boolean => author !== null && nameKey(author) === nameKey(viewerName);

// How many times the tick tries to delete a stray before giving up on it
// (it may be gone already, in a way Reddit will not confirm): a day of ticks.
const MAX_STRAY_TRIES = 48;

// How many strays one tick works through.
const STRAYS_PER_TICK = 10;

// Take down a reply Reddit posted under the app's name: twice at once, and
// if it still stands, recorded for the tick. Never throws.
const takeDown = async (deps: Deps, id: string): Promise<void> => {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await deps.reddit.deleteComment(id);
      return;
    } catch (error) {
      console.error(
        `[share] could not delete ${id} (try ${attempt}): ${describeError(error)}`
      );
    }
  }
  console.error(
    `[share] A REPLY UNDER THE APP'S NAME IS STILL UP: ${id}. The tick will try to delete it.`
  );
  try {
    await persist(deps, () => deps.store.hSetNX(KEYS.strays, id, '0'));
  } catch (error) {
    console.error(
      `[share] ${id} WAS NOT RECORDED FOR DELETION, delete it by hand: ${describeError(error)}`
    );
  }
};

/**
 * Delete the strays: replies under the app's name that could not be deleted
 * when they were made. Run by every tick (daily.ts, ensureToday). Each is
 * tried again on every tick until it goes, and given up on, loudly, after
 * MAX_STRAY_TRIES. Safe to run twice at once: a delete of a deleted comment
 * and an hDel of a missing field change nothing.
 */
export const sweepStrays = async (deps: Pick<Deps, 'store' | 'reddit'>) => {
  const { store, reddit } = deps;
  const strays = Object.keys(await store.hGetAll(KEYS.strays));
  for (const id of strays.slice(0, STRAYS_PER_TICK)) {
    try {
      await reddit.deleteComment(id);
      await store.hDel(KEYS.strays, [id]);
      console.log(`[share] deleted the stray reply ${id}`);
    } catch (error) {
      const tries = await store.hIncrBy(KEYS.strays, id, 1);
      if (tries >= MAX_STRAY_TRIES) {
        await store.hDel(KEYS.strays, [id]);
        console.error(
          `[share] GAVE UP DELETING ${id} after ${tries} tries, delete it by hand: ${describeError(error)}`
        );
      }
    }
  }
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
  const standing = shareStanding(await store.hGet(key, field), req.now);
  if (standing === 'shared') return 'already-shared';
  if (standing === 'in-flight') return 'in-flight';
  // Reddit posted somebody's reply under the app's name a while ago: it
  // would most likely do it again.
  if (asAppCooling(await store.get(KEYS.asApp), req.now)) return 'not-as-you';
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
    share: 'none',
    mayShare: true,
  });
  const line = resultLine({
    no: patch.day,
    bites: mine.bites.length,
    dead: mine.dead,
    points: mine.points,
    callCorrect: mine.callCorrect,
    streak: streakWithToday(user, patch.day),
  });
  let reply: { id: string; author: string | null };
  try {
    reply = await deps.reddit.replyAsUser(thread, line, viewer.name);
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

  if (!postedAsViewer(reply.author, viewer.name)) {
    console.error(
      `[share] Reddit posted ${reply.id} under ${reply.author === null ? 'no name' : `"${reply.author}"`}, not the player's: taking it down`
    );
    await takeDown(deps, reply.id);
    const until = req.now + AS_APP_COOLDOWN_MS;
    try {
      await store.set(KEYS.asApp, String(until), {
        expiration: new Date(until),
      });
    } catch (error) {
      console.error(
        `[share] the as-app cooldown was not set: ${describeError(error)}`
      );
    }
    // Nothing of theirs stays posted: the share is theirs to try again.
    try {
      await store.hDel(key, [field]);
    } catch {
      // The mark stays, and in a minute reads as shared.
    }
    return 'not-as-you';
  }
  // The reply exists. If its id cannot be recorded the mark stays as it is,
  // which reads as shared (see above).
  await persist(deps, () => store.hSet(key, { [field]: reply.id }));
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

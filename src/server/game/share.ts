// Sharing: one reply a day under today's pinned comment, on the player's
// behalf, holding a fixed result line the server writes from the Log
// (state.ts, resultLine). The client shows that exact line, and whose name
// it goes out under, before the tap (SittingState.shareText).
//
// Before anything is asked of Reddit:
//   - the request names today (ShareRequest.day), or it is 'stale';
//   - the line the page showed (ShareRequest.shown) is the line the server
//     would post now, or it is 'stale' (another tab ate or called since);
//   - the share switch is on for this player (switch.ts; devvit.json
//     settings.global shareMode and shareTesters), or it is 'off'. Before
//     Reddit approves the app's user actions, a reply asked for as the player
//     is posted under the app's name for anyone but the developer, so the
//     switch stays off, or open to named testers, until then;
//   - today's pinned comment is known AND marked pinned, and Reddit says it
//     is still stickied just now (a moderator may have unpinned it). If not,
//     'no-thread', and the comment is marked as unpinned by a moderator
//     (DAY.unpinned): nothing pins it again by itself, so Share stays off
//     for the day unless a moderator pins it again or uses the menu.
//
// The reply is asked for as the player (runAs USER). Should Reddit post it
// under the app account's name anyway, a score comment from the app account
// is against the Devvit Rules, so the name Reddit says the reply came out
// under is compared with the player's. If it is not theirs:
//   - the reply is deleted at once (it is the app's own comment), tried
//     twice; if it will not go, it is recorded in `strays` and every tick
//     tries again, further apart each time, never giving up, and says so
//     loudly once a day while it stays up (sweepStrays);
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
// known to be the player's. A claim is never shown as shared: it reads as in
// flight until it holds the reply's id (records.ts, shareStanding).
//
// The claim is written down in `unsure` for the tick before Reddit is asked
// (and the share goes no further if it cannot be), and crossed off once the
// request has settled it. So a claim whose request died, or whose reply's id
// the store would not take, is still settled: the tick reads the thread and
// settles it as below (sweepUnsure).
//
// When the call to Reddit throws, nobody knows yet whether the reply was
// made: the answer can be lost after Reddit took it. The claim is NOT given
// back blindly. The pinned comment's replies are read: a reply with exactly
// this line under the player's name is recorded as their share; one under
// the app's name is deleted as above and the claim given back. With none in
// the listing, or with no listing at all, the claim stays, because a listing
// can lag behind a reply Reddit took, and its note in `unsure` stays for the
// tick, which reads the thread again once it has had time and settles it the
// same way. One reply a day at most, never two, and never one under the
// app's name left up unnoticed.

import type { PatchState, ShareOutcome } from '../../shared/api.ts';
import { sittingOf } from '../engine/index.ts';
import type { Reply, ViewerId } from '../reddit.ts';
import { GameError, describeError } from './errors.ts';
import {
  AS_APP_COOLDOWN_MS,
  DAY,
  KEYS,
  PLACEHOLDER,
  SIT,
  UNSURE_TTL_SECONDS,
} from './keys.ts';
import { expiringHash, loadPatch } from './patch.ts';
import type { Deps, Patch } from './patch.ts';
import { persist, writeIfStill } from './persist.ts';
import type { ShareMove } from './play.ts';
import { readSeat, renewForager, touchDay, withLock } from './player.ts';
import {
  asAppCooling,
  nameKey,
  parseStrayRecord,
  parseUnsureShare,
  parseUserState,
  shareStanding,
} from './records.ts';
import type { StrayRecord, UnsureShare } from './records.ts';
import { readFull, readState } from './read.ts';
import type { Req } from './read.ts';
import { playerSittingState } from './state.ts';
import { shareSwitchOn } from './switch.ts';

export { resultLine } from './state.ts';

/** Did Reddit post the reply under the player's own name? */
export const postedAsViewer = (
  author: string | null,
  viewerName: string
): boolean => author !== null && nameKey(author) === nameKey(viewerName);

// How many strays one tick works through.
const STRAYS_PER_TICK = 10;

// How long the tick waits before trying a stray again, by failed tries so
// far: further apart each time, never given up.
const STRAY_WAITS_MS: readonly number[] = [
  30 * 60_000,
  60 * 60_000,
  2 * 3_600_000,
  4 * 3_600_000,
  8 * 3_600_000,
  12 * 3_600_000,
];

const DAY_MS = 86_400_000;

// An unsure share whose thread shows no reply this long after it was tried
// is given back: Reddit did not take it.
const UNSURE_SETTLE_MS = 5 * 60_000;

// How long a note in `unsure` may stand, whatever its thread says: an hour
// inside the hash's two days, so that the half-hourly tick drops it before
// two days have passed even while other notes keep the hash itself alive.
const UNSURE_KEEP_MS = UNSURE_TTL_SECONDS * 1000 - 3_600_000;

const utcDate = (now: number): string =>
  new Date(now).toISOString().slice(0, 10);

const waitAfter = (tries: number): number =>
  STRAY_WAITS_MS[Math.min(Math.max(tries, 1), STRAY_WAITS_MS.length) - 1] ??
  12 * 3_600_000;

// Record a stray for the tick. Never throws.
const recordStray = async (
  deps: Deps,
  id: string,
  now: number
): Promise<void> => {
  const record: StrayRecord = {
    since: now,
    tries: 2,
    next: now + waitAfter(1),
    told: '',
  };
  try {
    await persist(deps, () =>
      deps.store.hSetNX(KEYS.strays, id, JSON.stringify(record))
    );
  } catch (error) {
    console.error(
      `[share] ${id} WAS NOT RECORDED FOR DELETION, delete it by hand: ${describeError(error)}`
    );
  }
};

// Take down a reply Reddit posted under the app's name: twice at once, and
// if it still stands, recorded for the tick. Never throws.
const takeDown = async (deps: Deps, id: string, now: number): Promise<void> => {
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
    `[share] A REPLY UNDER THE APP'S NAME IS STILL UP: ${id}. The tick will keep trying to delete it.`
  );
  await recordStray(deps, id, now);
};

// Reddit posted somebody's reply under the app's name: nobody's share is
// tried for a while. Never throws.
const startCooldown = async (deps: Deps, now: number): Promise<void> => {
  const until = now + AS_APP_COOLDOWN_MS;
  try {
    await deps.store.set(KEYS.asApp, String(until), {
      expiration: new Date(until),
    });
  } catch (error) {
    console.error(
      `[share] the as-app cooldown was not set: ${describeError(error)}`
    );
  }
};

/**
 * Delete the strays: replies under the app's name that could not be deleted
 * when they were made. Run by every tick (daily.ts, ensureToday). Each is
 * tried again, further apart each time (STRAY_WAITS_MS), until it goes; none
 * is ever given up on, and one that has been up a day or more is logged
 * loudly once a day. Safe to run twice at once: a delete of a deleted
 * comment and an hDel of a missing field change nothing.
 */
export const sweepStrays = async (
  deps: Pick<Deps, 'store' | 'reddit'>,
  now: number
): Promise<void> => {
  const { store, reddit } = deps;
  const strays = await store.hGetAll(KEYS.strays);
  let worked = 0;
  for (const [id, text] of Object.entries(strays)) {
    const record = parseStrayRecord(text, now);
    let next = record;
    if (record.next <= now && worked < STRAYS_PER_TICK) {
      worked += 1;
      try {
        await reddit.deleteComment(id);
        await store.hDel(KEYS.strays, [id]);
        console.log(`[share] deleted the stray reply ${id}`);
        continue;
      } catch (error) {
        const tries = record.tries + 1;
        next = { ...record, tries, next: now + waitAfter(tries) };
        console.error(
          `[share] the stray reply ${id} would not delete (try ${tries}): ${describeError(error)}`
        );
      }
    }
    if (now - record.since >= DAY_MS && record.told !== utcDate(now)) {
      next = { ...next, told: utcDate(now) };
      console.error(
        `[share] A REPLY UNDER THE APP'S NAME HAS BEEN UP SINCE ${new Date(record.since).toISOString()}: ${id}. Delete it by hand; the tick keeps trying.`
      );
    }
    if (next !== record) {
      await store.hSet(KEYS.strays, { [id]: JSON.stringify(next) });
    }
  }
};

// Give a claim back, but only while it is still a claim ('pending:'): the
// reply's id, once recorded, stays.
const releaseClaim = async (
  deps: Deps,
  day: number,
  uid: string
): Promise<void> => {
  const field = SIT.share(uid);
  await writeIfStill(deps, KEYS.sittings(day), (hash) =>
    hash[field]?.startsWith('pending:') === true
      ? [{ op: 'hDel', key: KEYS.sittings(day), fields: [field] }]
      : null
  );
};

// What became of a reply whose answer was lost, from the thread's replies.
type Found = { mine: Reply } | { stray: Reply } | { none: true };

const findReply = (replies: Reply[], line: string, name: string): Found => {
  const same = replies.filter((reply) => reply.text.trim() === line);
  const mine = same.find(
    (reply) => !reply.byApp && postedAsViewer(reply.author, name)
  );
  if (mine !== undefined) return { mine };
  const stray = same.find((reply) => reply.byApp);
  return stray === undefined ? { none: true } : { stray };
};

// The field of a share's note in `unsure`.
const unsureField = (day: number, uid: string): string => `${day}:${uid}`;

// Write a claim down for the tick to settle, before Reddit is asked. The
// hash has its expiry before the note that names the player goes in.
const noteUnsure = async (
  deps: Deps,
  patch: Pick<Patch, 'day'>,
  uid: string,
  unsure: UnsureShare
): Promise<void> => {
  await expiringHash(deps.store, KEYS.unsure, UNSURE_TTL_SECONDS);
  await persist(deps, () =>
    deps.store.hSet(KEYS.unsure, {
      [unsureField(patch.day, uid)]: JSON.stringify(unsure),
    })
  );
  await deps.store.expire(KEYS.unsure, UNSURE_TTL_SECONDS);
};

// The request settled its claim itself: its note is crossed off. Never
// throws: a note left behind is settled by the tick the same way.
const crossOff = async (
  deps: Deps,
  day: number,
  uid: string
): Promise<void> => {
  try {
    await deps.store.hDel(KEYS.unsure, [unsureField(day, uid)]);
  } catch (error) {
    console.error(
      `[share] a settled share's note stays for the tick: ${describeError(error)}`
    );
  }
};

/**
 * Settle the claims their own requests did not (KEYS.unsure): a lost answer,
 * an unreadable thread, a request that died. Run by every tick. Each is
 * looked up in its thread: the player's reply is recorded as their share,
 * one under the app's name is deleted (and the share given back), and none,
 * a few minutes on, gives the share back. One whose thread cannot be read
 * stays for the next tick, but no note is kept past UNSURE_KEEP_MS, whatever
 * the thread says: it then goes, and its claim stays as it is, which is what
 * the hash's own expiry would do (its day is over, so nothing can be shared
 * on it any more).
 */
export const sweepUnsure = async (deps: Deps, now: number): Promise<void> => {
  const { store } = deps;
  const all = await store.hGetAll(KEYS.unsure);
  for (const [field, text] of Object.entries(all)) {
    if (field === PLACEHOLDER) continue;
    const match = /^(\d{1,6}):(.+)$/.exec(field);
    const unsure = parseUnsureShare(text);
    if (match === null || unsure === null) {
      await store.hDel(KEYS.unsure, [field]);
      continue;
    }
    const day = Number(match[1]);
    const uid = match[2] ?? '';
    if (now - unsure.at >= UNSURE_KEEP_MS) {
      console.error(
        `[share] an unconfirmed share of day ${day} was never settled: its note is dropped`
      );
      await store.hDel(KEYS.unsure, [field]);
      continue;
    }
    let replies: Reply[];
    try {
      replies = await deps.reddit.repliesTo(unsure.thread);
    } catch (error) {
      console.error(
        `[share] an unconfirmed share's thread could not be read: ${describeError(error)}`
      );
      continue;
    }
    const found = findReply(replies, unsure.text, unsure.name);
    if ('mine' in found) {
      const key = KEYS.sittings(day);
      const shareField = SIT.share(uid);
      await writeIfStill(deps, key, (hash) =>
        hash[shareField]?.startsWith('pending:') === true
          ? [{ op: 'hSet', key, fieldValues: { [shareField]: found.mine.id } }]
          : null
      );
    } else if ('stray' in found) {
      console.error(
        `[share] an unconfirmed share came out under the app's name: taking down ${found.stray.id}`
      );
      await takeDown(deps, found.stray.id, now);
      await startCooldown(deps, now);
      await releaseClaim(deps, day, uid);
    } else {
      if (now - unsure.at < UNSURE_SETTLE_MS) continue;
      await releaseClaim(deps, day, uid);
    }
    await store.hDel(KEYS.unsure, [field]);
  }
};

// Today's pinned comment is not pinned after all: a moderator unpinned it.
// While it is still this comment's, the pinned mark goes and the unpin is
// written down, so that no robot pins it again (daily.ts, ensurePinned).
// Never throws.
const markUnpinned = async (
  deps: Deps,
  day: number,
  thread: string
): Promise<void> => {
  const key = KEYS.day(day);
  try {
    await writeIfStill(deps, key, (meta) =>
      meta[DAY.comment] === thread
        ? [
            { op: 'hDel', key, fields: [DAY.pinned] },
            { op: 'hSet', key, fieldValues: { [DAY.unpinned]: thread } },
          ]
        : null
    );
  } catch (error) {
    console.error(
      `[share] the moderator's unpin was not written down: ${describeError(error)}`
    );
  }
};

/**
 * The line Share would post for this player now (resultLine), or null when
 * they have nothing to share: the same line their sitting.shareText reads.
 */
export const shareLineOf = async (
  deps: Deps,
  patch: Patch,
  uid: string
): Promise<string | null> => {
  const seat = await readSeat(deps, patch, uid);
  if (seat === null) return null;
  const user = parseUserState(await deps.store.get(KEYS.user(uid)));
  return playerSittingState({
    view: seat.view,
    closed: seat.closed,
    hand: seat.record.hand,
    uid,
    share: 'none',
    mayShare: true,
    day: patch.day,
    user,
  }).shareText;
};

// The share itself, under the player's lock.
const tryShare = async (
  deps: Deps,
  req: Req,
  viewer: ViewerId,
  move: ShareMove
): Promise<ShareOutcome['verdict']> => {
  const { store } = deps;
  const patch = await loadPatch(deps, req.now);
  if (move.day !== patch.day) return 'stale';
  if (!(await shareSwitchOn(deps, viewer.name))) return 'off';
  const seat = await readSeat(deps, patch, viewer.uid);
  if (seat === null) return 'nothing-to-share';
  const sitting = sittingOf(seat.view.fold, viewer.uid);
  if (sitting.eaten.length === 0 && !sitting.called) return 'nothing-to-share';
  const thread = patch.meta[DAY.comment];
  if (thread === undefined || patch.meta[DAY.pinned] !== '1') {
    return 'no-thread';
  }

  const key = KEYS.sittings(patch.day);
  const field = SIT.share(viewer.uid);
  const standing = shareStanding(await store.hGet(key, field));
  if (standing === 'shared') return 'already-shared';
  if (standing === 'in-flight') return 'in-flight';
  // Reddit posted somebody's reply under the app's name a while ago: it
  // would most likely do it again.
  if (asAppCooling(await store.get(KEYS.asApp), req.now)) return 'not-as-you';

  // The line as it stands now, which must be the one the page printed above
  // the button: a reply never says what the player did not read first.
  const line = await shareLineOf(deps, patch, viewer.uid);
  if (line === null) return 'nothing-to-share';
  if (line !== move.shown) return 'stale';

  // A score reply must hang under a pinned comment of the app's.
  let pinned: boolean;
  try {
    pinned = await deps.reddit.stillPinned(thread);
  } catch (error) {
    console.error(
      `[share] could not tell whether the thread is pinned: ${describeError(error)}`
    );
    throw new GameError('share-refused', 'the thread could not be checked');
  }
  if (!pinned) {
    await markUnpinned(deps, patch.day, thread);
    return 'no-thread';
  }

  // Written down for the tick first, then claimed, then Reddit is asked: a
  // claim never exists without its note, so whatever becomes of this
  // request, the tick settles the claim against the thread. A note without
  // a claim is harmless: the tick finds no reply, has nothing to release,
  // and drops it.
  await noteUnsure(deps, patch, viewer.uid, {
    thread,
    text: line,
    name: viewer.name,
    at: req.now,
  });
  // Under the player's lock, so a plain write is a fair claim. The hash has
  // its expiry before the mark that names the player goes in.
  // If this write throws, it may still have landed with its answer lost, so
  // the note stays either way: the tick settles a claim it finds, and drops
  // a note that has no claim behind it.
  await touchDay(deps, patch, req.now);
  await store.hSet(key, { [field]: `pending:${req.now}` });

  let reply: { id: string; author: string | null };
  try {
    reply = await deps.reddit.replyAsUser(thread, line, viewer.name);
  } catch (error) {
    console.error(
      `[share] Reddit did not answer for a reply: ${describeError(error)}`
    );
    return reconcile(deps, patch, viewer, thread, line, req.now);
  }

  if (!postedAsViewer(reply.author, viewer.name)) {
    console.error(
      `[share] Reddit posted ${reply.id} under ${reply.author === null ? 'no name' : `"${reply.author}"`}, not the player's: taking it down`
    );
    await takeDown(deps, reply.id, req.now);
    await startCooldown(deps, req.now);
    // Nothing of theirs stays posted: the share is theirs to try again.
    try {
      await store.hDel(key, [field]);
    } catch {
      // The claim stays, and the tick gives it back (its note says so).
      return 'not-as-you';
    }
    await crossOff(deps, patch.day, viewer.uid);
    return 'not-as-you';
  }
  // The reply exists. If its id cannot be recorded the claim stays as it is,
  // and the tick finds the reply in the thread and records it.
  await persist(deps, () => store.hSet(key, { [field]: reply.id }));
  await crossOff(deps, patch.day, viewer.uid);
  await renewQuietly(deps, viewer.uid, req.now);
  return 'ok';
};

// Sharing is foraging: what the player keeps lives 30 days from now.
const renewQuietly = async (
  deps: Deps,
  uid: string,
  now: number
): Promise<void> => {
  try {
    await renewForager(deps, uid, now);
  } catch (error) {
    console.error(
      `[share] a forager's expiries were not renewed: ${describeError(error)}`
    );
  }
};

// Reddit's answer to a reply was lost: find out from the thread what became
// of it, or leave it to the tick (the claim's note stays) when the thread
// cannot tell yet.
const reconcile = async (
  deps: Deps,
  patch: Patch,
  viewer: ViewerId,
  thread: string,
  line: string,
  now: number
): Promise<ShareOutcome['verdict']> => {
  const key = KEYS.sittings(patch.day);
  const field = SIT.share(viewer.uid);
  let replies: Reply[];
  try {
    replies = await deps.reddit.repliesTo(thread);
  } catch (error) {
    // The claim stays and the tick finds out: never a second reply, never a
    // stray left up.
    console.error(
      `[share] could not read the thread after a lost answer: ${describeError(error)}`
    );
    return 'in-flight';
  }
  const found = findReply(replies, line, viewer.name);
  if ('mine' in found) {
    await persist(deps, () => deps.store.hSet(key, { [field]: found.mine.id }));
    await crossOff(deps, patch.day, viewer.uid);
    await renewQuietly(deps, viewer.uid, now);
    return 'ok';
  }
  if ('stray' in found) {
    console.error(
      `[share] the reply came out under the app's name: taking down ${found.stray.id}`
    );
    await takeDown(deps, found.stray.id, now);
    await startCooldown(deps, now);
    // Nothing of theirs is up: the share is theirs to try again.
    try {
      await deps.store.hDel(key, [field]);
    } catch {
      // The claim stays, and the tick gives it back.
      return 'not-as-you';
    }
    await crossOff(deps, patch.day, viewer.uid);
    return 'not-as-you';
  }
  // No reply in the listing yet. Reddit may have refused it, or its listing
  // may lag behind a reply it took: giving the claim back now could let a
  // second tap post twice. The claim stays and the tick settles it once the
  // listing has had time (UNSURE_SETTLE_MS), from the note written before
  // Reddit was asked.
  return 'in-flight';
};

/**
 * Reply under today's pinned comment on the player's behalf with their
 * result line. Only ever called from its own button, once a day, and never
 * needed to go on playing. A pinned comment that cannot be checked is
 * GameError 'share-refused'; a throw on the reply itself is held as
 * 'in-flight' until the thread settles it.
 */
export const share = async (
  deps: Deps,
  req: Req,
  move: ShareMove
): Promise<{ state: PatchState; share: ShareOutcome }> => {
  const { viewer } = req;
  if (viewer === null) {
    return {
      state: await readState(deps, req),
      share: { verdict: 'login-required' },
    };
  }
  return withLock(deps, viewer.uid, req.now, async () => {
    const verdict = await tryShare(deps, req, viewer, move);
    const { state } = await readFull(deps, req, true);
    return { state, share: { verdict } };
  });
};

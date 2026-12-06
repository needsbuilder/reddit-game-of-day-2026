// A logged-in player's side of the store: their seat at today's patch, the
// lock around their actions, and the numbers derived from their sittings
// (the board, the life list, the streak).
//
// The Log row is the only thing an action commits. Everything in this file
// that follows from it is worked out again from the fold and written as an
// absolute value, so a request that died after its row was written loses
// nothing: the next read of the same player finishes the job (settlePlayer).
//
// The derived numbers are only ever written by a request that holds the
// player's lock. Two requests bringing them up to date at once, one from an
// older view of the Log than the other, could otherwise leave the board on
// one view and the totals on the other. Under the lock a late writer can at
// worst leave everything on its older view, digest included, and the next
// read sees that the digest no longer matches the fold and writes again.

import { dayPoints } from '../../shared/log.ts';
import type { Sitting } from '../../shared/log.ts';
import { parseOpenedFlush, sittingOf } from '../engine/index.ts';
import type { ViewerId } from '../reddit.ts';
import { GameError } from './errors.ts';
import {
  DAY,
  KEYS,
  NAMES,
  PLACEHOLDER,
  SIT,
  USER_TTL_SECONDS,
  dayStartMs,
  dayTtlSeconds,
} from './keys.ts';
import { expiringHash, viewFlush } from './patch.ts';
import type { Deps, FlushView, Patch } from './patch.ts';
import {
  advanceUser,
  lifeValue,
  parseJson,
  parseLife,
  parseSittingRecord,
  parseUserState,
} from './records.ts';
import type { SittingRecord, UserState } from './records.ts';
import { bitesOf } from './state.ts';

/** A player's sitting record and the flush it belongs to, as it stands. */
export type Seat = {
  record: SittingRecord;
  view: FlushView;
  /**
   * That flush is behind the open one: its page is stored and it is closed.
   * (A flush that is cracked and not yet closed says so in its fold.)
   */
  closed: boolean;
};

/** The player's seat today, or null if they have not sat down. */
export const readSeat = async (
  deps: Deps,
  patch: Patch,
  uid: string
): Promise<Seat | null> => {
  const record = parseSittingRecord(
    await deps.store.hGet(KEYS.sittings(patch.day), SIT.sitting(uid))
  );
  if (record === null || record.flush > patch.open.flush) return null;
  // A sitting stays with the flush it began in, cracked or not.
  const view =
    record.flush === patch.open.flush
      ? patch.open
      : await viewFlush(deps.store, patch, record.flush);
  // A flush opens only once the one before it has its page.
  const closed = record.flush < patch.open.flush;
  return { record, view, closed };
};

// --- the lock -------------------------------------------------------------------

// As long as a request may run (30 seconds on Devvit), counted from the
// request's own start: a request can never still be working after its lock
// has run out, so a second request of the same player never overlaps it.
const LOCK_MS = 30_000;

// Letting go is tried again after these waits. A lock that cannot be deleted
// keeps the player out until it runs out, which is a long time to be told
// "one thing at a time" because the store blinked.
const RELEASE_RETRY_MS: readonly number[] = [250, 1000];

/**
 * Try to take a player's lock. Answers the function that lets it go, or null
 * when another request of theirs holds it. The lock is a set-if-absent with
 * an expiry; whether it was won is read back, not taken from the command's
 * answer. Letting go deletes the key only while it still holds this
 * request's token, so a request that somehow outlived its lock cannot take
 * away the next one's.
 */
export const tryLock = async (
  deps: Deps,
  uid: string,
  now: number
): Promise<(() => Promise<void>) | null> => {
  const { store } = deps;
  const key = KEYS.lock(uid);
  const token = deps.random();
  const release = async (): Promise<void> => {
    for (let attempt = 0; ; attempt++) {
      try {
        if ((await store.get(key)) === token) await store.del(key);
        return;
      } catch {
        const wait = RELEASE_RETRY_MS[attempt];
        // It runs out by itself.
        if (wait === undefined) return;
        await deps.sleep(wait);
      }
    }
  };
  await store.set(key, token, {
    nx: true,
    expiration: new Date(now + LOCK_MS),
  });
  let held: string | undefined;
  try {
    held = await store.get(key);
  } catch (error) {
    // It may well be ours, and nobody would ever let it go.
    await release();
    throw error;
  }
  return held === token ? release : null;
};

/**
 * Run one player's action alone. Throws GameError 'busy' when another
 * request of theirs is in flight. The fold is still the referee for anything
 * that gets past (it voids what the table forbids), but with the lock held
 * for the whole of a request nothing should.
 */
export const withLock = async <T>(
  deps: Deps,
  uid: string,
  now: number,
  work: () => Promise<T>
): Promise<T> => {
  const release = await tryLock(deps, uid, now);
  if (release === null) {
    throw new GameError('busy', 'another request of this player is in flight');
  }
  try {
    return await work();
  } finally {
    await release();
  }
};

// --- names ----------------------------------------------------------------------

/**
 * Make sure the day's two hashes that name players exist and have their
 * expiry, before anything naming a player is written to them (keys.ts).
 */
export const touchDay = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day'>,
  now: number
): Promise<void> => {
  const seconds = dayTtlSeconds(patch.cfg.launch, patch.day, now);
  await expiringHash(deps.store, KEYS.sittings(patch.day), seconds);
  await expiringHash(deps.store, KEYS.names(patch.day), seconds);
};

/**
 * Save a forager's name and avatar for the day's Log and board. The avatar
 * comes with the request when Reddit sends one; `lookUp` asks Reddit for it
 * otherwise (once, when the sitting begins).
 */
export const saveFace = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day'>,
  viewer: ViewerId,
  now: number,
  lookUp: boolean
): Promise<string> => {
  let avatar = viewer.avatar;
  if (avatar === null && lookUp) {
    try {
      avatar = await deps.reddit.snoovatar(viewer.name);
    } catch {
      // No avatar is a fine answer: the client draws a glyph.
      avatar = null;
    }
  }
  if (avatar !== null && !avatar.startsWith('https://')) avatar = null;
  const text = JSON.stringify({ name: viewer.name, avatar });
  const key = KEYS.names(patch.day);
  const seconds = dayTtlSeconds(patch.cfg.launch, patch.day, now);
  await expiringHash(deps.store, key, seconds);
  await deps.store.hSet(key, { [NAMES.forager(viewer.uid)]: text });
  return text;
};

// --- the derived numbers ------------------------------------------------------------

/**
 * What a player's totals should say of one day's sitting: a digest of it.
 * null when they did not forage (ate nothing and made no call).
 */
export const digestOf = (day: number, sitting: Sitting): string | null => {
  if (sitting.eaten.length === 0 && !sitting.called) return null;
  return [
    day,
    sitting.eaten.join('.'),
    sitting.dead ? 1 : 0,
    sitting.called ? 1 : 0,
    dayPoints(sitting),
  ].join('|');
};

/**
 * The days before today whose sittings may not be in the player's totals
 * yet: the last day they are known to have foraged and yesterday. Empty once
 * today's check has been made.
 */
export const daysOwed = (user: UserState, today: number): number[] => {
  if (user.caught >= today) return [];
  const days: number[] = [];
  if (user.day > 0 && user.day < today - 1) days.push(user.day);
  if (today > 1) days.push(today - 1);
  return days;
};

/**
 * Is there anything for settlePlayer to do? Decided from what a read has in
 * hand already, so that a poll which finds everything in order takes no lock
 * and writes nothing.
 */
export const owesSettling = (args: {
  user: UserState;
  today: number;
  /** The player's sitting today, if they have one. */
  sitting: Sitting | null;
  /** Whether a sitting record was found on one of daysOwed(). */
  pastSitting: boolean;
}): boolean => {
  const { user, today } = args;
  if (daysOwed(user, today).length > 0 && (args.pastSitting || user.day > 0)) {
    return true;
  }
  if (args.sitting === null || user.day > today) return false;
  const digest = digestOf(today, args.sitting);
  return digest !== null && user.sync !== digest;
};

// When a player's record and life list should go: KEEP_DAYS after their
// last forage, never after a read. A record that does not know when that was
// (written before foragedAt was kept) counts from now.
const expiryOf = (user: UserState, now: number): Date =>
  new Date(
    Math.max(
      (user.foragedAt > 0 ? user.foragedAt : now) + USER_TTL_SECONDS * 1000,
      now + 1000
    )
  );

// One command: the whole record and its expiry.
const writeUser = async (
  deps: Deps,
  uid: string,
  user: UserState,
  now: number
): Promise<void> => {
  await deps.store.set(KEYS.user(uid), JSON.stringify(user), {
    expiration: expiryOf(user, now),
  });
};

// The instant of a player's latest Log row in a fold, 0 if none.
const lastRowAt = (fold: FlushView['fold'], uid: string): number => {
  let at = 0;
  for (const entry of fold.entries) {
    if (entry.who.uid === uid && entry.ts > at) at = entry.ts;
  }
  return at;
};

/**
 * The player foraged just now without a Log row of it (sat down, shared):
 * their record and life list live KEEP_DAYS from now. Under the lock (a
 * share) the record itself says so; without it (sitting down) only the
 * expiries are renewed, and the sitting record's time is what the next
 * catch-up counts from.
 */
export const renewForager = async (
  deps: Deps,
  uid: string,
  now: number,
  locked: boolean
): Promise<void> => {
  const { store } = deps;
  if (locked) {
    const text = await store.get(KEYS.user(uid));
    if (text !== undefined) {
      const user = parseUserState(text);
      await writeUser(
        deps,
        uid,
        { ...user, foragedAt: Math.max(user.foragedAt, now) },
        now
      );
    }
  } else {
    await store.expire(KEYS.user(uid), USER_TTL_SECONDS);
  }
  await store.expire(KEYS.life(uid), USER_TTL_SECONDS);
};

// Bring the board, the life list and the player's running numbers up to what
// one day's sitting says. The record is written last and whole, so a pass
// that fails anywhere is simply run again by the next request. The caller
// holds the player's lock.
const syncPlayer = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day'>,
  uid: string,
  view: FlushView,
  user: UserState,
  now: number
): Promise<UserState> => {
  const { store } = deps;
  const { day } = patch;
  const sitting = sittingOf(view.fold, uid);
  const sync = digestOf(day, sitting);
  if (sync === null || user.sync === sync) return user;
  // A request that began before midnight must not overwrite the next day.
  if (user.day > day) return user;

  const points = dayPoints(sitting);
  // What this day's sitting adds is a forage at the time of its latest row.
  const foragedAt = Math.max(user.foragedAt, lastRowAt(view.fold, uid));
  const foraged: UserState = { ...user, foragedAt };
  const boardKey = KEYS.board(day);
  // Created and expired before the uid goes in (keys.ts).
  await store.zAdd(boardKey, { member: PLACEHOLDER, score: -1 });
  await store.expire(boardKey, dayTtlSeconds(patch.cfg.launch, day, now));
  await store.zAdd(boardKey, { member: uid, score: points });

  const bites = bitesOf(view.fold, uid);
  if (bites.length > 0) {
    const lifeKey = KEYS.life(uid);
    const life = parseLife(await store.get(lifeKey));
    for (const bite of bites) {
      life[String(bite.species)] = lifeValue({ day, fate: bite.fate });
    }
    await store.set(lifeKey, JSON.stringify(life), {
      expiration: expiryOf(foraged, now),
    });
  }

  const next = advanceUser(foraged, day, {
    points,
    died: sitting.dead,
    sync,
  });
  await writeUser(deps, uid, next, now);
  return next;
};

/**
 * Bring a player's numbers up to date: first the days before today that may
 * still be owed (a sitting whose last request failed, which nothing would
 * otherwise finish once the day has turned), then today's sitting.
 * THE CALLER HOLDS THE PLAYER'S LOCK.
 *
 * It works from what is in the store now, not from what the caller read
 * before it had the lock: the player's record is read here, and with
 * `reread` so is the Log of today's sitting. A request that took the lock
 * before it read anything (an eat, a call, a share) passes false and saves
 * the read; a poll, which read first and locked afterwards, passes true, so
 * that a poll that was overtaken by an eat cannot write the numbers back to
 * what they were before it.
 */
export const settlePlayer = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day' | 'meta'>,
  uid: string,
  seat: Seat | null,
  now: number,
  reread: boolean
): Promise<UserState> => {
  const { store } = deps;
  const { cfg, day: today } = patch;
  let user = parseUserState(await store.get(KEYS.user(uid)));

  const owed = daysOwed(user, today);
  if (owed.length > 0) {
    for (const day of owed) {
      const record = parseSittingRecord(
        await store.hGet(KEYS.sittings(day), SIT.sitting(uid))
      );
      if (record === null) continue;
      const meta = await store.hGetAll(KEYS.day(day));
      // Gone or unreadable: nothing a later day can mend.
      const stored = parseJson(meta[DAY.open(record.flush)]);
      if (parseOpenedFlush(stored) === null) continue;
      const view = await viewFlush(store, { day, meta }, record.flush);
      user = await syncPlayer(deps, { cfg, day }, uid, view, user, now);
    }
    // Checked: the past is not read again today. A visitor with no record
    // gets none for looking; the mark is then written with today's numbers,
    // if they forage. Looking is not foraging: the record keeps the expiry
    // its last forage gave it (today's sitting down counts as one), and the
    // life list is not touched.
    user = {
      ...user,
      caught: today,
      foragedAt: Math.max(
        user.foragedAt,
        seat?.record.at ?? 0,
        // A record from before foragedAt was kept: the end of its last day.
        user.day > 0 ? dayStartMs(cfg.launch, user.day + 1) - 1 : 0
      ),
    };
    if (user.day > 0) await writeUser(deps, uid, user, now);
  }

  if (seat !== null) {
    const view = reread
      ? await viewFlush(store, patch, seat.record.flush)
      : seat.view;
    user = await syncPlayer(deps, patch, uid, view, user, now);
  }
  return user;
};

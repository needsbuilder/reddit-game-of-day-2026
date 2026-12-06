// The daily post and its pinned comment.
//
// The game does not need them: the patch opens by itself on the first request
// of a UTC day, and any Probably Edible post is a door to it (D1). A post is
// what puts today's patch in the feed. ensureToday() makes sure there is one,
// and is called by the midnight cron, by a half-hourly tick, on install and
// from the moderators' menu. It may be called any number of times.
//
// Two steps happen on Reddit and cannot be undone: submitting the post and
// submitting the comment. Each is guarded by a claim in day:{d}: the n-th
// attempt at a step writes `step?n` with hSetNX, so each attempt has exactly
// one owner. The result (the post's id, the comment's id) is written under
// the step's own name, and a run that finds it there does nothing.
//
// A call to Reddit that throws has not necessarily failed. The answer can be
// lost after Reddit said yes (a timeout; and submitting a post is two calls,
// of which the second only fetches what the first made). So a claim is never
// handed back because Reddit threw. It is left to go stale, which takes
// thirty minutes (the lead's call: a duplicate post is harmless, every post
// being a door to today's patch, but it should be rare); until then every
// run stands back, the moderators' menu included. The attempt after that
// first LOOKS on Reddit for what the earlier one
// may have made (the app's own post with today's title, the app's own
// comment with the pinned text) and adopts it if it is there. Only if it is
// not does it submit again. The same look covers the other way to lose a
// post: Reddit accepted it and the store then refused, through all its
// retries, to record the id.
//
// What is left: Reddit made the post, lost the answer, and thirty minutes
// later still does not list it. Then there are two posts for the day. The second is
// only a second door to the same patch.
//
// Everything after the post is best effort. A comment or a pin that fails is
// logged and tried again by the next run; the day's post is known and is
// answered either way, so the moderators' menu can always go to it.
//
// A post or pinned comment deleted on Reddit is forgotten by the delete
// triggers (deletions.ts), claims and all. If the app itself deleted it (or
// its author did), the next run makes it again for today without looking for
// the deleted one first. If a moderator or an admin removed it, the day is
// held (nopost, nocomment): no run makes it again by itself. Only the
// moderators' menu ("Open today's patch") clears the hold and makes it on
// purpose.

import {
  PLATE_SIZE,
  dateOfDay,
  flushTier,
  platePreview,
} from '../engine/index.ts';
import type { Store } from '../store.ts';
import { describeError } from './errors.ts';
import { DAY, KEYS, dayTtlSeconds } from './keys.ts';
import { lastOpened, loadPatch } from './patch.ts';
import type { Deps, Patch } from './patch.ts';
import { persist } from './persist.ts';
import { sweepStrays, sweepUnsure } from './share.ts';
import { weekdayName } from './state.ts';

/** The pinned comment. Draft copy. */
export const PINNED_TEXT =
  'Theories go here. Spoiler-tag anything you are sure of.';

/** Shown where the interactive post cannot run. Draft copy. */
export const FALLBACK_TEXT =
  'Probably Edible is a daily deduction game about mushrooms that do not exist. ' +
  'Open this post in the app or on the current website to play. ' +
  'None of these exist. Do not eat real mushrooms because of a game.';

/** How long an attempt whose outcome is unknown holds its step. */
export const CLAIM_STALE_MS = 30 * 60_000;

/** "Probably Edible No. 14: Tuesday's patch" */
export const postTitle = (no: number, date: string): string =>
  `Probably Edible No. ${no}: ${weekdayName(date)}'s patch`;

// After this many failed tries the day's comment is left unpinned. Pinning is
// a moderator action that can fail for good (the app's permissions were
// trimmed, the comment was removed), and each try is two calls to Reddit.
const MAX_PIN_TRIES = 6;

type Claim = { field: string; attempt: number };

// Try to become the owner of the next attempt at a step. null: the step is
// in somebody's hands right now, or its last attempt ended nobody knows how
// and has not gone stale yet.
const claim = async (
  store: Store,
  key: string,
  meta: Record<string, string>,
  step: string,
  now: number
): Promise<Claim | null> => {
  let n = 0;
  while (meta[`${step}?${n + 1}`] !== undefined) n += 1;
  const last = meta[`${step}?${n}`];
  if (last !== undefined && last !== 'failed') {
    const since = Number(last);
    if (Number.isFinite(since) && now - since < CLAIM_STALE_MS) return null;
  }
  const field = `${step}?${n + 1}`;
  const won = await store.hSetNX(key, field, String(now));
  return won === 1 ? { field, attempt: n + 1 } : null;
};

// Give a claim back. Only for an attempt that is known to have sent nothing
// to Reddit (it failed while looking, before submitting).
const release = async (
  store: Store,
  key: string,
  held: Claim
): Promise<void> => {
  try {
    await store.hSet(key, { [held.field]: 'failed' });
  } catch {
    // The claim goes stale by itself.
  }
};

const newPost = (patch: Patch, title: string) => {
  const { cfg, day } = patch;
  const date = dateOfDay(cfg.launch, day);
  return {
    title: title === '' ? postTitle(day, date) : title,
    card: {
      day,
      no: day,
      date,
      tier: flushTier(cfg.launch, day, 1),
      plate: platePreview({ salt: cfg.salt, day }).slice(0, PLATE_SIZE),
    },
    fallback: FALLBACK_TEXT,
  };
};

/** Where today stands after ensureToday. */
export type Today = {
  day: number;
  /**
   * null while another run is in the middle of posting, or while a
   * moderator's removal holds the day (`held`).
   */
  post: { id: string; url: string } | null;
  /** The pinned comment is up and stickied. */
  pinned: boolean;
  /**
   * A moderator or an admin removed today's post or its pinned comment, and
   * this run made nothing again (only the moderators' menu does).
   */
  held: boolean;
  /**
   * What a moderator's menu tap lifted a removal's hold from, so the menu
   * can say it was made again: 'post' (the post, and its pinned comment
   * with it), 'comment', 'pin' (a comment a moderator had unpinned, pinned
   * again), or null when nothing was held.
   */
  remade: 'post' | 'comment' | 'pin' | null;
};

/**
 * Who asked for today: 'auto' (the cron jobs, the install trigger), or
 * 'menu' (a moderator, from "Open today's patch"), which also clears a hold
 * left by a moderator's removal and makes what is missing on purpose.
 */
export type Asker = 'auto' | 'menu';

// The day's post: the one on record, or the one an earlier attempt made and
// could not record, or a new one. null while it is in somebody's hands.
const ensurePost = async (
  deps: Deps,
  patch: Patch,
  key: string,
  meta: Record<string, string>,
  now: number
): Promise<{ id: string; url: string } | null> => {
  const { store, reddit } = deps;
  const known = meta[DAY.post];
  if (known !== undefined) return { id: known, url: meta[DAY.url] ?? '' };
  const held = await claim(store, key, meta, DAY.post, now);
  if (held === null) return null;
  const wanted = newPost(patch, '');
  let found: { id: string; url: string } | null = null;
  if (held.attempt > 1) {
    try {
      found = await reddit.findPost(wanted.title);
    } catch (error) {
      // Nothing was sent: the next run may look again at once.
      await release(store, key, held);
      throw error;
    }
  }
  // If this throws, nobody knows whether Reddit made the post. The claim
  // stands, and the attempt after it looks before it submits.
  const made = found ?? (await reddit.createPost(wanted));
  await persist(deps, () =>
    store.hSet(key, { [DAY.post]: made.id, [DAY.url]: made.url })
  );
  return made;
};

// The day's comment under the post, pinned. false: not there or not pinned
// yet, and the next run goes on with it. A comment a moderator unpinned
// (DAY.unpinned, written by share.ts when Reddit said so) is never pinned
// again by a robot: it counts as pinned once Reddit says it is stickied
// again (a moderator pinned it back), and the moderators' menu clears the
// mark before this runs (ensureToday).
const ensurePinned = async (
  deps: Deps,
  key: string,
  meta: Record<string, string>,
  postId: string,
  now: number
): Promise<boolean> => {
  const { store, reddit } = deps;
  let commentId = meta[DAY.comment];
  if (commentId === undefined) {
    const held = await claim(store, key, meta, DAY.comment, now);
    if (held === null) return false;
    let found: string | null = null;
    if (held.attempt > 1) {
      try {
        found = await reddit.findComment(postId, PINNED_TEXT);
      } catch (error) {
        await release(store, key, held);
        throw error;
      }
    }
    const made = found ?? (await reddit.comment(postId, PINNED_TEXT));
    await persist(deps, () => store.hSet(key, { [DAY.comment]: made }));
    commentId = made;
  }

  if (meta[DAY.pinned] === '1') return true;
  if (meta[DAY.unpinned] === commentId) {
    if (!(await reddit.stillPinned(commentId))) return false;
    await store.hSet(key, { [DAY.pinned]: '1' });
    await store.hDel(key, [DAY.unpinned]);
    return true;
  }
  const tries = Number(meta[DAY.pinTries] ?? '0');
  if (!(tries < MAX_PIN_TRIES)) return false;
  await store.hIncrBy(key, DAY.pinTries, 1);
  // Pinning the same comment twice is harmless.
  await reddit.sticky(commentId);
  await store.hSet(key, { [DAY.pinned]: '1' });
  return true;
};

// How many of a day's latest flushes get their Log's expiry looked after.
const LOGS_KEPT_FRESH = 20;

/**
 * Set the expiry of today's and yesterday's keys that name players. Each of
 * them gets its expiry right after its first write; this is for the write
 * that landed when the expire after it did not. A missing key is left alone,
 * so it costs a dozen commands and is safe to run from every tick.
 */
export const refreshExpiries = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day' | 'meta'>,
  now: number
): Promise<void> => {
  const { store } = deps;
  for (const day of [patch.day, patch.day - 1]) {
    if (day < 1) continue;
    const seconds = dayTtlSeconds(patch.cfg.launch, day, now);
    await store.expire(KEYS.sittings(day), seconds);
    await store.expire(KEYS.names(day), seconds);
    await store.expire(KEYS.board(day), seconds);
    const meta =
      day === patch.day ? patch.meta : await store.hGetAll(KEYS.day(day));
    const last = lastOpened(meta);
    for (
      let flush = last;
      flush >= 1 && flush > last - LOGS_KEPT_FRESH;
      flush--
    ) {
      await store.expire(KEYS.log(day, flush), seconds);
    }
  }
};

/**
 * Make sure today exists in full: the installation record, today's first
 * flush, the day's post, and its pinned comment. On the way it refreshes the
 * expiries of the keys that name players and deletes any share reply that
 * Reddit posted under the app's name and could not be deleted on the spot
 * (share.ts). Whatever an earlier run left
 * undone is finished; nothing is made twice (see the top of this file for the
 * one way it still can be). Throws only while there is no post to answer
 * with: once the post is known, a failure of the comment or the pin is
 * logged and answered as `pinned: false`.
 */
export const ensureToday = async (
  deps: Deps,
  now: number,
  asker: Asker = 'auto'
): Promise<Today> => {
  const { store } = deps;
  const patch = await loadPatch(deps, now);
  const { day } = patch;
  const key = KEYS.day(day);
  let remade: Today['remade'] = null;
  if (asker === 'menu') {
    // On purpose: whatever a moderator's removal held is made again, and a
    // comment a moderator unpinned is pinned again.
    if (patch.meta[DAY.postHeld] !== undefined) remade = 'post';
    else if (patch.meta[DAY.commentHeld] !== undefined) remade = 'comment';
    else if (patch.meta[DAY.unpinned] !== undefined) remade = 'pin';
    await store.hDel(key, [DAY.postHeld, DAY.commentHeld, DAY.unpinned]);
    if (remade === 'pin') await store.hSet(key, { [DAY.pinTries]: '0' });
  }

  try {
    await refreshExpiries(deps, patch, now);
  } catch (error) {
    console.error(
      `[daily] expiries were not refreshed: ${describeError(error)}`
    );
  }
  try {
    await sweepStrays(deps, now);
  } catch (error) {
    console.error(
      `[daily] stray replies were not swept: ${describeError(error)}`
    );
  }
  try {
    await sweepUnsure(deps, now);
  } catch (error) {
    console.error(
      `[daily] unconfirmed shares were not settled: ${describeError(error)}`
    );
  }

  // Read again: the claims must be judged on what is there now.
  const meta = await store.hGetAll(key);
  if (meta[DAY.post] === undefined && meta[DAY.postHeld] !== undefined) {
    return { day, post: null, pinned: false, held: true, remade };
  }
  const post = await ensurePost(deps, patch, key, meta, now);
  if (post === null) {
    return { day, post: null, pinned: false, held: false, remade };
  }
  if (meta[DAY.comment] === undefined && meta[DAY.commentHeld] !== undefined) {
    return { day, post, pinned: false, held: true, remade };
  }

  let pinned = false;
  try {
    pinned = await ensurePinned(deps, key, meta, post.id, now);
  } catch (error) {
    console.error(
      `[daily] day ${day} has its post but not yet its pinned comment: ${describeError(error)}`
    );
  }
  return { day, post, pinned, held: false, remade };
};

/**
 * An extra post for today, for the demo subreddit. It is a second door to the
 * same patch: same day, same flush, same Log. It is not recorded as the day's
 * post and gets no pinned comment (shares go under the day's own).
 */
export const openTestPost = async (
  deps: Deps,
  now: number
): Promise<{ id: string; url: string }> => {
  const patch = await loadPatch(deps, now);
  const date = dateOfDay(patch.cfg.launch, patch.day);
  return deps.reddit.createPost(
    newPost(patch, `${postTitle(patch.day, date)} (a second way in)`)
  );
};

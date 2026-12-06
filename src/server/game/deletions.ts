// What the game does when something of Reddit's that it keeps track of is
// deleted (devvit.json triggers onPostDelete and onCommentDelete). The Devvit
// Rules ask that stored content go with the post or comment; ids and
// timestamps may stay.
//
//   one of our daily posts   its day forgets it (post, url, the claims on
//                            posting it, and its pinned comment with it). If
//                            it was today's, the next ensureToday (the
//                            half-hourly tick) makes today's post again,
//                            unless a moderator or an admin removed it: then
//                            the day is held (nopost) and only the
//                            moderators' menu makes it again. Nothing is
//                            posted from the trigger itself.
//   a day's pinned comment   its day forgets it (comment, pinned, the pin
//                            tries, the claims on commenting). For today the
//                            next ensureToday posts and pins a new one,
//                            unless a moderator or an admin removed it
//                            (nocomment, as above).
//   a player's share reply   the mark that holds its id becomes SHARE_GONE:
//                            the id goes, and the day's share stays spent
//                            (one reply a day).
//   a stray (share.ts)       dropped from the list of replies to delete.
//   anything else            ignored. Every comment deleted anywhere in the
//                            subreddit comes here, so the cheap tests come
//                            first and nothing is read whole.
//
// Who removed it is told by the trigger's source: the author (the app
// account, for our post and pinned comment) deleting their own is USER;
// anything else (MODERATOR, ADMIN, or a source the trigger does not tell) is
// taken as a removal that must not be undone by a robot.
//
// Delivery is at least once and in any order, so each step only removes what
// still names the deleted id, and compares and deletes in one watched
// transaction (persist.ts, writeIfStill): a second delivery finds nothing to
// do, and a late one cannot remove a newer post or comment made since, even
// if it was paused between its read and its write while the newer one was
// made.

import { DAY, KEYS, KEEP_DAYS, SIT, dayTtlSeconds } from './keys.ts';
import { expiringHash, todayOf } from './patch.ts';
import type { Deps } from './patch.ts';
import { writeIfStill } from './persist.ts';
import { SHARE_GONE, parseCfg } from './records.ts';
import type { Cfg } from './records.ts';

/** What a delete trigger found to do. For the log. */
export type Deleted =
  | 'todays-post'
  | 'past-post'
  | 'todays-comment'
  | 'past-comment'
  | 'share-reply'
  | 'stray'
  | 'ignored';

/** A deleted post, as the trigger tells it. */
export type DeletedPost = {
  postId: string;
  /**
   * Removed by a moderator or an admin (or by somebody the trigger does not
   * name), rather than deleted by its own author.
   */
  byModerator: boolean;
};

/** A deleted comment, as the trigger tells it. */
export type DeletedComment = {
  commentId: string;
  /** The post or comment it hung under. */
  parentId: string;
  /** Its author's user id ("t2_..."), when the trigger says. */
  authorId: string | null;
  /** As DeletedPost.byModerator. */
  byModerator: boolean;
};

// How far back a deleted id is looked for. Share marks expire with their
// day (KEEP_DAYS); past that only ids are left, and ids may stay.
const LOOK_BACK_DAYS = KEEP_DAYS + 1;

// The installation record, without creating one: an installation that has
// none has stored nothing to delete.
const cfgOf = async (deps: Deps): Promise<Cfg | null> =>
  parseCfg(await deps.store.hGetAll(KEYS.cfg));

// The day whose record holds `id` in `field`, from today back. null if none.
const dayHolding = async (
  deps: Deps,
  today: number,
  field: string,
  id: string
): Promise<number | null> => {
  const days: number[] = [];
  for (let d = today; d >= 1 && d > today - LOOK_BACK_DAYS; d--) days.push(d);
  const values = await Promise.all(
    days.map((d) => deps.store.hGet(KEYS.day(d), field))
  );
  const at = values.findIndex((value) => value === id);
  return days[at] ?? null;
};

// The claims daily.ts makes on a step: `{step}?{n}`.
const claimsOn = (meta: Record<string, string>, step: string): string[] =>
  Object.keys(meta).filter((field) =>
    new RegExp(`^${step}\\?\\d+$`).test(field)
  );

// The fields of a day that belong to its pinned comment.
const commentFields = (meta: Record<string, string>): string[] => [
  DAY.comment,
  DAY.pinned,
  DAY.pinTries,
  DAY.unpinned,
  ...claimsOn(meta, DAY.comment),
];

/** One of our posts was deleted. */
export const postDeleted = async (
  deps: Deps,
  now: number,
  deleted: DeletedPost
): Promise<Deleted> => {
  const { postId, byModerator } = deleted;
  const cfg = await cfgOf(deps);
  if (cfg === null) return 'ignored';
  const today = todayOf(cfg, now);
  const day = await dayHolding(deps, today, DAY.post, postId);
  if (day === null) return 'ignored';
  const key = KEYS.day(day);
  // Compared and deleted in one transaction: a run that made a newer post
  // since must keep it. The pinned comment hangs under the post and goes
  // with it. With the claims gone, the next run posts at once instead of
  // looking on Reddit first (where the deleted post might still be listed),
  // unless a moderator's removal holds the day.
  const done = await writeIfStill(deps, key, (meta) => {
    if (meta[DAY.post] !== postId) return null;
    return [
      {
        op: 'hDel',
        key,
        fields: [
          DAY.post,
          DAY.url,
          ...claimsOn(meta, DAY.post),
          ...commentFields(meta),
        ],
      },
      ...(byModerator
        ? [{ op: 'hSet' as const, key, fieldValues: { [DAY.postHeld]: '1' } }]
        : []),
    ];
  });
  if (!done) return 'ignored';
  return day === today ? 'todays-post' : 'past-post';
};

/** A comment was deleted: perhaps ours, perhaps a player's share. */
export const commentDeleted = async (
  deps: Deps,
  now: number,
  deleted: DeletedComment
): Promise<Deleted> => {
  const { store } = deps;
  const { commentId, parentId, authorId, byModerator } = deleted;
  const cfg = await cfgOf(deps);
  if (cfg === null) return 'ignored';
  const today = todayOf(cfg, now);

  if ((await store.hGet(KEYS.strays, commentId)) !== undefined) {
    await store.hDel(KEYS.strays, [commentId]);
    return 'stray';
  }

  const pinnedDay = await dayHolding(deps, today, DAY.comment, commentId);
  if (pinnedDay !== null) {
    const key = KEYS.day(pinnedDay);
    const done = await writeIfStill(deps, key, (meta) => {
      if (meta[DAY.comment] !== commentId) return null;
      return [
        { op: 'hDel', key, fields: commentFields(meta) },
        ...(byModerator
          ? [
              {
                op: 'hSet' as const,
                key,
                fieldValues: { [DAY.commentHeld]: '1' },
              },
            ]
          : []),
      ];
    });
    if (!done) return 'ignored';
    return pinnedDay === today ? 'todays-comment' : 'past-comment';
  }

  // A share reply hangs under a day's pinned comment. If that comment has
  // been forgotten meanwhile, the reply is most likely today's or
  // yesterday's.
  const parentDay = await dayHolding(deps, today, DAY.comment, parentId);
  const days =
    parentDay !== null ? [parentDay] : [today, today - 1].filter((d) => d >= 1);
  for (const day of days) {
    const key = KEYS.sittings(day);
    let field: string | null = null;
    if (authorId !== null) {
      const mark = await store.hGet(key, SIT.share(authorId));
      if (mark === commentId) field = SIT.share(authorId);
    } else if (parentDay !== null) {
      // Without the author, the day's marks are looked through: only for a
      // reply under one of our pinned comments, never for any comment.
      const marks = await store.hGetAll(key);
      field =
        Object.keys(marks).find(
          (f) => f.startsWith(SIT.share('')) && marks[f] === commentId
        ) ?? null;
    }
    if (field === null) continue;
    // The hash names players: it keeps its expiry, even if it ran out
    // between the read and this write.
    await expiringHash(store, key, dayTtlSeconds(cfg.launch, day, now));
    await store.hSet(key, { [field]: SHARE_GONE });
    return 'share-reply';
  }
  return 'ignored';
};

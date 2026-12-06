// Every Redis key the game uses, in one place. The namespace is one
// installation (the app in one subreddit), so no key names the subreddit.
// {d} is a day number (1 = the launch date, UTC), {f} a flush number (1..),
// {uid} a Reddit user id ("t2_...") or an old-timer's uid.
//
// KEPT (no expiry; holds no account data)
//   cfg                hash     salt     the installation's secret, 64 hex
//                               launch   'YYYY-MM-DD' (UTC) of day 1
//                               Both written once with hSetNX.
//   day:{d}            hash     open:{f}     the OpenedFlush record (hidden
//                                            rule, seeds, barred). hSetNX:
//                                            the single act of opening.
//                               practice     the day's practice flush, the
//                                            one guests play (an OpenedFlush
//                                            keyed by practiceSalt; hidden
//                                            rule). hSetNX, read back.
//                               closed:{f}   '1' once the page is indexed in
//                                            `guide` and its names are saved.
//                               otd:{f}      the old-timers whose death in
//                                            this flush has been counted.
//                               before       '1' once the day before has been
//                                            looked at and, if its last flush
//                                            was cracked and never closed,
//                                            closed (patch.ts).
//                               post, url    the daily post's id and URL
//                               comment      the pinned comment's id
//                               pinned       '1' once it is stickied
//                               pin?         how many times pinning it has
//                                            been tried (hIncrBy)
//                               unpinned     the pinned comment's id, once a
//                                            share found that a moderator had
//                                            unpinned it: nothing pins it
//                                            again by itself. The tick counts
//                                            it as pinned again if a
//                                            moderator pins it again; the
//                                            moderators' menu clears it and
//                                            pins it on purpose (daily.ts).
//                               post?{n}, comment?{n}
//                                            claims on those two steps: the
//                                            time the n-th attempt began, or
//                                            'failed' (daily.ts).
//                               nopost, nocomment
//                                            a moderator or an admin removed
//                                            the day's post (or its pinned
//                                            comment): nothing makes it again
//                                            by itself. The moderators' menu
//                                            ("Open today's patch") clears
//                                            both and makes it on purpose
//                                            (deletions.ts, daily.ts).
//   pages:{d}          hash     {f}          the field-guide page of a
//                                            cracked flush (rule, tallies,
//                                            honours without names, the
//                                            day's running totals). hSetNX:
//                                            the single act of closing. Kept
//                                            apart from day:{d}, which every
//                                            request reads whole: a request
//                                            reads only the latest few.
//   guide              zset     member '{d}.{f}', score d * 1000 + f: one per
//                               cracked flush, for the Field Guide's paging.
//   otdeaths           hash     old-timer uid -> lifetime deaths ("Ambrose,
//                               deceased 11 times"). Rewritten from the
//                               sorted sets below, never incremented.
//   otdied:{uid}       zset     one per old-timer: member '{d}.{f}', score d,
//                               for every flush they died in. zAdd is safe to
//                               repeat and zCard is the count.
//   strays             hash     comment id -> { since, tries, next, told }
//                               as JSON: share replies Reddit posted under
//                               the app's name that could not be deleted on
//                               the spot. The tick tries again, further apart
//                               each time, and never gives up; one that has
//                               been up a day is logged loudly once a day
//                               (share.ts). App comments only, so nobody is
//                               named; the field goes once the comment is
//                               gone.
//
// EXPIRES 2 DAYS AFTER ITS LAST WRITE (it names players)
//   unsure             hash     '{d}:{uid}' -> { thread, text, name, at } as
//                               JSON: a share reply claimed and not yet
//                               confirmed. Written before Reddit is asked and
//                               crossed off once the request has settled it;
//                               what is left (a lost answer, an unreadable
//                               thread, a request that died) the tick settles
//                               from the thread: the player's reply is
//                               recorded, one under the app's name is
//                               deleted, none gives the share back. No note
//                               is kept past two days less an hour, whatever
//                               the thread says, so later notes renewing the
//                               hash cannot keep an old one (share.ts).
//                               Created with a placeholder and expired before
//                               a player goes in.
//
// EXPIRE 30 DAYS AFTER THEIR DAY BEGINS (they hold user ids and names)
//   log:{d}:{f}        hash     n          the seq counter, written with
//                                          each row in one transaction
//                                          (patch.ts, appendRow)
//                               {seq}      a player's Log row, as JSON
//                               ot{k}      an old-timer's later tasting
//                                          (hSetNX: k names the tasting)
//   sit:{d}            hash     s:{uid}    the sitting record: flush, hand,
//                                          when it began. hSetNX: one a day.
//                               sh:{uid}   the share reply's comment id,
//                                          'pending:{ms}' while it is
//                                          posted, or 'gone' once the reply
//                                          was deleted (the share stays
//                                          spent)
//   names:{d}          hash     u:{uid}    { name, avatar } of a forager;
//                                          { name: FORAGER, avatar: null }
//                                          once they took their name out
//                                          (forget.ts): their rows of the
//                                          day are written unsigned too
//                               h:{f}      who won a cracked flush's honours
//   board:{d}          zset     member uid, score the day's points (and
//                               PLACEHOLDER at -1, never shown)
//   Each of these gets its expiry BEFORE anything that names a player is
//   written to it, so no failure can leave a name without one: each Log row
//   is written together with the hash's expiry in one transaction; sit:,
//   names: and board: are created by a placeholder (field or member
//   PLACEHOLDER, naming nobody), then expired, then written (player.ts,
//   expiringDayKey). The expiry is applied again on later writes, and the
//   half-hourly tick refreshes today's and yesterday's (daily.ts,
//   refreshExpiries).
//
// EXPIRE 30 DAYS AFTER THE PLAYER LAST FORAGED
//   user:{uid}         string   streak state and lifetime numbers, as JSON
//                               (records.ts, UserState)
//   life:{uid}         string   the life list, as JSON: species id ->
//                               '{d}:{fate}'
//   Both are plain strings written whole with their expiry in the same
//   command, so neither can ever be half written or left without one. The
//   expiry is counted from the last forage (UserState.foragedAt: sitting
//   down, a bite, a call, a share), never from a read: a record rewritten by
//   a read (the daily catch-up) keeps the expiry its last forage gave it.
//
// EXPIRES IN SECONDS
//   lock:{uid}         string   held around one player's eat, call or share,
//                               and around bringing their numbers up to date
//
// EXPIRES IN HOURS
//   asapp              string   the instant (ms) the as-app cooldown ends,
//                               set with that expiry: Reddit posted a share
//                               reply under the app's name, so nobody's
//                               share is tried until then (share.ts). Names
//                               nobody.
//
// Why the 30 days: an account that is deleted must leave our storage within
// 30 days and there is no trigger for it, so everything that names a user
// expires on its own. A cracked flush's page stays (D10); its honours are
// stored without names, and the names live in names:{d}.

import { dateOfDay } from '../engine/index.ts';

export const KEYS = {
  cfg: 'cfg',
  guide: 'guide',
  oldTimerCounts: 'otdeaths',
  strays: 'strays',
  unsure: 'unsure',
  asApp: 'asapp',
  day: (day: number): string => `day:${day}`,
  pages: (day: number): string => `pages:${day}`,
  log: (day: number, flush: number): string => `log:${day}:${flush}`,
  sittings: (day: number): string => `sit:${day}`,
  names: (day: number): string => `names:${day}`,
  board: (day: number): string => `board:${day}`,
  user: (uid: string): string => `user:${uid}`,
  life: (uid: string): string => `life:${uid}`,
  lock: (uid: string): string => `lock:${uid}`,
  oldTimerDied: (uid: string): string => `otdied:${uid}`,
} as const;

/** Fields of day:{d}. */
export const DAY = {
  open: (flush: number): string => `open:${flush}`,
  practice: 'practice',
  closed: (flush: number): string => `closed:${flush}`,
  oldTimersDead: (flush: number): string => `otd:${flush}`,
  before: 'before',
  pinTries: 'pin?',
  post: 'post',
  url: 'url',
  comment: 'comment',
  pinned: 'pinned',
  unpinned: 'unpinned',
  postHeld: 'nopost',
  commentHeld: 'nocomment',
} as const;

/** Fields of pages:{d}. */
export const PAGES = {
  flush: (flush: number): string => String(flush),
} as const;

/**
 * The field (of sit:{d} and names:{d}) or member (of board:{d}) that creates
 * a per-day key before its expiry is set. It names nobody.
 */
export const PLACEHOLDER = '_';

/** Fields of log:{d}:{f}. */
export const LOG = {
  counter: 'n',
  row: (seq: number): string => String(seq),
  oldTimer: (k: number): string => `ot${k}`,
} as const;

/** Fields of sit:{d}. */
export const SIT = {
  sitting: (uid: string): string => `s:${uid}`,
  share: (uid: string): string => `sh:${uid}`,
} as const;

/** Fields of names:{d}. */
export const NAMES = {
  forager: (uid: string): string => `u:${uid}`,
  honours: (flush: number): string => `h:${flush}`,
} as const;

const DAY_MS = 86_400_000;

/**
 * How long shares stay off for everyone once Reddit has posted one under the
 * app's name. Long enough not to post and delete a reply for every player
 * who taps Share in a busy hour, short enough that the button is back the
 * same day once Reddit posts as the player (the app approved, or consent
 * given). Six hours.
 */
export const AS_APP_COOLDOWN_MS = 6 * 3_600_000;

/** The name of a forager who took theirs out of the Log (forget.ts). */
export const FORAGER = 'a forager';

/** Their face for the day (names:{d} u:{uid}) once they did. */
export const FORGOTTEN_FACE = JSON.stringify({ name: FORAGER, avatar: null });

/** Seconds the `unsure` hash lives after its last write. */
export const UNSURE_TTL_SECONDS = 2 * 86_400;

/** How long anything that names a user is kept. */
export const KEEP_DAYS = 30;

/** Seconds a per-player key lives after its last write. */
export const USER_TTL_SECONDS = KEEP_DAYS * 86_400;

/** The first instant of a day, epoch ms. */
export const dayStartMs = (launch: string, day: number): number =>
  Date.parse(`${dateOfDay(launch, day)}T00:00:00Z`);

/**
 * Seconds from now until a per-day key should go: KEEP_DAYS after the day
 * begins, so nothing written during the day is kept longer than that.
 */
export const dayTtlSeconds = (
  launch: string,
  day: number,
  now: number
): number => {
  const until = dayStartMs(launch, day) + KEEP_DAYS * DAY_MS;
  return Math.max(60, Math.ceil((until - now) / 1000));
};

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
//                               page:{f}     the field-guide page of a
//                                            cracked flush (rule, tallies,
//                                            honours without names). hSetNX:
//                                            the single act of closing.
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
//                               post?{n}, comment?{n}
//                                            claims on those two steps: the
//                                            time the n-th attempt began, or
//                                            'failed' (daily.ts).
//   guide              zset     member '{d}.{f}', score d * 1000 + f: one per
//                               cracked flush, for the Field Guide's paging.
//   otdeaths           hash     old-timer uid -> lifetime deaths ("Ambrose,
//                               deceased 11 times"). Rewritten from the
//                               sorted sets below, never incremented.
//   otdied:{uid}       zset     one per old-timer: member '{d}.{f}', score d,
//                               for every flush they died in. zAdd is safe to
//                               repeat and zCard is the count.
//
// EXPIRE 30 DAYS AFTER THEIR DAY BEGINS (they hold user ids and names)
//   log:{d}:{f}        hash     n          the seq counter (hIncrBy)
//                               {seq}      a player's Log row, as JSON
//                               ot{k}      an old-timer's later tasting
//                                          (hSetNX: k names the tasting)
//   sit:{d}            hash     s:{uid}    the sitting record: flush, hand,
//                                          when it began. hSetNX: one a day.
//                               sh:{uid}   the share reply's comment id, or
//                                          'pending:{ms}' while it is posted
//   names:{d}          hash     u:{uid}    { name, avatar } of a forager
//                               h:{f}      who won a cracked flush's honours
//   board:{d}          zset     member uid, score the day's points
//   A hash or sorted set gets its expiry in a second command, right after
//   its first write. If the store fails between the two, the half-hourly
//   tick sets it (daily.ts, refreshExpiries: today and yesterday).
//
// EXPIRE 30 DAYS AFTER THE PLAYER LAST FORAGED
//   user:{uid}         string   streak state and lifetime numbers, as JSON
//                               (records.ts, UserState)
//   life:{uid}         string   the life list, as JSON: species id ->
//                               '{d}:{fate}'
//   Both are plain strings written whole with their expiry in the same
//   command, so neither can ever be half written or left without one.
//
// EXPIRES IN SECONDS
//   lock:{uid}         string   held around one player's eat, call or share,
//                               and around bringing their numbers up to date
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
  day: (day: number): string => `day:${day}`,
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
  page: (flush: number): string => `page:${flush}`,
  closed: (flush: number): string => `closed:${flush}`,
  oldTimersDead: (flush: number): string => `otd:${flush}`,
  before: 'before',
  pinTries: 'pin?',
  post: 'post',
  url: 'url',
  comment: 'comment',
  pinned: 'pinned',
} as const;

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

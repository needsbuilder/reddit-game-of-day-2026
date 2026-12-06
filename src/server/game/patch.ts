// The pass every request begins with: find out what day it is, make sure the
// installation is set up and today's patch is in order, and hand back the
// open flush, folded.
//
// The day is the UTC clock day, always (D1). A post is only a door.
//
// In order:
//   1. cfg: the salt and the launch date, written once.
//   2. on the first use of a new day, the day before is looked at once: a
//      last flush that was cracked and never closed (its closing request
//      failed at midnight) gets its page.
//   3. today's flush 1 is open (lazily: the first request of a day opens it;
//      no scheduler job is needed for the game itself).
//   4. old-timer tastings that have fallen due are added to the open flush's
//      Log, and a stalled flush gets one more.
//   5. a cracked flush is closed (its page stored) and the next one opened.
//
// Every write is either a set-if-absent whose winner everybody then reads
// back, or an absolute value that is safe to write twice. So the pass can be
// run by any number of requests at once and repeated after any failure: it
// picks up wherever the last one stopped.
//
// What may fail without failing the request: every write after today's first
// flush is open. Steps 2 and 4 and the count of the old-timers' deaths are
// housekeeping that the next request does anyway. Step 5 is more than that,
// but a read can still be answered without it: the cracked flush is handed
// back as it is, marked `closing`, and the next request closes it and opens
// the next. Only a pass that cannot read, or cannot open the day's first
// flush (there is nothing to show without it), fails.
//
// Two races are known and left in, because nothing is lost or doubled by
// them. An old-timer's row can still land in a flush in the instant between
// the check that it is open and the write (the window is one store call), and
// a tasting chosen so as not to crack the flush can crack it when a player's
// row with an earlier seq lands after the choice was made. The fold copes
// with both: the flush is cracked a row sooner than its page says.

import type { LogEntry, Who } from '../../shared/log.ts';
import { parseLogEntry } from '../../shared/log.ts';
import { OLD_TIMERS } from '../../shared/oldtimers.ts';
import {
  MAX_SEEDS,
  STALL_AFTER,
  dayNumber,
  foldFlush,
  judgeTasting,
  nextOldTimerTasting,
  oldTimerDripDue,
  openFlush,
  parseOpenedFlush,
} from '../engine/index.ts';
import type { Fold, OpenedFlush } from '../engine/index.ts';
import type { RedditPort } from '../reddit.ts';
import type { Store } from '../store.ts';
import { describeError } from './errors.ts';
import {
  DAY,
  KEYS,
  LOG,
  NAMES,
  PAGES,
  PLACEHOLDER,
  dayStartMs,
  dayTtlSeconds,
} from './keys.ts';
import {
  NO_TOTALS,
  pageRecordOf,
  parseCfg,
  parseJson,
  parsePageRecord,
} from './records.ts';
import type { Cfg, HonourNames } from './records.ts';

/** What the game is given to work with. */
export type Deps = {
  store: Store;
  reddit: RedditPort;
  /** 64 fresh hex characters (randomBytes(32)): the salt, and lock tokens. */
  random: () => string;
  /** Wait this many milliseconds (between retries of a write that must land). */
  sleep: (ms: number) => Promise<void>;
};

/** One flush as a request sees it: the record, the rows since, the fold. */
export type FlushView = {
  flush: number;
  opened: OpenedFlush;
  rows: LogEntry[];
  fold: Fold;
};

/** Today's patch, in order, as of one request. */
export type Patch = {
  cfg: Cfg;
  day: number;
  /** day:{d} as read (and updated) by this pass. */
  meta: Record<string, string>;
  /** The day's latest flush: the one that is open now. Not cracked, unless `closing`. */
  open: FlushView;
  /**
   * `open` is cracked, and this pass could not store its page or open the
   * flush after it (the store refused a write). Read it, show it, but begin
   * no sitting and take no call on it; the next request moves on.
   */
  closing: boolean;
};

const utcDate = (now: number): string =>
  new Date(now).toISOString().slice(0, 10);

/** The salt and launch date, creating them on an installation's first call. */
export const ensureCfg = async (deps: Deps, now: number): Promise<Cfg> => {
  const { store } = deps;
  const raw = await store.hGetAll(KEYS.cfg);
  const found = parseCfg(raw);
  if (found !== null) return found;
  if (raw['salt'] === undefined) {
    await store.hSetNX(KEYS.cfg, 'salt', deps.random());
  }
  if (raw['launch'] === undefined) {
    await store.hSetNX(KEYS.cfg, 'launch', utcDate(now));
  }
  // Read back: another request may have won either field.
  const cfg = parseCfg(await store.hGetAll(KEYS.cfg));
  if (cfg === null) throw new Error('the installation record is unreadable');
  return cfg;
};

/**
 * The day number of an instant. Day 1 is the launch date. One request can
 * find itself a moment before it: two first requests of an installation
 * either side of midnight, and the later one's date became the launch date.
 * That request is served day 1.
 */
export const todayOf = (cfg: Cfg, now: number): number => {
  const day = dayNumber(cfg.launch, now);
  if (day === 0) return 1;
  if (day < 1) throw new Error('the clock is before the launch date');
  return day;
};

/** The highest flush number that has an open record today, 0 if none. */
export const lastOpened = (meta: Record<string, string>): number => {
  let flush = 0;
  while (meta[DAY.open(flush + 1)] !== undefined) flush += 1;
  return flush;
};

const openedOf = (
  meta: Record<string, string>,
  day: number,
  flush: number
): OpenedFlush => {
  const opened = parseOpenedFlush(parseJson(meta[DAY.open(flush)]));
  if (opened === null) {
    // Say which record, never what is in it: it holds the hidden rule.
    throw new Error(`the record of day ${day} flush ${flush} is unreadable`);
  }
  return opened;
};

// Open a flush if nobody has. The hSetNX is the single act of opening; the
// record is then read back, so every request works from the winner's.
const ensureOpen = async (
  deps: Deps,
  cfg: Cfg,
  day: number,
  flush: number,
  meta: Record<string, string>,
  now: number
): Promise<OpenedFlush> => {
  const field = DAY.open(flush);
  if (meta[field] === undefined) {
    // The day's first flush is dated from midnight UTC whenever it is first
    // asked for, so a late cron or a quiet morning changes nothing: the
    // old-timers' tastings since midnight are caught up by the drip below.
    // A later flush opens when the one before it is cracked.
    const openedAt = flush === 1 ? dayStartMs(cfg.launch, day) : now;
    const fresh = openFlush(
      { salt: cfg.salt, launch: cfg.launch, day, flush },
      openedAt
    );
    const key = KEYS.day(day);
    await deps.store.hSetNX(key, field, JSON.stringify(fresh));
    const stored = await deps.store.hGet(key, field);
    if (stored === undefined) {
      throw new Error(`day ${day} flush ${flush} did not open`);
    }
    meta[field] = stored;
  }
  return openedOf(meta, day, flush);
};

/** The rows written to a flush's Log hash so far, in seq order. */
export const readRows = async (
  store: Store,
  day: number,
  flush: number
): Promise<LogEntry[]> => {
  const raw = await store.hGetAll(KEYS.log(day, flush));
  const rows: LogEntry[] = [];
  for (const [field, text] of Object.entries(raw)) {
    if (field === LOG.counter) continue;
    const row = parseLogEntry(parseJson(text));
    if (row === null) {
      console.error(
        `[patch] skipped an unreadable Log row: day ${day} flush ${flush} field ${field}`
      );
      continue;
    }
    rows.push(row);
  }
  return rows.sort((a, b) => a.seq - b.seq);
};

/** A flush of today that is already open, as it stands. No writes. */
export const viewFlush = async (
  store: Store,
  patch: Pick<Patch, 'day' | 'meta'>,
  flush: number
): Promise<FlushView> => {
  const opened = openedOf(patch.meta, patch.day, flush);
  const rows = await readRows(store, patch.day, flush);
  return { flush, opened, rows, fold: foldFlush(opened, rows) };
};

/**
 * Take the next seq of a flush's Log. The counter lives in the Log hash, so
 * the hash exists from here on and its expiry is set before any row is
 * written: a row can never be left behind without one.
 */
export const nextSeq = async (
  store: Store,
  cfg: Cfg,
  day: number,
  flush: number,
  now: number
): Promise<number> => {
  const key = KEYS.log(day, flush);
  const n = await store.hIncrBy(key, LOG.counter, 1);
  await store.expire(key, dayTtlSeconds(cfg.launch, day, now));
  return MAX_SEEDS + n;
};

// One later old-timer tasting. The row goes into the Log hash under a field
// named for the tasting (ot{k}) with hSetNX, so the write is at once the
// claim and the commit: two requests cannot both add tasting k, and a
// request that fails before the write leaves nothing to clean up.
// null: the flush was closed while this request was on its way to it (its
// page is stored), and nothing was written.
const appendOldTimer = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day'>,
  view: { flush: number; opened: OpenedFlush; rows: LogEntry[] },
  k: number,
  tasting: { who: Who; species: number },
  ts: number,
  now: number
): Promise<LogEntry | null> => {
  const { store } = deps;
  const key = KEYS.log(patch.day, view.flush);
  const seq = await nextSeq(store, patch.cfg, patch.day, view.flush, now);
  const row = judgeTasting({
    rule: view.opened.rule,
    before: foldFlush(view.opened, view.rows),
    seq,
    who: tasting.who,
    species: tasting.species,
    ts,
  });
  // Looked at last, as near to the write as it can be.
  const page = await store.hGet(KEYS.pages(patch.day), PAGES.flush(view.flush));
  if (page !== undefined) return null;
  const field = LOG.oldTimer(k);
  if ((await store.hSetNX(key, field, JSON.stringify(row))) === 1) return row;
  const theirs = parseLogEntry(parseJson(await store.hGet(key, field)));
  if (theirs === null) {
    throw new Error(
      `old-timer tasting ${k} of flush ${view.flush} is unreadable`
    );
  }
  return theirs;
};

// Old-timers first. The drip: tastings at times fixed when the flush opened,
// never cracking it, over once four or fewer theories stand. Then the
// stall-breaker: when the players' last few tastings ruled nothing out, one
// more old-timer goes in. It does not crack the flush either (D8).
// Answers 'closed' when the flush turned out to be closed already.
const oldTimersFirst = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day'>,
  view: { flush: number; opened: OpenedFlush; rows: LogEntry[] },
  now: number
): Promise<'done' | 'closed'> => {
  const key = { salt: patch.cfg.salt, day: patch.day, flush: view.flush };
  const quietly = { mayCrack: false };
  for (const due of oldTimerDripDue(view.opened, key, view.rows, now)) {
    const tasting = nextOldTimerTasting(
      view.opened,
      key,
      due.k,
      view.rows,
      quietly
    );
    if (tasting === null) break;
    const row = await appendOldTimer(
      deps,
      patch,
      view,
      due.k,
      tasting,
      due.at,
      now
    );
    if (row === null) return 'closed';
    view.rows.push(row);
  }

  const fold = foldFlush(view.opened, view.rows);
  if (fold.cracked || fold.idle < STALL_AFTER) return 'done';
  // Named for the Log it answers, so requests that see the same stall add
  // the same tasting once.
  const k = 1000 + (fold.entries[fold.entries.length - 1]?.seq ?? 0);
  const tasting = nextOldTimerTasting(view.opened, key, k, view.rows, quietly);
  if (tasting === null) return 'done';
  const row = await appendOldTimer(deps, patch, view, k, tasting, now, now);
  if (row === null) return 'closed';
  view.rows.push(row);
  return 'done';
};

// "Ambrose, deceased 11 times." An old-timer dies at most once in a flush, so
// the count is the number of flushes they died in: a sorted set per old-timer
// with one member per such flush. Adding a member twice changes nothing, and
// the totals are rewritten from zCard, so this is safe to repeat. The list of
// who has been counted for this flush is kept in day:{d} and written last.
const countOldTimerDeaths = async (
  store: Store,
  patch: Pick<Patch, 'day' | 'meta'>,
  view: FlushView
): Promise<void> => {
  const dead = OLD_TIMERS.filter(
    (oldTimer) => view.fold.sittings.get(oldTimer.uid)?.dead === true
  ).map((oldTimer) => oldTimer.uid);
  const field = DAY.oldTimersDead(view.flush);
  const mark = dead.join(',');
  const counted = patch.meta[field] ?? '';
  if (counted === mark) return;

  const already = counted === '' ? [] : counted.split(',');
  const totals: Record<string, string> = {};
  for (const uid of dead) {
    if (already.includes(uid)) continue;
    const key = KEYS.oldTimerDied(uid);
    await store.zAdd(key, {
      member: `${patch.day}.${view.flush}`,
      score: patch.day,
    });
    totals[uid] = String(await store.zCard(key));
  }
  if (Object.keys(totals).length > 0) {
    await store.hSet(KEYS.oldTimerCounts, totals);
  }
  await store.hSet(KEYS.day(patch.day), { [field]: mark });
  patch.meta[field] = mark;
};

// Who won the honours of a stored page: the foragers of the Log entries the
// page points at.
const honourNamesOf = (
  fold: Fold,
  page: { canary: { seq: number } | null; calledIt: { seq: number } | null }
): HonourNames => {
  const whoAt = (at: { seq: number } | null): Who | null => {
    if (at === null) return null;
    const entry = fold.entries.find((e) => e.seq === at.seq);
    return entry === undefined
      ? null
      : { uid: entry.who.uid, name: entry.who.name };
  };
  return { canary: whoAt(page.canary), calledIt: whoAt(page.calledIt) };
};

/**
 * Make sure a per-day hash that will name players has its expiry before it
 * does: create it with a placeholder field that names nobody, then expire it.
 * Expire on a missing key does nothing, so the placeholder comes first.
 */
export const expiringHash = async (
  store: Store,
  key: string,
  seconds: number
): Promise<void> => {
  await store.hSetNX(key, PLACEHOLDER, '1');
  await store.expire(key, seconds);
};

// The day's totals before a flush: the running totals on the page before it.
const totalsBefore = async (
  store: Store,
  day: number,
  flush: number
): Promise<Record<'tastings' | 'fed' | 'dead', number>> => {
  if (flush <= 1) return NO_TOTALS;
  const page = parsePageRecord(
    await store.hGet(KEYS.pages(day), PAGES.flush(flush - 1))
  );
  return page === null ? NO_TOTALS : page.dayTotals;
};

// Close a cracked flush. Storing the page (hSetNX) is the single act of
// closing. The rest can be repeated: index the page in the Field Guide, save
// the names of its honours where they will expire, and mark it done.
const closeFlush = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day' | 'meta'>,
  view: FlushView,
  now: number
): Promise<void> => {
  const { store } = deps;
  const { day, meta } = patch;
  const closedField = DAY.closed(view.flush);
  if (meta[closedField] === '1') return;

  const pagesKey = KEYS.pages(day);
  const pageField = PAGES.flush(view.flush);
  let stored = await store.hGet(pagesKey, pageField);
  if (stored === undefined) {
    const before = await totalsBefore(store, day, view.flush);
    const record = pageRecordOf(view.flush, view.fold, now, before);
    await store.hSetNX(pagesKey, pageField, JSON.stringify(record));
    stored = await store.hGet(pagesKey, pageField);
    if (stored === undefined) {
      throw new Error(`day ${day} flush ${view.flush} did not close`);
    }
  }
  const page = parsePageRecord(stored);
  if (page === null) {
    throw new Error(`the page of day ${day} flush ${view.flush} is unreadable`);
  }
  await store.zAdd(KEYS.guide, {
    member: `${day}.${view.flush}`,
    score: day * 1000 + view.flush,
  });
  const namesKey = KEYS.names(day);
  await expiringHash(
    store,
    namesKey,
    dayTtlSeconds(patch.cfg.launch, day, now)
  );
  await store.hSet(namesKey, {
    [NAMES.honours(view.flush)]: JSON.stringify(honourNamesOf(view.fold, page)),
  });
  await store.hSet(KEYS.day(day), { [closedField]: '1' });
  meta[closedField] = '1';
};

// The day before, looked at once on the first use of a new day. Within a day
// the next request finishes whatever one request left undone; across
// midnight nobody would, because every later request works on the new day.
// What can be left: a last flush whose Log cracked it and whose closing
// request failed. It is closed here, late: its page, its line in the Field
// Guide, its honours. No flush is opened after it.
const finishDay = async (
  deps: Deps,
  cfg: Cfg,
  day: number,
  now: number
): Promise<void> => {
  const { store } = deps;
  const meta = await store.hGetAll(KEYS.day(day));
  const flush = lastOpened(meta);
  if (flush === 0) return;
  if (meta[DAY.closed(flush)] === '1') return;
  // An unreadable record is not something a later day can mend.
  if (parseOpenedFlush(parseJson(meta[DAY.open(flush)])) === null) return;
  const patch = { cfg, day, meta };
  const view = await viewFlush(store, patch, flush);
  // Only a cracked flush ever has a page: an uncracked one is the day's
  // unsolved flush, told by the Field Guide.
  if (view.fold.contradicted || !view.fold.cracked) return;
  await countOldTimerDeaths(store, patch, view);
  await closeFlush(deps, patch, view, now);
};

// A flush opened from its seeds alone is never cracked, so one pass closes
// at most one flush (or two, when another request closed one under it). The
// limit is only there to make the loop finite.
const MAX_STEPS = 5;

/** Today's patch, put in order. See the top of this file. */
export const loadPatch = async (deps: Deps, now: number): Promise<Patch> => {
  const { store } = deps;
  const cfg = await ensureCfg(deps, now);
  const day = todayOf(cfg, now);
  const dayKey = KEYS.day(day);
  const meta = await store.hGetAll(dayKey);
  const patch = { cfg, day, meta };

  if (day > 1 && meta[DAY.before] === undefined) {
    try {
      await finishDay(deps, cfg, day - 1, now);
      await store.hSet(dayKey, { [DAY.before]: '1' });
      meta[DAY.before] = '1';
    } catch (error) {
      // The next request tries again.
      console.error(
        `[patch] day ${day - 1} was not finished: ${describeError(error)}`
      );
    }
  }

  let flush = Math.max(1, lastOpened(meta));
  // Without the latest flush there is nothing to show: this must succeed.
  let opened = await ensureOpen(deps, cfg, day, flush, meta, now);
  for (let step = 0; step < MAX_STEPS; step++) {
    const rows = await readRows(store, day, flush);
    let fold = foldFlush(opened, rows);
    // Only a flush whose Log has cracked it can have a page; one that has
    // not is open, and the old-timers go first.
    if (!fold.contradicted && !fold.cracked) {
      let went: 'done' | 'closed' = 'done';
      try {
        went = await oldTimersFirst(deps, patch, { flush, opened, rows }, now);
      } catch (error) {
        // Whatever was added before the failure is in `rows`; the rest is
        // added by the next request.
        console.error(
          `[patch] the old-timers were held up: ${describeError(error)}`
        );
      }
      if (went === 'closed') {
        // Somebody cracked and closed it while this request was on its way:
        // read it again (the row that cracked it is written by now).
        Object.assign(meta, await store.hGetAll(dayKey));
        continue;
      }
      fold = foldFlush(opened, rows);
    }
    if (fold.contradicted) {
      throw new Error(
        `the Log of day ${day} flush ${flush} contradicts itself`
      );
    }
    const view: FlushView = { flush, opened, rows, fold };
    if (!fold.cracked) {
      try {
        await countOldTimerDeaths(store, patch, view);
      } catch (error) {
        console.error(
          `[patch] the old-timers' deaths were not counted: ${describeError(error)}`
        );
      }
      return { ...patch, open: view, closing: false };
    }
    // Cracked: count the old-timers who died in it (now or never), store its
    // page, open the next. If the store refuses, the cracked flush is what
    // this request shows, and the next request carries on from here.
    try {
      await countOldTimerDeaths(store, patch, view);
      await closeFlush(deps, patch, view, now);
      opened = await ensureOpen(deps, cfg, day, flush + 1, meta, now);
    } catch (error) {
      console.error(
        `[patch] day ${day} flush ${flush} is cracked and not yet closed: ${describeError(error)}`
      );
      return { ...patch, open: view, closing: true };
    }
    flush += 1;
  }
  throw new Error(`day ${day} keeps cracking: gave up at flush ${flush}`);
};

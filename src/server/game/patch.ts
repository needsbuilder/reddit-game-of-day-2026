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
// Every Log row, a player's or an old-timer's, is appended by appendRow: the
// seq is taken and the row published in one watched transaction, judged on
// the Log exactly as it stands at that moment. So rows are published in seq
// order (whoever can read row n can read every row before it), an old-timer
// never lands in a flush whose page is stored, and a tasting chosen so as not
// to crack the flush cannot crack it after all.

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
import type { Store, TxOutcome } from '../store.ts';
import { describeError } from './errors.ts';
import { contention, writeIfStill } from './persist.ts';
import {
  DAY,
  FORGOTTEN_FACE,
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

// The rows of a Log hash as read whole, in seq order.
const rowsIn = (
  raw: Record<string, string>,
  day: number,
  flush: number
): LogEntry[] => {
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

/** The rows written to a flush's Log hash so far, in seq order. */
export const readRows = async (
  store: Store,
  day: number,
  flush: number
): Promise<LogEntry[]> =>
  rowsIn(await store.hGetAll(KEYS.log(day, flush)), day, flush);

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
 * What the plan of one Log row decides, given the Log as it stands: the field
 * and the row to write, or why there is none.
 */
export type RowPlan<R> = { field: string; row: LogEntry } | { refused: R };

/**
 * What appendRow did: the row and the Log with it, or the plan's refusal
 * and the Log it was refused on.
 */
export type Appended<R> =
  { row: LogEntry; rows: LogEntry[] } | { refused: R; rows: LogEntry[] };

/**
 * Append one row to a flush's Log. The seq is taken and the row published in
 * one transaction watched on the Log hash (and on `alsoWatch`): the counter,
 * the row and the hash's expiry are written together, or nothing is. So no
 * row is ever reserved under one view of the Log and published after rows
 * that came later: every reader sees one committed order, and the fold, the
 * player's outcome, crackedBy, the honours and the stored page all agree.
 *
 * `plan` is given the rows as they stand (seq order) and the seq the row
 * would take, and answers the field and row to write, or a refusal. If
 * somebody else's row lands between the read and the commit, the commit
 * fails and the row is planned again on the new Log, after a short random
 * wait (persist.ts, contention), for about five seconds; a Log that will not
 * hold still that long is GameError 'busy', and the player's client tries
 * again. A field that is there
 * already (an old-timer's tasting another request wrote) is not written
 * again: that row is answered.
 *
 * A commit that throws may have landed: the field is read back, and the row
 * counts as written if it holds exactly this row.
 */
export const appendRow = async <R>(
  deps: Pick<Deps, 'store' | 'sleep'>,
  cfg: Cfg,
  day: number,
  flush: number,
  now: number,
  plan: (rows: LogEntry[], seq: number) => Promise<RowPlan<R>> | RowPlan<R>,
  alsoWatch: readonly string[] = []
): Promise<Appended<R>> => {
  const { store } = deps;
  const key = KEYS.log(day, flush);
  const again = contention(deps, `the Log of day ${day} flush ${flush}`);
  for (;;) {
    // Filled in by the transaction's plan.
    const seen: {
      rows: LogEntry[];
      decided: RowPlan<R> | null;
      found: string | null;
      text: string;
    } = { rows: [], decided: null, found: null, text: '' };
    let outcome: TxOutcome;
    try {
      outcome = await store.atomic([key, ...alsoWatch], async () => {
        const raw = await store.hGetAll(key);
        const rows = rowsIn(raw, day, flush);
        const counted = raw[LOG.counter];
        const last = rows[rows.length - 1]?.seq ?? MAX_SEEDS;
        // The counter, and never behind a row that is there.
        const n = Math.max(
          counted !== undefined && /^\d{1,9}$/.test(counted)
            ? Number(counted)
            : 0,
          last - MAX_SEEDS
        );
        seen.rows = rows;
        const decided = await plan(rows, MAX_SEEDS + n + 1);
        seen.decided = decided;
        if ('refused' in decided) return null;
        const there = raw[decided.field];
        if (there !== undefined) {
          seen.found = there;
          return null;
        }
        seen.text = JSON.stringify(decided.row);
        return [
          {
            op: 'hSet',
            key,
            fieldValues: {
              [LOG.counter]: String(n + 1),
              [decided.field]: seen.text,
            },
          },
          {
            op: 'expire',
            key,
            seconds: dayTtlSeconds(cfg.launch, day, now),
          },
        ];
      });
    } catch (error) {
      const { decided, text } = seen;
      if (decided === null || 'refused' in decided || text === '') throw error;
      if ((await store.hGet(key, decided.field)) !== text) throw error;
      return { row: decided.row, rows: [...seen.rows, decided.row] };
    }
    const { decided } = seen;
    // A commit reported refused may have landed after all (the store's
    // answer is all there is to go on): if the field holds exactly this
    // row, it did.
    if (
      outcome === 'conflict' &&
      decided !== null &&
      'row' in decided &&
      seen.text !== '' &&
      (await store.hGet(key, decided.field)) === seen.text
    ) {
      return { row: decided.row, rows: [...seen.rows, decided.row] };
    }
    if (outcome === 'conflict' || decided === null) {
      await again();
      continue;
    }
    if ('refused' in decided) {
      return { refused: decided.refused, rows: seen.rows };
    }
    if (outcome === 'applied') {
      return { row: decided.row, rows: [...seen.rows, decided.row] };
    }
    const theirs = parseLogEntry(parseJson(seen.found ?? undefined));
    if (theirs === null) {
      throw new Error(
        `field ${decided.field} of day ${day} flush ${flush} is unreadable`
      );
    }
    return { row: theirs, rows: seen.rows };
  }
};

// One later old-timer tasting, chosen and judged on the Log as it stands at
// the commit (appendRow), so that it never cracks the flush. The row goes in
// under a field named for the tasting (ot{k}): two requests cannot both add
// tasting k. The page's field is watched with the Log, so the row cannot land
// in a flush that is being closed.
// 'closed': the flush was closed while this request was on its way to it
// (its page is stored), and nothing was written. 'none': no old-timer has a
// tasting to give.
const appendOldTimer = async (
  deps: Deps,
  patch: Pick<Patch, 'cfg' | 'day'>,
  view: { flush: number; opened: OpenedFlush; rows: LogEntry[] },
  k: number,
  ts: number,
  now: number
): Promise<Appended<'closed' | 'none'>> => {
  const { store } = deps;
  const key = { salt: patch.cfg.salt, day: patch.day, flush: view.flush };
  const pagesKey = KEYS.pages(patch.day);
  return appendRow<'closed' | 'none'>(
    deps,
    patch.cfg,
    patch.day,
    view.flush,
    now,
    async (rows, seq) => {
      const page = await store.hGet(pagesKey, PAGES.flush(view.flush));
      if (page !== undefined) return { refused: 'closed' };
      const tasting = nextOldTimerTasting(view.opened, key, k, rows, {
        mayCrack: false,
      });
      if (tasting === null) return { refused: 'none' };
      return {
        field: LOG.oldTimer(k),
        row: judgeTasting({
          rule: view.opened.rule,
          before: foldFlush(view.opened, rows),
          seq,
          who: tasting.who,
          species: tasting.species,
          ts,
        }),
      };
    },
    [pagesKey]
  );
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
  // The Log as the latest append read it.
  const take = (rows: LogEntry[]): void => {
    view.rows.splice(0, view.rows.length, ...rows);
  };
  for (const due of oldTimerDripDue(view.opened, key, view.rows, now)) {
    const added = await appendOldTimer(deps, patch, view, due.k, due.at, now);
    take(added.rows);
    if ('refused' in added) {
      if (added.refused === 'closed') return 'closed';
      break;
    }
  }

  const fold = foldFlush(view.opened, view.rows);
  if (fold.cracked || fold.idle < STALL_AFTER) return 'done';
  // Named for the Log it answers, so requests that see the same stall add
  // the same tasting once.
  const k = 1000 + (fold.entries[fold.entries.length - 1]?.seq ?? 0);
  if (nextOldTimerTasting(view.opened, key, k, view.rows, quietly) === null) {
    return 'done';
  }
  const added = await appendOldTimer(deps, patch, view, k, now, now);
  take(added.rows);
  if ('refused' in added) return added.refused === 'closed' ? 'closed' : 'done';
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
  // Compared and written in one transaction on the day's names: an entry
  // that is there already (written by another closing request, or stripped
  // by a forget since) is never written over, and a forager who has taken
  // their name out of the Log (forget.ts) loses it here as a forget would
  // take it off (the deed stays, told as a forager's), however old the fold
  // this request read. A forget that lands between the read and the commit
  // makes the commit fail and the names be decided again.
  const field = NAMES.honours(view.flush);
  const won = honourNamesOf(view.fold, page);
  await writeIfStill(deps, namesKey, (names) => {
    if (names[field] !== undefined) return null;
    const signed = (who: Who | null): Who | null =>
      who !== null && names[NAMES.forager(who.uid)] === FORGOTTEN_FACE
        ? null
        : who;
    const honours: HonourNames = {
      canary: signed(won.canary),
      calledIt: signed(won.calledIt),
    };
    return [
      {
        op: 'hSet',
        key: namesKey,
        fieldValues: { [field]: JSON.stringify(honours) },
      },
    ];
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

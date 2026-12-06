// What the server's tests share: a world made of the in-memory store, the
// fake Reddit and a clock the test owns, with the game wired to them.
//
// The game a world hands out is watched. Every answer it gives, every error
// it throws and every line it logs is checked on the spot for secrets: the
// rule of any flush that is still open (as a sentence and as JSON), the
// practice flush's included, and the installation's salt. The one exception
// is a guest's practice rule in their own finished sitting (answerText). So
// the secrecy test is not one test: it runs under every test that uses a
// world.

import assert from 'node:assert/strict';
import type { PatchState } from '../../shared/api.ts';
import type { LogEntry } from '../../shared/log.ts';
import { parseLogEntry } from '../../shared/log.ts';
import {
  describeRule,
  isRecord,
  parseRule,
  ruleKills,
} from '../../shared/rules.ts';
import type { Rule } from '../../shared/rules.ts';
import { SPECIES_COUNT } from '../../shared/species.ts';
import {
  MAX_SEEDS,
  dayNumber,
  foldFlush,
  guessStatus,
  judgeTasting,
  parseOpenedFlush,
  theoryRules,
} from '../engine/index.ts';
import type { Fold, OpenedFlush } from '../engine/index.ts';
import { createFakeReddit } from '../reddit.fake.ts';
import type { FakeReddit } from '../reddit.fake.ts';
import type { ViewerId } from '../reddit.ts';
import { createMemoryStore, watchedStore } from '../store.memory.ts';
import type { MemoryStore } from '../store.memory.ts';
import type { Store, StoreOp } from '../store.ts';
import { createGame } from './index.ts';
import type { Deps, Game, Req } from './index.ts';
import { DAY, KEYS, LOG, PAGES, dayTtlSeconds } from './keys.ts';
import { parseJson, parsePageRecord } from './records.ts';

export const SALT = '5a17'.repeat(16);

/** 2026-12-09 is a Wednesday: day 1 opens on tier 2. */
export const WEDNESDAY = Date.UTC(2026, 11, 9);
/** 2026-12-07 is a Monday: day 1 opens on tier 1. */
export const MONDAY = Date.UTC(2026, 11, 7);

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY_MS = 24 * HOUR;

export type World = {
  clock: { now: number };
  /** The store itself: tests peek and poke here without being counted. */
  store: MemoryStore;
  reddit: FakeReddit;
  deps: Deps;
  /** The game, with every answer checked for secrets. */
  game: Game;
  /** Every wait the game asked for, in milliseconds, in order. */
  slept: number[];
  /** What the game logged (console.error and console.log are captured). */
  logs: string[];
  /** How many answers and errors have been checked for secrets. */
  checked: { count: number };
};

const canonical = (rule: Rule): string => JSON.stringify(parseRule(rule));

// Every rule that is public by now: stored pages of any day, and the last
// flush of a day that is over (the Field Guide tells those). The practice
// flush's rule is told nowhere but in a finished guest sitting, which
// answerText takes out before this is looked at.
const secretsOf = (world: World): { sentences: string[]; jsons: string[] } => {
  const { store } = world;
  const launch = store.peekHash(KEYS.cfg)['launch'];
  if (launch === undefined) return { sentences: [], jsons: [] };
  const today = dayNumber(launch, world.clock.now);
  const told = new Set<string>();
  const hidden: Rule[] = [];
  for (const key of store.keys()) {
    const match = /^day:(\d+)$/.exec(key);
    if (match === null) continue;
    const day = Number(match[1]);
    const meta = store.peekHash(key);
    const pages = store.peekHash(KEYS.pages(day));
    for (let flush = 1; meta[DAY.open(flush)] !== undefined; flush++) {
      const page = parsePageRecord(pages[PAGES.flush(flush)]);
      const opened = parseOpenedFlush(parseJson(meta[DAY.open(flush)]));
      assert.ok(opened !== null, 'an open record is unreadable');
      if (page !== null) told.add(canonical(page.rule));
      else if (day < today) told.add(canonical(opened.rule));
      else hidden.push(opened.rule);
    }
    const practice = parseOpenedFlush(parseJson(meta[DAY.practice]));
    if (practice !== null) hidden.push(practice.rule);
  }
  // A wrong call publishes its guess, which may be another flush's rule (a
  // practice flush's, or a later day's): that is a coincidence, not a leak.
  for (const key of store.keys()) {
    if (!key.startsWith('log:')) continue;
    for (const [field, text] of Object.entries(store.peekHash(key))) {
      if (field === LOG.counter) continue;
      const row = parseLogEntry(parseJson(text));
      if (row !== null && row.kind === 'call' && !row.correct) {
        told.add(canonical(row.rule));
      }
    }
  }
  const secret = hidden.filter((rule) => !told.has(canonical(rule)));
  return {
    sentences: secret.map(describeRule),
    jsons: secret.map(canonical),
  };
};

/**
 * Fail if a text carries the salt or the rule of a flush that is still open,
 * as a sentence or as JSON. Run on every answer, error and log line of a
 * watched game.
 */
export const assertNoSecrets = (
  world: World,
  text: string,
  what: string
): void => {
  world.checked.count += 1;
  assert.ok(!text.includes(SALT), `${what} carries the salt`);
  const { sentences, jsons } = secretsOf(world);
  for (const sentence of sentences) {
    assert.ok(!text.includes(sentence), `${what} tells an open flush's rule`);
  }
  for (const json of jsons) {
    assert.ok(!text.includes(json), `${what} carries an open flush's rule`);
  }
};

/**
 * An answer as JSON, with the one secret that may be in it taken out: a
 * guest's practice rule, which their sitting tells (sitting.practiceRule)
 * once it is over. Anywhere else, or any sooner, it fails: a practice rule
 * that is not null on a player's sitting or on a guest who can still eat.
 */
export const answerText = (out: unknown, what: string): string =>
  JSON.stringify(
    out,
    function (this: unknown, key: string, value: unknown): unknown {
      if (key !== 'practiceRule') return value;
      // `this` is the object that holds the key: the sitting.
      const over =
        isRecord(this) &&
        this['practice'] === true &&
        (this['dead'] === true || this['bitesLeft'] === 0);
      if (!over) {
        assert.equal(value, null, `${what} tells a practice rule too soon`);
      }
      return undefined;
    }
  ) ?? '';

const watched = (world: World, inner: Game): Game => {
  const check = async <T>(what: string, work: Promise<T>): Promise<T> => {
    const before = world.logs.length;
    try {
      const out = await work;
      assertNoSecrets(
        world,
        answerText(out, `the answer of ${what}`),
        `the answer of ${what}`
      );
      return out;
    } catch (error) {
      const text =
        error instanceof Error ? `${error.name} ${error.message}` : 'thrown';
      assertNoSecrets(world, text, `the error of ${what}`);
      throw error;
    } finally {
      assertNoSecrets(
        world,
        world.logs.slice(before).join('\n'),
        `the log of ${what}`
      );
    }
  };
  return {
    patch: (req) => check('patch', inner.patch(req)),
    start: (req) => check('start', inner.start(req)),
    eat: (req, species) => check('eat', inner.eat(req, species)),
    call: (req, rule) => check('call', inner.call(req, rule)),
    share: (req) => check('share', inner.share(req)),
    lifelist: (req) => check('lifelist', inner.lifelist(req)),
    guide: (req, offset) => check('guide', inner.guide(req, offset)),
    guideDay: (req, day) => check('guideDay', inner.guideDay(req, day)),
    ensureToday: (now) => check('ensureToday', inner.ensureToday(now)),
    ensureInstalled: (now) =>
      check('ensureInstalled', inner.ensureInstalled(now)),
    openTestPost: (now) => check('openTestPost', inner.openTestPost(now)),
    postDeleted: (now, postId) =>
      check('postDeleted', inner.postDeleted(now, postId)),
    commentDeleted: (now, deleted) =>
      check('commentDeleted', inner.commentDeleted(now, deleted)),
  };
};

/**
 * A fresh installation at `start` (epoch ms; its UTC date becomes day 1).
 * `wrap` puts something between the game and the store (failures, pauses).
 */
export const createWorld = (
  start: number,
  wrap: (store: Store) => Store = (store) => store
): World => {
  const clock = { now: start };
  const store = createMemoryStore(() => clock.now);
  const reddit = createFakeReddit();
  const slept: number[] = [];
  let tokens = 0;
  const deps: Deps = {
    store: wrap(store),
    reddit,
    // Until the installation has its salt this is the salt; after that,
    // lock tokens.
    random: () => {
      if (store.peekHash(KEYS.cfg)['salt'] === undefined) return SALT;
      tokens += 1;
      return `token-${tokens}`;
    },
    // Waiting moves the world's clock on and takes no time.
    sleep: async (ms) => {
      await Promise.resolve();
      clock.now += ms;
      slept.push(ms);
    },
  };
  const logs: string[] = [];
  const capture = (...args: unknown[]): void => {
    logs.push(args.map(String).join(' '));
  };
  console.error = capture;
  console.log = capture;
  const world: World = {
    clock,
    store,
    reddit,
    deps,
    game: createGame(deps),
    slept,
    logs,
    checked: { count: 0 },
  };
  world.game = watched(world, world.game);
  return world;
};

/** A second game over the same store and Reddit, for interleaving. */
export const gameOver = (world: World, store: Store): Game =>
  watched(world, createGame({ ...world.deps, store }));

export const player = (name: string): ViewerId => ({
  uid: `t2_${name}`,
  name,
  avatar: `https://i.redd.it/snoovatar/${name}.png`,
});

/** A request by this viewer, now. */
export const reqOf = (
  world: World,
  viewer: ViewerId | null,
  extra: { guest?: string | null; post?: unknown } = {}
): Req => ({
  now: world.clock.now,
  viewer,
  post: extra.post ?? null,
  guest: extra.guest ?? null,
});

// --- peeking at what the server keeps to itself --------------------------------

export const todayOf = (world: World): number => {
  const launch = world.store.peekHash(KEYS.cfg)['launch'];
  assert.ok(launch !== undefined, 'the installation has no launch date');
  return dayNumber(launch, world.clock.now);
};

/** A flush's stored record, hidden rule and all. */
export const openedOf = (
  world: World,
  flush: number,
  day = todayOf(world)
): OpenedFlush => {
  const text = world.store.peekHash(KEYS.day(day))[DAY.open(flush)];
  const opened = parseOpenedFlush(parseJson(text));
  assert.ok(opened !== null, `day ${day} flush ${flush} is not open`);
  return opened;
};

/** The rows of a flush's Log hash, in seq order. */
export const rowsOf = (
  world: World,
  flush: number,
  day = todayOf(world)
): LogEntry[] => {
  const rows: LogEntry[] = [];
  const raw = world.store.peekHash(KEYS.log(day, flush));
  for (const [field, text] of Object.entries(raw)) {
    if (field === LOG.counter) continue;
    const row = parseLogEntry(parseJson(text));
    assert.ok(row !== null, `row ${field} is unreadable`);
    rows.push(row);
  }
  return rows.sort((a, b) => a.seq - b.seq);
};

export const foldOf = (
  world: World,
  flush: number,
  day = todayOf(world)
): Fold => foldFlush(openedOf(world, flush, day), rowsOf(world, flush, day));

/** The theories a fold has left standing, as rules. */
export const standingRules = (fold: Fold): Rule[] =>
  theoryRules(fold.tier).filter(
    (rule) => guessStatus(fold, rule) === 'standing'
  );

/** Do two rules condemn exactly the same species? */
export const sameRule = (a: Rule, b: Rule): boolean => {
  for (let id = 0; id < SPECIES_COUNT; id++) {
    if (ruleKills(a, id) !== ruleKills(b, id)) return false;
  }
  return true;
};

// --- players who know what they are doing ---------------------------------------

/** The viewer's sitting in a state, which must be there. */
export const sittingIn = (state: PatchState) => {
  assert.ok(state.sitting !== null, 'the viewer has no sitting');
  return state.sitting;
};

/**
 * The mushroom of a hand a cheat would pick: one that is safe (or deadly)
 * under the hidden rule and not eaten yet, the one with the most dots.
 */
export const pick = (
  world: World,
  state: PatchState,
  want: 'safe' | 'deadly'
): number | null => {
  const sitting = sittingIn(state);
  const { rule } = openedOf(world, sitting.flush);
  let best: number | null = null;
  let bestDots = -1;
  for (const [i, species] of sitting.hand.entries()) {
    if (sitting.bites.some((bite) => bite.species === species)) continue;
    if (ruleKills(rule, species) !== (want === 'deadly')) continue;
    const dots = sitting.dots[i] ?? 0;
    if (dots > bestDots) {
      best = species;
      bestDots = dots;
    }
  }
  return best;
};

// --- making things go wrong on purpose -----------------------------------------

const deferred = (): { promise: Promise<void>; resolve: () => void } => {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

/** One store call, as a hold or a failure can single it out. */
export type CallMatch = (op: StoreOp, key: string, detail: string) => boolean;

/**
 * A store whose calls can be held. hold(match) arms one hold: the next call
 * that matches stops just before it reaches the store. `arrived` resolves
 * when it has stopped there, and release() lets it go on. This is how a test
 * runs one request up to a chosen point, lets another run past it, and then
 * lets the first one finish.
 */
export const gated = (
  inner: Store
): {
  store: Store;
  hold: (match: CallMatch) => { arrived: Promise<void>; release: () => void };
} => {
  type Hold = { match: CallMatch; arrive: () => void; open: Promise<void> };
  let holds: Hold[] = [];
  const store = watchedStore(inner, async (op, key, detail) => {
    const hit = holds.find((h) => h.match(op, key, detail));
    if (hit === undefined) return;
    holds = holds.filter((h) => h !== hit);
    hit.arrive();
    await hit.open;
  });
  return {
    store,
    hold: (match) => {
      const arrived = deferred();
      const open = deferred();
      holds.push({ match, arrive: arrived.resolve, open: open.promise });
      return { arrived: arrived.promise, release: open.resolve };
    },
  };
};

/**
 * A store that fails one call. Once armed, calls are counted and the n-th
 * throws before it reaches the store (n = 0 never fails: use it to count).
 */
export const failing = (
  n: number
): {
  wrap: (store: Store) => Store;
  arm: () => void;
  disarm: () => void;
  calls: () => number;
} => {
  let armed = false;
  let count = 0;
  return {
    wrap: (store) =>
      watchedStore(store, () => {
        if (!armed) return;
        count += 1;
        if (count === n) throw new Error('the store is having a moment');
      }),
    arm: () => {
      armed = true;
    },
    disarm: () => {
      armed = false;
    },
    calls: () => count,
  };
};

/**
 * Write tastings straight into a flush's Log, as so many one-bite foragers,
 * until exactly `target` theories stand. For tests that need a flush on the
 * brink without playing their way there.
 */
export const grindTo = async (
  world: World,
  flush: number,
  target: number
): Promise<void> => {
  const day = todayOf(world);
  const launch = world.store.peekHash(KEYS.cfg)['launch'] ?? '';
  const opened = openedOf(world, flush);
  const key = KEYS.log(day, flush);
  for (let helper = 1; ; helper++) {
    const rows = rowsOf(world, flush);
    const fold = foldFlush(opened, rows);
    if (fold.standing.count === target) return;
    assert.ok(fold.standing.count > target, 'ground past the target');
    assert.ok(helper < 200, 'could not grind the flush down');
    const eaten = new Set(
      fold.entries.flatMap((e) => (e.kind === 'eat' ? [e.species] : []))
    );
    const n = await world.store.hIncrBy(key, LOG.counter, 1);
    let best: LogEntry | null = null;
    let bestCount = fold.standing.count;
    for (let species = 0; species < SPECIES_COUNT; species++) {
      if (eaten.has(species)) continue;
      const row = judgeTasting({
        rule: opened.rule,
        before: fold,
        seq: MAX_SEEDS + n,
        who: { uid: `t2_grinder${helper}`, name: `grinder${helper}` },
        species,
        ts: world.clock.now,
      });
      const count = foldFlush(opened, [...rows, row]).standing.count;
      if (count < target || count >= bestCount) continue;
      best = row;
      bestCount = count;
      if (count === target) break;
    }
    assert.ok(best !== null, 'no tasting brings the flush nearer the target');
    await world.store.hSet(key, { [LOG.row(best.seq)]: JSON.stringify(best) });
    await world.store.expire(key, dayTtlSeconds(launch, day, world.clock.now));
  }
};

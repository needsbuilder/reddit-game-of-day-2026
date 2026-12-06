// Three days at the patch with everything going wrong at once. Five players
// tap, double-tap, poll, call and share at the same time; every store call
// waits a random number of turns, so the requests interleave differently for
// every seed; and the store fails in bursts. Nothing here is expected to go
// well. What is expected is that it comes out even: when the dust has
// settled, every number the game shows is what the Logs say, and nothing was
// made twice.
//
// About two seconds as it stands. For a deeper run, FUZZ_SEEDS=100 runs every
// case with that many seeds (about fifteen seconds; what the old scratch
// sweep ran):
//   FUZZ_SEEDS=100 node --experimental-strip-types --test src/server/game/fuzz.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CallOutcome, EatOutcome, PatchState } from '../../shared/api.ts';
import { dayPoints } from '../../shared/log.ts';
import type { Fate } from '../../shared/log.ts';
import { makeRng } from '../../shared/prng.ts';
import type { Rng } from '../../shared/prng.ts';
import { sittingOf } from '../engine/index.ts';
import type { ViewerId } from '../reddit.ts';
import { watchedStore } from '../store.memory.ts';
import type { Store } from '../store.ts';
import { postTitle } from './daily.ts';
import { DAY, KEYS, PAGES, SIT } from './keys.ts';
import { parsePageRecord, parseSittingRecord } from './records.ts';
import { bitesOf } from './state.ts';
import {
  DAY_MS,
  HOUR,
  MINUTE,
  MONDAY,
  createWorld,
  foldOf,
  openedOf,
  player,
  reqOf,
  standingRules,
  todayOf,
} from './testkit.ts';
import type { World } from './testkit.ts';

type Chaos = {
  rng: Rng;
  /** While true, calls fail in bursts. Calls always wait a random while. */
  failing: boolean;
  /** The chance that a call starts a burst. */
  rate: number;
  /** How many calls in a row a burst takes down, at most. */
  longest: number;
  left: number;
  failed: number;
};

const chaotic =
  (chaos: Chaos) =>
  (store: Store): Store =>
    watchedStore(store, async () => {
      for (let turns = chaos.rng.int(4); turns > 0; turns--) {
        await Promise.resolve();
      }
      if (!chaos.failing) return;
      if (chaos.left === 0 && chaos.rng.next() < chaos.rate) {
        chaos.left = 1 + chaos.rng.int(chaos.longest);
      }
      if (chaos.left > 0) {
        chaos.left -= 1;
        chaos.failed += 1;
        throw new Error('the store is having a moment');
      }
    });

// What the Logs say a player's numbers should be.
type Expected = {
  points: number;
  deaths: number;
  lastDay: number;
  streak: number;
  deathDay: number;
  life: Map<number, { day: number; fate: Fate }>;
  /** Day points by day, for the boards. */
  days: Map<number, number>;
};

const fresh = (): Expected => ({
  points: 0,
  deaths: 0,
  lastDay: 0,
  streak: 0,
  deathDay: 0,
  life: new Map(),
  days: new Map(),
});

// A few tries: a busy player or a blinking store is what a client retries on.
const insist = async <T>(act: () => Promise<T>): Promise<T | null> => {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await act();
    } catch (error) {
      assert.ok(error instanceof Error);
      await Promise.resolve();
    }
  }
  return null;
};

// An answer and the state beside it must tell the same story.
const checkEat = (
  out: { state: PatchState; eat: EatOutcome },
  species: number
): void => {
  if (out.eat.verdict !== 'ok') return;
  const bite = out.state.sitting?.bites.find((b) => b.species === species);
  assert.ok(bite !== undefined, 'an eaten mushroom is missing from the state');
  assert.equal(out.eat.pay, bite.pay);
  assert.equal(out.eat.fate, bite.fate);
};

const checkCall = (out: { state: PatchState; call: CallOutcome }): void => {
  const sitting = out.state.sitting;
  if (out.call.verdict !== 'ok') return;
  assert.ok(sitting !== null && sitting.called);
  assert.equal(sitting.callCorrect, out.call.correct);
  assert.equal(sitting.callPay, out.call.pay);
  assert.equal(sitting.lost, out.call.lost);
};

// One player's visit: look, sit down, eat a few (sometimes tapping twice),
// perhaps call it, perhaps share.
const visit = async (world: World, who: ViewerId, rng: Rng): Promise<void> => {
  const { game } = world;
  await insist(() => game.patch(reqOf(world, who)));
  const started = await insist(() => game.start(reqOf(world, who)));
  const sitting = started?.state.sitting ?? null;
  if (sitting === null) return;
  const bites = rng.int(4);
  for (let i = 0; i < bites; i++) {
    const species = sitting.hand[rng.int(sitting.hand.length)] ?? 0;
    const taps = rng.next() < 0.3 ? 2 : 1;
    const outs = await Promise.all(
      Array.from({ length: taps }, () =>
        insist(() => game.eat(reqOf(world, who), species))
      )
    );
    for (const out of outs) if (out !== null) checkEat(out, species);
    if (rng.next() < 0.5) await insist(() => game.patch(reqOf(world, who)));
  }
  if (rng.next() < 0.5) {
    const standing = standingRules(foldOf(world, sitting.flush));
    const guess =
      rng.next() < 0.4
        ? openedOf(world, sitting.flush).rule
        : standing[rng.int(standing.length)];
    if (guess !== undefined) {
      const out = await insist(() => game.call(reqOf(world, who), guess));
      if (out !== null) checkCall(out);
    }
  }
  if (rng.next() < 0.4) {
    await insist(() => game.share(reqOf(world, who)));
  }
};

// Read the day's truth off the store, without asking the game.
const reckon = (
  world: World,
  who: ViewerId,
  expected: Expected,
  day: number
): void => {
  const record = parseSittingRecord(
    world.store.peekHash(KEYS.sittings(day))[SIT.sitting(who.uid)]
  );
  if (record === null) return;
  const fold = foldOf(world, record.flush, day);
  const sitting = sittingOf(fold, who.uid);
  if (sitting.eaten.length === 0 && !sitting.called) return;
  const points = dayPoints(sitting);
  expected.points += points;
  expected.days.set(day, points);
  expected.streak = expected.lastDay === day - 1 ? expected.streak + 1 : 1;
  expected.lastDay = day;
  if (sitting.dead) {
    expected.deaths += 1;
    expected.deathDay = day;
  }
  for (const bite of bitesOf(fold, who.uid)) {
    expected.life.set(bite.species, { day, fate: bite.fate });
  }
};

// Ask the game, with the store behaving, and compare.
const verify = async (
  world: World,
  who: ViewerId,
  expected: Expected,
  what: string
): Promise<void> => {
  const state = (await world.game.patch(reqOf(world, who))).state;
  const today = state.today.day;
  assert.deepEqual(
    state.streak,
    {
      streak:
        expected.lastDay === today || expected.lastDay === today - 1
          ? expected.streak
          : 0,
      lastDay: expected.lastDay === 0 ? null : expected.lastDay,
      daysSinceDeath:
        expected.deathDay === 0 ? null : today - expected.deathDay,
      deaths: expected.deaths,
      points: expected.points,
    },
    `${what}: ${who.name}'s numbers`
  );
  for (const [day, points] of expected.days) {
    const row = world.store
      .peekZset(KEYS.board(day))
      .find((m) => m.member === who.uid);
    assert.equal(row?.score, points, `${what}: ${who.name} on board ${day}`);
  }
  const life = (await world.game.lifelist(reqOf(world, who))).lifelist;
  assert.deepEqual(
    life
      .map((row) => [row.species, row.day, row.fate])
      .sort((a, b) => Number(a[0]) - Number(b[0])),
    [...expected.life.entries()]
      .map(([species, entry]) => [species, entry.day, entry.fate])
      .sort((a, b) => Number(a[0]) - Number(b[0])),
    `${what}: ${who.name}'s life list`
  );
};

// What must hold of a day once it has settled.
const inspect = (world: World, day: number, what: string): void => {
  const { store, reddit } = world;
  const meta = store.peekHash(KEYS.day(day));
  let pages = 0;
  for (let flush = 1; meta[DAY.open(flush)] !== undefined; flush++) {
    const fold = foldOf(world, flush, day);
    assert.ok(!fold.contradicted, `${what}: flush ${flush} contradicts itself`);
    for (const [i, entry] of fold.entries.entries()) {
      if (entry.who.oldTimer !== true) continue;
      assert.equal(fold.steps[i]?.voided, false, `${what}: a voided old-timer`);
    }
    const last = meta[DAY.open(flush + 1)] === undefined;
    const page = parsePageRecord(
      store.peekHash(KEYS.pages(day))[PAGES.flush(flush)]
    );
    assert.equal(page !== null, !last, `${what}: the page of flush ${flush}`);
    assert.equal(fold.cracked, !last, `${what}: flush ${flush} cracked`);
    if (page !== null) {
      pages += 1;
      assert.equal(meta[DAY.closed(flush)], '1');
    }
  }
  assert.equal(
    store.peekZset(KEYS.guide).filter((m) => m.member.startsWith(`${day}.`))
      .length,
    pages,
    `${what}: the Field Guide's lines`
  );

  // One post, one pinned comment, and no player's reply twice.
  const launch = store.peekHash(KEYS.cfg)['launch'] ?? '';
  const date = new Date(Date.parse(launch) + (day - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const posts = reddit.posts.filter((p) => p.title === postTitle(day, date));
  assert.equal(posts.length, 1, `${what}: the day's posts`);
  const pinned = reddit.comments.filter(
    (c) => c.parent === posts[0]?.id && !c.asUser
  );
  assert.equal(pinned.length, 1, `${what}: the day's pinned comments`);
  assert.equal(pinned[0]?.sticky, true);
  // The reply names nobody, so count them against the players' share marks:
  // one mark per player, and never more replies than marks.
  const replies = reddit.comments.filter(
    (c) => c.asUser && c.parent === pinned[0]?.id
  );
  const marks = Object.keys(store.peekHash(KEYS.sittings(day))).filter(
    (field) => field.startsWith('sh:')
  );
  assert.ok(replies.length <= marks.length, `${what}: replies`);
  const recorded = Object.entries(store.peekHash(KEYS.sittings(day)))
    .filter(
      ([field, value]) =>
        field.startsWith('sh:') && !value.startsWith('pending:')
    )
    .map(([, value]) => value);
  for (const id of recorded) {
    assert.equal(
      replies.filter((c) => c.id === id).length,
      1,
      `${what}: reply ${id}`
    );
  }

  // Nothing that names a player is without its expiry, and no lock is left.
  for (const [key, { ttl }] of Object.entries(store.dump())) {
    assert.ok(!key.startsWith('lock:'), `${what}: ${key} was left behind`);
    if (/^(log|sit|names|board|user|life):/.test(key)) {
      assert.ok(ttl !== null, `${what}: ${key} has no expiry`);
    }
  }
};

const NAMES = ['ann', 'bob', 'cat', 'dan', 'eve'];

const run = async (seed: number, rate: number, longest: number) => {
  const chaos: Chaos = {
    rng: makeRng(`store ${seed}`),
    failing: false,
    rate,
    longest,
    left: 0,
    failed: 0,
  };
  const rng = makeRng(`players ${seed}`);
  const world = createWorld(MONDAY + HOUR, chaotic(chaos));
  const players = NAMES.map((name) => ({
    who: player(name),
    expected: fresh(),
  }));

  for (let day = 1; day <= 3; day++) {
    const what = `seed ${seed} day ${day}`;
    world.clock.now = MONDAY + (day - 1) * DAY_MS + HOUR;
    // The morning after: whatever yesterday left undone is caught up by the
    // first look of the new day.
    for (const { who, expected } of players) {
      await verify(world, who, expected, `${what}, first thing`);
    }

    chaos.failing = true;
    await Promise.all([
      insist(() => world.game.ensureToday(world.clock.now)),
      insist(() => world.game.ensureToday(world.clock.now)),
      insist(() => world.game.patch(reqOf(world, null))),
      ...players.map(({ who }) => visit(world, who, rng)),
    ]);
    // A second wave, into whatever the first one left: locks, half-made
    // posts, a flush that cracked.
    world.clock.now += 20 * MINUTE;
    await Promise.all([
      insist(() => world.game.ensureToday(world.clock.now)),
      ...players.map(({ who }) =>
        insist(() => world.game.patch(reqOf(world, who)))
      ),
    ]);
    chaos.failing = false;
    chaos.left = 0;

    // The ticks go on after the storm.
    for (let tick = 0; tick < 2; tick++) {
      world.clock.now += 30 * MINUTE;
      const today = await world.game.ensureToday(world.clock.now);
      if (tick === 1) assert.equal(today.pinned, true, what);
    }
    assert.equal(todayOf(world), day);
    for (const { who, expected } of players) reckon(world, who, expected, day);
    // Some look in again today; the rest are put right tomorrow morning.
    for (const { who, expected } of players) {
      if (rng.next() < 0.5) await verify(world, who, expected, what);
    }
    await world.game.patch(reqOf(world, null));
    inspect(world, day, what);
  }

  world.clock.now = MONDAY + 3 * DAY_MS + HOUR;
  for (const { who, expected } of players) {
    await verify(world, who, expected, `seed ${seed}, the day after`);
  }
  return chaos.failed;
};

// How many seeds a case runs: `usual`, or FUZZ_SEEDS when it is set.
const seeds = (usual: number): number => {
  const asked = Number(process.env['FUZZ_SEEDS']);
  return Number.isSafeInteger(asked) && asked > 0 ? asked : usual;
};

test('three days of everything at once, with a store that behaves', async () => {
  for (let seed = 1; seed <= seeds(12); seed++) await run(seed, 0, 1);
});

test('three days of everything at once, with single failures', async () => {
  let failed = 0;
  for (let seed = 1; seed <= seeds(16); seed++) {
    failed += await run(seed, 0.03, 1);
  }
  assert.ok(failed > 200, `only ${failed} failures`);
});

test('three days of everything at once, with the store out in bursts', async () => {
  let failed = 0;
  for (let seed = 1; seed <= seeds(16); seed++) {
    failed += await run(seed, 0.02, 6);
  }
  assert.ok(failed > 400, `only ${failed} failures`);
});

test('three days of everything at once, with the store out for long spells', async () => {
  let failed = 0;
  for (let seed = 1; seed <= seeds(8); seed++) {
    failed += await run(seed, 0.05, 10);
  }
  assert.ok(failed > 400, `only ${failed} failures`);
});

// What three reviewers found, each as a test that failed before its fix: a
// stale sync outliving a fresh one, the daily post when Reddit or the store
// misbehaves after Reddit said yes, an action's outcome disagreeing with the
// state sent beside it, a lock that a slow request outlives, reads that
// failed on housekeeping, and a day nobody finished.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogEntry } from '../../shared/log.ts';
import { ruleKills } from '../../shared/rules.ts';
import { SPECIES_COUNT } from '../../shared/species.ts';
import { MAX_SEEDS, judgeTasting } from '../engine/index.ts';
import type { ViewerId } from '../reddit.ts';
import { watchedStore } from '../store.memory.ts';
import type { Store, StoreOp } from '../store.ts';
import { GameError } from './errors.ts';
import { DAY, KEYS, LOG, PAGES } from './keys.ts';
import {
  DAY_MS,
  HOUR,
  MINUTE,
  MONDAY,
  WEDNESDAY,
  createWorld,
  foldOf,
  gameOver,
  gated,
  grindTo,
  openedOf,
  pick,
  player,
  reqOf,
  rowsOf,
  sameRule,
  sittingIn,
  standingRules,
  todayOf,
} from './testkit.ts';
import type { World } from './testkit.ts';

const WRITES: readonly StoreOp[] = [
  'set',
  'del',
  'expire',
  'hSet',
  'hSetNX',
  'hDel',
  'hIncrBy',
  'zAdd',
];

const busy = (error: unknown): boolean =>
  error instanceof GameError && error.code === 'busy';

// A bite written straight into the Log: what a request leaves behind when it
// dies right after its commit point.
const writeBite = async (
  world: World,
  flush: number,
  who: ViewerId,
  species: number
): Promise<LogEntry> => {
  const key = KEYS.log(todayOf(world), flush);
  const n = await world.store.hIncrBy(key, LOG.counter, 1);
  const row = judgeTasting({
    rule: openedOf(world, flush).rule,
    before: foldOf(world, flush),
    seq: MAX_SEEDS + n,
    who: { uid: who.uid, name: who.name },
    species,
    ts: world.clock.now,
  });
  await world.store.hSet(key, { [LOG.row(row.seq)]: JSON.stringify(row) });
  return row;
};

// A mushroom of the hand that the standing theories disagree about.
const telling = (world: World, hand: readonly number[], flush: number) => {
  const rules = standingRules(foldOf(world, flush));
  const species = hand.find((id) => {
    const verdicts = rules.map((rule) => ruleKills(rule, id));
    return verdicts.includes(true) && verdicts.includes(false);
  });
  assert.ok(species !== undefined, 'the hand cannot tell the theories apart');
  return species;
};

// A store that is out for `ms` of the world's clock, from the moment
// `from(world)` first says so.
const outage = (
  ms: number,
  from: (world: World) => boolean
): { wrap: (store: Store) => Store; bind: (world: World) => void } => {
  let bound: World | null = null;
  let since: number | null = null;
  return {
    bind: (world) => {
      bound = world;
    },
    wrap: (store) =>
      watchedStore(store, () => {
        if (bound === null) return;
        if (since === null && from(bound)) since = bound.clock.now;
        if (since !== null && bound.clock.now < since + ms) {
          throw new Error('the store is having a moment');
        }
      }),
  };
};

// --- a player's numbers ---------------------------------------------------------

test('a stale sync and a fresh one cannot leave wrong numbers behind', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  const state = (await world.game.start(reqOf(world, ann))).state;
  const safe = pick(world, state, 'safe');
  const deadly = pick(world, state, 'deadly');
  assert.ok(safe !== null && deadly !== null);
  // Her first bite is in the Log, and the request that wrote it died before
  // it could bring her numbers up to date.
  await writeBite(world, 1, ann, safe);

  const isUserWrite = (op: StoreOp, key: string): boolean =>
    key === KEYS.user(ann.uid) && WRITES.includes(op) && op !== 'expire';

  // A poll sees the one bite and is about to write her numbers...
  const pollGate = gated(world.store);
  const heldPoll = pollGate.hold(isUserWrite);
  const stale = gameOver(world, pollGate.store).patch(reqOf(world, ann));
  await heldPoll.arrived;

  // ...when she eats something deadly. That request gets as far as it can
  // while the poll is stopped there.
  const eatGate = gated(world.store);
  let writes = 0;
  const heldEat = eatGate.hold((op, key) => {
    if (!isUserWrite(op, key)) return false;
    writes += 1;
    return writes === 2;
  });
  const eating = gameOver(world, eatGate.store)
    .eat(reqOf(world, ann), deadly)
    .then(
      (out) => ({ out, error: null }),
      (error: unknown) => ({ out: null, error })
    );
  const first = await Promise.race([
    heldEat.arrived.then(() => 'held'),
    eating.then(() => 'settled'),
  ]);
  heldPoll.release();
  await stale;
  if (first === 'held') heldEat.release();
  const eaten = await eating;
  if (eaten.error !== null) {
    // Turned away while the poll was at her numbers: she tries again.
    assert.ok(busy(eaten.error));
    const again = await world.game.eat(reqOf(world, ann), deadly);
    assert.equal(again.eat.verdict, 'ok');
  }

  // Whatever order the writes landed in, a read puts it right for good.
  for (let read = 0; read < 3; read++) {
    const now = (await world.game.patch(reqOf(world, ann))).state;
    assert.equal(sittingIn(now).dead, true);
    assert.equal(sittingIn(now).points, 0);
    assert.deepEqual(now.streak, {
      streak: 1,
      lastDay: 1,
      daysSinceDeath: 0,
      deaths: 1,
      points: 0,
    });
    assert.deepEqual(now.board, [{ uid: ann.uid, name: 'ann', points: 0 }]);
  }
  // And the next day starts from the right total.
  world.clock.now += DAY_MS;
  const next = (await world.game.patch(reqOf(world, ann))).state;
  assert.equal(next.streak?.points, 0);
  assert.equal(next.streak?.deaths, 1);
});

// --- the daily post ---------------------------------------------------------------

test('once the post exists, a failing comment or sticky does not fail the day', async () => {
  for (const step of ['sticky', 'comment'] as const) {
    const world = createWorld(WEDNESDAY + MINUTE);
    world.reddit.failNext(step, 99);
    for (let run = 0; run < 3; run++) {
      const today = await world.game.ensureToday(world.clock.now);
      assert.ok(today.post !== null, `${step}: the post is known`);
      assert.equal(today.pinned, false);
      world.clock.now += 30 * MINUTE;
    }
    assert.equal(world.reddit.posts.length, 1);
    assert.equal(world.reddit.comments.length, step === 'sticky' ? 1 : 0);
    const state = (await world.game.patch(reqOf(world, null))).state;
    assert.ok(state.today.postUrl !== null);

    // When Reddit is well again the next run finishes the job.
    world.reddit.failNext(step, 0);
    const today = await world.game.ensureToday(world.clock.now);
    assert.equal(today.pinned, true);
    assert.equal(world.reddit.posts.length, 1);
    assert.equal(world.reddit.comments.length, 1);
    assert.equal(world.reddit.comments[0]?.sticky, true);
  }
});

test('a store that is out for two seconds after Reddit says yes costs no second post', async () => {
  const blip = outage(2000, (w) => w.reddit.posts.length === 1);
  const world = createWorld(WEDNESDAY + MINUTE, blip.wrap);
  blip.bind(world);
  await world.game.ensureToday(world.clock.now).catch(() => undefined);
  world.clock.now += 30 * MINUTE;
  const today = await world.game.ensureToday(world.clock.now);
  assert.equal(world.reddit.posts.length, 1);
  assert.equal(today.post?.id, world.reddit.posts[0]?.id);
  world.clock.now += 30 * MINUTE;
  assert.equal((await world.game.ensureToday(world.clock.now)).pinned, true);
  assert.equal(world.reddit.comments.length, 1);
});

test('a post or comment Reddit accepted and then failed to confirm is not made twice', async () => {
  for (const step of ['createPost', 'comment'] as const) {
    const world = createWorld(WEDNESDAY + MINUTE);
    world.reddit.acceptThenFail(step);
    await world.game.ensureToday(world.clock.now).catch(() => undefined);
    // A moderator clicks again at once, and the ticks go on.
    world.clock.now += 1000;
    await world.game.ensureToday(world.clock.now).catch(() => undefined);
    for (let tick = 0; tick < 3; tick++) {
      world.clock.now += 30 * MINUTE;
      await world.game.ensureToday(world.clock.now);
    }
    assert.equal(world.reddit.posts.length, 1, step);
    assert.equal(world.reddit.comments.length, 1, step);
    const today = await world.game.ensureToday(world.clock.now);
    assert.equal(today.post?.id, world.reddit.posts[0]?.id);
    assert.equal(today.pinned, true);
    assert.equal(
      world.store.peekHash(KEYS.day(1))[DAY.comment],
      world.reddit.comments[0]?.id
    );
  }
});

// --- an action's outcome and the state beside it -----------------------------------

// Bob's request has written its row and is about to read the state when
// Ann's bite, which took the earlier seq, lands and cracks the flush.
const overtaken = async (
  act: (
    world: World,
    game: World['game'],
    bob: ViewerId,
    hand: readonly number[]
  ) => Promise<void>
): Promise<void> => {
  const world = createWorld(MONDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  await grindTo(world, 1, 2);
  const ann = player('ann');
  const bob = player('bob');
  const annState = (await world.game.start(reqOf(world, ann))).state;
  const bobState = (await world.game.start(reqOf(world, bob))).state;
  // Bob has eaten once, so that he may call: a mushroom both standing
  // theories call safe, which moves nothing.
  const fold = foldOf(world, 1);
  const rules = standingRules(fold);
  const eaten = fold.entries.flatMap((e) =>
    e.kind === 'eat' ? [e.species] : []
  );
  let quiet = -1;
  for (let id = 0; id < SPECIES_COUNT && quiet < 0; id++) {
    if (eaten.includes(id) || sittingIn(bobState).hand.includes(id)) continue;
    if (rules.every((rule) => !ruleKills(rule, id))) quiet = id;
  }
  assert.ok(quiet >= 0);
  await writeBite(world, 1, bob, quiet);
  assert.equal(foldOf(world, 1).standing.count, 2);
  const isRow = (op: StoreOp, key: string, detail: string): boolean =>
    op === 'hSet' && key === KEYS.log(1, 1) && detail !== LOG.counter;

  const annGate = gated(world.store);
  const heldAnn = annGate.hold(isRow);
  const annEats = gameOver(world, annGate.store).eat(
    reqOf(world, ann),
    telling(world, sittingIn(annState).hand, 1)
  );
  await heldAnn.arrived;

  const bobGate = gated(world.store);
  let wrote = false;
  const heldBob = bobGate.hold((op, key, detail) => {
    if (wrote) return true;
    if (isRow(op, key, detail)) wrote = true;
    return false;
  });
  const bobActs = act(
    world,
    gameOver(world, bobGate.store),
    bob,
    sittingIn(bobState).hand
  );
  await heldBob.arrived;
  heldAnn.release();
  await annEats;
  heldBob.release();
  await bobActs;
};

test('an eat overtaken by a crack: the outcome agrees with the state', async () => {
  await overtaken(async (world, game, bob, hand) => {
    const species = telling(world, hand, 1);
    const out = await game.eat(reqOf(world, bob), species);
    assert.equal(out.eat.verdict, 'ok');
    const bite = sittingIn(out.state).bites.find((b) => b.species === species);
    assert.ok(bite !== undefined && out.eat.verdict === 'ok');
    assert.equal(out.eat.pay, bite.pay);
    assert.equal(out.eat.fate, bite.fate);
    // Ann's bite has the earlier seq: hers is the one that cracked it.
    assert.equal(out.eat.cracked, false);
    assert.equal(out.eat.eliminated, 0);
    assert.equal(sittingIn(out.state).flushCracked, true);
  });
});

test('a call overtaken by a crack: the outcome agrees with the state', async () => {
  await overtaken(async (world, game, bob) => {
    const out = await game.call(reqOf(world, bob), openedOf(world, 1).rule);
    const sitting = sittingIn(out.state);
    // The fold voids a call made after the crack: nothing was spent, nothing
    // is paid, and the answer must say so too.
    assert.equal(sitting.called, false);
    assert.equal(sitting.callPay, 0);
    assert.equal(out.call.verdict, 'cracked');
  });
});

test('a wrong call overtaken by the row that rules it out is refused, not charged', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  const bob = player('bob');
  const annState = (await world.game.start(reqOf(world, ann))).state;
  let bobState = (await world.game.start(reqOf(world, bob))).state;
  const safe = pick(world, bobState, 'safe');
  assert.ok(safe !== null);
  bobState = (await world.game.eat(reqOf(world, bob), safe)).state;
  const banked = sittingIn(bobState).banked;
  assert.ok(banked > 0);

  // Ann's bite will rule out a theory that still stands; Bob calls exactly
  // that theory while her row is on its way.
  const hidden = openedOf(world, 1).rule;
  const annBite = sittingIn(annState).hand.find((id) =>
    standingRules(foldOf(world, 1)).some(
      (rule) =>
        !sameRule(rule, hidden) && ruleKills(rule, id) !== ruleKills(hidden, id)
    )
  );
  assert.ok(annBite !== undefined);
  const guess = standingRules(foldOf(world, 1)).find(
    (rule) =>
      !sameRule(rule, hidden) &&
      ruleKills(rule, annBite) !== ruleKills(hidden, annBite)
  );
  assert.ok(guess !== undefined);

  const isRow = (op: StoreOp, key: string, detail: string): boolean =>
    op === 'hSet' && key === KEYS.log(1, 1) && detail !== LOG.counter;
  const annGate = gated(world.store);
  const heldAnn = annGate.hold(isRow);
  const annEats = gameOver(world, annGate.store).eat(
    reqOf(world, ann),
    annBite
  );
  await heldAnn.arrived;
  const bobGate = gated(world.store);
  let wrote = false;
  const heldBob = bobGate.hold((op, key, detail) => {
    if (wrote) return true;
    if (isRow(op, key, detail)) wrote = true;
    return false;
  });
  const bobCalls = gameOver(world, bobGate.store).call(
    reqOf(world, bob),
    guess
  );
  await heldBob.arrived;
  heldAnn.release();
  await annEats;
  heldBob.release();
  const out = await bobCalls;
  const sitting = sittingIn(out.state);
  assert.equal(sitting.called, false);
  assert.equal(sitting.banked, banked);
  assert.equal(out.call.verdict, 'ruled-out');
});

// --- the lock ---------------------------------------------------------------------------

test('a second request of a player waits out the first, however slow', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  const state = (await world.game.start(reqOf(world, ann))).state;
  const [one, two] = sittingIn(state).hand;
  assert.ok(one !== undefined && two !== undefined);
  const gate = gated(world.store);
  const held = gate.hold(
    (op, key, detail) =>
      op === 'hSet' && key === KEYS.log(1, 1) && detail !== LOG.counter
  );
  const first = gameOver(world, gate.store).eat(reqOf(world, ann), one);
  await held.arrived;

  // Six seconds on the first is still in flight (a request may run thirty).
  // A second bite must not be judged meanwhile: its fate would be told, and
  // the fold could void it afterwards.
  world.clock.now += 6000;
  await assert.rejects(world.game.eat(reqOf(world, ann), two), busy);
  await assert.rejects(
    world.game.call(reqOf(world, ann), openedOf(world, 1).rule),
    busy
  );
  held.release();
  assert.equal((await first).eat.verdict, 'ok');
  assert.equal(rowsOf(world, 1).length, 1);
  assert.equal(world.store.keys().includes(KEYS.lock(ann.uid)), false);
});

test("a request that outlived its lock does not take another's away", async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  const state = (await world.game.start(reqOf(world, ann))).state;
  const [one, two] = sittingIn(state).hand;
  assert.ok(one !== undefined && two !== undefined);
  const isRow = (op: StoreOp, key: string, detail: string): boolean =>
    op === 'hSet' && key === KEYS.log(1, 1) && detail !== LOG.counter;

  const gateOne = gated(world.store);
  const heldOne = gateOne.hold(isRow);
  const first = gameOver(world, gateOne.store).eat(reqOf(world, ann), one);
  await heldOne.arrived;
  // Far past any lock: the first request has stalled for good.
  world.clock.now += 31_000;
  const gateTwo = gated(world.store);
  const heldTwo = gateTwo.hold(isRow);
  const second = gameOver(world, gateTwo.store).eat(reqOf(world, ann), two);
  await heldTwo.arrived;
  const theirs = await world.store.get(KEYS.lock(ann.uid));
  assert.ok(theirs !== undefined);

  heldOne.release();
  await first;
  // The second request is still in flight and still holds its lock.
  assert.equal(await world.store.get(KEYS.lock(ann.uid)), theirs);
  heldTwo.release();
  await second;
  assert.equal(world.store.keys().includes(KEYS.lock(ann.uid)), false);
});

// --- reads and housekeeping ----------------------------------------------------------------

test('a read is served while the store refuses writes', async () => {
  let refusing = false;
  const world = createWorld(WEDNESDAY + 5 * MINUTE, (store) =>
    watchedStore(store, (op) => {
      if (refusing && WRITES.includes(op)) {
        throw new Error('the store is having a moment');
      }
    })
  );
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  const started = (await world.game.start(reqOf(world, ann))).state;
  const safe = pick(world, started, 'safe');
  assert.ok(safe !== null);
  // A bite whose request died before the sync, and a drip that is due.
  await writeBite(world, 1, ann, safe);
  world.clock.now = WEDNESDAY + 2 * HOUR;
  refusing = true;
  const before = rowsOf(world, 1).length;

  const asGuest = (await world.game.patch(reqOf(world, null))).state;
  assert.equal(asGuest.flush.flush, 1);
  const asAnn = (await world.game.patch(reqOf(world, ann))).state;
  assert.equal(sittingIn(asAnn).bites.length, 1);
  assert.equal(rowsOf(world, 1).length, before);
  assert.ok(world.logs.some((line) => line.includes('having a moment')));

  // When writes come back, the same read catches everything up.
  refusing = false;
  const after = (await world.game.patch(reqOf(world, ann))).state;
  assert.ok(rowsOf(world, 1).length > before);
  assert.equal(after.streak?.points, sittingIn(after).points);
  assert.equal(after.board.length, 1);
});

test('a sitting record never outlives its expiry, even when the start fails', async () => {
  let failNames = false;
  const world = createWorld(WEDNESDAY + 5 * MINUTE, (store) =>
    watchedStore(store, (op, key) => {
      if (failNames && op === 'hSet' && key === KEYS.names(1)) {
        throw new Error('the store is having a moment');
      }
    })
  );
  await world.game.ensureToday(world.clock.now);
  failNames = true;
  await assert.rejects(world.game.start(reqOf(world, player('ann'))));
  assert.ok(world.store.peekHash(KEYS.sittings(1))['s:t2_ann'] !== undefined);
  assert.ok(world.store.ttl(KEYS.sittings(1)) !== null);
});

// --- the turn of the day -----------------------------------------------------------------------

test('a day whose last request failed is finished the next morning', async () => {
  let failPage = false;
  const world = createWorld(MONDAY + 5 * MINUTE, (store) =>
    watchedStore(store, (op, key) => {
      if (failPage && op === 'hSetNX' && key === KEYS.pages(1)) {
        throw new Error(`the store is having a moment (${key})`);
      }
    })
  );
  await world.game.ensureToday(world.clock.now);
  await grindTo(world, 1, 2);
  const ann = player('ann');
  const state = (await world.game.start(reqOf(world, ann))).state;
  const species = telling(world, sittingIn(state).hand, 1);
  const lived = !ruleKills(openedOf(world, 1).rule, species);

  // Half a second before midnight her bite cracks the flush, and the store
  // fails before the page is stored. The bite is in the Log, so it is
  // answered all the same: the flush shows as cracked and still closing.
  world.clock.now = MONDAY + DAY_MS - 500;
  failPage = true;
  const cracking = await world.game.eat(reqOf(world, ann), species);
  failPage = false;
  assert.equal(cracking.eat.verdict, 'ok');
  assert.equal(cracking.state.flush.closing, true);
  assert.equal(cracking.state.flush.flush, 1);
  assert.ok(foldOf(world, 1).cracked);
  assert.equal(world.store.peekHash(KEYS.pages(1))[PAGES.flush(1)], undefined);

  // Nobody comes back until the next day.
  world.clock.now = MONDAY + DAY_MS + 9 * HOUR;
  const next = (await world.game.patch(reqOf(world, ann))).state;
  assert.equal(next.today.day, 2);
  assert.equal(next.streak?.lastDay, 1);
  assert.equal(next.streak?.streak, 1);
  assert.equal(next.streak?.deaths, lived ? 0 : 1);
  const guide = await world.game.guide(reqOf(world, ann), 0);
  assert.equal(guide.lines.length, 1);
  assert.equal(guide.lines[0]?.day, 1);
  const history = (await world.game.guideDay(reqOf(world, ann), 1)).guide;
  assert.equal(history.pages.length, 1);
  assert.equal(history.unsolved, null);
  assert.equal(history.pages[0]?.honours.canary?.who?.name ?? 'ann', 'ann');
  // Foraging today carries the streak on from yesterday.
  const today = (await world.game.start(reqOf(world, ann))).state;
  const bite = pick(world, today, 'safe');
  assert.ok(bite !== null);
  const ate = await world.game.eat(reqOf(world, ann), bite);
  assert.equal(ate.state.streak?.streak, 2);
  const life = (await world.game.lifelist(reqOf(world, ann))).lifelist;
  assert.deepEqual(
    life.map((row) => row.day),
    [2, 1]
  );
});

test('the first two requests of an installation, either side of midnight', async () => {
  const world = createWorld(WEDNESDAY - 1);
  const gate = gated(world.store);
  const held = gate.hold(
    (op, key, detail) =>
      op === 'hSetNX' && key === KEYS.cfg && detail === 'launch'
  );
  const early = gameOver(world, gate.store).patch(reqOf(world, null));
  await held.arrived;
  world.clock.now = WEDNESDAY + 1;
  const late = (await world.game.patch(reqOf(world, null))).state;
  assert.equal(late.today.date, '2026-12-09');
  held.release();
  // The early request lost the launch date by a millisecond. It is served
  // day 1 all the same.
  const state = (await early).state;
  assert.equal(state.today.day, 1);
  assert.equal(state.today.date, '2026-12-09');
});

test('an old-timer on his way to a flush that closes meanwhile stays out of it', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  // An hour in, a tasting of the drip is due. A poll is about to add it...
  world.clock.now = WEDNESDAY + HOUR;
  const gate = gated(world.store);
  const held = gate.hold(
    (op, key, detail) =>
      op === 'hIncrBy' && key === KEYS.log(1, 1) && detail === LOG.counter
  );
  const slow = gameOver(world, gate.store).patch(reqOf(world, null));
  await held.arrived;
  // ...when the players crack the flush and it is closed.
  await grindTo(world, 1, 1);
  const closed = (await world.game.patch(reqOf(world, null))).state;
  assert.equal(closed.flush.flush, 2);
  const rows = rowsOf(world, 1).length;
  held.release();
  const late = (await slow).state;
  assert.equal(rowsOf(world, 1).length, rows);
  assert.equal(late.flush.flush, 2);
  assert.equal(late.pages.length, 1);
});

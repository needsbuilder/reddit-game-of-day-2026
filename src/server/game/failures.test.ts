// The store fails in the middle of things (Redis has rolling maintenance).
// For each action, and for every store call the action makes: fail exactly
// that call, then retry the action. Whatever happened the first time, the
// store must end up exactly where a run without the failure ends up: nothing
// lost, nothing doubled, nothing left without its expiry.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLogEntry } from '../../shared/log.ts';
import { isRecord, ruleKills } from '../../shared/rules.ts';
import { parseOpenedFlush } from '../engine/index.ts';
import type { Store } from '../store.ts';
import { GameError } from './errors.ts';
import { LOG } from './keys.ts';
import { parseJson, parsePageRecord, parseSittingRecord } from './records.ts';
import {
  MINUTE,
  MONDAY,
  WEDNESDAY,
  createWorld,
  failing,
  foldOf,
  grindTo,
  openedOf,
  pick,
  player,
  reqOf,
  sameRule,
  sittingIn,
  standingRules,
} from './testkit.ts';
import type { World } from './testkit.ts';

// The store, with everything that may fairly differ between two runs taken
// out: timestamps, seq numbers (a failed attempt can use one up), the claims
// on the Reddit steps, and how many seconds an expiry has left.
const summarise = (world: World): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [key, { ttl, value }] of Object.entries(world.store.dump())) {
    if (key.startsWith('lock:')) continue;
    let tidy: unknown = value;
    if (typeof value === 'object' && !Array.isArray(value)) {
      const fields: Record<string, unknown> = {};
      for (const [field, text] of Object.entries(value)) {
        if (key.startsWith('log:')) {
          if (field === LOG.counter) continue;
          const row = parseLogEntry(parseJson(text));
          assert.ok(row !== null);
          fields[`${row.who.uid} ${row.kind}`] =
            row.kind === 'eat'
              ? [row.species, row.fate, row.pay]
              : [row.correct, row.standing];
        } else if (key.startsWith('day:') && field.startsWith('open:')) {
          const opened = parseOpenedFlush(parseJson(text));
          assert.ok(opened !== null);
          fields[field] = [
            opened.tier,
            opened.rule,
            opened.seeds.map((seed) => [seed.who.uid, seed.species, seed.fate]),
          ];
        } else if (key.startsWith('pages:')) {
          const page = parsePageRecord(text);
          assert.ok(page !== null);
          fields[field] = { ...page, closedAt: 0 };
        } else if (key.startsWith('day:') && field.includes('?')) {
          continue;
        } else if (key.startsWith('sit:') && field.startsWith('s:')) {
          const record = parseSittingRecord(text);
          assert.ok(record !== null);
          fields[field] = [record.flush, record.hand];
        } else {
          fields[field] = text;
        }
      }
      tidy = fields;
    }
    if (key.startsWith('user:') && typeof value === 'string') {
      // When they last foraged is the time of their latest row.
      const user = parseJson(value);
      tidy = isRecord(user) ? { ...user, foragedAt: 0 } : value;
    }
    out[key] = { expires: ttl !== null, value: tidy };
  }
  out['reddit'] = {
    posts: world.reddit.posts.map((post) => [post.title, post.card]),
    comments: world.reddit.comments.map((c) => [
      c.parent,
      c.text,
      c.asUser,
      c.sticky,
    ]),
  };
  return out;
};

type Scene = {
  world: World;
  /** The action under test. It may throw when the store fails under it. */
  act: () => Promise<unknown>;
  /** What a client would do next: wait a little, retry, read. */
  settle: () => Promise<void>;
};

// Every key that names a player has its expiry, whatever has just failed
// (keys.ts: the expiry is set before the name goes in).
const assertNamesExpire = (world: World, what: string): void => {
  for (const [key, { ttl, value }] of Object.entries(world.store.dump())) {
    const names = key.includes('t2_') || JSON.stringify(value).includes('t2_');
    if (names)
      assert.ok(
        ttl !== null,
        `${what}: ${key} names a player and has no expiry`
      );
  }
};

// Run the scene once cleanly to learn how many store calls the action makes
// and where the store ends up, then once per call with that call failing.
const sweep = async (
  build: (wrap: (store: Store) => Store) => Promise<Scene>
): Promise<{ calls: number; threw: number }> => {
  const counter = failing(0);
  const clean = await build(counter.wrap);
  counter.arm();
  await clean.act();
  counter.disarm();
  await clean.settle();
  const truth = summarise(clean.world);
  const calls = counter.calls();

  let threw = 0;
  for (let n = 1; n <= calls; n++) {
    const fault = failing(n);
    const scene = await build(fault.wrap);
    fault.arm();
    try {
      await scene.act();
    } catch (error) {
      threw += 1;
      assert.ok(error instanceof Error && !(error instanceof GameError));
      assert.equal(error.message, 'the store is having a moment');
    }
    fault.disarm();
    assertNamesExpire(scene.world, `a failure at call ${n} of ${calls}`);
    await scene.settle();
    assert.deepEqual(
      summarise(scene.world),
      truth,
      `the store diverged after a failure at call ${n} of ${calls}`
    );
  }
  return { calls, threw };
};

const eatScene =
  (start: number, want: 'safe' | 'deadly' | 'cracking') =>
  async (wrap: (store: Store) => Store): Promise<Scene> => {
    const world = createWorld(start, wrap);
    const ann = player('ann');
    await world.game.ensureToday(world.clock.now);
    if (want === 'cracking') await grindTo(world, 1, 2);
    const state = (await world.game.start(reqOf(world, ann))).state;
    let species: number | null;
    if (want === 'cracking') {
      const rules = standingRules(foldOf(world, 1));
      species =
        sittingIn(state).hand.find(
          (id) => new Set(rules.map((rule) => ruleKills(rule, id))).size === 2
        ) ?? null;
    } else {
      species = pick(world, state, want);
    }
    assert.ok(species !== null);
    const bite = species;
    return {
      world,
      act: () => world.game.eat(reqOf(world, ann), bite),
      settle: async () => {
        // Long enough for a lock left behind to run out.
        world.clock.now += 31_000;
        const retry = await world.game.eat(reqOf(world, ann), bite);
        // 'dead' is what a second helping gets after a fatal first one.
        assert.ok(['ok', 'already-eaten', 'dead'].includes(retry.eat.verdict));
        const { state: after } = await world.game.patch(reqOf(world, ann));
        assert.equal(sittingIn(after).bites.length, 1);
      },
    };
  };

test('an eat survives a failure at any store call', async () => {
  const { calls, threw } = await sweep(
    eatScene(WEDNESDAY + 5 * MINUTE, 'safe')
  );
  assert.ok(calls >= 20, `only ${calls} store calls in an eat`);
  // What does not throw: letting the lock go (tried again on the spot) and
  // bringing her numbers up to date (housekeeping: logged, and done by the
  // next read). Everything up to the row, and every read after it, does.
  assert.ok(threw >= calls - 10 && threw < calls, `${threw} of ${calls}`);
});

test('a fatal eat survives a failure at any store call', async () => {
  const { calls } = await sweep(eatScene(WEDNESDAY + 5 * MINUTE, 'deadly'));
  assert.ok(calls >= 20);
});

test('an eat that cracks the flush survives a failure at any store call', async () => {
  // More calls than a plain eat: the page, the Field Guide, the honours'
  // names, the next flush and its old-timers' deaths all follow the row.
  const plain = await sweep(eatScene(MONDAY + 5 * MINUTE, 'safe'));
  const cracking = await sweep(eatScene(MONDAY + 5 * MINUTE, 'cracking'));
  assert.ok(cracking.calls > plain.calls + 5);
});

test('a call survives a failure at any store call', async () => {
  for (const right of [false, true]) {
    await sweep(async (wrap) => {
      const world = createWorld(WEDNESDAY + 5 * MINUTE, wrap);
      const ann = player('ann');
      await world.game.ensureToday(world.clock.now);
      const state = (await world.game.start(reqOf(world, ann))).state;
      const bite = pick(world, state, 'safe');
      assert.ok(bite !== null);
      await world.game.eat(reqOf(world, ann), bite);
      const hidden = openedOf(world, 1).rule;
      const guess = right
        ? hidden
        : standingRules(foldOf(world, 1)).find((r) => !sameRule(r, hidden));
      assert.ok(guess !== undefined);
      return {
        world,
        act: () => world.game.call(reqOf(world, ann), guess),
        settle: async () => {
          world.clock.now += 31_000;
          const retry = await world.game.call(reqOf(world, ann), guess);
          assert.ok(
            ['ok', 'already-called', 'ruled-out'].includes(retry.call.verdict)
          );
          const { state: after } = await world.game.patch(reqOf(world, ann));
          assert.equal(sittingIn(after).callCorrect, right);
        },
      };
    });
  }
});

test('sitting down survives a failure at any store call', async () => {
  const { calls } = await sweep(async (wrap) => {
    const world = createWorld(WEDNESDAY + 5 * MINUTE, wrap);
    const ann = player('ann');
    await world.game.ensureToday(world.clock.now);
    return {
      world,
      act: () => world.game.start(reqOf(world, ann)),
      settle: async () => {
        const { state } = await world.game.start(reqOf(world, ann));
        assert.equal(sittingIn(state).hand.length, 5);
      },
    };
  });
  assert.ok(calls >= 10);
});

test('ensureToday survives a failure at any store call', async () => {
  // Nine hours into the day, so the first run also catches up the drip.
  const { calls, threw } = await sweep(async (wrap) => {
    const world = createWorld(WEDNESDAY + 9 * 60 * MINUTE, wrap);
    return {
      world,
      act: () => world.game.ensureToday(world.clock.now),
      settle: async () => {
        const today = await world.game.ensureToday(world.clock.now);
        assert.equal(today.pinned, true);
        // And once more for luck: a third run changes nothing.
        assert.deepEqual(await world.game.ensureToday(world.clock.now), today);
        assert.equal(world.reddit.posts.length, 1);
        assert.equal(world.reddit.comments.length, 1);
        assert.equal(world.reddit.comments[0]?.sticky, true);
      },
    };
  });
  assert.ok(calls >= 20, `only ${calls} store calls in ensureToday`);
  // Only what the day cannot do without throws: the installation record,
  // opening the flush, the claim on the post. The old-timers' drip, the
  // expiries, the comment and the pin are logged and left to the next run,
  // and recording what Reddit made is tried again on the spot.
  assert.ok(threw >= 8 && threw < calls, `${threw} of ${calls}`);
});

test('a share survives a failure at any store call', async () => {
  await sweep(async (wrap) => {
    const world = createWorld(WEDNESDAY + 5 * MINUTE, wrap);
    const ann = player('ann');
    await world.game.ensureToday(world.clock.now);
    const state = (await world.game.start(reqOf(world, ann))).state;
    const bite = pick(world, state, 'safe');
    assert.ok(bite !== null);
    await world.game.eat(reqOf(world, ann), bite);
    return {
      world,
      act: () => world.game.share(reqOf(world, ann)),
      settle: async () => {
        // Past the lock, and past the tick that settles a claim its own
        // request could not (share.ts, sweepUnsure).
        world.clock.now += 30 * MINUTE;
        await world.game.ensureToday(world.clock.now);
        const retry = await world.game.share(reqOf(world, ann));
        assert.ok(['ok', 'already-shared'].includes(retry.share.verdict));
        assert.equal(sittingIn(retry.state).shared, true);
        // One pinned comment and one reply, whatever happened.
        assert.equal(world.reddit.comments.length, 2);
      },
    };
  });
});

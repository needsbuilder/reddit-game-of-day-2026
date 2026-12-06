// The hidden rule of an open flush must never leave the server: not in an
// answer, not in an error, not in a log line. Every test that uses a world
// already checks this on every call (testkit.ts). Here the check itself is
// tested, and a session with every kind of answer in it is run past it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeRule, parseRule, ruleKills } from '../../shared/rules.ts';
import { theoryRules } from '../engine/index.ts';
import { describeError } from './errors.ts';
import { createGame } from './index.ts';
import { DAY, KEYS } from './keys.ts';
import {
  DAY_MS,
  MINUTE,
  SALT,
  WEDNESDAY,
  assertNoSecrets,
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

test('the check catches a rule, however it is written, and only while it is secret', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  const first = openedOf(world, 1).rule;
  const sentence = describeRule(first);
  const json = JSON.stringify(parseRule(first));
  const leaks = (text: string): boolean => {
    try {
      assertNoSecrets(world, text, 'a test');
      return false;
    } catch {
      return true;
    }
  };
  assert.ok(leaks(`so: ${sentence}`));
  assert.ok(leaks(`{"rule":${json}}`));
  assert.ok(leaks(`key ${SALT}`));
  assert.ok(!leaks('Deadly if it is thoroughly cooked.'));
  // Another theory's sentence is not this flush's secret.
  const other = theoryRules(2).find((rule) => !sameRule(rule, first));
  assert.ok(other !== undefined);
  assert.ok(!leaks(describeRule(other)));

  // Once the flush is cracked its rule is public, and the next one's is not.
  await grindTo(world, 1, 1);
  const state = (await world.game.patch(reqOf(world, null))).state;
  assert.equal(state.pages[0]?.sentence, sentence);
  assert.ok(!leaks(sentence));
  assert.ok(leaks(describeRule(openedOf(world, 2).rule)));

  // When the day is over, so is the secret.
  const second = describeRule(openedOf(world, 2).rule);
  world.clock.now += DAY_MS;
  await world.game.patch(reqOf(world, null));
  assert.ok(!leaks(second));
  assert.ok(leaks(describeRule(openedOf(world, 1).rule)));
});

test('no answer, error or log line of a session tells an open rule', async () => {
  const fault = failing(0);
  const world = createWorld(WEDNESDAY + 5 * MINUTE, fault.wrap);
  const { game } = world;
  await game.ensureToday(world.clock.now);
  const hidden = openedOf(world, 1).rule;
  const ann = player('ann');
  const bob = player('bob');
  const guest = (await game.start(reqOf(world, null))).state.guest;

  // Every route, with the answers that come nearest the rule: a correct
  // call, a wrong call, a refusal that quotes the Log, a death, a guest bite.
  const state = (await game.start(reqOf(world, ann))).state;
  const safe = pick(world, state, 'safe');
  const deadly = pick(world, state, 'deadly');
  assert.ok(safe !== null && deadly !== null);
  await game.eat(reqOf(world, ann), safe);
  await game.eat(reqOf(world, ann), deadly);
  const right = await game.call(reqOf(world, ann), hidden);
  assert.ok(right.call.verdict === 'ok' && right.call.correct);
  // She was right, and still nothing she is sent says so in the rule's words.
  assert.ok(!JSON.stringify(right).includes(describeRule(hidden)));

  // A call needs a bite first: bob and cat each eat one they survive.
  // Bob's is the safe one that tells the least, so that theories are left
  // for him to get wrong.
  const bobState = (await game.start(reqOf(world, bob))).state;
  const bobSitting = sittingIn(bobState);
  const bobBite = bobSitting.hand
    .filter((id) => !ruleKills(hidden, id))
    .sort(
      (a, b) =>
        (bobSitting.dots[bobSitting.hand.indexOf(a)] ?? 0) -
        (bobSitting.dots[bobSitting.hand.indexOf(b)] ?? 0)
    )[0];
  assert.ok(bobBite !== undefined);
  await game.eat(reqOf(world, bob), bobBite);
  const wrong = standingRules(foldOf(world, 1)).find(
    (r) => !sameRule(r, hidden)
  );
  assert.ok(wrong !== undefined);
  await game.call(reqOf(world, bob), wrong);
  await game.call(reqOf(world, player('cat')), wrong);
  const catState = (await game.start(reqOf(world, player('cat')))).state;
  const catBite = pick(world, catState, 'safe');
  assert.ok(catBite !== null);
  await game.eat(reqOf(world, player('cat')), catBite);
  const refused = await game.call(reqOf(world, player('cat')), wrong);
  assert.equal(refused.call.verdict, 'ruled-out');
  const hand =
    (await game.patch(reqOf(world, null, { guest }))).state.sitting?.hand ?? [];
  for (const species of hand.slice(0, 3)) {
    await game.eat(reqOf(world, null, { guest }), species);
  }
  await game.share(reqOf(world, ann));
  await game.lifelist(reqOf(world, ann));
  await game.guide(reqOf(world, ann), 0);
  await game.guideDay(reqOf(world, ann), 1);
  await game.openTestPost(world.clock.now);
  const before = world.checked.count;
  assert.ok(before >= 40);

  // Errors too: fail every store call of a read and of an eat, one at a
  // time. Each error (and anything logged on the way) is checked as it is
  // thrown; here it is also put through the routes' own log formatter.
  const acts: ((w: World) => Promise<unknown>)[] = [
    (w) => w.game.patch(reqOf(w, bob)),
    async (w) => {
      const seat = (await w.game.start(reqOf(w, bob))).state.sitting;
      await w.game.eat(reqOf(w, bob), seat?.hand[0] ?? 0);
      await w.game.call(reqOf(w, bob), openedOf(w, 1).rule);
    },
    (w) => w.game.ensureToday(w.clock.now + DAY_MS),
  ];
  // A failure either reaches the caller or, where the work was housekeeping,
  // is logged and the request goes on. Both ways out are checked.
  let thrown = 0;
  let logged = 0;
  for (const act of acts) {
    for (let n = 1; n <= 40; n++) {
      const once = failing(n);
      const broken = createWorld(WEDNESDAY + 5 * MINUTE, once.wrap);
      await broken.game.ensureToday(broken.clock.now);
      const before = broken.logs.length;
      once.arm();
      try {
        await act(broken);
      } catch (error) {
        thrown += 1;
        assertNoSecrets(broken, describeError(error), 'a logged error');
      }
      once.disarm();
      for (const line of broken.logs.slice(before)) {
        logged += 1;
        assertNoSecrets(broken, line, 'a log line');
      }
    }
  }
  assert.ok(thrown >= 40, `only ${thrown} failures reached the caller`);
  assert.ok(logged >= 15, `only ${logged} failures were logged`);
  assert.ok(
    thrown + logged >= 70,
    `only ${thrown + logged} failures were provoked`
  );

  // A corrupt record is reported by where it is, never by what is in it.
  const meta = world.store.peekHash(KEYS.day(1));
  const record = meta[DAY.open(1)] ?? '';
  await world.store.hSet(KEYS.day(1), { [DAY.open(1)]: record.slice(0, -2) });
  let message = '';
  try {
    await createWorldGame(world).patch(reqOf(world, bob));
  } catch (error) {
    message = describeError(error);
  }
  assert.match(message, /the record of day 1 flush 1 is unreadable/);
  assert.ok(!message.includes('"rule"'));
  await world.store.hSet(KEYS.day(1), { [DAY.open(1)]: record });
});

// The world's game, unwatched: the watcher would itself fail on a store it
// cannot read.
const createWorldGame = (world: World) => createGame(world.deps);

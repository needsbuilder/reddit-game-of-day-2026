// Sharing after the review of bbb31d6: the share switch (app settings), the
// exact line shown before the tap, a lost answer reconciled against the
// thread instead of a second reply, a thread that must really be pinned, a
// stale page, and strays that are never given up on.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FAKE_APP_NAME } from '../reddit.fake.ts';
import type { ViewerId } from '../reddit.ts';
import type { Store } from '../store.ts';
import { DAY, KEYS, SIT } from './keys.ts';
import { parseShareSwitch, shareSwitchedOn } from './records.ts';
import {
  DAY_MS,
  HOUR,
  MINUTE,
  WEDNESDAY,
  createWorld,
  gameOver,
  pick,
  player,
  reqOf,
  sittingIn,
} from './testkit.ts';
import type { World } from './testkit.ts';

const ready = async (...names: string[]): Promise<World> => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  for (const name of names) {
    const who = player(name);
    const state = (await world.game.start(reqOf(world, who))).state;
    const safe = pick(world, state, 'safe');
    assert.ok(safe !== null);
    await world.game.eat(reqOf(world, who), safe);
  }
  return world;
};

const replies = (world: World) =>
  world.reddit.comments.filter((comment) => comment.asUser);

const sittingOf = async (world: World, who: ViewerId) =>
  sittingIn((await world.game.patch(reqOf(world, who))).state);

test('the switch: off by default, named testers, everyone, unreadable is off', () => {
  assert.deepEqual(parseShareSwitch({}), { mode: 'off' });
  assert.deepEqual(parseShareSwitch({ shareMode: 'nonsense' }), {
    mode: 'off',
  });
  assert.deepEqual(parseShareSwitch({ shareMode: ['everyone'] }), {
    mode: 'everyone',
  });
  const sw = parseShareSwitch({
    shareMode: ' Testers ',
    shareTesters: 'u/Ann, /u/bob  carl,,',
  });
  assert.ok(shareSwitchedOn(sw, 'ann'));
  assert.ok(shareSwitchedOn(sw, 'BOB'));
  assert.ok(shareSwitchedOn(sw, 'Carl'));
  assert.ok(!shareSwitchedOn(sw, 'dora'));
  assert.ok(!shareSwitchedOn({ mode: 'off' }, 'ann'));
});

test('with sharing off nothing is offered and nothing reaches Reddit', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  world.reddit.setSettings({});
  const sitting = await sittingOf(world, ann);
  assert.equal(sitting.canShare, false);
  // The line is still shown: it is what Share would post.
  assert.ok(sitting.shareText?.startsWith('Patch No. 1: ate 1 and lived'));
  const out = await world.game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'off');
  assert.deepEqual(replies(world), []);
  assert.equal(
    world.store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)],
    undefined
  );
});

test('testers only: a named tester shares, anyone else is told it is off', async () => {
  const world = await ready('ann', 'bob');
  const [ann, bob] = [player('ann'), player('bob')];
  world.reddit.setSettings({ shareMode: 'testers', shareTesters: 'u/ANN' });
  assert.equal((await sittingOf(world, ann)).canShare, true);
  assert.equal((await sittingOf(world, bob)).canShare, false);
  assert.equal(
    (await world.game.share(reqOf(world, bob))).share.verdict,
    'off'
  );
  assert.equal((await world.game.share(reqOf(world, ann))).share.verdict, 'ok');
  assert.equal(replies(world).length, 1);
});

test('settings that cannot be read switch sharing off', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  world.reddit.failNext('appSettings', 2);
  assert.equal((await sittingOf(world, ann)).canShare, false);
  assert.equal(
    (await world.game.share(reqOf(world, ann))).share.verdict,
    'off'
  );
  assert.deepEqual(replies(world), []);
});

test('the line shown before the tap is exactly the line posted', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  const shown = (await sittingOf(world, ann)).shareText;
  assert.ok(shown !== null);
  const out = await world.game.share(reqOf(world, ann), { day: 1, shown });
  assert.equal(out.share.verdict, 'ok');
  assert.equal(replies(world)[0]?.text, shown);
  // A guest has nothing to share.
  const guest = (await world.game.start(reqOf(world, null))).state;
  assert.equal(sittingIn(guest).shareText, null);
});

test('a line the page showed before another tab ate again is stale and posts nothing', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  const before = await world.game.patch(reqOf(world, ann));
  const shown = sittingIn(before.state).shareText;
  assert.ok(shown !== null && shown.includes('ate 1 and lived'));
  // A second tab eats another safe one.
  const safe = pick(world, before.state, 'safe');
  assert.ok(safe !== null);
  assert.equal(
    (await world.game.eat(reqOf(world, ann), safe)).eat.verdict,
    'ok'
  );
  const out = await world.game.share(reqOf(world, ann), { day: 1, shown });
  assert.equal(out.share.verdict, 'stale');
  assert.deepEqual(replies(world), []);
  assert.equal(
    world.store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)],
    undefined
  );
  // The state that comes back carries the line as it stands now, and that
  // line shares.
  const fresh = sittingIn(out.state).shareText;
  assert.ok(fresh?.includes('ate 2 and lived'));
  assert.notEqual(fresh, shown);
  const again = await world.game.share(reqOf(world, ann), {
    day: 1,
    shown: fresh ?? '',
  });
  assert.equal(again.share.verdict, 'ok');
  assert.equal(replies(world)[0]?.text, fresh);
});

test('a share from a page left open across midnight is stale and posts nothing', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  const out = await world.game.share(reqOf(world, ann), { day: 2 });
  assert.equal(out.share.verdict, 'stale');
  world.clock.now += DAY_MS;
  await world.game.ensureToday(world.clock.now);
  // Yesterday's end card, today's request.
  const late = await world.game.share(reqOf(world, ann), { day: 1 });
  assert.equal(late.share.verdict, 'stale');
  assert.deepEqual(replies(world), []);
});

test('Reddit takes the reply and loses the answer: recorded, never posted twice', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  world.reddit.acceptThenFail('replyAsUser');
  const out = await world.game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'ok');
  const [reply] = replies(world);
  assert.ok(reply !== undefined);
  assert.equal(
    world.store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)],
    reply.id
  );
  assert.equal(sittingIn(out.state).shared, true);
  const again = await world.game.share(reqOf(world, ann));
  assert.equal(again.share.verdict, 'already-shared');
  assert.equal(replies(world).length, 1);
});

test('a lost answer under the app name: the stray is deleted, not left up', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  world.reddit.setRepliesAsApp(true);
  world.reddit.acceptThenFail('replyAsUser');
  const out = await world.game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'not-as-you');
  assert.deepEqual(replies(world), []);
  assert.equal(world.reddit.deleted.length, 1);
  assert.equal(
    world.store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)],
    undefined
  );
});

test('a refusal with no reply in the thread: held, then given back by the tick', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  world.reddit.failNext('replyAsUser');
  // The listing may lag behind a reply Reddit took, so the claim is held
  // rather than given back at once: a second tap must not post twice.
  const out = await world.game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'in-flight');
  assert.equal(sittingIn(out.state).canShare, false);
  assert.ok(Object.keys(world.store.peekHash(KEYS.unsure)).length > 1);

  world.clock.now += 30 * MINUTE;
  await world.game.ensureToday(world.clock.now);
  assert.equal(
    world.store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)],
    undefined
  );
  assert.equal((await world.game.share(reqOf(world, ann))).share.verdict, 'ok');
  assert.equal(replies(world).length, 1);
});

test('a lost answer and an unreadable thread: held, then settled by the tick', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  world.reddit.acceptThenFail('replyAsUser');
  world.reddit.failNext('repliesTo');
  const out = await world.game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'in-flight');
  assert.equal(sittingIn(out.state).canShare, false);
  assert.ok(Object.keys(world.store.peekHash(KEYS.unsure)).length > 1);
  assert.ok(world.store.ttl(KEYS.unsure) !== null);

  world.clock.now += 30 * MINUTE;
  await world.game.ensureToday(world.clock.now);
  const [reply] = replies(world);
  assert.ok(reply !== undefined);
  assert.equal(
    world.store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)],
    reply.id
  );
  assert.equal(world.store.peekHash(KEYS.unsure)[`1:${ann.uid}`], undefined);
  assert.equal(replies(world).length, 1);
});

test('an unreadable thread and no reply after all: the tick gives the share back', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  world.reddit.failNext('replyAsUser');
  world.reddit.failNext('repliesTo');
  const out = await world.game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'in-flight');
  world.clock.now += 30 * MINUTE;
  await world.game.ensureToday(world.clock.now);
  assert.equal(
    world.store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)],
    undefined
  );
  assert.equal((await sittingOf(world, ann)).canShare, true);
});

test('a comment that was never pinned is no thread to share under', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  world.reddit.failNext('sticky');
  const today = await world.game.ensureToday(world.clock.now);
  assert.equal(today.pinned, false);
  const ann = player('ann');
  const state = (await world.game.start(reqOf(world, ann))).state;
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  await world.game.eat(reqOf(world, ann), safe);
  assert.equal((await sittingOf(world, ann)).canShare, false);
  const out = await world.game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'no-thread');
  assert.deepEqual(replies(world), []);
  // The tick pins it, and then the share goes.
  world.clock.now += 30 * MINUTE;
  assert.equal((await world.game.ensureToday(world.clock.now)).pinned, true);
  assert.equal((await world.game.share(reqOf(world, ann))).share.verdict, 'ok');
});

test("a moderator's unpin is respected: no robot pins it again, and no share goes under it", async () => {
  const world = await ready('ann');
  const ann = player('ann');
  const comment = world.store.peekHash(KEYS.day(1))[DAY.comment];
  assert.ok(comment !== undefined);
  world.reddit.unpin(comment);
  const out = await world.game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'no-thread');
  assert.deepEqual(replies(world), []);
  assert.equal(world.store.peekHash(KEYS.day(1))[DAY.pinned], undefined);
  assert.equal(world.store.peekHash(KEYS.day(1))[DAY.unpinned], comment);
  assert.equal(sittingIn(out.state).canShare, false);
  // A day of ticks and taps: it stays unpinned, and nothing is posted.
  for (let tick = 0; tick < 8; tick++) {
    world.clock.now += 30 * MINUTE;
    assert.equal((await world.game.ensureToday(world.clock.now)).pinned, false);
    assert.equal(
      (await world.game.share(reqOf(world, ann))).share.verdict,
      'no-thread'
    );
  }
  assert.equal(
    world.reddit.comments.find((c) => c.id === comment)?.sticky,
    false
  );
  assert.deepEqual(replies(world), []);

  // A moderator pins it again by hand: the next tick counts it as pinned.
  await world.reddit.sticky(comment);
  world.clock.now += 30 * MINUTE;
  assert.equal((await world.game.ensureToday(world.clock.now)).pinned, true);
  assert.equal(world.store.peekHash(KEYS.day(1))[DAY.unpinned], undefined);
  assert.equal((await sittingOf(world, ann)).canShare, true);
  assert.equal((await world.game.share(reqOf(world, ann))).share.verdict, 'ok');
});

test("the moderators' menu pins an unpinned comment again on purpose", async () => {
  const world = await ready('ann');
  const ann = player('ann');
  const comment = world.store.peekHash(KEYS.day(1))[DAY.comment];
  assert.ok(comment !== undefined);
  world.reddit.unpin(comment);
  assert.equal(
    (await world.game.share(reqOf(world, ann))).share.verdict,
    'no-thread'
  );
  world.clock.now += 30 * MINUTE;
  assert.equal((await world.game.ensureToday(world.clock.now)).pinned, false);
  const today = await world.game.ensureToday(world.clock.now, 'menu');
  assert.equal(today.pinned, true);
  assert.equal(today.remade, 'pin');
  assert.equal(
    world.reddit.comments.find((c) => c.id === comment)?.sticky,
    true
  );
  assert.equal((await world.game.share(reqOf(world, ann))).share.verdict, 'ok');
});

test('a stray that will not delete is tried further apart, never dropped, and told daily', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  world.reddit.setRepliesAsApp(true);
  // The two tries at once, then every tick of two days.
  world.reddit.failNext('deleteComment', 1000);
  assert.equal(
    (await world.game.share(reqOf(world, ann))).share.verdict,
    'not-as-you'
  );
  const stray = world.reddit.comments.find(
    (c) => c.author === FAKE_APP_NAME && c.asUser
  );
  assert.ok(stray !== undefined);
  assert.ok(world.store.peekHash(KEYS.strays)[stray.id] !== undefined);

  let attempts = 0;
  const before = world.logs.length;
  for (let tick = 0; tick < 96; tick++) {
    world.clock.now += 30 * MINUTE;
    const logs = world.logs.length;
    await world.game.ensureToday(world.clock.now);
    if (
      world.logs
        .slice(logs)
        .some((line) => line.includes(`${stray.id} would not delete`))
    ) {
      attempts += 1;
    }
  }
  // Still on the list after two days.
  assert.ok(world.store.peekHash(KEYS.strays)[stray.id] !== undefined);
  // Backed off: far fewer tries than ticks.
  assert.ok(attempts > 3 && attempts < 20, `${attempts} tries`);
  const loud = world.logs
    .slice(before)
    .filter((line) => line.includes('HAS BEEN UP SINCE'));
  assert.equal(loud.length, 2);

  // Reddit lets it go at last.
  world.reddit.failNext('deleteComment', 0);
  world.clock.now += 12 * HOUR;
  await world.game.ensureToday(world.clock.now);
  assert.equal(world.store.peekHash(KEYS.strays)[stray.id], undefined);
});

test('a claim that lands but loses its answer keeps its note, and the tick settles it', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  let armed = true;
  const store: Store = {
    ...world.store,
    hSet: async (key, fieldValues) => {
      const written = await world.store.hSet(key, fieldValues);
      const claim = Object.values(fieldValues).some((v) =>
        v.startsWith('pending:')
      );
      if (armed && key === KEYS.sittings(1) && claim) {
        armed = false;
        throw new Error('the answer was lost');
      }
      return written;
    },
  };
  await assert.rejects(gameOver(world, store).share(reqOf(world, ann)));
  // The claim landed; the note that lets the tick settle it is still there.
  assert.ok(
    world.store
      .peekHash(KEYS.sittings(1))
      [SIT.share(ann.uid)]?.startsWith('pending:')
  );
  assert.ok(world.store.peekHash(KEYS.unsure)[`1:${ann.uid}`] !== undefined);
  assert.equal(replies(world).length, 0);

  world.clock.now += 30 * MINUTE;
  await world.game.ensureToday(world.clock.now);
  assert.equal(
    world.store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)],
    undefined
  );
  assert.equal((await world.game.share(reqOf(world, ann))).share.verdict, 'ok');
  assert.equal(replies(world).length, 1);
});

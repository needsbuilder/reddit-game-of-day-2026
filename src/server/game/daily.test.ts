// The daily post, its pinned comment, and sharing under it, when Reddit
// misbehaves and when several runs overlap.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeRule } from '../../shared/rules.ts';
import { describeSpecies } from '../../shared/species.ts';
import { PINNED_TEXT } from './daily.ts';
import { GameError } from './errors.ts';
import { watchedStore } from '../store.memory.ts';
import { DAY, KEYS, SIT } from './keys.ts';
import { quoteOwn, resultLine, shareText } from './play.ts';
import {
  HOUR,
  MINUTE,
  WEDNESDAY,
  createWorld,
  openedOf,
  pick,
  player,
  reqOf,
  sittingIn,
} from './testkit.ts';
import type { World } from './testkit.ts';

test('five runs at once make one post and one comment', async () => {
  const world = createWorld(WEDNESDAY + MINUTE);
  const runs = await Promise.all(
    [1, 2, 3, 4, 5].map(() => world.game.ensureToday(world.clock.now))
  );
  assert.equal(world.reddit.posts.length, 1);
  assert.equal(world.reddit.comments.length, 1);
  // One run did the work; the others found it in hand and stood back.
  assert.equal(runs.filter((run) => run.pinned).length, 1);
  assert.equal(runs.filter((run) => run.post === null).length, 4);
  const settled = await world.game.ensureToday(world.clock.now);
  assert.equal(settled.pinned, true);
  assert.equal(settled.post?.id, world.reddit.posts[0]?.id);
  assert.equal(world.reddit.posts.length, 1);
  assert.equal(world.reddit.comments[0]?.sticky, true);
});

test('each step Reddit refuses is finished by a later run', async () => {
  const world = createWorld(WEDNESDAY + MINUTE);
  const { game, reddit } = world;
  // A step that threw may have gone through all the same, so it is left
  // alone until its claim is stale: two minutes.
  const later = (): void => {
    world.clock.now += 2 * MINUTE;
  };

  reddit.failNext('createPost');
  await assert.rejects(game.ensureToday(world.clock.now), /reddit is unwell/);
  assert.equal(reddit.posts.length, 0);
  // The patch itself does not wait for the post.
  const state = (await game.patch(reqOf(world, player('ann')))).state;
  assert.equal(state.flush.flush, 1);
  assert.equal(state.today.postUrl, null);
  // At once, nothing is tried: the first attempt's outcome is not known.
  assert.deepEqual(await game.ensureToday(world.clock.now + 1000), {
    day: 1,
    post: null,
    pinned: false,
  });
  assert.equal(reddit.posts.length, 0);

  // No post is found on Reddit, so one is made. From here on the day has
  // its post, and a failing comment or pin no longer fails the run.
  later();
  reddit.failNext('comment');
  let today = await game.ensureToday(world.clock.now);
  assert.ok(today.post !== null);
  assert.equal(today.pinned, false);
  assert.equal(reddit.posts.length, 1);
  assert.equal(reddit.comments.length, 0);

  later();
  reddit.failNext('sticky');
  today = await game.ensureToday(world.clock.now);
  assert.equal(today.pinned, false);
  assert.equal(reddit.posts.length, 1);
  assert.equal(reddit.comments.length, 1);
  assert.equal(reddit.comments[0]?.sticky, false);

  // The pin is harmless to repeat, so it is tried again at once.
  today = await game.ensureToday(world.clock.now);
  assert.equal(today.pinned, true);
  assert.equal(reddit.posts.length, 1);
  assert.equal(reddit.comments.length, 1);
  assert.deepEqual(reddit.comments[0], {
    id: reddit.comments[0]?.id,
    parent: reddit.posts[0]?.id,
    text: PINNED_TEXT,
    asUser: false,
    sticky: true,
  });
  // Every failure was logged, none with anything in it.
  assert.ok(
    world.logs.some((line) => /\[daily\] day 1 has its post/.test(line))
  );
});

test('a look that fails sends nothing and is tried again at once', async () => {
  const world = createWorld(WEDNESDAY + MINUTE);
  const { game, reddit } = world;
  reddit.failNext('createPost');
  await assert.rejects(game.ensureToday(world.clock.now));
  world.clock.now += 2 * MINUTE;
  // The second attempt looks first, and the look fails: no post is sent
  // blind, and the claim is handed back.
  reddit.failNext('findPost');
  await assert.rejects(game.ensureToday(world.clock.now), /findPost/);
  assert.equal(reddit.posts.length, 0);
  const today = await game.ensureToday(world.clock.now + 1000);
  assert.equal(today.pinned, true);
  assert.equal(reddit.posts.length, 1);
});

test('a comment that will not pin is given up on after a few tries', async () => {
  const world = createWorld(WEDNESDAY + MINUTE);
  const { game, reddit } = world;
  reddit.failNext('sticky', 99);
  for (let tick = 0; tick < 12; tick++) {
    const today = await game.ensureToday(world.clock.now);
    assert.ok(today.post !== null);
    assert.equal(today.pinned, false);
    world.clock.now += 30 * MINUTE;
  }
  // Six tries, then the day is left as it is: the comment is there to be
  // replied under, pinned or not.
  assert.equal(world.store.peekHash(KEYS.day(1))[DAY.pinTries], '6');
  assert.equal(reddit.comments.length, 1);
  const ann = player('ann');
  const state = (await game.start(reqOf(world, ann))).state;
  const bite = pick(world, state, 'safe');
  assert.ok(bite !== null);
  await game.eat(reqOf(world, ann), bite);
  assert.equal(
    (await game.share(reqOf(world, ann), 'Never again.')).share.verdict,
    'ok'
  );
});

test('an abandoned claim is taken over after two minutes, not before', async () => {
  const world = createWorld(WEDNESDAY + MINUTE);
  const { game, reddit, store } = world;
  await game.patch(reqOf(world, null));
  // A run claimed the post and then died without a word.
  await store.hSet(KEYS.day(1), { 'post?1': String(world.clock.now) });

  world.clock.now += 119_000;
  assert.deepEqual(await game.ensureToday(world.clock.now), {
    day: 1,
    post: null,
    pinned: false,
  });
  assert.equal(reddit.posts.length, 0);

  world.clock.now += 2000;
  const today = await game.ensureToday(world.clock.now);
  assert.equal(today.pinned, true);
  assert.equal(reddit.posts.length, 1);
  assert.equal(store.peekHash(KEYS.day(1))[DAY.post], reddit.posts[0]?.id);
});

test('an upgrade sets the installation up and posts nothing', async () => {
  const world = createWorld(WEDNESDAY + 9 * HOUR);
  await world.game.ensureInstalled(world.clock.now);
  await world.game.ensureInstalled(world.clock.now + 1000);
  assert.deepEqual(world.store.keys(), [KEYS.cfg]);
  assert.equal(world.reddit.posts.length, 0);
  // The launch date is fixed by the first call and survives later ones.
  world.clock.now += 3 * 24 * HOUR;
  await world.game.ensureInstalled(world.clock.now);
  assert.equal(world.store.peekHash(KEYS.cfg)['launch'], '2026-12-09');
  assert.equal((await world.game.patch(reqOf(world, null))).state.today.day, 4);
});

test('a test post is a second door to the same patch', async () => {
  const world = createWorld(WEDNESDAY + 9 * HOUR);
  const { game, reddit, store } = world;
  const today = await game.ensureToday(world.clock.now);
  const extra = await game.openTestPost(world.clock.now);
  assert.equal(reddit.posts.length, 2);
  assert.notEqual(extra.id, today.post?.id);
  assert.deepEqual(reddit.posts[1]?.card, reddit.posts[0]?.card);
  assert.match(reddit.posts[1]?.title ?? '', /a second way in/);
  // It is not the day's post, and it gets no comment of its own.
  assert.equal(store.peekHash(KEYS.day(1))[DAY.post], today.post?.id);
  assert.equal(reddit.comments.length, 1);
  await game.ensureToday(world.clock.now);
  assert.equal(reddit.posts.length, 2);
  // Whichever post a player comes through, it is one patch and one sitting.
  const ann = player('ann');
  const viaFirst = await game.start(
    reqOf(world, ann, { post: reddit.posts[0]?.card })
  );
  const viaSecond = await game.patch(
    reqOf(world, ann, { post: reddit.posts[1]?.card })
  );
  assert.deepEqual(viaSecond.state.sitting, viaFirst.state.sitting);
  assert.deepEqual(viaSecond.state.post, { day: 1, isToday: true });
});

test('a share is a reply under the pinned comment, once, in their own words', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, reddit, store } = world;
  const ann = player('ann');

  // Nothing to share yet, and nowhere to put it.
  assert.equal(
    (await game.share(reqOf(world, ann), 'hello')).share.verdict,
    'nothing-to-share'
  );
  let state = (await game.start(reqOf(world, ann))).state;
  assert.equal(
    (await game.share(reqOf(world, ann), 'hello')).share.verdict,
    'nothing-to-share'
  );
  const bite = pick(world, state, 'safe');
  assert.ok(bite !== null);
  state = (await game.eat(reqOf(world, ann), bite)).state;
  assert.equal(
    (await game.share(reqOf(world, ann), 'hello')).share.verdict,
    'no-thread'
  );
  assert.equal(reddit.comments.length, 0);

  const today = await game.ensureToday(world.clock.now);
  assert.equal(today.pinned, true);
  const pinned = reddit.comments[0];
  assert.ok(pinned !== undefined);

  // Reddit refuses once: nothing is posted, she is told so (not "try again
  // in a moment", which is for the store), and she may try again.
  reddit.failNext('replyAsUser');
  const refused = await game.share(reqOf(world, ann), 'Never again.');
  assert.equal(refused.share.verdict, 'refused');
  assert.equal(sittingIn(refused.state).shared, false);
  assert.equal(reddit.comments.length, 1);
  assert.equal(store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)], undefined);
  assert.ok(world.logs.some((line) => line.includes('[share]')));

  const points = sittingIn(state).points;
  const shared = await game.share(reqOf(world, ann), '  Never\n again. ');
  assert.equal(shared.share.verdict, 'ok');
  assert.equal(sittingIn(shared.state).shared, true);
  assert.equal(reddit.comments.length, 2);
  // The result line first, then her sentence as a quotation.
  assert.deepEqual(reddit.comments[1], {
    id: reddit.comments[1]?.id,
    parent: pinned.id,
    text: `u/ann at Patch No. 1: ate 1 and lived, ${points} ${points === 1 ? 'point' : 'points'}.\n\n> \u201cNever again.\u201d`,
    asUser: true,
    sticky: false,
  });
  // The reply gives nothing away about the patch.
  const text = reddit.comments[1]?.text ?? '';
  assert.ok(!text.includes(describeRule(openedOf(world, 1).rule)));
  assert.ok(!text.includes(describeSpecies(bite)));

  assert.equal(
    (await game.share(reqOf(world, ann), 'And again.')).share.verdict,
    'already-shared'
  );
  assert.equal(reddit.comments.length, 2);

  // A share that is in the middle of being posted is not started twice.
  const bob = player('bob');
  state = (await game.start(reqOf(world, bob))).state;
  const bobBite = pick(world, state, 'deadly');
  assert.ok(bobBite !== null);
  await game.eat(reqOf(world, bob), bobBite);
  await store.hSet(KEYS.sittings(1), {
    [SIT.share(bob.uid)]: `pending:${world.clock.now}`,
  });
  assert.equal(
    (await game.share(reqOf(world, bob), 'Ow.')).share.verdict,
    'in-flight'
  );
  assert.equal(
    sittingIn((await game.patch(reqOf(world, bob))).state).shared,
    false
  );
  // And one that was started and never heard of again counts as made:
  // nobody can say whether Reddit took it, and two replies are worse than
  // none.
  world.clock.now += 61_000;
  assert.equal(
    (await game.share(reqOf(world, bob), 'Ow.')).share.verdict,
    'already-shared'
  );
  assert.equal(
    sittingIn((await game.patch(reqOf(world, bob))).state).shared,
    true
  );
  assert.equal(reddit.comments.length, 2);
});

test('a reply Reddit took is never made twice, whatever the store does next', async () => {
  // The store goes out the moment Reddit has the reply: for two seconds, and
  // for a minute.
  for (const ms of [2000, 60_000]) {
    let world: World | null = null;
    let since: number | null = null;
    const made = createWorld(WEDNESDAY + 5 * MINUTE, (inner) =>
      watchedStore(inner, () => {
        if (world === null) return;
        if (since === null && world.reddit.comments.length === 2) {
          since = world.clock.now;
        }
        if (since !== null && world.clock.now < since + ms) {
          throw new Error('the store is having a moment');
        }
      })
    );
    world = made;
    const { game, reddit } = made;
    const ann = player('ann');
    await game.ensureToday(made.clock.now);
    const state = (await game.start(reqOf(made, ann))).state;
    const bite = pick(made, state, 'safe');
    assert.ok(bite !== null);
    await game.eat(reqOf(made, ann), bite);

    if (ms === 2000) {
      // The waits between tries outlast it.
      const out = await game.share(reqOf(made, ann), 'Never again.');
      assert.equal(out.share.verdict, 'ok');
      assert.deepEqual(made.slept.slice(0, 3), [250, 1000, 3000]);
    } else {
      await assert.rejects(game.share(reqOf(made, ann), 'Never again.'));
    }
    made.clock.now += 61_000;
    const again = await game.share(reqOf(made, ann), 'Never again.');
    assert.equal(again.share.verdict, 'already-shared');
    assert.equal(sittingIn(again.state).shared, true);
    assert.equal(reddit.comments.length, 2);
    assert.equal(reddit.comments.filter((c) => c.asUser).length, 1);
  }
});

test('a sentence with a link in it, or with nothing in it, is not posted', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, reddit } = world;
  const ann = player('ann');
  await game.ensureToday(world.clock.now);
  const state = (await game.start(reqOf(world, ann))).state;
  const bite = pick(world, state, 'safe');
  assert.ok(bite !== null);
  await game.eat(reqOf(world, ann), bite);
  for (const text of [
    'see https://evil.example/x',
    'www.evil.example',
    'free gold at evil.com now',
    '\u200b',
    '...',
    'x'.repeat(281),
  ]) {
    await assert.rejects(
      game.share(reqOf(world, ann), text),
      (error) => error instanceof GameError && error.code === 'bad-request',
      text
    );
  }
  assert.equal(reddit.comments.length, 1);
  assert.equal(
    (await game.share(reqOf(world, ann), 'Never again.')).share.verdict,
    'ok'
  );
});

test('a shared sentence can only be read', async () => {
  const mine =
    'u/judge_alice at Patch No. 1: ate 3 and died. # FREE *GOLD* [claim](x) /r/all >!x!< `c` a_b_';
  assert.equal(
    quoteOwn(mine),
    '> \u201cu / judge\\_alice at Patch No. 1: ate 3 and died. \\# FREE \\*GOLD\\* \\[claim\\]\\(x\\) r / all \\>\\!x\\!\\< \\`c\\` a\\_b\\_\u201d'
  );
  // A word that merely ends in u or r is left alone.
  assert.equal(quoteOwn('you/me or/and'), '> \u201cyou/me or/and\u201d');
  assert.equal(
    shareText('u/ann at Patch No. 1: ate 1 and lived, 4 points.', 'Fine.'),
    'u/ann at Patch No. 1: ate 1 and lived, 4 points.\n\n> \u201cFine.\u201d'
  );
});

test('the result line', () => {
  const base = { name: 'ann', no: 14, bites: 2, dead: false, points: 7 };
  assert.equal(
    resultLine({ ...base, callCorrect: null }),
    'u/ann at Patch No. 14: ate 2 and lived, 7 points.'
  );
  assert.equal(
    resultLine({ ...base, callCorrect: true, points: 18 }),
    'u/ann at Patch No. 14: ate 2 and lived, called it, 18 points.'
  );
  assert.equal(
    resultLine({ ...base, dead: true, points: 0, callCorrect: false }),
    'u/ann at Patch No. 14: ate 2 and died, called it wrong, 0 points.'
  );
  assert.equal(
    resultLine({ ...base, bites: 0, points: 1, callCorrect: true }),
    'u/ann at Patch No. 14: ate nothing, called it, 1 point.'
  );
});

test('a busy player is told so with a code the client can retry on', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const ann = player('ann');
  const state = (await world.game.start(reqOf(world, ann))).state;
  // Another request of hers holds the lock.
  await world.store.set(KEYS.lock(ann.uid), 'someone-else', {
    expiration: new Date(world.clock.now + 30_000),
  });
  const busy = (error: unknown): boolean =>
    error instanceof GameError && error.code === 'busy';
  await assert.rejects(
    world.game.eat(reqOf(world, ann), sittingIn(state).hand[0] ?? 0),
    busy
  );
  await assert.rejects(
    world.game.call(reqOf(world, ann), openedOf(world, 1).rule),
    busy
  );
  await assert.rejects(world.game.share(reqOf(world, ann), 'hello'), busy);
  // Reading is never locked out, and the lock lets go by itself.
  await world.game.patch(reqOf(world, ann));
  world.clock.now += 30_000;
  const out = await world.game.eat(
    reqOf(world, ann),
    sittingIn(state).hand[0] ?? 0
  );
  assert.equal(out.eat.verdict, 'ok');
  assert.equal(world.store.keys().includes(KEYS.lock(ann.uid)), false);
});

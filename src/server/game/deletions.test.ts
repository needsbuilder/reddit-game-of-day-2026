// The delete triggers, through the fake: a deleted daily post, pinned
// comment or share reply is forgotten, the next tick makes again what today
// needs, and a delivery that comes twice or late changes nothing.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, KEYS, SIT } from './keys.ts';
import { SHARE_GONE } from './records.ts';
import {
  DAY_MS,
  MINUTE,
  WEDNESDAY,
  createWorld,
  pick,
  player,
  reqOf,
  sittingIn,
} from './testkit.ts';
import type { World } from './testkit.ts';

// Today's post and pinned comment, as the store has them.
const todayOn = (world: World, day = 1) => {
  const meta = world.store.peekHash(KEYS.day(day));
  return { post: meta[DAY.post], comment: meta[DAY.comment], meta };
};

// The fields of day:{d} that a post or its comment leaves.
const POSTED = /^(post|url|comment|pinned|pin\?|post\?\d+|comment\?\d+)$/;

test('a deleted pinned comment is forgotten and the next tick pins a new one', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, reddit } = world;
  const ann = player('ann');
  await game.ensureToday(world.clock.now);
  const before = todayOn(world);
  assert.ok(before.post !== undefined && before.comment !== undefined);
  const state = (await game.start(reqOf(world, ann))).state;
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  await game.eat(reqOf(world, ann), safe);

  const deleted = {
    commentId: before.comment,
    parentId: before.post,
    authorId: null,
  };
  assert.equal(
    await game.commentDeleted(world.clock.now, deleted),
    'todays-comment'
  );
  const after = todayOn(world);
  assert.equal(after.post, before.post);
  for (const field of ['comment', 'pinned', 'pin?', 'comment?1']) {
    assert.equal(after.meta[field], undefined, field);
  }
  // Nowhere to share until the tick: the trigger itself posts nothing.
  assert.equal(reddit.comments.length, 1);
  assert.equal(
    sittingIn((await game.patch(reqOf(world, ann))).state).canShare,
    false
  );
  assert.equal(
    (await game.share(reqOf(world, ann))).share.verdict,
    'no-thread'
  );

  world.clock.now += 30 * MINUTE;
  const today = await game.ensureToday(world.clock.now);
  assert.equal(today.pinned, true);
  const fresh = todayOn(world).comment;
  assert.ok(fresh !== undefined && fresh !== before.comment);
  assert.equal(reddit.comments.find((c) => c.id === fresh)?.sticky, true);
  assert.equal(
    sittingIn((await game.patch(reqOf(world, ann))).state).canShare,
    true
  );

  // The same delivery again, late: the new comment stays.
  assert.equal(await game.commentDeleted(world.clock.now, deleted), 'ignored');
  assert.equal(todayOn(world).comment, fresh);
});

test("a past day's pinned comment is only forgotten", async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, reddit } = world;
  await game.ensureToday(world.clock.now);
  const dayOne = todayOn(world);
  world.clock.now += DAY_MS;
  await game.ensureToday(world.clock.now);
  const made = reddit.comments.length;
  assert.ok(dayOne.comment !== undefined && dayOne.post !== undefined);
  assert.equal(
    await game.commentDeleted(world.clock.now, {
      commentId: dayOne.comment,
      parentId: dayOne.post,
      authorId: null,
    }),
    'past-comment'
  );
  assert.equal(todayOn(world, 1).comment, undefined);
  assert.equal(todayOn(world, 1).post, dayOne.post);
  await game.ensureToday(world.clock.now + 30 * MINUTE);
  assert.equal(reddit.comments.length, made);
  assert.equal(todayOn(world, 1).comment, undefined);
});

test("a player's deleted share reply leaves the share spent and its id gone", async () => {
  for (const withAuthor of [true, false]) {
    const world = createWorld(WEDNESDAY + 5 * MINUTE);
    const { game, store } = world;
    const ann = player('ann');
    await game.ensureToday(world.clock.now);
    const state = (await game.start(reqOf(world, ann))).state;
    const safe = pick(world, state, 'safe');
    assert.ok(safe !== null);
    await game.eat(reqOf(world, ann), safe);
    assert.equal((await game.share(reqOf(world, ann))).share.verdict, 'ok');
    const reply = store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)];
    const pinned = todayOn(world).comment;
    assert.ok(reply !== undefined && pinned !== undefined);
    assert.ok(reply.startsWith('t1_'));

    const deleted = {
      commentId: reply,
      parentId: pinned,
      authorId: withAuthor ? ann.uid : null,
    };
    for (let delivery = 1; delivery <= 2; delivery++) {
      assert.equal(
        await game.commentDeleted(world.clock.now, deleted),
        delivery === 1 ? 'share-reply' : 'ignored'
      );
    }
    assert.equal(
      store.peekHash(KEYS.sittings(1))[SIT.share(ann.uid)],
      SHARE_GONE
    );
    assert.ok(!JSON.stringify(store.dump()).includes(reply));
    const after = await game.share(reqOf(world, ann));
    assert.equal(after.share.verdict, 'already-shared');
    assert.equal(sittingIn(after.state).shared, true);
    assert.equal(sittingIn(after.state).canShare, false);
  }
});

test("today's deleted post is forgotten, and the tick, not the trigger, makes another", async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, reddit } = world;
  await game.ensureToday(world.clock.now);
  const before = todayOn(world);
  assert.ok(before.post !== undefined);
  // Moments later: the claims on posting are still fresh.
  world.clock.now += MINUTE;
  for (let delivery = 1; delivery <= 2; delivery++) {
    assert.equal(
      await game.postDeleted(world.clock.now, before.post),
      delivery === 1 ? 'todays-post' : 'ignored'
    );
  }
  const after = todayOn(world);
  assert.deepEqual(
    Object.keys(after.meta).filter((field) => POSTED.test(field)),
    []
  );
  assert.equal(reddit.posts.length, 1);
  const state = (await game.patch(reqOf(world, null))).state;
  assert.equal(state.today.postUrl, null);
  // The comment's delete, arriving after the post's, finds nothing to do.
  assert.ok(before.comment !== undefined);
  assert.equal(
    await game.commentDeleted(world.clock.now, {
      commentId: before.comment,
      parentId: before.post,
      authorId: null,
    }),
    'ignored'
  );

  const today = await game.ensureToday(world.clock.now);
  assert.equal(reddit.posts.length, 2);
  assert.equal(today.pinned, true);
  const fresh = todayOn(world);
  assert.ok(fresh.post !== undefined && fresh.post !== before.post);
  assert.equal(
    reddit.comments.find((c) => c.id === fresh.comment)?.parent,
    fresh.post
  );
  // A late delivery of the old post's delete leaves the new one alone.
  assert.equal(await game.postDeleted(world.clock.now, before.post), 'ignored');
  assert.equal(todayOn(world).post, fresh.post);
});

test("a past day's deleted post is forgotten and nothing is made", async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, reddit } = world;
  await game.ensureToday(world.clock.now);
  const dayOne = todayOn(world);
  assert.ok(dayOne.post !== undefined);
  world.clock.now += DAY_MS;
  await game.ensureToday(world.clock.now);
  assert.equal(
    await game.postDeleted(world.clock.now, dayOne.post),
    'past-post'
  );
  assert.deepEqual(
    Object.keys(todayOn(world, 1).meta).filter((f) => POSTED.test(f)),
    []
  );
  await game.ensureToday(world.clock.now + 30 * MINUTE);
  assert.equal(reddit.posts.length, 2);
  assert.ok(todayOn(world, 2).post !== undefined);
});

test('a delete of anything else changes nothing', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, store } = world;
  // Before the installation exists there is nothing to forget.
  assert.equal(await game.postDeleted(world.clock.now, 't3_x'), 'ignored');
  assert.deepEqual(store.keys(), []);

  await game.ensureToday(world.clock.now);
  const ann = player('ann');
  const state = (await game.start(reqOf(world, ann))).state;
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  await game.eat(reqOf(world, ann), safe);
  await game.share(reqOf(world, ann));
  const test = await game.openTestPost(world.clock.now);
  const dump = JSON.stringify(store.dump());
  const pinned = todayOn(world).comment ?? '';
  const others = [
    // A test post, a stranger's post, a comment of hers elsewhere, a
    // stranger's reply under the pinned comment.
    () => game.postDeleted(world.clock.now, test.id),
    () => game.postDeleted(world.clock.now, 't3_stranger'),
    () =>
      game.commentDeleted(world.clock.now, {
        commentId: 't1_elsewhere',
        parentId: 't3_stranger',
        authorId: ann.uid,
      }),
    () =>
      game.commentDeleted(world.clock.now, {
        commentId: 't1_stranger',
        parentId: pinned,
        authorId: 't2_stranger',
      }),
    () =>
      game.commentDeleted(world.clock.now, {
        commentId: 't1_stranger',
        parentId: pinned,
        authorId: null,
      }),
  ];
  for (const other of others) assert.equal(await other(), 'ignored');
  assert.equal(JSON.stringify(store.dump()), dump);
});

// The server's answers to the review of bbb31d6, outside sharing
// (sharing.test.ts): moderators' removals are not undone by a robot, a late
// duplicate delete cannot clear a replacement, actions from a stale page do
// nothing, a player can take their name out of the Log, and only foraging
// renews what a player keeps.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DAY,
  FORAGER,
  KEYS,
  LOG,
  NAMES,
  SIT,
  USER_TTL_SECONDS,
} from './keys.ts';
import { parseHonourNames, parseJson } from './records.ts';
import { parseLogEntry } from '../../shared/log.ts';
import { theoryRules } from '../engine/index.ts';
import {
  DAY_MS,
  MINUTE,
  WEDNESDAY,
  createWorld,
  gameOver,
  gated,
  grindTo,
  pick,
  player,
  reqOf,
  rowsOf,
  sittingIn,
} from './testkit.ts';
import type { World } from './testkit.ts';

const todayOn = (world: World, day = 1) => world.store.peekHash(KEYS.day(day));

// --- removals by moderators ----------------------------------------------------

test("a moderator's removal of today's post is not undone by the tick, only by the menu", async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, reddit } = world;
  await game.ensureToday(world.clock.now);
  const first = todayOn(world)[DAY.post];
  assert.ok(first !== undefined);

  const done = await game.postDeleted(world.clock.now, {
    postId: first,
    byModerator: true,
  });
  assert.equal(done, 'todays-post');
  assert.equal(todayOn(world)[DAY.post], undefined);
  assert.equal(todayOn(world)[DAY.postHeld], '1');

  for (let tick = 0; tick < 4; tick++) {
    world.clock.now += 30 * MINUTE;
    const today = await game.ensureToday(world.clock.now);
    assert.equal(today.post, null);
    assert.equal(today.held, true);
  }
  assert.equal(reddit.posts.length, 1);
  // The game itself goes on: the patch is still there to play.
  const ann = player('ann');
  assert.ok(sittingIn((await game.start(reqOf(world, ann))).state));

  const remade = await game.ensureToday(world.clock.now, 'menu');
  assert.equal(remade.held, false);
  assert.equal(remade.remade, 'post');
  assert.ok(remade.post !== null && remade.post.id !== first);
  assert.equal(remade.pinned, true);
  assert.equal(reddit.posts.length, 2);
  assert.equal(todayOn(world)[DAY.postHeld], undefined);
  // Tapped again just to go to the post: nothing was held, nothing made.
  const again = await game.ensureToday(world.clock.now, 'menu');
  assert.equal(again.remade, null);
  assert.equal(reddit.posts.length, 2);
});

test("a moderator's removal of the pinned comment holds it; the author's own deletion does not", async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, reddit } = world;
  await game.ensureToday(world.clock.now);
  const post = todayOn(world)[DAY.post];
  const comment = todayOn(world)[DAY.comment];
  assert.ok(post !== undefined && comment !== undefined);

  assert.equal(
    await game.commentDeleted(world.clock.now, {
      commentId: comment,
      parentId: post,
      authorId: null,
      byModerator: true,
    }),
    'todays-comment'
  );
  world.clock.now += 30 * MINUTE;
  const held = await game.ensureToday(world.clock.now);
  assert.equal(held.held, true);
  assert.equal(held.pinned, false);
  assert.equal(held.post?.id, post);
  assert.equal(reddit.comments.length, 1);

  const remade = await game.ensureToday(world.clock.now, 'menu');
  assert.equal(remade.pinned, true);
  assert.equal(remade.remade, 'comment');
  const second = todayOn(world)[DAY.comment];
  assert.ok(second !== undefined && second !== comment);

  // The app (the author) deleting its own: made again by the next tick.
  assert.equal(
    await game.commentDeleted(world.clock.now, {
      commentId: second,
      parentId: post,
      authorId: null,
      byModerator: false,
    }),
    'todays-comment'
  );
  world.clock.now += 30 * MINUTE;
  const again = await game.ensureToday(world.clock.now);
  assert.equal(again.held, false);
  assert.equal(again.pinned, true);
});

test('a late duplicate delete delivery cannot clear the replacement post', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { reddit } = world;
  await world.game.ensureToday(world.clock.now);
  const first = todayOn(world)[DAY.post];
  assert.ok(first !== undefined);

  const gate = gated(world.store);
  const slow = gameOver(world, gate.store);
  // The first delivery has read the day and decided to delete: it stops
  // just before its commit.
  const held = gate.hold((op, key) => op === 'atomic' && key === KEYS.day(1));
  const late = slow.postDeleted(world.clock.now, first);
  await held.arrived;

  // The duplicate delivery goes all the way, and the tick makes a new post.
  assert.equal(
    await world.game.postDeleted(world.clock.now, first),
    'todays-post'
  );
  world.clock.now += 30 * MINUTE;
  const today = await world.game.ensureToday(world.clock.now);
  const second = today.post?.id;
  assert.ok(second !== undefined && second !== first);

  held.release();
  assert.equal(await late, 'ignored');
  assert.equal(todayOn(world)[DAY.post], second);
  assert.ok(todayOn(world)[DAY.comment] !== undefined);
  world.clock.now += 30 * MINUTE;
  await world.game.ensureToday(world.clock.now);
  assert.equal(reddit.posts.length, 2);
});

test('a late duplicate delete delivery cannot clear the replacement pinned comment', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { reddit } = world;
  await world.game.ensureToday(world.clock.now);
  const post = todayOn(world)[DAY.post];
  const first = todayOn(world)[DAY.comment];
  assert.ok(post !== undefined && first !== undefined);
  const deleted = { commentId: first, parentId: post, authorId: null };

  const gate = gated(world.store);
  const slow = gameOver(world, gate.store);
  const held = gate.hold((op, key) => op === 'atomic' && key === KEYS.day(1));
  const late = slow.commentDeleted(world.clock.now, deleted);
  await held.arrived;
  assert.equal(
    await world.game.commentDeleted(world.clock.now, deleted),
    'todays-comment'
  );
  world.clock.now += 30 * MINUTE;
  assert.equal((await world.game.ensureToday(world.clock.now)).pinned, true);
  const second = todayOn(world)[DAY.comment];
  assert.ok(second !== undefined && second !== first);

  held.release();
  assert.equal(await late, 'ignored');
  assert.equal(todayOn(world)[DAY.comment], second);
  assert.equal(todayOn(world)[DAY.pinned], '1');
  assert.equal(reddit.comments.length, 2);
});

// --- stale pages -----------------------------------------------------------------

test('an eat or a call from a page of another day or flush writes nothing', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game } = world;
  await game.ensureToday(world.clock.now);
  const ann = player('ann');
  const state = (await game.start(reqOf(world, ann))).state;
  const sitting = sittingIn(state);
  const species = sitting.hand[0];
  assert.ok(species !== undefined);
  const rows = rowsOf(world, 1).length;

  for (const move of [
    { species, day: 2, flush: sitting.flush },
    { species, day: 1, flush: sitting.flush + 1 },
  ]) {
    const out = await game.eat(reqOf(world, ann), move);
    assert.equal(out.eat.verdict, 'stale');
    assert.equal(sittingIn(out.state).bites.length, 0);
  }
  const rule = theoryRules(sitting.tier)[0];
  assert.ok(rule !== undefined);
  const call = await game.call(reqOf(world, ann), { rule, day: 2, flush: 1 });
  assert.equal(call.call.verdict, 'stale');
  assert.equal(rowsOf(world, 1).length, rows);

  // Yesterday's page, after midnight.
  world.clock.now += DAY_MS;
  const late = await game.eat(reqOf(world, ann), {
    species,
    day: 1,
    flush: sitting.flush,
  });
  assert.equal(late.eat.verdict, 'stale');
  assert.equal(late.state.today.day, 2);
  assert.equal(rowsOf(world, 1, 1).length, rows);
});

test("a guest's eat for another day or a flush that is not the practice plate's is stale", async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game } = world;
  const start = (await game.start(reqOf(world, null))).state;
  const guest = start.guest;
  const species = sittingIn(start).hand[0];
  assert.ok(guest !== null && species !== undefined);
  for (const move of [
    { species, day: 2, flush: 1 },
    { species, day: 1, flush: 2 },
  ]) {
    const out = await game.eat(reqOf(world, null, { guest }), move);
    assert.equal(out.eat.verdict, 'stale');
  }
  const ok = await game.eat(reqOf(world, null, { guest }), {
    species,
    day: 1,
    flush: 1,
  });
  assert.equal(ok.eat.verdict, 'ok');
});

// --- taking a name out ---------------------------------------------------------------

test("'Take my name out of the Log': rows, face and honours read a forager; numbers stay", async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, store } = world;
  await game.ensureToday(world.clock.now);
  await grindTo(world, 1, 2);
  const ann = player('ann');
  const bob = player('bob');
  const annState = (await game.start(reqOf(world, ann))).state;
  await game.start(reqOf(world, bob));
  // Ann eats until the flush cracks or her hand runs out; her honours (if
  // any) are hers.
  let state = annState;
  for (let i = 0; i < 3; i++) {
    const next = pick(world, state, 'safe') ?? pick(world, state, 'deadly');
    if (next === null) break;
    const out = await game.eat(reqOf(world, ann), next);
    state = out.state;
    if (sittingIn(state).dead || state.flush.flush > 1) break;
  }
  const points = state.streak?.points;
  const before = rowsOf(world, 1).filter((r) => r.who.uid === ann.uid);
  assert.ok(before.length > 0);

  const out = await game.forget(reqOf(world, ann));
  assert.ok(out.forgot >= before.length);
  for (const row of rowsOf(world, 1)) {
    if (row.who.uid === ann.uid) assert.equal(row.who.name, FORAGER);
  }
  const face = parseJson(store.peekHash(KEYS.names(1))[NAMES.forager(ann.uid)]);
  assert.deepEqual(face, { name: FORAGER, avatar: null });
  for (const [field, text] of Object.entries(store.peekHash(KEYS.names(1)))) {
    if (!field.startsWith('h:')) continue;
    const won = parseHonourNames(text);
    assert.notEqual(won.canary?.uid, ann.uid);
    assert.notEqual(won.calledIt?.uid, ann.uid);
  }
  assert.ok(!JSON.stringify(out.state.flush).includes('"ann"'));
  assert.ok(!JSON.stringify(out.state.board).includes('"ann"'));
  assert.ok(!JSON.stringify(out.state.pages).includes('"ann"'));
  assert.equal(out.state.faces[ann.uid], undefined);
  assert.equal(out.state.streak?.points, points);

  // Anything more she does today is signed a forager too; a second forget
  // changes nothing.
  const again = await game.forget(reqOf(world, ann));
  assert.equal(again.forgot, 0);
  // Bob's rows keep his name.
  const bobState = (await game.patch(reqOf(world, bob))).state;
  const bobBite = pick(world, bobState, 'safe');
  if (bobBite !== null && sittingIn(bobState).flush === 1) {
    await game.eat(reqOf(world, bob), bobBite);
    const bobRow = rowsOf(world, 1).find((r) => r.who.uid === bob.uid);
    assert.equal(bobRow?.who.name, 'bob');
  }
});

test('forgetting reaches back over every day kept, and a guest has nothing to forget', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, store } = world;
  const ann = player('ann');
  for (let day = 1; day <= 3; day++) {
    const state = (await game.start(reqOf(world, ann))).state;
    const safe = pick(world, state, 'safe');
    assert.ok(safe !== null);
    await game.eat(reqOf(world, ann), safe);
    world.clock.now += DAY_MS;
  }
  const out = await game.forget(reqOf(world, ann));
  assert.equal(out.forgot, 3);
  for (let day = 1; day <= 3; day++) {
    for (const key of store.keys().filter((k) => k.startsWith(`log:${day}:`))) {
      for (const [field, text] of Object.entries(store.peekHash(key))) {
        if (field === LOG.counter) continue;
        const row = parseLogEntry(parseJson(text));
        if (row?.who.uid === ann.uid) assert.equal(row.who.name, FORAGER);
      }
    }
  }
  assert.equal((await game.forget(reqOf(world, null))).forgot, 0);
});

// --- expiries --------------------------------------------------------------------------

test('reading never renews what a player keeps; foraging does', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, store } = world;
  const ann = player('ann');
  const state = (await game.start(reqOf(world, ann))).state;
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  await game.eat(reqOf(world, ann), safe);
  const full = USER_TTL_SECONDS;
  assert.ok((store.ttl(KEYS.user(ann.uid)) ?? 0) > full - 60);

  // Only reads, day after day.
  for (let day = 2; day <= 20; day++) {
    world.clock.now += DAY_MS;
    await game.patch(reqOf(world, ann));
    await game.lifelist(reqOf(world, ann));
  }
  const left = store.ttl(KEYS.user(ann.uid)) ?? 0;
  assert.ok(left < full - 18 * 86_400, `${left} seconds left`);
  assert.ok((store.ttl(KEYS.life(ann.uid)) ?? 0) < full - 18 * 86_400);

  // Day 32: gone, though she kept looking.
  for (let day = 21; day <= 32; day++) {
    world.clock.now += DAY_MS;
    await game.patch(reqOf(world, ann));
  }
  assert.equal(store.ttl(KEYS.user(ann.uid)), null);
  assert.equal(store.ttl(KEYS.life(ann.uid)), null);
  assert.ok(!store.keys().includes(KEYS.user(ann.uid)));

  // Sitting down again is foraging.
  const back = (await game.start(reqOf(world, ann))).state;
  const bite = pick(world, back, 'safe');
  assert.ok(bite !== null);
  await game.eat(reqOf(world, ann), bite);
  assert.ok((store.ttl(KEYS.user(ann.uid)) ?? 0) > full - 60);
  assert.ok(
    store.peekHash(KEYS.sittings(32))[SIT.sitting(ann.uid)] !== undefined
  );
});

// --- a commit whose answer is lost -------------------------------------------------------

test('a Log commit that lands and then loses its answer counts as written, once', async () => {
  let loseNext = false;
  const world = createWorld(WEDNESDAY + 5 * MINUTE, (store) => ({
    ...store,
    atomic: async (keys, plan) => {
      const outcome = await store.atomic(keys, plan);
      if (loseNext && outcome === 'applied' && keys[0] === KEYS.log(1, 1)) {
        loseNext = false;
        throw new Error('DEADLINE_EXCEEDED (exec)');
      }
      return outcome;
    },
  }));
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  const state = (await world.game.start(reqOf(world, ann))).state;
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  const before = rowsOf(world, 1).length;
  loseNext = true;
  const out = await world.game.eat(reqOf(world, ann), safe);
  assert.equal(out.eat.verdict, 'ok');
  assert.equal(rowsOf(world, 1).length, before + 1);
  assert.equal(sittingIn(out.state).bites.length, 1);
});

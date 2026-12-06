// The server's answers to the review of the share, forget and privacy fixes:
// a burst of bites on one flush all land, a moderator's unpin is respected,
// a held share never reads as shared, a forgotten forager's account id never
// reaches anyone else, an unsure note never outlives its two days, a closing
// flush never writes a forgotten name back, and sitting down keeps the
// record alive as long as the life list.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { PatchState } from '../../shared/api.ts';
import { guessStatus, theoryRules } from '../engine/index.ts';
import type { ViewerId } from '../reddit.ts';
import type { Store } from '../store.ts';
import { GameError } from './errors.ts';
import {
  FORAGER,
  KEYS,
  NAMES,
  PLACEHOLDER,
  UNSURE_TTL_SECONDS,
} from './keys.ts';
import { parseHonourNames, parseUnsureShare } from './records.ts';
import { resultLine } from './state.ts';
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
  sittingIn,
} from './testkit.ts';
import type { World } from './testkit.ts';

// A world at Wednesday's first minutes, today's post and pinned comment up,
// and each named player sat down with one safe bite eaten.
const ready = async (...names: string[]): Promise<World> => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  await world.game.ensureToday(world.clock.now);
  for (const name of names) await forage(world, player(name));
  return world;
};

const forage = async (world: World, who: ViewerId): Promise<void> => {
  const state = (await world.game.start(reqOf(world, who))).state;
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  await world.game.eat(reqOf(world, who), safe);
};

const sittingFor = async (world: World, who: ViewerId) =>
  sittingIn((await world.game.patch(reqOf(world, who))).state);

// A store whose transactions on a flush's Log always lose to somebody else's
// write while `busy.on` holds.
const stampeded =
  (busy: { on: boolean }) =>
  (store: Store): Store => ({
    ...store,
    atomic: async (keys, plan) =>
      busy.on && (keys[0] ?? '').startsWith('log:')
        ? 'conflict'
        : store.atomic(keys, plan),
  });

const isBusy = (error: unknown): boolean =>
  error instanceof GameError && error.code === 'busy';

// --- a burst of bites -------------------------------------------------------------

test('twenty players eating at the same moment all land, none twice', async () => {
  const world = createWorld(MONDAY + 13 * HOUR);
  const { game } = world;
  await game.ensureToday(world.clock.now);
  const players = Array.from({ length: 20 }, (_, i) => player(`p${i}`));
  const bites = new Map<string, number>();
  for (const who of players) {
    const state = (await game.start(reqOf(world, who))).state;
    const species = pick(world, state, 'safe') ?? pick(world, state, 'deadly');
    assert.ok(species !== null);
    bites.set(who.uid, species);
  }
  const flush = sittingIn(
    (await game.patch(reqOf(world, players[0] ?? null))).state
  ).flush;
  const before = rowsOf(world, flush).length;

  const answers = await Promise.allSettled(
    players.map((who) => game.eat(reqOf(world, who), bites.get(who.uid) ?? 0))
  );
  for (const answer of answers) {
    assert.equal(answer.status, 'fulfilled');
    if (answer.status === 'fulfilled') {
      assert.equal(answer.value.eat.verdict, 'ok');
    }
  }
  const rows = rowsOf(world, flush);
  assert.equal(rows.length, before + players.length);
  for (const who of players) {
    const mine = rows.filter((row) => row.who.uid === who.uid);
    assert.equal(mine.length, 1, `${who.name} has one row`);
    const row = mine[0];
    assert.ok(row !== undefined && row.kind === 'eat');
    assert.equal(row.species, bites.get(who.uid));
  }
  // Every seq once.
  assert.equal(new Set(rows.map((row) => row.seq)).size, rows.length);
});

test('a Log that never holds still: the bite is busy after about five seconds of short waits', async () => {
  const busy = { on: false };
  const world = createWorld(WEDNESDAY + 5 * MINUTE, stampeded(busy));
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  const state = (await world.game.start(reqOf(world, ann))).state;
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  busy.on = true;
  const before = world.slept.length;
  await assert.rejects(world.game.eat(reqOf(world, ann), safe), isBusy);
  const waits = world.slept.slice(before);
  assert.ok(waits.length > 20, `${waits.length} waits`);
  for (const ms of waits) assert.ok(ms >= 5 && ms < 50, `waited ${ms} ms`);
  // The waits of one write add up to about five seconds (the old-timers'
  // drip, which runs first, gives up the same way, and is only logged).
  const total = waits.reduce((sum, ms) => sum + ms, 0);
  assert.ok(total >= 5_000 && total < 2 * 5_050, `${total} ms in all`);
  assert.equal(
    rowsOf(world, 1).filter((row) => row.who.uid === ann.uid).length,
    0
  );
});

test('forget on a Log that never holds still is busy, not a fault', async () => {
  const busy = { on: false };
  const world = createWorld(WEDNESDAY + 5 * MINUTE, stampeded(busy));
  await world.game.ensureToday(world.clock.now);
  const ann = player('ann');
  await forage(world, ann);
  busy.on = true;
  await assert.rejects(world.game.forget(reqOf(world, ann)), isBusy);
  busy.on = false;
  assert.ok((await world.game.forget(reqOf(world, ann))).forgot > 0);
});

// --- a held share -----------------------------------------------------------------

test('a share Reddit refused is held as in flight, never told as shared, until the tick settles it', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  world.reddit.failNext('replyAsUser');
  const out = await world.game.share(reqOf(world, ann));
  assert.equal(out.share.verdict, 'in-flight');
  for (const wait of [0, 2 * MINUTE, 10 * MINUTE]) {
    world.clock.now += wait;
    const sitting = await sittingFor(world, ann);
    assert.equal(sitting.shared, false, `${wait} ms on`);
    assert.equal(sitting.sharePending, true);
    assert.equal(sitting.canShare, false);
    assert.equal(
      (await world.game.share(reqOf(world, ann))).share.verdict,
      'in-flight'
    );
  }
  assert.equal(world.reddit.comments.filter((c) => c.asUser).length, 0);
  // The tick finds no reply and gives the share back.
  world.clock.now += 30 * MINUTE;
  await world.game.ensureToday(world.clock.now);
  const after = await sittingFor(world, ann);
  assert.equal(after.sharePending, false);
  assert.equal(after.shared, false);
  assert.equal(after.canShare, true);
});

// --- a forgotten forager's account id ---------------------------------------------

// Every uid a state shows, wherever it shows one.
const uidsIn = (state: PatchState): string[] => {
  const uids: string[] = [];
  for (const flush of [state.flush, state.practice]) {
    if (flush === null) continue;
    for (const line of [...flush.seeds, ...flush.log]) uids.push(line.who.uid);
  }
  for (const row of state.board) uids.push(row.uid);
  for (const page of state.pages) {
    const { canary, calledIt } = page.honours;
    for (const who of [canary?.who, calledIt?.who]) {
      if (who !== null && who !== undefined) uids.push(who.uid);
    }
  }
  uids.push(...Object.keys(state.faces));
  return uids;
};

test("a forgotten forager's account id reaches nobody but them", async () => {
  const world = await ready('ann', 'bob');
  const { game } = world;
  const ann = player('ann');
  const bob = player('bob');
  // Ann's second bite, so that she has rows to group.
  const second = pick(
    world,
    (await game.patch(reqOf(world, ann))).state,
    'safe'
  );
  if (second !== null) await game.eat(reqOf(world, ann), second);
  await game.forget(reqOf(world, ann));

  for (const viewer of [bob, null]) {
    const state = (await game.patch(reqOf(world, viewer))).state;
    assert.ok(!JSON.stringify(state).includes(ann.uid), 'her id is sent');
    const hers = [...state.flush.log].filter(
      (line) => line.who.name === FORAGER
    );
    assert.ok(hers.length > 0);
    const handles = new Set(hers.map((line) => line.who.uid));
    // One handle for all her rows of the day, and on the board as well.
    assert.equal(handles.size, 1);
    const [handle] = [...handles];
    assert.ok(handle !== undefined && handle.startsWith('forager-'));
    assert.ok(!handle.startsWith('t2_'));
    assert.ok(state.board.some((row) => row.uid === handle));
    assert.equal(state.faces[handle], undefined);
    // Bob is still himself.
    assert.ok(state.flush.log.some((line) => line.who.uid === bob.uid));
  }

  // Ann still knows her own rows.
  const own = (await game.patch(reqOf(world, ann))).state;
  assert.ok(own.viewer.kind === 'player' && own.viewer.uid === ann.uid);
  assert.ok(own.flush.log.some((line) => line.who.uid === ann.uid));
  assert.ok(own.board.some((row) => row.uid === ann.uid));

  // Another day, another handle: nothing ties the days together.
  const bobsHandle = uidsIn((await game.patch(reqOf(world, bob))).state).find(
    (uid) => uid.startsWith('forager-')
  );
  world.clock.now += DAY_MS;
  await game.ensureToday(world.clock.now);
  await forage(world, ann);
  await forage(world, bob);
  await game.forget(reqOf(world, ann));
  const later = uidsIn((await game.patch(reqOf(world, bob))).state);
  assert.ok(!later.includes(ann.uid));
  const laterHandle = later.find((uid) => uid.startsWith('forager-'));
  assert.ok(laterHandle !== undefined && laterHandle !== bobsHandle);
  // Yesterday's pages, as an old post shows them, name her no better.
  const old = await game.guideDay(reqOf(world, bob), 1);
  assert.ok(!JSON.stringify(old.guide).includes(ann.uid));
});

test("the line that rules a guess out never carries a forgotten forager's id", async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game } = world;
  await game.ensureToday(world.clock.now);
  const ann = player('ann');
  const bob = player('bob');
  // Ann dies first: her death rules theories out.
  const annState = (await game.start(reqOf(world, ann))).state;
  const deadly = pick(world, annState, 'deadly');
  assert.ok(deadly !== null);
  await game.eat(reqOf(world, ann), deadly);
  await game.forget(reqOf(world, ann));
  await forage(world, bob);
  const fold = foldOf(world, 1);
  let hers = 0;
  for (const rule of theoryRules(fold.tier)) {
    if (guessStatus(fold, rule) !== 'ruled-out') continue;
    const out = await game.call(reqOf(world, bob), { rule, day: 1, flush: 1 });
    assert.equal(out.call.verdict, 'ruled-out');
    assert.ok(!JSON.stringify(out.call).includes(ann.uid));
    if (out.call.verdict === 'ruled-out' && out.call.by?.who.name === FORAGER) {
      hers += 1;
      assert.ok(out.call.by.who.uid.startsWith('forager-'));
    }
  }
  assert.ok(hers > 0, 'no guess was ruled out by her death');
});

// --- unsure notes ------------------------------------------------------------------

test('no unsure note outlives two days, even while others keep the hash alive', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  // Ann's answer is lost and her thread can never be read again.
  world.reddit.acceptThenFail('replyAsUser');
  world.reddit.failNext('repliesTo', 1_000_000);
  assert.equal(
    (await world.game.share(reqOf(world, ann))).share.verdict,
    'in-flight'
  );
  assert.ok(world.store.peekHash(KEYS.unsure)[`1:${ann.uid}`] !== undefined);
  const twoDays = UNSURE_TTL_SECONDS * 1000;
  for (let hour = 1; hour <= 4 * 24; hour++) {
    world.clock.now += HOUR;
    // Every morning somebody else's share goes the same way, which renews
    // the hash's own expiry.
    if (hour % 24 === 1) {
      await world.game.ensureToday(world.clock.now);
      const who = player(`p${hour}`);
      await forage(world, who);
      world.reddit.acceptThenFail('replyAsUser');
      await world.game.share(reqOf(world, who));
    }
    await world.game.ensureToday(world.clock.now);
    for (const [field, text] of Object.entries(
      world.store.peekHash(KEYS.unsure)
    )) {
      if (field === PLACEHOLDER) continue;
      const note = parseUnsureShare(text);
      assert.ok(note !== null);
      assert.ok(
        world.clock.now - note.at < twoDays,
        `${field} is ${(world.clock.now - note.at) / HOUR} hours old`
      );
    }
  }
  assert.equal(world.store.peekHash(KEYS.unsure)[`1:${ann.uid}`], undefined);
  assert.ok(world.store.ttl(KEYS.unsure) !== null);
});

// --- a closing flush and a forget --------------------------------------------------

// Ann eats and makes the right call, and the flush is ground down to its
// last theory: cracked, and not yet closed.
const calledAndCracked = async (): Promise<World> => {
  const world = await ready('ann');
  const ann = player('ann');
  const call = await world.game.call(reqOf(world, ann), {
    rule: openedOf(world, 1).rule,
    day: 1,
    flush: 1,
  });
  assert.equal(call.call.verdict, 'ok');
  return world;
};

const honoursOf = (world: World) =>
  parseHonourNames(world.store.peekHash(KEYS.names(1))[NAMES.honours(1)]);

test('a flush closing while its caller forgets never writes her name back', async () => {
  // Held just before the honours are written, and just after they are read.
  const holds = [
    (op: string, key: string, detail: string) =>
      key === KEYS.names(1) &&
      ((op === 'hSet' && detail.includes(NAMES.honours(1))) || op === 'atomic'),
    (op: string, key: string) => key === KEYS.names(1) && op === 'hGetAll',
  ];
  for (const match of holds) {
    const world = await calledAndCracked();
    const ann = player('ann');
    const bob = player('bob');
    await grindTo(world, 1, 1);
    const gate = gated(world.store);
    const slow = gameOver(world, gate.store);
    const held = gate.hold(match);
    const bobs = slow.patch(reqOf(world, bob));
    await held.arrived;
    await world.game.forget(reqOf(world, ann));
    held.release();
    await bobs;
    assert.equal(honoursOf(world).calledIt, null);
    const state = (await world.game.patch(reqOf(world, bob))).state;
    assert.equal(state.pages[0]?.honours.calledIt?.who, null);
    assert.ok(!JSON.stringify(state).includes('"ann"'));
  }
});

test('a flush that cracks after its caller forgot is closed without her', async () => {
  const world = await calledAndCracked();
  const ann = player('ann');
  await world.game.forget(reqOf(world, ann));
  await grindTo(world, 1, 1);
  const state = (await world.game.patch(reqOf(world, player('bob')))).state;
  assert.equal(state.pages.length, 1);
  assert.deepEqual(honoursOf(world).calledIt, null);
  assert.ok(
    !JSON.stringify(world.store.peekHash(KEYS.names(1))).includes(
      `"uid":"${ann.uid}"`
    )
  );
});

// --- sitting down keeps the record ---------------------------------------------------

test('sitting down after a read keeps the record as long as the life list', async () => {
  const world = await ready('ann');
  const ann = player('ann');
  world.clock.now += 4 * DAY_MS;
  await world.game.patch(reqOf(world, ann));
  await world.game.start(reqOf(world, ann));
  const life = world.store.ttl(KEYS.life(ann.uid));
  assert.equal(world.store.ttl(KEYS.user(ann.uid)), life);
  world.clock.now += DAY_MS;
  await world.game.patch(reqOf(world, ann));
  const user = world.store.ttl(KEYS.user(ann.uid));
  assert.equal(user, world.store.ttl(KEYS.life(ann.uid)));
  assert.equal(user, 29 * 86_400);
});

// --- what the share line holds, as the privacy notes tell it -------------------------

test('every privacy note lists exactly what the share line can say', () => {
  const lines = [
    resultLine({
      no: 14,
      bites: 2,
      dead: true,
      points: 0,
      callCorrect: false,
      streak: 3,
    }),
    resultLine({
      no: 14,
      bites: 1,
      dead: false,
      points: 20,
      callCorrect: true,
      streak: 1,
    }),
  ];
  assert.ok(lines[0]?.includes('ate 2 and died, called it wrong'));
  assert.ok(lines[1]?.includes('ate 1 and lived, called it,'));
  const what = [
    'patch number',
    'how many',
    'whether you lived or died',
    'whether you called the rule and whether you were right',
    'points',
    'streak',
  ];
  const privacy = readFileSync(
    new URL('../../../PRIVACY.md', import.meta.url),
    'utf8'
  );
  const listed = /The line holds your result \(([^)]*)\) and nothing else/.exec(
    privacy
  );
  assert.ok(listed !== null, 'PRIVACY.md lists the share line');
  const note = readFileSync(
    new URL('../../client/ui/Screens.tsx', import.meta.url),
    'utf8'
  ).replace(/\s+/g, ' ');
  const shown = /It holds your result and nothing else: ([^.]*)\./.exec(note);
  assert.ok(shown !== null, 'the in-game note lists the share line');
  for (const list of [listed[1] ?? '', shown[1] ?? '']) {
    for (const part of what)
      assert.ok(list.includes(part), `${part} in "${list}"`);
  }
});

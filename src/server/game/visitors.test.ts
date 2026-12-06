// Who comes to the patch and when: logged-out guests, a visitor arriving
// through a week-old post, the turn of the day at 00:00 UTC, streaks and days
// since the last death, and what is left in the store a month later.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeGuest } from '../../shared/api.ts';
import type { PatchState } from '../../shared/api.ts';
import { ruleKills } from '../../shared/rules.ts';
import {
  GUEST_UID,
  dealHand,
  foldFlush,
  openFlush,
  parseOpenedFlush,
  practiceSalt,
} from '../engine/index.ts';
import type { OpenedFlush } from '../engine/index.ts';
import { GameError } from './errors.ts';
import { parseJson } from './records.ts';
import { DAY, KEYS, PLACEHOLDER } from './keys.ts';
import {
  DAY_MS,
  HOUR,
  MINUTE,
  MONDAY,
  SALT,
  WEDNESDAY,
  createWorld,
  foldOf,
  grindTo,
  openedOf,
  pick,
  player,
  reqOf,
  rowsOf,
  sameRule,
  sittingIn,
} from './testkit.ts';
import type { World } from './testkit.ts';

// --- guests -------------------------------------------------------------------

// The day's practice flush as stored, hidden rule and all.
const practiceIn = (world: World, day = 1): OpenedFlush => {
  const opened = parseOpenedFlush(
    parseJson(world.store.peekHash(KEYS.day(day))[DAY.practice])
  );
  assert.ok(opened !== null, `day ${day} has no practice flush`);
  return opened;
};

test('a guest plays the practice plate, not the patch, and leaves no trace', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, store } = world;
  await game.ensureToday(world.clock.now);
  // One player, so that there is a board and a Log to stay out of.
  const ann = player('ann');
  let annState = (await game.start(reqOf(world, ann))).state;
  const annBite = pick(world, annState, 'safe');
  assert.ok(annBite !== null);
  annState = (await game.eat(reqOf(world, ann), annBite)).state;

  let state = (await game.patch(reqOf(world, null))).state;
  assert.deepEqual(state.viewer, { kind: 'guest' });
  assert.equal(state.sitting, null);
  assert.equal(state.guest, null);
  assert.equal(state.streak, null);
  // Today's real patch is there to read: its Log, its board.
  assert.deepEqual(state.flush, annState.flush);
  assert.deepEqual(state.board, annState.board);
  // And the practice flush beside it: opened by the engine like any flush,
  // the same day and tier, but keyed by a salt of its own.
  const practice = practiceIn(world);
  assert.deepEqual(
    practice,
    openFlush(
      { salt: practiceSalt(SALT), launch: '2026-12-09', day: 1, flush: 1 },
      WEDNESDAY
    )
  );
  assert.equal(practice.tier, openedOf(world, 1).tier);
  assert.ok(state.practice !== null);
  assert.equal(state.practice.seeds.length, practice.seeds.length);
  assert.deepEqual(state.practice.log, []);
  assert.equal(state.practice.standing, foldFlush(practice, []).standing.count);
  // Storing the practice flush is the only write a guest ever causes.
  const before = JSON.stringify(store.dump());

  state = (await game.start(reqOf(world, null))).state;
  assert.equal(state.guest, '1.1.');
  let sitting = sittingIn(state);
  assert.equal(sitting.practice, true);
  const shared = dealHand(foldFlush(practice, []), {
    salt: practiceSalt(SALT),
    day: 1,
    flush: 1,
    uid: GUEST_UID,
  });
  assert.deepEqual(sitting.hand, shared);
  assert.equal(sitting.canCall, false);
  assert.equal(sitting.bitesLeft, 3);

  // A safe bite: judged against the practice rule, banked, handed back in
  // the token, and shown in the practice flush's Log.
  const safe = shared.filter((id) => !ruleKills(practice.rule, id));
  const deadly = shared.filter((id) => ruleKills(practice.rule, id));
  assert.ok(safe.length >= 2 && deadly.length >= 1);
  const first = safe[0] ?? -1;
  const dots = sitting.dots[sitting.hand.indexOf(first)] ?? -1;
  const ate = await game.eat(reqOf(world, null, { guest: state.guest }), first);
  assert.ok(ate.eat.verdict === 'ok');
  assert.deepEqual(
    { ...ate.eat, eliminated: 0 },
    {
      verdict: 'ok',
      species: first,
      fate: 'lived',
      pay: dots,
      eliminated: 0,
      cracked: false,
    }
  );
  assert.equal(ate.state.guest, `1.1.${first}-${dots}`);
  sitting = sittingIn(ate.state);
  assert.deepEqual(sitting.bites, [
    { species: first, fate: 'lived', pay: dots },
  ]);
  assert.equal(sitting.banked, dots);
  assert.equal(sitting.bitesLeft, 2);
  assert.equal(ate.state.practice?.log.length, 1);
  assert.equal(ate.state.practice?.log[0]?.who.uid, GUEST_UID);
  assert.equal(
    ate.state.practice?.standing,
    foldFlush(practice, []).standing.count - ate.eat.eliminated
  );
  // The real flush did not notice.
  assert.deepEqual(ate.state.flush, annState.flush);

  // The same one again, and one that is not on the plate.
  let guest: string | null = ate.state.guest;
  assert.equal(
    (await game.eat(reqOf(world, null, { guest }), first)).eat.verdict,
    'already-eaten'
  );
  const stranger = [0, 1, 2, 3, 4, 5].find((id) => !shared.includes(id)) ?? 0;
  assert.equal(
    (await game.eat(reqOf(world, null, { guest }), stranger)).eat.verdict,
    'not-in-hand'
  );

  // A deadly one ends it: the bank is gone and nothing more is eaten.
  const died = await game.eat(reqOf(world, null, { guest }), deadly[0] ?? -1);
  assert.ok(died.eat.verdict === 'ok' && died.eat.fate === 'died');
  sitting = sittingIn(died.state);
  assert.equal(sitting.dead, true);
  assert.equal(sitting.points, 0);
  guest = died.state.guest;
  assert.equal(
    (await game.eat(reqOf(world, null, { guest }), safe[1] ?? -1)).eat.verdict,
    'dead'
  );

  // Guests cannot call or share.
  assert.equal(
    (await game.call(reqOf(world, null, { guest }), practice.rule)).call
      .verdict,
    'login-required'
  );
  assert.equal(
    (await game.share(reqOf(world, null, { guest }))).share.verdict,
    'login-required'
  );
  assert.equal((await game.lifelist(reqOf(world, null))).lifelist.length, 0);

  // Another guest gets the very same plate.
  const other = (await game.start(reqOf(world, null))).state;
  assert.deepEqual(sittingIn(other).hand, shared);

  // Nothing was written anywhere: not the Log, the board, or any key.
  assert.equal(JSON.stringify(store.dump()), before);
  assert.equal(rowsOf(world, 1).length, 1);
  assert.deepEqual(
    (await game.patch(reqOf(world, ann))).state.board,
    annState.board
  );
});

test('a guest learns nothing about the real flush, however often they ask', async () => {
  const world = createWorld(MONDAY + 5 * MINUTE);
  const { game } = world;
  const practice = (await game.patch(reqOf(world, null))).state.practice;
  assert.ok(practice !== null);
  const hand = sittingIn((await game.start(reqOf(world, null))).state).hand;
  const rule = practiceIn(world).rule;
  // Every fate a guest can be told, by any token, is the practice rule's.
  for (const species of hand) {
    const state = (
      await game.patch(
        reqOf(world, null, {
          guest: encodeGuest({
            day: 1,
            flush: 1,
            bites: [{ species, pay: 1 }],
          }),
        })
      )
    ).state;
    assert.equal(
      sittingIn(state).bites[0]?.fate,
      ruleKills(rule, species) ? 'died' : 'lived'
    );
  }
  // A token for the real flush's number, or any other, is no token at all.
  for (const flush of [2, 3]) {
    const state = (
      await game.patch(
        reqOf(world, null, { guest: encodeGuest({ day: 1, flush, bites: [] }) })
      )
    ).state;
    assert.equal(state.sitting, null);
  }
});

test('a guest token is replayed, not believed', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game } = world;
  const hand = sittingIn((await game.start(reqOf(world, null))).state).hand;
  const opened = practiceIn(world);
  const safe = hand.filter((id) => !ruleKills(opened.rule, id));
  const deadly = hand.filter((id) => ruleKills(opened.rule, id));
  const stranger = [0, 1, 2, 3, 4, 5].find((id) => !hand.includes(id)) ?? 0;
  const seen = async (guest: string): Promise<PatchState> =>
    (await game.patch(reqOf(world, null, { guest }))).state;
  const token = (bites: [number, number][], day = 1, flush = 1): string =>
    encodeGuest({
      day,
      flush,
      bites: bites.map(([species, pay]) => ({ species, pay })),
    });
  const dotsOf = (state: PatchState, species: number): number =>
    sittingIn(state).dots[sittingIn(state).hand.indexOf(species)] ?? -1;
  const fresh = await seen(token([]));

  // A bite that was never on the plate ends the replay there.
  let state = await seen(
    token([
      [safe[0] ?? 0, 2],
      [stranger, 5],
      [safe[1] ?? 0, 5],
    ])
  );
  assert.deepEqual(
    sittingIn(state).bites.map((bite) => bite.species),
    [safe[0]]
  );
  // The dots in the token are worked out again, not taken.
  const firstDots = dotsOf(fresh, safe[0] ?? 0);
  assert.equal(state.guest, token([[safe[0] ?? 0, firstDots]]));
  assert.equal(sittingIn(state).banked, firstDots);

  // Claiming to have survived a deadly one changes nothing: the fate is
  // worked out again, and nothing after a death counts.
  state = await seen(
    token([
      [deadly[0] ?? 0, 5],
      [safe[0] ?? 0, 5],
    ])
  );
  assert.equal(sittingIn(state).dead, true);
  assert.equal(sittingIn(state).points, 0);
  assert.equal(sittingIn(state).bites.length, 1);
  assert.deepEqual(sittingIn(state).bites[0], {
    species: deadly[0],
    fate: 'died',
    pay: 0,
  });

  // Not a token, too many bites, another day, a flush that is not the
  // practice flush.
  for (const bad of [
    'nonsense',
    '1.1.1-1_2-1_3-1_4-1',
    `1.1.${safe[0]}-9`,
    `1.1.${safe[0]}-1_${safe[0]}-1`,
    token([], 2),
    token([], 1, 2),
    '1.1.' + '9'.repeat(80),
  ]) {
    state = await seen(bad);
    assert.equal(state.sitting, null, bad);
    assert.equal(state.guest, null, bad);
  }

  // A logged-in viewer's token is ignored altogether.
  state = (await game.patch(reqOf(world, player('ann'), { guest: token([]) })))
    .state;
  assert.equal(state.sitting, null);
  assert.equal(state.guest, null);
  assert.equal(state.practice, null);
});

test('a guest mid-sitting keeps the practice plate when the real flush cracks', async () => {
  const world = createWorld(MONDAY + 5 * MINUTE);
  const { game } = world;
  let state = (await game.start(reqOf(world, null))).state;
  const guest = state.guest;
  const hand = sittingIn(state).hand;
  await grindTo(world, 1, 1);
  state = (await game.patch(reqOf(world, null, { guest }))).state;
  assert.equal(state.flush.flush, 2);
  assert.equal(sittingIn(state).practice, true);
  assert.equal(sittingIn(state).flushCracked, false);
  assert.deepEqual(sittingIn(state).hand, hand);
  // A guest who sits down now gets the same plate: one practice flush a day.
  const fresh = (await game.start(reqOf(world, null))).state;
  assert.equal(fresh.guest, '1.1.');
  assert.deepEqual(sittingIn(fresh).hand, hand);
});

// --- any post is a door to today's patch (D1) -------------------------------------

test("a week-old post serves today's patch", async () => {
  const world = createWorld(WEDNESDAY + 9 * HOUR);
  const { game } = world;
  await game.ensureToday(world.clock.now);
  const oldCard = world.reddit.posts[0]?.card;
  assert.equal(oldCard?.day, 1);
  const oldRule = openedOf(world, 1).rule;

  // A week later nothing has run: no cron, no visitor.
  world.clock.now = WEDNESDAY + 7 * DAY_MS + 15 * HOUR;
  const ann = player('ann');
  let state = (await game.patch(reqOf(world, ann, { post: oldCard }))).state;
  assert.deepEqual(state.post, { day: 1, isToday: false });
  assert.equal(state.today.day, 8);
  assert.equal(state.today.date, '2026-12-16');
  assert.equal(state.today.weekday, 'Wednesday');
  assert.equal(state.today.postUrl, null);
  assert.equal(state.flush.flush, 1);
  // Dated from today's midnight, with the old-timers' morning caught up.
  assert.equal(state.flush.openedAt, WEDNESDAY + 7 * DAY_MS);
  assert.ok(state.flush.log.length >= 1);
  assert.ok(state.flush.log.every((line) => line.who.oldTimer === true));

  // She can play at once, through the old door.
  state = (await game.start(reqOf(world, ann, { post: oldCard }))).state;
  const bite = pick(world, state, 'safe');
  assert.ok(bite !== null);
  const ate = await game.eat(reqOf(world, ann, { post: oldCard }), bite);
  assert.equal(ate.eat.verdict, 'ok');
  assert.equal(
    rowsOf(world, 1, 1).filter((row) => !row.who.oldTimer).length,
    0
  );
  assert.ok(rowsOf(world, 1, 8).some((row) => row.who.uid === ann.uid));

  // The old post's own day is only history: its unsolved rule is told now.
  const history = await game.guideDay(reqOf(world, ann), 1);
  assert.equal(history.guide.date, '2026-12-09');
  assert.deepEqual(history.guide.pages, []);
  assert.ok(history.guide.unsolved !== null);
  assert.ok(sameRule(history.guide.unsolved.rule, oldRule));
  // Today's is not: neither as a page nor as "unsolved".
  const today = await game.guideDay(reqOf(world, ann), 8);
  assert.equal(today.guide.unsolved, null);
  assert.deepEqual(today.guide.pages, []);
  // A day that has not come, and a day nobody visited.
  await assert.rejects(
    game.guideDay(reqOf(world, ann), 9),
    (error) => error instanceof GameError && error.code === 'bad-request'
  );
  const quiet = await game.guideDay(reqOf(world, ann), 4);
  assert.deepEqual(quiet.guide.pages, []);
  assert.equal(quiet.guide.unsolved, null);

  // The late cron costs nothing but the post.
  await game.ensureToday(world.clock.now);
  state = (await game.patch(reqOf(world, ann))).state;
  assert.ok(state.today.postUrl !== null);
  assert.deepEqual(state.post, { day: null, isToday: false });
  assert.equal(world.reddit.posts.length, 2);
  assert.equal(world.reddit.posts[1]?.card.day, 8);
  const junk = (await game.patch(reqOf(world, ann, { post: { day: 'x' } })))
    .state;
  assert.deepEqual(junk.post, { day: null, isToday: false });
});

// --- the turn of the day, streaks, days since the last death --------------------------

// Sit down and eat one mushroom of the wanted kind.
const forage = async (
  world: World,
  name: string,
  want: 'safe' | 'deadly'
): Promise<PatchState> => {
  const who = player(name);
  const state = (await world.game.start(reqOf(world, who))).state;
  const species = pick(world, state, want);
  assert.ok(species !== null);
  const out = await world.game.eat(reqOf(world, who), species);
  assert.equal(out.eat.verdict, 'ok');
  return out.state;
};

test('the day turns at 00:00 UTC', async () => {
  const world = createWorld(WEDNESDAY + 23 * HOUR + 59 * MINUTE);
  const { game, store } = world;
  const ann = player('ann');
  let state = await forage(world, 'ann', 'safe');
  const banked = sittingIn(state).banked;
  assert.equal(state.today.day, 1);
  assert.equal(state.streak?.streak, 1);
  const dayOneRule = openedOf(world, 1, 1).rule;

  // One second before midnight it is still day 1.
  world.clock.now = WEDNESDAY + DAY_MS - 1000;
  state = (await game.patch(reqOf(world, ann))).state;
  assert.equal(state.today.day, 1);
  assert.equal(sittingIn(state).bites.length, 1);
  assert.equal(store.peekHash(KEYS.day(2))[DAY.open(1)], undefined);

  // At midnight it is day 2: a new patch, no sitting, yesterday untouched.
  world.clock.now = WEDNESDAY + DAY_MS;
  state = (await game.patch(reqOf(world, ann))).state;
  assert.equal(state.today.day, 2);
  assert.equal(state.today.date, '2026-12-10');
  assert.equal(state.today.weekday, 'Thursday');
  assert.equal(state.flush.flush, 1);
  assert.equal(state.flush.openedAt, WEDNESDAY + DAY_MS);
  assert.equal(state.flush.log.length, 0);
  assert.equal(state.sitting, null);
  assert.deepEqual(state.board, []);
  assert.deepEqual(state.pages, []);
  // The streak is still alive today, waiting to be fed.
  assert.deepEqual(state.streak, {
    streak: 1,
    lastDay: 1,
    daysSinceDeath: null,
    deaths: 0,
    points: banked,
  });
  assert.ok(!sameRule(openedOf(world, 1, 2).rule, dayOneRule));
  assert.equal(rowsOf(world, 1, 1).filter((r) => !r.who.oldTimer).length, 1);

  // Yesterday's sitting cannot be continued: today she is dealt afresh.
  state = (await game.start(reqOf(world, ann))).state;
  assert.equal(sittingIn(state).bites.length, 0);
  assert.equal(sittingIn(state).bitesLeft, 3);
});

test('streaks and days since the last death', async () => {
  const world = createWorld(MONDAY + HOUR);
  const { game } = world;
  const ann = player('ann');
  const at = (day: number): void => {
    world.clock.now = MONDAY + (day - 1) * DAY_MS + HOUR;
  };

  // Day 1: lives.
  let state = await forage(world, 'ann', 'safe');
  const day1 = sittingIn(state).points;
  assert.deepEqual(state.streak, {
    streak: 1,
    lastDay: 1,
    daysSinceDeath: null,
    deaths: 0,
    points: day1,
  });

  // Day 2: dies. The streak goes on; the death is today.
  at(2);
  state = await forage(world, 'ann', 'deadly');
  assert.deepEqual(state.streak, {
    streak: 2,
    lastDay: 2,
    daysSinceDeath: 0,
    deaths: 1,
    points: day1,
  });

  // Day 3: lives, then eats again. The second bite replaces the day's share,
  // it is not added on top of it.
  at(3);
  state = await forage(world, 'ann', 'safe');
  const firstBite = sittingIn(state).points;
  assert.equal(state.streak?.points, day1 + firstBite);
  const second = pick(world, state, 'safe');
  assert.ok(second !== null);
  state = (await game.eat(reqOf(world, ann), second)).state;
  const day3 = sittingIn(state).points;
  assert.ok(day3 > firstBite);
  assert.deepEqual(state.streak, {
    streak: 3,
    lastDay: 3,
    daysSinceDeath: 1,
    deaths: 1,
    points: day1 + day3,
  });
  // Reading again changes nothing.
  state = (await game.patch(reqOf(world, ann))).state;
  assert.equal(state.streak?.points, day1 + day3);

  // Day 4: she looks but does not forage. Day 5: the streak has lapsed.
  at(4);
  state = (await game.patch(reqOf(world, ann))).state;
  assert.equal(state.streak?.streak, 3);
  assert.equal(state.streak?.daysSinceDeath, 2);
  // Sitting down is not foraging.
  await game.start(reqOf(world, ann));
  at(5);
  state = (await game.patch(reqOf(world, ann))).state;
  assert.equal(state.streak?.streak, 0);
  assert.equal(state.streak?.lastDay, 3);
  assert.equal(state.streak?.daysSinceDeath, 3);

  // Day 5: dies again, on a streak of one.
  state = await forage(world, 'ann', 'deadly');
  assert.deepEqual(state.streak, {
    streak: 1,
    lastDay: 5,
    daysSinceDeath: 0,
    deaths: 2,
    points: day1 + day3,
  });

  // Day 6: not a call alone (a call needs a bite first), but a bite and a
  // right call, which pays.
  at(6);
  await game.start(reqOf(world, ann));
  const early = await game.call(reqOf(world, ann), openedOf(world, 1).rule);
  assert.equal(early.call.verdict, 'eat-first');
  assert.equal(early.state.streak?.lastDay, 5);
  const fed = await forage(world, 'ann', 'safe');
  const called = await game.call(reqOf(world, ann), openedOf(world, 1).rule);
  assert.ok(called.call.verdict === 'ok' && called.call.correct);
  assert.equal(
    sittingIn(called.state).points,
    sittingIn(fed).banked + called.call.pay
  );
  assert.deepEqual(called.state.streak, {
    streak: 2,
    lastDay: 6,
    daysSinceDeath: 1,
    deaths: 2,
    points: day1 + day3 + sittingIn(called.state).points,
  });

  // The life list has every species, each with its last day and fate.
  const life = (await game.lifelist(reqOf(world, ann))).lifelist;
  assert.equal(life.length, 6);
  assert.deepEqual(
    life.map((row) => row.day),
    [6, 5, 3, 3, 2, 1]
  );
  assert.deepEqual(
    life.map((row) => row.fate),
    ['lived', 'died', 'lived', 'lived', 'died', 'lived']
  );
  assert.equal(life[1]?.date, '2026-12-11');
});

// --- what is kept and what goes --------------------------------------------------------

const THIRTY_DAYS = 30 * 86_400;

test('everything that names a player expires within 30 days', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, store } = world;
  await game.ensureToday(world.clock.now);
  // A day with everything in it: bites, a death, calls, a crack, a share.
  await forage(world, 'ann', 'safe');
  await forage(world, 'bob', 'deadly');
  await forage(world, 'cat', 'safe');
  await game.call(reqOf(world, player('cat')), openedOf(world, 1).rule);
  await game.share(reqOf(world, player('ann')));
  await grindTo(world, 1, 1);
  const state = (await game.patch(reqOf(world, player('ann')))).state;
  assert.equal(state.pages.length, 1);
  assert.equal(state.pages[0]?.honours.calledIt?.who?.name, 'cat');
  assert.equal(state.pages[0]?.honours.canary?.who?.name, 'bob');
  await forage(world, 'dan', 'safe');

  const kept =
    /^(cfg|guide|otdeaths|day:\d+|pages:\d+|otdied:oldtimer:[a-z]+)$/;
  const perDay = /^(log:1:[12]|sit:1|names:1|board:1)$/;
  const perUser = /^(user|life):t2_[a-z]+$/;
  const sinceDayBegan = (world.clock.now - WEDNESDAY) / 1000;
  for (const [key, { ttl }] of Object.entries(store.dump())) {
    if (kept.test(key)) {
      assert.equal(ttl, null, `${key} should be kept`);
    } else if (perDay.test(key)) {
      // Thirty days after the day began, whenever in the day it was
      // written: nothing that names a player is kept longer than that.
      assert.equal(ttl, THIRTY_DAYS - sinceDayBegan, `${key} expiry`);
    } else if (perUser.test(key)) {
      assert.equal(ttl, THIRTY_DAYS, `${key} expiry`);
    } else if (key === KEYS.unsure) {
      // The share's note, crossed off once the share was confirmed: only
      // the placeholder is left, and it goes within two days.
      assert.ok(ttl !== null && ttl <= 2 * 86_400, `${key} expiry`);
      assert.deepEqual(Object.keys(store.peekHash(key)), [PLACEHOLDER]);
    } else {
      assert.fail(`an unexpected key: ${key}`);
    }
  }
  // Nothing that is kept names a player.
  for (const [key, { value }] of Object.entries(store.dump())) {
    if (!kept.test(key)) continue;
    const text = JSON.stringify(value);
    for (const name of ['t2_', 'ann', 'bob', 'cat', 'dan']) {
      assert.ok(!text.includes(name), `${key} names ${name}`);
    }
  }
  for (const key of ['log:1:1', 'log:1:2', 'sit:1', 'names:1', 'board:1']) {
    assert.ok(store.keys().includes(key), `${key} should exist`);
  }

  // Thirty days on, the players are gone and the page is still there.
  world.clock.now = WEDNESDAY + 30 * DAY_MS + HOUR;
  for (const key of store.keys()) {
    assert.ok(!perDay.test(key) && !perUser.test(key), `${key} is still here`);
  }
  const old = (await game.guideDay(reqOf(world, null), 1)).guide;
  assert.equal(old.pages.length, 1);
  const page = old.pages[0];
  assert.ok(page !== undefined && state.pages[0] !== undefined);
  assert.deepEqual(page.rule, state.pages[0].rule);
  assert.equal(page.tastings, state.pages[0].tastings);
  // The honours keep the deed and lose the name.
  assert.deepEqual(page.honours, {
    canary: {
      who: null,
      species: state.pages[0].honours.canary?.species,
      eliminated: state.pages[0].honours.canary?.eliminated,
    },
    calledIt: {
      who: null,
      standing: state.pages[0].honours.calledIt?.standing,
    },
  });
  const guide = await game.guide(reqOf(world, null), 0);
  assert.equal(guide.lines.length, 1);
  assert.equal(guide.lines[0]?.day, 1);
  // A returning player starts from nothing, as an account that was deleted
  // and remade would.
  const back = (await game.patch(reqOf(world, player('ann')))).state;
  assert.deepEqual(back.streak, {
    streak: 0,
    lastDay: null,
    daysSinceDeath: null,
    deaths: 0,
    points: 0,
  });
  assert.equal(
    foldOf(world, 1, 1).entries.every((e) => e.who.oldTimer),
    true
  );
});

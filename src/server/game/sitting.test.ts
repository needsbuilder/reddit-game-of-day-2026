// What a sitting tells its forager beyond bites and points: what a wrong
// call cost (in the Log), whose line cracked the flush, how many theories
// stood when they called, a guest's practice rule once they are done, and
// whether the Share button may be offered.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogLine, PatchState } from '../../shared/api.ts';
import type { LogEntry } from '../../shared/log.ts';
import { describeRule } from '../../shared/rules.ts';
import { SPECIES_COUNT } from '../../shared/species.ts';
import {
  GUEST_UID,
  MAX_SEEDS,
  foldFlush,
  judgeTasting,
  openFlush,
  parseOpenedFlush,
} from '../engine/index.ts';
import type { ViewerId } from '../reddit.ts';
import { DAY, KEYS, LOG, SIT, dayTtlSeconds } from './keys.ts';
import { parseJson } from './records.ts';
import { crackedByOf } from './state.ts';
import {
  MINUTE,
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
  standingRules,
  todayOf,
} from './testkit.ts';
import type { World } from './testkit.ts';

// Write a tasting by `who` into a flush's Log that leaves exactly one theory
// standing. The flush must be down to two.
const crackAs = async (
  world: World,
  flush: number,
  who: ViewerId
): Promise<void> => {
  const day = todayOf(world);
  const launch = world.store.peekHash(KEYS.cfg)['launch'] ?? '';
  const opened = openedOf(world, flush);
  const rows = rowsOf(world, flush);
  const fold = foldFlush(opened, rows);
  assert.equal(fold.standing.count, 2);
  const eaten = new Set(
    fold.entries.flatMap((e) => (e.kind === 'eat' ? [e.species] : []))
  );
  const key = KEYS.log(day, flush);
  const n = await world.store.hIncrBy(key, LOG.counter, 1);
  for (let species = 0; species < SPECIES_COUNT; species++) {
    if (eaten.has(species)) continue;
    const row = judgeTasting({
      rule: opened.rule,
      before: fold,
      seq: MAX_SEEDS + n,
      who: { uid: who.uid, name: who.name },
      species,
      ts: world.clock.now,
    });
    if (foldFlush(opened, [...rows, row]).standing.count !== 1) continue;
    await world.store.hSet(key, { [LOG.row(row.seq)]: JSON.stringify(row) });
    await world.store.expire(key, dayTtlSeconds(launch, day, world.clock.now));
    return;
  }
  assert.fail('no tasting cracks the flush');
};

const callLines = (state: PatchState): (LogLine & { kind: 'call' })[] =>
  state.flush.log.flatMap((line) => (line.kind === 'call' ? [line] : []));

test('a call line says what a wrong call took from the bank', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game } = world;
  const [ann, bob, cat] = [player('ann'), player('bob'), player('cat')];

  // Ann banks a safe bite, then calls wrong: half the bank, rounded up, goes.
  let state = (await game.start(reqOf(world, ann))).state;
  const hidden = openedOf(world, 1).rule;
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  state = (await game.eat(reqOf(world, ann), safe)).state;
  const banked = sittingIn(state).banked;
  assert.ok(banked > 0);
  const wrong = standingRules(foldOf(world, 1)).find(
    (rule) => !sameRule(rule, hidden)
  );
  assert.ok(wrong !== undefined);
  const out = await game.call(reqOf(world, ann), wrong);
  assert.ok(out.call.verdict === 'ok' && !out.call.correct);
  const lost = banked - Math.floor(banked / 2);
  assert.equal(out.call.lost, lost);
  assert.equal(sittingIn(out.state).lost, lost);
  const annLine = callLines(out.state).find((l) => l.who.uid === ann.uid);
  assert.equal(annLine?.lost, lost);
  assert.equal(annLine?.correct, false);

  // The dead have nothing to lose; a right call loses nothing.
  state = (await game.start(reqOf(world, cat))).state;
  const deadly = pick(world, state, 'deadly');
  assert.ok(deadly !== null);
  await game.eat(reqOf(world, cat), deadly);
  const stillWrong = standingRules(foldOf(world, 1)).find(
    (rule) => !sameRule(rule, hidden)
  );
  assert.ok(stillWrong !== undefined);
  await game.call(reqOf(world, cat), stillWrong);
  state = (await game.start(reqOf(world, bob))).state;
  const bobSafe = pick(world, state, 'safe');
  assert.ok(bobSafe !== null);
  await game.eat(reqOf(world, bob), bobSafe);
  state = (await game.call(reqOf(world, bob), hidden)).state;
  const lines = callLines(state);
  assert.equal(lines.find((l) => l.who.uid === cat.uid)?.lost, 0);
  assert.equal(lines.find((l) => l.who.uid === bob.uid)?.lost, 0);
  assert.equal(lines.find((l) => l.who.uid === bob.uid)?.correct, true);
  // And it reads the same to anyone, after a reload.
  const guest = (await game.patch(reqOf(world, null))).state;
  assert.deepEqual(callLines(guest), lines);
});

test('who cracked it and with how many standing a call was made, before and after the next flush', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game } = world;
  const [ann, bob, cat] = [player('ann'), player('bob'), player('cat')];

  let state = (await game.start(reqOf(world, ann))).state;
  const hidden = openedOf(world, 1).rule;
  assert.equal(sittingIn(state).crackedBy, null);
  assert.equal(sittingIn(state).callStanding, null);
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  await game.eat(reqOf(world, ann), safe);
  const wrong = standingRules(foldOf(world, 1)).find(
    (rule) => !sameRule(rule, hidden)
  );
  assert.ok(wrong !== undefined);
  const call = await game.call(reqOf(world, ann), wrong);
  assert.ok(call.call.verdict === 'ok');
  const standing = call.call.standingBefore;
  assert.equal(sittingIn(call.state).callStanding, standing);
  assert.equal(sittingIn(call.state).crackedBy, null);

  // Bob sits down and eats; then the flush is ground down and his tasting
  // cracks it. Cat sat down and never ate.
  state = (await game.start(reqOf(world, bob))).state;
  const bobSafe = pick(world, state, 'safe');
  assert.ok(bobSafe !== null);
  await game.eat(reqOf(world, bob), bobSafe);
  await game.start(reqOf(world, cat));
  await grindTo(world, 1, 2);
  await crackAs(world, 1, bob);
  assert.ok(foldOf(world, 1).cracked);

  for (const label of ['the read that closes it', 'a reload']) {
    const annSitting = sittingIn((await game.patch(reqOf(world, ann))).state);
    const bobState = (await game.patch(reqOf(world, bob))).state;
    const catSitting = sittingIn((await game.patch(reqOf(world, cat))).state);
    // The next flush is open; the three sittings stay with the old one.
    assert.equal(bobState.flush.flush, 2, label);
    assert.equal(annSitting.flush, 1, label);
    assert.equal(annSitting.flushCracked, true, label);
    assert.equal(annSitting.crackedBy, 'other', label);
    assert.equal(annSitting.callStanding, standing, label);
    assert.equal(sittingIn(bobState).crackedBy, 'you', label);
    assert.equal(sittingIn(bobState).callStanding, null, label);
    assert.equal(catSitting.crackedBy, 'other', label);
  }
  // A sitting begun on the next flush has nothing cracked yet.
  const dan = (await game.start(reqOf(world, player('dan')))).state;
  assert.equal(sittingIn(dan).flush, 2);
  assert.equal(sittingIn(dan).crackedBy, null);
});

test('a flush closed by a page its fold cannot account for was cracked by someone else', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, store } = world;
  const ann = player('ann');
  const state = (await game.start(reqOf(world, ann))).state;
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  await game.eat(reqOf(world, ann), safe);
  // The store has moved on to flush 2 without flush 1's Log saying why.
  const launch = store.peekHash(KEYS.cfg)['launch'] ?? '';
  const next = openFlush(
    { salt: SALT, launch, day: 1, flush: 2 },
    world.clock.now
  );
  await store.hSet(KEYS.day(1), { [DAY.open(2)]: JSON.stringify(next) });
  assert.ok(
    parseOpenedFlush(parseJson(store.peekHash(KEYS.day(1))[DAY.open(2)]))
  );
  const after = (await game.patch(reqOf(world, ann))).state;
  assert.equal(after.flush.flush, 2);
  assert.equal(sittingIn(after).flush, 1);
  assert.equal(sittingIn(after).flushCracked, true);
  assert.equal(sittingIn(after).crackedBy, 'other');
  assert.equal(sittingIn(after).canCall, false);
});

test('whose line cracked a fold, for a guest as for a player', () => {
  const opened = openFlush(
    { salt: SALT, launch: '2026-12-09', day: 1, flush: 1 },
    WEDNESDAY
  );
  const rows: LogEntry[] = [];
  let fold = foldFlush(opened, rows);
  assert.equal(crackedByOf(fold, false, GUEST_UID), null);
  assert.equal(crackedByOf(fold, true, GUEST_UID), 'other');
  // Helpers grind it down to two; the guest's tasting leaves one.
  for (let species = 0; species < SPECIES_COUNT; species++) {
    if (fold.standing.count === 1) break;
    if (fold.entries.some((e) => e.kind === 'eat' && e.species === species)) {
      continue;
    }
    const last = fold.standing.count === 2;
    const row = judgeTasting({
      rule: opened.rule,
      before: fold,
      seq: MAX_SEEDS + rows.length + 1,
      who: last
        ? { uid: GUEST_UID, name: 'you' }
        : { uid: `t2_helper${species}`, name: `helper${species}` },
      species,
      ts: WEDNESDAY,
    });
    const after = foldFlush(opened, [...rows, row]);
    // Nobody but the guest may leave just one; nobody ends at none.
    if (after.standing.count < 1) continue;
    if (after.standing.count === 1 && !last) continue;
    if (last && after.standing.count !== 1) continue;
    rows.push(row);
    fold = after;
  }
  assert.ok(fold.cracked);
  assert.equal(crackedByOf(fold, false, GUEST_UID), 'you');
  assert.equal(crackedByOf(fold, true, GUEST_UID), 'you');
  assert.equal(crackedByOf(fold, false, 't2_helper0'), 'other');
});

test('a guest is told the practice rule once there is nothing left to eat, and a player never', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, store } = world;
  let out = (await game.start(reqOf(world, null))).state;
  let guest = out.guest;
  assert.equal(sittingIn(out).practiceRule, null);
  assert.equal(sittingIn(out).canShare, false);
  const hand = sittingIn(out).hand;
  for (const species of hand) {
    const ate = await game.eat(reqOf(world, null, { guest }), species);
    assert.equal(ate.eat.verdict, 'ok');
    guest = ate.state.guest;
    out = ate.state;
    const sitting = sittingIn(out);
    if (!sitting.dead && sitting.bitesLeft > 0) {
      assert.equal(sitting.practiceRule, null);
      continue;
    }
    break;
  }
  const done = sittingIn(out);
  assert.ok(done.dead || done.bitesLeft === 0);
  const practice = parseOpenedFlush(
    parseJson(store.peekHash(KEYS.day(1))[DAY.practice])
  );
  assert.ok(practice !== null);
  assert.deepEqual(done.practiceRule, {
    rule: practice.rule,
    sentence: describeRule(practice.rule),
  });
  assert.equal(done.crackedBy, out.practice?.standing === 1 ? 'you' : null);
  // Read again with the same token: still told.
  const again = (await game.patch(reqOf(world, null, { guest }))).state;
  assert.deepEqual(sittingIn(again).practiceRule, done.practiceRule);

  // A player who has eaten three and died is told nothing of the kind.
  const ann = player('ann');
  let annState = (await game.start(reqOf(world, ann))).state;
  for (const want of ['safe', 'safe', 'deadly'] as const) {
    const species = pick(world, annState, want);
    if (species === null) continue;
    annState = (await game.eat(reqOf(world, ann), species)).state;
  }
  assert.equal(sittingIn(annState).practiceRule, null);
  assert.ok(sittingIn(annState).bites.length >= 2);
});

test('the Share button is offered only when a share could go up', async () => {
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, store } = world;
  const ann = player('ann');
  let state = (await game.start(reqOf(world, ann))).state;
  // Nothing to share yet.
  assert.equal(sittingIn(state).canShare, false);
  const safe = pick(world, state, 'safe');
  assert.ok(safe !== null);
  state = (await game.eat(reqOf(world, ann), safe)).state;
  // Something to share, and nowhere to put it: no pinned comment yet.
  assert.equal(sittingIn(state).canShare, false);
  await game.ensureToday(world.clock.now);
  state = (await game.patch(reqOf(world, ann))).state;
  assert.equal(sittingIn(state).canShare, true);
  assert.equal(sittingIn(state).shared, false);

  // A reply of hers being posted right now.
  await store.hSet(KEYS.sittings(1), {
    [SIT.share(ann.uid)]: `pending:${world.clock.now}`,
  });
  state = (await game.patch(reqOf(world, ann))).state;
  assert.equal(sittingIn(state).canShare, false);
  assert.equal(sittingIn(state).shared, false);
  await store.hDel(KEYS.sittings(1), [SIT.share(ann.uid)]);

  const shared = await game.share(reqOf(world, ann));
  assert.equal(shared.share.verdict, 'ok');
  assert.equal(sittingIn(shared.state).canShare, false);
  assert.equal(sittingIn(shared.state).shared, true);
});

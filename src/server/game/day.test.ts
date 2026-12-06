// A whole day at the patch, end to end, against the in-memory store and the
// fake Reddit: install, the daily post, players who live, die, call wrong and
// call right, the crack, the stored page, the next flush, and a player who
// was mid-sitting when it happened.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PatchState } from '../../shared/api.ts';
import { parsePostCard } from '../../shared/api.ts';
import { describeRule } from '../../shared/rules.ts';
import type { Rule } from '../../shared/rules.ts';
import {
  callPay,
  flushTier,
  guessStatus,
  theoryRules,
} from '../engine/index.ts';
import { PINNED_TEXT } from './daily.ts';
import { DAY, KEYS, PAGES } from './keys.ts';
import { parsePageRecord } from './records.ts';
import {
  MINUTE,
  WEDNESDAY,
  createWorld,
  foldOf,
  openedOf,
  pick,
  player,
  reqOf,
  rowsOf,
  sameRule,
  sittingIn,
  standingRules,
} from './testkit.ts';
import type { World } from './testkit.ts';

// Eat the mushroom a cheat would pick and return the new state.
const eatOne = async (
  world: World,
  name: string,
  state: PatchState,
  want: 'safe' | 'deadly'
): Promise<PatchState> => {
  const species = pick(world, state, want);
  assert.ok(species !== null, `${name} has no ${want} mushroom left`);
  const out = await world.game.eat(reqOf(world, player(name)), species);
  assert.equal(out.eat.verdict, 'ok');
  return out.state;
};

test('a whole day at the patch', async () => {
  // Five minutes into a Wednesday: tier 2, and no old-timer has dripped yet.
  const world = createWorld(WEDNESDAY + 5 * MINUTE);
  const { game, store, reddit } = world;

  // --- install: the installation record, flush 1, the post, the comment -----
  const first = await game.ensureToday(world.clock.now);
  assert.equal(first.day, 1);
  assert.equal(first.pinned, true);
  const again = await game.ensureToday(world.clock.now);
  assert.deepEqual(again, first);
  assert.equal(reddit.posts.length, 1);
  assert.equal(reddit.comments.length, 1);
  assert.equal(reddit.comments[0]?.text, PINNED_TEXT);
  assert.equal(reddit.comments[0]?.sticky, true);
  assert.equal(reddit.comments[0]?.asUser, false);

  const post = reddit.posts[0];
  assert.ok(post !== undefined);
  assert.equal(post.title, "Probably Edible No. 1: Wednesday's patch");
  const card = parsePostCard(post.card);
  assert.ok(card !== null);
  assert.deepEqual(
    { day: card.day, no: card.no, date: card.date, tier: card.tier },
    { day: 1, no: 1, date: '2026-12-09', tier: 2 }
  );
  assert.equal(card.plate.length, 3);
  // Whatever goes into public postData, the rule is not in it.
  assert.ok(JSON.stringify(post).length < 2000);

  const cfg = store.peekHash(KEYS.cfg);
  assert.equal(cfg['launch'], '2026-12-09');
  assert.equal(cfg['salt']?.length, 64);

  // --- the patch as a visitor finds it ---------------------------------------
  const ann = player('ann');
  let state = (await game.patch(reqOf(world, ann, { post: post.card }))).state;
  assert.equal(state.viewer.kind, 'player');
  assert.deepEqual(state.post, { day: 1, isToday: true });
  assert.equal(state.today.no, 1);
  assert.equal(state.today.weekday, 'Wednesday');
  assert.equal(state.today.baseTier, 2);
  assert.equal(state.today.postUrl, first.post?.url);
  assert.equal(state.flush.flush, 1);
  assert.equal(state.flush.tier, 2);
  assert.match(state.flush.announcement, /two traits/);
  assert.ok(state.flush.seeds.length >= 3);
  assert.equal(state.flush.log.length, 0);
  assert.equal(state.sitting, null);
  assert.deepEqual(state.streak, {
    streak: 0,
    lastDay: null,
    daysSinceDeath: null,
    deaths: 0,
    points: 0,
  });
  assert.equal(state.oldTimers.length, 6);
  const seedDeaths = state.flush.seeds.filter(
    (line) => line.kind === 'eat' && line.fate === 'died'
  ).length;
  assert.ok(seedDeaths >= 1);
  // "Ambrose, deceased 1 time": the seeds' deaths are already counted.
  assert.equal(
    state.oldTimers.reduce((sum, o) => sum + o.deaths, 0),
    seedDeaths
  );

  const hidden = openedOf(world, 1).rule;

  // --- ann eats something safe and banks its dots -----------------------------
  state = (await game.start(reqOf(world, ann))).state;
  let sitting = sittingIn(state);
  assert.equal(sitting.flush, 1);
  assert.equal(sitting.hand.length, 5);
  assert.equal(sitting.dots.length, 5);
  assert.equal(sitting.bitesLeft, 3);
  const annHand = [...sitting.hand];
  // Starting again deals nothing new.
  state = (await game.start(reqOf(world, ann))).state;
  assert.deepEqual(sittingIn(state).hand, annHand);

  state = await eatOne(world, 'ann', state, 'safe');
  sitting = sittingIn(state);
  assert.equal(sitting.bites.length, 1);
  assert.equal(sitting.bites[0]?.fate, 'lived');
  assert.equal(sitting.dead, false);
  assert.ok(sitting.banked >= 1);
  assert.equal(sitting.points, sitting.banked);
  assert.equal(state.flush.log.length, 1);
  assert.equal(state.flush.log[0]?.who.name, 'ann');
  assert.equal(state.streak?.streak, 1);
  assert.equal(state.streak?.points, sitting.banked);
  assert.deepEqual(state.board, [
    { uid: ann.uid, name: 'ann', points: sitting.banked },
  ]);
  assert.equal(state.faces[ann.uid], ann.avatar);

  // Something that is not on her plate is refused.
  const stranger = [0, 1, 2, 3, 4, 5].find((id) => !annHand.includes(id)) ?? 0;
  const refused = await game.eat(reqOf(world, ann), stranger);
  assert.equal(refused.eat.verdict, 'not-in-hand');

  // --- bob eats something deadly ---------------------------------------------
  world.clock.now += MINUTE;
  const bob = player('bob');
  state = (await game.start(reqOf(world, bob))).state;
  state = await eatOne(world, 'bob', state, 'deadly');
  sitting = sittingIn(state);
  assert.equal(sitting.dead, true);
  assert.equal(sitting.points, 0);
  assert.equal(sitting.bitesLeft, 0);
  assert.equal(state.streak?.deaths, 1);
  assert.equal(state.streak?.daysSinceDeath, 0);
  assert.equal(state.streak?.streak, 1);
  const bobAgain = pick(world, state, 'safe');
  assert.ok(bobAgain !== null);
  assert.equal(
    (await game.eat(reqOf(world, bob), bobAgain)).eat.verdict,
    'dead'
  );

  // The dead may still call. Bob calls wrong: nothing to lose.
  const wrongOf = (): Rule => {
    const wrong = standingRules(foldOf(world, 1)).find(
      (rule) => !sameRule(rule, hidden)
    );
    assert.ok(wrong !== undefined);
    return wrong;
  };
  const bobGuess = wrongOf();
  const bobCall = await game.call(reqOf(world, bob), bobGuess);
  assert.deepEqual(bobCall.call, {
    verdict: 'ok',
    correct: false,
    pay: 0,
    lost: 0,
    standingBefore: bobCall.state.flush.standing + 1,
  });
  const struck = bobCall.state.flush.log.find((line) => line.kind === 'call');
  assert.ok(struck !== undefined && struck.kind === 'call');
  assert.equal(struck.correct, false);
  assert.equal(struck.struck?.sentence, describeRule(bobGuess));
  assert.equal(struck.eliminated, 1);
  assert.equal(
    (await game.call(reqOf(world, bob), wrongOf())).call.verdict,
    'already-called'
  );

  // --- cat banks a bite, then stakes it on a wrong call -------------------------
  world.clock.now += MINUTE;
  const cat = player('cat');
  state = (await game.start(reqOf(world, cat))).state;
  state = await eatOne(world, 'cat', state, 'safe');
  const catBank = sittingIn(state).banked;
  const catCall = await game.call(reqOf(world, cat), wrongOf());
  assert.equal(catCall.call.verdict, 'ok');
  sitting = sittingIn(catCall.state);
  assert.equal(sitting.called, true);
  assert.equal(sitting.callCorrect, false);
  assert.equal(sitting.lost, catBank - Math.floor(catBank / 2));
  assert.equal(sitting.banked, Math.floor(catBank / 2));
  assert.equal(sitting.points, Math.floor(catBank / 2));
  assert.equal(sitting.bitesLeft, 0);
  assert.equal(sitting.canCall, false);
  // A call ends the sitting.
  const catMore = pick(world, catCall.state, 'safe');
  assert.ok(catMore !== null);
  assert.equal(
    (await game.eat(reqOf(world, cat), catMore)).eat.verdict,
    'called'
  );
  assert.equal(catCall.state.streak?.points, Math.floor(catBank / 2));

  // --- dee is refused three times for free, then calls it right --------------
  world.clock.now += MINUTE;
  const dee = player('dee');
  assert.equal(
    (await game.call(reqOf(world, dee), hidden)).call.verdict,
    'no-sitting'
  );
  state = (await game.start(reqOf(world, dee))).state;
  // Not before a bite of her own: every call follows a tasting.
  const unfed = await game.call(reqOf(world, dee), hidden);
  assert.equal(unfed.call.verdict, 'eat-first');
  assert.equal(sittingIn(unfed.state).canCall, false);
  assert.equal(sittingIn(unfed.state).called, false);
  state = await eatOne(world, 'dee', state, 'safe');
  assert.equal(sittingIn(state).canCall, true);
  const deeBank = sittingIn(state).banked;
  // A rule of another form is no theory for today.
  const otherForm = theoryRules(1)[0];
  assert.ok(otherForm !== undefined);
  assert.equal(
    (await game.call(reqOf(world, dee), otherForm)).call.verdict,
    'not-a-theory'
  );
  // A theory the Log already contradicts is refused with the entry that does.
  const before = foldOf(world, 1);
  const dead = theoryRules(2).find(
    (rule) => guessStatus(before, rule) === 'ruled-out'
  );
  assert.ok(dead !== undefined);
  const ruledOut = await game.call(reqOf(world, dee), dead);
  assert.equal(ruledOut.call.verdict, 'ruled-out');
  assert.equal(sittingIn(ruledOut.state).called, false);
  // Bob's struck guess is ruled out too, and the line that did it is his call.
  const byBob = await game.call(reqOf(world, dee), bobGuess);
  assert.ok(byBob.call.verdict === 'ruled-out' && byBob.call.by !== null);
  assert.equal(byBob.call.by.kind, 'call');
  assert.equal(byBob.call.by.who.name, 'bob');

  const standingAtCall = foldOf(world, 1).standing.count;
  const right = await game.call(reqOf(world, dee), hidden);
  assert.deepEqual(right.call, {
    verdict: 'ok',
    correct: true,
    pay: callPay(standingAtCall),
    lost: 0,
    standingBefore: standingAtCall,
  });
  sitting = sittingIn(right.state);
  assert.equal(sitting.callCorrect, true);
  assert.equal(sitting.points, deeBank + callPay(standingAtCall));
  // A correct call is in the Log without its rule, and cracks nothing.
  const called = right.state.flush.log.at(-1);
  assert.ok(called !== undefined && called.kind === 'call');
  assert.equal(called.correct, true);
  assert.equal(called.struck, null);
  assert.equal(right.state.flush.standing, standingAtCall);
  assert.equal(right.state.flush.honours.calledIt?.who?.name, 'dee');
  assert.equal(right.state.board[0]?.name, 'dee');

  // --- mel sits down and eats one; she will be mid-sitting at the crack --------
  world.clock.now += MINUTE;
  const mel = player('mel');
  state = (await game.start(reqOf(world, mel))).state;
  state = await eatOne(world, 'mel', state, 'safe');
  const melBank = sittingIn(state).banked;

  // --- a crowd eats until the evidence leaves one theory ------------------------
  let crowd = 0;
  while (state.today.cracked === 0) {
    crowd += 1;
    assert.ok(crowd < 60, 'sixty foragers could not crack a flush');
    world.clock.now += MINUTE;
    const name = `crowd${crowd}`;
    state = (await game.start(reqOf(world, player(name)))).state;
    // Each eats the two most informative mushrooms that will not kill them.
    for (let bite = 0; bite < 2 && state.today.cracked === 0; bite++) {
      if (sittingIn(state).flush !== state.flush.flush) break;
      state = await eatOne(world, name, state, 'safe');
    }
  }

  // --- the page is stored, the Field Guide has a line, flush 2 is open ----------
  const meta = store.peekHash(KEYS.day(1));
  const pages = store.peekHash(KEYS.pages(1));
  const record = parsePageRecord(pages[PAGES.flush(1)]);
  assert.ok(record !== null);
  assert.ok(sameRule(record.rule, hidden));
  assert.equal(meta[DAY.closed(1)], '1');
  assert.ok(meta[DAY.open(2)] !== undefined);
  assert.equal(meta[DAY.open(3)], undefined);
  assert.deepEqual(store.peekZset(KEYS.guide), [
    { member: '1.1', score: 1001 },
  ]);
  // The kept page names nobody.
  assert.ok(!(pages[PAGES.flush(1)] ?? '').includes('t2_'));
  assert.ok(!(pages[PAGES.flush(1)] ?? '').includes('dee'));

  assert.equal(state.flush.flush, 2);
  assert.equal(state.flush.tier, flushTier('2026-12-09', 1, 2));
  assert.equal(state.flush.tier, 3);
  assert.equal(state.flush.log.length, 0);
  assert.equal(state.pages.length, 1);
  const page = state.pages[0];
  assert.ok(page !== undefined);
  assert.equal(page.sentence, describeRule(record.rule));
  assert.equal(page.honours.calledIt?.who?.name, 'dee');
  assert.equal(page.honours.calledIt?.standing, standingAtCall);
  assert.equal(page.honours.canary?.who?.name, 'bob');
  assert.equal(state.today.cracked, 1);
  assert.ok(state.today.dead >= page.dead + 1);

  // --- mel finishes her hand on the flush she began in ---------------------------
  state = (await game.patch(reqOf(world, mel))).state;
  sitting = sittingIn(state);
  assert.equal(state.flush.flush, 2);
  assert.equal(sitting.flush, 1);
  assert.equal(sitting.flushCracked, true);
  assert.equal(sitting.canCall, false);
  assert.equal(sitting.bitesLeft, 2);
  assert.equal(sitting.banked, melBank);
  const rowsBefore = rowsOf(world, 1).length;
  state = await eatOne(world, 'mel', state, 'safe');
  assert.equal(sittingIn(state).bites.length, 2);
  assert.equal(rowsOf(world, 1).length, rowsBefore + 1);
  assert.equal(rowsOf(world, 2).length, 0);
  // Her flush takes no more calls, even the right one.
  assert.equal(
    (await game.call(reqOf(world, mel), hidden)).call.verdict,
    'cracked'
  );
  // The stored page did not move.
  assert.equal(
    store.peekHash(KEYS.pages(1))[PAGES.flush(1)],
    pages[PAGES.flush(1)]
  );

  // --- a newcomer sits down at flush 2 --------------------------------------------
  const ned = player('ned');
  state = (await game.start(reqOf(world, ned))).state;
  assert.equal(sittingIn(state).flush, 2);
  assert.equal(sittingIn(state).tier, 3);

  // --- the books --------------------------------------------------------------------
  const guide = await game.guide(reqOf(world, ned), 0);
  assert.equal(guide.lines.length, 1);
  assert.equal(guide.next, null);
  assert.deepEqual(
    { day: guide.lines[0]?.day, flush: guide.lines[0]?.flush },
    { day: 1, flush: 1 }
  );
  assert.equal(guide.lines[0]?.sentence, page.sentence);
  const dayOne = await game.guideDay(reqOf(world, ned), 1);
  assert.equal(dayOne.guide.pages.length, 1);
  assert.equal(dayOne.guide.unsolved, null);

  const life = await game.lifelist(reqOf(world, mel));
  assert.deepEqual(
    life.lifelist.map((row) => row.species).sort((a, b) => a - b),
    sittingIn(life.state)
      .bites.map((b) => b.species)
      .sort((a, b) => a - b)
  );
  assert.ok(
    life.lifelist.every((row) => row.day === 1 && row.fate === 'lived')
  );

  // Every answer on the way here was checked for the open flushes' rules.
  assert.ok(world.checked.count > 50);
  assert.deepEqual(world.logs, []);
});

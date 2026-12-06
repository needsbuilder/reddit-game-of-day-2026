import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogLine, PatchState, SittingState } from '../../shared/api.ts';
import { ruleKills } from '../../shared/rules.ts';
import type { Rule } from '../../shared/rules.ts';
import { speciesIdFromIndices, traitIndices } from '../../shared/species.ts';
import {
  EMPTY_GUESS,
  accountOf,
  callPay,
  callRisk,
  cardFromPost,
  cardWithState,
  clerkFor,
  closedHow,
  crackedUnderYou,
  guessRule,
  guideFigures,
  handOf,
  landingFor,
  logRows,
  pastResultOf,
  shareHeld,
  sittingDone,
  tallyOf,
} from './model.ts';

// Slate (colour 3), ringed or bare (ring 0 / 1): ids built from trait indices.
const SLATE_BARE = speciesIdFromIndices([1, 3, 0, 0, 1, 0]);
const SLATE_RINGED = speciesIdFromIndices([1, 3, 0, 0, 0, 0]);
const OCHRE_BARE = speciesIdFromIndices([2, 1, 1, 1, 1, 1]);

const eatLine = (
  seq: number,
  who: { uid: string; name: string; oldTimer?: true },
  species: number,
  fate: 'lived' | 'died',
  extra: Partial<{ eliminated: number; standingBefore: number }> = {}
): LogLine => ({
  seq,
  kind: 'eat',
  who,
  species,
  fate,
  pay: fate === 'died' ? 0 : 3,
  eliminated: extra.eliminated ?? 0,
  standingBefore: extra.standingBefore ?? 20,
  ts: seq,
});

const sitting = (over: Partial<SittingState> = {}): SittingState => ({
  practice: false,
  flush: 1,
  tier: 2,
  hand: [SLATE_BARE, SLATE_RINGED, OCHRE_BARE, 5, 6],
  dots: [4, 2, 5, 3, 1],
  bites: [],
  bitesLeft: 3,
  dead: false,
  called: false,
  callCorrect: null,
  banked: 0,
  callPay: 0,
  lost: 0,
  points: 0,
  flushCracked: false,
  crackedBy: null,
  canCall: true,
  callStanding: null,
  practiceRule: null,
  shared: false,
  sharePending: false,
  canShare: false,
  shareText: null,
  ...over,
});

const HESTER = {
  uid: 'oldtimer:hester',
  name: 'Hester',
  oldTimer: true as const,
};
const YOU = { uid: 't2_you', name: 'you_there' };

const state = (over: Partial<PatchState> = {}): PatchState => ({
  now: 0,
  viewer: { kind: 'player', uid: YOU.uid, name: YOU.name, avatar: null },
  today: {
    day: 7,
    no: 7,
    date: '2026-12-09',
    weekday: 'Wednesday',
    baseTier: 2,
    cracked: 0,
    tastings: 3,
    fed: 2,
    dead: 1,
    postUrl: null,
  },
  post: { day: 7, isToday: true },
  flush: {
    flush: 1,
    tier: 2,
    announcement: "Today's rule concerns two traits, and needs both.",
    openedAt: 0,
    seeds: [
      eatLine(1, HESTER, SLATE_RINGED, 'lived', {
        eliminated: 10,
        standingBefore: 40,
      }),
    ],
    log: [
      eatLine(7, { uid: 't2_ann', name: 'ann' }, OCHRE_BARE, 'lived', {
        eliminated: 6,
        standingBefore: 30,
      }),
      eatLine(8, YOU, SLATE_BARE, 'died', {
        eliminated: 9,
        standingBefore: 24,
      }),
    ],
    standing: 15,
    tastings: 3,
    fed: 3,
    dead: 1,
    honours: { canary: null, calledIt: null },
    closing: false,
  },
  pages: [],
  practice: null,
  sitting: sitting(),
  guest: null,
  streak: { streak: 3, lastDay: 7, daysSinceDeath: 0, deaths: 1, points: 20 },
  oldTimers: [{ uid: HESTER.uid, name: 'Hester', deaths: 7 }],
  faces: { t2_ann: 'https://example.invalid/ann.png' },
  board: [],
  ...over,
});

test('the Log is newest first, numbered by position, with names as printed', () => {
  const rows = logRows(state());
  assert.deepEqual(
    rows.map((r) => [r.line, r.seq, r.who.name]),
    [
      [3, 8, 'u/you_there'],
      [2, 7, 'u/ann'],
      [1, 1, 'Hester'],
    ]
  );
  const [mine, ann, hester] = rows;
  assert.equal(mine?.who.you, true);
  assert.equal(ann?.who.avatar, 'https://example.invalid/ann.png');
  assert.equal(hester?.who.oldTimer, true);
  assert.equal(hester?.who.deaths, 7);
  assert.match(hester?.who.bio ?? '', /Widow/);
});

test('a death in the Log carries a remark; a survival does not', () => {
  const rows = logRows(state());
  assert.ok(rows[0]?.kind === 'eat' && rows[0].remark !== null);
  assert.ok(rows[1]?.kind === 'eat' && rows[1].remark === null);
  // The same row gets the same remark every time.
  assert.equal(
    logRows(state())[0]?.kind === 'eat' && logRows(state())[0]?.remark,
    rows[0]?.kind === 'eat' && rows[0].remark
  );
});

test("a guest's Log is the practice flush's, and their own bites are theirs", () => {
  const base = state();
  const practice = {
    ...base.flush,
    seeds: [eatLine(1, HESTER, OCHRE_BARE, 'lived')],
    log: [eatLine(7, { uid: 'guest', name: 'you' }, SLATE_BARE, 'died')],
  };
  const rows = logRows(state({ viewer: { kind: 'guest' }, practice }));
  assert.deepEqual(
    rows.map((r) => r.seq),
    [7, 1]
  );
  assert.equal(rows[1]?.kind === 'eat' && rows[1].species, OCHRE_BARE);
  assert.equal(rows[0]?.who.you, true);
  assert.equal(rows[0]?.who.name, 'a guest');
});

test('a filter keeps only tastings sharing the trait value', () => {
  const rows = logRows(state(), { trait: 'ring', value: 1 });
  assert.deepEqual(
    rows.map((r) => r.seq),
    [8, 7]
  );
});

test('the tally strikes the earlier counts of theories, oldest first', () => {
  assert.deepEqual(tallyOf(state().flush), {
    fed: 3,
    dead: 1,
    left: 15,
    was: [30, 24],
  });
  assert.deepEqual(tallyOf(state().flush, { fed: 9, dead: 4 }).fed, 9);
});

test('the hand pairs each figure with its dots and its bite', () => {
  const s = sitting({
    bites: [{ species: SLATE_RINGED, fate: 'lived', pay: 2 }],
  });
  const hand = handOf(s);
  assert.equal(hand[1]?.bite?.fate, 'lived');
  assert.equal(hand[0]?.bite, null);
  assert.equal(hand[2]?.dots, 5);
});

test('a sitting is done at death, after a call, or with no bites left', () => {
  assert.equal(sittingDone(sitting()), false);
  assert.equal(sittingDone(sitting({ dead: true })), true);
  assert.equal(sittingDone(sitting({ called: true })), true);
  assert.equal(sittingDone(sitting({ bitesLeft: 0 })), true);
});

test('where a visit lands', () => {
  const seen = { past: false, pages: new Set<string>() };
  assert.equal(landingFor(state({ sitting: null }), seen), 'start');
  assert.equal(landingFor(state(), seen), 'plate');
  assert.equal(
    landingFor(state({ sitting: sitting({ dead: true }) }), seen),
    'end'
  );
  const old = state({ post: { day: 5, isToday: false } });
  assert.equal(landingFor(old, seen), 'past');
  assert.equal(landingFor(old, { ...seen, past: true }), 'plate');
  const page = {
    day: 7,
    flush: 1,
    tier: 2 as const,
    rule: {
      tier: 2 as const,
      a: { trait: 'colour' as const, value: 3, has: true },
      b: { trait: 'ring' as const, value: 1, has: true },
    },
    sentence: 'Deadly if it is slate and has no ring.',
    tastings: 12,
    dead: 4,
    fed: 9,
    closedAt: 0,
    honours: { canary: null, calledIt: null },
  };
  const cracked = state({ pages: [page] });
  assert.equal(landingFor(cracked, seen), 'cracked');
  assert.equal(
    landingFor(cracked, { ...seen, pages: new Set(['7:1']) }),
    'plate'
  );
  // A sitting already under way goes back to its plate.
  const busy = state({
    pages: [page],
    sitting: sitting({
      bites: [{ species: 5, fate: 'lived', pay: 1 }],
      bitesLeft: 2,
    }),
  });
  assert.equal(landingFor(busy, seen), 'plate');
});

test('cracked while you were chewing: the sitting belongs to an older flush', () => {
  assert.equal(crackedUnderYou(state()), false);
  assert.equal(
    crackedUnderYou(state({ sitting: sitting({ flushCracked: true }) })),
    true
  );
  const moved = state();
  moved.flush = { ...moved.flush, flush: 2 };
  assert.equal(crackedUnderYou(moved), true);
  // A guest's practice sitting is never on the open flush, and never cracked under them.
  const practice = state({ sitting: sitting({ practice: true, flush: 1 }) });
  practice.flush = { ...practice.flush, flush: 3 };
  assert.equal(crackedUnderYou(practice), false);
});

test('how the flush closed: by you, mid-sitting, since, or just now', () => {
  const cracked = (over: Partial<SittingState>) =>
    state({
      sitting: sitting({ flushCracked: true, crackedBy: 'other', ...over }),
    });
  assert.equal(closedHow(state()), null);
  assert.equal(closedHow(cracked({ crackedBy: 'you' })), 'self');
  const bitten = { bites: [{ species: 5, fate: 'lived' as const, pay: 1 }] };
  // Bitten, still alive, bites left, no call: cracked while you were chewing.
  assert.equal(closedHow(cracked({ ...bitten, bitesLeft: 2 })), 'mid');
  // Nothing eaten yet: idle, not chewing, so it was cracked since.
  assert.equal(closedHow(cracked({ bitesLeft: 3 })), 'since');
  // Over before the crack: not interrupted by it.
  assert.equal(closedHow(cracked({ bitesLeft: 0 })), 'since');
  assert.equal(closedHow(cracked({ dead: true })), 'since');
  assert.equal(closedHow(cracked({ called: true })), 'since');
  const closing = state();
  closing.flush = { ...closing.flush, closing: true };
  assert.equal(closedHow(closing), 'closing');
  const practice = state({ sitting: sitting({ practice: true }) });
  practice.flush = { ...practice.flush, closing: true };
  assert.equal(closedHow(practice), null);
});

test('a guess becomes a rule only with every blank filled', () => {
  const a = { trait: 'colour' as const, value: 3, has: true };
  const b = { trait: 'ring' as const, value: 1, has: true };
  assert.equal(guessRule(2, EMPTY_GUESS), null);
  assert.equal(guessRule(2, { a, b: null, active: 'b' }), null);
  assert.deepEqual(guessRule(1, { a, b: null, active: 'a' }), { tier: 1, a });
  assert.deepEqual(guessRule(3, { a, b, active: 'b' }), { tier: 3, a, b });
  assert.equal(guessRule(2, { a, b: a, active: 'b' }), null);
});

test('the clerk: eat first, incomplete, refuted by a line, open, server refusals', () => {
  const s = state();
  assert.equal(clerkFor(s, EMPTY_GUESS, null).kind, 'eat-first');
  const ate = state({
    sitting: sitting({
      bites: [{ species: OCHRE_BARE, fate: 'lived', pay: 4 }],
      banked: 4,
    }),
  });
  assert.deepEqual(clerkFor(ate, EMPTY_GUESS, null), {
    kind: 'incomplete',
    blanks: 2,
    standing: 15,
  });
  // "slate and ringed" is refuted: Hester ate a slate ringed one and lived.
  const refuted = clerkFor(
    ate,
    {
      a: { trait: 'colour', value: 3, has: true },
      b: { trait: 'ring', value: 0, has: true },
      active: 'b',
    },
    null
  );
  assert.equal(refuted.kind, 'refuted');
  assert.ok(
    refuted.kind === 'refuted' && refuted.by.seq === 1 && refuted.line === 1
  );
  // "slate and bare" stands with this Log.
  const open = clerkFor(
    ate,
    {
      a: { trait: 'colour', value: 3, has: true },
      b: { trait: 'ring', value: 1, has: true },
      active: 'b',
    },
    null
  );
  assert.deepEqual(open, {
    kind: 'open',
    standing: 15,
    pay: callPay(15),
    lost: 2,
    banked: 4,
  });
  assert.equal(
    clerkFor(ate, EMPTY_GUESS, { verdict: 'not-a-theory' }).kind,
    'not-a-theory'
  );
  assert.equal(
    clerkFor(ate, EMPTY_GUESS, { verdict: 'ruled-out', by: null }).kind,
    'barred'
  );
  assert.equal(
    clerkFor(state({ viewer: { kind: 'guest' } }), EMPTY_GUESS, null).kind,
    'login'
  );
});

test('call pay and the stake follow the engine', () => {
  assert.equal(callPay(9), 17);
  assert.equal(callPay(2), 8);
  assert.equal(callRisk(4), 2);
  assert.equal(callRisk(5), 3);
  assert.equal(callRisk(0), 0);
});

test('the account: a death strikes what it took', () => {
  const s = state({
    sitting: sitting({
      bites: [
        { species: OCHRE_BARE, fate: 'lived', pay: 4 },
        { species: SLATE_BARE, fate: 'died', pay: 0 },
      ],
      dead: true,
      bitesLeft: 0,
    }),
  });
  const account = accountOf(s);
  assert.equal(account?.fate, 'died');
  assert.equal(account?.pointsWas, 4);
  assert.equal(account?.items.length, 2);
  assert.equal(account?.streak, 3);
});

test('the account: the call as the server tells it, never a guessed number', () => {
  const right = accountOf(
    state({
      sitting: sitting({
        bites: [{ species: OCHRE_BARE, fate: 'lived', pay: 3 }],
        called: true,
        callCorrect: true,
        callPay: 17,
        callStanding: 9,
        // The flush cracked after the call: the call line is gone from the
        // open flush, the standing is not.
        flushCracked: true,
        crackedBy: 'other',
      }),
    })
  );
  assert.deepEqual(right?.items[1], {
    kind: 'call-right',
    standing: 9,
    pay: 17,
  });
  assert.equal(right?.cracked, null);
  const unknown = accountOf(
    state({
      sitting: sitting({ called: true, callCorrect: true, callStanding: null }),
    })
  );
  assert.deepEqual(unknown?.items[0], {
    kind: 'call-right',
    standing: null,
    pay: 0,
  });
});

test("a guest's account tells the practice rule once it is given", () => {
  const guest = state({
    viewer: { kind: 'guest' },
    sitting: sitting({
      practice: true,
      dead: true,
      practiceRule: {
        rule: { tier: 1, a: { trait: 'ring', value: 1, has: true } },
        sentence: 'Deadly if it has no ring.',
      },
      canShare: true,
    }),
  });
  const account = accountOf(guest);
  assert.equal(account?.practiceRule, 'Deadly if it has no ring.');
  assert.equal(account?.canShare, false);
  assert.equal(accountOf(state())?.practiceRule, null);
});

test('the share line is printed only where Share is offered', () => {
  const line = 'Patch No. 7: ate 1 and lived, 3 points. Streak: 1 day.';
  const offered = accountOf(
    state({ sitting: sitting({ canShare: true, shareText: line }) })
  );
  assert.equal(offered?.shareText, line);
  // Switched off (or nothing to share): the line is not shown either.
  const off = accountOf(
    state({ sitting: sitting({ canShare: false, shareText: line }) })
  );
  assert.equal(off?.shareText, null);
  const guest = accountOf(
    state({
      viewer: { kind: 'guest' },
      sitting: sitting({ practice: true, canShare: true, shareText: line }),
    })
  );
  assert.equal(guest?.shareText, null);
});

test('a share held and not confirmed reads as in flight, never as shared', () => {
  const held = accountOf(state({ sitting: sitting({ sharePending: true }) }));
  assert.ok(held !== null);
  assert.equal(held.shared, false);
  assert.equal(shareHeld(held), 'in-flight');
  const done = accountOf(state({ sitting: sitting({ shared: true }) }));
  assert.ok(done !== null);
  assert.equal(shareHeld(done), 'shared');
  const none = accountOf(state({ sitting: sitting() }));
  assert.ok(none !== null);
  assert.equal(shareHeld(none), null);
});

test("a wrong call's row carries what it cost", () => {
  const s = state();
  s.flush = {
    ...s.flush,
    log: [
      ...s.flush.log,
      {
        seq: 9,
        kind: 'call',
        who: YOU,
        correct: false,
        pay: 0,
        eliminated: 1,
        standingBefore: 15,
        struck: {
          rule: { tier: 1, a: { trait: 'ring', value: 1, has: true } },
          sentence: 'Deadly if it has no ring.',
        },
        lost: 2,
        ts: 9,
      },
    ],
  };
  const row = logRows(s)[0];
  assert.equal(row?.kind, 'call');
  assert.equal(row?.remark, 'Two points the poorer.');
});

test('the feed card: from the post at once, then the live tally', () => {
  const card = cardFromPost({
    day: 7,
    no: 7,
    date: '2026-12-09',
    tier: 2,
    plate: [1, 2, 3, 4],
  });
  assert.equal(card.plate.length, 3);
  assert.equal(card.lately, null);
  const live = cardWithState(card, state());
  assert.equal(live.lately?.[0]?.who, 'u/you_there');
  assert.equal(live.lately?.[0]?.fate, 'died');
  // Today's card speaks of the open flush: its own tally and its form.
  assert.equal(live.tally?.fed, 3);
  assert.equal(live.form, state().flush.announcement);
  assert.equal(live.old, null);
  const old = cardWithState({ ...card, no: 5 }, state());
  assert.deepEqual(old.old, { todayNo: 7 });
});

test('an earlier day in one line: its first rule and the plate judged by it', () => {
  const rule: Rule = { tier: 1, a: { trait: 'ring', value: 1, has: true } };
  const result = pastResultOf([SLATE_BARE, SLATE_RINGED], {
    pages: [
      {
        day: 5,
        flush: 1,
        tier: 1,
        rule,
        sentence: 'Deadly if it has no ring.',
        tastings: 19,
        dead: 6,
        fed: 12,
        closedAt: 0,
        honours: { canary: null, calledIt: null },
      },
    ],
    unsolved: null,
  });
  assert.deepEqual(result?.fates, ['died', 'lived']);
  assert.deepEqual(result?.record, { tastings: 19, dead: 6 });
});

test('the field-guide figures differ only in the trait that mattered', () => {
  const rules: Rule[] = [
    { tier: 1, a: { trait: 'cap', value: 2, has: false } },
    {
      tier: 2,
      a: { trait: 'colour', value: 3, has: true },
      b: { trait: 'ring', value: 1, has: true },
    },
    {
      tier: 3,
      a: { trait: 'marks', value: 1, has: true },
      b: { trait: 'under', value: 2, has: false },
    },
  ];
  for (const rule of rules) {
    for (const seed of [0, 517, 1439]) {
      const [a, b] = guideFigures(rule, seed);
      assert.ok(a !== undefined && b !== undefined);
      assert.equal(ruleKills(rule, a.species), true);
      assert.equal(ruleKills(rule, b.species), false);
      const differ = traitIndices(a.species).filter(
        (v, i) => v !== traitIndices(b.species)[i]
      );
      assert.equal(differ.length, 1);
    }
  }
});

test('given how drawings look, the field-guide pair is the most alike', () => {
  const rule: Rule = { tier: 1, a: { trait: 'ring', value: 1, has: true } };
  // A look that only cares about the cap trait: the pair keeps the seed's
  // cap when it can, and any pair it gives still differs in one trait.
  const look = (id: number): readonly number[] => [
    traitIndices(id)[0] ?? 0,
    (traitIndices(id)[2] ?? 0) * 10,
  ];
  const [a, b] = guideFigures(rule, 517, look);
  assert.ok(a !== undefined && b !== undefined);
  assert.deepEqual(look(a.species), look(b.species));
  assert.equal(
    traitIndices(a.species).filter((v, i) => v !== traitIndices(b.species)[i])
      .length,
    1
  );
});

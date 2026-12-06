// The offline validator: every generated day is checked before anyone plays
// it. 3 installations x 30 consecutive days x 8 flushes (720 flushes, mostly
// tier 3 because every flush from the third on is tier 3), plus the first two
// flushes of 120 more days so tiers 1 and 2 are covered as thoroughly.
//
// The checks are written against the spec, not against the generator: each
// one recomputes what it needs from species ids and the shared rule grammar.
//
// Hands are dealt from the Log of the moment, so they are checked twice: at
// the opening (50 players per flush) and at every Log state on the way to the
// crack. Both times the standing theories, the dots and the promises are
// worked out here the slow way, and the dealer's ignorance of the hidden rule
// is tested by putting another standing theory in its place.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EatEntry, LogEntry } from '../../shared/log.ts';
import { OLD_TIMERS } from '../../shared/oldtimers.ts';
import {
  describeRule,
  ruleKills,
  ruleLiterals,
  ruleTraits,
  traitSlot,
} from '../../shared/rules.ts';
import type { Rule, Tier } from '../../shared/rules.ts';
import { SPECIES_COUNT, traitIndices } from '../../shared/species.ts';
import { seedSearchOf } from './flush.ts';
import { RELAXATIONS, dealHandReport } from './hand.ts';
import {
  DRIP_UNTIL,
  FIRST_PLAYER_SEQ,
  MAX_SEEDS,
  OLD_TIMER_DRIP_MAX,
  SEED_BAND,
  checkTasting,
  dealHand,
  eatPay,
  foldFlush,
  isTheory,
  judgeTasting,
  nextOldTimerTasting,
  openFlush,
  parseHand,
  parseOpenedFlush,
  sittingOf,
  theoryRules,
} from './index.ts';
import type { FlushRef, OpenedFlush } from './index.ts';

const NOW = 1_800_000_000_000;
const INSTALLS = [
  { salt: 'validate-alpha-5f1c9d2e7ab34c06e8', launch: '2026-12-07' }, // a Monday
  { salt: 'validate-beta-0b7e4a91c3d25f68aa1', launch: '2026-12-09' }, // a Wednesday
  { salt: 'validate-gamma-9c2d6f03b1e847a5d4', launch: '2027-01-02' }, // a Saturday
];
const DAYS = 30;
const FLUSHES = 8;
const UIDS = 50;

const refs: FlushRef[] = [];
for (const install of INSTALLS) {
  for (let day = 1; day <= DAYS; day++) {
    for (let flush = 1; flush <= FLUSHES; flush++)
      refs.push({ ...install, day, flush });
  }
}
const [first] = INSTALLS;
for (let day = DAYS + 1; first !== undefined && day <= DAYS + 120; day++) {
  for (let flush = 1; flush <= 2; flush++) refs.push({ ...first, day, flush });
}

const opened = new Map<string, OpenedFlush>();
const open = (ref: FlushRef): OpenedFlush => {
  const key = `${ref.salt} ${ref.day} ${ref.flush}`;
  let flush = opened.get(key);
  if (flush === undefined) {
    flush = openFlush(ref, NOW);
    opened.set(key, flush);
  }
  return flush;
};

const label = (ref: FlushRef): string =>
  `${ref.salt} day ${ref.day} flush ${ref.flush}: ${describeRule(open(ref).rule)}`;

// --- independent re-derivations ---------------------------------------------------

const DAY_MS = 86_400_000;
const WEEKDAY_TIER = [3, 1, 1, 2, 2, 2, 3]; // Sunday first

const expectedTier = (ref: FlushRef): number => {
  const weekday = new Date(
    Date.parse(`${ref.launch}T00:00:00Z`) + (ref.day - 1) * DAY_MS
  ).getUTCDay();
  return Math.min(3, (WEEKDAY_TIER[weekday] ?? 0) + ref.flush - 1);
};

const differingTraits = (a: number, b: number): number => {
  const x = traitIndices(a);
  const y = traitIndices(b);
  return x.filter((value, slot) => value !== y[slot]).length;
};

// Which species a rule kills, worked out from the grammar alone.
const signatures = new Map<string, string>();
const signature = (rule: Rule): string => {
  const key = JSON.stringify(rule);
  let sig = signatures.get(key);
  if (sig === undefined) {
    sig = '';
    for (let id = 0; id < SPECIES_COUNT; id++)
      sig += ruleKills(rule, id) ? '1' : '0';
    signatures.set(key, sig);
  }
  return sig;
};
const sameRule = (a: Rule, b: Rule): boolean => signature(a) === signature(b);

const samePair = (a: Rule, b: Rule): boolean => {
  const x = ruleTraits(a);
  const y = ruleTraits(b);
  return x.length === 2 && y.length === 2 && y.every((t) => x.includes(t));
};

// The theories a flush is publicly known not to hide, from the design alone:
// the pair of traits of the flush before it, the rules the day has already
// used at this tier, and (for a first flush) yesterday's first rule.
const expectedBarred = (ref: FlushRef): Rule[] => {
  const { tier } = open(ref);
  const earlier: Rule[] = [];
  let previous: Rule | null = null;
  if (ref.flush === 1) {
    if (ref.day > 1) earlier.push(open({ ...ref, day: ref.day - 1 }).rule);
  } else {
    for (let flush = 1; flush < ref.flush; flush++) {
      earlier.push(open({ ...ref, flush }).rule);
    }
    previous = open({ ...ref, flush: ref.flush - 1 }).rule;
  }
  return theoryRules(tier).filter(
    (theory) =>
      (previous !== null && samePair(theory, previous)) ||
      earlier.some((rule) => rule.tier === tier && sameRule(rule, theory))
  );
};

const THEORIES: Record<Tier, Rule[]> = {
  1: theoryRules(1),
  2: theoryRules(2),
  3: theoryRules(3),
};

// The theories that agree with every tasting so far (the seeds and `rows`),
// the slow way. (The rows written below are all tastings: no calls.)
const standingAfter = (ref: FlushRef, rows: readonly LogEntry[]): Rule[] => {
  const { tier, seeds, barred } = open(ref);
  const tastings = [...seeds, ...rows].filter((e) => e.kind === 'eat');
  return THEORIES[tier].filter(
    (theory) =>
      !barred.some((rule) => sameRule(rule, theory)) &&
      tastings.every(
        (s) => ruleKills(theory, s.species) === (s.fate === 'died')
      )
  );
};
const standingAfterSeeds = (ref: FlushRef): Rule[] => standingAfter(ref, []);

// The dots on a tag: 1 + round(4 x H(p)), p the share of standing theories
// that condemn the species.
const dotsOf = (standing: readonly Rule[], id: number): number => {
  const p = standing.filter((t) => ruleKills(t, id)).length / standing.length;
  const h =
    p <= 0 || p >= 1 ? 0 : -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p));
  return 1 + Math.round(4 * h);
};

// If `truth` is the rule, can some three bites from this hand, in some
// order, leave it the only theory standing? Every order, stopping at death.
const canFinish = (
  standing: readonly Rule[],
  truth: Rule,
  hand: readonly number[]
): boolean => {
  const after = (order: readonly number[]): number => {
    let left = [...standing];
    for (const id of order) {
      const died = ruleKills(truth, id);
      left = left.filter((theory) => ruleKills(theory, id) === died);
      if (died) break;
    }
    return left.length;
  };
  return hand.some((a) =>
    hand.some((b) =>
      hand.some((c) => a !== b && a !== c && b !== c && after([a, b, c]) === 1)
    )
  );
};

// Every promise a hand makes (hand.ts), checked against the hidden rule,
// the standing theories and the species already in the Log.
const checkHand = (
  hand: readonly number[],
  facts: { rule: Rule; standing: readonly Rule[]; eaten: readonly number[] },
  where: string
): void => {
  assert.equal(hand.length, 5, where);
  assert.equal(new Set(hand).size, 5, where);
  for (const id of hand) {
    assert.ok(Number.isInteger(id) && id >= 0 && id < SPECIES_COUNT, where);
    assert.equal(facts.eaten.includes(id), false, `already eaten: ${where}`);
  }
  const deadly = hand.filter((id) => ruleKills(facts.rule, id)).length;
  assert.ok(deadly >= 1, `no deadly: ${where}`);
  assert.ok(5 - deadly >= 2, `fewer than two safe: ${where}`);
  // And the same under every theory still standing, so that the hand says
  // nothing about which of them is the rule.
  for (const theory of facts.standing) {
    const n = hand.filter((id) => ruleKills(theory, id)).length;
    assert.ok(
      n >= 1 && n <= 3,
      `${n} deadly under "${describeRule(theory)}": ${where}`
    );
  }
  // Never a dull plate while more than one theory stands.
  if (facts.standing.length > 1) {
    const rich = hand.filter((id) => dotsOf(facts.standing, id) >= 3).length;
    assert.ok(rich >= 2, `${rich} mushrooms of 3 dots or more: ${where}`);
  }
  // Late in a flush the plate can finish the job, whichever of the standing
  // theories is the rule (so the promise tells them apart no better than
  // the Log does).
  if (facts.standing.length >= 2 && facts.standing.length <= DRIP_UNTIL) {
    for (const truth of facts.standing) {
      assert.ok(
        canFinish(facts.standing, truth, hand),
        `no three bites single out "${describeRule(truth)}": ${where}`
      );
    }
  }
  assert.ok(
    hand.some((id) =>
      facts.eaten.some((other) => differingTraits(id, other) <= 3)
    ),
    `nothing shares three traits with the Log: ${where}`
  );
  for (let i = 0; i < hand.length; i++) {
    for (let j = i + 1; j < hand.length; j++) {
      assert.ok(
        differingTraits(hand[i] ?? 0, hand[j] ?? 0) >= 2,
        `two differ in one trait: ${where}`
      );
    }
  }
};

// At least two seed tastings share a value this rule condemns, and every
// seed tasting with that value died.
const showsDeathPattern = (rule: Rule, seeds: readonly EatEntry[]): boolean =>
  ruleLiterals(rule)
    .filter((literal) => literal.has)
    .some((literal) => {
      const slot = traitSlot(literal.trait);
      const sharing = seeds.filter(
        (s) => traitIndices(s.species)[slot] === literal.value
      );
      return sharing.length >= 2 && sharing.every((s) => s.fate === 'died');
    });

const fates = (seeds: readonly EatEntry[]): boolean[] =>
  seeds.map((s) => s.fate === 'died');

// --- the checks -----------------------------------------------------------------

test('the validation set covers every tier well', () => {
  const counts: Record<Tier, number> = { 1: 0, 2: 0, 3: 0 };
  for (const ref of refs) counts[open(ref).tier] += 1;
  assert.equal(refs.length, 3 * 30 * 8 + 240);
  assert.ok(counts[1] >= 60, `tier 1: ${counts[1]}`);
  assert.ok(counts[2] >= 150, `tier 2: ${counts[2]}`);
  assert.ok(counts[3] >= 600, `tier 3: ${counts[3]}`);
});

test('tiers follow the calendar', () => {
  for (const ref of refs) {
    const { tier, rule } = open(ref);
    assert.equal(tier, expectedTier(ref), label(ref));
    assert.equal(rule.tier, tier, label(ref));
    assert.ok(isTheory(tier, rule), label(ref));
  }
});

test('the stored record of every flush reads back whole', () => {
  for (const ref of refs) {
    const flush = open(ref);
    assert.deepEqual(
      parseOpenedFlush(JSON.parse(JSON.stringify(flush))),
      flush,
      label(ref)
    );
  }
});

test('seeds: 3 to 6 old-timer tastings, judged by the rule, a death and a survival', () => {
  const oldTimers = new Set(OLD_TIMERS.map((o) => o.uid));
  for (const ref of refs) {
    const { rule, seeds } = open(ref);
    // Two seeds is what the generator's last resort returns; it must never
    // have been needed.
    assert.equal(seedSearchOf(ref).fallback, false, label(ref));
    assert.ok(seeds.length >= 3 && seeds.length <= MAX_SEEDS, label(ref));
    assert.equal(
      new Set(seeds.map((s) => s.species)).size,
      seeds.length,
      label(ref)
    );
    const dead = new Set<string>();
    seeds.forEach((seed, i) => {
      assert.equal(seed.seq, i + 1, label(ref));
      assert.equal(seed.kind, 'eat');
      assert.equal(seed.who.oldTimer, true, label(ref));
      assert.ok(oldTimers.has(seed.who.uid), label(ref));
      assert.equal(
        seed.fate === 'died',
        ruleKills(rule, seed.species),
        label(ref)
      );
      // The dead eat nothing more in this flush.
      assert.equal(dead.has(seed.who.uid), false, label(ref));
      if (seed.fate === 'died') dead.add(seed.who.uid);
    });
    assert.ok(fates(seeds).includes(true), `no seed death: ${label(ref)}`);
    assert.ok(fates(seeds).includes(false), `no seed survival: ${label(ref)}`);
    // Two of the six are left alive to go on tasting.
    assert.ok(dead.size <= OLD_TIMERS.length - 2, label(ref));
  }
});

test('seeds leave the standing theories inside the band, the hidden rule among them', () => {
  for (const ref of refs) {
    const flush = open(ref);
    const { tier, rule, seeds } = flush;
    const fold = foldFlush(flush, []);
    const band = SEED_BAND[tier];
    assert.ok(
      fold.standing.count >= band.min && fold.standing.count <= band.max,
      `${fold.standing.count} standing: ${label(ref)}`
    );
    assert.equal(fold.cracked, false, label(ref));
    assert.equal(fold.contradicted, false, label(ref));
    assert.ok(
      fold.steps.every((s) => !s.voided),
      label(ref)
    );
    const agreeing = standingAfterSeeds(ref);
    assert.equal(fold.standing.count, agreeing.length, label(ref));
    assert.equal(
      agreeing.filter((theory) => sameRule(theory, rule)).length,
      1,
      label(ref)
    );
    // Seed pay is what the fold says each bite was worth at the time.
    assert.deepEqual(
      seeds.map((s) => s.pay),
      fold.steps.map((s) => s.pay),
      label(ref)
    );
    for (const seed of seeds) {
      assert.equal(seed.pay === 0, seed.fate === 'died', label(ref));
    }
  }
});

test('seeds already show a death pattern on a trait value the rule condemns', () => {
  for (const ref of refs) {
    const { rule, seeds } = open(ref);
    assert.ok(showsDeathPattern(rule, seeds), label(ref));
  }
});

test('the way seeds are made tells a reader nothing the standing count hides', () => {
  // The source is public. If some standing theory could not have produced a
  // seed set with this pattern, a reader could cross it off and call with
  // more "theories standing" than there really are.
  for (const ref of refs) {
    const { seeds } = open(ref);
    for (const theory of standingAfterSeeds(ref)) {
      assert.ok(
        showsDeathPattern(theory, seeds),
        `${label(ref)} leaves "${describeRule(theory)}"`
      );
    }
  }
});

test('no flush repeats the pair of traits of the one before it, nor a day its own rules', () => {
  for (const ref of refs) {
    if (ref.flush === 1) continue;
    const { rule } = open(ref);
    const before = open({ ...ref, flush: ref.flush - 1 }).rule;
    assert.ok(
      !samePair(rule, before),
      `${label(ref)} follows "${describeRule(before)}"`
    );
    for (let earlier = 1; earlier < ref.flush; earlier++) {
      const other = open({ ...ref, flush: earlier }).rule;
      assert.ok(
        !sameRule(rule, other),
        `${label(ref)} repeats flush ${earlier}`
      );
    }
  }
});

test("a day's first rule is never the previous day's first rule", () => {
  for (const ref of refs) {
    if (ref.flush !== 1 || ref.day === 1) continue;
    const { rule } = open(ref);
    const yesterday = open({ ...ref, day: ref.day - 1 }).rule;
    assert.ok(!sameRule(rule, yesterday), label(ref));
  }
});

test('barred is exactly what the published pages exclude, never the hidden rule', () => {
  let some = 0;
  for (const ref of refs) {
    const { rule, barred } = open(ref);
    assert.deepEqual(
      barred.map(describeRule).sort(),
      expectedBarred(ref).map(describeRule).sort(),
      label(ref)
    );
    assert.ok(!barred.some((r) => sameRule(r, rule)), label(ref));
    some += barred.length;
  }
  assert.ok(some > 0);
});

test(`hands at the opening: ${UIDS} players per flush, every promise`, () => {
  let hands = 0;
  for (const ref of refs) {
    const flush = open(ref);
    const fold = foldFlush(flush, []);
    const facts = {
      rule: flush.rule,
      standing: standingAfterSeeds(ref),
      eaten: flush.seeds.map((s) => s.species),
    };
    for (let u = 0; u < UIDS; u++) {
      const uid = `t2_player${u}`;
      const deal = dealHandReport(fold, { ...ref, uid });
      const where = `${label(ref)} ${uid}`;
      // At the opening the dealer never has to give anything up.
      assert.equal(deal.relaxed, 0, where);
      checkHand(deal.hand, facts, where);
      hands += 1;
    }
    // A refresh never rerolls, and the stored hand reads back whole.
    const again = dealHand(foldFlush(flush, []), { ...ref, uid: 't2_player0' });
    assert.deepEqual(again, dealHand(fold, { ...ref, uid: 't2_player0' }));
    assert.deepEqual(parseHand(JSON.parse(JSON.stringify(again))), again);
  }
  assert.equal(hands, refs.length * UIDS);
});

test('every flush cracks from hands dealt along the way, each keeping every promise', () => {
  const WATCHERS = 4;
  const relaxed = RELAXATIONS.map(() => 0);
  let most = 0;
  let hands = 0;
  let nearTheEnd = 0;
  for (const ref of refs) {
    const flush = open(ref);
    const rows: LogEntry[] = [];
    let fold = foldFlush(flush, rows);
    let players = 0;
    while (!fold.cracked) {
      players += 1;
      assert.ok(players <= 300, `not cracked by 300 players: ${label(ref)}`);
      const facts = {
        rule: flush.rule,
        standing: standingAfter(ref, rows),
        eaten: [...flush.seeds, ...rows].flatMap((e) =>
          e.kind === 'eat' ? [e.species] : []
        ),
      };
      assert.equal(fold.standing.count, facts.standing.length, label(ref));
      if (facts.standing.length <= 4) nearTheEnd += 1;
      // Everyone who sits down at this moment gets a hand that keeps every
      // promise against the Log as it now stands.
      const uid = `t2_cracker${players}`;
      const seats = [uid];
      for (let w = 0; w < WATCHERS; w++) seats.push(`t2_seat${players}_${w}`);
      for (const seat of seats) {
        const deal = dealHandReport(fold, { ...ref, uid: seat });
        const where = `${label(ref)} ${seat} after ${rows.length} rows`;
        relaxed[deal.relaxed] = (relaxed[deal.relaxed] ?? 0) + 1;
        hands += 1;
        // The last step would break the promise of 2 safe and 1 deadly.
        assert.ok(deal.relaxed < RELAXATIONS.length - 1, where);
        if (deal.relaxed === 0) checkHand(deal.hand, facts, where);
      }
      // Each player eats the one mushroom in their hand that pays most. They
      // know nothing the Log does not say, and the plate is never dull.
      const standing = fold.standing;
      const hand = dealHand(fold, { ...ref, uid });
      const best = hand
        .map((id) => ({ id, pay: eatPay(id, standing) }))
        .sort((a, b) => b.pay - a.pay)[0];
      assert.ok(best !== undefined && best.pay >= 3, label(ref));
      assert.equal(best.pay, dotsOf(facts.standing, best.id), label(ref));
      assert.equal(checkTasting(sittingOf(fold, uid), hand, best.id), 'ok');
      rows.push(
        judgeTasting({
          rule: flush.rule,
          before: fold,
          seq: MAX_SEEDS + rows.length + 1,
          who: { uid, name: uid },
          species: best.id,
          ts: NOW,
        })
      );
      fold = foldFlush(flush, rows);
    }
    most = Math.max(most, players);
    assert.equal(fold.standing.count, 1, label(ref));
    assert.equal(fold.contradicted, false, label(ref));
    assert.ok(
      fold.survivor !== null && sameRule(fold.survivor, flush.rule),
      label(ref)
    );
    assert.ok(rows[0] === undefined || rows[0].seq === FIRST_PLAYER_SEQ);
    assert.ok(
      fold.crackedAt !== null && fold.crackedAt.seq === MAX_SEEDS + rows.length,
      label(ref)
    );
  }
  assert.ok(most > 0);
  assert.ok(nearTheEnd > refs.length / 2, 'hands were dealt late in a flush');
  // How often the dealer gave way, by step. Measured: never.
  assert.deepEqual(
    relaxed.slice(1),
    RELAXATIONS.slice(1).map(() => 0)
  );
  assert.equal(relaxed[0], hands);
});

test('the dealer sees only the public record: another hidden rule, the same hands', () => {
  // Hands are built from the fold, and the fold from seeds, rows and barred.
  // Put any other standing theory in the hidden rule's place and every hand
  // must come out the same, at the opening and after a few bites. If it did
  // not, pooled hands would tell the theories apart with nobody eating.
  let swaps = 0;
  for (const [i, ref] of refs.entries()) {
    if (i % 3 !== 0) continue;
    const flush = open(ref);
    const rows: LogEntry[] = [];
    for (let stage = 0; stage < 3; stage++) {
      const fold = foldFlush(flush, rows);
      if (fold.cracked) break;
      const others = standingAfter(ref, rows).filter(
        (theory) => !sameRule(theory, flush.rule)
      );
      assert.ok(others.length >= 1, label(ref));
      for (const other of [others[0], others[others.length - 1]]) {
        assert.ok(other !== undefined);
        const forged = foldFlush({ ...flush, rule: other }, rows);
        for (let u = 0; u < 4; u++) {
          const key = { ...ref, uid: `t2_swap${stage}_${u}` };
          assert.deepEqual(
            dealHand(forged, key),
            dealHand(fold, key),
            `${label(ref)} with "${describeRule(other)}" hidden instead`
          );
        }
        swaps += 1;
      }
      // One more bite, by whoever sits down next.
      const uid = `t2_swapper${stage}`;
      const [bite] = dealHand(fold, { ...ref, uid });
      assert.ok(bite !== undefined);
      rows.push(
        judgeTasting({
          rule: flush.rule,
          before: fold,
          seq: MAX_SEEDS + rows.length + 1,
          who: { uid, name: uid },
          species: bite,
          ts: NOW,
        })
      );
    }
  }
  assert.ok(swaps > refs.length / 2);
});

test('left alone, the old-timers bring every flush down to a few theories and never crack it', () => {
  let reached = 0;
  let most = 0;
  for (const ref of refs) {
    const flush = open(ref);
    const rows: LogEntry[] = [];
    for (let k = 1; k <= OLD_TIMER_DRIP_MAX; k++) {
      const tasting = nextOldTimerTasting(flush, ref, k, rows, {
        mayCrack: false,
      });
      if (tasting === null) continue;
      assert.equal(tasting.who.oldTimer, true, label(ref));
      rows.push(
        judgeTasting({
          rule: flush.rule,
          before: foldFlush(flush, rows),
          seq: MAX_SEEDS + rows.length + 1,
          who: tasting.who,
          species: tasting.species,
          ts: NOW,
        })
      );
      const fold = foldFlush(flush, rows);
      assert.equal(fold.cracked, false, label(ref));
      assert.equal(fold.contradicted, false, label(ref));
      assert.ok(
        fold.steps.every((step) => !step.voided),
        label(ref)
      );
    }
    const end = foldFlush(flush, rows);
    assert.ok(end.standing.count >= 2, label(ref));
    if (end.standing.count <= DRIP_UNTIL) reached += 1;
    else {
      // The only other way for a drip to end: nobody left to eat.
      assert.ok(
        OLD_TIMERS.every((o) => end.sittings.get(o.uid)?.dead === true),
        `${end.standing.count} standing and somebody alive: ${label(ref)}`
      );
    }
    most = Math.max(most, rows.length);
    // And the visitor who comes next finds a plate worth sitting down to.
    const hand = dealHand(end, { ...ref, uid: 't2_visitor' });
    checkHand(
      hand,
      {
        rule: flush.rule,
        standing: standingAfter(ref, rows),
        eaten: [...flush.seeds, ...rows].flatMap((e) =>
          e.kind === 'eat' ? [e.species] : []
        ),
      },
      `${label(ref)} after the drip`
    );
  }
  assert.ok(reached >= 0.97 * refs.length, `${reached} of ${refs.length}`);
  assert.ok(most < OLD_TIMER_DRIP_MAX, `a drip of ${most} tastings`);
});

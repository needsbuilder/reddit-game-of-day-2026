// The offline validator: every generated day is checked before anyone plays
// it. 3 installations x 30 consecutive days x 8 flushes (720 flushes, mostly
// tier 3 because every flush from the third on is tier 3), plus the first two
// flushes of 120 more days so tiers 1 and 2 are covered as thoroughly.
//
// The checks are written against the spec, not against the generator: each
// one recomputes what it needs from species ids and the shared rule grammar.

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
import { dealHandReport } from './hand.ts';
import {
  FIRST_PLAYER_SEQ,
  MAX_SEEDS,
  SEED_BAND,
  checkTasting,
  dealHand,
  eatPay,
  foldFlush,
  isTheory,
  judgeTasting,
  openFlush,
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

// The theories that agree with every seed tasting, the slow way.
const standingAfterSeeds = (ref: FlushRef): Rule[] => {
  const { tier, seeds, barred } = open(ref);
  return theoryRules(tier).filter(
    (theory) =>
      !barred.some((rule) => sameRule(rule, theory)) &&
      seeds.every((s) => ruleKills(theory, s.species) === (s.fate === 'died'))
  );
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

test(`hands: ${UIDS} players per flush, every constraint`, () => {
  let hands = 0;
  for (const ref of refs) {
    const flush = open(ref);
    const { rule, seeds } = flush;
    const seedSpecies = seeds.map((s) => s.species);
    const standing = standingAfterSeeds(ref);
    for (let u = 0; u < UIDS; u++) {
      const uid = `t2_player${u}`;
      const deal = dealHandReport(flush, { ...ref, uid });
      const hand = deal.hand;
      const where = `${label(ref)} ${uid}`;
      // The last resort deals against the hidden rule alone, and such a hand
      // gives the rule away a little. It must never have been needed.
      assert.equal(deal.lastResort, false, where);
      assert.equal(hand.length, 5, where);
      assert.equal(new Set(hand).size, 5, where);
      for (const id of hand) {
        assert.ok(Number.isInteger(id) && id >= 0 && id < SPECIES_COUNT, where);
        assert.equal(
          seedSpecies.includes(id),
          false,
          `a seed species: ${where}`
        );
      }
      const deadly = hand.filter((id) => ruleKills(rule, id)).length;
      assert.ok(deadly >= 1, `no deadly: ${where}`);
      assert.ok(5 - deadly >= 2, `fewer than two safe: ${where}`);
      // And the same under every theory still standing, so that the hand
      // says nothing about which of them is the rule.
      for (const theory of standing) {
        const n = hand.filter((id) => ruleKills(theory, id)).length;
        assert.ok(
          n >= 1 && n <= 3,
          `${n} deadly under "${describeRule(theory)}": ${where}`
        );
      }
      assert.ok(
        hand.some((id) =>
          seedSpecies.some((seed) => differingTraits(id, seed) <= 3)
        ),
        `nothing shares three traits with a seed: ${where}`
      );
      for (let i = 0; i < hand.length; i++) {
        for (let j = i + 1; j < hand.length; j++) {
          assert.ok(
            differingTraits(hand[i] ?? 0, hand[j] ?? 0) >= 2,
            `two differ in one trait: ${where}`
          );
        }
      }
      hands += 1;
    }
    // A refresh never rerolls.
    assert.deepEqual(
      dealHand(flush, { ...ref, uid: 't2_player0' }),
      dealHand(flush, { ...ref, uid: 't2_player0' })
    );
  }
  assert.equal(hands, refs.length * UIDS);
});

test('every flush can be cracked from dealt hands, and cracks on the hidden rule', () => {
  let most = 0;
  for (const ref of refs) {
    const flush = open(ref);
    const rows: LogEntry[] = [];
    let fold = foldFlush(flush, rows);
    let players = 0;
    while (!fold.cracked) {
      players += 1;
      assert.ok(players <= 300, `not cracked by 300 players: ${label(ref)}`);
      const uid = `t2_cracker${players}`;
      // Each player eats the one mushroom in their hand that would pay most,
      // if any still pays more than 1. They know nothing the Log does not say.
      const standing = fold.standing;
      const hand = dealHand(flush, { ...ref, uid });
      const best = hand
        .map((id) => ({ id, pay: eatPay(id, standing) }))
        .sort((a, b) => b.pay - a.pay)[0];
      if (best === undefined || best.pay === 1) continue;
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
});

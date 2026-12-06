// Opening a flush: which rule is hidden, and what the old-timers ate before
// anyone arrived. Deterministic in (salt, launch, day, flush); server-only.
//
// openFlush is called once per flush. Its result, the OpenedFlush record, is
// stored (hSetNX) and is from then on the only description of that flush:
// tastings are judged by its rule, and its seeds are the first entries of
// the Log without ever being written as Log rows. A deploy that changes this
// generator mid-day therefore changes nothing for a flush that is already
// open. (Hands are dealt from the fold of the Log, not from this record:
// hand.ts.)
//
// The rule
//   Drawn from the tier's theory set with a stream keyed by the salt. Two
//   constraints, recomputed from earlier picks rather than stored:
//     - flush n does not use the same pair of traits as flush n-1 of the same
//       day, and does not repeat a rule the day has already used in its
//       current round. A round ends, and the next flush starts a new one
//       with every rule of the tier back in play, when fewer than
//       MIN_ROUND_POOL of the tier's rules are left unused in it: so a busy
//       day never opens a flush with only a handful of theories left (a flush
//       that opened with one would be cracked before anyone ate);
//     - flush 1 does not repeat the previous day's flush 1 rule.
//   Anyone can apply these to the field-guide pages already published, so the
//   rules they exclude are known to everybody before the first tasting. They
//   are listed in OpenedFlush.barred and the fold starts without them:
//   "theories left" then means what a careful reader could still not know.
//
// The seeds
//   3 to 6 tastings by old-timers, searched until
//     - the theories left standing land in SEED_BAND for the tier;
//     - there is at least one death and one survival;
//     - at most four of the six old-timers are dead, so that two are left to
//       go on tasting after the opening (the drip, below);
//     - a trait value the rule condemns shows a true pattern: at least two
//       seed tastings share it and every seed tasting that has it died. (Every
//       theory of every tier asserts at least one value to build this on. A
//       pattern built on a tier 2 pardon, "two striped ones lived", looks
//       like any other pair of survivors; on the condemning value every flush
//       opens with at least one "2 eaten, 2 dead" line.)
//     - every theory left standing would pass that same pattern test, so
//       knowing how seeds are made (the source is public) rules out nothing
//       that the fold still counts;
//     - no old-timer eats again after dying.
//
// SEED_BAND for tier 1 is 3 to 5, not the 8 to 12 of the written spec. A
// species has six trait values, so of the 21 one-trait theories exactly six
// kill it: a single seed death leaves at most 6 standing, and two deaths that
// share the pattern value leave at most 5. A band of 8 to 12 is reachable only
// with no seed deaths at all, which would also make the pattern impossible.
// Tier 3's band of 30 to 60 is in practice 30 to 43: one death already leaves
// 61 of 134, and the pattern needs two.
//
// The drip
//   A quiet subreddit should still find a patch that somebody has been at.
//   After the opening the old-timers go on tasting, one at a time, at times
//   fixed when the flush opens: the first 20 to 40 minutes in, then every 40
//   to 90 minutes. They never crack a flush and they stop for good once
//   DRIP_UNTIL (four) or fewer theories stand, or when the last of them is
//   dead. What they leave is a patch one visitor can finish: see
//   oldTimerDripDue and nextOldTimerTasting, and the DRIP rows of
//   tools/sim/balance.ts for how that goes.

import type { EatEntry, LogEntry, PublicFlush, Who } from '../../shared/log.ts';
import { parseLogEntry } from '../../shared/log.ts';
import { OLD_TIMERS, oldTimerWho } from '../../shared/oldtimers.ts';
import type { OldTimer } from '../../shared/oldtimers.ts';
import type { Rng } from '../../shared/prng.ts';
import {
  copyRule,
  hasExactlyKeys,
  isRecord,
  parseRule,
  ruleKills,
  ruleLiterals,
  ruleTraits,
  traitSlot,
} from '../../shared/rules.ts';
import type { Literal, Rule, Tier } from '../../shared/rules.ts';
import { SPECIES_COUNT, traitIndices } from '../../shared/species.ts';
import { flushTier } from './calendar.ts';
import { foldLog } from './fold.ts';
import type { Fold } from './fold.ts';
import { keyedRng, pickOne, shuffled } from './keyed.ts';
import { randomSpecies, relative, withTrait } from './kin.ts';
import { eatPay } from './scoring.ts';
import {
  afterTasting,
  killVotes,
  standingIndices,
  startingTheories,
  theoryAt,
  theorySet,
} from './theories.ts';
import type { Standing } from './theories.ts';

/** One flush of one installation: the secret, the day, the flush number. */
export type FlushKey = { salt: string; day: number; flush: number };

/** A FlushKey plus the launch date, which is what gives a day its tier. */
export type FlushRef = FlushKey & { launch: string };

/**
 * A flush as opened. The whole record is server-side state; send a client
 * publicFlush(opened), never this.
 */
export type OpenedFlush = {
  tier: Tier;
  /** The hidden rule. Never leaves the server until the flush is cracked. */
  rule: Rule;
  /** The old-timers' tastings, seq 1..n: the first entries of the Log. */
  seeds: EatEntry[];
  /** Rules everybody already knows this flush does not hide (public). */
  barred: Rule[];
  /** When it opened, epoch ms. */
  openedAt: number;
};

/** Theories left standing once the seeds are folded, per tier (inclusive). */
export const SEED_BAND: Record<Tier, { min: number; max: number }> = {
  1: { min: 3, max: 5 },
  2: { min: 20, max: 40 },
  3: { min: 30, max: 60 },
};

/** A flush never opens with more seed tastings than this. */
export const MAX_SEEDS = 6;

/**
 * Seeds own seq 1..MAX_SEEDS whether or not a flush uses them all, so the
 * first row a player writes is always this one: seq = MAX_SEEDS + the value
 * incrBy returns for the flush's counter. Seeds are never written as rows,
 * so no request can find a flush open but unseeded.
 */
export const FIRST_PLAYER_SEQ = MAX_SEEDS + 1;

// Anything smaller is not a time in epoch milliseconds (it is 2001 in ms, and
// what a clock read in seconds will not reach for thirty thousand years).
const MIN_OPENED_AT = 1_000_000_000_000;

/**
 * The seeds never kill more old-timers than this: two of the six are always
 * left alive to go on tasting.
 */
export const MAX_SEED_DEATHS = OLD_TIMERS.length - 2;

// Drafts tried before the seed search gives up. Tiers 1 and 3 land on the
// first or second; tier 2, with 266 theories to bring down to 40, takes a
// median of 13 and has needed as many as 225. The limit is far above that:
// falling back would open a flush whose seeds are outside the band.
const SEARCH_ATTEMPTS = 3000;
const CANDIDATES = 48;
const MEMO_LIMIT = 512;

const checkKey = (key: FlushKey): void => {
  if (!Number.isInteger(key.day) || key.day < 1) {
    throw new RangeError(`day must be a positive integer: ${key.day}`);
  }
  if (!Number.isInteger(key.flush) || key.flush < 1) {
    throw new RangeError(`flush must be a positive integer: ${key.flush}`);
  }
};

// --- the hidden rule ----------------------------------------------------------

/**
 * The share of a tier's rules that must still be unused in a day's round for
 * the round to go on (see the top of this file). Three quarters: what is
 * barred is then never more than a quarter of the tier (33 of tier 3's 134),
 * and the seed search lands in SEED_BAND as readily as on a quiet day. With
 * half, a third of the flushes past the fiftieth found no seeds in the band
 * (measured over 200-flush days; rounds.test.ts keeps the check).
 */
export const MIN_ROUND_POOL = 0.75;

// `round`: which of the day's rounds the pick belongs to (see the top of
// this file). Rules repeat only across rounds.
type RulePick = { index: number; barred: readonly number[]; round: number };

// Per (salt, launch, day): the pick of each flush so far, flush 1 first.
const RULE_MEMO = new Map<string, RulePick[]>();

const sameTraitPair = (rule: Rule, earlier: Rule): boolean => {
  const traits = ruleTraits(rule);
  const before = ruleTraits(earlier);
  return (
    traits.length === 2 &&
    before.length === 2 &&
    before.every((trait) => traits.includes(trait))
  );
};

const rulePicks = (
  salt: string,
  launch: string,
  day: number,
  upTo: number
): readonly RulePick[] => {
  const key = [salt, launch, day].join('\u0000');
  const list = RULE_MEMO.get(key) ?? [];
  while (list.length < upTo) {
    const flush = list.length + 1;
    const tier = flushTier(launch, day, flush);
    const all = theorySet(tier).theories.map((_, index) => index);
    const repeats = new Set<number>();
    let pairTaken: readonly number[] = [];
    const previousPick = list[flush - 2];
    let round = previousPick?.round ?? 1;

    if (flush === 1) {
      // Only when yesterday opened on the same tier: across a tier change the
      // rules cannot be equal, and this keeps the look-back to a few days
      // instead of all the way to launch.
      if (day > 1 && flushTier(launch, day - 1, 1) === tier) {
        const yesterday = rulePicks(salt, launch, day - 1, 1)[0];
        if (yesterday !== undefined) repeats.add(yesterday.index);
      }
    } else {
      list.forEach((pick, i) => {
        if (pick.round === round && flushTier(launch, day, i + 1) === tier) {
          repeats.add(pick.index);
        }
      });
      if (previousPick !== undefined) {
        const before = theoryAt(
          flushTier(launch, day, flush - 1),
          previousPick.index
        ).rule;
        pairTaken = all.filter((index) =>
          sameTraitPair(theoryAt(tier, index).rule, before)
        );
      }
    }

    const fresh = all.filter((index) => !pairTaken.includes(index));
    let unused = fresh.filter((index) => !repeats.has(index));
    // A busy day uses up its round: a new one begins with every rule back in
    // play, but never straight after the same pair of traits.
    if (flush > 1 && unused.length < all.length * MIN_ROUND_POOL) {
      round += 1;
      unused = fresh;
    }
    const pool = unused.length > 0 ? unused : all;
    list.push({
      index: pickOne(keyedRng(salt, 'rule', day, flush), pool),
      barred: all.filter((index) => !pool.includes(index)),
      round,
    });
  }
  if (RULE_MEMO.size >= MEMO_LIMIT) RULE_MEMO.clear();
  RULE_MEMO.set(key, list);
  return list;
};

// --- the seeds ------------------------------------------------------------------

// The literal a seed pattern is built on: one that condemns (asserts a
// value), if the rule has one. Every theory in the three sets does.
const patternLiterals = (rule: Rule): Literal[] => {
  const literals = ruleLiterals(rule);
  const condemning = literals.filter((literal) => literal.has);
  return condemning.length > 0 ? condemning : literals;
};

/**
 * The pattern test: do these tastings show, for some trait value this rule
 * turns on, at least two tastings that share it, all with the fate the rule
 * gives that value (died for a value it asserts; lived for a value it denies,
 * used only by a rule that asserts nothing)? True of the hidden rule in every
 * seed set the generator accepts, and of every theory the seeds leave
 * standing.
 */
export const showsPattern = (
  rule: Rule,
  tastings: readonly { species: number; died: boolean }[]
): boolean =>
  patternLiterals(rule).some((literal) => {
    const slot = traitSlot(literal.trait);
    const sharing = tastings.filter(
      (t) => traitIndices(t.species)[slot] === literal.value
    );
    return sharing.length >= 2 && sharing.every((t) => t.died === literal.has);
  });

type Option = { id: number; dies: boolean; isPattern: boolean; next: Standing };

type Draft = { picks: number[]; settled: boolean; count: number };

const bandMiss = (tier: Tier, count: number): number => {
  const band = SEED_BAND[tier];
  if (count < band.min) return band.min - count;
  return count > band.max ? count - band.max : 0;
};

// One randomised attempt at a seed set. Grows it one tasting at a time: first
// the two tastings that make the pattern, then one of the other fate, then
// whatever brings the standing count into the band, steering for this
// attempt's aim (a count drawn evenly from the band, so flushes do not all
// open at the easy end of it), then a few quiet ones that change little.
// Never lets the count fall under the band, and never kills more than
// MAX_SEED_DEATHS old-timers.
const draftSeeds = (
  tier: Tier,
  rule: Rule,
  start: Standing,
  rng: Rng
): Draft => {
  const band = SEED_BAND[tier];
  const literal = pickOne(rng, patternLiterals(rule));
  const slot = traitSlot(literal.trait);
  // The true direction: an asserted value kills, a denied one protects.
  const patternDies = literal.has;
  const wanted = 3 + rng.int(MAX_SEEDS - 2);
  const aim = band.min + rng.int(band.max - band.min + 1);

  const picks: number[] = [];
  let standing = start;
  let patternCount = 0;
  let otherCount = 0;
  let deaths = 0;
  const settled = (): boolean => patternCount >= 2 && otherCount >= 1;

  while (picks.length < MAX_SEEDS) {
    const needPattern = patternCount < 2;
    const needOther = !needPattern && otherCount < 1;
    const landed = settled() && standing.count <= band.max;
    if (landed && picks.length >= wanted) break;

    const options: Option[] = [];
    for (let c = 0; c < CANDIDATES; c++) {
      // Mostly relatives of what is already on the table: it reads like
      // people comparing notes, and it moves the count in small steps.
      let id =
        picks.length > 0 && rng.next() < 0.7
          ? relative(rng, pickOne(rng, picks), 1 + rng.int(3))
          : randomSpecies(rng);
      if (needPattern) id = withTrait(id, slot, literal.value);
      if (picks.includes(id) || options.some((o) => o.id === id)) continue;
      const dies = ruleKills(rule, id);
      if (dies && deaths >= MAX_SEED_DEATHS) continue;
      const isPattern = traitIndices(id)[slot] === literal.value;
      // Every tasting with the pattern value must meet the pattern's fate.
      if (isPattern && dies !== patternDies) continue;
      if (needPattern && !isPattern) continue;
      if (needOther && dies === patternDies) continue;
      const next = afterTasting(standing, id, dies);
      if (next.count < band.min) continue;
      options.push({ id, dies, isPattern, next });
    }
    if (options.length === 0) break;

    const byCount = [...options].sort((a, b) => a.next.count - b.next.count);
    let from: Option[];
    if (needPattern) {
      // Two more tastings are still owed: keep the count high, leave room.
      from = byCount.slice(-Math.ceil(byCount.length / 2));
    } else if (landed) {
      // Already where it should be: only add a tasting that changes little.
      const quiet = byCount[byCount.length - 1];
      if (quiet === undefined || standing.count - quiet.next.count > 2) break;
      from = [quiet];
    } else {
      // Head for the aim, from whichever side is nearest.
      const miss = (o: Option): number => Math.abs(o.next.count - aim);
      const nearest = Math.min(...byCount.map(miss));
      from = byCount.filter((o) => miss(o) === nearest);
    }
    const chosen = pickOne(rng, from);

    picks.push(chosen.id);
    standing = chosen.next;
    if (chosen.isPattern) patternCount += 1;
    if (chosen.dies !== patternDies) otherCount += 1;
    if (chosen.dies) deaths += 1;
  }
  return { picks, settled: settled(), count: standing.count };
};

// Would a reader who knows the pattern test be able to discard a theory the
// fold still counts? True when no standing theory fails the test.
const leavesNothingToInfer = (
  rule: Rule,
  start: Standing,
  picks: readonly number[]
): boolean => {
  const tastings = picks.map((species) => ({
    species,
    died: ruleKills(rule, species),
  }));
  let standing = start;
  for (const t of tastings) {
    standing = afterTasting(standing, t.species, t.died);
  }
  return standingIndices(standing).every((index) =>
    showsPattern(theoryAt(start.tier, index).rule, tastings)
  );
};

// The last resort if the search never lands (it never has: the validator
// checks every flush it covers, and SeedSearch.fallback says so): one death
// and one survival, so the flush still opens with a Log.
const barestSeeds = (rule: Rule, rng: Rng): number[] => {
  const start = randomSpecies(rng);
  let deadly = -1;
  let safe = -1;
  for (let step = 0; step < SPECIES_COUNT && (deadly < 0 || safe < 0); step++) {
    const id = (start + step * 7) % SPECIES_COUNT;
    if (ruleKills(rule, id)) {
      if (deadly < 0) deadly = id;
    } else if (safe < 0) safe = id;
  }
  return [deadly, safe].filter((id) => id >= 0);
};

/** How the seed search went. For tests and the validator. */
export type SeedSearch = {
  /** Drafts tried, 1 or more. */
  attempts: number;
  /** No draft met every requirement and the closest one (or less) was used. */
  fallback: boolean;
};

const seedSpecies = (
  tier: Tier,
  rule: Rule,
  start: Standing,
  rng: Rng
): { species: number[]; search: SeedSearch } => {
  let best: Draft | null = null;
  for (let attempt = 1; attempt <= SEARCH_ATTEMPTS; attempt++) {
    const draft = draftSeeds(tier, rule, start, rng);
    if (!draft.settled) continue;
    const miss = bandMiss(tier, draft.count);
    if (miss === 0 && leavesNothingToInfer(rule, start, draft.picks)) {
      return {
        species: shuffled(rng, draft.picks),
        search: { attempts: attempt, fallback: false },
      };
    }
    if (best === null || miss < bandMiss(tier, best.count)) best = draft;
  }
  return {
    species: best === null ? barestSeeds(rule, rng) : shuffled(rng, best.picks),
    search: { attempts: SEARCH_ATTEMPTS, fallback: true },
  };
};

type SeedPlan = { who: Who; species: number; minutesBefore: number }[];

// Who ate what, in order. A survivor may come back for a second mushroom; the
// dead do not.
const planSeeds = (
  tier: Tier,
  rule: Rule,
  start: Standing,
  rng: Rng
): { plan: SeedPlan; search: SeedSearch } => {
  const { species, search } = seedSpecies(tier, rule, start, rng);
  const roster = shuffled(rng, OLD_TIMERS);
  const bites = new Map<string, number>();
  const dead = new Set<string>();
  let arrivals = 0;

  // Spread over the hours before the flush opens, the last one just before.
  const minutes: number[] = [];
  let before = 0;
  for (let i = 0; i < species.length; i++) {
    before += 3 + rng.int(23);
    minutes.unshift(before);
  }

  const plan: SeedPlan = [];
  for (const [i, id] of species.entries()) {
    const back = roster.filter(
      (o) => bites.get(o.uid) === 1 && !dead.has(o.uid)
    );
    const next = roster[arrivals];
    let eater: OldTimer;
    if (next !== undefined && (back.length === 0 || rng.next() >= 0.35)) {
      eater = next;
      arrivals += 1;
    } else {
      eater = pickOne(rng, back);
    }
    bites.set(eater.uid, (bites.get(eater.uid) ?? 0) + 1);
    if (ruleKills(rule, id)) dead.add(eater.uid);
    plan.push({
      who: oldTimerWho(eater),
      species: id,
      minutesBefore: minutes[i] ?? 0,
    });
  }
  return { plan, search };
};

type Planned = {
  tier: Tier;
  rule: Rule;
  barred: readonly Rule[];
  plan: SeedPlan;
  search: SeedSearch;
};

const PLAN_MEMO = new Map<string, Planned>();

const planFlush = (ref: FlushRef): Planned => {
  checkKey(ref);
  const key = [ref.salt, ref.launch, ref.day, ref.flush].join('\u0000');
  const cached = PLAN_MEMO.get(key);
  if (cached !== undefined) return cached;
  const tier = flushTier(ref.launch, ref.day, ref.flush);
  const pick = rulePicks(ref.salt, ref.launch, ref.day, ref.flush)[
    ref.flush - 1
  ];
  if (pick === undefined) throw new RangeError('no rule for this flush');
  const rule = theoryAt(tier, pick.index).rule;
  const barred = pick.barred.map((index) => theoryAt(tier, index).rule);
  const planned: Planned = {
    tier,
    rule,
    barred,
    ...planSeeds(
      tier,
      rule,
      startingTheories(tier, barred),
      keyedRng(ref.salt, 'seeds', ref.day, ref.flush)
    ),
  };
  if (PLAN_MEMO.size >= MEMO_LIMIT) PLAN_MEMO.clear();
  PLAN_MEMO.set(key, planned);
  return planned;
};

/** How the seed search for a flush went. Not part of the public surface. */
export const seedSearchOf = (ref: FlushRef): SeedSearch => ({
  ...planFlush(ref).search,
});

/**
 * Open a flush: its tier, its hidden rule, its seed entries and the rules it
 * is publicly known not to hide. The same ref always gives the same rule,
 * species and eaters. openedAt (epoch ms) is recorded and dates the seed
 * entries, which are spread over the couple of hours before it.
 *
 * Call it once per flush and store the result; see the top of this file.
 */
export const openFlush = (ref: FlushRef, openedAt: number): OpenedFlush => {
  if (!Number.isSafeInteger(openedAt) || openedAt < MIN_OPENED_AT) {
    throw new RangeError(`openedAt must be epoch milliseconds: ${openedAt}`);
  }
  const { tier, rule, barred, plan } = planFlush(ref);
  const seeds: EatEntry[] = [];
  let standing = startingTheories(tier, barred);
  for (const [i, tasting] of plan.entries()) {
    const died = ruleKills(rule, tasting.species);
    seeds.push({
      seq: i + 1,
      kind: 'eat',
      who: { ...tasting.who },
      species: tasting.species,
      fate: died ? 'died' : 'lived',
      pay: died ? 0 : eatPay(tasting.species, standing),
      ts: openedAt - tasting.minutesBefore * 60_000,
    });
    standing = afterTasting(standing, tasting.species, died);
  }
  return { tier, rule, seeds, barred: barred.map(copyRule), openedAt };
};

const MAX_BARRED = 512;

/**
 * Strict validator for an OpenedFlush read back from Redis (after
 * JSON.parse). Returns a fresh, clean record or null.
 */
export const parseOpenedFlush = (x: unknown): OpenedFlush | null => {
  if (
    !isRecord(x) ||
    !hasExactlyKeys(x, ['tier', 'rule', 'seeds', 'barred', 'openedAt'])
  ) {
    return null;
  }
  const { openedAt } = x;
  const rule = parseRule(x['rule']);
  if (rule === null || rule.tier !== x['tier']) return null;
  const tier = rule.tier;
  if (typeof openedAt !== 'number' || !Number.isSafeInteger(openedAt)) {
    return null;
  }
  if (openedAt < MIN_OPENED_AT) return null;

  const rawSeeds = x['seeds'];
  if (!Array.isArray(rawSeeds)) return null;
  if (rawSeeds.length < 1 || rawSeeds.length > MAX_SEEDS) return null;
  const seeds: EatEntry[] = [];
  for (const [i, raw] of rawSeeds.entries()) {
    const seed = parseLogEntry(raw);
    if (seed === null || seed.kind !== 'eat') return null;
    if (seed.seq !== i + 1 || seed.who.oldTimer !== true) return null;
    seeds.push(seed);
  }

  const rawBarred = x['barred'];
  if (!Array.isArray(rawBarred) || rawBarred.length > MAX_BARRED) return null;
  const barred: Rule[] = [];
  for (const raw of rawBarred) {
    const one = parseRule(raw);
    if (one === null || one.tier !== tier) return null;
    barred.push(one);
  }
  return { tier, rule, seeds, barred, openedAt };
};

/** What a client may know about an opened flush from the start. */
export const publicFlush = (opened: OpenedFlush): PublicFlush => ({
  tier: opened.tier,
  seeds: opened.seeds.map((seed) => ({ ...seed, who: { ...seed.who } })),
  openedAt: opened.openedAt,
});

/**
 * Fold a flush: its seeds, then `rows`, the entries written to its Log hash
 * since (in any order). This is the fold every route should use.
 */
export const foldFlush = (
  opened: OpenedFlush,
  rows: readonly LogEntry[]
): Fold => foldLog(opened.tier, [...opened.seeds, ...rows], opened.barred);

// --- old-timers after the opening -----------------------------------------------

/** The drip stops for good once this few theories (or fewer) stand. */
export const DRIP_UNTIL = 4;

/**
 * The most drip tastings a flush can ever get. The old-timers are nearly
 * always done well before it (see the DRIP rows of the simulator); the cap is
 * there so the schedule is a finite list.
 */
export const OLD_TIMER_DRIP_MAX = 12;

// Minutes from the opening to the first drip tasting, and from each one to
// the next.
const DRIP_FIRST_MINUTES = { min: 20, max: 40 };
const DRIP_GAP_MINUTES = { min: 40, max: 90 };

// The share of standing theories an old-timer likes to see condemning the
// mushroom they pick: enough that eating it settles something, not so much
// that they are likely to die of it. Measured over 300 flushes a tier before
// the choice was made: aiming at an even split, 18% of tier 3 drips ran out
// of old-timers with more than four theories standing; aiming at a quarter,
// 3%, for one more tasting at the 90th percentile. With the seeds leaving two
// old-timers alive that is now under 1% (the DRIP rows of the simulator).
const OLD_TIMER_TASTE = 0.25;

const livingOldTimers = (fold: Fold): OldTimer[] =>
  OLD_TIMERS.filter(
    (oldTimer) => fold.sittings.get(oldTimer.uid)?.dead !== true
  );

// Is there nothing more for the drip to do in this flush?
const dripOver = (fold: Fold): boolean =>
  fold.contradicted ||
  fold.standing.count <= DRIP_UNTIL ||
  livingOldTimers(fold).length === 0;

/** One drip tasting that has fallen due: its number and the instant it was due. */
export type DripDue = { k: number; at: number };

/**
 * The drip tastings that are due at an instant and not yet in `rows`, oldest
 * first. Empty once the drip is over for this flush: DRIP_UNTIL or fewer
 * theories standing, or no old-timer left alive.
 *
 * The times are fixed when the flush opens (the first 20 to 40 minutes after
 * openedAt, then one every 40 to 90 minutes, OLD_TIMER_DRIP_MAX at most), so
 * two requests always agree on what is due. For each one, in order: claim k
 * with hSetNX, ask nextOldTimerTasting(opened, key, k, rows, { mayCrack:
 * false }), and append the judged row with ts = at, so that a patch nobody
 * visited for six hours shows tastings spread over those hours. A tasting is
 * recognised as done by that ts; a row written with another ts only means k
 * is offered again and the hSetNX turns it away.
 */
export const oldTimerDripDue = (
  opened: OpenedFlush,
  key: FlushKey,
  rows: readonly LogEntry[],
  atMs: number
): DripDue[] => {
  checkKey(key);
  if (dripOver(foldFlush(opened, rows))) return [];
  const rng = keyedRng(key.salt, 'drip', key.day, key.flush);
  const due: DripDue[] = [];
  let at = opened.openedAt;
  for (let k = 1; k <= OLD_TIMER_DRIP_MAX; k++) {
    const gap = k === 1 ? DRIP_FIRST_MINUTES : DRIP_GAP_MINUTES;
    at += (gap.min + rng.int(gap.max - gap.min + 1)) * 60_000;
    if (at > atMs) break;
    const when = at;
    const done = rows.some(
      (row) =>
        row.kind === 'eat' && row.who.oldTimer === true && row.ts === when
    );
    if (!done) due.push({ k, at });
  }
  return due;
};

/**
 * A later old-timer tasting: who eats and which species, given the rows
 * written so far. k names the tasting (1, 2, ... for the drip, any other
 * distinct numbers for a stall-breaker); the same k and rows always give the
 * same answer, so a tasting added twice by racing requests is a repeat the
 * fold voids. The caller resolves the fate with judgeTasting.
 *
 * mayCrack: false is the drip. The old-timers then never finish the job (they
 * skip any mushroom whose fate would leave fewer than two theories), and
 * they stay home altogether once DRIP_UNTIL or fewer theories stand. (The
 * skipping uses the hidden rule but shows nothing: a watcher only ever sees
 * tastings that left the flush open.) Pass true where finishing is the point,
 * as in a stall-breaker when the players have stopped ruling anything out.
 *
 * Returns null when there is nothing for them to do: the flush is cracked
 * (or its Log contradicted), every old-timer has died in it, the drip is
 * over, or nothing worth eating turns up.
 *
 * They choose like people who would rather live: mostly a near relative of
 * something already in the Log, never something the evidence has already
 * settled, and by preference a mushroom that about a quarter of the standing
 * theories condemn.
 */
export const nextOldTimerTasting = (
  opened: OpenedFlush,
  key: FlushKey,
  k: number,
  rows: readonly LogEntry[],
  options: { mayCrack: boolean }
): { who: Who; species: number } | null => {
  checkKey(key);
  const fold = foldFlush(opened, rows);
  if (fold.cracked || fold.contradicted) return null;
  if (!options.mayCrack && dripOver(fold)) return null;

  const eaten: number[] = [];
  for (const sitting of fold.sittings.values()) eaten.push(...sitting.eaten);
  eaten.sort((a, b) => a - b);
  const living = livingOldTimers(fold);
  if (living.length === 0) return null;

  const rng = keyedRng(key.salt, 'later', key.day, key.flush, k);
  const who = oldTimerWho(pickOne(rng, living));
  const { standing } = fold;
  const allowed = (id: number): boolean =>
    !eaten.includes(id) &&
    (options.mayCrack ||
      afterTasting(standing, id, ruleKills(opened.rule, id)).count >= 2);

  // Most days an old-timer tries something like what is already in the Log;
  // now and then one wanders off across the patch. If nothing like the Log
  // is still an open question, anything in the book will do.
  const wanders = eaten.length === 0 || rng.next() >= 0.85;
  let pick: number | null = null;
  let nearest = Number.POSITIVE_INFINITY;
  for (let tries = 0; tries < 240 && (tries < 60 || pick === null); tries++) {
    const id =
      wanders || tries >= 60
        ? randomSpecies(rng)
        : relative(rng, pickOne(rng, eaten), 1 + rng.int(2));
    const votes = killVotes(standing, id);
    // Settled either way: eating it would tell nobody anything.
    if (votes === 0 || votes === standing.count) continue;
    if (!allowed(id)) continue;
    const miss = Math.abs(votes / standing.count - OLD_TIMER_TASTE);
    if (miss < nearest) {
      nearest = miss;
      pick = id;
    }
  }
  return pick === null ? null : { who, species: pick };
};

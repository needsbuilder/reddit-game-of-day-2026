// Balance simulator for the rule engine.
//
//   node tools/sim/balance.ts [flushes-per-tier]      (default 600)
//
// Plays whole flushes with the real engine (openFlush, dealHand, foldFlush,
// judgeTasting, judgeCall, nextOldTimerTasting) and prints, per tier, how long
// a flush takes to crack, how many foragers die, what a bite pays, what one
// player alone can work out, and what leaks. Everything is seeded: the same
// command prints the same table.
//
// Two kinds of bot, and the difference matters when reading the numbers.
//
//   ORACLE bots read the standing theories directly. No person can. They
//   show which mushrooms get eaten under ideal reasoning: an upper bound on
//   how fast a flush cracks, not a forecast of how people die.
//     random    eats 1 to 3 mushrooms picked blind
//     greedy    always eats the highest-paying mushroom, 3 bites
//     cautious  one bite of the mushroom the theories think is safest
//     caller    up to 2 bites of the safest mushroom that still pays 2 or
//               more, and calls a standing theory at random once 3 or fewer
//               remain
//   The "mixed" crowd is 35% random, 25% greedy, 25% cautious, 15% caller.
//
//   PEOPLE bots see only what the screen shows: the pay dots on their five
//   mushrooms and the trait lines ("ringed: 9 eaten, 9 dead").
//     reader    naive Bayes over the trait lines. Eats the least
//               dangerous-looking mushroom that pays 2 dots or more (failing
//               that, the least dangerous), and goes on, up to 3 bites, while
//               the next one looks under 30% likely to kill
//     blind     the same as `random`
//     timid     one bite of a mushroom with the fewest dots
//     thrill    three bites, most dots first
//   The "people" crowd is 50% reader, 20% blind, 15% timid, 15% thrill; the
//   "timid-heavy" crowd is 70% timid, 20% reader, 10% blind. The mix is an
//   assumption: read the death shares as a range across crowds.
//   Where a crowd "calls", each arrival who finds 3 or fewer theories
//   standing calls one of them at random, three times in ten. (That flatters
//   people: it assumes they can tell which theories still stand.)
//
// Sections:
//   crowd   Players arrive one after another, each with their own dealt hand,
//           until one theory is left. A flush still open after 500 players
//           counts as not cracked.
//   stall   The same crowds with the stall-breaker: when STALL_AFTER player
//           tastings in a row have ruled nothing out, an old-timer eats
//           (nextOldTimerTasting, mayCrack: true).
//   lone    One player, the seeds and their own hand, nobody else.
//           `thorough` (oracle) wants the rule, not the points: up to 3
//           bites, each the mushroom that splits the standing theories most
//           evenly, stopping at death. `best case` is the luckiest possible
//           order of up to 3 bites from the same hand: an upper bound no
//           strategy can beat.
//   empty   Nobody plays. First the drip the engine recommends
//           (OLD_TIMER_DRIP tastings, mayCrack: false), then old-timers left
//           to eat until the flush cracks or all six are dead.
//   leaks   What a reader of the public source, or a crowd pooling its
//           hands, could cross off beyond what the fold counts. All zero by
//           construction; the rows are here so a regression shows.

import {
  MAX_SEEDS,
  OLD_TIMER_DRIP,
  SEED_BAND,
  STALL_AFTER,
  callPay,
  dealHand,
  eatPay,
  flushTier,
  foldFlush,
  judgeCall,
  judgeTasting,
  nextOldTimerTasting,
  openFlush,
  sittingOf,
  theoryCount,
} from '../../src/server/engine/index.ts';
import type {
  FlushRef,
  Fold,
  OpenedFlush,
} from '../../src/server/engine/index.ts';
import { seedSearchOf, showsPattern } from '../../src/server/engine/flush.ts';
import { dealHandReport } from '../../src/server/engine/hand.ts';
import { testBit } from '../../src/server/engine/bits.ts';
import {
  KILL_BAND,
  afterTasting,
  killVotes,
  standingIndices,
  theoryAt,
} from '../../src/server/engine/theories.ts';
import type { Standing } from '../../src/server/engine/theories.ts';
import { traitStats } from '../../src/shared/log.ts';
import type { LogEntry, Who } from '../../src/shared/log.ts';
import { makeRng } from '../../src/shared/prng.ts';
import type { Rng } from '../../src/shared/prng.ts';
import { ruleKills } from '../../src/shared/rules.ts';
import type { Rule, Tier } from '../../src/shared/rules.ts';
import { SPECIES_COUNT, TRAITS } from '../../src/shared/species.ts';

const LAUNCH = '2026-12-07'; // a Monday
const NOW = 1_800_000_000_000;
const PER_TIER = Number(process.argv[2] ?? 600);
const MAX_PLAYERS = 500;
const LONE_HANDS = 8;
const POOLED_HANDS = 30;
const CALL_AT = 3;
const CALL_CHANCE = 0.3;
const READER_NERVE = 0.3;
const TIERS: readonly Tier[] = [1, 2, 3];

type Bot =
  'random' | 'greedy' | 'cautious' | 'caller' | 'reader' | 'timid' | 'thrill';

type Crowd = { mix: readonly (readonly [Bot, number])[]; calls: boolean };

const MIXED: Crowd = {
  mix: [
    ['random', 0.35],
    ['greedy', 0.25],
    ['cautious', 0.25],
    ['caller', 0.15],
  ],
  calls: false,
};
const PEOPLE: Crowd = {
  mix: [
    ['reader', 0.5],
    ['random', 0.2],
    ['timid', 0.15],
    ['thrill', 0.15],
  ],
  calls: true,
};
const TIMID_HEAVY: Crowd = {
  mix: [
    ['timid', 0.7],
    ['reader', 0.2],
    ['random', 0.1],
  ],
  calls: true,
};
const only = (bot: Bot): Crowd => ({ mix: [[bot, 1]], calls: false });
const silent = (crowd: Crowd): Crowd => ({ ...crowd, calls: false });

const pickBot = (rng: Rng, crowd: Crowd): Bot => {
  let x = rng.next();
  for (const [bot, share] of crowd.mix) {
    if (x < share) return bot;
    x -= share;
  }
  const last = crowd.mix[crowd.mix.length - 1];
  if (last === undefined) throw new RangeError('an empty crowd');
  return last[0];
};

const pickOne = <T>(rng: Rng, items: readonly T[]): T => {
  const item = items[rng.int(items.length)];
  if (item === undefined) throw new RangeError('cannot pick from nothing');
  return item;
};

// The best-scoring item (lowest score), ties broken at random.
const lowest = <T>(
  rng: Rng,
  items: readonly T[],
  score: (item: T) => number
): T => {
  const scores = items.map(score);
  const min = Math.min(...scores);
  return pickOne(
    rng,
    items.filter((_, i) => scores[i] === min)
  );
};

// --- what a person can read off the screen ------------------------------------

// Naive Bayes over the trait lines: how likely this mushroom looks to kill,
// to someone who treats each "x eaten, y dead" line as independent evidence.
const looksDeadly = (entries: readonly LogEntry[], species: number): number => {
  let dead = 0;
  let lived = 0;
  for (const entry of entries) {
    if (entry.kind !== 'eat') continue;
    if (entry.fate === 'died') dead += 1;
    else lived += 1;
  }
  let logOdds = Math.log((dead + 1) / (lived + 1));
  for (const [slot, stat] of traitStats(entries, species).entries()) {
    const size = TRAITS[slot]?.values.length ?? 2;
    const amongDead = (stat.dead + 1) / (dead + size);
    const amongLiving = (stat.eaten - stat.dead + 1) / (lived + size);
    logOdds += Math.log(amongDead / amongLiving);
  }
  return 1 / (1 + Math.exp(-logOdds));
};

// --- crowd ------------------------------------------------------------------

type BotTally = { sittings: number; dead: number; points: number };

type CrowdResult = {
  cracked: boolean;
  tastings: number; // by players, up to the crack
  logEntries: number; // everything in the Log at the crack, seeds and calls too
  deaths: number; // player tastings that died
  survivals: number;
  banked: number; // points paid to surviving bites
  calls: number;
  rightCalls: number;
  players: number;
  deadSittings: number;
  oneDotPlates: number; // arrivals whose whole plate paid 1
  oldTimerBites: number; // stall-breaker tastings
  byBot: Map<Bot, BotTally>;
};

const bitesFor = (bot: Bot, rng: Rng): number => {
  if (bot === 'cautious' || bot === 'timid') return 1;
  if (bot === 'caller') return 2;
  if (bot === 'random') return 1 + rng.int(3);
  return 3;
};

// Which mushroom next, or null to stop. `bite` counts from 0.
const choose = (
  bot: Bot,
  rng: Rng,
  left: readonly number[],
  fold: Fold,
  entries: readonly LogEntry[],
  bite: number
): number | null => {
  const { standing } = fold;
  if (bot === 'random') return pickOne(rng, left);
  if (bot === 'timid') return lowest(rng, left, (id) => eatPay(id, standing));
  if (bot === 'thrill') return lowest(rng, left, (id) => -eatPay(id, standing));
  if (bot === 'reader') {
    const worth = left.filter((id) => eatPay(id, standing) >= 2);
    const pick = lowest(rng, worth.length > 0 ? worth : left, (id) =>
      looksDeadly(entries, id)
    );
    return bite > 0 && looksDeadly(entries, pick) >= READER_NERVE ? null : pick;
  }
  // The oracle bots: none of them eats what every standing theory condemns.
  const sane = left.filter((id) => killVotes(standing, id) < standing.count);
  if (sane.length === 0) return null;
  if (bot === 'greedy') return lowest(rng, sane, (id) => -eatPay(id, standing));
  if (bot === 'cautious')
    return lowest(rng, sane, (id) => killVotes(standing, id));
  const open = sane.filter((id) => eatPay(id, standing) >= 2);
  return lowest(rng, open.length > 0 ? open : sane, (id) =>
    killVotes(standing, id)
  );
};

const playCrowd = (
  ref: FlushRef,
  opened: OpenedFlush,
  rng: Rng,
  crowd: Crowd,
  stallBreaker = false
): CrowdResult => {
  const { rule } = opened;
  const rows: LogEntry[] = [];
  let fold = foldFlush(opened, rows);
  const result: CrowdResult = {
    cracked: false,
    tastings: 0,
    logEntries: 0,
    deaths: 0,
    survivals: 0,
    banked: 0,
    calls: 0,
    rightCalls: 0,
    players: 0,
    deadSittings: 0,
    oneDotPlates: 0,
    oldTimerBites: 0,
    byBot: new Map(),
  };
  const nextSeq = (): number => MAX_SEEDS + rows.length + 1;

  for (let p = 0; p < MAX_PLAYERS && !fold.cracked; p++) {
    const uid = `bot-${p}`;
    const who: Who = { uid, name: uid };
    const bot = pickBot(rng, crowd);
    const left = dealHand(opened, { ...ref, uid });
    const bites = bitesFor(bot, rng);
    result.players += 1;
    if (left.every((id) => eatPay(id, fold.standing) === 1)) {
      result.oneDotPlates += 1;
    }
    let alive = true;
    let called = false;
    const callsAtAll =
      bot === 'caller' || (crowd.calls && rng.next() < CALL_CHANCE);

    for (let bite = 0; bite <= bites && !fold.cracked; bite++) {
      // A caller looks at the Log before and after every bite, dead or not.
      if (callsAtAll && !called && fold.standing.count <= CALL_AT) {
        const guess = theoryAt(
          opened.tier,
          pickOne(rng, standingIndices(fold.standing))
        ).rule;
        const { entry } = judgeCall({
          rule,
          before: fold,
          seq: nextSeq(),
          who,
          guess,
          ts: NOW,
        });
        rows.push(entry);
        fold = foldFlush(opened, rows);
        called = true;
        result.calls += 1;
        if (entry.correct) result.rightCalls += 1;
        if (fold.cracked) break;
      }
      if (!alive || bite === bites) break;
      const species = choose(
        bot,
        rng,
        left,
        fold,
        [...opened.seeds, ...rows],
        bite
      );
      if (species === null) break;
      left.splice(left.indexOf(species), 1);
      const entry = judgeTasting({
        rule,
        before: fold,
        seq: nextSeq(),
        who,
        species,
        ts: NOW,
      });
      rows.push(entry);
      fold = foldFlush(opened, rows);
      result.tastings += 1;
      if (entry.fate === 'died') {
        result.deaths += 1;
        alive = false;
      } else {
        result.survivals += 1;
        result.banked += entry.pay;
      }
    }

    const sitting = sittingOf(fold, uid);
    const tally = result.byBot.get(bot) ?? { sittings: 0, dead: 0, points: 0 };
    tally.sittings += 1;
    tally.points += sitting.banked + sitting.callPay;
    if (sitting.dead) {
      tally.dead += 1;
      result.deadSittings += 1;
    }
    result.byBot.set(bot, tally);

    if (stallBreaker && !fold.cracked && fold.idle >= STALL_AFTER) {
      const tasting = nextOldTimerTasting(opened, ref, 1000 + nextSeq(), rows, {
        mayCrack: true,
      });
      if (tasting !== null) {
        rows.push(
          judgeTasting({
            rule,
            before: fold,
            seq: nextSeq(),
            who: tasting.who,
            species: tasting.species,
            ts: NOW,
          })
        );
        fold = foldFlush(opened, rows);
        result.oldTimerBites += 1;
      }
    }
  }

  result.cracked = fold.cracked;
  result.logEntries = opened.seeds.length + rows.length;
  if (fold.contradicted) throw new Error('a simulated Log contradicted itself');
  if (fold.steps.some((step) => step.voided)) {
    throw new Error('a bot broke the rules of the table');
  }
  if (fold.cracked && fold.survivor !== null) {
    // The engine's own promise, checked on every simulated flush.
    const survivor = fold.survivor;
    for (let id = 0; id < SPECIES_COUNT; id++) {
      if (ruleKills(survivor, id) !== ruleKills(rule, id)) {
        throw new Error('cracked on a rule that is not the hidden one');
      }
    }
  }
  return result;
};

// --- lone -------------------------------------------------------------------

type LoneResult = {
  start: number; // standing after the seeds
  standing: number; // after the thorough player's bites
  died: boolean;
  best: number; // fewest standing over every possible order of up to 3 bites
  readerOne: { points: number; died: boolean };
  readerThree: { points: number; died: boolean };
};

const eatAll = (
  start: Standing,
  rule: Rule,
  order: readonly number[]
): Standing => {
  let standing = start;
  for (const id of order) {
    const died = ruleKills(rule, id);
    standing = afterTasting(standing, id, died);
    if (died) break;
  }
  return standing;
};

// The reader alone with the seeds: `bites` mushrooms, least dangerous-looking
// first, with no nerve to lose (a fixed number of bites, to compare plans).
const readerAlone = (
  ref: FlushRef,
  opened: OpenedFlush,
  uid: string,
  rng: Rng,
  bites: number
): { points: number; died: boolean } => {
  const who: Who = { uid, name: uid };
  const rows: LogEntry[] = [];
  const left = dealHand(opened, { ...ref, uid });
  let fold = foldFlush(opened, rows);
  for (let bite = 0; bite < bites; bite++) {
    const entries = [...opened.seeds, ...rows];
    const species = lowest(rng, left, (id) => looksDeadly(entries, id));
    left.splice(left.indexOf(species), 1);
    const entry = judgeTasting({
      rule: opened.rule,
      before: fold,
      seq: MAX_SEEDS + rows.length + 1,
      who,
      species,
      ts: NOW,
    });
    rows.push(entry);
    fold = foldFlush(opened, rows);
    if (entry.fate === 'died') break;
  }
  const sitting = sittingOf(fold, uid);
  return { points: sitting.banked, died: sitting.dead };
};

const lone = (
  ref: FlushRef,
  opened: OpenedFlush,
  uid: string,
  rng: Rng
): LoneResult => {
  const { rule } = opened;
  const start = foldFlush(opened, []).standing;
  const hand = dealHand(opened, { ...ref, uid });

  // Thorough: split the standing theories as evenly as possible each bite.
  let standing = start;
  const left = [...hand];
  let died = false;
  let bites = 0;
  while (bites < 3 && !died && standing.count > 1) {
    const n = standing.count;
    const split = (id: number): number => {
      const k = killVotes(standing, id);
      return k * k + (n - k) * (n - k); // expected theories left, times n
    };
    const useful = left.filter((id) => {
      const k = killVotes(standing, id);
      return k > 0 && k < n;
    });
    if (useful.length === 0) break;
    const tied = useful.filter(
      (id) => split(id) === Math.min(...useful.map(split))
    );
    const species = lowest(rng, tied, (id) => killVotes(standing, id));
    left.splice(left.indexOf(species), 1);
    died = ruleKills(rule, species);
    standing = afterTasting(standing, species, died);
    bites += 1;
  }

  // Best case: every ordered choice of up to three from the five.
  let best = start.count;
  for (const a of hand) {
    for (const b of hand) {
      if (b === a) continue;
      for (const c of hand) {
        if (c === a || c === b) continue;
        best = Math.min(best, eatAll(start, rule, [a, b, c]).count);
      }
    }
  }
  return {
    start: start.count,
    standing: standing.count,
    died,
    best,
    readerOne: readerAlone(ref, opened, uid, rng, 1),
    readerThree: readerAlone(ref, opened, uid, rng, 3),
  };
};

// --- empty ------------------------------------------------------------------

type EmptyResult = { cracked: boolean; extra: number; standing: number };

const oldTimersOnly = (
  ref: FlushRef,
  opened: OpenedFlush,
  limit: number,
  mayCrack: boolean
): EmptyResult => {
  const rows: LogEntry[] = [];
  let fold = foldFlush(opened, rows);
  let extra = 0;
  for (let k = 1; k <= limit && !fold.cracked; k++) {
    const tasting = nextOldTimerTasting(opened, ref, k, rows, { mayCrack });
    if (tasting === null) break;
    rows.push(
      judgeTasting({
        rule: opened.rule,
        before: fold,
        seq: MAX_SEEDS + rows.length + 1,
        who: tasting.who,
        species: tasting.species,
        ts: NOW,
      })
    );
    fold = foldFlush(opened, rows);
    extra += 1;
  }
  return { cracked: fold.cracked, extra, standing: fold.standing.count };
};

// --- leaks ------------------------------------------------------------------

// Standing theories a reader of the source could cross off because the seeds
// would not pass the generator's pattern test under them.
const patternLeak = (opened: OpenedFlush): number => {
  const tastings = opened.seeds.map((seed) => ({
    species: seed.species,
    died: seed.fate === 'died',
  }));
  return standingIndices(foldFlush(opened, []).standing).filter(
    (index) => !showsPattern(theoryAt(opened.tier, index).rule, tastings)
  ).length;
};

// Standing theories that POOLED_HANDS players could cross off, without a
// bite, by pooling their plates: any theory under which some plate would not
// hold "at least 2 safe and 1 deadly".
const pooledHandsLeak = (
  ref: FlushRef,
  opened: OpenedFlush
): { crossedOff: number; lastResorts: number } => {
  const standing = standingIndices(foldFlush(opened, []).standing);
  const refuted = new Set<number>();
  let lastResorts = 0;
  for (let h = 0; h < POOLED_HANDS; h++) {
    const deal = dealHandReport(opened, { ...ref, uid: `pool-${h}` });
    if (deal.lastResort) lastResorts += 1;
    for (const index of standing) {
      const kills = theoryAt(opened.tier, index).kills;
      const deadly = deal.hand.filter((id) => testBit(kills, id)).length;
      if (deadly < 1 || deadly > 3) refuted.add(index);
    }
  }
  return { crossedOff: refuted.size, lastResorts };
};

// --- collect ----------------------------------------------------------------

const refsFor = (tier: Tier): FlushRef[] => {
  const refs: FlushRef[] = [];
  for (let s = 0; refs.length < PER_TIER; s++) {
    for (let day = 1; day <= 70 && refs.length < PER_TIER; day++) {
      for (let flush = 1; flush <= 3 && refs.length < PER_TIER; flush++) {
        if (flushTier(LAUNCH, day, flush) === tier) {
          refs.push({
            salt: `sim-${s}`.padEnd(32, '.'),
            launch: LAUNCH,
            day,
            flush,
          });
        }
      }
    }
  }
  return refs;
};

const quantile = (values: readonly number[], q: number): number => {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return (
    sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ??
    Number.NaN
  );
};
const sum = (values: readonly number[]): number =>
  values.reduce((a, v) => a + v, 0);
const mean = (values: readonly number[]): number => sum(values) / values.length;
const pct = (x: number): string => `${(100 * x).toFixed(1)}%`;
const spread = (values: readonly number[]): string =>
  values.length === 0
    ? 'n/a'
    : `${quantile(values, 0.5)} / ${quantile(values, 0.9)} / ${Math.max(...values)}`;

const rows: [string, string[]][] = [];
const row = (label: string): string[] => {
  const cells: string[] = [];
  rows.push([label, cells]);
  return cells;
};

const r = {
  theories: row('theories in the tier'),
  killRate: row('rule kill rate (min to max)'),
  barred: row('theories barred at the open (median, max)'),
  seedBand: row('standing after seeds (band)'),
  seedActual: row('standing after seeds (median, min to max)'),
  seedCount: row('seed tastings (median, min to max)'),
  seedDeaths: row('seed tastings that die'),
  seedPattern: row('flushes opening with a "2+ eaten, all dead" line'),
  seedSearch: row('seed search: drafts tried (median / max), fell back'),
  g0: row(''),
  leakHead: row('LEAKS (theories crossed off beyond the fold; should be 0)'),
  leakPattern: row('by knowing how seeds are made (max over flushes)'),
  leakHands: row(`by pooling ${POOLED_HANDS} dealt hands, no bites (max)`),
  leakLast: row('hands dealt by last resort'),
  g1: row(''),
  mixedHead: row('CROWD, ORACLE BOTS (mixed)'),
  cracked: row('flushes cracked'),
  tastings: row('player tastings to crack (median / p90 / max)'),
  logEntries: row('Log entries at crack (median / p90 / max)'),
  over80: row('flushes needing more than 80 Log entries'),
  players: row('players to crack (median / p90 / max)'),
  dying: row('player tastings that die'),
  dyingSittings: row('sittings that end dead'),
  pay: row('mean pay per surviving bite'),
  calls: row('calls made, share correct'),
  allRandom: row('all random: cracked, Log entries (median / p90 / max)'),
  allGreedy: row('all greedy: cracked, Log entries (median / p90 / max)'),
  allCautious: row('all cautious: cracked, Log entries (median / p90 / max)'),
  g2: row(''),
  peopleHead: row(
    'CROWD, PEOPLE BOTS (50% reader, 20% blind, 15% timid, 15% thrill)'
  ),
  pCracked: row('flushes cracked'),
  pTastings: row('player tastings to crack (median / p90 / max)'),
  pLog: row('Log entries at crack (median / p90 / max)'),
  pOver80: row('flushes over 80 Log entries, or never cracked'),
  pPlayers: row('players to crack (median / p90 / max)'),
  pDying: row('player tastings that die'),
  pDyingSittings: row('sittings that end dead'),
  pOneDot: row('arrivals whose whole plate pays 1 dot'),
  pCalls: row('calls made, share correct'),
  pReader: row('reader: points per sitting / sittings dead'),
  pBlind: row('blind: points per sitting / sittings dead'),
  pTimid: row('timid: points per sitting / sittings dead'),
  pThrill: row('thrill: points per sitting / sittings dead'),
  pSilentLog: row('nobody calls: Log entries at crack'),
  pSilentOver: row('nobody calls: over 80 or never / one-dot plates'),
  g3: row(''),
  timidHead: row('CROWD, TIMID-HEAVY (70% timid, 20% reader, 10% blind)'),
  tLog: row('Log entries at crack (median / p90 / max)'),
  tOver80: row('flushes over 80 Log entries, or never cracked'),
  tDying: row('player tastings that die / sittings that end dead'),
  tOneDot: row('arrivals whose whole plate pays 1 dot'),
  g4: row(''),
  stallHead: row(
    `STALL-BREAKER (old-timer eats after ${STALL_AFTER} idle player tastings)`
  ),
  sPeopleLog: row('people, nobody calls: Log entries at crack'),
  sPeopleOver: row('people, nobody calls: over 80 or never / one-dot plates'),
  sTimidLog: row('timid-heavy: Log entries at crack'),
  sTimidOver: row('timid-heavy: over 80 or never / one-dot plates'),
  sBites: row('timid-heavy: old-timer tastings per flush (mean / max)'),
  sCautious: row('all cautious (oracle): cracked, Log entries at crack'),
  sCautiousBites: row(
    'all cautious (oracle): old-timer tastings per flush (mean / max)'
  ),
  g5: row(''),
  loneHead: row('LONE (seeds + own hand only)'),
  loneBlindCall: row('blind call straight after seeds: worth (points)'),
  loneStanding: row(
    'thorough: standing after up to 3 bites (median / p90 / max)'
  ),
  loneDeduce: row('thorough: left with exactly one theory (rule deduced)'),
  loneCall: row(
    'thorough: a call afterwards is worth (points; 0 once cracked)'
  ),
  loneDied: row('thorough: dies along the way'),
  loneBest: row('best case: some 3 bites leave exactly one theory'),
  loneBestStanding: row('best case standing (median / p90 / max)'),
  loneReaderOne: row('reader, one bite: points / dies'),
  loneReaderThree: row('reader, three bites: points / dies'),
  g6: row(''),
  emptyHead: row('EMPTY (old-timers only)'),
  dripStanding: row('after the drip budget: standing (median / p90 / max)'),
  dripCount: row('after the drip budget: tastings taken (budget)'),
  emptyCracked: row('left to it, old-timers crack before all six die'),
  emptyExtra: row('left to it, extra tastings (median / p90 / max)'),
  emptyStanding: row(
    'left to it, standing when they stop (median / p90 / max)'
  ),
};

const botLine = (results: readonly CrowdResult[], bot: Bot): string => {
  const tallies = results.flatMap((c) => {
    const tally = c.byBot.get(bot);
    return tally === undefined ? [] : [tally];
  });
  const sittings = sum(tallies.map((t) => t.sittings));
  if (sittings === 0) return 'n/a';
  return `${(sum(tallies.map((t) => t.points)) / sittings).toFixed(2)} / ${pct(sum(tallies.map((t) => t.dead)) / sittings)}`;
};
const crackedOf = (results: readonly CrowdResult[]): CrowdResult[] =>
  results.filter((c) => c.cracked);
const logAtCrack = (results: readonly CrowdResult[]): string =>
  spread(crackedOf(results).map((c) => c.logEntries));
const overrun = (results: readonly CrowdResult[]): string =>
  pct(
    results.filter((c) => !c.cracked || c.logEntries > 80).length /
      results.length
  );
const share = (
  results: readonly CrowdResult[],
  top: (c: CrowdResult) => number,
  bottom: (c: CrowdResult) => number
): string => pct(sum(results.map(top)) / sum(results.map(bottom)));
const callLine = (results: readonly CrowdResult[]): string => {
  const calls = sum(results.map((c) => c.calls));
  return `${(calls / results.length).toFixed(2)} per flush, ${calls === 0 ? 'n/a' : pct(sum(results.map((c) => c.rightCalls)) / calls)}`;
};

for (const tier of TIERS) {
  const refs = refsFor(tier);
  const rng = makeRng(`balance-${tier}`);
  const band = SEED_BAND[tier];

  const flushes = refs.map((ref) => ({ ref, opened: openFlush(ref, NOW) }));
  const opened = flushes.map((f) => f.opened);
  const afterSeeds = opened.map((o) => foldFlush(o, []).standing.count);
  const seedCounts = opened.map((o) => o.seeds.length);
  const seedDeaths = sum(
    opened.map((o) => o.seeds.filter((s) => s.fate === 'died').length)
  );
  const killRates = opened.map((o) => {
    let kills = 0;
    for (let id = 0; id < SPECIES_COUNT; id++)
      if (ruleKills(o.rule, id)) kills += 1;
    return kills / SPECIES_COUNT;
  });
  const allDeadLine = opened.filter((o) => {
    const entries: LogEntry[] = o.seeds;
    return o.seeds.some((seed) =>
      traitStats(entries, seed.species).some(
        (stat) => stat.eaten >= 2 && stat.dead === stat.eaten
      )
    );
  });
  const searches = refs.map((ref) => seedSearchOf(ref));
  const barred = opened.map((o) => o.barred.length);

  r.theories.push(String(theoryCount(tier)));
  r.killRate.push(
    `${pct(Math.min(...killRates))} to ${pct(Math.max(...killRates))}, mean ${pct(mean(killRates))}`
  );
  r.barred.push(`${quantile(barred, 0.5)}, ${Math.max(...barred)}`);
  r.seedBand.push(`${band.min} to ${band.max}`);
  r.seedActual.push(
    `${quantile(afterSeeds, 0.5)}, ${Math.min(...afterSeeds)} to ${Math.max(...afterSeeds)}`
  );
  r.seedCount.push(
    `${quantile(seedCounts, 0.5)}, ${Math.min(...seedCounts)} to ${Math.max(...seedCounts)}`
  );
  r.seedDeaths.push(pct(seedDeaths / sum(seedCounts)));
  r.seedPattern.push(pct(allDeadLine.length / opened.length));
  r.seedSearch.push(
    `${quantile(
      searches.map((s) => s.attempts),
      0.5
    )} / ${Math.max(...searches.map((s) => s.attempts))}, ${searches.filter((s) => s.fallback).length}`
  );

  const pooled = flushes.map((f) => pooledHandsLeak(f.ref, f.opened));
  r.leakHead.push(`${flushes.length} flushes`);
  r.leakPattern.push(String(Math.max(...opened.map(patternLeak))));
  r.leakHands.push(String(Math.max(...pooled.map((p) => p.crossedOff))));
  r.leakLast.push(
    `${sum(pooled.map((p) => p.lastResorts))} of ${flushes.length * POOLED_HANDS}`
  );

  const run = (crowd: Crowd, stallBreaker = false): CrowdResult[] =>
    flushes.map((f) => playCrowd(f.ref, f.opened, rng, crowd, stallBreaker));

  const mixed = run(MIXED);
  r.mixedHead.push(`${flushes.length} flushes`);
  r.cracked.push(pct(crackedOf(mixed).length / mixed.length));
  r.tastings.push(spread(crackedOf(mixed).map((c) => c.tastings)));
  r.logEntries.push(logAtCrack(mixed));
  r.over80.push(overrun(mixed));
  r.players.push(spread(crackedOf(mixed).map((c) => c.players)));
  r.dying.push(
    share(
      mixed,
      (c) => c.deaths,
      (c) => c.tastings
    )
  );
  r.dyingSittings.push(
    share(
      mixed,
      (c) => c.deadSittings,
      (c) => c.players
    )
  );
  r.pay.push(
    (
      sum(mixed.map((c) => c.banked)) / sum(mixed.map((c) => c.survivals))
    ).toFixed(2)
  );
  r.calls.push(callLine(mixed));
  const single = (bot: Bot): string => {
    const runs = run(only(bot));
    return `${pct(crackedOf(runs).length / runs.length)}, ${logAtCrack(runs)}`;
  };
  r.allRandom.push(single('random'));
  r.allGreedy.push(single('greedy'));
  r.allCautious.push(single('cautious'));

  const people = run(PEOPLE);
  r.peopleHead.push(`${flushes.length} flushes`);
  r.pCracked.push(pct(crackedOf(people).length / people.length));
  r.pTastings.push(spread(crackedOf(people).map((c) => c.tastings)));
  r.pLog.push(logAtCrack(people));
  r.pOver80.push(overrun(people));
  r.pPlayers.push(spread(crackedOf(people).map((c) => c.players)));
  r.pDying.push(
    share(
      people,
      (c) => c.deaths,
      (c) => c.tastings
    )
  );
  r.pDyingSittings.push(
    share(
      people,
      (c) => c.deadSittings,
      (c) => c.players
    )
  );
  const oneDot = (results: readonly CrowdResult[]): string =>
    share(
      results,
      (c) => c.oneDotPlates,
      (c) => c.players
    );
  r.pOneDot.push(oneDot(people));
  r.pCalls.push(callLine(people));
  r.pReader.push(botLine(people, 'reader'));
  r.pBlind.push(botLine(people, 'random'));
  r.pTimid.push(botLine(people, 'timid'));
  r.pThrill.push(botLine(people, 'thrill'));
  const quiet = run(silent(PEOPLE));
  r.pSilentLog.push(logAtCrack(quiet));
  r.pSilentOver.push(`${overrun(quiet)} / ${oneDot(quiet)}`);

  const timid = run(TIMID_HEAVY);
  r.timidHead.push(`${flushes.length} flushes`);
  r.tLog.push(logAtCrack(timid));
  r.tOver80.push(overrun(timid));
  r.tDying.push(
    `${share(
      timid,
      (c) => c.deaths,
      (c) => c.tastings
    )} / ${share(
      timid,
      (c) => c.deadSittings,
      (c) => c.players
    )}`
  );
  r.tOneDot.push(oneDot(timid));

  const quietBroken = run(silent(PEOPLE), true);
  const timidBroken = run(TIMID_HEAVY, true);
  r.stallHead.push(`${flushes.length} flushes`);
  r.sPeopleLog.push(logAtCrack(quietBroken));
  r.sPeopleOver.push(`${overrun(quietBroken)} / ${oneDot(quietBroken)}`);
  r.sTimidLog.push(logAtCrack(timidBroken));
  r.sTimidOver.push(`${overrun(timidBroken)} / ${oneDot(timidBroken)}`);
  r.sBites.push(
    `${mean(timidBroken.map((c) => c.oldTimerBites)).toFixed(2)} / ${Math.max(...timidBroken.map((c) => c.oldTimerBites))}`
  );
  const cautiousBroken = run(only('cautious'), true);
  r.sCautious.push(
    `${pct(crackedOf(cautiousBroken).length / cautiousBroken.length)}, ${logAtCrack(cautiousBroken)}`
  );
  r.sCautiousBites.push(
    `${mean(cautiousBroken.map((c) => c.oldTimerBites)).toFixed(2)} / ${Math.max(...cautiousBroken.map((c) => c.oldTimerBites))}`
  );

  const lones: LoneResult[] = [];
  for (const f of flushes) {
    for (let h = 0; h < LONE_HANDS; h++)
      lones.push(lone(f.ref, f.opened, `lone-${h}`, rng));
  }
  // A call is one guess among what stands: worth callPay(n) / n points. With
  // one theory standing the flush is cracked and takes no call: worth 0.
  const callWorth = (n: number): number => (n < 2 ? 0 : callPay(n) / n);
  r.loneHead.push(`${lones.length} hands`);
  r.loneBlindCall.push(mean(afterSeeds.map(callWorth)).toFixed(2));
  r.loneStanding.push(spread(lones.map((l) => l.standing)));
  r.loneDeduce.push(
    pct(lones.filter((l) => l.standing === 1).length / lones.length)
  );
  r.loneCall.push(mean(lones.map((l) => callWorth(l.standing))).toFixed(2));
  r.loneDied.push(pct(lones.filter((l) => l.died).length / lones.length));
  r.loneBest.push(pct(lones.filter((l) => l.best === 1).length / lones.length));
  r.loneBestStanding.push(spread(lones.map((l) => l.best)));
  const readerLine = (results: readonly LoneResult['readerOne'][]): string =>
    `${mean(results.map((x) => x.points)).toFixed(2)} / ${pct(results.filter((x) => x.died).length / results.length)}`;
  r.loneReaderOne.push(readerLine(lones.map((l) => l.readerOne)));
  r.loneReaderThree.push(readerLine(lones.map((l) => l.readerThree)));

  const drip = flushes.map((f) =>
    oldTimersOnly(f.ref, f.opened, OLD_TIMER_DRIP[tier], false)
  );
  const empties = flushes.map((f) => oldTimersOnly(f.ref, f.opened, 200, true));
  r.emptyHead.push(`${empties.length} flushes`);
  r.dripStanding.push(spread(drip.map((e) => e.standing)));
  r.dripCount.push(
    `${mean(drip.map((e) => e.extra)).toFixed(2)} (${OLD_TIMER_DRIP[tier]})`
  );
  r.emptyCracked.push(
    pct(empties.filter((e) => e.cracked).length / empties.length)
  );
  r.emptyExtra.push(spread(empties.map((e) => e.extra)));
  r.emptyStanding.push(spread(empties.map((e) => e.standing)));
}

const widths = [
  Math.max(...rows.map(([label]) => label.length)),
  ...TIERS.map((_, i) =>
    Math.max(8, ...rows.map(([, cells]) => (cells[i] ?? '').length))
  ),
];
const line = (cells: readonly string[]): string =>
  cells
    .map((cell, i) => cell.padEnd(widths[i] ?? 0))
    .join('  ')
    .trimEnd();

console.log(
  `Probably Edible balance: ${PER_TIER} flushes per tier, launch ${LAUNCH}, ` +
    `kill bands ${TIERS.map((t) => `${KILL_BAND[t].min}-${KILL_BAND[t].max}%`).join(' / ')}`
);
console.log('');
console.log(line(['', 'tier 1', 'tier 2', 'tier 3']));
console.log(line(widths.map((w) => '-'.repeat(w))));
for (const [label, cells] of rows) console.log(line([label, ...cells]));

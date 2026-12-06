// Balance simulator for the rule engine.
//
//   node tools/sim/balance.ts [flushes-per-tier]      (default 600)
//
// Plays whole flushes with the real engine (openFlush, dealHand, foldFlush,
// judgeTasting, judgeCall, nextOldTimerTasting) and prints, per tier, how long
// a flush takes to crack, how many foragers die, what a bite pays, what the
// old-timers leave behind in an empty subreddit, what one player alone can
// work out, and what leaks. Everything is seeded: the same command prints the
// same table.
//
// Every player is dealt a hand when they arrive, from the Log as it stands at
// that moment, and keeps it for the sitting: up to three bites and at most
// one call. A call ends the sitting, and a wrong one halves the bank.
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
//               more, then calls a standing theory at random if 3 or fewer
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
//   Where a crowd "calls", three arrivals in ten are callers: when they have
//   finished eating (or died), and 3 or fewer theories stand, they call one
//   of them at random. (That flatters people: it assumes they can tell which
//   theories still stand.)
//
// Sections:
//   leaks   What a reader of the public source, or a crowd pooling its
//           hands, could cross off beyond what the fold counts. All zero by
//           construction; the rows are here so a regression shows.
//   hands   Every hand the simulator deals, at the opening and mid-flush:
//           how often the dealer had to give something up (hand.ts lists
//           the steps), and what the plates pay.
//   crowd   Players arrive one after another until one theory is left. A
//           flush still open after 500 players counts as not cracked. No
//           old-timer eats after the seeds: this is the busy subreddit.
//   stall   The same crowds with the stall-breaker: when STALL_AFTER player
//           tastings in a row have ruled nothing out, an old-timer eats
//           (nextOldTimerTasting, mayCrack: true).
//   lone    One player, the seeds and their own hand, nobody else: the
//           visitor who arrives the minute a flush opens.
//           `thorough` (oracle) wants the rule, not the points: up to 3
//           bites, each the mushroom that splits the standing theories most
//           evenly, stopping at death. `expert` (oracle) plays for the crack
//           and nothing else: it knows which theories stand, not which is
//           the rule, and takes the three bites most likely to leave one
//           (it eats nothing if none could). That is "three well-chosen
//           bites". `best case` is the luckiest possible order of up to 3
//           bites from the same hand: an upper bound no strategy can beat.
//   drip    Nobody plays. The old-timers go on tasting (mayCrack: false)
//           until DRIP_UNTIL or fewer theories stand or none of them is
//           left alive. Then one visitor arrives, is dealt a hand from that
//           Log, and plays alone: the same reader, thorough, expert and best
//           case.

import {
  DRIP_UNTIL,
  MAX_SEEDS,
  OLD_TIMER_DRIP_MAX,
  SEED_BAND,
  STALL_AFTER,
  callPay,
  dayPoints,
  eatPay,
  flushTier,
  foldFlush,
  judgeCall,
  judgeTasting,
  nextOldTimerTasting,
  oldTimerDripDue,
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
import {
  FINISH_UNDER,
  RELAXATIONS,
  dealHandReport,
  handFacts,
} from '../../src/server/engine/hand.ts';
import {
  KILL_BAND,
  afterTasting,
  killVotes,
  sameKillSet,
  standingIndices,
  theoryAt,
} from '../../src/server/engine/theories.ts';
import type { Standing } from '../../src/server/engine/theories.ts';
import { traitStats } from '../../src/shared/log.ts';
import type { LogEntry, Who } from '../../src/shared/log.ts';
import { OLD_TIMERS } from '../../src/shared/oldtimers.ts';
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
const SWAPPED_HANDS = 6;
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

// --- dealing ------------------------------------------------------------------

// Every hand the simulator deals goes through here, so the HANDS section
// covers them all.
type HandTally = {
  hands: number;
  relaxed: number[]; // by step of the dealer's ladder
  unsuited: number; // hands that fail 2 safe and 1 deadly under a standing theory
  dull: number; // hands dealt with theories to tell apart, all five paying 1
  twoRich: number; // hands with two or more mushrooms of 3 dots or more
  rich: number; // mushrooms of 3 dots or more, summed
  open: number; // hands dealt while more than one theory stood
  late: number; // hands dealt with FINISH_UNDER or fewer theories standing
  unfinishable: number; // of those, plates that could not finish the job
};
const newTally = (): HandTally => ({
  hands: 0,
  relaxed: RELAXATIONS.map(() => 0),
  unsuited: 0,
  dull: 0,
  twoRich: 0,
  rich: 0,
  open: 0,
  late: 0,
  unfinishable: 0,
});
let tally = newTally();

const deal = (fold: Fold, ref: FlushRef, uid: string): number[] => {
  const { hand, relaxed } = dealHandReport(fold, { ...ref, uid });
  const facts = handFacts(fold, hand);
  tally.hands += 1;
  tally.relaxed[relaxed] = (tally.relaxed[relaxed] ?? 0) + 1;
  if (facts.unsuited > 0) tally.unsuited += 1;
  if (fold.standing.count > 1) {
    tally.open += 1;
    tally.rich += facts.rich;
    if (facts.rich >= 2) tally.twoRich += 1;
    if (facts.paying === 0) tally.dull += 1;
    if (fold.standing.count <= FINISH_UNDER) {
      tally.late += 1;
      if (facts.unfinishable > 0) tally.unfinishable += 1;
    }
  }
  return hand;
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
  lostToCalls: number; // points wrong calls took out of banks
  players: number;
  deadSittings: number;
  oneDotPlates: number; // arrivals whose whole plate paid 1
  oldTimerBites: number; // stall-breaker tastings
  byBot: Map<Bot, BotTally>;
  rows: LogEntry[]; // everything written after the seeds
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
    lostToCalls: 0,
    players: 0,
    deadSittings: 0,
    oneDotPlates: 0,
    oldTimerBites: 0,
    byBot: new Map(),
    rows,
  };
  const nextSeq = (): number => MAX_SEEDS + rows.length + 1;

  for (let p = 0; p < MAX_PLAYERS && !fold.cracked; p++) {
    const uid = `bot-${p}`;
    const who: Who = { uid, name: uid };
    const bot = pickBot(rng, crowd);
    const left = deal(fold, ref, uid);
    const bites = bitesFor(bot, rng);
    result.players += 1;
    if (left.every((id) => eatPay(id, fold.standing) === 1)) {
      result.oneDotPlates += 1;
    }
    let alive = true;
    const callsAtAll =
      bot === 'caller' || (crowd.calls && rng.next() < CALL_CHANCE);

    for (let bite = 0; bite < bites && alive && !fold.cracked; bite++) {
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

    // A caller calls last, dead or not: the call ends the sitting anyway.
    if (callsAtAll && !fold.cracked && fold.standing.count <= CALL_AT) {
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
      result.calls += 1;
      if (entry.correct) result.rightCalls += 1;
      result.lostToCalls += sittingOf(fold, uid).lost;
    }

    const sitting = sittingOf(fold, uid);
    const botTally = result.byBot.get(bot) ?? {
      sittings: 0,
      dead: 0,
      points: 0,
    };
    botTally.sittings += 1;
    botTally.points += dayPoints(sitting);
    if (sitting.dead) {
      botTally.dead += 1;
      result.deadSittings += 1;
    }
    result.byBot.set(bot, botTally);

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

type Alone = { points: number; died: boolean; standing: number };

type LoneResult = {
  start: number; // standing when the visitor arrives
  standing: number; // after the thorough player's bites
  died: boolean;
  best: number; // fewest standing over every possible order of up to 3 bites
  expert: { cracked: boolean; died: boolean; tried: boolean };
  reader: Alone; // the people bot, with its nerve
  readerOne: Alone;
  readerThree: Alone;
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

// The expert's sum: the best chance of leaving one theory standing with
// `bites` bites from `left`, taking every standing theory as equally likely
// to be the rule, and the mushroom to eat first to get it. A death ends the
// sitting, so it only helps when a single theory condemns the mushroom.
const crackChance = (
  standing: Standing,
  left: readonly number[],
  bites: number
): { chance: number; pick: number | null } => {
  if (standing.count === 1) return { chance: 1, pick: null };
  let best: { chance: number; pick: number | null } = { chance: 0, pick: null };
  if (bites === 0) return best;
  const n = standing.count;
  let bestVotes = n;
  for (const id of left) {
    const votes = killVotes(standing, id);
    if (votes === 0 || votes === n) continue;
    const after = crackChance(
      afterTasting(standing, id, false),
      left.filter((other) => other !== id),
      bites - 1
    );
    const chance = (votes === 1 ? 1 / n : 0) + ((n - votes) / n) * after.chance;
    // On equal chances, the mushroom fewer theories condemn.
    if (
      chance > best.chance ||
      (chance === best.chance && chance > 0 && votes < bestVotes)
    ) {
      best = { chance, pick: id };
      bestVotes = votes;
    }
  }
  return best;
};

// The reader alone with the Log as it stands (`base`: the rows after the
// seeds). With `nerve` it is the people bot: it wants 2 dots or more and
// stops when the next mushroom looks too likely to kill. Without, it eats a
// fixed number of bites, least dangerous-looking first (to compare plans).
const readerAlone = (
  opened: OpenedFlush,
  base: readonly LogEntry[],
  hand: readonly number[],
  uid: string,
  rng: Rng,
  bites: number,
  nerve: boolean
): Alone => {
  const who: Who = { uid, name: uid };
  const rows: LogEntry[] = [...base];
  const left = [...hand];
  let fold = foldFlush(opened, rows);
  for (let bite = 0; bite < bites && !fold.cracked; bite++) {
    const entries = [...opened.seeds, ...rows];
    const species = nerve
      ? choose('reader', rng, left, fold, entries, bite)
      : lowest(rng, left, (id) => looksDeadly(entries, id));
    if (species === null) break;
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
  return {
    points: dayPoints(sitting),
    died: sitting.dead,
    standing: fold.standing.count,
  };
};

// One visitor, alone with the Log as it stands, dealt a hand from it.
const lone = (
  ref: FlushRef,
  opened: OpenedFlush,
  base: readonly LogEntry[],
  uid: string,
  rng: Rng
): LoneResult => {
  const { rule } = opened;
  const arrival = foldFlush(opened, base);
  const start = arrival.standing;
  const hand = deal(arrival, ref, uid);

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
  // Expert: plays for the crack and nothing else, knowing which theories
  // stand but not which is the rule. Eats nothing when no three bites could
  // do it.
  const expert = { cracked: start.count === 1, died: false, tried: false };
  {
    let standingNow = start;
    const cards = [...hand];
    for (
      let bitesLeft = 3;
      bitesLeft > 0 && standingNow.count > 1;
      bitesLeft--
    ) {
      const { pick } = crackChance(standingNow, cards, bitesLeft);
      if (pick === null) break;
      expert.tried = true;
      cards.splice(cards.indexOf(pick), 1);
      expert.died = ruleKills(rule, pick);
      standingNow = afterTasting(standingNow, pick, expert.died);
      if (expert.died) break;
    }
    expert.cracked = standingNow.count === 1;
  }

  const read = (bitesWanted: number, nerve: boolean): Alone =>
    readerAlone(opened, base, hand, uid, rng, bitesWanted, nerve);
  return {
    start: start.count,
    standing: standing.count,
    died,
    best,
    expert,
    reader: read(3, true),
    readerOne: read(1, false),
    readerThree: read(3, false),
  };
};

// --- stall-breaker and drip ---------------------------------------------------

type DripResult = {
  rows: LogEntry[];
  standing: number; // when the old-timers stop
  tastings: number;
  alive: number; // old-timers left alive
  minutes: number; // from the opening to the last tasting
};

const livingOldTimers = (fold: Fold): number =>
  OLD_TIMERS.filter((o) => fold.sittings.get(o.uid)?.dead !== true).length;

// Nobody plays: the old-timers take every drip tasting that falls due, in
// order and dated when due, as a route would run them.
const runDrip = (ref: FlushRef, opened: OpenedFlush): DripResult => {
  const rows: LogEntry[] = [];
  // Far enough ahead that the whole schedule is due.
  const schedule = oldTimerDripDue(opened, ref, rows, NOW + 7 * 86_400_000);
  let last = NOW;
  for (const due of schedule) {
    const tasting = nextOldTimerTasting(opened, ref, due.k, rows, {
      mayCrack: false,
    });
    if (tasting === null) continue;
    rows.push(
      judgeTasting({
        rule: opened.rule,
        before: foldFlush(opened, rows),
        seq: MAX_SEEDS + rows.length + 1,
        who: tasting.who,
        species: tasting.species,
        ts: due.at,
      })
    );
    last = due.at;
  }
  const fold = foldFlush(opened, rows);
  if (fold.cracked) throw new Error('the drip cracked a flush');
  if (fold.steps.some((step) => step.voided)) {
    throw new Error('a drip tasting was voided');
  }
  return {
    rows,
    standing: fold.standing.count,
    tastings: rows.length,
    alive: livingOldTimers(fold),
    minutes: (last - NOW) / 60_000,
  };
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
// bite, by pooling their plates and reasoning "every plate holds at least 2
// safe and 1 deadly": any theory under which some plate would not.
const pooledHandsLeak = (ref: FlushRef, opened: OpenedFlush): number => {
  const fold = foldFlush(opened, []);
  const standing = standingIndices(fold.standing);
  const refuted = new Set<number>();
  for (let h = 0; h < POOLED_HANDS; h++) {
    const hand = deal(fold, ref, `pool-${h}`);
    for (const index of standing) {
      const { rule } = theoryAt(opened.tier, index);
      const deadly = hand.filter((id) => ruleKills(rule, id)).length;
      if (deadly < 1 || deadly > 3) refuted.add(index);
    }
  }
  return refuted.size;
};

// Hands that come out differently when another standing theory is the hidden
// rule behind the same public record (the same seeds, rows and barred list).
// `rows` is a Log some way into the flush; the opening is tried as well.
const swappedRuleLeak = (
  ref: FlushRef,
  opened: OpenedFlush,
  rows: readonly LogEntry[]
): number => {
  let changed = 0;
  const logs: (readonly LogEntry[])[] = [[], rows];
  for (const log of logs) {
    const fold = foldFlush(opened, log);
    if (fold.cracked) continue;
    const others = standingIndices(fold.standing)
      .map((index) => theoryAt(opened.tier, index).rule)
      .filter((rule) => !sameKillSet(rule, opened.rule));
    for (const rule of [others[0], others[others.length - 1]]) {
      if (rule === undefined) continue;
      const forged = foldFlush({ ...opened, rule }, log);
      for (let h = 0; h < SWAPPED_HANDS; h++) {
        const key = { ...ref, uid: `swap-${h}` };
        const a = dealHandReport(fold, key).hand;
        const b = dealHandReport(forged, key).hand;
        if (a.join() !== b.join()) changed += 1;
      }
    }
  }
  return changed;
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

const table: [string, string[]][] = [];
const row = (label: string): string[] => {
  const cells: string[] = [];
  table.push([label, cells]);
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
  seedAlive: row('old-timers alive after the seeds (median, min)'),
  seedPattern: row('flushes opening with a "2+ eaten, all dead" line'),
  seedSearch: row('seed search: drafts tried (median / max), fell back'),
  g0: row(''),
  leakHead: row('LEAKS (should all be 0)'),
  leakPattern: row('theories a reader of the seed generator could cross off'),
  leakHands: row(
    `theories ${POOLED_HANDS} pooled opening hands could cross off`
  ),
  leakSwap: row('hands that change with another standing theory hidden'),
  g1: row(''),
  handHead: row('HANDS (every hand dealt below, opening and mid-flush)'),
  handRelaxed: row('dealer gave nothing up'),
  handSteps: row(
    `gave way at step ${RELAXATIONS.slice(1)
      .map((_, i) => i + 1)
      .join(' / ')} (hands)`
  ),
  handUnsuited: row('hands not 2 safe + 1 deadly under some standing theory'),
  handRich: row('plates with two or more mushrooms of 3+ dots'),
  handRichMean: row('mushrooms of 3+ dots per plate (mean)'),
  handDull: row('dull plates (all five pay 1, theories still to tell apart)'),
  handLate: row(
    `plates dealt with ${FINISH_UNDER} or fewer standing / that cannot finish the job`
  ),
  g2: row(''),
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
  g3: row(''),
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
  pCallCost: row('points a wrong call took from the bank (mean)'),
  pReader: row('reader: points per sitting / sittings dead'),
  pBlind: row('blind: points per sitting / sittings dead'),
  pTimid: row('timid: points per sitting / sittings dead'),
  pThrill: row('thrill: points per sitting / sittings dead'),
  pSilentLog: row('nobody calls: Log entries at crack'),
  pSilentOver: row('nobody calls: over 80 or never / one-dot plates'),
  g4: row(''),
  timidHead: row('CROWD, TIMID-HEAVY (70% timid, 20% reader, 10% blind)'),
  tLog: row('Log entries at crack (median / p90 / max)'),
  tOver80: row('flushes over 80 Log entries, or never cracked'),
  tDying: row('player tastings that die / sittings that end dead'),
  tOneDot: row('arrivals whose whole plate pays 1 dot'),
  g5: row(''),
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
  g6: row(''),
  loneHead: row('LONE AT THE OPENING (seeds + own hand only)'),
  loneBlindCall: row('blind call straight after seeds: worth (points)'),
  loneStanding: row(
    'thorough: standing after up to 3 bites (median / p90 / max)'
  ),
  loneDeduce: row('thorough: cracks it (one theory left)'),
  loneCall: row(
    'thorough: a call afterwards is worth (points; 0 once cracked)'
  ),
  loneDied: row('thorough: dies along the way'),
  loneExpert: row('expert (plays for the crack): cracks it / dies'),
  loneBest: row('best case: some 3 bites crack it'),
  loneBestStanding: row('best case standing (median / p90 / max)'),
  loneReader: row('reader: cracks it / dies / points'),
  loneReaderOne: row('reader, one bite: points / dies'),
  loneReaderThree: row('reader, three bites: points / dies'),
  g7: row(''),
  dripHead: row(
    `DRIP (nobody plays; old-timers taste until ${DRIP_UNTIL} or fewer stand)`
  ),
  dripStanding: row('standing when the drip ends (median / p90 / max)'),
  dripEnds: row(`ends at ${DRIP_UNTIL} or fewer / with every old-timer dead`),
  dripSplit: row('ends with 2 / 3 / 4 / more standing (share of flushes)'),
  dripCount: row(
    `drip tastings (median / p90 / max; the cap is ${OLD_TIMER_DRIP_MAX})`
  ),
  dripHours: row('hours from opening to the last one (median / p90 / max)'),
  dripAlive: row('old-timers alive at the end (median, min)'),
  dripLog: row('Log entries the visitor finds (median / p90 / max)'),
  afterHead: row('then one visitor, alone:'),
  afterReader: row('  reader: cracks it / dies / points'),
  afterReaderThree: row('  reader, all three bites: cracks it / dies'),
  afterReaderCall: row('  reader: a call after the bites is worth (points)'),
  afterThorough: row('  thorough (oracle): cracks it / dies'),
  afterExpert: row('  expert (plays for the crack): cracks it / dies'),
  afterBest: row('  best case: some 3 bites crack it'),
};

const botLine = (results: readonly CrowdResult[], bot: Bot): string => {
  const tallies = results.flatMap((c) => {
    const one = c.byBot.get(bot);
    return one === undefined ? [] : [one];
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
const shareOf = <T>(items: readonly T[], test: (item: T) => boolean): string =>
  pct(items.filter(test).length / items.length);
// A call is one guess among what stands: worth callPay(n) / n points. With
// one theory standing the flush is cracked and takes no call: worth 0.
const callWorth = (n: number): number => (n < 2 ? 0 : callPay(n) / n);
const aloneLine = (results: readonly Alone[]): string =>
  `${shareOf(results, (x) => x.standing === 1)} / ${shareOf(results, (x) => x.died)} / ${mean(results.map((x) => x.points)).toFixed(2)}`;
const pointsLine = (results: readonly Alone[]): string =>
  `${mean(results.map((x) => x.points)).toFixed(2)} / ${shareOf(results, (x) => x.died)}`;

for (const tier of TIERS) {
  const refs = refsFor(tier);
  const rng = makeRng(`balance-${tier}`);
  const band = SEED_BAND[tier];
  tally = newTally();

  const flushes = refs.map((ref) => ({ ref, opened: openFlush(ref, NOW) }));
  const opened = flushes.map((f) => f.opened);
  const openings = opened.map((o) => foldFlush(o, []));
  const afterSeeds = openings.map((fold) => fold.standing.count);
  const aliveAfterSeeds = openings.map(livingOldTimers);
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
  r.seedAlive.push(
    `${quantile(aliveAfterSeeds, 0.5)}, ${Math.min(...aliveAfterSeeds)}`
  );
  r.seedPattern.push(pct(allDeadLine.length / opened.length));
  r.seedSearch.push(
    `${quantile(
      searches.map((s) => s.attempts),
      0.5
    )} / ${Math.max(...searches.map((s) => s.attempts))}, ${searches.filter((s) => s.fallback).length}`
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
  const wrongCalls = sum(people.map((c) => c.calls - c.rightCalls));
  r.pCallCost.push(
    wrongCalls === 0
      ? 'n/a'
      : (sum(people.map((c) => c.lostToCalls)) / wrongCalls).toFixed(2)
  );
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
      lones.push(lone(f.ref, f.opened, [], `lone-${h}`, rng));
  }
  r.loneHead.push(`${lones.length} hands`);
  r.loneBlindCall.push(mean(afterSeeds.map(callWorth)).toFixed(2));
  r.loneStanding.push(spread(lones.map((l) => l.standing)));
  r.loneDeduce.push(shareOf(lones, (l) => l.standing === 1));
  r.loneCall.push(mean(lones.map((l) => callWorth(l.standing))).toFixed(2));
  r.loneDied.push(shareOf(lones, (l) => l.died));
  r.loneExpert.push(
    `${shareOf(lones, (l) => l.expert.cracked)} / ${shareOf(lones, (l) => l.expert.died)}`
  );
  r.loneBest.push(shareOf(lones, (l) => l.best === 1));
  r.loneBestStanding.push(spread(lones.map((l) => l.best)));
  r.loneReader.push(aloneLine(lones.map((l) => l.reader)));
  r.loneReaderOne.push(pointsLine(lones.map((l) => l.readerOne)));
  r.loneReaderThree.push(pointsLine(lones.map((l) => l.readerThree)));

  const drips = flushes.map((f) => runDrip(f.ref, f.opened));
  const ends = drips.map((d) => d.standing);
  r.dripHead.push(`${drips.length} flushes`);
  r.dripStanding.push(spread(ends));
  r.dripEnds.push(
    `${shareOf(drips, (d) => d.standing <= DRIP_UNTIL)} / ${shareOf(drips, (d) => d.standing > DRIP_UNTIL && d.alive === 0)}`
  );
  r.dripSplit.push(
    [2, 3, 4]
      .map((n) => shareOf(ends, (e) => e === n))
      .concat(shareOf(ends, (e) => e > 4))
      .join(' / ')
  );
  r.dripCount.push(spread(drips.map((d) => d.tastings)));
  const taken = drips.filter((d) => d.tastings > 0);
  r.dripHours.push(
    taken.length === 0
      ? 'n/a'
      : [0.5, 0.9, 1]
          .map((q) =>
            (
              quantile(
                taken.map((d) => d.minutes),
                q
              ) / 60
            ).toFixed(1)
          )
          .join(' / ')
  );
  r.dripAlive.push(
    `${quantile(
      drips.map((d) => d.alive),
      0.5
    )}, ${Math.min(...drips.map((d) => d.alive))}`
  );
  r.dripLog.push(
    spread(drips.map((d, i) => (opened[i]?.seeds.length ?? 0) + d.tastings))
  );
  const visitors: LoneResult[] = [];
  flushes.forEach((f, i) => {
    const base = drips[i]?.rows ?? [];
    for (let h = 0; h < LONE_HANDS; h++)
      visitors.push(lone(f.ref, f.opened, base, `visitor-${h}`, rng));
  });
  r.afterHead.push(`${visitors.length} hands`);
  r.afterReader.push(aloneLine(visitors.map((v) => v.reader)));
  r.afterReaderThree.push(
    `${shareOf(visitors, (v) => v.readerThree.standing === 1)} / ${shareOf(visitors, (v) => v.readerThree.died)}`
  );
  r.afterReaderCall.push(
    mean(visitors.map((v) => callWorth(v.reader.standing))).toFixed(2)
  );
  r.afterThorough.push(
    `${shareOf(visitors, (v) => v.standing === 1)} / ${shareOf(visitors, (v) => v.died)}`
  );
  r.afterExpert.push(
    `${shareOf(visitors, (v) => v.expert.cracked)} / ${shareOf(visitors, (v) => v.expert.died)}`
  );
  r.afterBest.push(shareOf(visitors, (v) => v.best === 1));

  // Leaks last, so that the hands they deal are counted with the rest. The
  // mid-flush Log for the swap test is the first half of a people-crowd Log.
  r.leakHead.push(`${flushes.length} flushes`);
  r.leakPattern.push(String(Math.max(...opened.map(patternLeak))));
  r.leakHands.push(
    String(Math.max(...flushes.map((f) => pooledHandsLeak(f.ref, f.opened))))
  );
  r.leakSwap.push(
    `${sum(
      flushes.map((f, i) => {
        const log = people[i]?.rows ?? [];
        return swappedRuleLeak(
          f.ref,
          f.opened,
          log.slice(0, Math.floor(log.length / 2))
        );
      })
    )}`
  );

  r.handHead.push(`${tally.hands} hands`);
  r.handRelaxed.push(pct((tally.relaxed[0] ?? 0) / tally.hands));
  r.handSteps.push(tally.relaxed.slice(1).join(' / '));
  r.handUnsuited.push(String(tally.unsuited));
  r.handRich.push(pct(tally.twoRich / tally.open));
  r.handRichMean.push((tally.rich / tally.open).toFixed(2));
  r.handDull.push(String(tally.dull));
  r.handLate.push(`${tally.late} / ${tally.unfinishable}`);
}

const widths = [
  Math.max(...table.map(([label]) => label.length)),
  ...TIERS.map((_, i) =>
    Math.max(8, ...table.map(([, cells]) => (cells[i] ?? '').length))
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
for (const [label, cells] of table) console.log(line([label, ...cells]));

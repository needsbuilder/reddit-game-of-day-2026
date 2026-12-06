// Every mapping from server state to what the page shows lives here. Pure:
// no DOM, no React, no fetch. The components only lay out what this returns,
// so a change in the contract (src/shared/api.ts) is absorbed in this file.

import type {
  Bite,
  FlushState,
  LogLine,
  Page,
  PatchState,
  PostCard,
  SittingState,
} from '../../shared/api.ts';
import type { Fate } from '../../shared/log.ts';
import { MAX_BITES, traitStats } from '../../shared/log.ts';
import type { EatEntry, TraitStat } from '../../shared/log.ts';
import { oldTimerByUid } from '../../shared/oldtimers.ts';
import type { Literal, Rule, Tier } from '../../shared/rules.ts';
import {
  ruleKills,
  ruleLiterals,
  tierAnnouncement,
  traitSize,
  traitSlot,
  traitValueLabel,
} from '../../shared/rules.ts';
import {
  SPECIES_COUNT,
  TRAITS,
  speciesIdFromIndices,
  traitIndices,
} from '../../shared/species.ts';
import type { TraitKey } from '../../shared/species.ts';
import {
  RIGHT_CALL_REMARK,
  remarkFor,
  wrongCallRemark,
} from '../copy/select.ts';
import { hashString } from '../../shared/prng.ts';
import { nameOf, ordinal } from '../words.ts';

// --- the Log -------------------------------------------------------------------

/** A trait value the Log is filtered by. */
export type Filter = { trait: TraitKey; value: number };

/** Who wrote a row, as the page names them. */
export type RowWho = {
  uid: string;
  /** "u/name", or an old-timer's plain name. */
  name: string;
  oldTimer: boolean;
  /** The viewer's own row. */
  you: boolean;
  avatar: string | null;
  /** An old-timer's bio and running count of deaths. */
  bio: string | null;
  deaths: number | null;
};

export type LogRow =
  | {
      kind: 'eat';
      seq: number;
      /** The pencilled line number: position in the Log, from 1. */
      line: number;
      who: RowWho;
      species: number;
      fate: Fate;
      pay: number;
      remark: string | null;
    }
  | {
      kind: 'call';
      seq: number;
      line: number;
      who: RowWho;
      correct: boolean;
      pay: number;
      standing: number;
      /** A wrong call's guess, as a sentence, struck through. */
      struck: string | null;
      remark: string | null;
    };

/**
 * The flush the viewer's plate belongs to: a guest's practice flush, or the
 * open flush. Its Log is the one the trait table reads and filters.
 */
export const playFlush = (state: PatchState): FlushState =>
  state.practice ?? state.flush;

/** The whole Log of a flush, seeds first, in seq order. */
export const linesOf = (flush: FlushState): LogLine[] =>
  [...flush.seeds, ...flush.log].sort((a, b) => a.seq - b.seq);

const isEatLine = (line: LogLine): line is Extract<LogLine, { kind: 'eat' }> =>
  line.kind === 'eat';

/** Only the tastings, as the shared helpers take them. */
export const eatsOf = (lines: readonly LogLine[]): EatEntry[] =>
  lines.filter(isEatLine).map((line) => ({
    seq: line.seq,
    kind: 'eat',
    who: line.who,
    species: line.species,
    fate: line.fate,
    pay: line.pay,
    ts: line.ts,
  }));

/** The pencilled number of each line, by seq. */
export const lineNumbers = (lines: readonly LogLine[]): Map<number, number> =>
  new Map(lines.map((line, i) => [line.seq, i + 1]));

export const matchesFilter = (species: number, filter: Filter): boolean =>
  traitIndices(species)[traitSlot(filter.trait)] === filter.value;

/** The uid the server gives a guest's own bites in the practice Log. */
const GUEST_UID = 'guest';

const whoOf = (state: PatchState, line: LogLine): RowWho => {
  const old = line.who.oldTimer === true ? oldTimerByUid(line.who.uid) : null;
  const deaths = state.oldTimers.find((o) => o.uid === line.who.uid)?.deaths;
  const guestRow =
    state.practice !== null &&
    state.viewer.kind === 'guest' &&
    line.who.uid === GUEST_UID;
  return {
    uid: line.who.uid,
    name: guestRow ? 'a guest' : nameOf(line.who),
    oldTimer: line.who.oldTimer === true,
    you:
      guestRow ||
      (state.viewer.kind === 'player' && state.viewer.uid === line.who.uid),
    avatar: state.faces[line.who.uid] ?? null,
    bio: old?.bio ?? null,
    deaths: old === null ? null : (deaths ?? 0),
  };
};

/** The rows of the open flush's Log, newest first, optionally filtered. */
export const logRows = (
  state: PatchState,
  filter: Filter | null = null
): LogRow[] => {
  const flush = playFlush(state);
  const lines = linesOf(flush);
  const numbers = lineNumbers(lines);
  const bitesSoFar = new Map<string, number>();
  const rows: LogRow[] = [];
  for (const line of lines) {
    const who = whoOf(state, line);
    const at = numbers.get(line.seq) ?? 0;
    if (line.kind === 'eat') {
      const biteIndex = bitesSoFar.get(line.who.uid) ?? 0;
      bitesSoFar.set(line.who.uid, biteIndex + 1);
      rows.push({
        kind: 'eat',
        seq: line.seq,
        line: at,
        who,
        species: line.species,
        fate: line.fate,
        pay: line.pay,
        remark:
          line.fate === 'died'
            ? remarkFor({
                key: `${state.today.day}:${state.practice === null ? '' : 'p'}${flush.flush}:${line.seq}`,
                who: who.name,
                species: line.species,
                biteIndex,
              })
            : null,
      });
    } else {
      rows.push({
        kind: 'call',
        seq: line.seq,
        line: at,
        who,
        correct: line.correct,
        pay: line.pay,
        standing: line.standingBefore,
        struck: line.struck?.sentence ?? null,
        remark: line.correct ? RIGHT_CALL_REMARK : wrongCallRemark(line.lost),
      });
    }
  }
  const shown =
    filter === null
      ? rows
      : rows.filter(
          (row) => row.kind === 'eat' && matchesFilter(row.species, filter)
        );
  return shown.reverse();
};

/** "Only bare: six eaten, three dead." as numbers. */
export const filterCount = (
  rows: readonly LogRow[]
): { eaten: number; dead: number } => ({
  eaten: rows.length,
  dead: rows.filter((row) => row.kind === 'eat' && row.fate === 'died').length,
});

// --- the tally -----------------------------------------------------------------

export type Tally = {
  fed: number;
  dead: number;
  left: number;
  /** Earlier counts of theories, struck through, oldest first (at most 2). */
  was: number[];
};

/** The keeper's count for a flush. */
export const tallyOf = (
  flush: FlushState,
  totals: { fed: number; dead: number } | null = null
): Tally => {
  const counts: number[] = [];
  for (const line of linesOf(flush)) {
    if (line.eliminated <= 0) continue;
    if (counts[counts.length - 1] !== line.standingBefore) {
      counts.push(line.standingBefore);
    }
  }
  return {
    fed: totals?.fed ?? flush.fed,
    dead: totals?.dead ?? flush.dead,
    left: flush.standing,
    was: counts.filter((n) => n !== flush.standing).slice(-2),
  };
};

// --- the hand ------------------------------------------------------------------

export type Figure = {
  index: number;
  species: number;
  /** Ink dots on its tag: what it pays if you live, as the Log stands. */
  dots: number;
  bite: Bite | null;
};

export const handOf = (sitting: SittingState): Figure[] =>
  sitting.hand.map((species, index) => ({
    index,
    species,
    dots: sitting.dots[index] ?? 1,
    bite: sitting.bites.find((bite) => bite.species === species) ?? null,
  }));

/** Nothing more can be done in this sitting today. */
export const sittingDone = (sitting: SittingState): boolean =>
  sitting.dead ||
  sitting.called ||
  sitting.bitesLeft === 0 ||
  sitting.bites.length >= MAX_BITES;

/**
 * The sitting's flush is closed: cracked, or no longer the open one. Never so
 * for a guest's practice sitting.
 */
export const crackedUnderYou = (state: PatchState): boolean =>
  state.sitting !== null &&
  !state.sitting.practice &&
  (state.sitting.flushCracked || state.sitting.flush !== state.flush.flush);

/** How the sitting's flush came to be closed, for the words that say so. */
export type Closed =
  /** The viewer's own tasting (or call) cracked it (sitting.crackedBy). */
  | 'self'
  /**
   * Cracked by somebody else after the sitting's first bite, while it still
   * had bites to eat.
   */
  | 'mid'
  /** Cracked after the sitting had done what it could (or had called). */
  | 'since'
  /** Just cracked, and the next flush is not open yet. */
  | 'closing';

/**
 * Only 'mid' is "cracked while you were chewing": the crack came while the
 * sitting was alive, had not called and still had bites left. A sitting that
 * was over before its flush cracked was not interrupted by it.
 */
export const closedHow = (state: PatchState): Closed | null => {
  const sitting = state.sitting;
  if (sitting === null || sitting.practice) return null;
  if (crackedUnderYou(state)) {
    if (sitting.crackedBy === 'you') return 'self';
    // Chewing takes a bite: a sitting that has eaten nothing was idle, not
    // interrupted (a quiet reread brings the crack without a tap).
    return sitting.bites.length > 0 &&
      !sitting.called &&
      !sitting.dead &&
      sitting.bitesLeft > 0
      ? 'mid'
      : 'since';
  }
  return state.flush.closing ? 'closing' : null;
};

/**
 * The line above the Log's rows when the Log is not of the flush the hand
 * was dealt from: a guest's practice Log, or the open flush once the
 * sitting's own was cracked. null when the Log is the hand's own.
 */
export const logNoteFor = (state: PatchState): string | null => {
  if (state.practice !== null) {
    return 'The practice Log: the old-timers, and your own bites. Only foragers who are logged in write in the real one.';
  }
  const sitting = state.sitting;
  if (sitting === null || sitting.flush === state.flush.flush) return null;
  const from = ordinal(sitting.flush);
  const now = ordinal(state.flush.flush);
  switch (closedHow(state)) {
    case 'self':
      // A call can only come before the crack, so a sitting that called and
      // cracked its flush did it with the call.
      return `Your ${sitting.called ? 'call' : 'tasting'} cracked the ${from} flush. This is the Log of the ${now}.`;
    case 'mid':
      return `Your hand is from the ${from} flush, cracked while you chewed. This is the Log of the ${now}.`;
    default:
      return `Your hand was from the ${from} flush, cracked since. This is the Log of the ${now}.`;
  }
};

/** The page of the flush the sitting belongs to, once it is cracked. */
export const sittingPage = (state: PatchState): Page | null =>
  state.sitting === null
    ? null
    : (state.pages.find((page) => page.flush === state.sitting?.flush) ?? null);

/** What the Log says of each trait of a species: only the open flush's Log. */
export const statsFor = (state: PatchState, species: number): TraitStat[] =>
  traitStats(eatsOf(linesOf(playFlush(state))), species);

// --- where a visit begins ----------------------------------------------------------

export type Landing =
  /** An earlier day's post: that day's pages first. */
  | 'past'
  /** No sitting yet: begin one. */
  | 'start'
  /** Today has a cracked page this viewer has not seen. */
  | 'cracked'
  /** The sitting is over: the account and the Log. */
  | 'end'
  | 'plate';

export const pageKey = (page: Pick<Page, 'day' | 'flush'>): string =>
  `${page.day}:${page.flush}`;

/**
 * Where a cracked flush's Fig. A and Fig. B start (guideFigures' seed): from
 * the day and flush alone, so the cracked page, the past page and the Field
 * Guide line draw the same pair for the same flush.
 */
export const figureSeed = (page: Pick<Page, 'day' | 'flush'>): number =>
  hashString(pageKey(page)) % SPECIES_COUNT;

/** The newest of today's pages, if any. */
export const latestPage = (state: PatchState): Page | null =>
  state.pages[state.pages.length - 1] ?? null;

export const landingFor = (
  state: PatchState,
  seen: { past: boolean; pages: ReadonlySet<string> }
): Landing => {
  if (!state.post.isToday && state.post.day !== null && !seen.past) {
    return 'past';
  }
  if (state.sitting === null) return 'start';
  if (sittingDone(state.sitting)) return 'end';
  const page = latestPage(state);
  if (
    page !== null &&
    !seen.pages.has(pageKey(page)) &&
    state.sitting.bites.length === 0
  ) {
    return 'cracked';
  }
  return 'plate';
};

// --- Call it -------------------------------------------------------------------

export type Slot = 'a' | 'b';

export type Guess = { a: Literal | null; b: Literal | null; active: Slot };

export const EMPTY_GUESS: Guess = { a: null, b: null, active: 'a' };

export const blanksFor = (tier: Tier): Slot[] =>
  tier === 1 ? ['a'] : ['a', 'b'];

/** The guess as a rule, once every blank is filled. */
export const guessRule = (tier: Tier, guess: Guess): Rule | null => {
  if (guess.a === null) return null;
  if (tier === 1) return { tier: 1, a: guess.a };
  if (guess.b === null || guess.b.trait === guess.a.trait) return null;
  return { tier, a: guess.a, b: guess.b };
};

/** Do two rules condemn exactly the same species? */
export const sameRule = (x: Rule, y: Rule): boolean => {
  for (let id = 0; id < SPECIES_COUNT; id++) {
    if (ruleKills(x, id) !== ruleKills(y, id)) return false;
  }
  return true;
};

/** 5 + 3 x ceil(log2(standing)): what a right call pays (engine/scoring.ts). */
export const callPay = (standing: number): number =>
  5 + 3 * Math.ceil(Math.log2(Math.max(1, standing)));

/** What a wrong call takes: half the bank, rounded up. */
export const callRisk = (banked: number): number =>
  banked - Math.floor(banked / 2);

/** What the clerk of the Form says under the blanks. */
export type Clerk =
  | { kind: 'login' }
  | { kind: 'eat-first' }
  | { kind: 'cracked'; how: Closed }
  | { kind: 'called' }
  | { kind: 'incomplete'; blanks: number; standing: number }
  /** Somebody already called exactly this, and was wrong. */
  | { kind: 'struck'; by: LogLine; line: number }
  /** A tasting in the Log contradicts it. */
  | { kind: 'refuted'; by: LogLine; line: number }
  /** An earlier page of the field guide rules it out. */
  | { kind: 'barred' }
  | { kind: 'not-a-theory' }
  | {
      kind: 'open';
      standing: number;
      pay: number;
      lost: number;
      banked: number;
    };

/** The server's refusal of a call, kept until a blank changes. */
export type CallRefusal =
  | { verdict: 'not-a-theory' }
  | { verdict: 'ruled-out'; by: LogLine | null }
  | { verdict: 'eat-first' }
  | { verdict: 'cracked' }
  | { verdict: 'already-called' }
  | { verdict: 'login-required' }
  | { verdict: 'no-sitting' };

/** The first Log line a guess cannot live with, or null. */
export const contradiction = (
  lines: readonly LogLine[],
  rule: Rule
): { by: LogLine; struck: boolean } | null => {
  for (const line of lines) {
    if (line.kind === 'call') {
      if (line.struck !== null && sameRule(line.struck.rule, rule)) {
        return { by: line, struck: true };
      }
      continue;
    }
    const kills = ruleKills(rule, line.species);
    if ((line.fate === 'lived') === kills) return { by: line, struck: false };
  }
  return null;
};

export const clerkFor = (
  state: PatchState,
  guess: Guess,
  refusal: CallRefusal | null
): Clerk => {
  const sitting = state.sitting;
  if (state.viewer.kind === 'guest') return { kind: 'login' };
  if (sitting === null) return { kind: 'eat-first' };
  if (sitting.called) return { kind: 'called' };
  const closed = closedHow(state);
  if (closed !== null) return { kind: 'cracked', how: closed };
  if (sitting.bites.length === 0) return { kind: 'eat-first' };
  const lines = linesOf(state.flush);
  const numbers = lineNumbers(lines);
  if (refusal !== null) {
    switch (refusal.verdict) {
      case 'not-a-theory':
        return { kind: 'not-a-theory' };
      case 'ruled-out':
        return refusal.by === null
          ? { kind: 'barred' }
          : {
              kind: refusal.by.kind === 'call' ? 'struck' : 'refuted',
              by: refusal.by,
              line: numbers.get(refusal.by.seq) ?? 0,
            };
      case 'eat-first':
        return { kind: 'eat-first' };
      case 'cracked':
        return { kind: 'cracked', how: closedHow(state) ?? 'closing' };
      case 'already-called':
        return { kind: 'called' };
      case 'login-required':
        return { kind: 'login' };
      case 'no-sitting':
        return { kind: 'eat-first' };
    }
  }
  const tier = state.flush.tier;
  const rule = guessRule(tier, guess);
  if (rule === null) {
    const filled = [guess.a, guess.b].filter((x) => x !== null).length;
    return {
      kind: 'incomplete',
      blanks: blanksFor(tier).length - filled,
      standing: state.flush.standing,
    };
  }
  const no = contradiction(lines, rule);
  if (no !== null) {
    return {
      kind: no.struck ? 'struck' : 'refuted',
      by: no.by,
      line: numbers.get(no.by.seq) ?? 0,
    };
  }
  if (state.pages.some((page) => sameRule(page.rule, rule))) {
    return { kind: 'barred' };
  }
  return {
    kind: 'open',
    standing: state.flush.standing,
    pay: callPay(state.flush.standing),
    lost: callRisk(sitting.banked),
    banked: sitting.banked,
  };
};

/** The earlier wrong calls of the open flush, for "Struck out already". */
export const struckCalls = (
  state: PatchState
): { sentence: string; who: string; line: number }[] => {
  const lines = linesOf(state.flush);
  const numbers = lineNumbers(lines);
  return lines.flatMap((line) =>
    line.kind === 'call' && line.struck !== null
      ? [
          {
            sentence: line.struck.sentence,
            who: nameOf(line.who),
            line: numbers.get(line.seq) ?? 0,
          },
        ]
      : []
  );
};

// --- the account ---------------------------------------------------------------

export type BillItem =
  | { kind: 'bite'; species: number; fate: Fate; pay: number }
  /** standing: null when the state no longer says how many stood. */
  | { kind: 'call-right'; standing: number | null; pay: number }
  | { kind: 'call-wrong'; lost: number };

export type Account = {
  fate: Fate | 'none';
  eaten: number;
  items: BillItem[];
  points: number;
  /** What death took from the bank, shown struck before the 0. */
  pointsWas: number | null;
  streak: number | null;
  daysSinceDeath: number | null;
  guest: boolean;
  /**
   * How the sitting's flush came to be closed (closedHow), or null while it
   * is open. After a call only 'self' is told: the call itself cracked it.
   */
  cracked: Closed | null;
  canCall: boolean;
  shared: boolean;
  /**
   * A reply of theirs is claimed and not confirmed yet (sitting.sharePending):
   * the card says it is being posted, never that it was shared.
   */
  sharePending: boolean;
  /** Offer the Share button (sitting.canShare). */
  canShare: boolean;
  /**
   * The exact line Share would post (sitting.shareText), printed above the
   * button with whose name it goes out under; null when it is not offered.
   */
  shareText: string | null;
  /** A guest's practice rule as a sentence, once their sitting is over. */
  practiceRule: string | null;
};

/**
 * What the end card's share line says whatever the last tap left it at:
 * 'shared' once the server holds the reply (sitting.shared), 'in-flight'
 * while a reply is claimed and not confirmed (sitting.sharePending), and
 * null otherwise, when the tap's own line stands.
 */
export const shareHeld = (
  account: Pick<Account, 'shared' | 'sharePending'>
): 'shared' | 'in-flight' | null =>
  account.shared ? 'shared' : account.sharePending ? 'in-flight' : null;

export const accountOf = (state: PatchState): Account | null => {
  const sitting = state.sitting;
  if (sitting === null) return null;
  const items: BillItem[] = sitting.bites.map((bite) => ({
    kind: 'bite',
    species: bite.species,
    fate: bite.fate,
    pay: bite.pay,
  }));
  if (sitting.called) {
    items.push(
      sitting.callCorrect === true
        ? {
            kind: 'call-right',
            standing: sitting.callStanding,
            pay: sitting.callPay,
          }
        : { kind: 'call-wrong', lost: sitting.lost }
    );
  }
  const closed = closedHow(state);
  const livedPay = sitting.bites
    .filter((bite) => bite.fate === 'lived')
    .reduce((sum, bite) => sum + bite.pay, 0);
  return {
    fate: sitting.dead ? 'died' : sitting.bites.length > 0 ? 'lived' : 'none',
    eaten: sitting.bites.length,
    items,
    points: sitting.points,
    pointsWas: sitting.dead && livedPay > 0 ? livedPay : null,
    streak: state.streak?.streak ?? null,
    daysSinceDeath: state.streak?.daysSinceDeath ?? null,
    guest: state.viewer.kind === 'guest',
    cracked: closed === 'self' || !sitting.called ? closed : null,
    canCall: sitting.canCall && !sitting.called,
    shared: sitting.shared,
    sharePending: sitting.sharePending && !sitting.shared,
    canShare: sitting.canShare && state.viewer.kind === 'player',
    shareText:
      sitting.canShare && state.viewer.kind === 'player'
        ? (sitting.shareText ?? null)
        : null,
    practiceRule: sitting.practiceRule?.sentence ?? null,
  };
};

// --- the feed card -------------------------------------------------------------

export type Lately = { species: number; fate: Fate; who: string };

export type CardView = {
  no: number;
  date: string;
  form: string;
  plate: number[];
  /** The eight latest fates, newest first; null until the patch is read. */
  lately: Lately[] | null;
  /** The patch could not be read (after a retry or two). */
  unread: boolean;
  tally: Tally | null;
  /** The post is of an earlier day; today's patch number. */
  old: { todayNo: number } | null;
};

/** The card from the post's own data alone, before anything is fetched. */
export const cardFromPost = (card: PostCard): CardView => ({
  no: card.no,
  date: card.date,
  form: tierAnnouncement(card.tier),
  plate: card.plate.slice(0, 3),
  lately: null,
  unread: false,
  tally: null,
  old: null,
});

/** The card once the live patch is in. */
export const cardWithState = (
  card: CardView | null,
  state: PatchState
): CardView => {
  const lately = eatsOf(linesOf(state.flush))
    .slice(-8)
    .reverse()
    .map((e) => ({ species: e.species, fate: e.fate, who: nameOf(e.who) }));
  const base: CardView = card ?? {
    no: state.today.no,
    date: state.today.date,
    form: state.flush.announcement,
    plate: (state.sitting?.hand ?? []).slice(0, 3),
    lately: null,
    unread: false,
    tally: null,
    old: null,
  };
  const old = card !== null && card.no !== state.today.no;
  return {
    ...base,
    // Today's card speaks of the flush that is open now: its form and its
    // own tally, as the Log in the game shows them. The post's tier is only
    // a placeholder until the patch is read. An earlier day's card keeps
    // its own form.
    form: old ? base.form : state.flush.announcement,
    lately,
    unread: false,
    tally: tallyOf(state.flush),
    old: old ? { todayNo: state.today.no } : null,
  };
};

/** An earlier day's result in one line: its rule and the figures' fates. */
export type PastResult = {
  rule: string;
  /** "Cracked in nineteen tastings, six dead.", or null if never cracked. */
  record: { tastings: number; dead: number } | null;
  fates: Fate[];
};

export const pastResultOf = (
  plate: readonly number[],
  guide: { pages: Page[]; unsolved: { rule: Rule; sentence: string } | null }
): PastResult | null => {
  const first = guide.pages[0];
  const rule = first?.rule ?? guide.unsolved?.rule ?? null;
  const sentence = first?.sentence ?? guide.unsolved?.sentence ?? null;
  if (rule === null || sentence === null) return null;
  return {
    rule: sentence,
    record:
      first === undefined
        ? null
        : { tastings: first.tastings, dead: first.dead },
    fates: plate.map((id) => (ruleKills(rule, id) ? 'died' : 'lived')),
  };
};

// --- the field-guide page --------------------------------------------------------

const TRAIT_KEYS: readonly TraitKey[] = TRAITS.map((t) => t.key);

/** Fig. A and Fig. B: they differ only in the trait that mattered. */
export type GuideFigure = { species: number; fate: Fate; caption: string };

const force = (idx: number[], literal: Literal, holds: boolean): void => {
  const slot = traitSlot(literal.trait);
  const isValue = idx[slot] === literal.value;
  // The literal holds when (value matches) === has.
  if ((isValue === literal.has) === holds) return;
  idx[slot] = isValue
    ? (literal.value + 1) % traitSize(literal.trait)
    : literal.value;
};

/** The pair for one choice of the free traits, or null if it fails. */
const figurePair = (
  rule: Rule,
  start: readonly number[]
): { a: number; b: number; deadly: number[]; spared: number[] } | null => {
  const [first, second] = ruleLiterals(rule);
  if (first === undefined) return null;
  const deadly = [...start];
  force(deadly, first, true);
  if (second !== undefined) force(deadly, second, rule.tier === 2);
  const spared = [...deadly];
  force(spared, first, false);
  const a = speciesIdFromIndices(deadly);
  const b = speciesIdFromIndices(spared);
  if (!ruleKills(rule, a) || ruleKills(rule, b)) return null;
  return { a, b, deadly, spared };
};

/** How unlike two drawings will look: the distance between their looks. */
const unlike = (x: readonly number[], y: readonly number[]): number =>
  x.reduce((sum, v, i) => sum + Math.abs(v - (y[i] ?? 0)), 0);

/**
 * Two species to illustrate a cracked rule: one it kills and one it spares,
 * the same in every trait but the first the rule names. `seed` is the
 * species to start from (figureSeed). The other traits are free:
 * given `look` (art/gen.ts capLook), the free traits are varied one at a
 * time from the seed and the pair whose drawings will look most alike is
 * taken, so the two read as one mushroom with and without the trait.
 */
export const guideFigures = (
  rule: Rule,
  seed: number,
  look: ((species: number) => readonly number[]) | null = null
): GuideFigure[] => {
  const base = traitIndices(seed);
  const named = new Set(ruleLiterals(rule).map((l) => traitSlot(l.trait)));
  const starts: number[][] = [[...base]];
  if (look !== null) {
    base.forEach((value, slot) => {
      if (named.has(slot)) return;
      const size = traitSize(TRAIT_KEYS[slot] ?? 'cap');
      for (let v = 0; v < size; v++) {
        if (v === value) continue;
        const next = [...base];
        next[slot] = v;
        starts.push(next);
      }
    });
  }
  let best: ReturnType<typeof figurePair> = null;
  let bestScore = Infinity;
  for (const start of starts) {
    const pair = figurePair(rule, start);
    if (pair === null) continue;
    const score = look === null ? 0 : unlike(look(pair.a), look(pair.b));
    if (score < bestScore - 1e-9) {
      best = pair;
      bestScore = score;
    }
  }
  if (best === null) return [];
  const caption = (idx: readonly number[]): string =>
    `${ruleLiterals(rule)
      .map((lit) => traitValueLabel(lit.trait, idx[traitSlot(lit.trait)] ?? 0))
      .join(', ')}:`;
  return [
    { species: best.a, fate: 'died', caption: caption(best.deadly) },
    { species: best.b, fate: 'lived', caption: caption(best.spared) },
  ];
};

/** "Its rule concerns two traits, and either will do." */
export const nextForm = (tier: Tier): string =>
  tierAnnouncement(tier).replace("Today's rule", 'Its rule');

/** What the Sign button says instead of itself, when it cannot be pressed. */
export const wantedFor = (clerk: Clerk, tier: Tier): string | null => {
  switch (clerk.kind) {
    case 'open':
      return null;
    case 'incomplete':
      return tier === 1 ? 'Fill the blank' : 'Fill both blanks';
    case 'eat-first':
      return 'Eat first';
    case 'called':
      return 'Called already';
    case 'cracked':
      return 'Closed today';
    case 'login':
      return 'Log in to call';
    default:
      return 'Declined';
  }
};

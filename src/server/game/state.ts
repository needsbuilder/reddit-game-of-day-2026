// Turning what the server knows into what a client may see: the PatchState.
// Everything here is pure. It is given folds, stored pages and names, and
// returns plain JSON. The only rules that pass through are the ones already
// public: a cracked flush's survivor and a wrong call's struck guess.

import type {
  Bite,
  FlushState,
  Honours,
  LogLine,
  Page,
  SittingState,
  StreakState,
} from '../../shared/api.ts';
import { bitesLeft, dayPoints } from '../../shared/log.ts';
import type { LogEntry, Sitting, Step } from '../../shared/log.ts';
import { describeRule, tierAnnouncement } from '../../shared/rules.ts';
import { FIRST_PLAYER_SEQ, eatPay, sittingOf } from '../engine/index.ts';
import type { Fold } from '../engine/index.ts';
import type { FlushView } from './patch.ts';
import type { HonourNames, PageRecord, UserState } from './records.ts';

/** One Log entry and what it did, as the client sees it. */
export const lineOf = (entry: LogEntry, step: Step): LogLine => {
  const { seq, ts } = entry;
  const who = { ...entry.who };
  const { standingBefore, eliminated, pay } = step;
  if (entry.kind === 'eat') {
    return {
      seq,
      kind: 'eat',
      who,
      species: entry.species,
      fate: entry.fate,
      pay,
      eliminated,
      standingBefore,
      ts,
    };
  }
  return {
    seq,
    kind: 'call',
    who,
    correct: entry.correct,
    pay,
    eliminated,
    standingBefore,
    struck: entry.correct
      ? null
      : { rule: entry.rule, sentence: describeRule(entry.rule) },
    ts,
  };
};

/** A fold's Log as lines, in order. Voided entries are left out. */
export const linesOf = (fold: Fold): LogLine[] => {
  const lines: LogLine[] = [];
  for (const [i, entry] of fold.entries.entries()) {
    const step = fold.steps[i];
    if (step === undefined || step.voided) continue;
    lines.push(lineOf(entry, step));
  }
  return lines;
};

/** The Log line of one entry of a fold, by seq. null if voided or absent. */
export const lineAt = (fold: Fold, seq: number): LogLine | null =>
  linesOf(fold).find((line) => line.seq === seq) ?? null;

/**
 * The open flush, for everyone (or the practice flush, for a guest).
 * `closing`: it is cracked and the store has not yet let it be closed.
 */
export const flushState = (view: FlushView, closing = false): FlushState => {
  const { fold } = view;
  const lines = linesOf(fold);
  const { canary, calledIt } = fold.honours;
  return {
    flush: view.flush,
    tier: fold.tier,
    announcement: tierAnnouncement(fold.tier),
    openedAt: view.opened.openedAt,
    seeds: lines.filter((line) => line.seq < FIRST_PLAYER_SEQ),
    log: lines.filter((line) => line.seq >= FIRST_PLAYER_SEQ),
    standing: fold.standing.count,
    tastings: fold.tastings,
    fed: fold.fed,
    dead: fold.dead,
    honours: {
      canary:
        canary === null
          ? null
          : {
              who: { ...canary.who },
              species: canary.species,
              eliminated: canary.eliminated,
            },
      calledIt:
        calledIt === null
          ? null
          : { who: { ...calledIt.who }, standing: calledIt.standing },
    },
    closing,
  };
};

/** A stored page with the names of its honours put back, where still known. */
export const pageOf = (
  day: number,
  record: PageRecord,
  names: HonourNames
): Page => {
  const honours: Honours = {
    canary:
      record.canary === null
        ? null
        : {
            who: names.canary,
            species: record.canary.species,
            eliminated: record.canary.eliminated,
          },
    calledIt:
      record.calledIt === null
        ? null
        : { who: names.calledIt, standing: record.calledIt.standing },
  };
  return {
    day,
    flush: record.flush,
    tier: record.tier,
    rule: record.rule,
    sentence: describeRule(record.rule),
    tastings: record.tastings,
    dead: record.dead,
    fed: record.fed,
    closedAt: record.closedAt,
    honours,
  };
};

/** A player's bites in a flush, in order, as the fold counts them. */
export const bitesOf = (fold: Fold, uid: string): Bite[] => {
  const bites: Bite[] = [];
  for (const [i, entry] of fold.entries.entries()) {
    const step = fold.steps[i];
    if (step === undefined || step.voided) continue;
    if (entry.kind !== 'eat' || entry.who.uid !== uid) continue;
    bites.push({ species: entry.species, fate: entry.fate, pay: step.pay });
  }
  return bites;
};

// Whether a player's call was right. null if they have not called.
const callOf = (fold: Fold, uid: string): boolean | null => {
  for (const [i, entry] of fold.entries.entries()) {
    if (entry.kind !== 'call' || entry.who.uid !== uid) continue;
    if (fold.steps[i]?.voided === false) return entry.correct;
  }
  return null;
};

/** A sitting as the client sees it, from its parts. */
export const sittingState = (args: {
  /** A guest's sitting at the practice flush. */
  practice: boolean;
  view: FlushView;
  /** The flush has a stored page (it may be closed before this fold says so). */
  closed: boolean;
  hand: readonly number[];
  sitting: Sitting;
  bites: Bite[];
  callCorrect: boolean | null;
  mayCall: boolean;
  shared: boolean;
}): SittingState => {
  const { view, sitting } = args;
  const flushCracked = args.closed || view.fold.cracked;
  return {
    practice: args.practice,
    flush: view.flush,
    tier: view.fold.tier,
    hand: [...args.hand],
    dots: args.hand.map((id) => eatPay(id, view.fold.standing)),
    bites: args.bites,
    bitesLeft: bitesLeft(sitting),
    dead: sitting.dead,
    called: sitting.called,
    callCorrect: args.callCorrect,
    banked: sitting.banked,
    callPay: sitting.callPay,
    lost: sitting.lost,
    points: dayPoints(sitting),
    flushCracked,
    canCall:
      args.mayCall &&
      !sitting.called &&
      !flushCracked &&
      sitting.eaten.length > 0,
    shared: args.shared,
  };
};

/** A logged-in player's sitting, read off the fold of its flush. */
export const playerSittingState = (args: {
  view: FlushView;
  closed: boolean;
  hand: readonly number[];
  uid: string;
  shared: boolean;
}): SittingState =>
  sittingState({
    practice: false,
    view: args.view,
    closed: args.closed,
    hand: args.hand,
    sitting: sittingOf(args.view.fold, args.uid),
    bites: bitesOf(args.view.fold, args.uid),
    callCorrect: callOf(args.view.fold, args.uid),
    mayCall: true,
    shared: args.shared,
  });

/** The streak and lifetime numbers, as they read on `day`. */
export const streakState = (user: UserState, day: number): StreakState => ({
  // A streak is alive on the day it was last fed and the day after.
  streak: user.day === day || user.day === day - 1 ? user.streak : 0,
  lastDay: user.day === 0 ? null : user.day,
  daysSinceDeath: user.deathDay === 0 ? null : day - user.deathDay,
  deaths: user.deaths,
  points: user.points,
});

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** The weekday name of a 'YYYY-MM-DD' date (UTC). */
export const weekdayName = (date: string): string =>
  WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? 'Someday';

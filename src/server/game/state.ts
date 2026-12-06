// Turning what the server knows into what a client may see: the PatchState.
// Everything here is pure. It is given folds, stored pages and names, and
// returns plain JSON. The only rules that pass through are the ones already
// public: a cracked flush's survivor, a wrong call's struck guess, and a
// guest's practice rule once their practice sitting is over (the practice
// flush is drawn apart from every real one and says nothing about them).

import { createHmac } from 'node:crypto';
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
import type { LogEntry, Sitting, Step, Who } from '../../shared/log.ts';
import {
  copyRule,
  describeRule,
  tierAnnouncement,
} from '../../shared/rules.ts';
import { FIRST_PLAYER_SEQ, eatPay, sittingOf } from '../engine/index.ts';
import type { Fold } from '../engine/index.ts';
import { FORAGER } from './keys.ts';
import type { FlushView } from './patch.ts';
import type { HonourNames, PageRecord, UserState } from './records.ts';

// --- forgotten foragers ------------------------------------------------------------

/**
 * What a forgotten forager's uid becomes in anything sent to anyone but
 * them: an opaque handle, the same for every row, board line and honour of
 * one day (so the client still groups them), different on every other day,
 * and never a Reddit id ('t2_') or an old-timer's ('oldtimer:'). It is keyed
 * by the installation's secret salt, so it cannot be worked back to the
 * account.
 */
export const foragerHandle = (salt: string, day: number, uid: string): string =>
  `forager-${createHmac('sha256', salt).update(`forgotten:${day}:${uid}`).digest('hex').slice(0, 24)}`;

/** A Who as one viewer may be sent it. */
export type Unnamer = (who: Who) => Who;

/**
 * Who a viewer is shown, on one day: a forager who took their name out of
 * the Log (signed FORAGER, forget.ts) is sent under their day's handle, to
 * everyone but themselves, who still know their own rows ('you'). Everyone
 * else is sent as they are.
 */
export const unnamerFor =
  (salt: string, day: number, viewerUid: string | null): Unnamer =>
  (who) =>
    who.oldTimer !== true && who.name === FORAGER && who.uid !== viewerUid
      ? { uid: foragerHandle(salt, day, who.uid), name: FORAGER }
      : who;

const unnameHonours = (honours: Honours, unname: Unnamer): Honours => {
  const { canary, calledIt } = honours;
  return {
    canary:
      canary === null
        ? null
        : { ...canary, who: canary.who === null ? null : unname(canary.who) },
    calledIt:
      calledIt === null
        ? null
        : {
            ...calledIt,
            who: calledIt.who === null ? null : unname(calledIt.who),
          },
  };
};

/** A Log line as one viewer may be sent it. */
export const unnameLine = (line: LogLine, unname: Unnamer): LogLine => ({
  ...line,
  who: unname(line.who),
});

/** A flush as one viewer may be sent it. */
export const unnameFlush = (
  flush: FlushState,
  unname: Unnamer
): FlushState => ({
  ...flush,
  seeds: flush.seeds.map((line) => unnameLine(line, unname)),
  log: flush.log.map((line) => unnameLine(line, unname)),
  honours: unnameHonours(flush.honours, unname),
});

/** A page as one viewer may be sent it. */
export const unnamePage = (page: Page, unname: Unnamer): Page => ({
  ...page,
  honours: unnameHonours(page.honours, unname),
});

/**
 * One Log entry and what it did, as the client sees it. `lost`: what a wrong
 * call took out of the caller's bank (0 for anything else).
 */
export const lineOf = (entry: LogEntry, step: Step, lost: number): LogLine => {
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
    lost: entry.correct ? 0 : lost,
    ts,
  };
};

/** A fold's Log as lines, in order. Voided entries are left out. */
export const linesOf = (fold: Fold): LogLine[] => {
  const lines: LogLine[] = [];
  for (const [i, entry] of fold.entries.entries()) {
    const step = fold.steps[i];
    if (step === undefined || step.voided) continue;
    // A forager makes at most one call that stands, the stake is taken by
    // it and by nothing else, and nothing is banked after it: so what their
    // sitting has lost is what this call took.
    const lost =
      entry.kind === 'call' && !entry.correct
        ? sittingOf(fold, entry.who.uid).lost
        : 0;
    lines.push(lineOf(entry, step, lost));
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

/**
 * A forager's call that stands: whether it was right and how many theories
 * stood when it was made (Step.standingBefore, fixed in seq order, so it
 * does not move when the flush cracks afterwards). null if they have not
 * called.
 */
export const callOf = (
  fold: Fold,
  uid: string
): { correct: boolean; standing: number } | null => {
  for (const [i, entry] of fold.entries.entries()) {
    if (entry.kind !== 'call' || entry.who.uid !== uid) continue;
    const step = fold.steps[i];
    if (step !== undefined && !step.voided) {
      return { correct: entry.correct, standing: step.standingBefore };
    }
  }
  return null;
};

/**
 * Whose line cracked a flush, as `uid` should be told: 'you' when the entry
 * after which exactly one theory stood is theirs, 'other' when it is anyone
 * else's or the flush is closed (`closed`) without its fold saying how, null
 * while it stands.
 */
export const crackedByOf = (
  fold: Fold,
  closed: boolean,
  uid: string
): 'you' | 'other' | null => {
  const at = fold.crackedAt;
  if (at === null) return closed || fold.cracked ? 'other' : null;
  const entry = fold.entries.find((e) => e.seq === at.seq);
  return entry?.who.uid === uid ? 'you' : 'other';
};

/** A sitting as the client sees it, from its parts. */
export const sittingState = (args: {
  /** A guest's sitting at the practice flush. */
  practice: boolean;
  view: FlushView;
  /** The flush has a stored page (it may be closed before this fold says so). */
  closed: boolean;
  hand: readonly number[];
  /** Whose sitting it is in the fold: the player's uid, or GUEST_UID. */
  uid: string;
  sitting: Sitting;
  bites: Bite[];
  call: { correct: boolean; standing: number } | null;
  mayCall: boolean;
  shared: boolean;
  sharePending: boolean;
  canShare: boolean;
  /** The line Share would post (resultLine), or null. */
  shareText: string | null;
}): SittingState => {
  const { view, sitting } = args;
  const flushCracked = args.closed || view.fold.cracked;
  const left = bitesLeft(sitting);
  // A guest is told the practice rule once there is nothing left to eat.
  const over = sitting.dead || left === 0;
  const rule = view.opened.rule;
  return {
    practice: args.practice,
    flush: view.flush,
    tier: view.fold.tier,
    hand: [...args.hand],
    dots: args.hand.map((id) => eatPay(id, view.fold.standing)),
    bites: args.bites,
    bitesLeft: left,
    dead: sitting.dead,
    called: sitting.called,
    callCorrect: args.call?.correct ?? null,
    banked: sitting.banked,
    callPay: sitting.callPay,
    lost: sitting.lost,
    points: dayPoints(sitting),
    flushCracked,
    crackedBy: crackedByOf(view.fold, args.closed, args.uid),
    canCall:
      args.mayCall &&
      !sitting.called &&
      !flushCracked &&
      sitting.eaten.length > 0,
    callStanding: args.call?.standing ?? null,
    practiceRule:
      args.practice && over
        ? { rule: copyRule(rule), sentence: describeRule(rule) }
        : null,
    shared: args.shared,
    sharePending: !args.practice && args.sharePending,
    canShare: !args.practice && args.canShare,
    shareText: args.practice ? null : args.shareText,
  };
};

/**
 * The share reply: one fixed line built from the Log and nothing the player
 * typed. It gives nothing away (no species, no rule) and holds only letters,
 * digits, spaces and ". , :", so no character in it means anything to
 * Markdown. It names nobody. Draft copy.
 *   "Patch No. 14: ate 3 and lived, called it, 20 points. Streak: 4 days."
 */
export const resultLine = (args: {
  no: number;
  bites: number;
  dead: boolean;
  points: number;
  callCorrect: boolean | null;
  streak: number;
}): string => {
  const whole = (n: number): number =>
    Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const bites = whole(args.bites);
  const ate =
    bites === 0
      ? 'ate nothing'
      : `ate ${bites} and ${args.dead ? 'died' : 'lived'}`;
  const called =
    args.callCorrect === null
      ? ''
      : args.callCorrect
        ? ', called it'
        : ', called it wrong';
  const points = whole(args.points);
  const streak = whole(args.streak);
  return (
    `Patch No. ${whole(args.no)}: ${ate}${called}, ` +
    `${points === 1 ? '1 point' : `${points} points`}. ` +
    `Streak: ${streak === 1 ? '1 day' : `${streak} days`}.`
  );
};

/**
 * The streak as it stands once today counts: the player has foraged today
 * (they have something to share), whether or not their record says so yet.
 */
export const streakWithToday = (
  user: { day: number; streak: number },
  today: number
): number => {
  if (user.day === today) return Math.max(1, user.streak);
  if (user.day === today - 1) return user.streak + 1;
  return 1;
};

/**
 * A logged-in player's sitting, read off the fold of its flush. `share` is
 * where their share stands: 'none' (not tried), 'in-flight' (claimed, not
 * confirmed), or 'shared' (confirmed).
 * `mayShare`: the rest of what offering the button takes (today's pinned
 * comment is up and pinned, no as-app cooldown stands, and the share switch
 * is on for this player).
 */
export const playerSittingState = (args: {
  view: FlushView;
  closed: boolean;
  hand: readonly number[];
  uid: string;
  share: 'none' | 'in-flight' | 'shared';
  mayShare: boolean;
  /** Today's number and the player's record: what the share line says. */
  day: number;
  user: { day: number; streak: number };
}): SittingState => {
  const sitting = sittingOf(args.view.fold, args.uid);
  const something = sitting.eaten.length > 0 || sitting.called;
  const bites = bitesOf(args.view.fold, args.uid);
  const call = callOf(args.view.fold, args.uid);
  return sittingState({
    practice: false,
    view: args.view,
    closed: args.closed,
    hand: args.hand,
    uid: args.uid,
    sitting,
    bites,
    call,
    mayCall: true,
    shared: args.share === 'shared',
    sharePending: args.share === 'in-flight',
    canShare: something && args.share === 'none' && args.mayShare,
    shareText: something
      ? resultLine({
          no: args.day,
          bites: bites.length,
          dead: sitting.dead,
          points: dayPoints(sitting),
          callCorrect: call?.correct ?? null,
          streak: streakWithToday(args.user, args.day),
        })
      : null,
  });
};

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

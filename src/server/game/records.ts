// What the game stores besides the Log, and how it reads it back. Every
// record is read through a strict parser: Redis hands back strings, and a
// string is not a record until it has been checked.

import type { Fate, Who } from '../../shared/log.ts';
import { MAX_WHO_LENGTH } from '../../shared/log.ts';
import { hasExactlyKeys, isRecord, parseRule } from '../../shared/rules.ts';
import type { Rule, Tier } from '../../shared/rules.ts';
import { SPECIES_COUNT } from '../../shared/species.ts';
import { MIN_SALT_LENGTH, parseHand } from '../engine/index.ts';
import type { Fold } from '../engine/index.ts';
import { AS_APP_COOLDOWN_MS } from './keys.ts';

/** JSON.parse that answers null instead of throwing. */
export const parseJson = (text: string | undefined): unknown => {
  if (text === undefined) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return null;
  }
};

const isWhole = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;

// --- cfg ----------------------------------------------------------------------

/** The two facts of an installation. The salt is secret. */
export type Cfg = { salt: string; launch: string };

export const parseCfg = (raw: Record<string, string>): Cfg | null => {
  const { salt, launch } = raw;
  if (salt === undefined || salt.length < MIN_SALT_LENGTH) return null;
  if (launch === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(launch)) return null;
  return { salt, launch };
};

// --- the sitting ----------------------------------------------------------------

/**
 * One player's sitting for one day: the flush that was open when they sat
 * down, the hand dealt at that moment, and when. Written once (hSetNX) and
 * never recomputed.
 */
export type SittingRecord = { flush: number; hand: number[]; at: number };

export const parseSittingRecord = (
  text: string | undefined
): SittingRecord | null => {
  const x = parseJson(text);
  if (!isRecord(x) || !hasExactlyKeys(x, ['flush', 'hand', 'at'])) return null;
  const { flush, at } = x;
  const hand = parseHand(x['hand']);
  if (!isWhole(flush) || flush < 1 || !isWhole(at) || hand === null) {
    return null;
  }
  return { flush, hand, at };
};

// --- the share -------------------------------------------------------------------

/**
 * A share mark (sit:{d} sh:{uid}) as the player should see it. The mark is
 * 'pending:{ms}' while the reply is being posted, then the reply's id, or
 * SHARE_GONE once the reply has been deleted. A reply that was started and
 * never recorded counts as made once its request must be over: nobody can say
 * whether Reddit took it, and a second reply is worse than none (share.ts).
 */
export const SHARE_PENDING_MS = 60_000;

/** The share mark of a reply that was deleted: the day's share stays spent. */
export const SHARE_GONE = 'gone';

export const shareStanding = (
  mark: string | undefined,
  now: number
): 'none' | 'in-flight' | 'shared' => {
  if (mark === undefined) return 'none';
  if (!mark.startsWith('pending:')) return 'shared';
  const since = Number(mark.slice('pending:'.length));
  return Number.isFinite(since) && now - since < SHARE_PENDING_MS
    ? 'in-flight'
    : 'shared';
};

/**
 * Whether the as-app cooldown (KEYS.asApp) stands: its value is the instant
 * it ends. The key expires then too; the value is checked as well (and must
 * lie within one cooldown of now), so that a key whose expiry was lost cannot
 * hold shares off for ever.
 */
export const asAppCooling = (
  text: string | undefined,
  now: number
): boolean => {
  if (text === undefined || !/^\d{1,15}$/.test(text)) return false;
  const until = Number(text);
  return now < until && until - now <= AS_APP_COOLDOWN_MS;
};

// --- a cracked flush's page -------------------------------------------------------

/** Tastings, foragers fed and deaths: of one flush, or of a day so far. */
export type Totals = { tastings: number; fed: number; dead: number };

export const NO_TOTALS: Totals = { tastings: 0, fed: 0, dead: 0 };

/**
 * The field-guide page of a cracked flush, as it is kept. It names nobody:
 * the honours hold the deed and the Log seq it happened at, and the foragers'
 * names are stored apart (HonourNames), where they can expire.
 */
export type PageRecord = {
  flush: number;
  tier: Tier;
  rule: Rule;
  /** Tastings and deaths at the crack. */
  tastings: number;
  dead: number;
  fed: number;
  closedAt: number;
  canary: { seq: number; species: number; eliminated: number } | null;
  calledIt: { seq: number; standing: number } | null;
  /**
   * The day's totals up to and including this flush, so that the day's
   * numbers can be told from the latest page alone.
   */
  dayTotals: Totals;
};

/**
 * The page of a fold that has cracked. `before` is the day's totals before
 * this flush (the previous page's dayTotals). Throws on a fold that has not
 * cracked.
 */
export const pageRecordOf = (
  flush: number,
  fold: Fold,
  closedAt: number,
  before: Totals
): PageRecord => {
  const { survivor, crackedAt } = fold;
  if (!fold.cracked || survivor === null || crackedAt === null) {
    throw new Error('only a cracked flush has a page');
  }
  const { canary, calledIt } = fold.honours;
  return {
    flush,
    tier: fold.tier,
    rule: survivor,
    tastings: crackedAt.tastings,
    dead: crackedAt.dead,
    fed: fold.fed,
    closedAt,
    canary:
      canary === null
        ? null
        : {
            seq: canary.seq,
            species: canary.species,
            eliminated: canary.eliminated,
          },
    calledIt:
      calledIt === null
        ? null
        : { seq: calledIt.seq, standing: calledIt.standing },
    dayTotals: {
      tastings: before.tastings + crackedAt.tastings,
      fed: before.fed + fold.fed,
      dead: before.dead + crackedAt.dead,
    },
  };
};

const parseTotals = (x: unknown): Totals | null => {
  if (!isRecord(x) || !hasExactlyKeys(x, ['tastings', 'fed', 'dead'])) {
    return null;
  }
  const { tastings, fed, dead } = x;
  if (!isWhole(tastings) || !isWhole(fed) || !isWhole(dead)) return null;
  return { tastings, fed, dead };
};

const PAGE_KEYS = [
  'flush',
  'tier',
  'rule',
  'tastings',
  'dead',
  'fed',
  'closedAt',
  'canary',
  'calledIt',
] as const;

const parseCanary = (x: unknown): PageRecord['canary'] | undefined => {
  if (x === null) return null;
  if (!isRecord(x) || !hasExactlyKeys(x, ['seq', 'species', 'eliminated'])) {
    return undefined;
  }
  const { seq, species, eliminated } = x;
  if (!isWhole(seq) || !isWhole(species) || !isWhole(eliminated)) {
    return undefined;
  }
  if (species >= SPECIES_COUNT) return undefined;
  return { seq, species, eliminated };
};

const parseCalledIt = (x: unknown): PageRecord['calledIt'] | undefined => {
  if (x === null) return null;
  if (!isRecord(x) || !hasExactlyKeys(x, ['seq', 'standing'])) return undefined;
  const { seq, standing } = x;
  if (!isWhole(seq) || !isWhole(standing)) return undefined;
  return { seq, standing };
};

export const parsePageRecord = (
  text: string | undefined
): PageRecord | null => {
  const x = parseJson(text);
  // A page written before the day's totals were kept has none: it counts
  // as the first of its day.
  if (
    !isRecord(x) ||
    !(
      hasExactlyKeys(x, PAGE_KEYS) ||
      hasExactlyKeys(x, [...PAGE_KEYS, 'dayTotals'])
    )
  ) {
    return null;
  }
  const { flush, tastings, dead, fed, closedAt } = x;
  const rule = parseRule(x['rule']);
  if (rule === null || rule.tier !== x['tier']) return null;
  if (!isWhole(flush) || flush < 1) return null;
  if (!isWhole(tastings) || !isWhole(dead) || !isWhole(fed)) return null;
  if (!isWhole(closedAt)) return null;
  const canary = parseCanary(x['canary']);
  const calledIt = parseCalledIt(x['calledIt']);
  if (canary === undefined || calledIt === undefined) return null;
  const dayTotals =
    x['dayTotals'] === undefined
      ? { tastings, fed, dead }
      : parseTotals(x['dayTotals']);
  if (dayTotals === null) return null;
  return {
    flush,
    tier: rule.tier,
    rule,
    tastings,
    dead,
    fed,
    closedAt,
    canary,
    calledIt,
    dayTotals,
  };
};

// --- names --------------------------------------------------------------------------

const isLabel = (x: unknown): x is string =>
  typeof x === 'string' && x.length > 0 && x.length <= MAX_WHO_LENGTH;

const parseWho = (x: unknown): Who | null | undefined => {
  if (x === null) return null;
  if (!isRecord(x) || !hasExactlyKeys(x, ['uid', 'name'])) return undefined;
  const { uid, name } = x;
  return isLabel(uid) && isLabel(name) ? { uid, name } : undefined;
};

/** Who won a cracked flush's honours. Expires with the day's names. */
export type HonourNames = { canary: Who | null; calledIt: Who | null };

export const NO_NAMES: HonourNames = { canary: null, calledIt: null };

export const parseHonourNames = (text: string | undefined): HonourNames => {
  const x = parseJson(text);
  if (!isRecord(x) || !hasExactlyKeys(x, ['canary', 'calledIt'])) {
    return NO_NAMES;
  }
  const canary = parseWho(x['canary']);
  const calledIt = parseWho(x['calledIt']);
  if (canary === undefined || calledIt === undefined) return NO_NAMES;
  return { canary, calledIt };
};

/** A forager's display name and avatar for one day. */
export type Face = { name: string; avatar: string | null };

const MAX_URL_LENGTH = 512;

export const parseFace = (text: string | undefined): Face | null => {
  const x = parseJson(text);
  if (!isRecord(x) || !hasExactlyKeys(x, ['name', 'avatar'])) return null;
  const { name, avatar } = x;
  if (!isLabel(name)) return null;
  if (avatar === null) return { name, avatar };
  if (typeof avatar !== 'string' || avatar.length > MAX_URL_LENGTH) return null;
  return avatar.startsWith('https://') ? { name, avatar } : null;
};

// --- the life list --------------------------------------------------------------------

export type LifeEntry = { day: number; fate: Fate };

/** A life-list value: the last day a species was eaten, and how it went. */
export const lifeValue = (entry: LifeEntry): string =>
  `${entry.day}:${entry.fate}`;

export const parseLifeValue = (text: string): LifeEntry | null => {
  const match = /^(\d{1,6}):(lived|died)$/.exec(text);
  if (match === null) return null;
  const fate: Fate = match[2] === 'died' ? 'died' : 'lived';
  return { day: Number(match[1]), fate };
};

/**
 * A player's life list as it is stored: one JSON object, species id to
 * lifeValue. Anything unreadable in it is dropped.
 */
export const parseLife = (text: string | undefined): Record<string, string> => {
  const x = parseJson(text);
  const life: Record<string, string> = {};
  if (!isRecord(x)) return life;
  for (const [field, value] of Object.entries(x)) {
    if (!/^\d{1,4}$/.test(field) || Number(field) >= SPECIES_COUNT) continue;
    if (typeof value !== 'string' || parseLifeValue(value) === null) continue;
    life[field] = value;
  }
  return life;
};

// --- a player's running numbers ----------------------------------------------------------

/**
 * A player's streak and lifetime numbers. Everything is stored as "the total
 * including the latest day, and what that day put in", so a day's numbers can
 * be worked out again from the Log and written over the old ones: nothing is
 * ever incremented, and a write that is repeated or lost does no harm.
 * 0 stands for "no such day".
 *
 * The whole state is one JSON string, written in one command together with
 * its expiry. The numbers and the digest they belong to (`sync`) therefore
 * always agree with each other: a writer that was working from an old view of
 * the Log leaves an old but honest record, which the next read sees through
 * (its digest no longer matches the fold) and replaces.
 */
export type UserState = {
  /** The latest day foraged. */
  day: number;
  /** Consecutive days foraged, ending on `day`. */
  streak: number;
  /** Lifetime points, including `dayPoints`. */
  points: number;
  dayPoints: number;
  /** Lifetime deaths, including the one on `day` if `dayDied`. */
  deaths: number;
  dayDied: boolean;
  /** The last day they died, `day` included. */
  deathDay: number;
  /** The last day they died before `day`. */
  deathDayBefore: number;
  /** What of `day` the totals reflect (a digest of the sitting). */
  sync: string;
  /**
   * The latest day on which the days before it were checked against their
   * Logs (player.ts, settlePlayer). While it is today, nothing of the past
   * is read again.
   */
  caught: number;
  /**
   * When they last foraged, epoch ms (sat down, ate, called or shared): the
   * record and the life list expire KEEP_DAYS after it. 0: not known (a
   * record from before this was kept).
   */
  foragedAt: number;
};

export const NEW_USER: UserState = {
  day: 0,
  streak: 0,
  points: 0,
  dayPoints: 0,
  deaths: 0,
  dayDied: false,
  deathDay: 0,
  deathDayBefore: 0,
  sync: '',
  caught: 0,
  foragedAt: 0,
};

const MAX_SYNC_LENGTH = 64;

/** A stored UserState. Anything missing or unreadable is a new player. */
export const parseUserState = (text: string | undefined): UserState => {
  const x = parseJson(text);
  if (!isRecord(x)) return { ...NEW_USER };
  const whole = (key: string): number => {
    const value = x[key];
    return isWhole(value) ? value : 0;
  };
  const { sync } = x;
  return {
    day: whole('day'),
    streak: whole('streak'),
    points: whole('points'),
    dayPoints: whole('dayPoints'),
    deaths: whole('deaths'),
    dayDied: x['dayDied'] === true,
    deathDay: whole('deathDay'),
    deathDayBefore: whole('deathDayBefore'),
    sync:
      typeof sync === 'string' && sync.length <= MAX_SYNC_LENGTH ? sync : '',
    caught: whole('caught'),
    foragedAt: whole('foragedAt'),
  };
};

/**
 * The state after foraging on `day` with these results. Calling it again for
 * the same day with newer results replaces that day's share; it never adds
 * twice. A streak counts days foraged in a row and is not broken by dying.
 */
export const advanceUser = (
  state: UserState,
  day: number,
  result: { points: number; died: boolean; sync: string }
): UserState => {
  const same = state.day === day;
  const points = same ? state.points - state.dayPoints : state.points;
  const deaths = same ? state.deaths - (state.dayDied ? 1 : 0) : state.deaths;
  const deathDayBefore = same ? state.deathDayBefore : state.deathDay;
  const streak = same
    ? state.streak
    : state.day === day - 1
      ? state.streak + 1
      : 1;
  return {
    day,
    streak,
    points: points + result.points,
    dayPoints: result.points,
    deaths: deaths + (result.died ? 1 : 0),
    dayDied: result.died,
    deathDay: result.died ? day : deathDayBefore,
    deathDayBefore,
    sync: result.sync,
    caught: state.caught,
    foragedAt: state.foragedAt,
  };
};

// --- the share switch ---------------------------------------------------------------

/**
 * Who may share, from the app's global settings (devvit.json
 * settings.global): shareMode 'off' (the default), 'testers' (only the
 * names in shareTesters, a comma-separated list, case-insensitive, with or
 * without u/) or 'everyone'. Before Reddit approves the app's user actions,
 * a reply asked for as the player is posted under the app's name for anyone
 * but the app's developer, so sharing stays off until then, or is opened to
 * named testers. Anything unreadable is 'off'.
 */
export type ShareSwitch =
  | { mode: 'off' }
  | { mode: 'testers'; testers: string[] }
  | { mode: 'everyone' };

// A select setting comes back as a list of one; a string one as itself.
const settingText = (x: unknown): string | null => {
  if (typeof x === 'string') return x;
  if (Array.isArray(x) && x.length === 1 && typeof x[0] === 'string') {
    return x[0];
  }
  return null;
};

/** A Reddit name as names are compared: no "u/", lower case. */
export const nameKey = (name: string): string =>
  name
    .trim()
    .replace(/^\/?u\//i, '')
    .toLowerCase();

export const parseShareSwitch = (
  settings: Record<string, unknown>
): ShareSwitch => {
  const mode = settingText(settings['shareMode'])?.trim().toLowerCase();
  if (mode === 'everyone') return { mode: 'everyone' };
  if (mode !== 'testers') return { mode: 'off' };
  const list = settingText(settings['shareTesters']) ?? '';
  const testers = list
    .split(/[\s,]+/)
    .map(nameKey)
    .filter((name) => /^[a-z0-9_-]{1,32}$/.test(name));
  return { mode: 'testers', testers };
};

/** May this player share, by the switch? */
export const shareSwitchedOn = (sw: ShareSwitch, name: string): boolean =>
  sw.mode === 'everyone' ||
  (sw.mode === 'testers' && sw.testers.includes(nameKey(name)));

// --- strays and unsure shares --------------------------------------------------------

/**
 * A stray (KEYS.strays): a reply under the app's name that would not delete.
 * `since` when it was found, `tries` how many deletes failed, `next` when
 * the tick tries again, `told` the UTC date (YYYY-MM-DD) it was last logged
 * loudly as having outlived a day ('' never).
 */
export type StrayRecord = {
  since: number;
  tries: number;
  next: number;
  told: string;
};

/** A stray's record. One written before records were kept (a bare count) reads as new. */
export const parseStrayRecord = (
  text: string | undefined,
  now: number
): StrayRecord => {
  const x = parseJson(text);
  if (isRecord(x)) {
    const { since, tries, next, told } = x;
    if (
      isWhole(since) &&
      isWhole(tries) &&
      isWhole(next) &&
      typeof told === 'string' &&
      told.length <= 10
    ) {
      return { since, tries, next, told };
    }
  }
  return { since: now, tries: 0, next: now, told: '' };
};

/**
 * A share whose answer Reddit lost, waiting for the tick to find out what
 * became of it (KEYS.unsure). The text is the exact line that was sent.
 */
export type UnsureShare = {
  thread: string;
  text: string;
  name: string;
  at: number;
};

export const parseUnsureShare = (
  text: string | undefined
): UnsureShare | null => {
  const x = parseJson(text);
  if (!isRecord(x) || !hasExactlyKeys(x, ['thread', 'text', 'name', 'at'])) {
    return null;
  }
  const { thread, name, at } = x;
  const line = x['text'];
  if (typeof thread !== 'string' || !thread.startsWith('t1_')) return null;
  if (typeof line !== 'string' || line.length > 500) return null;
  if (!isLabel(name) || !isWhole(at)) return null;
  return { thread, text: line, name, at };
};

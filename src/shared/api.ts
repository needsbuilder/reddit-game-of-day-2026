// The whole contract between the client and the server: what each /api route
// takes and what it answers. Client-safe by construction: nothing here can
// carry the hidden rule of an open flush.
//
// Every route answers either { ok: true, state, ... } or an ApiError. `state`
// is always the complete PatchState, so the client replaces what it has and
// never merges.
//
//   GET  /api/patch                   PatchResponse
//   POST /api/sitting/start {guest?}  PatchResponse
//   POST /api/eat   {species, day, flush, guest?} EatResponse
//   POST /api/call  {rule, day, flush}            CallResponse
//   POST /api/share {day, shown}                  ShareResponse
//   POST /api/forget {}               ForgetResponse
//   GET  /api/lifelist                LifeListResponse
//   GET  /api/guide?offset=0          GuideResponse
//   GET  /api/guide/:day              DayGuideResponse
//
// Guests (logged-out visitors) do not play today's flush. They play the day's
// practice flush (state.practice), a puzzle of its own whose fates say
// nothing about a real flush, and see today's real Log, tally and pages read
// only. They keep their own sitting: the server hands back a short token in
// state.guest, and the client sends it with every request (GUEST_PARAM in
// the query of a GET, `guest` in the body of a POST). Nothing a guest does is
// written anywhere.

import type { Fate, Who } from './log.ts';
import { MAX_BITES, MAX_PAY } from './log.ts';
import { hasExactlyKeys, isRecord, parseRule } from './rules.ts';
import type { Rule, Tier } from './rules.ts';
import { SPECIES_COUNT } from './species.ts';

// --- the state ----------------------------------------------------------------

export type Viewer =
  | { kind: 'player'; uid: string; name: string; avatar: string | null }
  | { kind: 'guest' };

/** A wrong call's guess, published struck through. */
export type StruckRule = { rule: Rule; sentence: string };

/** One line of The Log, with what it did. Voided entries are never sent. */
export type LogLine =
  | {
      seq: number;
      kind: 'eat';
      who: Who;
      species: number;
      fate: Fate;
      /** Dots banked (0 for the dead). */
      pay: number;
      /** Theories this tasting ruled out. */
      eliminated: number;
      standingBefore: number;
      ts: number;
    }
  | {
      seq: number;
      kind: 'call';
      who: Who;
      correct: boolean;
      /** What a correct call paid, else 0. */
      pay: number;
      /** 1 for a wrong call (the theory it struck), else 0. */
      eliminated: number;
      /** "called it with 9 theories still standing". */
      standingBefore: number;
      /** The guess, when it was wrong. A correct call never shows its rule. */
      struck: StruckRule | null;
      /** What a wrong call took out of the caller's bank, else 0. */
      lost: number;
      ts: number;
    };

/**
 * A flush's honours. `who` is null on an old page once the names have
 * expired (30 days): the deed is kept, the forager is not.
 */
export type Honours = {
  canary: { who: Who | null; species: number; eliminated: number } | null;
  calledIt: { who: Who | null; standing: number } | null;
};

/** The flush that is open now (or, for a guest, the practice flush). */
export type FlushState = {
  flush: number;
  tier: Tier;
  /** "Today's rule concerns one trait." */
  announcement: string;
  openedAt: number;
  /** What the old-timers ate before anyone arrived. */
  seeds: LogLine[];
  /** Everything since, in order. */
  log: LogLine[];
  /** Theories still standing. */
  standing: number;
  tastings: number;
  fed: number;
  dead: number;
  honours: Honours;
  /**
   * This flush is cracked and the store could not yet record its page or
   * open the next one. Shown for a moment while the store recovers; no
   * sitting can begin and no call is taken until a later read moves on.
   */
  closing: boolean;
};

/** A cracked flush's page of the field guide. */
export type Page = {
  day: number;
  flush: number;
  tier: Tier;
  rule: Rule;
  sentence: string;
  /** Tastings and deaths it took to crack. */
  tastings: number;
  dead: number;
  fed: number;
  closedAt: number;
  honours: Honours;
};

export type Bite = { species: number; fate: Fate; pay: number };

/** The viewer's sitting: one hand, up to three bites, at most one call. */
export type SittingState = {
  /**
   * A guest's sitting at the practice flush (state.practice): judged, never
   * written in the Log. "Log in to have your bites written in the Log."
   */
  practice: boolean;
  /** The flush it belongs to, which may no longer be the open one. */
  flush: number;
  tier: Tier;
  hand: number[];
  /** Ink dots for each mushroom of the hand, as the Log stands now. */
  dots: number[];
  bites: Bite[];
  bitesLeft: number;
  dead: boolean;
  called: boolean;
  /** null until a call is made. */
  callCorrect: boolean | null;
  banked: number;
  callPay: number;
  /** What a wrong call took out of the bank. */
  lost: number;
  /** The day's score: banked + callPay. */
  points: number;
  /**
   * The sitting's flush is cracked: no call is possible any more. The client
   * says "cracked while you were chewing" only when this holds and the
   * sitting has not called.
   */
  flushCracked: boolean;
  /**
   * Whose line cracked the sitting's flush: 'you' when the Log line that
   * left one theory standing is this viewer's own (a tasting, or a wrong
   * call that struck the last but one), 'other' for anyone else (or when the
   * store closed it before the fold could tell), null while the flush
   * stands. Read off the sitting's own flush, so it holds after a reload and
   * after the next flush opens. A guest's practice sitting follows the same
   * rule with their own bites.
   */
  crackedBy: 'you' | 'other' | null;
  canCall: boolean;
  /**
   * Theories standing when this sitting's call was made (the call line's
   * standingBefore); null until then. It does not change when the flush
   * cracks afterwards.
   */
  callStanding: number | null;
  /**
   * A guest's practice rule, told once their practice sitting is over (dead,
   * or no bites left). Always null for a player and while the guest can
   * still eat. The practice flush says nothing about a real one.
   */
  practiceRule: { rule: Rule; sentence: string } | null;
  /**
   * Has replied under the pinned comment today, and the reply is confirmed:
   * the game holds its id (or held it, and the reply was deleted since).
   */
  shared: boolean;
  /**
   * A reply of theirs has been asked for and is not confirmed yet: it is
   * being posted, or Reddit lost its answer and the game is still checking
   * the thread (ShareOutcome 'in-flight'). The day's share is held meanwhile
   * (canShare is false). Say the reply is being posted, never that it was
   * shared. Always false for a guest.
   */
  sharePending: boolean;
  /**
   * The Share button may be offered: a logged-in player with something to
   * share (a bite or a call), not shared yet, no reply of theirs being
   * posted or checked (sharePending), today's pinned comment is up and
   * pinned (a moderator has not unpinned it), and Reddit
   * is not currently posting replies under the app's name instead of the
   * player's (see ShareOutcome 'not-as-you'), and sharing is switched on for
   * this viewer (see ShareOutcome 'off'). Always false for a guest.
   */
  canShare: boolean;
  /**
   * The exact line Share would post, so the client can show it, with the
   * player's name, before anything is posted. null when there is nothing to
   * share, and always for a guest. Set whenever the player has a bite or a
   * call, whether or not canShare holds (the switch may be off) and after
   * they have shared (it is then what they posted, give or take a streak
   * that has moved on).
   */
  shareText: string | null;
};

export type StreakState = {
  /** Consecutive days foraged, up to today or yesterday. Dying keeps it. */
  streak: number;
  lastDay: number | null;
  /** null for a forager who has never died. */
  daysSinceDeath: number | null;
  deaths: number;
  /** Lifetime points. */
  points: number;
};

export type OldTimerCount = { uid: string; name: string; deaths: number };

export type BoardRow = { uid: string; name: string; points: number };

export type PatchState = {
  now: number;
  viewer: Viewer;
  today: {
    day: number;
    /** "Patch No. 14". */
    no: number;
    date: string;
    weekday: string;
    baseTier: Tier;
    /** Flushes cracked today (state.pages holds the latest few). */
    cracked: number;
    tastings: number;
    fed: number;
    dead: number;
    /** Today's post, once it exists. */
    postUrl: string | null;
  };
  /** The post being looked at: any post is a door to today's patch. */
  post: { day: number | null; isToday: boolean };
  flush: FlushState;
  /**
   * The latest MAX_PAGES_IN_STATE of today's cracked flushes, oldest first.
   * today.cracked says how many there are in all; the rest come from
   * GET /api/guide/:day.
   */
  pages: Page[];
  /**
   * For a guest, the day's practice flush, which their sitting belongs to:
   * its seeds, and the guest's own bites as its Log. null for a player.
   */
  practice: FlushState | null;
  sitting: SittingState | null;
  /** For guests: the token to send back with the next request. */
  guest: string | null;
  /** null for guests. */
  streak: StreakState | null;
  oldTimers: OldTimerCount[];
  /** Avatar URLs by uid, for the foragers shown in this state. */
  faces: Record<string, string>;
  /** Today's top scores. */
  board: BoardRow[];
};

// --- responses ----------------------------------------------------------------

/**
 * 'busy' and 'unavailable' are worth a retry (another request of the same
 * player is in flight; the store is having a moment). 'bad-request' is not.
 * 'share-refused': the share could not be sent (Reddit could not be asked
 * whether the pinned comment still stands). Nothing was posted and the day's
 * share is still unspent, but trying again at once will most likely get the
 * same answer: say so, do not loop. When Reddit throws on the reply itself,
 * the server cannot tell a refusal from a lost answer, so it holds the claim
 * ('in-flight') and the tick settles it against the thread.
 */
export type ErrorCode =
  'bad-request' | 'busy' | 'unavailable' | 'share-refused';

/** How many of today's pages a PatchState carries. */
export const MAX_PAGES_IN_STATE = 3;

export type ApiError = { ok: false; code: ErrorCode; message: string };

export type PatchResponse = { ok: true; state: PatchState } | ApiError;

/**
 * 'stale' (eat, call, share): the request named a day or a flush that is not
 * the sitting's own (the page was left open across midnight, or another tab
 * moved on). Nothing was written; the state that comes with it is current.
 */
export type EatOutcome =
  | {
      verdict: 'ok';
      species: number;
      fate: Fate;
      pay: number;
      eliminated: number;
      /** This bite left one theory standing. */
      cracked: boolean;
    }
  | {
      verdict:
        | 'no-sitting'
        | 'not-in-hand'
        | 'dead'
        | 'called'
        | 'already-eaten'
        | 'full'
        | 'stale';
    };

export type EatResponse =
  { ok: true; state: PatchState; eat: EatOutcome } | ApiError;

/**
 * 'eat-first', 'not-a-theory' and 'ruled-out' refuse and cost nothing: the
 * call is still there to make. 'eat-first': a call needs at least one bite
 * of the sitting, alive or dead ("Eat something first."). `by` is the Log
 * line that contradicts the guess ("Hester ate one and lived"), or null when
 * an earlier page of the field guide already excludes it.
 */
export type CallOutcome =
  | {
      verdict: 'ok';
      correct: boolean;
      pay: number;
      /** What a wrong call cost: half the bank, rounded up. */
      lost: number;
      standingBefore: number;
    }
  | {
      verdict:
        | 'login-required'
        | 'no-sitting'
        | 'cracked'
        | 'already-called'
        | 'eat-first'
        | 'not-a-theory'
        | 'stale';
    }
  | { verdict: 'ruled-out'; by: LogLine | null };

export type CallResponse =
  { ok: true; state: PatchState; call: CallOutcome } | ApiError;

/**
 * The share reply is a fixed result line the server writes from the Log
 * (patch number, how many eaten and whether they lived or died, whether
 * they called it and were right, points, streak): no text of the player's.
 * 'in-flight': a reply of theirs is being posted right now, or Reddit lost
 * its answer to this one (or refused it) and the game could not yet read the
 * thread to find
 * out whether it was made (a later tick settles it: recorded as shared if it
 * is up under their name, given back if it is not). sitting.sharePending
 * reads true until then. An unconfirmed claim is always 'in-flight', never
 * 'already-shared': one reply a day at most, never two.
 * 'no-thread': today's pinned comment is not up, or not pinned (Reddit said
 * so just now). Nothing was posted. A comment the game could not pin yet is
 * tried again within the half hour; one a moderator unpinned stays unpinned
 * until a moderator pins it again or uses "Open today's patch".
 * 'not-as-you': Reddit posted the reply under the app's name rather than the
 * player's (it does so until the player, or the app, may post for them), so
 * the server deleted it at once (should that fail, a later tick deletes it).
 * Nothing stays posted, the day's share is still unspent, and
 * sitting.canShare reads false for everyone for six hours (meanwhile
 * POST /api/share answers 'not-as-you' without trying, so the verdict does
 * not say whether this tap posted anything): hide the button and say what is
 * true either way, "Reddit would only post it under the game's name just
 * now, so nothing of yours is up. It can be shared later."
 * 'off': sharing is not switched on for this viewer on this installation
 * (before Reddit approves the app's user actions, a reply would be posted
 * under the app's name for anyone but the app's developer). Nothing was
 * posted; sitting.canShare reads false.
 * 'stale': see EatOutcome; for a share, also a `shown` line that is not the
 * one the server would post now. Nothing was posted; the state's
 * sitting.shareText is the line as it stands.
 */
export type ShareOutcome = {
  verdict:
    | 'ok'
    | 'already-shared'
    | 'in-flight'
    | 'login-required'
    | 'nothing-to-share'
    | 'no-thread'
    | 'not-as-you'
    | 'off'
    | 'stale';
};

export type ShareResponse =
  { ok: true; state: PatchState; share: ShareOutcome } | ApiError;

export type LifeListRow = {
  species: number;
  /** The last day it was eaten, and how that went. */
  day: number;
  date: string;
  fate: Fate;
};

export type LifeListResponse =
  { ok: true; state: PatchState; lifelist: LifeListRow[] } | ApiError;

/** One line of the subreddit's Field Guide: one cracked flush. */
export type GuideLine = {
  day: number;
  flush: number;
  date: string;
  tier: Tier;
  rule: Rule;
  sentence: string;
  tastings: number;
  dead: number;
};

export type GuideResponse =
  | {
      ok: true;
      state: PatchState;
      /** Newest first. */
      lines: GuideLine[];
      /** The offset of the next page, or null at the end. */
      next: number | null;
    }
  | ApiError;

/** A past day's flush that nobody cracked: its rule, told afterwards. */
export type Unsolved = {
  flush: number;
  tier: Tier;
  rule: Rule;
  sentence: string;
};

/** One day of the Field Guide, for an old post's historical view. */
export type DayGuide = {
  day: number;
  date: string;
  pages: Page[];
  /** Only for days that are over. */
  unsolved: Unsolved | null;
};

export type DayGuideResponse =
  { ok: true; state: PatchState; guide: DayGuide } | ApiError;

// --- the post's own data ---------------------------------------------------------

/** What a daily post carries in its postData: enough for the feed card. */
export type PostCard = {
  day: number;
  no: number;
  date: string;
  tier: Tier;
  /** Three species for the card. */
  plate: number[];
};

const isWhole = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;

const isSpeciesId = (x: unknown): x is number =>
  isWhole(x) && x < SPECIES_COUNT;

const isTier = (x: unknown): x is Tier => x === 1 || x === 2 || x === 3;

/** The postData of one of our posts, or null for anything else. */
export const parsePostCard = (x: unknown): PostCard | null => {
  if (!isRecord(x)) return null;
  const { day, no, date, tier, plate } = x;
  if (!isWhole(day) || day < 1 || !isWhole(no)) return null;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null;
  }
  if (!isTier(tier) || !Array.isArray(plate)) return null;
  const ids: number[] = [];
  for (const id of plate) {
    if (!isSpeciesId(id)) return null;
    ids.push(id);
  }
  return { day, no, date, tier, plate: ids };
};

// --- guests -----------------------------------------------------------------------

/** The query parameter that carries a guest's token on a GET. */
export const GUEST_PARAM = 'guest';

/** One guest bite: the species and the dots its tag showed at the time. */
export type GuestBite = { species: number; pay: number };

/**
 * A guest's sitting, as the client carries it. The server trusts none of it:
 * it replays the bites against the shared plate of the day's practice flush
 * and works out fates and pay again. `flush` is always 1 (the practice
 * flush); `pay` is ignored on the way in. Treat the token as opaque.
 */
export type GuestSitting = { day: number; flush: number; bites: GuestBite[] };

/** "14.1.107-3_551-0": day, flush, then species-pay pairs. */
export const encodeGuest = (guest: GuestSitting): string =>
  [
    guest.day,
    guest.flush,
    guest.bites.map((bite) => `${bite.species}-${bite.pay}`).join('_'),
  ].join('.');

const MAX_GUEST_TOKEN = 64;

/** A guest token back into a sitting, or null if it is not one. */
export const parseGuest = (text: unknown): GuestSitting | null => {
  if (typeof text !== 'string' || text.length > MAX_GUEST_TOKEN) return null;
  const match =
    /^(\d{1,6})\.(\d{1,4})\.((?:\d{1,4}-\d(?:_\d{1,4}-\d)*)?)$/.exec(text);
  if (match === null) return null;
  const day = Number(match[1]);
  const flush = Number(match[2]);
  if (day < 1 || flush < 1) return null;
  const bites: GuestBite[] = [];
  const list = match[3] ?? '';
  for (const part of list === '' ? [] : list.split('_')) {
    const [species, pay] = part.split('-').map(Number);
    if (!isSpeciesId(species) || !isWhole(pay) || pay > MAX_PAY) return null;
    if (bites.some((bite) => bite.species === species)) return null;
    bites.push({ species, pay });
  }
  if (bites.length > MAX_BITES) return null;
  return { day, flush, bites };
};

// --- request bodies ------------------------------------------------------------------

// A missing token and a null one mean the same: no guest sitting yet.
const guestField = (x: Record<string, unknown>): string | null | undefined => {
  const guest = x['guest'];
  if (guest === undefined || guest === null) return null;
  return typeof guest === 'string' && guest.length <= MAX_GUEST_TOKEN
    ? guest
    : undefined;
};

const onlyKeys = (
  x: Record<string, unknown>,
  required: readonly string[]
): boolean =>
  hasExactlyKeys(x, required) || hasExactlyKeys(x, [...required, 'guest']);

export type StartRequest = { guest: string | null };

/** The body of POST /api/sitting/start. An empty body is a fine one. */
export const parseStartRequest = (x: unknown): StartRequest | null => {
  if (x === undefined || x === null) return { guest: null };
  if (!isRecord(x) || !onlyKeys(x, [])) return null;
  const guest = guestField(x);
  return guest === undefined ? null : { guest };
};

/**
 * Every request that changes something names the day and, for eat and call,
 * the flush of the sitting it was made from, so a page left open across
 * midnight or behind another tab cannot act on a sitting it is not showing
 * (verdict 'stale').
 */
export type EatRequest = {
  species: number;
  day: number;
  flush: number;
  guest: string | null;
};

/** The body of POST /api/eat. */
export const parseEatRequest = (x: unknown): EatRequest | null => {
  if (!isRecord(x) || !onlyKeys(x, ['species', 'day', 'flush'])) return null;
  const { species, day, flush } = x;
  const guest = guestField(x);
  if (!isSpeciesId(species) || guest === undefined) return null;
  if (!isWhole(day) || day < 1 || !isWhole(flush) || flush < 1) return null;
  return { species, day, flush, guest };
};

export type CallRequest = { rule: Rule; day: number; flush: number };

/** The body of POST /api/call. Guests cannot call, so no token. */
export const parseCallRequest = (x: unknown): CallRequest | null => {
  if (!isRecord(x) || !hasExactlyKeys(x, ['rule', 'day', 'flush'])) {
    return null;
  }
  const rule = parseRule(x['rule']);
  const { day, flush } = x;
  if (rule === null || !isWhole(day) || day < 1) return null;
  if (!isWhole(flush) || flush < 1) return null;
  return { rule, day, flush };
};

/**
 * POST /api/share names the day it shares and `shown`, the sitting.shareText
 * the page printed above the button. The server writes the line itself and
 * never posts `shown`: it only compares. A line that is not the one the
 * server would post now (another tab ate or called since) is 'stale', with
 * nothing asked of Reddit, so a reply never says what the player did not
 * read before the tap.
 */
export type ShareRequest = { day: number; shown: string };

/** The longest `shown` taken: far past any line resultLine writes. */
export const MAX_SHOWN_LENGTH = 200;

/** The body of POST /api/share. */
export const parseShareRequest = (x: unknown): ShareRequest | null => {
  if (!isRecord(x) || !hasExactlyKeys(x, ['day', 'shown'])) return null;
  const { day, shown } = x;
  if (!isWhole(day) || day < 1) return null;
  if (typeof shown !== 'string') return null;
  if (shown.length === 0 || shown.length > MAX_SHOWN_LENGTH) return null;
  return { day, shown };
};

/**
 * POST /api/forget takes nothing. It takes the viewer's name and face out of
 * every Log line and Field Guide page the store still holds (they read "a
 * forager" from then on, the rest of today's rows included); their numbers
 * stay. `forgot` is how many entries (Log lines and honours) were changed: 0
 * when there was nothing left to change, and always 0 for a guest, whose
 * practice plate stores nothing. A sitting on a later day signs the Log
 * again.
 */
export type ForgetResponse =
  { ok: true; state: PatchState; forgot: number } | ApiError;

/** The body of POST /api/forget: none, or an empty object. */
export const parseForgetRequest = (x: unknown): Record<never, never> | null => {
  if (x === undefined || x === null) return {};
  return isRecord(x) && hasExactlyKeys(x, []) ? {} : null;
};

/** How many lines of the Field Guide one request returns. */
export const GUIDE_PAGE = 20;

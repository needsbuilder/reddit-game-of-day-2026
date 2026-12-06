// The expanded page: the whole game. This file holds the screen the reader is
// on and what each tap does; what to show is worked out in view/model.ts and
// laid out by the components in ui/. Every request goes through api.ts and
// every use of the Reddit client through platform.ts.

import './styles/base.css';
import './styles/page.css';

import {
  StrictMode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  CallOutcome,
  DayGuide,
  EatOutcome,
  GuideLine,
  LifeListRow,
  Page,
  PatchState,
  ShareOutcome,
} from '../shared/api.ts';
import type { Literal } from '../shared/rules.ts';
import {
  ruleKills,
  tierAnnouncement,
  traitValueLabel,
} from '../shared/rules.ts';
import type { TraitKey } from '../shared/species.ts';
import * as api from './api.ts';
import type { Failure } from './api.ts';
import { warm, want } from './art/cache.ts';
import { capLook } from './art/gen.ts';
import { epitaphFor, survivalLineFor } from './copy/select.ts';
import { readLocal, writeLocal } from './local.ts';
import {
  askToLogIn,
  canPostAsYou,
  goTo,
  say,
  subredditName,
} from './platform.ts';
import { isMuted, onMuteChange, play, setMuted, unlockSound } from './sound.ts';
import { CallForm, CallWords } from './ui/Call.tsx';
import { EndCard } from './ui/End.tsx';
import type { ShareLine } from './ui/End.tsx';
import { TheLog } from './ui/Log.tsx';
import { Sorts } from './ui/marks.tsx';
import { Bar, Btn, PencilNote, RunningHead } from './ui/Parts.tsx';
import { Explain, Plate } from './ui/Plate.tsx';
import {
  CrackedPage,
  FieldGuideList,
  LifeList,
  LoadingLine,
  PastDay,
  PrivacyNote,
  RetryNotice,
} from './ui/Screens.tsx';
import type { ForgetLine } from './ui/Screens.tsx';
import { Stage } from './ui/Stage.tsx';
import type { StagePhase } from './ui/Stage.tsx';
import {
  EMPTY_GUESS,
  accountOf,
  clerkFor,
  closedHow,
  crackedUnderYou,
  filterCount,
  guessRule,
  figureSeed,
  guideFigures,
  handOf,
  landingFor,
  latestPage,
  linesOf,
  logNoteFor,
  logRows,
  nextForm,
  pageKey,
  playFlush,
  sittingDone,
  sittingPage,
  statsFor,
  struckCalls,
  tallyOf,
  wantedFor,
} from './view/model.ts';
import type { CallRefusal, Filter, Guess, Slot } from './view/model.ts';
import {
  count,
  nameOf,
  ordinal,
  patchName,
  patchShort,
  plural,
} from './words.ts';

// --- the screen ------------------------------------------------------------------

type Screen =
  | { kind: 'loading'; line: string }
  | { kind: 'retry'; line: string }
  | { kind: 'past'; day: number; guide: DayGuide | null }
  | { kind: 'cracked'; page: Page }
  | { kind: 'plate' }
  | {
      kind: 'stage';
      phase: StagePhase;
      index: number;
      species: number;
      pay: number;
      ruledOut: number | null;
      /** What death took from the bank. */
      forfeit: number;
      /** This bite cracked the flush. */
      cracked: boolean;
    }
  | { kind: 'call' }
  | { kind: 'end' }
  | { kind: 'lifelist'; rows: LifeListRow[] | null; forget: ForgetLine }
  | {
      kind: 'privacy';
      /** The life list it was opened from, to go back to as it was. */
      back: Screen | null;
    }
  | {
      kind: 'guide';
      lines: GuideLine[];
      /** Offsets of the pages before this one, for "Later". */
      before: number[];
      offset: number;
      next: number | null;
      loading: boolean;
    };

/** The screens drawn from the viewer's sitting: none can stand without one. */
const SITTING_SCREENS: ReadonlySet<Screen['kind']> = new Set([
  'plate',
  'stage',
  'call',
  'end',
]);

/** Screens that are on the way somewhere, never a place to go back to. */
const PASSING_SCREENS: ReadonlySet<Screen['kind']> = new Set([
  'loading',
  'retry',
  'lifelist',
  'guide',
  'privacy',
]);

/**
 * Screens where the Log or the call form stands open: while the page is in
 * view they read the patch again now and then, so another forager's bite or
 * a crack shows without a tap.
 */
const POLLED_SCREENS: ReadonlySet<Screen['kind']> = new Set([
  'plate',
  'call',
  'end',
  'lifelist',
  'guide',
]);

/** How often a polled screen reads the patch again, while in view. */
const POLL_MS = 45_000;
/** Focus and visibility often come together: one read for both. */
const WAKE_GAP_MS = 4_000;

/**
 * May a quiet read of the patch land on this screen now? Never during the
 * chew, a loading or retry screen, a past day, or while a list is still
 * coming in or a name is being struck out.
 */
const quietReadable = (s: Screen): boolean => {
  switch (s.kind) {
    case 'plate':
    case 'call':
    case 'end':
    case 'cracked':
    case 'privacy':
      return true;
    case 'lifelist':
      return s.rows !== null && s.forget.kind !== 'taking';
    case 'guide':
      return !s.loading;
    case 'loading':
    case 'retry':
    case 'past':
    case 'stage':
      return false;
  }
};

type Ui = {
  sel: number | null;
  filter: Filter | null;
  bio: string | null;
  firstVisit: boolean;
  guess: Guess;
  callTrait: TraitKey;
  refusal: CallRefusal | null;
  share: ShareLine;
  /** A line of print in the explanation's place: an eat that was refused. */
  notice: string | null;
  /** What the reader has just done: only that is drawn in front of them. */
  fresh: string | null;
};

const FRESH_UI: Ui = {
  sel: null,
  filter: null,
  bio: null,
  firstVisit: false,
  guess: EMPTY_GUESS,
  callTrait: 'cap',
  refusal: null,
  share: 'ready',
  notice: null,
  fresh: null,
};

/** How a landing was reached: from a tap (focus moves), with a word to say. */
type LandOpts = { focus?: boolean; notice?: string | null };

const reducedMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** The book's faces, or a short wait: the first screen is set in them. */
const fontsOrWait = (ms: number): Promise<unknown> => {
  const fonts: Promise<unknown> | undefined =
    typeof document === 'undefined' ? undefined : document.fonts?.ready;
  return Promise.race([fonts ?? Promise.resolve(), wait(ms)]);
};

const seenPages = (): Set<string> => {
  const text = readLocal('pages');
  return new Set(text === null ? [] : text.split(',').filter(Boolean));
};

const markSeen = (key: string): void => {
  const seen = seenPages();
  seen.add(key);
  writeLocal('pages', [...seen].slice(-40).join(','));
};

/** Run a request, quietly trying again while the server says it is busy. */
const patiently = async <T,>(
  run: () => Promise<api.Answer<T>>
): Promise<api.Answer<T>> => {
  let answer = await run();
  for (let i = 0; i < 3 && !answer.ok && answer.code === 'busy'; i++) {
    await wait(500 + i * 400);
    answer = await run();
  }
  return answer;
};

const useMuted = (): boolean =>
  useSyncExternalStore(onMuteChange, isMuted, isMuted);

const UNREACHABLE = 'The patch could not be reached.';
const NOT_EATEN = 'That one could not be eaten just now.';
/** A tap from a page that showed a sitting the patch has moved on from. */
const MOVED_ON = 'The patch had moved on while this page was open.';

// --- the page --------------------------------------------------------------------

export const Game = () => {
  const [state, setState] = useState<PatchState | null>(null);
  const [screen, setScreen] = useState<Screen>({
    kind: 'loading',
    line: 'Gathering the patch.',
  });
  const [ui, setUi] = useState<Ui>(FRESH_UI);
  const [chewStep, setChewStep] = useState(0);
  const muted = useMuted();
  const busy = useRef(false);
  const retrying = useRef(false);
  const retry = useRef<() => Promise<void>>(async () => {});
  const pastSeen = useRef(false);
  const focusNext = useRef<'heading' | 'primary' | 'blank' | 'line' | null>(
    null
  );
  const root = useRef<HTMLDivElement>(null);
  const backTo = useRef<Screen | null>(null);
  // The screen as last set, and how many times it has been set: an answer
  // that comes back after the reader has moved on must not pull them back.
  const screenNow = useRef<Screen>(screen);
  const moves = useRef(0);
  // The day the page last landed on: an answer of another day means the UTC
  // day turned while the page was open.
  const landedDay = useRef<number | null>(null);
  // Taps made, so a quiet read sent before one never overwrites its answer.
  const acts = useRef(0);
  const reading = useRef(false);
  const lastRead = useRef(0);

  const patchUi = (change: Partial<Ui>) => setUi((u) => ({ ...u, ...change }));

  const go = (next: Screen) => {
    moves.current += 1;
    screenNow.current = next;
    setScreen(next);
  };

  // After a change of screen, focus goes to the new heading or the primary.
  useEffect(() => {
    const target = focusNext.current;
    if (target === null || root.current === null) return;
    focusNext.current = null;
    const el = root.current.querySelector<HTMLElement>(
      `[data-focus="${target}"]`
    );
    el?.focus({ preventScroll: true });
  });

  const showRetry = (again: () => Promise<void>, line = UNREACHABLE) => {
    retry.current = again;
    focusNext.current = 'heading';
    go({ kind: 'retry', line });
  };

  /** A request failed: the retry screen if unreachable, else a quiet word. */
  const failed = (f: Failure, again: () => Promise<void>) => {
    if (api.isUnreachable(f) || f.code === 'busy') showRetry(again);
    else say(f.message);
  };

  // --- where a visit begins ----------------------------------------------------

  /**
   * Take an answer's state. If it shows the day has turned under the page
   * (another day, or the sitting a sitting screen stands on is gone), start
   * today afresh, as a first visit would, and say so by returning true: the
   * caller then does nothing more with the answer.
   */
  const adopt = (next: PatchState): boolean => {
    setState(next);
    const turned =
      (landedDay.current !== null && next.today.day !== landedDay.current) ||
      (next.sitting === null && SITTING_SCREENS.has(screenNow.current.kind));
    if (!turned) return false;
    backTo.current = null;
    setUi({ ...FRESH_UI });
    void land(next, { focus: true });
    return true;
  };

  const land = async (s: PatchState, opts: LandOpts = {}): Promise<void> => {
    landedDay.current = s.today.day;
    const where = landingFor(s, { past: pastSeen.current, pages: seenPages() });
    if (where === 'past' && s.post.day !== null) {
      const day = s.post.day;
      focusNext.current = 'heading';
      go({ kind: 'past', day, guide: null });
      const mine = moves.current;
      const answer = await patiently(() => api.dayGuide(day));
      if (moves.current !== mine) return;
      if (!answer.ok) {
        failed(answer, () => land(s, { ...opts, focus: true }));
        return;
      }
      if (adopt(answer.state)) return;
      go({ kind: 'past', day, guide: answer.guide });
      return;
    }
    if (where === 'start') {
      if (s.flush.closing && s.viewer.kind === 'player') {
        // Cracked a moment ago; the next flush opens on a later read.
        showRetry(
          () => boot({ focus: true }),
          'The flush has just been cracked. The next is coming up.'
        );
        return;
      }
      go({ kind: 'loading', line: 'Laying out your hand.' });
      const mine = moves.current;
      const answer = await patiently(() => api.startSitting());
      if (moves.current !== mine) return;
      if (!answer.ok) {
        failed(answer, () => land(s, { ...opts, focus: true }));
        return;
      }
      setState(answer.state);
      if (answer.state.sitting === null) {
        showRetry(
          () => boot({ focus: true }),
          'The patch would not deal a hand.'
        );
        return;
      }
      await land(answer.state, opts);
      return;
    }
    const sitting = s.sitting;
    if (sitting !== null) {
      const mine = moves.current;
      await warm(
        [
          { ids: sitting.hand, size: 'fig' },
          {
            ids: linesOf(playFlush(s))
              .slice(-14)
              .flatMap((l) => (l.kind === 'eat' ? [l.species] : [])),
            size: 'thumb',
          },
        ],
        700
      );
      if (moves.current !== mine) return;
    }
    if (where === 'cracked') {
      const page = latestPage(s);
      if (page !== null) {
        focusNext.current = 'heading';
        go({ kind: 'cracked', page });
        return;
      }
    }
    if (where === 'end') {
      focusNext.current = 'heading';
      setUi({ ...FRESH_UI, notice: opts.notice ?? null });
      go({ kind: 'end' });
      return;
    }
    if (opts.focus === true) focusNext.current = 'heading';
    setUi({
      ...FRESH_UI,
      notice: opts.notice ?? null,
      firstVisit:
        readLocal('visited') === null && (sitting?.bites.length ?? 0) === 0,
    });
    go({ kind: 'plate' });
  };

  /** Read the patch and land on it; `focus` when a tap (Try again) asked. */
  const boot = async (opts: LandOpts = {}): Promise<void> => {
    go({ kind: 'loading', line: 'Gathering the patch.' });
    const mine = moves.current;
    const fonts = fontsOrWait(1200);
    const answer = await patiently(() => api.getPatch());
    await fonts;
    if (moves.current !== mine) return;
    if (!answer.ok) {
      failed(answer, () => boot({ focus: true }));
      return;
    }
    setState(answer.state);
    await land(answer.state, opts);
  };

  // Once, on arrival. (StrictMode mounts twice in development; the guard
  // keeps that to one request.)
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void boot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A sitting screen whose sitting has gone (the day turned and nothing above
  // caught it): never leave the reader on a page with nothing to press.
  useEffect(() => {
    if (state === null || state.sitting !== null) return;
    if (!SITTING_SCREENS.has(screen.kind)) return;
    void land(state, { focus: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, screen]);

  // --- small helpers --------------------------------------------------------------

  /** Guard a tap: one request at a time; the rest are ignored. */
  const once = async (work: () => Promise<void>): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    acts.current += 1;
    try {
      await work();
    } finally {
      busy.current = false;
    }
  };

  /** Try again, once at a time: a double tap sends nothing twice. */
  const tryAgain = async (): Promise<void> => {
    if (retrying.current) return;
    retrying.current = true;
    try {
      await retry.current();
    } finally {
      retrying.current = false;
    }
  };

  const toggleSound = () => {
    unlockSound();
    setMuted(!muted);
  };

  // --- the plate --------------------------------------------------------------------

  const select = (index: number) => {
    unlockSound();
    play('snap');
    if (readLocal('visited') === null) writeLocal('visited', '1');
    const species = state?.sitting?.hand[index];
    if (species !== undefined) want([species], 'large');
    setUi((u) => ({
      ...u,
      sel: u.sel === index ? null : index,
      filter: null,
      bio: null,
      firstVisit: false,
      notice: null,
      fresh: 'select',
    }));
  };

  const sift = (filter: Filter) => {
    play('scratch');
    setUi((u) => ({
      ...u,
      filter:
        u.filter !== null &&
        u.filter.trait === filter.trait &&
        u.filter.value === filter.value
          ? null
          : filter,
      fresh: 'sift',
    }));
  };

  const bio = (uid: string) =>
    setUi((u) => ({ ...u, bio: u.bio === uid ? null : uid, fresh: null }));

  // --- eating -------------------------------------------------------------------------

  const verdictOf = (
    s: PatchState,
    species: number,
    outcome: EatOutcome | null
  ): {
    fate: 'lived' | 'died';
    pay: number;
    ruledOut: number | null;
    cracked: boolean;
  } | null => {
    if (outcome !== null && outcome.verdict === 'ok') {
      return {
        fate: outcome.fate,
        pay: outcome.pay,
        ruledOut: outcome.eliminated,
        cracked: outcome.cracked,
      };
    }
    const bite = s.sitting?.bites.find((b) => b.species === species);
    return bite === undefined
      ? null
      : { fate: bite.fate, pay: bite.pay, ruledOut: null, cracked: false };
  };

  const chew = (index: number) =>
    once(async () => {
      const s = state;
      const sitting = s?.sitting;
      const species = sitting?.hand[index];
      if (
        s === null ||
        sitting === undefined ||
        sitting === null ||
        species === undefined
      )
        return;
      unlockSound();
      const dots = sitting.dots[index] ?? 1;
      const bankedBefore = sitting.banked;
      const quick = reducedMotion();
      const total = quick ? 900 : 2000;
      setChewStep(quick ? 3 : 0);
      setUi((u) => ({
        ...u,
        filter: null,
        bio: null,
        notice: null,
        fresh: 'chew',
      }));
      // Focus rides on the stage while the mouth is full, never on <body>.
      focusNext.current = 'heading';
      go({
        kind: 'stage',
        phase: 'chew',
        index,
        species,
        pay: dots,
        ruledOut: null,
        forfeit: 0,
        cracked: false,
      });
      const timers: number[] = [];
      if (!quick) {
        [1, 2, 3].forEach((n) => {
          timers.push(
            window.setTimeout(() => setChewStep(n), 350 + (n - 1) * 520)
          );
        });
      }
      // The sounds are the same under reduced motion, only closer together.
      (quick ? [0.1, 0.32, 0.54] : [0.35, 0.87, 1.39]).forEach((t) =>
        play('chew', t)
      );
      play('swallow', quick ? 0.75 : 1.8);

      const shown = { day: s.today.day, flush: sitting.flush };
      const started = Date.now();
      const answer = await patiently(() => api.eat(species, shown));
      const left = total - (Date.now() - started);
      if (left > 0) await wait(left);
      timers.forEach((t) => window.clearTimeout(t));
      setChewStep(3);

      if (!answer.ok) {
        if (api.isUnreachable(answer) || answer.code === 'busy') {
          // The bite may have landed: the retry asks again, and the server
          // answers already-eaten with the bite in the state if it did.
          showRetry(() => chew(index));
        } else {
          focusNext.current = 'heading';
          setUi((u) => ({ ...u, sel: null, notice: NOT_EATEN, fresh: null }));
          go({ kind: 'plate' });
        }
        return;
      }
      if (adopt(answer.state)) return;
      if (answer.eat.verdict === 'stale') {
        // The page showed a sitting the patch has moved on from: nothing was
        // eaten. Wherever the sitting now stands, with the reason in print.
        await land(answer.state, { focus: true, notice: MOVED_ON });
        return;
      }
      const v = verdictOf(answer.state, species, answer.eat);
      if (v === null) {
        // Refused (dead or called in another tab, a full hand...): wherever
        // the sitting now stands, with the reason in print, not a toast.
        await land(answer.state, { focus: true, notice: NOT_EATEN });
        return;
      }
      if (v.fate === 'lived') {
        play('bell', 0.54);
      } else {
        play('thud', 0.24);
        play('wheeze', 0.45);
      }
      play('scratch', 1.1);
      focusNext.current = 'primary';
      setUi((u) => ({ ...u, sel: null, fresh: 'verdict' }));
      go({
        kind: 'stage',
        phase: v.fate,
        index,
        species,
        pay: v.pay,
        ruledOut: v.ruledOut,
        forfeit: v.fate === 'died' ? bankedBefore : 0,
        cracked: v.cracked,
      });
    });

  const toPlate = (sel: number | null) => {
    focusNext.current = 'heading';
    setUi((u) => ({
      ...u,
      sel,
      filter: null,
      notice: null,
      fresh: sel === null ? null : 'select',
    }));
    go({ kind: 'plate' });
  };

  const toEnd = () => {
    focusNext.current = 'heading';
    setUi((u) => ({
      ...u,
      sel: null,
      filter: null,
      notice: null,
      fresh: null,
    }));
    go({ kind: 'end' });
  };

  // --- Call it -------------------------------------------------------------------------

  const freeTrait = (guess: Guess, tier: 1 | 2 | 3): TraitKey => {
    const mine = guess[guess.active];
    if (mine !== null) return mine.trait;
    const other = tier === 1 ? null : guess[guess.active === 'a' ? 'b' : 'a'];
    const traits: TraitKey[] = [
      'cap',
      'colour',
      'marks',
      'stem',
      'ring',
      'under',
    ];
    return traits.find((t) => other === null || other.trait !== t) ?? 'cap';
  };

  const openCall = () => {
    unlockSound();
    focusNext.current = 'heading';
    setUi((u) => ({
      ...u,
      guess: EMPTY_GUESS,
      callTrait: 'cap',
      refusal: null,
      filter: null,
      fresh: null,
    }));
    go({ kind: 'call' });
  };

  const blank = (slot: Slot) =>
    setUi((u) => {
      const guess = { ...u.guess, active: slot };
      return {
        ...u,
        guess,
        callTrait: freeTrait(guess, state?.flush.tier ?? 2),
        refusal: null,
        fresh: null,
      };
    });

  const trait = (t: TraitKey) => {
    play('scratch');
    patchUi({ callTrait: t, fresh: 'trait' });
  };

  const word = (literal: Literal) => {
    play('scratch');
    const tier = state?.flush.tier ?? 2;
    setUi((u) => {
      const guess: Guess = { ...u.guess, [u.guess.active]: literal };
      const otherSlot: Slot = u.guess.active === 'a' ? 'b' : 'a';
      if (tier !== 1 && guess[otherSlot] === null) {
        const moved: Guess = { ...guess, active: otherSlot };
        return {
          ...u,
          guess: moved,
          callTrait: freeTrait(moved, tier),
          refusal: null,
          fresh: null,
        };
      }
      return { ...u, guess, refusal: null, fresh: 'word' };
    });
  };

  const refusalOf = (outcome: CallOutcome): CallRefusal | null => {
    switch (outcome.verdict) {
      case 'ok':
        return null;
      case 'ruled-out':
        return { verdict: 'ruled-out', by: outcome.by };
      case 'not-a-theory':
      case 'cracked':
      case 'already-called':
      case 'login-required':
      case 'no-sitting':
      case 'eat-first':
        return { verdict: outcome.verdict };
      case 'stale':
        // Not a refusal of the guess: commit lands on the fresh state.
        return null;
    }
  };

  const commit = () =>
    once(async () => {
      const s = state;
      if (s === null || s.sitting === null) return;
      const rule = guessRule(s.flush.tier, ui.guess);
      if (rule === null) return;
      const shown = { day: s.today.day, flush: s.sitting.flush };
      const answer = await patiently(() => api.call(rule, shown));
      if (!answer.ok) {
        failed(answer, async () => {
          go({ kind: 'call' });
          await commit();
        });
        return;
      }
      if (adopt(answer.state)) return;
      if (answer.call.verdict === 'stale') {
        // Nothing was called: the form was for a sitting the patch has moved
        // on from. Show where it stands now.
        await land(answer.state, { focus: true, notice: MOVED_ON });
        return;
      }
      const refusal = refusalOf(answer.call);
      const now = answer.state.sitting;
      if (
        refusal !== null &&
        now !== null &&
        (now.called || (refusal.verdict === 'cracked' && sittingDone(now)))
      ) {
        // The call landed already (another tab, or a retry after a lost
        // answer), or there is nothing left to call: the account says how
        // it stands.
        play('scratch', 0.1);
        toEnd();
        return;
      }
      if (refusal !== null) {
        play('scratch');
        // The clerk's line says why; focus goes back to the blank to change.
        focusNext.current = 'blank';
        patchUi({ refusal, fresh: null });
        return;
      }
      play('scratch', 0.1);
      if (answer.call.verdict === 'ok' && answer.call.correct)
        play('bell', 0.3);
      toEnd();
    });

  const callBack = () => {
    const sitting = state?.sitting ?? null;
    if (sitting !== null && sittingDone(sitting)) toEnd();
    else toPlate(null);
  };

  // --- the account ---------------------------------------------------------------------

  const share = (event: MouseEvent): void => {
    // First, with nothing awaited before it: Reddit asks for the player's
    // leave only inside the tap itself.
    const leave = canPostAsYou(event);
    // The line printed above the button as it was tapped: the server posts
    // its own line only if it is still this one.
    const day = state?.today.day;
    const shown = state?.sitting?.shareText ?? null;
    void once(async () => {
      if (day === undefined || shown === null) return;
      if (!(await leave)) {
        // Reddit would not let the game post for them: nothing is sent.
        play('scratch');
        patchUi({ share: 'no-consent' });
        return;
      }
      patchUi({ share: 'sending' });
      const answer = await patiently(() => api.share(day, shown));
      if (!answer.ok) {
        // Only Reddit's own refusal is told as a refusal; anything else
        // (unreachable, busy past the retries) may go through next time.
        patchUi({
          share: answer.code === 'share-refused' ? 'refused' : 'failed',
        });
        return;
      }
      if (adopt(answer.state)) return;
      const verdict = answer.share.verdict;
      if (verdict === 'login-required') {
        patchUi({ share: 'ready' });
        askToLogIn();
        return;
      }
      if (verdict === 'stale') {
        // The account shown was of a day that is over, or another window
        // ate or called since: nothing was posted, and the account lands
        // again with the line Share would post now.
        await land(answer.state, { focus: true, notice: MOVED_ON });
        return;
      }
      play('scratch');
      patchUi({ share: shareLineFor(verdict) });
    });
  };

  const readTheories = () => {
    const url = state?.today.postUrl ?? null;
    if (url === null) say('The theories have no thread yet.');
    else goTo(url);
  };

  /** Remember where a list was opened from, unless that was a list too. */
  const rememberBack = () => {
    if (!PASSING_SCREENS.has(screenNow.current.kind)) {
      backTo.current = screenNow.current;
    }
  };

  const loadLifeList = async (): Promise<void> => {
    focusNext.current = 'heading';
    go({ kind: 'lifelist', rows: null, forget: { kind: 'link' } });
    const mine = moves.current;
    const answer = await patiently(() => api.lifeList());
    if (moves.current !== mine) return;
    if (!answer.ok) {
      failed(answer, loadLifeList);
      return;
    }
    if (adopt(answer.state)) return;
    go({ kind: 'lifelist', rows: answer.lifelist, forget: { kind: 'link' } });
  };

  /** The life list's line about taking one's name out, moved on. */
  const forgetLine = (forget: ForgetLine) => {
    const now = screenNow.current;
    if (now.kind !== 'lifelist') return;
    focusNext.current = 'line';
    go({ ...now, forget });
  };

  const forgetName = () =>
    once(async () => {
      forgetLine({ kind: 'taking' });
      const mine = moves.current;
      const answer = await patiently(() => api.forget());
      if (moves.current !== mine) return;
      if (!answer.ok) {
        if (!api.isUnreachable(answer) && answer.code !== 'busy') {
          say(answer.message);
        }
        forgetLine({ kind: 'failed' });
        return;
      }
      if (adopt(answer.state)) return;
      forgetLine({ kind: 'done', forgot: answer.forgot });
    });

  const openPrivacy = () => {
    const now = screenNow.current;
    if (now.kind === 'privacy') return;
    focusNext.current = 'heading';
    if (now.kind === 'lifelist') {
      go({ kind: 'privacy', back: now });
      return;
    }
    rememberBack();
    go({ kind: 'privacy', back: null });
  };

  const privacyBack = () => {
    const now = screenNow.current;
    if (now.kind === 'privacy' && now.back !== null) {
      focusNext.current = 'heading';
      go(now.back);
      return;
    }
    goBack();
  };

  const openLifeList = () => {
    if (screenNow.current.kind === 'lifelist') return;
    rememberBack();
    void loadLifeList();
  };

  const loadGuide = async (offset: number, before: number[]): Promise<void> => {
    const shown = screenNow.current;
    focusNext.current = 'heading';
    go({
      kind: 'guide',
      lines: shown.kind === 'guide' ? shown.lines : [],
      before,
      offset,
      next: null,
      loading: true,
    });
    const mine = moves.current;
    const answer = await patiently(() => api.fieldGuide(offset));
    if (moves.current !== mine) return;
    if (!answer.ok) {
      failed(answer, () => loadGuide(offset, before));
      return;
    }
    if (adopt(answer.state)) return;
    go({
      kind: 'guide',
      lines: answer.lines,
      before,
      offset,
      next: answer.next,
      loading: false,
    });
  };

  const openGuide = (offset: number, before: number[]) => {
    rememberBack();
    void loadGuide(offset, before);
  };

  const goBack = () => {
    const back = backTo.current;
    backTo.current = null;
    focusNext.current = 'heading';
    if (state === null) return;
    if (
      back === null ||
      PASSING_SCREENS.has(back.kind) ||
      (state.sitting === null && SITTING_SCREENS.has(back.kind))
    ) {
      void land(state, { focus: true });
      return;
    }
    go(back);
  };

  const forageToday = () =>
    once(async () => {
      pastSeen.current = true;
      if (state !== null) await land(state, { focus: true });
    });

  const forageNext = (page: Page) =>
    once(async () => {
      markSeen(pageKey(page));
      if (state !== null) await land(state, { focus: true });
    });

  // --- keeping the page fresh ------------------------------------------------------

  /**
   * Read the patch again, quietly, and take what it says: another forager's
   * bite, a crack, the day turning. One read at a time and never while a tap
   * is being answered; an answer that comes back after a tap or a move is
   * dropped, and a failure says nothing (the next read may do better).
   */
  const quietRead = async (): Promise<void> => {
    if (reading.current || busy.current || retrying.current) return;
    if (!quietReadable(screenNow.current)) return;
    reading.current = true;
    lastRead.current = Date.now();
    const mine = moves.current;
    const act = acts.current;
    try {
      const answer = await api.getPatch();
      if (!answer.ok || busy.current) return;
      if (moves.current !== mine || acts.current !== act) return;
      adopt(answer.state);
    } finally {
      reading.current = false;
    }
  };

  // Coming back to the page (another tab, the app in the background, the
  // feed and back): read the patch again.
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastRead.current < WAKE_GAP_MS) return;
      void quietRead();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // While the Log or the call form is open and in view, now and then.
  useEffect(() => {
    if (!POLLED_SCREENS.has(screen.kind)) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void quietRead();
    }, POLL_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen.kind]);

  // --- render ----------------------------------------------------------------------------

  const sound = { sound: !muted, onSound: toggleSound };
  const head = (s: PatchState | null) => (
    <RunningHead
      patchText={s === null ? '' : patchName(s.today.no)}
      date={s === null ? null : s.today.date}
      {...sound}
    />
  );

  const retryBody = (line: string, s: PatchState | null) => (
    <>
      {head(s)}
      <RetryNotice line={line} />
      <Bar>
        <PencilNote>nothing is lost</PencilNote>
        <Btn
          kind="primary"
          label="Try again"
          primary
          onClick={() => void tryAgain()}
        />
      </Bar>
    </>
  );

  let body: ReactNode;
  let pageClass = 'page page--notice';

  if (screen.kind === 'retry') {
    body = retryBody(screen.line, state);
  } else if (screen.kind === 'loading' || state === null) {
    body = (
      <>
        {head(state)}
        <LoadingLine
          line={
            screen.kind === 'loading' ? screen.line : 'Gathering the patch.'
          }
        />
      </>
    );
  } else {
    const s = state;
    const sitting = s.sitting;
    const figures = sitting === null ? [] : handOf(sitting);
    const viewerName =
      s.viewer.kind === 'player' ? nameOf({ name: s.viewer.name }) : 'a guest';
    const guest = s.viewer.kind === 'guest';
    const closed = closedHow(s);
    const underYou = crackedUnderYou(s);
    const oldPage = sittingPage(s);
    const tally = tallyOf(playFlush(s));

    const theLog = (
      opts: { cited?: number | null; sub?: string; newSeq?: number | null } = {}
    ) => {
      const rows = logRows(s, ui.filter);
      const filter = ui.filter;
      const counted = filterCount(rows);
      return (
        <TheLog
          rows={rows}
          tally={tally}
          sub={
            opts.sub ??
            (screen.kind === 'plate' &&
            ui.sel !== null &&
            filter === null &&
            !underYou
              ? 'tap a trait above to see only its like'
              : 'who ate what, and what became of them')
          }
          filter={filter}
          sift={
            filter === null
              ? null
              : {
                  label: traitValueLabel(filter.trait, filter.value),
                  eaten: counted.eaten,
                  dead: counted.dead,
                }
          }
          onUnsift={() => patchUi({ filter: null, fresh: null })}
          bio={ui.bio}
          onBio={bio}
          cited={opts.cited ?? null}
          newSeq={opts.newSeq ?? null}
          note={logNoteFor(s)}
          endLine={
            filter === null
              ? 'The flush opened with the old-timers, as it always does.'
              : 'No more like it.'
          }
        />
      );
    };

    const callButton = (label: string) => {
      const wanted = guest
        ? 'Log in to call'
        : sitting?.called === true
          ? 'Called already'
          : closed !== null
            ? 'Closed today'
            : null;
      return (
        <Btn kind="plain" label={label} wanted={wanted} onClick={openCall} />
      );
    };

    const bitesNote = (n: number) => (
      <PencilNote>
        {n} {plural(n, 'bite', 'bites')} left
      </PencilNote>
    );

    if (screen.kind === 'plate' && sitting !== null) {
      pageClass = 'page page--plate';
      const chosen = ui.sel === null ? null : (figures[ui.sel] ?? null);
      const pick = chosen !== null && chosen.bite === null ? chosen : null;
      const canEat =
        pick !== null &&
        sitting.bitesLeft > 0 &&
        !sitting.dead &&
        !sitting.called;
      const ruleNow =
        underYou && oldPage !== null
          ? {
              sentence: oldPage.sentence,
              deadly: (id: number) => ruleKills(oldPage.rule, id),
              mine: closed === 'self',
            }
          : null;
      const eatIt = (
        <Btn
          kind="primary"
          label="Eat it"
          wanted={
            canEat
              ? null
              : sitting.bitesLeft === 0
                ? 'No bites left'
                : 'Choose one to eat'
          }
          onClick={() => {
            if (ui.sel !== null) void chew(ui.sel);
          }}
        />
      );
      body = (
        <>
          {head(s)}
          <Plate
            figures={figures}
            sel={ui.sel}
            caption={tierAnnouncement(sitting.tier)}
            note={
              guest ? 'Log in to have your bites written in the Log.' : null
            }
            onSelect={select}
          />
          <Explain
            figure={pick}
            firstVisit={ui.firstVisit}
            eaten={sitting.bites.length}
            banked={sitting.banked}
            bitesLeft={sitting.bitesLeft}
            stats={pick === null ? [] : statsFor(s, pick.species)}
            filter={ui.filter}
            onSift={sift}
            ruleNow={ruleNow}
            notice={ui.notice}
          />
          {theLog()}
          {closed !== null && !guest ? (
            // The flush is closed: no call to offer, so the bar is the
            // lived bar's shape, quiet action, pencil note, primary.
            <Bar>
              {sitting.bites.length > 0 ? (
                <Btn kind="plain" label="Stop here" onClick={toEnd} />
              ) : null}
              {bitesNote(sitting.bitesLeft)}
              {eatIt}
            </Bar>
          ) : (
            <Bar>
              {callButton('Call it')}
              {sitting.bites.length > 0 ? (
                <Btn kind="plain" label="Stop here" onClick={toEnd} />
              ) : (
                bitesNote(sitting.bitesLeft)
              )}
              {eatIt}
            </Bar>
          )}
        </>
      );
    } else if (screen.kind === 'stage' && sitting !== null) {
      pageClass = `page page--stage page--${screen.phase}`;
      const index = screen.index;
      const row = [...linesOf(playFlush(s))]
        .reverse()
        .find(
          (l) =>
            l.kind === 'eat' &&
            l.species === screen.species &&
            s.viewer.kind === 'player' &&
            l.who.uid === s.viewer.uid
        );
      const biteIndex = Math.max(
        0,
        sitting.bites.findIndex((b) => b.species === screen.species)
      );
      const epitaph = epitaphFor({
        key:
          row === undefined
            ? `${s.today.day}:${sitting.flush}:sp${screen.species}`
            : `${s.today.day}:${s.practice === null ? '' : 'p'}${playFlush(s).flush}:${row.seq}`,
        who: viewerName === 'a guest' ? 'A guest' : viewerName,
        species: screen.species,
        biteIndex,
      });
      const bitesLeft = sitting.bitesLeft;
      const aside = screen.cracked ? (
        <p className="stage-note stage-note--cracked">
          That tasting cracked the flush. Its rule goes in the field guide.
        </p>
      ) : null;
      body = (
        <>
          {head(s)}
          <Stage
            phase={screen.phase}
            figures={figures}
            index={index}
            pay={screen.pay}
            chewStep={chewStep}
            quick={reducedMotion()}
            banked={sitting.banked}
            bitesLeft={bitesLeft}
            ruledOut={screen.ruledOut}
            forfeit={screen.forfeit}
            survival={survivalLineFor(`${s.today.day}:${screen.species}`)}
            epitaph={epitaph}
            weekday={s.today.weekday}
            aside={aside}
            onPick={(i) => toPlate(i)}
          />
          {theLog({
            newSeq: screen.phase === 'chew' ? null : (row?.seq ?? null),
          })}
          <Bar>
            {screen.phase === 'chew' ? (
              <p className="bar-note">No going back now.</p>
            ) : screen.phase === 'lived' ? (
              <>
                <Btn kind="plain" label="Stop here" onClick={toEnd} />
                {bitesLeft > 0 ? bitesNote(bitesLeft) : null}
                {bitesLeft > 0 ? (
                  <Btn
                    kind="primary"
                    label="Eat another"
                    primary
                    onClick={() => toPlate(null)}
                  />
                ) : (
                  <Btn
                    kind="primary"
                    label="See your day"
                    primary
                    onClick={toEnd}
                  />
                )}
              </>
            ) : (
              <>
                {callButton('Call it anyway')}
                <Btn
                  kind="primary"
                  label="See your day"
                  primary
                  onClick={toEnd}
                />
              </>
            )}
          </Bar>
        </>
      );
    } else if (screen.kind === 'call' && sitting !== null) {
      pageClass = 'page page--call';
      const clerk = clerkFor(s, ui.guess, ui.refusal);
      const cited =
        clerk.kind === 'refuted' || clerk.kind === 'struck'
          ? clerk.by.seq
          : null;
      body = (
        <>
          {head(s)}
          <CallForm
            tier={s.flush.tier}
            guess={ui.guess}
            clerk={clerk}
            struck={struckCalls(s)}
            viewerName={viewerName}
            dead={sitting.dead}
            onBlank={blank}
          />
          {theLog({ cited })}
          <CallWords
            tier={s.flush.tier}
            guess={ui.guess}
            callTrait={ui.callTrait}
            onTrait={trait}
            onWord={word}
          />
          <Bar>
            <Btn kind="plain" label="Not yet" onClick={callBack} />
            <PencilNote>one call a day</PencilNote>
            <Btn
              kind="primary"
              label="Sign and call it"
              wanted={wantedFor(clerk, s.flush.tier)}
              onClick={() => void commit()}
            />
          </Bar>
        </>
      );
    } else if (screen.kind === 'end' && sitting !== null) {
      pageClass = 'page page--end';
      const account = accountOf(s);
      body = (
        <>
          {head(s)}
          {account === null ? null : (
            <EndCard
              account={account}
              figures={figures}
              viewerName={viewerName}
              // One scope per tally, the same as the Log under it: the open
              // flush for a player, the practice flush for a guest.
              tally={tallyOf(playFlush(s))}
              share={ui.share}
              onShare={share}
              onLifeList={openLifeList}
              onPrivacy={openPrivacy}
              onLogIn={askToLogIn}
              notice={ui.notice}
            />
          )}
          {theLog()}
          <Bar>
            {account !== null &&
            account.canCall &&
            !guest &&
            sitting.bites.length > 0 ? (
              // The call is still there to make: the bar's quiet action.
              <Btn kind="plain" label="Call it" onClick={openCall} />
            ) : (
              <Btn
                kind="plain"
                label="Field Guide"
                onClick={() => openGuide(0, [])}
              />
            )}
            <PencilNote>{patchShort(s.today.no + 1)} opens tomorrow</PencilNote>
            <Btn
              kind="primary"
              label="Read the theories"
              primary
              onClick={readTheories}
            />
          </Bar>
        </>
      );
    } else if (screen.kind === 'cracked') {
      pageClass = 'page page--cracked';
      const page = screen.page;
      const seed = figureSeed(page);
      const next =
        s.flush.flush > page.flush
          ? {
              flush: s.flush.flush,
              form: nextForm(s.flush.tier),
              sprouts: (
                sitting?.hand ??
                s.flush.seeds.flatMap((l) =>
                  l.kind === 'eat' ? [l.species] : []
                )
              ).slice(0, 3),
            }
          : null;
      body = (
        <>
          <RunningHead
            title={`The Field Guide of ${subName()}`}
            patchText={`${patchName(s.today.no)}, ${ordinal(page.flush)} flush`}
            date={null}
            guide
            {...sound}
          />
          <CrackedPage
            page={page}
            figures={guideFigures(page.rule, seed, capLook)}
            next={next}
          />
          <Bar>
            <Btn
              kind="plain"
              label="Field Guide"
              onClick={() => openGuide(0, [])}
            />
            <Btn
              kind="primary"
              label={
                next === null
                  ? 'Back to the patch'
                  : `Forage the ${ordinal(next.flush)} flush`
              }
              primary
              onClick={() => void forageNext(page)}
            />
          </Bar>
        </>
      );
    } else if (screen.kind === 'past') {
      pageClass = 'page page--list';
      body = (
        <>
          {head(s)}
          <PastDay no={screen.day} guide={screen.guide} />
          <Bar>
            <Btn
              kind="primary"
              label="Forage today’s patch"
              primary
              onClick={() => void forageToday()}
            />
          </Bar>
        </>
      );
    } else if (screen.kind === 'lifelist') {
      pageClass = 'page page--list';
      const rows = screen.rows;
      body = (
        <>
          {head(s)}
          <LifeList
            rows={rows}
            forget={screen.forget}
            onAsk={() => forgetLine({ kind: 'asking' })}
            onForget={() => void forgetName()}
            onLeave={() => forgetLine({ kind: 'link' })}
            onPrivacy={openPrivacy}
          />
          {theLog()}
          <Bar>
            <Btn kind="plain" label="Back" primary onClick={goBack} />
            {rows === null ? null : (
              <PencilNote>
                {count(rows.length)} {plural(rows.length, 'species', 'species')}{' '}
                so far
              </PencilNote>
            )}
          </Bar>
        </>
      );
    } else if (screen.kind === 'privacy') {
      pageClass = 'page page--list page--note';
      body = (
        <>
          {head(s)}
          <PrivacyNote />
          <Bar>
            <Btn kind="plain" label="Back" primary onClick={privacyBack} />
          </Bar>
        </>
      );
    } else if (screen.kind === 'guide') {
      pageClass = 'page page--list';
      const g = screen;
      body = (
        <>
          {head(s)}
          <FieldGuideList
            sub={subName()}
            lines={g.lines}
            loading={g.loading}
            next={g.next}
          />
          {theLog()}
          <Bar>
            <Btn kind="plain" label="Back" primary onClick={goBack} />
            {g.before.length > 0 ? (
              <Btn
                kind="plain"
                label="Later pages"
                onClick={() =>
                  void loadGuide(
                    g.before[g.before.length - 1] ?? 0,
                    g.before.slice(0, -1)
                  )
                }
              />
            ) : null}
            <Btn
              kind="primary"
              label="Earlier pages"
              wanted={
                g.next === null
                  ? g.loading
                    ? 'Turning'
                    : 'No earlier pages'
                  : null
              }
              onClick={() => {
                if (g.next !== null)
                  void loadGuide(g.next, [...g.before, g.offset]);
              }}
            />
          </Bar>
        </>
      );
    } else {
      // A sitting screen whose sitting is gone: the effect above is already
      // starting today afresh. One line of print meanwhile.
      body = (
        <>
          {head(s)}
          <LoadingLine line="Laying out your hand." />
        </>
      );
    }
  }

  return (
    <div
      id="app"
      ref={root}
      data-fresh={ui.fresh ?? ''}
      data-screen={screen.kind}
    >
      <Sorts />
      <main className={pageClass}>{body}</main>
    </div>
  );
};

/** Where the share line stands after the server's answer. */
const shareLineFor = (
  verdict: Exclude<ShareOutcome['verdict'], 'login-required' | 'stale'>
): ShareLine => {
  switch (verdict) {
    case 'ok':
    case 'already-shared':
      return 'shared';
    case 'in-flight':
    case 'no-thread':
    case 'not-as-you':
    case 'off':
      return verdict;
    case 'nothing-to-share':
      return 'ready';
  }
};

const subName = (): string => {
  const name = subredditName();
  return name === null ? 'this subreddit' : `r/${name}`;
};

const container = document.getElementById('root');
if (container !== null) {
  createRoot(container).render(
    <StrictMode>
      <Game />
    </StrictMode>
  );
}

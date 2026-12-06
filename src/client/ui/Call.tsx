// Call it: a printed Form of Assertion with one or two blanks, filled in by
// hand from a table of words just above the bar. The clerk's line under the
// blanks says what the Log thinks of the guess, and every refusal (the
// server's too) is told there, never in a toast.

import type { Literal, Tier } from '../../shared/rules.ts';
import { chipLabel, ruleJoiner, traitChips } from '../../shared/rules.ts';
import { TRAITS } from '../../shared/species.ts';
import type { TraitKey } from '../../shared/species.ts';
import type { Clerk, Closed, Guess, Slot } from '../view/model.ts';
import { Count, count, nameOf } from '../words.ts';
import { fateMark } from './helpers.ts';
import { Mark, PenRing, Specimen } from './marks.tsx';

const sameLiteral = (x: Literal, y: Literal): boolean =>
  x.trait === y.trait && x.value === y.value && x.has === y.has;

const said = (guess: Guess, tier: Tier): string => {
  const parts = [guess.a, guess.b].filter((x): x is Literal => x !== null);
  const words = parts.map(chipLabel);
  return tier === 1 || words.length < 2
    ? `one that ${words[0] ?? ''}`
    : `one that ${words[0] ?? ''} ${ruleJoiner(tier)} ${words[1] ?? ''}`;
};

const DECLINED = 'Declined, at no charge: change a blank.';

const CLOSED_WORDS: Record<Closed, string> = {
  self: 'Your own tasting cracked it, so it takes no calls.',
  mid: 'It was cracked while you were chewing, so it takes no calls today.',
  since:
    'It has been cracked since you sat down to it, so it takes no calls today.',
  closing: 'It has just been cracked, so it takes no calls.',
};

const ClerkLine = ({
  clerk,
  guess,
  tier,
}: {
  clerk: Clerk;
  guess: Guess;
  tier: Tier;
}) => {
  switch (clerk.kind) {
    case 'login':
      return (
        <p className="verdict" role="status">
          <span>
            <span className="verdict-head">Log in to call it.</span> A call goes
            in the Log under your name.
          </span>
        </p>
      );
    case 'eat-first':
      return (
        <p className="verdict verdict--refused" role="status">
          <span>
            <span className="verdict-head">Eat something first.</span> The form
            is only taken from a forager who has eaten today.
          </span>
        </p>
      );
    case 'cracked':
      return (
        <p className="verdict verdict--refused" role="status">
          <span>
            <span className="verdict-head">The flush is closed.</span>{' '}
            {CLOSED_WORDS[clerk.how]}
          </span>
        </p>
      );
    case 'called':
      return (
        <p className="verdict" role="status">
          <span>
            <span className="verdict-head">Called already.</span> One to a
            forager, per day.
          </span>
        </p>
      );
    case 'incomplete':
      return (
        <p className="verdict">
          <span>
            <span className="verdict-head">
              {clerk.blanks === 1 && tier !== 1
                ? 'One more condition is wanted.'
                : tier === 1
                  ? 'One condition is wanted.'
                  : 'Two conditions are wanted.'}
            </span>{' '}
            Fill {tier === 1 ? 'the blank' : 'both blanks'} from the words
            below. {Count(clerk.standing)} theories still stand.
          </span>
        </p>
      );
    case 'struck':
      return (
        <p className="verdict verdict--refused" role="status">
          <span>
            <span className="verdict-head">The Log says no.</span>{' '}
            {nameOf(clerk.by.who)} has already been wrong about that (line{' '}
            {count(clerk.line)}).{' '}
            <span className="verdict-terms">{DECLINED}</span>
          </span>
        </p>
      );
    case 'refuted': {
      const by = clerk.by;
      if (by.kind !== 'eat') return null;
      return (
        <p className="verdict verdict--refused" role="status">
          <span className="verdict-thumb">
            <Specimen id={by.species} size="thumb" />
            <Mark kind={fateMark(by.fate)} />
          </span>
          <span>
            <span className="verdict-head">The Log says no.</span>{' '}
            {by.fate === 'lived'
              ? `${nameOf(by.who)} ate ${said(guess, tier)}, and lived`
              : `${nameOf(by.who)} died of one this would call wholesome`}{' '}
            (line {count(clerk.line)}).{' '}
            <span className="verdict-terms">{DECLINED}</span>
          </span>
        </p>
      );
    }
    case 'barred':
      return (
        <p className="verdict verdict--refused" role="status">
          <span>
            <span className="verdict-head">The field guide says no.</span> An
            earlier flush today had that rule, and this one cannot.{' '}
            <span className="verdict-terms">{DECLINED}</span>
          </span>
        </p>
      );
    case 'not-a-theory':
      return (
        <p className="verdict verdict--refused" role="status">
          <span>
            <span className="verdict-head">No such theory.</span> No flush of
            this form could hide that rule.{' '}
            <span className="verdict-terms">{DECLINED}</span>
          </span>
        </p>
      );
    case 'open':
      return (
        <p className="verdict verdict--open" role="status">
          <span>
            <span className="verdict-head">The Log has no objection.</span>{' '}
            {Count(clerk.standing)} theories stand, so right pays{' '}
            {count(clerk.pay)}.{' '}
            {clerk.banked > 1
              ? `Wrong forfeits ${count(clerk.lost)} of your ${count(clerk.banked)} points and goes in the Log, struck through.`
              : 'Wrong goes in the Log, struck through.'}{' '}
            Either way your sitting ends.
          </span>
        </p>
      );
  }
};

export const CallForm = ({
  tier,
  guess,
  clerk,
  struck,
  viewerName,
  dead,
  onBlank,
}: {
  tier: Tier;
  guess: Guess;
  clerk: Clerk;
  struck: { sentence: string; who: string; line: number }[];
  viewerName: string;
  dead: boolean;
  onBlank: (slot: Slot) => void;
}) => {
  const blank = (slot: Slot) => {
    const lit = guess[slot];
    const ordinal = slot === 'a' ? 'First' : 'Second';
    return (
      <button
        type="button"
        className={`blank${guess.active === slot ? ' is-active' : ''}${lit === null ? ' is-empty' : ''}`}
        aria-pressed={guess.active === slot}
        data-focus={guess.active === slot ? 'blank' : undefined}
        aria-label={`${tier === 1 ? 'The' : ordinal} blank: ${lit === null ? 'empty' : chipLabel(lit)}`}
        onClick={() => onBlank(slot)}
      >
        {lit === null ? ' ' : chipLabel(lit)}
      </button>
    );
  };
  return (
    <section className="call" aria-labelledby="call-title">
      <header className="call-head">
        <h2
          className="call-title"
          id="call-title"
          tabIndex={-1}
          data-focus="heading"
        >
          Form of Assertion
        </h2>
        <p className="call-terms">
          One to a forager, per day.{dead ? ' The deceased may apply.' : ''}
        </p>
      </header>
      <p className="call-preamble">
        I, <span className="signed">{viewerName}</span>, hereby assert that it
        is
      </p>
      <p className="sentence">
        <span className="sentence-print">deadly if it</span> {blank('a')}
        {tier === 1 ? null : (
          <>
            <span className="sentence-print joiner">{ruleJoiner(tier)}</span>{' '}
            {blank('b')}
          </>
        )}
      </p>
      <ClerkLine clerk={clerk} guess={guess} tier={tier} />
      {struck.length === 0 ? null : (
        <p className="call-struck">
          Struck out already:{' '}
          {struck.map((s, i) => (
            <span key={i}>
              <s className="struck">{s.sentence}</s>{' '}
              <span className="call-struck-who">
                {s.who}, line {count(s.line)}.
              </span>{' '}
            </span>
          ))}
        </p>
      )}
    </section>
  );
};

export const CallWords = ({
  tier,
  guess,
  callTrait,
  onTrait,
  onWord,
}: {
  tier: Tier;
  guess: Guess;
  callTrait: TraitKey;
  onTrait: (trait: TraitKey) => void;
  onWord: (literal: Literal) => void;
}) => {
  const active = guess[guess.active];
  const other = tier === 1 ? null : guess[guess.active === 'a' ? 'b' : 'a'];
  const which =
    tier === 1 ? 'the' : guess.active === 'a' ? 'the first' : 'the second';
  const open = TRAITS.find((t) => t.key === callTrait);
  return (
    <section className="words" aria-label={`Words for ${which} blank`}>
      <p className="words-for">For {which} blank, a word about its</p>
      <div className="words-traits" role="group" aria-label="Trait">
        {TRAITS.map((t) => {
          const taken = other !== null && other.trait === t.key;
          const isOpen = callTrait === t.key;
          return (
            <button
              type="button"
              key={t.key}
              className={`words-trait${taken ? ' is-taken' : ''}`}
              aria-pressed={isOpen}
              disabled={taken}
              aria-label={
                taken ? `${t.label}: used in the other blank` : undefined
              }
              onClick={() => onTrait(t.key)}
            >
              <span className="words-trait-word">
                {t.label}
                {isOpen ? <PenRing /> : null}
              </span>
            </button>
          );
        })}
      </div>
      <div className="words-values" role="group" aria-label={open?.label ?? ''}>
        {traitChips(callTrait).map((chip, i) => {
          const on = active !== null && sameLiteral(active, chip.literal);
          return (
            <button
              type="button"
              key={i}
              className="word"
              aria-pressed={on}
              onClick={() => onWord(chip.literal)}
            >
              <span className="word-text">
                {chip.label}
                {on ? <PenRing /> : null}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

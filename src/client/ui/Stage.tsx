// The stage: the plate re-set for chewing, living and dying. The figure in
// the mouth is the principal figure; the other four stand beside it, smaller,
// with their numbers. The top right corner is where the reader's hand writes
// what happened.

import type { ReactNode } from 'react';
import { describeSpecies } from '../../shared/species.ts';
import type { Figure } from '../view/model.ts';
import {
  Count,
  articleFor,
  cap,
  count,
  plural,
  restOfName,
  shortName,
} from '../words.ts';
import { fateMark } from './helpers.ts';
import { DrawnTick, Mark, Specimen } from './marks.tsx';

export type StagePhase = 'chew' | 'lived' | 'died';

const Crumbs = () => (
  <svg
    className="crumbs"
    viewBox="0 0 100 40"
    aria-hidden="true"
    focusable="false"
  >
    <path d="M12 9l3 5M30 20l-2 5M49 5l1 6M66 22l3 4M41 30l-3 3M82 10l-1 5M58 34l2 3" />
  </svg>
);

const RestFig = ({
  f,
  canPick,
  onPick,
}: {
  f: Figure;
  canPick: boolean;
  onPick: (index: number) => void;
}) => {
  const spoken =
    f.bite === null
      ? `Figure ${f.index + 1}: ${describeSpecies(f.species)}. Pays ${f.dots} of 5.`
      : `Figure ${f.index + 1}: ${describeSpecies(f.species)}. You ate it and ${f.bite.fate}.`;
  const can = canPick && f.bite === null;
  return (
    <button
      type="button"
      className={`rest-fig${f.bite === null ? '' : ` is-eaten is-${f.bite.fate}`}`}
      aria-label={spoken}
      disabled={!can}
      onClick={() => onPick(f.index)}
    >
      <span className="rest-art">
        <Specimen
          id={f.species}
          size="fig"
          bitten={f.bite !== null}
          className={f.bite === null ? '' : 'bite-3'}
        />
        {f.bite === null ? null : <Mark kind={fateMark(f.bite.fate)} />}
      </span>
      <span className="rest-no">Fig. {f.index + 1}.</span>
    </button>
  );
};

export const Stage = ({
  phase,
  figures,
  index,
  pay,
  chewStep,
  quick,
  banked,
  bitesLeft,
  ruledOut,
  forfeit,
  survival,
  epitaph,
  weekday,
  aside,
  onPick,
}: {
  phase: StagePhase;
  figures: Figure[];
  /** The figure in the mouth. */
  index: number;
  /** What it pays (the dots it showed), or banked on survival. */
  pay: number;
  /** Bites taken out of it so far during the chew, 0 to 3. */
  chewStep: number;
  /** Reduced motion: the chew is a moment, not two seconds. */
  quick: boolean;
  banked: number;
  bitesLeft: number;
  ruledOut: number | null;
  forfeit: number;
  survival: string;
  epitaph: string;
  weekday: string;
  /** A line under the verdict (the flush cracked, a retry). */
  aside: ReactNode;
  onPick: (index: number) => void;
}) => {
  const principal = figures[index];
  if (principal === undefined) return null;
  const { species } = principal;
  const step = phase === 'chew' ? chewStep : 3;
  const ruled =
    ruledOut === null
      ? ''
      : `${ruledOut === 0 ? 'no' : count(ruledOut)} ${plural(ruledOut, 'theory', 'theories')}`;

  let hand: ReactNode;
  let below: ReactNode = null;
  if (phase === 'chew') {
    hand = (
      <>
        <p className="stage-word">
          Chewing
          <span className="chew-dots" aria-hidden="true">
            <i>.</i>
            <i>.</i>
            <i>.</i>
          </span>
        </p>
        <p className="stage-aside">
          It pays {count(pay)} if you are still here in{' '}
          {quick ? 'a moment' : 'two seconds'}.
        </p>
      </>
    );
  } else if (phase === 'lived') {
    hand = (
      <>
        <p className="stage-result">
          <DrawnTick />
          <span className="stage-points">
            <span aria-hidden="true">+{pay}</span>
            <span className="sr">
              {count(pay)} {plural(pay, 'point', 'points')}
            </span>
          </span>
        </p>
        <p className="stage-fate">You lived.</p>
      </>
    );
    below = (
      <div className="stage-text">
        <p className="stage-line">{survival}</p>
        <p className="stage-note">
          {Count(banked)} banked today.
          {ruledOut === null ? '' : ` Your tasting ruled out ${ruled}.`}
          {bitesLeft > 0 ? '' : ' That was your last bite of the day.'}
        </p>
        {aside}
      </div>
    );
  } else {
    hand = (
      <>
        <p className="stage-fate stage-fate--died">You died.</p>
        <p className="stage-forfeit">
          <span aria-hidden="true">
            {forfeit > 0 ? (
              <>
                <s className="struck">{forfeit}</s>{' '}
              </>
            ) : null}
            0 <span className="stage-forfeit-word">points today</span>
          </span>
          <span className="sr">
            Points today: {forfeit > 0 ? `${forfeit}, struck out. ` : ''}none.
          </span>
        </p>
      </>
    );
    const name = shortName(species);
    below = (
      <>
        <aside className="erratum">
          <h2 className="erratum-head">Erratum</h2>
          <p className="erratum-fix">
            Fig. {index + 1}, for <i>probably edible</i> read{' '}
            <i className="deadly">deadly</i>.
          </p>
          <p className="epitaph">{epitaph}</p>
          <p className="erratum-small">
            <span className="erratum-of">
              Of {articleFor(name)} {name}
              {weekday === '' ? '' : `, this ${weekday}`}.{' '}
            </span>
            {ruledOut === null
              ? 'The patch is obliged.'
              : `Your death ruled out ${ruled}. The patch is obliged.`}
          </p>
        </aside>
        {aside}
      </>
    );
  }

  return (
    <section
      className={`stage stage--${phase}`}
      aria-label="What you ate"
      tabIndex={-1}
      data-focus="heading"
    >
      <div className="stage-frame">
        <div className="stage-fig">
          <Specimen
            id={species}
            size="large"
            bitten
            className={step > 0 ? `bite-${step}` : ''}
          />
          <Crumbs />
          {phase === 'died' ? (
            <Mark kind="stamp" className="stage-mark mark--worn" />
          ) : null}
        </div>
        <div className="stage-hand" role="status">
          {hand}
        </div>
        <div className="stage-rest" aria-label="The rest of your hand">
          {figures
            .filter((f) => f.index !== index)
            .map((f) => (
              <RestFig
                key={f.index}
                f={f}
                canPick={phase === 'lived' && bitesLeft > 0}
                onPick={onPick}
              />
            ))}
        </div>
        <p className="stage-caption">
          <span className="fig-ref">Fig. {index + 1}.</span>{' '}
          {cap(shortName(species))}
          <span className="stage-caption-rest">{restOfName(species)}</span>.
        </p>
      </div>
      {below}
    </section>
  );
};

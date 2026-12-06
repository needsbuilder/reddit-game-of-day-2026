// The plate (the hand of five) and its explanation: the key, the margin
// note, or the chosen figure's tag in words and what the Log says of every
// mushroom that shares each of its six traits. The table is also the Log's
// filter.

import type { TraitStat } from '../../shared/log.ts';
import type { Figure, Filter } from '../view/model.ts';
import { Count, cap, count, plural, restOfName, shortName } from '../words.ts';
import { describeSpecies } from '../../shared/species.ts';
import { fateMark } from './helpers.ts';
import {
  Mark,
  PayDots,
  PayTag,
  PenArrow,
  PenRing,
  Specimen,
} from './marks.tsx';

const spokenFigure = (f: Figure): string =>
  f.bite === null
    ? `Figure ${f.index + 1}: ${describeSpecies(f.species)}. Pays ${f.dots} of 5.`
    : `Figure ${f.index + 1}: ${describeSpecies(f.species)}. You ate it and ${f.bite.fate}.`;

const FigureButton = ({
  f,
  sel,
  onSelect,
}: {
  f: Figure;
  sel: number | null;
  onSelect: (index: number) => void;
}) => {
  const selected = sel === f.index && f.bite === null;
  const cls = ['fig'];
  if (selected) cls.push('is-selected');
  if (sel !== null && !selected) cls.push('is-aside');
  if (f.bite !== null) cls.push('is-eaten', `is-${f.bite.fate}`);
  return (
    <button
      type="button"
      className={cls.join(' ')}
      aria-pressed={selected}
      aria-label={spokenFigure(f)}
      disabled={f.bite !== null}
      onClick={() => onSelect(f.index)}
    >
      <span className="fig-art">
        <Specimen
          id={f.species}
          size="fig"
          bitten={f.bite !== null}
          className={f.bite === null ? '' : 'bite-3'}
        />
        {f.bite === null ? null : <Mark kind={fateMark(f.bite.fate)} />}
      </span>
      {f.bite === null ? (
        <PayTag n={f.dots} index={f.index} />
      ) : (
        <span className="fig-result">
          {f.bite.fate === 'died' ? 'died' : `+${f.bite.pay}`}
        </span>
      )}
      <span className="fig-no">
        Fig. {f.index + 1}.{selected ? <PenRing /> : null}
      </span>
    </button>
  );
};

export const Plate = ({
  figures,
  sel,
  caption,
  note,
  onSelect,
}: {
  figures: Figure[];
  sel: number | null;
  caption: string;
  /** A second line under the caption (a guest's practice plate, say). */
  note: string | null;
  onSelect: (index: number) => void;
}) => (
  <section
    className="plate"
    aria-label="Your hand of five"
    tabIndex={-1}
    data-focus="heading"
  >
    <div className="plate-frame">
      <div className="plate-figs">
        {figures.map((f) => (
          <FigureButton key={f.index} f={f} sel={sel} onSelect={onSelect} />
        ))}
      </div>
    </div>
    <p className="plate-caption">
      {caption}
      {note === null ? null : (
        <>
          {' '}
          <span className="plate-note">{note}</span>
        </>
      )}
    </p>
  </section>
);

const PlateKey = () => (
  <ul className="key" aria-label="Explanation of the plate">
    <li>
      <PayDots n={4} /> The dots on a tag are what it pays if you live. The less
      the Log knows of its like, the more.
    </li>
    <li className="key-more">
      Three bites a day at most. Die, and the day’s points go with you.
    </li>
    <li className="key-more key-most">Call it, once a day: name the rule.</li>
  </ul>
);

const statSpoken = (s: TraitStat): string =>
  s.eaten === 0 ? 'none eaten' : `${s.eaten} eaten, ${s.dead} dead`;

const StatWords = ({ s }: { s: TraitStat }) =>
  s.eaten === 0 ? (
    <>none eaten</>
  ) : (
    <>
      {count(s.eaten)} eaten,{' '}
      {s.dead > 0 ? (
        <span className="deadly">{count(s.dead)} dead</span>
      ) : (
        'none dead'
      )}
    </>
  );

export const Explain = ({
  figure,
  firstVisit,
  eaten,
  banked,
  bitesLeft,
  stats,
  filter,
  onSift,
  ruleNow,
  notice,
}: {
  /** The chosen figure, if one is chosen and not yet eaten. */
  figure: Figure | null;
  firstVisit: boolean;
  eaten: number;
  banked: number;
  bitesLeft: number;
  stats: TraitStat[];
  filter: Filter | null;
  onSift: (filter: Filter) => void;
  /**
   * The rule of the sitting's flush, once cracked under the player: the
   * Log of the old flush is closed, and the field guide says what is what.
   * `mine` when the player's own tasting cracked it.
   */
  ruleNow: {
    sentence: string;
    deadly: (species: number) => boolean;
    mine: boolean;
  } | null;
  /** A line of print about what just happened (an eat that was refused). */
  notice: string | null;
}) => {
  if (figure === null) {
    return (
      <section className="explain explain--empty" aria-live="polite">
        {notice !== null ? (
          <p className="explain-idle explain-notice">{notice}</p>
        ) : firstVisit ? (
          <p className="margin-note">
            <PenArrow />
            Tap a mushroom. See what happened to others like it.
          </p>
        ) : eaten > 0 ? (
          <p className="explain-idle">
            {Count(banked)} banked.{' '}
            {bitesLeft > 0
              ? `${Count(bitesLeft)} ${plural(bitesLeft, 'bite', 'bites')} left: choose another, or stop.`
              : 'No bites left today.'}
          </p>
        ) : null}
        {ruleNow !== null ? (
          <p className="explain-rule">
            {ruleNow.mine
              ? 'Your tasting cracked the flush you sat down to.'
              : 'The flush you sat down to was cracked while you were chewing.'}{' '}
            The field guide now reads: <i>{ruleNow.sentence}</i>
          </p>
        ) : eaten > 0 ? null : (
          <PlateKey />
        )}
      </section>
    );
  }
  const { species, dots } = figure;
  return (
    <section
      className={`explain${filter === null ? '' : ' is-sifted'}`}
      aria-live="polite"
    >
      <p className="explain-tag">
        <span className="fig-ref">Fig. {figure.index + 1}.</span>{' '}
        {cap(shortName(species))}
        <span className="explain-rest">{restOfName(species)}</span>.{' '}
        <span className="explain-pay">
          <PayDots n={dots} /> pays {count(dots)}
          <span className="explain-rest"> if you live</span>
        </span>
      </p>
      {ruleNow !== null ? (
        <p className="explain-rule">
          By the rule of the cracked flush it is{' '}
          {ruleNow.deadly(species) ? (
            <span className="deadly">deadly</span>
          ) : (
            'wholesome'
          )}
          . <i>{ruleNow.sentence}</i>
        </p>
      ) : (
        <div
          className="stats"
          role="group"
          aria-label="What the Log says of others like it"
        >
          {stats.map((s) => {
            const on =
              filter !== null &&
              filter.trait === s.trait &&
              filter.value === s.value;
            return (
              <button
                type="button"
                key={s.trait}
                className="stat"
                aria-pressed={on}
                aria-label={`${s.label}: ${statSpoken(s)}. Show only these in the Log.`}
                onClick={() => onSift({ trait: s.trait, value: s.value })}
              >
                <span className="stat-label">
                  {s.label}
                  {on ? <PenRing /> : null}
                </span>
                <span className="stat-marks" aria-hidden="true">
                  {Array.from({ length: s.eaten - s.dead }, (_, i) => (
                    <Mark key={`t${i}`} kind="tick" />
                  ))}
                  {Array.from({ length: s.dead }, (_, i) => (
                    <Mark key={`s${i}`} kind="stamp" />
                  ))}
                </span>
                <span className="stat-count">
                  <StatWords s={s} />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};

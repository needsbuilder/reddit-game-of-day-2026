// The screens around the sitting, in the same hands: the field-guide page of
// a cracked flush, loading, retry, a past day, the life list and the
// subreddit's Field Guide.

import type { ReactNode } from 'react';
import type {
  DayGuide,
  GuideLine,
  LifeListRow,
  Page,
} from '../../shared/api.ts';
import { capLook } from '../art/gen.ts';
import type { GuideFigure } from '../view/model.ts';
import { figureSeed, guideFigures } from '../view/model.ts';
import {
  cap,
  plural,
  count,
  dateWords,
  nameOf,
  ordinal,
  patchName,
  shortName,
} from '../words.ts';
import { fateMark, sproutVars, varsRef } from './helpers.ts';
import { Mark, Specimen } from './marks.tsx';

/** The heading a screen change moves focus to. */
export const FocusHeading = ({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) => (
  <h2 className={className} tabIndex={-1} data-focus="heading">
    {children}
  </h2>
);

const Honours = ({ page }: { page: Page }) => {
  const { canary, calledIt } = page.honours;
  return (
    <dl className="honours">
      <div className="honour">
        <dt>The Canary</dt>
        <dd>
          {canary === null ? (
            'Nobody died usefully.'
          ) : (
            <>
              <span className="signed">
                {canary.who === null ? 'a forager' : nameOf(canary.who)}
              </span>
              , whose death ruled out {count(canary.eliminated)}{' '}
              {plural(canary.eliminated, 'theory', 'theories')}.
            </>
          )}
        </dd>
      </div>
      <div className="honour">
        <dt>Called it</dt>
        <dd>
          {calledIt === null ? (
            'Nobody called it. The tastings did.'
          ) : (
            <>
              <span className="signed">
                {calledIt.who === null ? 'a forager' : nameOf(calledIt.who)}
              </span>
              , with {count(calledIt.standing)} theories still standing.
            </>
          )}
        </dd>
      </div>
    </dl>
  );
};

const Sprout = ({ id, i }: { id: number; i: number }) => (
  <span
    className={`sprout-fig sprout-fig--${i + 1}`}
    ref={varsRef(sproutVars(id, i))}
  >
    <Specimen id={id} size="fig" />
  </span>
);

export const CrackedPage = ({
  page,
  figures,
  next,
}: {
  page: Page;
  figures: GuideFigure[];
  /** The flush that has come up in its place. */
  next: { flush: number; form: string; sprouts: number[] } | null;
}) => (
  <section className="guide" aria-labelledby="guide-rule">
    <div className="guide-top">
      <p className="guide-over">
        The rule of the {ordinal(page.flush)} flush was this:
      </p>
      <h2
        className="guide-rule"
        id="guide-rule"
        tabIndex={-1}
        data-focus="heading"
      >
        {page.sentence}
      </h2>
      <p className="guide-record">
        Cracked in {count(page.tastings)} tastings,{' '}
        <span className="deadly">{count(page.dead)} dead</span>.
      </p>
    </div>
    <div className="guide-figs">
      {figures.map((x, i) => (
        <figure key={i} className={`guide-fig guide-fig--${x.fate}`}>
          <span className="guide-art">
            <Specimen id={x.species} size="large" />
            <Mark
              kind={fateMark(x.fate)}
              className={x.fate === 'died' ? 'mark--worn' : ''}
            />
          </span>
          <figcaption>
            <span className="fig-ref">Fig. {'AB'[i]}.</span> {x.caption}{' '}
            <span className={`fate-word fate-word--${x.fate}`}>
              {x.fate === 'died' ? 'deadly' : 'wholesome'}
            </span>
          </figcaption>
        </figure>
      ))}
    </div>
    <Honours page={page} />
    {next === null ? null : (
      <div className="sprout">
        <div className="sprout-ground" aria-hidden="true">
          {next.sprouts.slice(0, 3).map((id, i) => (
            <Sprout key={i} id={id} i={i} />
          ))}
        </div>
        <p className="sprout-words">
          <span className="sprout-lead">
            A {ordinal(next.flush)} flush has come up.
          </span>{' '}
          {next.form}
        </p>
      </div>
    )}
  </section>
);

export const LoadingLine = ({ line }: { line: string }) => (
  <section className="notice" aria-live="polite">
    <p className="notice-line">{line}</p>
  </section>
);

export const RetryNotice = ({ line }: { line: string }) => (
  <section className="notice" aria-live="assertive">
    <FocusHeading className="notice-head">{line}</FocusHeading>
    <p className="notice-aside">
      Nothing you did was lost. The patch keeps its own record.
    </p>
  </section>
);

/** Fig. A and Fig. B of a past page, small. */
const PastFigures = ({ page }: { page: Page }) => {
  const seed = figureSeed(page);
  return (
    <div className="past-figs" aria-hidden="true">
      {guideFigures(page.rule, seed, capLook).map((x, i) => (
        <figure key={i} className="past-fig">
          <span className="guide-art">
            <Specimen id={x.species} size="fig" />
            <Mark
              kind={fateMark(x.fate)}
              className={x.fate === 'died' ? 'mark--worn' : ''}
            />
          </span>
          <figcaption>
            <span className="fig-ref">Fig. {'AB'[i]}.</span> {x.caption}{' '}
            <span className={`fate-word fate-word--${x.fate}`}>
              {x.fate === 'died' ? 'deadly' : 'wholesome'}
            </span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
};

export const PastDay = ({
  no,
  guide,
}: {
  no: number;
  guide: DayGuide | null;
}) => (
  <section className="past" aria-labelledby="past-title">
    <FocusHeading className="past-title">
      {patchName(no)}, {guide === null ? '' : dateWords(guide.date)}
    </FocusHeading>
    {guide === null ? (
      <p className="notice-line">Turning back the pages.</p>
    ) : (
      <>
        {guide.pages.length === 0 && guide.unsolved === null ? (
          <p className="past-none">Nothing was cracked that day.</p>
        ) : null}
        {guide.pages.map((page) => (
          <article key={page.flush} className="past-page">
            <p className="guide-over">The {ordinal(page.flush)} flush:</p>
            <p className="past-rule">{page.sentence}</p>
            <p className="past-record">
              Cracked in {count(page.tastings)} tastings,{' '}
              <span className="deadly">{count(page.dead)} dead</span>.
            </p>
            <PastFigures page={page} />
            <Honours page={page} />
          </article>
        ))}
        {guide.unsolved === null ? null : (
          <article className="past-page">
            <p className="guide-over">
              The {ordinal(guide.unsolved.flush)} flush was never cracked. Its
              rule was:
            </p>
            <p className="past-rule">{guide.unsolved.sentence}</p>
          </article>
        )}
      </>
    )}
  </section>
);

export const LifeList = ({ rows }: { rows: LifeListRow[] | null }) => (
  <section className="list" aria-labelledby="list-title">
    <header className="list-head">
      <FocusHeading className="list-title">Your life list</FocusHeading>
      <p className="list-sub">
        {rows === null
          ? 'Turning the pages.'
          : rows.length === 0
            ? 'Nothing eaten yet.'
            : `${cap(count(rows.length))} ${rows.length === 1 ? 'species' : 'species'} eaten, the last time each.`}
      </p>
    </header>
    <ol className="list-rows">
      {(rows ?? []).map((row) => (
        <li key={row.species} className={`life life--${row.fate}`}>
          <span className="life-art">
            <Specimen id={row.species} size="thumb" />
            <Mark kind={fateMark(row.fate)} />
          </span>
          <span className="life-name">{cap(shortName(row.species))}</span>
          <span className="life-when">{dateWords(row.date)}</span>
          <span className="life-fate">
            {row.fate === 'died' ? 'died' : 'lived'}
          </span>
        </li>
      ))}
      {rows === null ? null : (
        <li className="list-end">More will be entered as you eat.</li>
      )}
    </ol>
  </section>
);

/** A Field Guide line's Fig. A and Fig. B, small: stamped and ticked. */
const GuidePair = ({ line }: { line: GuideLine }) => {
  const seed = figureSeed(line);
  return (
    <span className="gline-figs" aria-hidden="true">
      {guideFigures(line.rule, seed, capLook).map((x, i) => (
        <span key={i} className="gline-fig">
          <Specimen id={x.species} size="thumb" />
          <Mark kind={fateMark(x.fate)} />
        </span>
      ))}
    </span>
  );
};

export const FieldGuideList = ({
  sub,
  lines,
  loading,
  next,
}: {
  sub: string;
  lines: GuideLine[];
  loading: boolean;
  /** The offset of the next page, or null at the end. */
  next: number | null;
}) => (
  <section className="list" aria-labelledby="list-title">
    <header className="list-head">
      <FocusHeading className="list-title">
        The Field Guide of {sub}
      </FocusHeading>
      <p className="list-sub">
        {loading
          ? 'Turning the pages.'
          : lines.length === 0
            ? 'No flush has been cracked here yet.'
            : 'One line for every flush cracked, newest first.'}
      </p>
    </header>
    <ol className="list-rows">
      {lines.map((line) => (
        <li key={`${line.day}:${line.flush}`} className="gline">
          <span className="gline-when">
            {cap(dateWords(line.date))}, the {ordinal(line.flush)} flush
          </span>
          <span className="gline-rule">{line.sentence}</span>
          <span className="gline-record">
            Cracked in {count(line.tastings)} tastings,{' '}
            <span className="deadly">{count(line.dead)} dead</span>.
          </span>
          <GuidePair line={line} />
        </li>
      ))}
      {loading ? null : (
        <li className="list-end">
          {next === null
            ? 'More will be entered as flushes are cracked.'
            : 'Earlier pages follow.'}
        </li>
      )}
    </ol>
  </section>
);

// The screens around the sitting, in the same hands: the field-guide page of
// a cracked flush, loading, retry, a past day, the life list (with taking
// one's name out of the Log), the subreddit's Field Guide and the note on
// how a forager's name is used.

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

/**
 * Taking one's name out of the Log, from the life list: a plain link, then
 * one line asking, then what was done, in print.
 */
export type ForgetLine =
  | { kind: 'link' }
  | { kind: 'asking' }
  | { kind: 'taking' }
  | { kind: 'done'; forgot: number }
  | { kind: 'failed' };

const AFTER_FORGET =
  'Forage again and the Log carries your name from that sitting on.';

const ForgetWords = ({
  line,
  onAsk,
  onForget,
  onLeave,
  onPrivacy,
}: {
  line: ForgetLine;
  onAsk: () => void;
  onForget: () => void;
  onLeave: () => void;
  onPrivacy: () => void;
}) => {
  const privacy = (
    <button type="button" className="btn-text" onClick={onPrivacy}>
      How your name is used
    </button>
  );
  switch (line.kind) {
    case 'link':
      return (
        <p className="list-more">
          <button
            type="button"
            className="btn-text"
            data-focus="line"
            onClick={onAsk}
          >
            Take my name out of the Log
          </button>
          {privacy}
        </p>
      );
    case 'asking':
      return (
        <div className="list-ask" role="group" aria-labelledby="forget-ask">
          <p className="list-ask-line" id="forget-ask">
            Strike your name and face from every Log line and page the patch
            still keeps? Your numbers stay, under “a forager”.
          </p>
          <p className="list-more">
            <button
              type="button"
              className="btn-text"
              data-focus="line"
              onClick={onForget}
            >
              Strike it out
            </button>
            <button type="button" className="btn-text" onClick={onLeave}>
              Leave it
            </button>
          </p>
        </div>
      );
    case 'taking':
      return (
        <p className="list-told" role="status" tabIndex={-1} data-focus="line">
          Striking it out.
        </p>
      );
    case 'done':
      return (
        <>
          <p
            className="list-told"
            role="status"
            tabIndex={-1}
            data-focus="line"
          >
            {line.forgot === 0
              ? 'Done. Your name was in nothing the patch still keeps.'
              : `Done. Your name is struck from ${count(line.forgot)} ${plural(line.forgot, 'entry', 'entries')}; ${line.forgot === 1 ? 'it reads' : 'they read'} “a forager” now.`}{' '}
            {AFTER_FORGET}
          </p>
          <p className="list-more">{privacy}</p>
        </>
      );
    case 'failed':
      return (
        <p className="list-told" role="status">
          The patch could not be reached, so nothing was struck.{' '}
          <button
            type="button"
            className="btn-text"
            data-focus="line"
            onClick={onForget}
          >
            Try again
          </button>
        </p>
      );
  }
};

export const LifeList = ({
  rows,
  forget,
  onAsk,
  onForget,
  onLeave,
  onPrivacy,
}: {
  rows: LifeListRow[] | null;
  forget: ForgetLine;
  onAsk: () => void;
  onForget: () => void;
  onLeave: () => void;
  onPrivacy: () => void;
}) => (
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
    {rows === null ? null : (
      <ForgetWords
        line={forget}
        onAsk={onAsk}
        onForget={onForget}
        onLeave={onLeave}
        onPrivacy={onPrivacy}
      />
    )}
  </section>
);

/**
 * How a forager's name is used, in print: what is kept, where it shows, for
 * how long, how to take it out, and what never happens. PRIVACY.md at the
 * repository's root says the same for the app's listing.
 */
export const PrivacyNote = () => (
  <section className="list" aria-labelledby="list-title">
    <header className="list-head">
      <FocusHeading className="list-title">How your name is used</FocusHeading>
      <p className="list-sub">What the patch keeps of a forager, plainly.</p>
    </header>
    <div className="note">
      <p className="note-para">
        <span className="note-lead">What is kept.</span> When you forage, the
        game keeps your Reddit user id, your username, the address of your
        avatar, and your bites, calls and points.
      </p>
      <p className="note-para">
        <span className="note-lead">Where it shows.</span> Your name and avatar
        stand beside your entries in the Log, on today’s board and in the
        honours of the Field Guide, for anyone who opens the game here. The page
        is also sent your Reddit user id beside them, to tell foragers apart.
      </p>
      <p className="note-para">
        <span className="note-lead">For how long.</span> Thirty days from the
        last day you foraged. After that the Field Guide keeps the deed and
        drops the name.
      </p>
      <p className="note-para">
        <span className="note-lead">Taking it out.</span> “Take my name out of
        the Log”, under your life list, takes your name and face out of
        everything still kept, at once; your numbers stay, under “a forager”,
        and nobody else is sent your user id beside them. Deleting your Reddit
        account removes it all within thirty days.
      </p>
      <p className="note-para">
        <span className="note-lead">What never happens.</span> Nothing is sent
        anywhere outside Reddit. A guest’s practice plate stores nothing at all.
      </p>
      <p className="note-para">
        <span className="note-lead">What the Log holds.</span> No words a
        forager typed: names and avatars are Reddit’s own, and can be reported
        on Reddit; calls are made from the printed words. Share posts one reply
        in your name, and only when you tap it. It holds your result and nothing
        else: the patch number, how many you ate and whether you lived or died,
        whether you called the rule and whether you were right, your points and
        your streak. You can delete it on Reddit like any comment.
      </p>
    </div>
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

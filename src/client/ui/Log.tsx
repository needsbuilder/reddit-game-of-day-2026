// The Log: the register, newest first. The book prints the mushroom and the
// fate; the forager signs; the keeper pencils the line number and, under a
// death or a call, one remark.

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  Filter,
  LogRow,
  RowWho,
  Tally as TallyData,
} from '../view/model.ts';
import { matchesFilter } from '../view/model.ts';
import { traitSlot } from '../../shared/rules.ts';
import { count, tagJoin, tagWords } from '../words.ts';
import { fateMark, varsRef } from './helpers.ts';
import { Mark, PencilBox, Specimen, Tally } from './marks.tsx';

/** No two lines of handwriting sit exactly alike. */
const lean = (seq: number): Record<string, string> => ({
  '--lean': `${(((seq * 37) % 9) - 4) * 0.3}deg`,
  '--drop': `${((seq * 53) % 5) - 2}px`,
});

/**
 * A forager's avatar, where the state carries one, set after the signature
 * like a seal so every signature starts at the same place. Where there is
 * none (or it will not load) nothing is drawn: no placeholder.
 */
const Face = ({ url }: { url: string | null }) => {
  const [broken, setBroken] = useState(false);
  if (url === null || broken) return null;
  return (
    <img
      className="face"
      src={url}
      alt=""
      aria-hidden="true"
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  );
};

const WhoName = ({
  who,
  bioOpen,
  onBio,
}: {
  who: RowWho;
  bioOpen: boolean;
  onBio: (uid: string) => void;
}) => {
  if (who.oldTimer) {
    return (
      <button
        type="button"
        className="who who--old"
        aria-expanded={bioOpen}
        onClick={() => onBio(who.uid)}
      >
        <span className="who-name">{who.name}</span>{' '}
        <span className="who-rank">old-timer</span>
      </button>
    );
  }
  // One unit that never breaks: a long name loses its tail to the ellipsis,
  // and the face always follows it, on the same line.
  return (
    <span className="sig">
      {who.you ? <span className="who-you">you</span> : null}
      <span className="who who--signed">{who.name}</span>
      <Face url={who.avatar} />
    </span>
  );
};

/** A signed cell leans as handwriting does; an old-timer's printed name does not. */
const whoCell = (who: RowWho): string =>
  who.oldTimer ? 'obs-who' : 'obs-who obs-who--signed';

const Words = ({
  species,
  filter,
}: {
  species: number;
  filter: Filter | null;
}) => (
  <>
    {tagWords(species).map((w, i) => {
      const hit =
        filter !== null &&
        traitSlot(filter.trait) === w.slot &&
        matchesFilter(species, filter);
      return (
        <span key={i}>
          {hit ? <span className="hit">{w.word}</span> : w.word}
          {tagJoin(i)}
        </span>
      );
    })}
  </>
);

const Row = ({
  row,
  filter,
  cited,
  isNew,
  bioOpen,
  onBio,
}: {
  row: LogRow;
  filter: Filter | null;
  cited: boolean;
  /** The viewer's own row, just written: it is written in, left to right. */
  isNew: boolean;
  bioOpen: boolean;
  onBio: (uid: string) => void;
}) => {
  const cls = `obs${row.who.you ? ' obs--you' : ''}${cited ? ' is-cited' : ''}${isNew ? ' is-new' : ''}`;
  const no = <span className="obs-no">{row.line}.</span>;
  const remark =
    row.remark === null ? null : (
      <span className="obs-remark">{row.remark}</span>
    );
  if (row.kind === 'eat') {
    const died = row.fate === 'died';
    return (
      <li
        className={`${cls} obs--${row.fate}`}
        data-seq={row.seq}
        ref={varsRef(lean(row.seq))}
      >
        {no}
        <span className="obs-thumb">
          <Specimen id={row.species} size="thumb" />
        </span>
        <span className={whoCell(row.who)}>
          <WhoName who={row.who} bioOpen={bioOpen} onBio={onBio} />
        </span>
        <span className="obs-fate">
          <Mark kind={fateMark(row.fate)} />
          <span className="obs-fate-word">{died ? 'died' : 'lived'}</span>
          {died ? null : <span className="obs-pay">+{row.pay}</span>}
        </span>
        <span className="obs-what">
          <Words species={row.species} filter={filter} />
        </span>
        {remark}
        {row.who.oldTimer && bioOpen && row.who.bio !== null ? (
          <span className="obs-bio">
            {row.who.bio} Deceased {count(row.who.deaths ?? 0)}{' '}
            {row.who.deaths === 1 ? 'time' : 'times'}.
          </span>
        ) : null}
        {cited ? <PencilBox /> : null}
      </li>
    );
  }
  if (row.correct) {
    return (
      <li
        className={`${cls} obs--call obs--right`}
        data-seq={row.seq}
        ref={varsRef(lean(row.seq))}
      >
        {no}
        <span className={whoCell(row.who)}>
          <WhoName who={row.who} bioOpen={bioOpen} onBio={onBio} />{' '}
          <span className="obs-said">called it,</span>
        </span>
        <span className="obs-fate">
          <Mark kind="tick" />
          <span className="obs-fate-word">right</span>
          <span className="obs-pay">+{row.pay}</span>
        </span>
        <span className="obs-what">
          with {count(row.standing)} theories still standing.
        </span>
        {remark}
        {cited ? <PencilBox /> : null}
      </li>
    );
  }
  return (
    <li
      className={`${cls} obs--call obs--wrong`}
      data-seq={row.seq}
      ref={varsRef(lean(row.seq))}
    >
      {no}
      <span className={whoCell(row.who)}>
        <WhoName who={row.who} bioOpen={bioOpen} onBio={onBio} />{' '}
        <span className="obs-said">called it:</span>
      </span>
      <span className="obs-fate">
        <span className="obs-fate-word">wrong</span>
      </span>
      <span className="obs-what">
        <s className="struck">{row.struck}</s>
      </span>
      {remark}
      {cited ? <PencilBox /> : null}
    </li>
  );
};

export type Sift = { label: string; eaten: number; dead: number };

export const TheLog = ({
  rows,
  tally,
  sub,
  filter,
  sift,
  onUnsift,
  bio,
  onBio,
  cited = null,
  newSeq = null,
  note = null,
  endLine,
}: {
  rows: LogRow[];
  tally: TallyData;
  sub: string;
  filter: Filter | null;
  sift: Sift | null;
  onUnsift: () => void;
  bio: string | null;
  onBio: (uid: string) => void;
  /** The seq of a line a refusal cites: boxed and brought into view. */
  cited?: number | null;
  /** The seq of the viewer's row just written. */
  newSeq?: number | null;
  /** A line above the rows (the sitting's flush was cracked, say). */
  note?: ReactNode;
  endLine: string;
}) => {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = list.current;
    if (el === null || cited === null) return;
    const row = el.querySelector<HTMLElement>(`[data-seq="${cited}"]`);
    if (row !== null)
      el.scrollTop = Math.max(0, row.offsetTop - el.offsetTop - 30);
  }, [cited]);
  useEffect(() => {
    // A new filter starts at the top.
    if (list.current !== null) list.current.scrollTop = 0;
  }, [filter?.trait, filter?.value]);
  return (
    <section className="log" aria-labelledby="log-title">
      <header className="log-head">
        <h2 className="log-title" id="log-title">
          The Log
        </h2>
        <p className="log-sub">{sub}</p>
        <Tally t={tally} />
      </header>
      {note === null ? null : <p className="log-note">{note}</p>}
      {sift === null ? null : (
        <p className="log-sift">
          <span className="log-sift-words">
            Only <span className="hit">{sift.label}</span>:{' '}
            {sift.eaten === 0 ? (
              'none eaten'
            ) : (
              <>
                {count(sift.eaten)} eaten,{' '}
                {sift.dead > 0 ? (
                  <span className="deadly">{count(sift.dead)} dead</span>
                ) : (
                  'none dead'
                )}
              </>
            )}
            .
          </span>
          <button type="button" className="btn-text" onClick={onUnsift}>
            Show all
          </button>
        </p>
      )}
      <ol
        className="log-rows"
        tabIndex={0}
        aria-label="Entries, newest first"
        ref={list}
      >
        {rows.map((row) => (
          <Row
            key={row.seq}
            row={row}
            filter={filter}
            cited={cited === row.seq}
            isNew={newSeq === row.seq}
            bioOpen={bio === row.who.uid}
            onBio={onBio}
          />
        ))}
        <li className="log-end">{endLine}</li>
      </ol>
    </section>
  );
};

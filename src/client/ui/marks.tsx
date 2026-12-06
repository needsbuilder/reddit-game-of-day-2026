// Every mark drawn by a hand or a stamp, the drawings, and the tally. Shared
// by the feed card and the expanded page.

import { useEffect, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import {
  cacheVersion,
  drawingOf,
  imageOf,
  subscribe,
  want,
} from '../art/cache.ts';
import { biteVars } from '../art/key.ts';
import type { Size } from '../art/key.ts';
import type { Tally as TallyData } from '../view/model.ts';
import { varsRef } from './helpers.ts';
import { SORTS_DEFS, gatesPath } from './print.ts';
import type { MarkKind } from './helpers.ts';
import { plural } from '../words.ts';
import { TRAITS, traitIndices } from '../../shared/species.ts';

/** The printer's sorts: every mark the page uses, drawn once. */
export const Sorts = () => (
  <svg
    className="sorts"
    width="0"
    height="0"
    aria-hidden="true"
    focusable="false"
    dangerouslySetInnerHTML={{ __html: `<defs>${SORTS_DEFS}</defs>` }}
  />
);

export const Mark = ({
  kind,
  className = '',
}: {
  kind: MarkKind;
  className?: string;
}) => (
  <svg
    className={`mark mark--${kind} ${className}`}
    viewBox="0 0 40 40"
    aria-hidden="true"
    focusable="false"
  >
    <use href={`#mark-${kind}`} />
  </svg>
);

/** The tick written in front of the reader: inline, so its stroke can be drawn. */
export const DrawnTick = ({ className = '' }: { className?: string }) => (
  <svg
    className={`mark mark--tick ${className}`}
    viewBox="0 0 40 40"
    aria-hidden="true"
    focusable="false"
  >
    <circle cx="5.4" cy="21.6" r="1.5" fill="currentColor" />
    <path
      className="tick-stroke"
      pathLength={100}
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M5.2 21.6C9.4 23.8 12.4 28.6 14.6 35 18.8 21.4 26.6 10.2 36.6 4.2"
    />
  </svg>
);

/** The one selection mark: a pen loop round the chosen words. */
export const PenRing = () => (
  <svg
    className="pen-ring"
    viewBox="0 0 100 40"
    preserveAspectRatio="none"
    aria-hidden="true"
    focusable="false"
  >
    <path
      pathLength={100}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      vectorEffect="non-scaling-stroke"
      d="M56 4.5C28 1.5 4 9 4.5 20.5 5 33 32 37.5 57 36 81 34.5 96.5 28 95.5 17.5 94.5 7.5 70 2.5 42 6"
    />
  </svg>
);

/** A pencil box round the Log line a refusal cites. */
export const PencilBox = () => (
  <svg
    className="pencil-box"
    viewBox="0 0 100 100"
    preserveAspectRatio="none"
    aria-hidden="true"
    focusable="false"
  >
    <path
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      vectorEffect="non-scaling-stroke"
      d="M1.5 5C30 2.5 70 3.5 98.6 2 99.4 32 98.4 68 99 96.5 68 98.6 30 97.4 1.2 98.8 .4 68 2 34 1.2 3.2"
    />
  </svg>
);

export const PenArrow = () => (
  <svg className="pen-arrow" viewBox="0 0 40 50" aria-hidden="true">
    <use href="#pen-arrow" />
  </svg>
);

const TAG_TILT = [-2, 1.6, -1, 2.4, -1.6];

/** Pay as five ink dots on a shipping tag tied to the stem. */
export const PayTag = ({ n, index }: { n: number; index: number }) => (
  <svg
    className="tag"
    ref={varsRef({ '--tilt': `${TAG_TILT[index % 5] ?? 0}deg` })}
    viewBox="0 0 60 30"
    aria-hidden="true"
    focusable="false"
  >
    <path className="tag-string" d="M5 20.3C-4 12 13 5.5 30 .5" />
    <path className="tag-card" d="M6 11.5H59.5V29H6L.5 23.6V16.9Z" />
    <circle className="tag-eye" cx="5" cy="20.3" r="1.2" />
    {[0, 1, 2, 3, 4].map((k) => (
      <circle
        key={k}
        className={`tag-dot${k < n ? ' tag-dot--on' : ''}`}
        cx={(12.2 + k * 10.6).toFixed(1)}
        cy="20.3"
        r={k < n ? 4.3 : 3.8}
      />
    ))}
  </svg>
);

/** Pay as bare dots, for running text. */
export const PayDots = ({ n }: { n: number }) => (
  <span className="dots" aria-hidden="true">
    {[0, 1, 2, 3, 4].map((k) => (
      <i key={k} className={`dot${k < n ? ' dot--on' : ''}`} />
    ))}
  </span>
);

/** Pencilled tally marks: four strokes and a slash for every five. */
export const Gates = ({ n }: { n: number }) => {
  const { d, w } = gatesPath(n);
  return (
    <svg
      className="gates"
      width={w}
      height="18"
      viewBox={`0 0 ${w} 18`}
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} />
    </svg>
  );
};

/** The keeper's running count, with a plain sentence for screen readers. */
export const Tally = ({ t }: { t: TallyData }) => (
  <p className="tally">
    <span className="sr">
      {t.fed} fed, {t.dead} dead, {t.left}{' '}
      {plural(t.left, 'theory', 'theories')} left.
    </span>
    <span className="tally-item" aria-hidden="true">
      <Gates n={t.fed} />
      <b className="num">{t.fed}</b> fed
    </span>
    <span className="tally-item tally-item--dead" aria-hidden="true">
      <Gates n={t.dead} />
      <b className="num">{t.dead}</b> dead
    </span>
    <span className="tally-item tally-item--left" aria-hidden="true">
      {t.was.map((n, i) => (
        <s key={i} className="num tally-was">
          {n}
        </s>
      ))}
      <b className="num">{t.left}</b> {plural(t.left, 'theory', 'theories')}{' '}
      left
    </span>
  </p>
);

/** A flat cap is a thin lens: its bites are taken from the rim (art/key.ts). */
const FLAT_CAP = TRAITS[0].values.indexOf('flat');
const isFlatCap = (id: number): boolean => traitIndices(id)[0] === FLAT_CAP;

/** Re-render when a raster lands in the cache. */
const useCache = (): number =>
  useSyncExternalStore(subscribe, cacheVersion, cacheVersion);

/**
 * One drawing, from the page's cache: generated once per species, then one
 * raster per size bucket shared by every place that shows it.
 */
export const Specimen = ({
  id,
  size,
  className = '',
  bitten = false,
}: {
  id: number;
  size: Size;
  className?: string;
  bitten?: boolean;
}) => {
  useCache();
  useEffect(() => {
    want([id], size);
  }, [id, size]);
  return (
    <img
      className={`specimen${bitten ? ' bitten' : ''} ${className}`}
      ref={
        bitten
          ? varsRef(biteVars(drawingOf(id).shape, isFlatCap(id)))
          : undefined
      }
      src={imageOf(id, size)}
      alt=""
      draggable={false}
    />
  );
};

/** A run of words with a hairline under one of them. */
export const Hit = ({ on, children }: { on: boolean; children: ReactNode }) =>
  on ? <span className="hit">{children}</span> : <>{children}</>;

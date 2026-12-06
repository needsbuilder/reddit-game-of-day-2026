// Pieces every screen of the expanded page shares: the running head (with
// the sound switch), the action bar and its buttons.

import type { ReactNode } from 'react';
import { dateWords } from '../words.ts';

export const RunningHead = ({
  title = 'Probably Edible',
  patchText,
  date,
  sound,
  onSound,
  guide = false,
}: {
  title?: string;
  /** "Patch the Fourteenth"; empty while the patch is still being read. */
  patchText: string;
  /** Joins the patch from 760px wide. */
  date: string | null;
  sound: boolean;
  onSound: () => void;
  guide?: boolean;
}) => (
  <header className={`runhead${guide ? ' runhead--guide' : ''}`}>
    <h1 className="runhead-title">{title}</h1>
    <p className="runhead-patch">
      {patchText}
      {date === null ? null : (
        <span className="runhead-date">, {dateWords(date)}</span>
      )}
    </p>
    <button
      type="button"
      className="runhead-sound"
      aria-pressed={sound}
      onClick={onSound}
    >
      Sound: {sound ? 'on' : 'off'}
    </button>
  </header>
);

export const Bar = ({ children }: { children: ReactNode }) => (
  <footer className="bar">{children}</footer>
);

export const PencilNote = ({ children }: { children: ReactNode }) => (
  <p className="bar-pencil">{children}</p>
);

/**
 * A boxed button. With `wanted` it is not drawn as a button at all: its
 * place holds a line of print saying what is wanted first, and it stays a
 * disabled <button> whose name says both.
 */
export const Btn = ({
  kind,
  label,
  wanted = null,
  onClick,
  primary = false,
}: {
  kind: 'primary' | 'plain';
  label: string;
  wanted?: string | null;
  onClick: () => void;
  /** Where focus goes after a change of screen. */
  primary?: boolean;
}) =>
  wanted !== null ? (
    <button
      type="button"
      className={`btn btn--${kind}`}
      disabled
      aria-label={`${label}: ${wanted}`}
    >
      {wanted}
    </button>
  ) : (
    <button
      type="button"
      className={`btn btn--${kind}`}
      data-focus={primary ? 'primary' : undefined}
      onClick={onClick}
    >
      {label}
    </button>
  );

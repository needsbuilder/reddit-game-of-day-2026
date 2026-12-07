// The end card: the account, rendered. A bill made out to the forager: the
// hand as a small plate, a line for each thing eaten, the totals written in,
// the patch's tally, the line Share would post and under whose name, and one
// row of underlined words: share the result, the life list, how the name is
// used. (The bar under it carries the call while it is open, else the Field
// Guide.)

import { useEffect, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, RefObject } from 'react';
import { shareHeld } from '../view/model.ts';
import type { Account, Figure, Tally as TallyData } from '../view/model.ts';
import { Count, count, plural, shortName } from '../words.ts';
import { fateMark } from './helpers.ts';
import { IMPRINT } from './print.ts';
import { Mark, Specimen, Tally } from './marks.tsx';

/** Where the share line stands. */
export type ShareLine =
  | 'ready'
  | 'sending'
  | 'shared'
  | 'in-flight'
  | 'refused'
  | 'no-thread'
  | 'not-as-you'
  | 'no-consent'
  | 'off'
  | 'failed';

/**
 * Lines that leave Share to tap again, and the words of that tap. The line
 * closes the printed preview (the tap posts what it says), and the tap
 * takes Share's place in the card's row of links.
 */
const SHARE_AGAIN = {
  failed: { line: 'The patch could not be reached.', tap: 'Try again' },
  // Reddit answered the tap itself. Once a player has refused, Reddit keeps
  // the refusal and does not ask again (canRunAsUser answers false at once
  // until leave is given in the Reddit account's settings), so the line says
  // where to give it and the tap simply tries again.
  'no-consent': {
    line: 'Reddit has not given the game leave to post for you. You can give it in your Reddit account settings.',
    tap: 'Try again',
  },
} as const;

type AgainLine = keyof typeof SHARE_AGAIN;

const isAgain = (line: ShareLine): line is AgainLine =>
  line === 'failed' || line === 'no-consent';

const SHARE_DONE: Record<Exclude<ShareLine, 'ready' | AgainLine>, string> = {
  sending: 'Writing your reply.',
  shared: 'Shared under the pinned comment.',
  'in-flight': 'Your reply is being posted.',
  refused:
    'Reddit would not take the reply, so nothing was posted. It may say the same later.',
  'no-thread': 'There is no pinned comment to answer yet.',
  // True both when the reply was posted under the game's name and taken
  // down, and when the server, cooling off, did not try at all.
  'not-as-you':
    'Reddit would only post it under the game’s name just now, so nothing of yours is up. It can be shared later.',
  off: 'Sharing is not open here yet, so nothing was posted.',
};

/** Can Share be tapped (again) from this line? */
const shareTappable = (line: ShareLine): boolean =>
  line === 'ready' || isAgain(line);

/**
 * Print with its figures set in a plain face: the book's face has old-style
 * figures only (its 1 reads as a small capital I, its 0 as an o), so the
 * share line's figures are set in lining ones and read exactly as Reddit
 * will show them.
 */
const PlainFigures = ({ text }: { text: string }) => (
  <>
    {text.split(/(\d+)/).map((part, i) =>
      i % 2 === 1 ? (
        <span key={i} className="num">
          {part}
        </span>
      ) : (
        part
      )
    )}
  </>
);

/**
 * The share line's part of the end card's last row, or nothing. Once Share
 * is tapped the button gives way to a line, so focus follows to that line
 * (or to the retry, or to the life list if nothing is left to say) instead
 * of falling back to the top of the page.
 */
const ShareWords = ({
  line,
  canShare,
  onShare,
  elsewhere,
}: {
  line: ShareLine;
  canShare: boolean;
  onShare: (event: MouseEvent) => void;
  elsewhere: RefObject<HTMLButtonElement | null>;
}) => {
  const pressed = useRef(false);
  const here = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!pressed.current) return;
    const el = here.current ?? elsewhere.current;
    if (el !== null && document.activeElement !== el) {
      el.focus({ preventScroll: true });
    }
  }, [line, canShare, elsewhere]);
  // The click's own event goes up untouched: Reddit asks for the player's
  // leave only inside a real tap.
  const tap = (event: ReactMouseEvent<HTMLButtonElement>) => {
    pressed.current = true;
    onShare(event.nativeEvent);
  };
  if (line === 'ready') {
    if (!canShare) return null;
    return (
      <button
        type="button"
        className="btn-text"
        aria-describedby="end-share-how"
        onClick={tap}
        ref={(el) => {
          here.current = el;
        }}
      >
        Share it
      </button>
    );
  }
  if (isAgain(line)) {
    // Nothing was posted, and Share can be tapped again: the preview above
    // still prints what it would post, and ends with why it was not.
    const again = SHARE_AGAIN[line];
    if (!canShare) {
      return (
        <span className="end-share-done" role="status">
          {again.line}
        </span>
      );
    }
    return (
      <button
        type="button"
        className="btn-text"
        aria-describedby="end-share-how"
        onClick={tap}
        ref={(el) => {
          here.current = el;
        }}
      >
        {again.tap}
      </button>
    );
  }
  return (
    <span
      className="end-share-done"
      role="status"
      tabIndex={-1}
      data-focus="line"
      ref={(el) => {
        here.current = el;
      }}
    >
      {SHARE_DONE[line]}
    </span>
  );
};

/** The line that says the sitting's flush is closed, by how it closed. */
const crackedWords = (account: Account): string | null => {
  switch (account.cracked) {
    case null:
      return null;
    case 'self':
      return account.items.some((item) => item.kind !== 'bite')
        ? 'Your call cracked the flush: its rule is in the field guide now.'
        : 'Your tasting cracked the flush: its rule is in the field guide now, and it can no longer be called.';
    case 'mid':
      return 'The patch was cracked while you were chewing. Your bites stand on the old flush, but it can no longer be called today.';
    case 'since':
      return 'The flush you sat down to has been cracked since: its rule is in the field guide, and it can no longer be called today.';
    case 'closing':
      return 'The flush has just been cracked, so it takes no calls.';
  }
};

export const EndCard = ({
  account,
  figures,
  viewerName,
  tally,
  share,
  onShare,
  onLifeList,
  onPrivacy,
  onLogIn,
  notice,
}: {
  account: Account;
  figures: Figure[];
  viewerName: string;
  tally: TallyData;
  share: ShareLine;
  onShare: (event: MouseEvent) => void;
  onLifeList: () => void;
  onPrivacy: () => void;
  onLogIn: () => void;
  /** A line of print about the tap that landed here (MOVED_ON), or null. */
  notice: string | null;
}) => {
  const lifeList = useRef<HTMLButtonElement | null>(null);
  const died = account.fate === 'died';
  const cracked = crackedWords(account);
  // The server's word wins over the tap's: a confirmed reply reads as shared,
  // and one still being posted or checked reads as in flight, never shared.
  const shareLine: ShareLine = shareHeld(account) ?? share;
  // Before any tap that can post, in print: the very line, and whose name
  // it goes under (Share it, Try again).
  const preview =
    !account.guest &&
    shareTappable(shareLine) &&
    account.canShare &&
    account.shareText !== null
      ? account.shareText
      : null;
  const n = account.eaten;
  const written = (now: number, was: number | null) =>
    was === null ? (
      `${now}`
    ) : (
      <>
        <s className="struck">{was}</s> {now}
      </>
    );
  return (
    <section className="endcard" aria-labelledby="end-title">
      <div className="end-hand" aria-hidden="true">
        {figures.map((f) => (
          <span
            key={f.index}
            className={`end-fig${f.bite === null ? '' : ` is-${f.bite.fate}`}`}
          >
            <span className="end-art">
              <Specimen
                id={f.species}
                size="fig"
                bitten={f.bite !== null}
                className={f.bite === null ? '' : 'bite-3'}
              />
              {f.bite === null ? null : <Mark kind={fateMark(f.bite.fate)} />}
            </span>
            <span className="end-fig-no">Fig. {f.index + 1}.</span>
            {f.bite === null ? (
              <span className="end-fig-note" />
            ) : f.bite.fate === 'died' ? (
              <span className="end-fig-note end-fig-note--died">died</span>
            ) : (
              <span className="end-fig-note">+{f.bite.pay}</span>
            )}
          </span>
        ))}
      </div>
      <header className="account-head">
        <h2
          className="account-title"
          id="end-title"
          tabIndex={-1}
          data-focus="heading"
        >
          Account rendered
        </h2>
        <p className="account-to">
          <span className="signed">{viewerName}</span>, in account with the
          Patch
        </p>
      </header>
      <p className={`end-fate end-fate--${died ? 'died' : 'lived'}`}>
        <span className="end-fate-words">
          {account.fate === 'none'
            ? 'You abstained.'
            : `You ${died ? 'died' : 'lived'}.`}
          {account.fate === 'none' ? null : (
            <Mark kind={died ? 'stamp' : 'tick'} />
          )}
        </span>
        <span className="end-ate">
          {n > 0
            ? `${Count(n)} ${plural(n, 'mushroom', 'mushrooms')} eaten${died ? ', one too many' : ''}.`
            : 'Nothing eaten.'}
        </span>
      </p>
      {notice === null ? null : (
        <p className="end-cracked" role="status">
          {notice}
        </p>
      )}
      {cracked === null ? null : <p className="end-cracked">{cracked}</p>}
      <ul className="bill">
        {account.items.map((item, i) => (
          <li key={i} className="bill-item">
            {item.kind === 'bite' ? (
              <>
                <span className="bill-what">
                  To one {shortName(item.species)}
                </span>
                <span
                  className={`bill-amount${item.fate === 'died' ? ' bill-amount--died' : ''}`}
                >
                  {item.fate === 'died' ? (
                    <>
                      <Mark kind="stamp" />
                      died
                    </>
                  ) : (
                    `+${item.pay}`
                  )}
                </span>
              </>
            ) : item.kind === 'call-right' ? (
              <>
                <span className="bill-what">
                  {item.standing === null
                    ? 'To calling it rightly'
                    : `To calling it, with ${count(item.standing)} ${plural(item.standing, 'theory', 'theories')} standing`}
                </span>
                <span className="bill-amount">+{item.pay}</span>
              </>
            ) : (
              <>
                <span className="bill-what">
                  To calling it wrongly, struck through in the Log
                </span>
                <span className="bill-amount">
                  {item.lost > 0 ? `−${item.lost}` : 'nil'}
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <dl className="ledger">
        <div className="leader">
          <dt>Points today</dt>
          <dd>{written(account.points, account.pointsWas)}</dd>
        </div>
        {account.guest ? null : (
          <>
            <div className="leader">
              <dt>Days foraged in a row</dt>
              <dd>{account.streak ?? 0}</dd>
            </div>
            <div className="leader">
              <dt>Days since your last death</dt>
              <dd>
                {account.daysSinceDeath === null
                  ? 'none'
                  : account.daysSinceDeath}
              </dd>
            </div>
          </>
        )}
      </dl>
      <div className="end-patch">
        <span className="end-patch-label">The patch stands at</span>
        <Tally t={tally} />
      </div>
      {account.guest ? (
        <p className="end-guest">
          This was a practice plate: nothing was written in the Log.
          {account.practiceRule === null ? null : (
            <span className="end-practice">
              The practice rule was: <i>{account.practiceRule}</i>
            </span>
          )}
        </p>
      ) : null}
      {preview === null ? null : (
        <p className="end-share-preview" id="end-share-how">
          <span className="end-share-quote">
            “<PlainFigures text={preview} />”
          </span>
          , as <span className="signed">{viewerName}</span>, under the pinned
          comment.
          {isAgain(shareLine) ? (
            <span className="end-share-again" role="status">
              {' '}
              {SHARE_AGAIN[shareLine].line}
            </span>
          ) : null}
        </p>
      )}
      <p className="end-more">
        {account.guest ? (
          <button type="button" className="btn-text" onClick={onLogIn}>
            Log in to forage for the record
          </button>
        ) : (
          <ShareWords
            line={shareLine}
            // Never offered without the line it would post printed above.
            canShare={account.canShare && account.shareText !== null}
            onShare={onShare}
            elsewhere={lifeList}
          />
        )}
        {account.guest ? null : (
          <button
            type="button"
            className="btn-text"
            onClick={onLifeList}
            ref={lifeList}
          >
            Your life list
          </button>
        )}
        <button type="button" className="btn-text" onClick={onPrivacy}>
          How your name is used
        </button>
      </p>
      <p className="imprint">{IMPRINT}</p>
    </section>
  );
};

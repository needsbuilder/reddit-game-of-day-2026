// The end card: the account, rendered. A bill made out to the forager: the
// hand as a small plate, a line for each thing eaten, the totals written in,
// the patch's tally, and one row of underlined words: share the result, the
// life list. (The bar under it carries the call while it is open, else the
// Field Guide.)

import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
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
  | 'failed';

const SHARE_DONE: Record<Exclude<ShareLine, 'ready' | 'failed'>, string> = {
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
};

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
  onShare: () => void;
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
  const tap = () => {
    pressed.current = true;
    onShare();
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
        Share this under the pinned comment
        <span className="sr" id="end-share-how">
          A reply, posted in your name.
        </span>
      </button>
    );
  }
  if (line === 'failed') {
    return (
      <span className="end-share-done">
        The patch could not be reached.{' '}
        <button
          type="button"
          className="btn-text"
          onClick={tap}
          ref={(el) => {
            here.current = el;
          }}
        >
          Try sharing again
        </button>
      </span>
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
  onLogIn,
}: {
  account: Account;
  figures: Figure[];
  viewerName: string;
  tally: TallyData;
  share: ShareLine;
  onShare: () => void;
  onLifeList: () => void;
  onLogIn: () => void;
}) => {
  const lifeList = useRef<HTMLButtonElement | null>(null);
  const died = account.fate === 'died';
  const cracked = crackedWords(account);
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
      <p className="end-more">
        {account.guest ? (
          <button type="button" className="btn-text" onClick={onLogIn}>
            Log in to forage for the record
          </button>
        ) : (
          <ShareWords
            line={account.shared ? 'shared' : share}
            canShare={account.canShare}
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
      </p>
      <p className="imprint">{IMPRINT}</p>
    </section>
  );
};

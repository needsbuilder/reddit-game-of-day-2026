// Every call the client makes to the server, and nothing else. Each answers
// either the route's success (with the complete PatchState) or a Failure;
// none throws. A guest's token is kept here and sent back on every request,
// so the rest of the client never sees it.

import type {
  CallOutcome,
  DayGuide,
  EatOutcome,
  GuideLine,
  LifeListRow,
  PatchState,
  ShareOutcome,
} from '../shared/api.ts';
import { GUEST_PARAM, parseGuest } from '../shared/api.ts';
import type { Rule } from '../shared/rules.ts';
import { isRecord } from '../shared/rules.ts';
import { readLocal, writeLocal } from './local.ts';

/**
 * Why a request came to nothing. 'busy': another request of this player is
 * in flight (worth one quiet retry). 'unavailable' and 'network': the patch
 * could not be reached (the retry screen). Anything else is not worth
 * retrying as it was.
 */
export type Failure = { ok: false; code: string; message: string };

export type Answer<T> = ({ ok: true; state: PatchState } & T) | Failure;

// Kept across a reload of the page, so a guest's practice bites survive it.
let guest: string | null = readLocal('guest');

const keepGuest = (token: string | null): void => {
  if (token === guest) return;
  guest = token;
  writeLocal('guest', token);
};

/**
 * The token to keep after an answer: a player keeps none; a guest keeps
 * exactly what the server handed back, and nothing that is not of the
 * answer's own day (a token from before the UTC day turned is dead: sent
 * again, it would only be refused again).
 */
export const tokenAfter = (state: {
  viewer: PatchState['viewer'];
  guest: string | null;
  today: Pick<PatchState['today'], 'day'>;
}): string | null => {
  if (state.viewer.kind === 'player' || state.guest === null) return null;
  const parsed = parseGuest(state.guest);
  return parsed !== null && parsed.day === state.today.day ? state.guest : null;
};

const failure = (code: string, message: string): Failure => ({
  ok: false,
  code,
  message,
});

/** Worth showing the retry screen for. */
export const isUnreachable = (f: Failure): boolean =>
  f.code === 'unavailable' || f.code === 'network';

// The success shape, checked as far as the client relies on it before it
// is handed on: a JSON object with ok: true and a state object.
const isOkWith = <T>(
  x: unknown,
  key: string | null
): x is { ok: true; state: PatchState } & T =>
  isRecord(x) &&
  x['ok'] === true &&
  isRecord(x['state']) &&
  (key === null || x[key] !== undefined);

const send = async <T>(
  path: string,
  key: string | null,
  body?: Record<string, unknown>
): Promise<Answer<T>> => {
  let data: unknown;
  try {
    const res =
      body === undefined
        ? await fetch(path, { headers: { Accept: 'application/json' } })
        : await fetch(path, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify(body),
          });
    data = await res.json();
  } catch {
    return failure('network', 'The patch could not be reached.');
  }
  if (isOkWith<T>(data, key)) {
    keepGuest(tokenAfter(data.state));
    return data;
  }
  if (isRecord(data) && data['ok'] === false) {
    const code = typeof data['code'] === 'string' ? data['code'] : 'unknown';
    const message =
      typeof data['message'] === 'string' ? data['message'] : 'It went wrong.';
    return failure(code, message);
  }
  return failure('network', 'The patch could not be reached.');
};

const withGuest = (path: string): string =>
  guest === null
    ? path
    : `${path}${path.includes('?') ? '&' : '?'}${GUEST_PARAM}=${encodeURIComponent(guest)}`;

const guestBody = (): Record<string, unknown> =>
  guest === null ? {} : { guest };

/** GET /api/patch */
export const getPatch = (): Promise<Answer<object>> =>
  send(withGuest('/api/patch'), null);

/** POST /api/sitting/start */
export const startSitting = (): Promise<Answer<object>> =>
  send('/api/sitting/start', null, guestBody());

/**
 * The sitting a change is asked of: the day and the flush of the sitting the
 * page shows. The server refuses anything else as 'stale' (a page left open
 * across midnight, or behind another tab), before it writes or posts.
 */
export type Shown = { day: number; flush: number };

/** POST /api/eat */
export const eat = (
  species: number,
  shown: Shown
): Promise<Answer<{ eat: EatOutcome }>> =>
  send('/api/eat', 'eat', {
    species,
    day: shown.day,
    flush: shown.flush,
    ...guestBody(),
  });

/** POST /api/call */
export const call = (
  rule: Rule,
  shown: Shown
): Promise<Answer<{ call: CallOutcome }>> =>
  send('/api/call', 'call', { rule, day: shown.day, flush: shown.flush });

/**
 * POST /api/share: the server writes the result line itself. `day` is the
 * day of the account the page shows, and `shown` the line it printed above
 * the button (sitting.shareText): the server posts nothing else, and answers
 * 'stale' if its line is no longer that one.
 */
export const share = (
  day: number,
  shown: string
): Promise<Answer<{ share: ShareOutcome }>> =>
  send('/api/share', 'share', { day, shown });

/**
 * POST /api/forget: the viewer's name and face out of every Log line and
 * Field Guide page still kept. `forgot` is how many entries changed.
 */
export const forget = (): Promise<Answer<{ forgot: number }>> =>
  send('/api/forget', 'forgot', {});

/** GET /api/lifelist */
export const lifeList = (): Promise<Answer<{ lifelist: LifeListRow[] }>> =>
  send(withGuest('/api/lifelist'), 'lifelist');

/** GET /api/guide?offset= */
export const fieldGuide = (
  offset: number
): Promise<Answer<{ lines: GuideLine[]; next: number | null }>> =>
  send(withGuest(`/api/guide?offset=${offset}`), 'lines');

/** GET /api/guide/:day */
export const dayGuide = (day: number): Promise<Answer<{ guide: DayGuide }>> =>
  send(withGuest(`/api/guide/${day}`), 'guide');

// The client's routes. Thin: read the request, call the game, answer JSON.
// Every route answers { ok: true, state, ... } or an ApiError with a stable
// code; nothing is thrown at the client and no error message of ours carries
// anything from the store.

import { Hono } from 'hono';
import type {
  ApiError,
  CallResponse,
  DayGuideResponse,
  EatResponse,
  ErrorCode,
  ForgetResponse,
  GuideResponse,
  LifeListResponse,
  PatchResponse,
  ShareResponse,
} from '../../shared/api.ts';
import {
  GUEST_PARAM,
  parseCallRequest,
  parseEatRequest,
  parseForgetRequest,
  parseShareRequest,
  parseStartRequest,
} from '../../shared/api.ts';
import { currentPostData, currentViewer, game } from '../devvit.ts';
import { GameError, describeError } from '../game/index.ts';
import type { Req } from '../game/index.ts';

const MESSAGES: Record<ErrorCode, string> = {
  'bad-request': 'That request made no sense to the patch.',
  busy: 'One thing at a time. Try again in a moment.',
  unavailable: 'The patch is out of reach just now. Try again in a moment.',
  'share-refused': 'Reddit did not take the reply. Nothing was posted.',
};

const STATUS = {
  'bad-request': 400,
  busy: 409,
  'share-refused': 422,
  unavailable: 503,
} as const;

type Status = 200 | 400 | 409 | 422 | 503;

// How long a route may take before its duration is logged. The actions (a
// bite is a few dozen store calls in a row) are always logged: how they feel
// on Reddit is the open question of the first playtest.
const SLOW_MS = 1000;
const ALWAYS_TIMED: readonly string[] = [
  'start',
  'eat',
  'call',
  'share',
  'forget',
];

// Run a route's work; turn whatever goes wrong into an ApiError.
const answer = async <Ok extends { ok: true }>(
  label: string,
  work: () => Promise<Ok>
): Promise<{ body: Ok | ApiError; status: Status }> => {
  const began = Date.now();
  // A request the game turned away at the door did no work worth timing.
  let timed = true;
  try {
    return { body: await work(), status: 200 };
  } catch (error) {
    const code: ErrorCode =
      error instanceof GameError ? error.code : 'unavailable';
    if (code === 'unavailable') {
      console.error(`[api] ${label} failed: ${describeError(error)}`);
    } else {
      timed = false;
    }
    return {
      body: { ok: false, code, message: MESSAGES[code] },
      status: STATUS[code],
    };
  } finally {
    const took = Date.now() - began;
    if (timed && (took >= SLOW_MS || ALWAYS_TIMED.includes(label))) {
      console.log(`[api] ${label} took ${took} ms`);
    }
  }
};

const request = async (guest: string | null): Promise<Req> => ({
  now: Date.now(),
  viewer: await currentViewer(),
  post: currentPostData(),
  guest,
});

const bad = (what: string): GameError =>
  new GameError('bad-request', `bad ${what}`);

/**
 * A request body: undefined when there is none (an empty body), the parsed
 * value when it is JSON, and MALFORMED when it is something that is not
 * (a truncated '{', say). A malformed body is answered 400 before the game is
 * asked anything; an absent one is up to each route's parser.
 */
export const MALFORMED: unique symbol = Symbol('malformed');

export const readBody = async (
  read: () => Promise<string>
): Promise<unknown> => {
  let text: string;
  try {
    text = await read();
  } catch {
    return MALFORMED;
  }
  if (text.trim() === '') return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return MALFORMED;
  }
};

const malformed = (): { body: ApiError; status: Status } => ({
  body: {
    ok: false,
    code: 'bad-request',
    message: MESSAGES['bad-request'],
  },
  status: STATUS['bad-request'],
});

export const api = new Hono();

api.get('/patch', async (c) => {
  const guest = c.req.query(GUEST_PARAM) ?? null;
  const { body, status } = await answer<PatchResponse & { ok: true }>(
    'patch',
    async () => ({ ok: true, ...(await game.patch(await request(guest))) })
  );
  return c.json(body, status);
});

api.post('/sitting/start', async (c) => {
  const raw = await readBody(() => c.req.text());
  if (raw === MALFORMED) {
    const { body, status } = malformed();
    return c.json(body, status);
  }
  const { body, status } = await answer<PatchResponse & { ok: true }>(
    'start',
    async () => {
      const parsed = parseStartRequest(raw);
      if (parsed === null) throw bad('start request');
      return { ok: true, ...(await game.start(await request(parsed.guest))) };
    }
  );
  return c.json(body, status);
});

api.post('/eat', async (c) => {
  const raw = await readBody(() => c.req.text());
  if (raw === MALFORMED) {
    const { body, status } = malformed();
    return c.json(body, status);
  }
  const { body, status } = await answer<EatResponse & { ok: true }>(
    'eat',
    async () => {
      const parsed = parseEatRequest(raw);
      if (parsed === null) throw bad('eat request');
      const req = await request(parsed.guest);
      return { ok: true, ...(await game.eat(req, parsed)) };
    }
  );
  return c.json(body, status);
});

api.post('/call', async (c) => {
  const raw = await readBody(() => c.req.text());
  if (raw === MALFORMED) {
    const { body, status } = malformed();
    return c.json(body, status);
  }
  const { body, status } = await answer<CallResponse & { ok: true }>(
    'call',
    async () => {
      const parsed = parseCallRequest(raw);
      if (parsed === null) throw bad('call request');
      return {
        ok: true,
        ...(await game.call(await request(null), parsed)),
      };
    }
  );
  return c.json(body, status);
});

api.post('/share', async (c) => {
  const raw = await readBody(() => c.req.text());
  if (raw === MALFORMED) {
    const { body, status } = malformed();
    return c.json(body, status);
  }
  const { body, status } = await answer<ShareResponse & { ok: true }>(
    'share',
    async () => {
      const parsed = parseShareRequest(raw);
      if (parsed === null) throw bad('share request');
      return { ok: true, ...(await game.share(await request(null), parsed)) };
    }
  );
  return c.json(body, status);
});

api.post('/forget', async (c) => {
  const raw = await readBody(() => c.req.text());
  if (raw === MALFORMED) {
    const { body, status } = malformed();
    return c.json(body, status);
  }
  const { body, status } = await answer<ForgetResponse & { ok: true }>(
    'forget',
    async () => {
      if (parseForgetRequest(raw) === null) throw bad('forget request');
      return { ok: true, ...(await game.forget(await request(null))) };
    }
  );
  return c.json(body, status);
});

api.get('/lifelist', async (c) => {
  const guest = c.req.query(GUEST_PARAM) ?? null;
  const { body, status } = await answer<LifeListResponse & { ok: true }>(
    'lifelist',
    async () => ({ ok: true, ...(await game.lifelist(await request(guest))) })
  );
  return c.json(body, status);
});

const MAX_OFFSET = 100_000;

api.get('/guide', async (c) => {
  const guest = c.req.query(GUEST_PARAM) ?? null;
  const offsetText = c.req.query('offset') ?? '0';
  const { body, status } = await answer<GuideResponse & { ok: true }>(
    'guide',
    async () => {
      if (!/^\d{1,6}$/.test(offsetText)) throw bad('offset');
      const offset = Number(offsetText);
      if (offset > MAX_OFFSET) throw bad('offset');
      return { ok: true, ...(await game.guide(await request(guest), offset)) };
    }
  );
  return c.json(body, status);
});

api.get('/guide/:day', async (c) => {
  const guest = c.req.query(GUEST_PARAM) ?? null;
  const dayText = c.req.param('day');
  const { body, status } = await answer<DayGuideResponse & { ok: true }>(
    'guide day',
    async () => {
      if (!/^\d{1,6}$/.test(dayText)) throw bad('day');
      const req = await request(guest);
      return { ok: true, ...(await game.guideDay(req, Number(dayText))) };
    }
  );
  return c.json(body, status);
});

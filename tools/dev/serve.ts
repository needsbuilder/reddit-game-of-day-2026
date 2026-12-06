// The local harness: the real game service (src/server/game) over the
// in-memory store and the fake Reddit, behind the same /api routes the
// client calls, serving the built client from dist/client.
//
//   npm run build && node tools/dev/serve.ts [--port 5178]
//
// Then open http://localhost:5178/ for the list of doors. A page's query
// chooses who is looking and which post they opened:
//   ?as=quietbracken   a logged-in player of that name (any name will do)
//   ?as=guest          a logged-out visitor
//   ?post=old          the post of an earlier day (default: today's)
// The choice is kept in a cookie, so the page's own /api calls carry it.
//
// Control routes (never part of the app):
//   /__dev/reset          rebuild the world: a lively day (see seed below)
//   /__dev/clock?advance=60000 | ?at=2026-12-09T15:00:00Z
//   /__dev/fail?n=2       the next n /api requests answer 503 unavailable
//   /__dev/slow?ms=1500   every /api request waits this long first
//   /__dev/crack          other foragers crack today's open flush
//   /__dev/crack?by=name  ...or narrow it so that name's next bite cracks it,
//                         and have them eat that bite
//   /__dev/share-as-app?on=1|0
//                         while on, Reddit posts share replies under the app's
//                         name (the server then takes them down: not-as-you)
//   /__dev/share-mode?mode=off|testers|everyone&testers=a,b
//                         the app's share settings, as `devvit settings set`
//                         would leave them (the harness starts at everyone)
//   /__dev/state          what the world holds, rules included (dev only)
//
// It imports from src/; nothing in src/ imports from here.

import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import {
  GUEST_PARAM,
  parseCallRequest,
  parseEatRequest,
  parseForgetRequest,
  parseShareRequest,
  parseStartRequest,
} from '../../src/shared/api.ts';
import type { PatchState } from '../../src/shared/api.ts';
import { parseLogEntry } from '../../src/shared/log.ts';
import type { LogEntry } from '../../src/shared/log.ts';
import { makeRng } from '../../src/shared/prng.ts';
import type { Rng } from '../../src/shared/prng.ts';
import { ruleKills } from '../../src/shared/rules.ts';
import type { Rule } from '../../src/shared/rules.ts';
import {
  foldFlush,
  guessStatus,
  judgeTasting,
  parseOpenedFlush,
  theoryRules,
} from '../../src/server/engine/index.ts';
import type { Fold, OpenedFlush } from '../../src/server/engine/index.ts';
import { createGame, GameError } from '../../src/server/game/index.ts';
import type { Game, Req } from '../../src/server/game/index.ts';
import { DAY, KEYS, LOG } from '../../src/server/game/keys.ts';
import { createFakeReddit } from '../../src/server/reddit.fake.ts';
import type { FakeReddit } from '../../src/server/reddit.fake.ts';
import type { ViewerId } from '../../src/server/reddit.ts';
import { createMemoryStore } from '../../src/server/store.memory.ts';
import type { MemoryStore } from '../../src/server/store.memory.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const DIST = join(ROOT, 'dist/client');
const PORT = Number(process.argv[process.argv.indexOf('--port') + 1] ?? '') || 5178;

const HOUR = 3_600_000;
const SALT = 'c0ffee'.repeat(11).slice(0, 64);
/** The installation's first day. */
const LAUNCH = Date.UTC(2026, 11, 3, 9);
/** The earlier day whose post is the "old post". */
const OLD_DAY_AT = Date.UTC(2026, 11, 8, 11);
/** Today, as the harness tells it. */
const TODAY_AT = Date.UTC(2026, 11, 9, 14, 20);

// --- the world ---------------------------------------------------------------------

type World = {
  clock: { now: number };
  store: MemoryStore;
  reddit: FakeReddit;
  game: Game;
  /** Day numbers of the old post and today. */
  oldDay: number;
  today: number;
  /** Players the seed made, by role, for the index page. */
  cast: Record<string, string>;
};

/** The host of the seeded avatars: one that never resolves. */
const AVATAR_HOST = 'https://avatars.invalid/snoovatar/';

const avatarOf = (name: string): string | null =>
  // Half the cast has a Snoovatar; the rest have none, as many foragers do.
  // The server keeps only https URLs, so these name a host that never
  // resolves (.invalid): opened by hand they fail to load and the client
  // draws no face, as it would for a broken one; shoot.ts answers them from
  // here (/__dev/avatar), so no request ever reaches the internet.
  name.length % 2 === 0 ? `${AVATAR_HOST}${name}.png` : null;

const makeWorld = (): World => {
  const clock = { now: LAUNCH };
  const store = createMemoryStore(() => clock.now);
  const reddit = createFakeReddit();
  reddit.snoovatar = async (name) => avatarOf(name);
  let tokens = 0;
  const game = createGame({
    store,
    reddit,
    // The first is the installation's salt, fixed so every reset makes the
    // same world; after that, lock tokens.
    random: () => {
      if (store.peekHash(KEYS.cfg)['salt'] === undefined) return SALT;
      tokens += 1;
      return `token-${tokens}-${randomBytes(4).toString('hex')}`;
    },
    sleep: (ms) =>
      new Promise((done) => {
        setTimeout(done, Math.min(ms, 20));
      }),
  });
  return { clock, store, reddit, game, oldDay: 0, today: 0, cast: {} };
};

const viewerOf = (name: string): ViewerId => ({
  uid: `t2_${name}`,
  name,
  avatar: avatarOf(name),
});

const reqAs = (w: World, viewer: ViewerId | null, post: unknown = null): Req => ({
  now: w.clock.now,
  viewer,
  post,
  guest: null,
});

const launchOf = (w: World): string => w.store.peekHash(KEYS.cfg)['launch'] ?? '';

const dayNow = async (w: World): Promise<number> =>
  (await w.game.patch(reqAs(w, null))).state.today.day;

const openedOf = (w: World, day: number, flush: number): OpenedFlush | null =>
  parseOpenedFlush(
    JSON.parse(w.store.peekHash(KEYS.day(day))[DAY.open(flush)] ?? 'null')
  );

const rowsOf = (w: World, day: number, flush: number): LogEntry[] => {
  const rows: LogEntry[] = [];
  for (const [field, text] of Object.entries(w.store.peekHash(KEYS.log(day, flush)))) {
    if (field === LOG.counter) continue;
    const row = parseLogEntry(JSON.parse(text));
    if (row !== null) rows.push(row);
  }
  return rows.sort((a, b) => a.seq - b.seq);
};

const foldOf = (w: World, day: number, flush: number): Fold | null => {
  const opened = openedOf(w, day, flush);
  return opened === null ? null : foldFlush(opened, rowsOf(w, day, flush));
};

/** One forager's sitting, played by somebody who knows the rule. */
const play = async (
  w: World,
  rng: Rng,
  name: string,
  plan: {
    bites: number;
    /** Chance of eating one the rule kills, each bite. */
    risk: number;
    call?: 'right' | 'wrong';
    /** Stop eating once this few theories stand (keeps a flush open). */
    keepAbove?: number;
    /** Eat what teaches the Log least (keeps a flush lively for longer). */
    gentle?: boolean;
  }
): Promise<PatchState> => {
  const viewer = viewerOf(name);
  let state = (await w.game.start(reqAs(w, viewer))).state;
  for (let i = 0; i < plan.bites; i++) {
    const sitting = state.sitting;
    if (sitting === null || sitting.dead || sitting.bitesLeft === 0) break;
    const opened = openedOf(w, state.today.day, sitting.flush);
    if (opened === null) break;
    if (plan.keepAbove !== undefined && state.flush.standing <= plan.keepAbove) break;
    const left = sitting.hand.filter((id) => !sitting.bites.some((b) => b.species === id));
    const deadly = left.filter((id) => ruleKills(opened.rule, id));
    const safe = left.filter((id) => !ruleKills(opened.rule, id));
    const pool = rng.next() < plan.risk && deadly.length > 0 ? deadly : safe.length > 0 ? safe : deadly;
    let species = pool[rng.int(pool.length)];
    if (plan.gentle === true) {
      const before = foldOf(w, state.today.day, sitting.flush);
      const rows = rowsOf(w, state.today.day, sitting.flush);
      let best = -1;
      for (const candidate of pool) {
        if (before === null) break;
        const row = judgeTasting({
          rule: opened.rule,
          before,
          seq: 10_000,
          who: { uid: viewer.uid, name: viewer.name },
          species: candidate,
          ts: w.clock.now,
        });
        const left = foldFlush(opened, [...rows, row]).standing.count;
        if (left > best) {
          best = left;
          species = candidate;
        }
      }
    }
    if (species === undefined) break;
    w.clock.now += 2 * 60_000 + rng.int(4 * 60_000);
    state = (await w.game.eat(reqAs(w, viewer), { species, day: state.today.day, flush: sitting.flush })).state;
  }
  const sitting = state.sitting;
  if (
    plan.call !== undefined &&
    sitting !== null &&
    !sitting.called &&
    !sitting.flushCracked &&
    // A wrong call strikes one theory: never the one that would crack it.
    (plan.call === 'right' || state.flush.standing >= 4)
  ) {
    const fold = foldOf(w, state.today.day, sitting.flush);
    const opened = openedOf(w, state.today.day, sitting.flush);
    if (fold !== null && opened !== null) {
      let guess: Rule | null = plan.call === 'right' ? opened.rule : null;
      if (guess === null) {
        const standing = theoryRules(fold.tier).filter(
          (rule) => guessStatus(fold, rule) === 'standing' && JSON.stringify(rule) !== JSON.stringify(opened.rule)
        );
        guess = standing[rng.int(standing.length)] ?? null;
      }
      if (guess !== null) {
        w.clock.now += 2 * 60_000;
        state = (await w.game.call(reqAs(w, viewer), { rule: guess, day: state.today.day, flush: sitting.flush })).state;
      }
    }
  }
  return state;
};

const CAST = [
  'dampsocks',
  'hollyhock_june',
  'saltmarsh_ian',
  'BogMyrtle',
  'marrowfat',
  'fernwhistle',
  'toadstool_tom',
  'mossbank',
  'lichen_lou',
  'puffball_pete',
  'chanterelle_kay',
  'wet_boots',
  'spore_print',
  'inkcap_ivy',
  'gillwatcher',
  'hedgerow_hal',
  'damson_dee',
  'tawny_owlet',
  'brackenfold',
  'mildew_mo',
];

/** Play foragers on today's open flush until it cracks. */
const crackFlush = async (w: World, rng: Rng, names: string[]): Promise<void> => {
  const day = await dayNow(w);
  const start = (await w.game.patch(reqAs(w, null))).state.flush.flush;
  for (const name of names) {
    const state = await play(w, rng, name, { bites: 3, risk: 0.35 });
    const fold = foldOf(w, day, start);
    if (fold?.cracked === true || state.flush.flush !== start) return;
  }
};

/**
 * Bring today's open flush down to two standing theories with fresh
 * foragers who never crack it themselves, then have `name` (who must have
 * sat down to it already) eat the one mushroom of their hand that leaves a
 * single theory: their own tasting cracks it. False if their hand has no
 * such mushroom by then.
 */
const crackBy = async (w: World, name: string): Promise<boolean> => {
  const viewer = viewerOf(name);
  const day = await dayNow(w);
  const mine = (await w.game.patch(reqAs(w, viewer))).state.sitting;
  if (mine === null) return false;
  const opened = openedOf(w, day, mine.flush);
  if (opened === null) return false;
  /** Theories left if `who` ate `species` now. */
  const leftAfter = (who: ViewerId, species: number): number => {
    const rows = rowsOf(w, day, mine.flush);
    const row = judgeTasting({
      rule: opened.rule,
      before: foldFlush(opened, rows),
      seq: 10_000,
      who: { uid: who.uid, name: who.name },
      species,
      ts: w.clock.now,
    });
    return foldFlush(opened, [...rows, row]).standing.count;
  };
  for (let k = 0; k < 80; k++) {
    const sitting = (await w.game.patch(reqAs(w, viewer))).state.sitting;
    if (sitting === null || sitting.dead || sitting.bitesLeft === 0) return false;
    const uneaten = sitting.hand.filter((id) => !sitting.bites.some((b) => b.species === id));
    // One that cracks it, and that they live through if there is one.
    const cracks = uneaten.filter((id) => leftAfter(viewer, id) === 1);
    const cracking = cracks.find((id) => !ruleKills(opened.rule, id)) ?? cracks[0];
    if (cracking !== undefined) {
      w.clock.now += 60_000;
      await w.game.eat(reqAs(w, viewer), { species: cracking, day, flush: sitting.flush });
      return true;
    }
    // Somebody else narrows it, never to one.
    const other = viewerOf(`narrower_${k}`);
    const theirs = (await w.game.start(reqAs(w, other))).state.sitting;
    if (theirs === null || theirs.flush !== mine.flush) return false;
    let best: number | null = null;
    let bestLeft = Infinity;
    for (const id of theirs.hand) {
      const left = leftAfter(other, id);
      if (left >= 2 && left < bestLeft) {
        best = id;
        bestLeft = left;
      }
    }
    if (best === null) continue;
    w.clock.now += 60_000;
    await w.game.eat(reqAs(w, other), { species: best, day, flush: theirs.flush });
  }
  return false;
};

/**
 * A lively day: an installation four days old, yesterday's post with a
 * cracked first flush, and today with a cracked first flush (its page), a
 * second flush with 8 to 14 lines in its Log (old-timers, deaths, a wrong
 * call and a right one), a returning player whose sitting is done, and a
 * player whose flush cracked while they were chewing.
 */
const seed = async (): Promise<World> => {
  const w = makeWorld();
  const rng = makeRng('harness');
  await w.game.ensureInstalled(w.clock.now);
  await w.game.ensureToday(w.clock.now);

  // Yesterday: its own post, a flush cracked, then a few on the next.
  w.clock.now = OLD_DAY_AT;
  await w.game.ensureToday(w.clock.now);
  w.oldDay = await dayNow(w);
  await crackFlush(w, rng, CAST.slice(0, 16).map((n) => `${n}`));

  // Today.
  w.clock.now = TODAY_AT - 6 * HOUR;
  await w.game.ensureToday(w.clock.now);
  w.today = await dayNow(w);
  // Somebody sits down to the first flush and eats one safe mushroom...
  await play(w, rng, 'latecomer', { bites: 1, risk: 0 });
  // ...and later the others crack it under them.
  w.clock.now = TODAY_AT - 2 * HOUR;
  await crackFlush(w, rng, [...CAST].reverse());

  // The second flush: the old-timers have had their morning, then a handful
  // of foragers in the last hour, one wrong call, never cracked.
  w.clock.now = Math.max(w.clock.now, TODAY_AT - HOUR);
  const second = (await w.game.patch(reqAs(w, null))).state.flush;
  const lively: [string, Parameters<typeof play>[3]][] = [
    ['saltmarsh_ian', { bites: 1, risk: 1, keepAbove: 12, gentle: true }],
    ['dampsocks', { bites: 2, risk: 0, keepAbove: 8, gentle: true }],
    ['hollyhock_june', { bites: 2, risk: 0.3, call: 'wrong', keepAbove: 8, gentle: true }],
    // Done for the day: one bite, then a wrong call.
    ['bramblewick', { bites: 1, risk: 0, call: 'wrong', keepAbove: 6, gentle: true }],
    ['BogMyrtle', { bites: 1, risk: 0, keepAbove: 8, gentle: true }],
  ];
  for (const [name, plan] of lively) {
    const fold = foldOf(w, w.today, second.flush);
    const lines = fold === null ? 0 : fold.entries.length;
    if (lines >= 13) break;
    await play(w, rng, name, plan);
  }
  w.clock.now = Math.max(w.clock.now + 5 * 60_000, TODAY_AT);
  w.cast = {
    'a first visit': 'quietbracken',
    'a returning player, sitting done': 'bramblewick',
    'cracked while chewing': 'latecomer',
    'another player mid-day': 'BogMyrtle',
  };
  return w;
};

let world = await seed();

// --- the routes, as src/server/routes/api.ts has them ---------------------------------

const MESSAGES: Record<string, string> = {
  'bad-request': 'That request made no sense to the patch.',
  busy: 'One thing at a time. Try again in a moment.',
  unavailable: 'The patch is out of reach just now. Try again in a moment.',
};
const STATUS: Record<string, 400 | 409 | 503> = {
  'bad-request': 400,
  busy: 409,
  unavailable: 503,
};

let failNext = 0;
let slowMs = 0;
let shareAsApp = false;

const answer = async (c: Context, work: () => Promise<object>) => {
  if (slowMs > 0) await new Promise((done) => setTimeout(done, slowMs));
  if (failNext > 0) {
    failNext -= 1;
    return c.json({ ok: false, code: 'unavailable', message: MESSAGES['unavailable'] }, 503);
  }
  try {
    return c.json({ ok: true, ...(await work()) });
  } catch (error) {
    const code = error instanceof GameError ? error.code : 'unavailable';
    if (!(error instanceof GameError)) console.error('[dev] route failed', error);
    return c.json(
      { ok: false, code, message: MESSAGES[code] ?? 'It went wrong.' },
      STATUS[code] ?? 503
    );
  }
};

const viewerFrom = (c: Context): ViewerId | null => {
  const as = getCookie(c, 'dev_as') ?? 'quietbracken';
  return as === 'guest' ? null : viewerOf(as);
};

const cardFor = (which: string): unknown => {
  const day = which === 'old' ? world.oldDay : world.today;
  return world.reddit.posts.find((p) => p.card.day === day)?.card ?? null;
};

const postFrom = (c: Context): unknown => cardFor(getCookie(c, 'dev_post') ?? 'today');

const reqFrom = (c: Context, guest: string | null): Req => ({
  now: world.clock.now,
  viewer: viewerFrom(c),
  post: postFrom(c),
  guest,
});

/** A body that is not JSON: answered 400 before the game is asked anything. */
const MALFORMED: unique symbol = Symbol('malformed');

// As src/server/routes/api.ts reads it: an empty body is absent (undefined),
// one that does not parse is malformed.
const bodyOf = async (c: Context): Promise<unknown> => {
  let text: string;
  try {
    text = await c.req.text();
  } catch {
    return MALFORMED;
  }
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return MALFORMED;
  }
};

const bad = (what: string) => new GameError('bad-request', `bad ${what}`);

const app = new Hono();

app.get('/api/patch', (c) =>
  answer(c, () => world.game.patch(reqFrom(c, c.req.query(GUEST_PARAM) ?? null)))
);
app.post('/api/sitting/start', async (c) => {
  const raw = await bodyOf(c);
  return answer(c, async () => {
    if (raw === MALFORMED) throw bad('body');
    const parsed = parseStartRequest(raw);
    if (parsed === null) throw bad('start request');
    return world.game.start(reqFrom(c, parsed.guest));
  });
});
app.post('/api/eat', async (c) => {
  const raw = await bodyOf(c);
  return answer(c, async () => {
    const parsed = raw === MALFORMED ? null : parseEatRequest(raw);
    if (parsed === null) throw bad('eat request');
    return world.game.eat(reqFrom(c, parsed.guest), parsed);
  });
});
app.post('/api/call', async (c) => {
  const raw = await bodyOf(c);
  return answer(c, async () => {
    const parsed = raw === MALFORMED ? null : parseCallRequest(raw);
    if (parsed === null) throw bad('call request');
    return world.game.call(reqFrom(c, null), parsed);
  });
});
app.post('/api/share', async (c) => {
  const raw = await bodyOf(c);
  return answer(c, async () => {
    const parsed = raw === MALFORMED ? null : parseShareRequest(raw);
    if (parsed === null) throw bad('share request');
    return world.game.share(reqFrom(c, null), parsed);
  });
});
app.post('/api/forget', async (c) => {
  const raw = await bodyOf(c);
  return answer(c, async () => {
    if (raw === MALFORMED || parseForgetRequest(raw) === null) throw bad('forget request');
    return world.game.forget(reqFrom(c, null));
  });
});
app.get('/api/lifelist', (c) =>
  answer(c, () => world.game.lifelist(reqFrom(c, c.req.query(GUEST_PARAM) ?? null)))
);
app.get('/api/guide', (c) => {
  const offset = c.req.query('offset') ?? '0';
  return answer(c, async () => {
    if (!/^\d{1,6}$/.test(offset)) throw bad('offset');
    return world.game.guide(reqFrom(c, c.req.query(GUEST_PARAM) ?? null), Number(offset));
  });
});
app.get('/api/guide/:day', (c) => {
  const day = c.req.param('day');
  return answer(c, async () => {
    if (!/^\d{1,6}$/.test(day)) throw bad('day');
    return world.game.guideDay(reqFrom(c, c.req.query(GUEST_PARAM) ?? null), Number(day));
  });
});

// --- dev control ------------------------------------------------------------------------

app.get('/__dev/reset', async (c) => {
  world = await seed();
  failNext = 0;
  slowMs = 0;
  shareAsApp = false;
  return c.json({ ok: true, today: world.today, oldDay: world.oldDay, cast: world.cast });
});
app.get('/__dev/clock', (c) => {
  const advance = Number(c.req.query('advance') ?? '0');
  const at = c.req.query('at');
  if (at !== undefined && !Number.isNaN(Date.parse(at))) world.clock.now = Date.parse(at);
  else if (Number.isFinite(advance)) world.clock.now += advance;
  return c.json({ now: new Date(world.clock.now).toISOString() });
});
app.get('/__dev/fail', (c) => {
  failNext = Number(c.req.query('n') ?? '1') || 0;
  return c.json({ failNext });
});
app.get('/__dev/crack', async (c) => {
  const by = c.req.query('by');
  if (by !== undefined) return c.json({ ok: await crackBy(world, by) });
  const before = (await world.game.patch(reqAs(world, null))).state.flush.flush;
  await crackFlush(
    world,
    makeRng('crack'),
    Array.from({ length: 40 }, (_, i) => `cracker_${i}`)
  );
  const after = (await world.game.patch(reqAs(world, null))).state.flush.flush;
  return c.json({ ok: after !== before, flush: after });
});
app.get('/__dev/share-as-app', (c) => {
  shareAsApp = c.req.query('on') === '1';
  world.reddit.setRepliesAsApp(shareAsApp);
  return c.json({ shareAsApp });
});
app.get('/__dev/share-mode', (c) => {
  const mode = c.req.query('mode') ?? 'everyone';
  const testers = c.req.query('testers') ?? '';
  world.reddit.setSettings({ shareMode: mode, shareTesters: testers });
  return c.json({ shareMode: mode, shareTesters: testers });
});
app.get('/__dev/slow', (c) => {
  slowMs = Number(c.req.query('ms') ?? '0') || 0;
  return c.json({ slowMs });
});
app.get('/__dev/state', (c) => {
  const days: Record<string, unknown> = {};
  for (const day of [world.oldDay, world.today]) {
    const flushes: unknown[] = [];
    for (let flush = 1; openedOf(world, day, flush) !== null; flush++) {
      const fold = foldOf(world, day, flush);
      flushes.push({
        flush,
        rule: openedOf(world, day, flush)?.rule,
        standing: fold?.standing.count,
        cracked: fold?.cracked,
        lines: fold?.entries.length,
        steps: fold?.entries.map((e, i) => `${e.who.name}:${e.kind}:${fold.steps[i]?.standingBefore}-${fold.steps[i]?.eliminated}`),
      });
    }
    const practice = parseOpenedFlush(
      JSON.parse(world.store.peekHash(KEYS.day(day))[DAY.practice] ?? 'null')
    );
    days[String(day)] = flushes;
    days[`${day}:practice`] = practice === null ? null : practice.rule;
  }
  return c.json({
    now: new Date(world.clock.now).toISOString(),
    launch: launchOf(world),
    today: world.today,
    oldDay: world.oldDay,
    cast: world.cast,
    posts: world.reddit.posts.map((p) => ({ id: p.id, card: p.card })),
    // Share replies still up, as Reddit holds them.
    replies: world.reddit.comments
      .filter((r) => r.asUser && !world.reddit.deleted.includes(r.id))
      .map((r) => ({ id: r.id, author: r.author, text: r.text })),
    days,
  });
});
app.get('/__dev/context.js', (c) => {
  const card = cardFor(c.req.query('post') ?? getCookie(c, 'dev_post') ?? 'today');
  const script = `globalThis.devvit = { context: ${JSON.stringify({
    postId: 't3_harness',
    postData: card,
    subredditName: 'ProbablyEdible',
    appName: 'probably-edible',
  })} };\n`;
  return c.body(script, 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
});
app.get('/__dev/avatar/:file', (c) => {
  const name = c.req.param('file').replace(/\.svg$/, '');
  const hue = [...name].reduce((h, ch) => h + ch.charCodeAt(0), 0) % 40;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 48"><rect width="40" height="48" fill="hsl(${30 + hue} 30% 82%)"/><circle cx="20" cy="18" r="9" fill="hsl(${20 + hue} 25% 45%)"/><path d="M5 48c2-12 8-17 15-17s13 5 15 17z" fill="hsl(${20 + hue} 25% 40%)"/></svg>`;
  return c.body(svg, 200, { 'content-type': 'image/svg+xml' });
});

// --- the built client --------------------------------------------------------------------

// Browsers ask for one on every page; the client has none. Answered so the
// shooter's console stays clean without hiding real failures.
app.get('/favicon.ico', (c) => c.body(null, 204));

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

const index = (): string => {
  const links: [string, string][] = [
    ['Feed card, today', '/splash.html?as=quietbracken'],
    ['Feed card, an earlier day', '/splash.html?as=quietbracken&post=old'],
    ['Game, a first visit', '/game.html?as=quietbracken'],
    ['Game, a guest', '/game.html?as=guest'],
    ['Game, sitting done', '/game.html?as=bramblewick'],
    ['Game, cracked while chewing', '/game.html?as=latecomer'],
    ['Game, from an earlier day', '/game.html?as=quietbracken&post=old'],
    ['Share: replies posted as the app (on)', '/__dev/share-as-app?on=1'],
    ['Share: replies posted as the player (off)', '/__dev/share-as-app?on=0'],
    ['Share switched off', '/__dev/share-mode?mode=off'],
    ['Share for testers only (bramblewick)', '/__dev/share-mode?mode=testers&testers=u/bramblewick'],
    ['Share for everyone', '/__dev/share-mode?mode=everyone'],
    ['World state', '/__dev/state'],
    ['Reset the world', '/__dev/reset'],
  ];
  return `<!doctype html><meta charset="utf-8"><title>Probably Edible harness</title>
<style>body{font:16px/1.5 Georgia,serif;margin:2rem;max-width:40rem}a{color:#2b2017}</style>
<h1>Probably Edible, local harness</h1><p>Any <code>?as=name</code> is a player of that name; <code>?as=guest</code> is logged out.</p>
<ul>${links.map(([t, h]) => `<li><a href="${h}">${t}</a></li>`).join('')}</ul>`;
};

app.get('*', async (c) => {
  const path = new URL(c.req.url).pathname;
  if (path === '/') return c.html(index());
  const file = normalize(join(DIST, path));
  if (!file.startsWith(DIST)) return c.text('no', 404);
  let data: Buffer;
  try {
    data = await readFile(file);
  } catch {
    return c.text('not found', 404);
  }
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  if (extname(file) !== '.html') {
    return c.body(new Uint8Array(data), 200, { 'content-type': type, 'cache-control': 'no-store' });
  }
  const as = c.req.query('as');
  const post = c.req.query('post');
  if (as !== undefined) setCookie(c, 'dev_as', as, { path: '/' });
  if (post !== undefined || as !== undefined) setCookie(c, 'dev_post', post ?? 'today', { path: '/' });
  // The context Reddit would put on the page, before the app's own script.
  // A cookie set on this very response is not on its request yet, so the
  // context script is told the post directly.
  const which = post ?? getCookie(c, 'dev_post') ?? 'today';
  const html = data
    .toString('utf8')
    .replace('<head>', `<head><script src="/__dev/context.js?post=${which}"></script>`);
  return c.body(html, 200, { 'content-type': type, 'cache-control': 'no-store' });
});

serve({ fetch: app.fetch, port: PORT });
console.log(`harness on http://localhost:${PORT}/ (today is day ${world.today}, the old post day ${world.oldDay})`);

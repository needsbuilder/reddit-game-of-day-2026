// The game service: everything the routes call. It is written against the
// Store and Reddit ports, a clock passed in with each request, and the rule
// engine. Nothing in this folder imports Devvit.
//
//   keys.ts     every Redis key, documented
//   records.ts  what is stored besides the Log, and its parsers
//   patch.ts    the pass each request begins with (cfg, today's flush, the
//               old-timers' drip, closing a cracked flush, opening the next)
//   read.ts     the PatchState for one viewer
//   state.ts    what a client may see, built from folds (pure)
//   play.ts     start a sitting, eat, call it
//   share.ts    the share reply, and taking down one Reddit posted under the
//               app's name
//   switch.ts   whether sharing is switched on for a viewer (app settings)
//   forget.ts   taking a player's name out of the Log
//   guest.ts    logged-out visitors
//   player.ts   a player's seat, lock and derived numbers
//   daily.ts    the daily post and its pinned comment
//   deletions.ts  the delete triggers: forgetting what a deleted post or
//               comment left in the store
//   guide.ts    the life list and the Field Guide
//   persist.ts  retrying a write that records what Reddit has just made
//
// Design decisions that are the server's own (the rest are the lead's D1 to
// D10, see the engine's header):
//   - The day's first flush is dated from midnight UTC whenever it is first
//     asked for (patch.ts, ensureOpen).
//   - The stored page of a cracked flush names nobody; honours' names expire
//     with the day (keys.ts).
//   - A call needs a sitting: the sitting is what says which flush is meant.
//   - Guests play the day's practice flush (guest.ts), never today's flush,
//     and are told its rule once their practice sitting is over.
//   - Once Reddit posts a share reply under the app's name, the reply is
//     deleted and shares stay off for everyone for six hours (share.ts).
//   - Sharing is off unless the app's global settings switch it on (for
//     named testers or everyone): before Reddit approves the app's user
//     actions, a reply would be posted under the app's name (switch.ts).
//   - Every action names the day and flush of the sitting the page shows;
//     anything else is 'stale' and does nothing (play.ts, share.ts).
//   - A post or pinned comment a moderator removed is not made again by a
//     robot, only from the moderators' menu (deletions.ts, daily.ts).

import type {
  CallOutcome,
  DayGuide,
  EatOutcome,
  GuideLine,
  LifeListRow,
  PatchState,
  ShareOutcome,
} from '../../shared/api.ts';
import { ensureToday, openTestPost } from './daily.ts';
import type { Asker, Today } from './daily.ts';
import { commentDeleted, postDeleted } from './deletions.ts';
import type { Deleted, DeletedComment, DeletedPost } from './deletions.ts';
import { forget } from './forget.ts';
import { dayGuide, guideLines, lifeList } from './guide.ts';
import { ensureCfg } from './patch.ts';
import type { Deps } from './patch.ts';
import { call, eat, startSitting } from './play.ts';
import type { CallMove, EatMove, ShareMove } from './play.ts';
import { share } from './share.ts';
import { readState } from './read.ts';
import type { Req } from './read.ts';

export { GameError, describeError } from './errors.ts';
export type { Asker, Today } from './daily.ts';
export type { Deleted, DeletedComment, DeletedPost } from './deletions.ts';
export type { CallMove, EatMove, ShareMove } from './play.ts';
export type { Deps } from './patch.ts';
export type { Req } from './read.ts';

export type Game = {
  /** GET /api/patch */
  patch(req: Req): Promise<{ state: PatchState }>;
  /** POST /api/sitting/start */
  start(req: Req): Promise<{ state: PatchState }>;
  /** POST /api/eat (a parsed EatRequest will do as the move) */
  eat(req: Req, move: EatMove): Promise<{ state: PatchState; eat: EatOutcome }>;
  /** POST /api/call (a parsed CallRequest) */
  call(
    req: Req,
    move: CallMove
  ): Promise<{ state: PatchState; call: CallOutcome }>;
  /** POST /api/share (a parsed ShareRequest) */
  share(
    req: Req,
    move: ShareMove
  ): Promise<{ state: PatchState; share: ShareOutcome }>;
  /** POST /api/forget */
  forget(req: Req): Promise<{ state: PatchState; forgot: number }>;
  /** GET /api/lifelist */
  lifelist(req: Req): Promise<{ state: PatchState; lifelist: LifeListRow[] }>;
  /** GET /api/guide */
  guide(
    req: Req,
    offset: number
  ): Promise<{ state: PatchState; lines: GuideLine[]; next: number | null }>;
  /** GET /api/guide/:day */
  guideDay(
    req: Req,
    day: number
  ): Promise<{ state: PatchState; guide: DayGuide }>;
  /**
   * The cron jobs and the install trigger ('auto'), the moderators' menu
   * ('menu': also makes again what a moderator's removal held).
   */
  ensureToday(now: number, asker?: Asker): Promise<Today>;
  /** The upgrade trigger: the installation record and nothing else. */
  ensureInstalled(now: number): Promise<void>;
  /** The moderators' menu, for the demo subreddit. */
  openTestPost(now: number): Promise<{ id: string; url: string }>;
  /** The post-delete trigger. Safe to repeat; never posts. */
  postDeleted(now: number, deleted: DeletedPost): Promise<Deleted>;
  /** The comment-delete trigger. Safe to repeat; never posts. */
  commentDeleted(now: number, deleted: DeletedComment): Promise<Deleted>;
};

export const createGame = (deps: Deps): Game => ({
  patch: async (req) => ({ state: await readState(deps, req) }),
  start: async (req) => ({ state: await startSitting(deps, req) }),
  eat: (req, move) => eat(deps, req, move),
  call: (req, move) => call(deps, req, move),
  share: (req, move) => share(deps, req, move),
  forget: (req) => forget(deps, req),
  // The state is read first: reading it is also what finishes anything an
  // earlier request of this player left undone (the life list included).
  lifelist: async (req) => {
    const state = await readState(deps, req);
    const lifelist = await lifeList(deps, req.viewer?.uid ?? null, req.now);
    return { state, lifelist };
  },
  guide: async (req, offset) => {
    const state = await readState(deps, req);
    return { state, ...(await guideLines(deps, offset, req.now)) };
  },
  guideDay: async (req, day) => {
    const guide = await dayGuide(deps, day, req.now, req.viewer?.uid ?? null);
    return { state: await readState(deps, req), guide };
  },
  ensureToday: (now, asker) => ensureToday(deps, now, asker),
  ensureInstalled: async (now) => {
    await ensureCfg(deps, now);
  },
  openTestPost: (now) => openTestPost(deps, now),
  postDeleted: (now, deleted) => postDeleted(deps, now, deleted),
  commentDeleted: (now, deleted) => commentDeleted(deps, now, deleted),
});

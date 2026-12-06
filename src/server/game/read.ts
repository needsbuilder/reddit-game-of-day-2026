// GET /api/patch, and the last step of every other route: put today's patch
// in order (patch.ts), read what this viewer needs, and assemble the
// PatchState. Cheap enough to call every few seconds: about a dozen reads,
// and no writes once the patch and the viewer are in order. Only the latest
// few of today's pages are read (pages:{d}), however many there are.
//
// A read also finishes what an earlier request of the same player left
// undone: their numbers (player.ts, settlePlayer) and their name for the
// day's Log. Both are housekeeping. If the store refuses the writes, the read
// is served without them and the next one tries again.

import type {
  BoardRow,
  FlushState,
  Page,
  PatchState,
  SittingState,
  StreakState,
} from '../../shared/api.ts';
import {
  MAX_PAGES_IN_STATE,
  encodeGuest,
  parsePostCard,
} from '../../shared/api.ts';
import { OLD_TIMERS } from '../../shared/oldtimers.ts';
import {
  GUEST_UID,
  dateOfDay,
  flushTier,
  foldFlush,
  sittingOf,
} from '../engine/index.ts';
import type { ViewerId } from '../reddit.ts';
import { describeError } from './errors.ts';
import { practiceOf, seatGuest } from './guest.ts';
import { DAY, FORAGER, KEYS, NAMES, PAGES, PLACEHOLDER, SIT } from './keys.ts';
import { loadPatch } from './patch.ts';
import type { Deps, Patch } from './patch.ts';
import {
  daysOwed,
  owesSettling,
  readSeat,
  saveFace,
  settlePlayer,
  tryLock,
} from './player.ts';
import type { Seat } from './player.ts';
import { shareSwitchOn } from './switch.ts';
import {
  NO_TOTALS,
  asAppCooling,
  parseFace,
  parseHonourNames,
  parsePageRecord,
  parseUserState,
  shareStanding,
} from './records.ts';
import type { PageRecord, UserState } from './records.ts';
import {
  flushState,
  pageOf,
  playerSittingState,
  sittingState,
  streakState,
  unnameFlush,
  unnamePage,
  unnamerFor,
  weekdayName,
} from './state.ts';
import type { Unnamer } from './state.ts';

/** What every request brings with it. */
export type Req = {
  /** The clock, epoch ms. The day is worked out from this and nothing else. */
  now: number;
  /** null for a logged-out visitor. */
  viewer: ViewerId | null;
  /** The postData of the post being looked at, unparsed. */
  post: unknown;
  /** A guest's token, as sent. Ignored for a logged-in viewer. */
  guest: string | null;
};

const BOARD_SIZE = 10;

/**
 * A day's stored pages (pages:{d}, read whole), oldest first, with their
 * honours' names as `unname` lets the viewer see them.
 */
export const pagesOf = (
  day: number,
  stored: Record<string, string>,
  names: Record<string, string>,
  unname: Unnamer
): Page[] => {
  const records: PageRecord[] = [];
  for (const text of Object.values(stored)) {
    const record = parsePageRecord(text);
    if (record !== null) records.push(record);
  }
  return records
    .sort((a, b) => a.flush - b.flush)
    .map((record) =>
      unnamePage(
        pageOf(
          day,
          record,
          parseHonourNames(names[NAMES.honours(record.flush)])
        ),
        unname
      )
    );
};

/**
 * The latest pages of a day, up to and including flush `last`, oldest first:
 * at most MAX_PAGES_IN_STATE, read one by one so that a day of many cracks
 * costs a request no more than a day of few.
 */
export const latestPages = async (
  deps: Deps,
  day: number,
  last: number
): Promise<PageRecord[]> => {
  const flushes: number[] = [];
  for (let f = last; f >= 1 && f > last - MAX_PAGES_IN_STATE; f--) {
    flushes.unshift(f);
  }
  const texts = await Promise.all(
    flushes.map((f) => deps.store.hGet(KEYS.pages(day), PAGES.flush(f)))
  );
  const records: PageRecord[] = [];
  for (const text of texts) {
    const record = parsePageRecord(text);
    if (record !== null) records.push(record);
  }
  return records;
};

const countOf = (text: string | undefined): number =>
  text !== undefined && /^\d{1,9}$/.test(text) ? Number(text) : 0;

// The player's numbers, brought up to date if they are owed anything and the
// lock can be had. `locked`: the caller holds the player's lock already (an
// eat, a call, a share). Otherwise the lock is tried for, and a read that
// finds it taken leaves the work to whoever holds it.
const settled = async (
  deps: Deps,
  patch: Patch,
  viewer: ViewerId,
  seat: Seat | null,
  user: UserState,
  pastSitting: boolean,
  now: number,
  locked: boolean
): Promise<UserState> => {
  const owes = owesSettling({
    user,
    today: patch.day,
    sitting: seat === null ? null : sittingOf(seat.view.fold, viewer.uid),
    pastSitting,
  });
  if (!owes) return user;
  try {
    if (locked) {
      return await settlePlayer(deps, patch, viewer.uid, seat, now, false);
    }
    const release = await tryLock(deps, viewer.uid, now);
    if (release === null) return user;
    try {
      return await settlePlayer(deps, patch, viewer.uid, seat, now, true);
    } finally {
      await release();
    }
  } catch (error) {
    console.error(
      `[read] a player's numbers were not brought up to date: ${describeError(error)}`
    );
    return user;
  }
};

/** What a read gives an action besides the state: the viewer's seat. */
export type Reading = {
  state: PatchState;
  /** A logged-in viewer's seat, exactly as the state shows it. */
  seat: Seat | null;
  /** Who this viewer may be shown (forgotten foragers under their handle). */
  unname: Unnamer;
};

/**
 * The complete state for one viewer, as of now, and the seat it was built
 * from. `locked` says the caller holds the viewer's lock.
 */
export const readFull = async (
  deps: Deps,
  req: Req,
  locked: boolean
): Promise<Reading> => {
  const { store } = deps;
  const patch = await loadPatch(deps, req.now);
  const { cfg, day, meta, open } = patch;
  const { viewer } = req;
  // A forgotten forager's account id reaches nobody but themselves.
  const unname = unnamerFor(cfg.salt, day, viewer?.uid ?? null);

  // Every flush before the open one is closed and has its page.
  const [names, counts, records] = await Promise.all([
    store.hGetAll(KEYS.names(day)),
    store.hGetAll(KEYS.oldTimerCounts),
    latestPages(deps, day, open.flush - 1),
  ]);

  let sitting: SittingState | null = null;
  let streak: StreakState | null = null;
  let guest: string | null = null;
  let seat: Seat | null = null;
  let practice: FlushState | null = null;
  if (viewer !== null) {
    const [found, shareMark, userText, cooldown] = await Promise.all([
      readSeat(deps, patch, viewer.uid),
      store.hGet(KEYS.sittings(day), SIT.share(viewer.uid)),
      store.get(KEYS.user(viewer.uid)),
      store.get(KEYS.asApp),
    ]);
    seat = found;
    let user = parseUserState(userText);
    // Only on the first visit of a day, and for those who have no record:
    // did they sit down on a day that may not be in their numbers yet?
    const past = await Promise.all(
      daysOwed(user, day).map((owed) =>
        store.hGet(KEYS.sittings(owed), SIT.sitting(viewer.uid))
      )
    );
    // Whatever an earlier request of theirs left undone is finished here.
    user = await settled(
      deps,
      patch,
      viewer,
      seat,
      user,
      past.some((record) => record !== undefined),
      req.now,
      locked
    );
    if (seat !== null) {
      const field = NAMES.forager(viewer.uid);
      if (names[field] === undefined) {
        try {
          names[field] = await saveFace(deps, patch, viewer, req.now, false);
        } catch (error) {
          console.error(
            `[read] a forager's name was not saved: ${describeError(error)}`
          );
        }
      }
      const share = shareStanding(shareMark);
      // Where the reply would go is up and pinned, Reddit is not posting
      // replies under the app's name just now (share.ts), and the switch is
      // on for this player: read last, and only if all the rest says yes.
      const something =
        sittingOf(seat.view.fold, viewer.uid).eaten.length > 0 ||
        sittingOf(seat.view.fold, viewer.uid).called;
      const mayShare =
        something &&
        share === 'none' &&
        meta[DAY.comment] !== undefined &&
        meta[DAY.pinned] === '1' &&
        !asAppCooling(cooldown, req.now) &&
        (await shareSwitchOn(deps, viewer.name));
      sitting = playerSittingState({
        view: seat.view,
        closed: seat.closed,
        hand: seat.record.hand,
        uid: viewer.uid,
        share,
        mayShare,
        day,
        user,
      });
    }
    streak = streakState(user, day);
  } else {
    // A guest plays the practice flush, with their own bites as its Log.
    const guestSeat = await seatGuest(deps, patch, req.guest);
    if (guestSeat !== null) {
      guest = encodeGuest(guestSeat.token);
      practice = flushState(guestSeat.view);
      sitting = sittingState({
        practice: true,
        view: guestSeat.view,
        closed: false,
        hand: guestSeat.hand,
        uid: GUEST_UID,
        sitting: guestSeat.sitting,
        bites: guestSeat.bites,
        call: null,
        mayCall: false,
        shared: false,
        sharePending: false,
        canShare: false,
        shareText: null,
      });
    } else {
      const opened = await practiceOf(deps, patch);
      practice = flushState({
        flush: 1,
        opened,
        rows: [],
        fold: foldFlush(opened, []),
      });
    }
  }

  // Read after the sync above, so a player's own new score is on it. One
  // more than is shown, for the placeholder that sits at the bottom.
  const ranked = await store.zRange(KEYS.board(day), 0, BOARD_SIZE, {
    by: 'rank',
    reverse: true,
  });
  const top = ranked
    .filter(({ member }) => member !== PLACEHOLDER)
    .slice(0, BOARD_SIZE);

  const flush = unnameFlush(flushState(open, patch.closing), unname);
  const pages = records.map((record) =>
    unnamePage(
      pageOf(day, record, parseHonourNames(names[NAMES.honours(record.flush)])),
      unname
    )
  );
  // The day's running totals, as of the latest page.
  const before = records[records.length - 1]?.dayTotals ?? NO_TOTALS;
  const faceOf = (uid: string) => parseFace(names[NAMES.forager(uid)]);
  const board: BoardRow[] = top.map(({ member, score }) => ({
    ...unname({ uid: member, name: faceOf(member)?.name ?? FORAGER }),
    points: score,
  }));

  // Avatars only for the foragers this state shows, keyed as it shows them:
  // a handle has no face (a forgotten forager's avatar is gone anyway).
  const shown = new Set<string>();
  for (const line of [...flush.seeds, ...flush.log]) shown.add(line.who.uid);
  for (const row of board) shown.add(row.uid);
  for (const page of pages) {
    for (const who of [page.honours.canary?.who, page.honours.calledIt?.who]) {
      if (who !== null && who !== undefined) shown.add(who.uid);
    }
  }
  const faces: Record<string, string> = {};
  for (const uid of shown) {
    const avatar = faceOf(uid)?.avatar;
    if (avatar !== null && avatar !== undefined) faces[uid] = avatar;
  }

  const date = dateOfDay(cfg.launch, day);
  const card = parsePostCard(req.post);
  const postUrl = meta[DAY.post] === undefined ? undefined : meta[DAY.url];

  const state: PatchState = {
    now: req.now,
    viewer:
      viewer === null
        ? { kind: 'guest' }
        : {
            kind: 'player',
            uid: viewer.uid,
            name: viewer.name,
            avatar: viewer.avatar,
          },
    today: {
      day,
      no: day,
      date,
      weekday: weekdayName(date),
      baseTier: flushTier(cfg.launch, day, 1),
      cracked: open.flush - 1 + (patch.closing ? 1 : 0),
      tastings: before.tastings + flush.tastings,
      fed: before.fed + flush.fed,
      dead: before.dead + flush.dead,
      postUrl: postUrl ?? null,
    },
    post: { day: card?.day ?? null, isToday: card?.day === day },
    flush,
    pages,
    practice,
    sitting,
    guest,
    streak,
    oldTimers: OLD_TIMERS.map((oldTimer) => ({
      uid: oldTimer.uid,
      name: oldTimer.name,
      deaths: countOf(counts[oldTimer.uid]),
    })),
    faces,
    board,
  };
  return { state, seat, unname };
};

/** The complete state for one viewer, as of now. */
export const readState = async (deps: Deps, req: Req): Promise<PatchState> =>
  (await readFull(deps, req, false)).state;

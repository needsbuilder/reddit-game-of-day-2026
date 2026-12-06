// Logged-out visitors. All of them play as GUEST_UID: one shared plate per
// flush, dealt from the flush's opening so it is the same five all flush
// long. A guest's bites are judged but written nowhere: not to the Log, not
// to the board, not to any key. Their sitting lives in a token the client
// carries, and the server believes none of it. On every request the bites are
// replayed against the shared hand (at most three, no repeats, none after a
// death) and the fates are worked out again from the flush's rule.
//
// What a guest can learn that the Log does not show is therefore bounded by
// the plate: five fates per flush, for all guests together.

import type { Bite, GuestSitting } from '../../shared/api.ts';
import { parseGuest } from '../../shared/api.ts';
import { MAX_PAY } from '../../shared/log.ts';
import type { Sitting } from '../../shared/log.ts';
import { ruleKills } from '../../shared/rules.ts';
import {
  GUEST_UID,
  checkTasting,
  dealHand,
  foldFlush,
} from '../engine/index.ts';
import { DAY } from './keys.ts';
import { viewFlush } from './patch.ts';
import type { Deps, FlushView, Patch } from './patch.ts';

/** A guest's sitting, replayed. */
export type GuestSeat = {
  /** The token as the server accepts it: only the bites that stand. */
  token: GuestSitting;
  view: FlushView;
  closed: boolean;
  hand: number[];
  sitting: Sitting;
  bites: Bite[];
};

/** The one plate every guest of a flush shares. */
export const guestHand = (
  patch: Pick<Patch, 'cfg' | 'day'>,
  view: FlushView
): number[] =>
  dealHand(foldFlush(view.opened, []), {
    salt: patch.cfg.salt,
    day: patch.day,
    flush: view.flush,
    uid: GUEST_UID,
  });

/**
 * Replay a guest's claimed bites against the shared hand. A bite the table
 * would not allow ends the replay: it and everything after it are dropped.
 * The dots a bite banked are the one thing taken from the token (they were
 * the tag's dots at the time, which the Log has since moved on from).
 */
export const replayGuest = (
  patch: Pick<Patch, 'cfg' | 'day'>,
  view: FlushView,
  closed: boolean,
  claimed: GuestSitting
): GuestSeat => {
  const hand = guestHand(patch, view);
  const sitting: Sitting = {
    eaten: [],
    dead: false,
    called: false,
    banked: 0,
    callPay: 0,
    lost: 0,
  };
  const bites: Bite[] = [];
  const token: GuestSitting = {
    day: claimed.day,
    flush: claimed.flush,
    bites: [],
  };
  for (const bite of claimed.bites) {
    if (checkTasting(sitting, hand, bite.species) !== 'ok') break;
    const died = ruleKills(view.opened.rule, bite.species);
    const pay = died ? 0 : Math.min(MAX_PAY, Math.max(1, bite.pay));
    sitting.eaten.push(bite.species);
    if (died) {
      sitting.dead = true;
      sitting.banked = 0;
    } else {
      sitting.banked += pay;
    }
    bites.push({ species: bite.species, fate: died ? 'died' : 'lived', pay });
    token.bites.push({ species: bite.species, pay });
  }
  return { token, view, closed, hand, sitting, bites };
};

/**
 * The guest's seat for a token, or null when the token is missing, malformed,
 * from another day, or names a flush that has not opened.
 */
export const seatGuest = async (
  deps: Deps,
  patch: Patch,
  text: string | null
): Promise<GuestSeat | null> => {
  const claimed = parseGuest(text);
  if (claimed === null || claimed.day !== patch.day) return null;
  if (claimed.flush > patch.open.flush) return null;
  // Like a player's, a guest's sitting stays with the flush it began in.
  const view =
    claimed.flush === patch.open.flush
      ? patch.open
      : await viewFlush(deps.store, patch, claimed.flush);
  const closed = patch.meta[DAY.page(claimed.flush)] !== undefined;
  return replayGuest(patch, view, closed, claimed);
};

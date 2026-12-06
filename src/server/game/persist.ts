// Recording what Reddit has just made: a post's id, a comment's id, a reply's
// id. The thing exists by now and cannot be taken back, so the write is tried
// again, and the tries are spaced out: a store that blinks (rolling
// maintenance) is out for more than the instant three tries in a row take.

import type { TxWrite } from '../store.ts';
import { GameError } from './errors.ts';
import type { Deps } from './patch.ts';

// Ten seconds in all, well inside the thirty a request may run.
const WAITS_MS: readonly number[] = [250, 1000, 3000, 6000];

/** Run a write until it lands, waiting longer each time. Throws the last failure. */
export const persist = async (
  deps: Pick<Deps, 'sleep'>,
  write: () => Promise<unknown>
): Promise<void> => {
  for (let attempt = 0; ; attempt++) {
    try {
      await write();
      return;
    } catch (error) {
      const wait = WAITS_MS[attempt];
      if (wait === undefined) throw error;
      await deps.sleep(wait);
    }
  }
};

// A compare-and-write that loses to somebody else's write is planned again
// after a short random wait, so that a crowd of writers on one key spreads
// out instead of colliding in step (a burst of bites on one flush, a forget
// while the Log is busy). It goes on for about five seconds, counted both by
// the clock and by the waits themselves; past that the key is a stampede and
// the request is 'busy', which the player's client tries again quietly.
const CONTENDED_FOR_MS = 5_000;
const CONTENDED_WAIT_MS = { least: 5, spread: 45 } as const;

/**
 * Before another try at a contended write: wait a little, or throw GameError
 * 'busy' once about five seconds have gone. One per write; `what` names the
 * key for the message.
 */
export const contention = (
  deps: Pick<Deps, 'sleep'>,
  what: string
): (() => Promise<void>) => {
  const began = Date.now();
  let waited = 0;
  return async () => {
    if (waited >= CONTENDED_FOR_MS || Date.now() - began >= CONTENDED_FOR_MS) {
      throw new GameError('busy', `${what} kept changing`);
    }
    const ms =
      CONTENDED_WAIT_MS.least +
      Math.floor(Math.random() * CONTENDED_WAIT_MS.spread);
    waited += ms;
    await deps.sleep(ms);
  };
};

/**
 * Compare and write one hash in one watched transaction: `decide` is given
 * the hash as it stands and answers the writes to make (as TxWrites), or
 * null for none. If anybody writes the hash between the read and the commit,
 * it is read and decided again after a short wait (contention), so the
 * writes are always decided on what is there when they land (a late
 * duplicate of a delete trigger cannot remove a newer post). Answers whether
 * writes were made; GameError 'busy' if the hash will not hold still.
 */
export const writeIfStill = async (
  deps: Pick<Deps, 'store' | 'sleep'>,
  key: string,
  decide: (hash: Record<string, string>) => TxWrite[] | null
): Promise<boolean> => {
  const { store } = deps;
  const again = contention(deps, key);
  for (;;) {
    const outcome = await store.atomic([key], async () =>
      decide(await store.hGetAll(key))
    );
    if (outcome !== 'conflict') return outcome === 'applied';
    await again();
  }
};

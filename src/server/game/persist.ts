// Recording what Reddit has just made: a post's id, a comment's id, a reply's
// id. The thing exists by now and cannot be taken back, so the write is tried
// again, and the tries are spaced out: a store that blinks (rolling
// maintenance) is out for more than the instant three tries in a row take.

import type { Store, TxWrite } from '../store.ts';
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

// A hash that keeps changing under a compare-and-write this many times in a
// row is left alone: the next run tries again.
const MAX_TX_TRIES = 8;

/**
 * Compare and write one hash in one watched transaction: `decide` is given
 * the hash as it stands and answers the writes to make (as TxWrites), or
 * null for none. If anybody writes the hash between the read and the commit,
 * it is read and decided again, so the writes are always decided on what is
 * there when they land (a late duplicate of a delete trigger cannot remove
 * a newer post). Answers whether writes were made.
 */
export const writeIfStill = async (
  store: Store,
  key: string,
  decide: (hash: Record<string, string>) => TxWrite[] | null
): Promise<boolean> => {
  for (let attempt = 1; attempt <= MAX_TX_TRIES; attempt++) {
    const outcome = await store.atomic([key], async () =>
      decide(await store.hGetAll(key))
    );
    if (outcome !== 'conflict') return outcome === 'applied';
  }
  throw new Error(`${key} kept changing`);
};

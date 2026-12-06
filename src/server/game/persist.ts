// Recording what Reddit has just made: a post's id, a comment's id, a reply's
// id. The thing exists by now and cannot be taken back, so the write is tried
// again, and the tries are spaced out: a store that blinks (rolling
// maintenance) is out for more than the instant three tries in a row take.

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

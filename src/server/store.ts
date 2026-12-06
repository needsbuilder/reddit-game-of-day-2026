// The Store port: exactly the Redis operations the game uses, with the
// signatures of the Devvit client (docs/devvit-notes.md, section 3). The game
// is written against this type; the Devvit client is adapted to it in
// src/server/devvit.ts and tests use src/server/store.memory.ts.
//
// Values are strings. What the game relies on, and nothing more:
//   - hSetNX answers 1 when it wrote and 0 when the field was there;
//   - hIncrBy and hSet with several fields are each one atomic command;
//   - set with nx leaves an existing key alone (its return value is not
//     trusted: callers read the key back);
//   - expire on a key that does not exist does nothing, and writing to a hash
//     or sorted set keeps the expiry it has;
//   - atomic (WATCH, then MULTI ... EXEC) writes all of its writes or none,
//     and none if a watched key was written by anyone after the watch.

export type ZMember = { member: string; score: number };

export type SetOptions = { nx?: boolean; expiration?: Date };

export type ZRangeOptions = { by: 'rank' | 'score'; reverse?: boolean };

/** One write of an atomic transaction. */
export type TxWrite =
  | { op: 'hSet'; key: string; fieldValues: Record<string, string> }
  | { op: 'hDel'; key: string; fields: string[] }
  | { op: 'expire'; key: string; seconds: number };

/**
 * How an atomic transaction ended: its writes were all made ('applied'),
 * its plan asked for none ('skipped'), or a watched key was written by
 * somebody else between the watch and the commit, and nothing was written
 * ('conflict': read again and decide again).
 */
export type TxOutcome = 'applied' | 'skipped' | 'conflict';

export type Store = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, options?: SetOptions): Promise<string>;
  del(...keys: string[]): Promise<void>;
  expire(key: string, seconds: number): Promise<void>;

  hGet(key: string, field: string): Promise<string | undefined>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<number>;
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hDel(key: string, fields: string[]): Promise<number>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;

  zAdd(key: string, ...members: ZMember[]): Promise<number>;
  zRange(
    key: string,
    start: number,
    stop: number,
    options?: ZRangeOptions
  ): Promise<ZMember[]>;
  zCard(key: string): Promise<number>;

  /**
   * An optimistic transaction: watch `keys`, run `plan` (which reads what it
   * needs through this store, after the watch), and make the writes it
   * answers in one MULTI ... EXEC that lands only if no watched key was
   * written since the watch. `plan` answers null to write nothing. A throw
   * (from the plan, or from the commit) leaves the outcome as it was or
   * unknown: a caller that must know reads back.
   */
  atomic(
    keys: string[],
    plan: () => Promise<TxWrite[] | null>
  ): Promise<TxOutcome>;
};

/** The name of one Store operation. */
export type StoreOp = keyof Store;

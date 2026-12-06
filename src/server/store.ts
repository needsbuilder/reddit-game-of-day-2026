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
//     or sorted set keeps the expiry it has.

export type ZMember = { member: string; score: number };

export type SetOptions = { nx?: boolean; expiration?: Date };

export type ZRangeOptions = { by: 'rank' | 'score'; reverse?: boolean };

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
};

/** The name of one Store operation. */
export type StoreOp = keyof Store;

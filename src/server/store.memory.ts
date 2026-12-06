// An in-memory Store for tests. It behaves like Redis where the game can tell
// the difference: values are strings, a key has one type (a command on the
// wrong type throws WRONGTYPE), hashes and sorted sets vanish when emptied,
// hIncrBy refuses a field that is not an integer, set with nx leaves an
// existing key alone, expiries are whole seconds on a clock the test owns,
// and a write to an existing hash or sorted set keeps its expiry while a
// plain set clears it.
//
// Every operation resolves on a later microtask, as a network call would, so
// two requests started together interleave at every store call.
//
// atomic works as WATCH and MULTI ... EXEC do: every write to a key counts as
// a change to it, and a transaction whose watched keys changed between the
// watch and the commit writes nothing and answers 'conflict'. Its writes are
// made together, with no other call in between.

import type {
  SetOptions,
  Store,
  StoreOp,
  TxWrite,
  ZMember,
  ZRangeOptions,
} from './store.ts';

type Entry =
  | { kind: 'string'; value: string; expireAt: number | null }
  | { kind: 'hash'; fields: Map<string, string>; expireAt: number | null }
  | { kind: 'zset'; scores: Map<string, number>; expireAt: number | null };

/** The Store, plus what a test wants to look at without going through it. */
export type MemoryStore = Store & {
  /** Every live key, sorted. */
  keys(): string[];
  /** Seconds until a key expires, null if it never does or is not there. */
  ttl(key: string): number | null;
  /** A hash as it stands, without counting as a store call. */
  peekHash(key: string): Record<string, string>;
  /** A sorted set as it stands, lowest score first. */
  peekZset(key: string): ZMember[];
  /** Everything, by key: for comparing two stores. */
  dump(): Record<string, Dumped>;
};

/** One key as dump() shows it. */
export type Dumped = {
  ttl: number | null;
  value: string | Record<string, string> | ZMember[];
};

const wrongType = (): Error =>
  new Error(
    'WRONGTYPE Operation against a key holding the wrong kind of value'
  );

const sorted = (scores: ReadonlyMap<string, number>): ZMember[] =>
  [...scores.entries()]
    .map(([member, score]) => ({ member, score }))
    .sort((a, b) =>
      a.score !== b.score
        ? a.score - b.score
        : a.member < b.member
          ? -1
          : a.member > b.member
            ? 1
            : 0
    );

/** A fresh, empty store. `clock` gives the time in epoch milliseconds. */
export const createMemoryStore = (clock: () => number): MemoryStore => {
  const data = new Map<string, Entry>();
  // How many times each key has been written: what a watch compares.
  const versions = new Map<string, number>();
  const touch = (key: string): void => {
    versions.set(key, (versions.get(key) ?? 0) + 1);
  };

  const live = (key: string): Entry | undefined => {
    const entry = data.get(key);
    if (entry === undefined) return undefined;
    if (entry.expireAt !== null && entry.expireAt <= clock()) {
      data.delete(key);
      return undefined;
    }
    return entry;
  };

  const hashOf = (key: string): Map<string, string> | undefined => {
    const entry = live(key);
    if (entry === undefined) return undefined;
    if (entry.kind !== 'hash') throw wrongType();
    return entry.fields;
  };

  const hashFor = (key: string): Map<string, string> => {
    const existing = hashOf(key);
    if (existing !== undefined) return existing;
    const fields = new Map<string, string>();
    data.set(key, { kind: 'hash', fields, expireAt: null });
    return fields;
  };

  const zsetOf = (key: string): Map<string, number> | undefined => {
    const entry = live(key);
    if (entry === undefined) return undefined;
    if (entry.kind !== 'zset') throw wrongType();
    return entry.scores;
  };

  // A network hop: the caller gets its answer on a later turn.
  const hop = (): Promise<void> => Promise.resolve();

  // The writes themselves, without the hop: atomic makes several in a row.
  const expireNow = (key: string, seconds: number): void => {
    const entry = live(key);
    if (entry === undefined) return;
    if (seconds <= 0) data.delete(key);
    else entry.expireAt = clock() + Math.floor(seconds) * 1000;
    touch(key);
  };

  const hSetNow = (key: string, fieldValues: Record<string, string>) => {
    const entries = Object.entries(fieldValues);
    if (entries.length === 0) {
      throw new Error("ERR wrong number of arguments for 'hset' command");
    }
    const fields = hashFor(key);
    let added = 0;
    for (const [field, value] of entries) {
      if (!fields.has(field)) added += 1;
      fields.set(field, value);
    }
    touch(key);
    return added;
  };

  const hDelNow = (key: string, fieldNames: string[]): number => {
    const fields = hashOf(key);
    if (fields === undefined) return 0;
    let removed = 0;
    for (const field of fieldNames) {
      if (fields.delete(field)) removed += 1;
    }
    if (fields.size === 0) data.delete(key);
    if (removed > 0) touch(key);
    return removed;
  };

  const writeNow = (write: TxWrite): void => {
    if (write.op === 'hSet') hSetNow(write.key, write.fieldValues);
    else if (write.op === 'hDel') hDelNow(write.key, write.fields);
    else expireNow(write.key, write.seconds);
  };

  return {
    get: async (key) => {
      await hop();
      const entry = live(key);
      if (entry === undefined) return undefined;
      if (entry.kind !== 'string') throw wrongType();
      return entry.value;
    },

    set: async (key, value, options?: SetOptions) => {
      await hop();
      if (options?.nx === true && live(key) !== undefined) return '';
      let expireAt: number | null = null;
      if (options?.expiration !== undefined) {
        // As the Devvit client does it: whole seconds, never less than one.
        const seconds = Math.max(
          1,
          Math.floor((options.expiration.getTime() - clock()) / 1000)
        );
        expireAt = clock() + seconds * 1000;
      }
      data.set(key, { kind: 'string', value, expireAt });
      touch(key);
      return 'OK';
    },

    del: async (...keys) => {
      await hop();
      for (const key of keys) {
        if (data.delete(key)) touch(key);
      }
    },

    expire: async (key, seconds) => {
      await hop();
      expireNow(key, seconds);
    },

    hGet: async (key, field) => {
      await hop();
      return hashOf(key)?.get(field);
    },

    hGetAll: async (key) => {
      await hop();
      return Object.fromEntries(hashOf(key) ?? []);
    },

    hSet: async (key, fieldValues) => {
      await hop();
      return hSetNow(key, fieldValues);
    },

    hSetNX: async (key, field, value) => {
      await hop();
      const fields = hashFor(key);
      if (fields.has(field)) return 0;
      fields.set(field, value);
      touch(key);
      return 1;
    },

    hDel: async (key, fieldNames) => {
      await hop();
      return hDelNow(key, fieldNames);
    },

    hIncrBy: async (key, field, value) => {
      await hop();
      const fields = hashFor(key);
      const current = fields.get(field) ?? '0';
      if (!/^-?\d+$/.test(current)) {
        throw new Error('ERR hash value is not an integer');
      }
      const next = Number(current) + value;
      fields.set(field, String(next));
      touch(key);
      return next;
    },

    zAdd: async (key, ...members) => {
      await hop();
      let scores = zsetOf(key);
      if (scores === undefined) {
        if (members.length === 0) return 0;
        scores = new Map<string, number>();
        data.set(key, { kind: 'zset', scores, expireAt: null });
      }
      let added = 0;
      for (const { member, score } of members) {
        if (!scores.has(member)) added += 1;
        scores.set(member, score);
      }
      if (members.length > 0) touch(key);
      return added;
    },

    zRange: async (key, start, stop, options?: ZRangeOptions) => {
      await hop();
      const scores = zsetOf(key);
      if (scores === undefined) return [];
      const all = sorted(scores);
      if (options?.by === 'score') {
        const within = all.filter((m) => m.score >= start && m.score <= stop);
        return options.reverse === true ? within.reverse() : within;
      }
      if (options?.reverse === true) all.reverse();
      // Rank indices as Redis reads them: negative counts from the end, and
      // stop is inclusive.
      const from = start < 0 ? Math.max(0, all.length + start) : start;
      const to = stop < 0 ? all.length + stop : stop;
      return all.slice(from, to + 1);
    },

    zCard: async (key) => {
      await hop();
      return zsetOf(key)?.size ?? 0;
    },

    atomic: async (keys, plan) => {
      await hop();
      const seen = keys.map((key) => versions.get(key) ?? 0);
      const writes = await plan();
      if (writes === null) return 'skipped';
      await hop();
      if (keys.some((key, i) => (versions.get(key) ?? 0) !== seen[i])) {
        return 'conflict';
      }
      // As Redis checks a queued command's arguments before EXEC runs any.
      for (const write of writes) {
        if (write.op !== 'expire') hashOf(write.key);
        if (
          write.op === 'hSet' &&
          Object.keys(write.fieldValues).length === 0
        ) {
          throw new Error("ERR wrong number of arguments for 'hset' command");
        }
      }
      for (const write of writes) writeNow(write);
      return 'applied';
    },

    keys: () => [...data.keys()].filter((key) => live(key)).sort(),

    ttl: (key) => {
      const entry = live(key);
      if (entry === undefined || entry.expireAt === null) return null;
      return Math.ceil((entry.expireAt - clock()) / 1000);
    },

    peekHash: (key) => Object.fromEntries(hashOf(key) ?? []),

    peekZset: (key) => sorted(zsetOf(key) ?? new Map<string, number>()),

    dump: () => {
      const out: Record<string, Dumped> = {};
      for (const key of [...data.keys()].sort()) {
        const entry = live(key);
        if (entry === undefined) continue;
        const ttl =
          entry.expireAt === null
            ? null
            : Math.ceil((entry.expireAt - clock()) / 1000);
        const value =
          entry.kind === 'string'
            ? entry.value
            : entry.kind === 'hash'
              ? Object.fromEntries(entry.fields)
              : sorted(entry.scores);
        out[key] = { ttl, value };
      }
      return out;
    },
  };
};

/**
 * A Store that tells `before` about every call just ahead of making it.
 * `before` may wait (to hold one request while another runs) or throw (to
 * fail the call: nothing reaches the store underneath).
 */
export const watchedStore = (
  inner: Store,
  before: (op: StoreOp, key: string, detail: string) => Promise<void> | void
): Store => ({
  get: async (key) => {
    await before('get', key, '');
    return inner.get(key);
  },
  set: async (key, value, options) => {
    await before('set', key, '');
    return inner.set(key, value, options);
  },
  del: async (...keys) => {
    await before('del', keys[0] ?? '', '');
    return inner.del(...keys);
  },
  expire: async (key, seconds) => {
    await before('expire', key, '');
    return inner.expire(key, seconds);
  },
  hGet: async (key, field) => {
    await before('hGet', key, field);
    return inner.hGet(key, field);
  },
  hGetAll: async (key) => {
    await before('hGetAll', key, '');
    return inner.hGetAll(key);
  },
  hSet: async (key, fieldValues) => {
    await before('hSet', key, Object.keys(fieldValues).join(','));
    return inner.hSet(key, fieldValues);
  },
  hSetNX: async (key, field, value) => {
    await before('hSetNX', key, field);
    return inner.hSetNX(key, field, value);
  },
  hDel: async (key, fields) => {
    await before('hDel', key, fields.join(','));
    return inner.hDel(key, fields);
  },
  hIncrBy: async (key, field, value) => {
    await before('hIncrBy', key, field);
    return inner.hIncrBy(key, field, value);
  },
  zAdd: async (key, ...members) => {
    await before('zAdd', key, members.map((m) => m.member).join(','));
    return inner.zAdd(key, ...members);
  },
  zRange: async (key, start, stop, options) => {
    await before('zRange', key, '');
    return inner.zRange(key, start, stop, options);
  },
  zCard: async (key) => {
    await before('zCard', key, '');
    return inner.zCard(key);
  },
  // `before` hears of a transaction once its plan has decided what to write,
  // just ahead of the commit: the key and fields of its first write. A hold
  // there sits in the window between the watch and the commit; a throw there
  // fails the transaction with nothing written.
  atomic: (keys, plan) =>
    inner.atomic(keys, async () => {
      const writes = await plan();
      if (writes === null) return null;
      const [first] = writes;
      const detail =
        first === undefined
          ? ''
          : first.op === 'hSet'
            ? Object.keys(first.fieldValues).join(',')
            : first.op === 'hDel'
              ? first.fields.join(',')
              : '';
      await before('atomic', first?.key ?? keys[0] ?? '', detail);
      return writes;
    }),
});

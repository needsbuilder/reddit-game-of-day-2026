// The in-memory store must behave like Redis wherever the game can tell.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMemoryStore, watchedStore } from './store.memory.ts';

const fresh = () => {
  const clock = { now: 1_800_000_000_000 };
  return { clock, store: createMemoryStore(() => clock.now) };
};

test('strings: get, set, set-if-absent, del', async () => {
  const { store } = fresh();
  assert.equal(await store.get('k'), undefined);
  assert.equal(await store.set('k', 'a'), 'OK');
  assert.equal(await store.get('k'), 'a');
  // nx leaves an existing key alone, whatever it answers.
  await store.set('k', 'b', { nx: true });
  assert.equal(await store.get('k'), 'a');
  await store.set('other', 'c', { nx: true });
  assert.equal(await store.get('other'), 'c');
  await store.del('k', 'other', 'never-there');
  assert.equal(await store.get('k'), undefined);
  assert.deepEqual(store.keys(), []);
});

test('expiry: whole seconds on the test clock, kept by hash writes, cleared by set', async () => {
  const { clock, store } = fresh();
  await store.set('lock', '1', { expiration: new Date(clock.now + 5000) });
  assert.equal(store.ttl('lock'), 5);
  // Less than a second still means one second, as in the Devvit client.
  await store.set('short', '1', { expiration: new Date(clock.now + 10) });
  assert.equal(store.ttl('short'), 1);
  clock.now += 4999;
  assert.equal(await store.get('lock'), '1');
  clock.now += 1;
  assert.equal(await store.get('lock'), undefined);
  // An expired key is free again for set-if-absent.
  await store.set('lock', '2', { nx: true });
  assert.equal(await store.get('lock'), '2');
  assert.equal(store.ttl('lock'), null);

  // expire on a key that is not there does nothing.
  await store.expire('h', 100);
  assert.deepEqual(store.keys(), ['lock']);
  await store.hSet('h', { a: '1' });
  assert.equal(store.ttl('h'), null);
  await store.expire('h', 100);
  await store.hSet('h', { b: '2' });
  await store.hIncrBy('h', 'n', 1);
  await store.hSetNX('h', 'c', '3');
  assert.equal(store.ttl('h'), 100);
  await store.zAdd('z', { member: 'm', score: 1 });
  await store.expire('z', 50);
  await store.zAdd('z', { member: 'n', score: 2 });
  assert.equal(store.ttl('z'), 50);
  clock.now += 100_000;
  assert.deepEqual(await store.hGetAll('h'), {});
  assert.equal(await store.zCard('z'), 0);
  // A plain set clears the expiry.
  await store.set('s', '1', { expiration: new Date(clock.now + 9000) });
  await store.set('s', '2');
  assert.equal(store.ttl('s'), null);
});

test('hashes: set, set-if-absent, increment, delete', async () => {
  const { store } = fresh();
  assert.deepEqual(await store.hGetAll('h'), {});
  assert.equal(await store.hGet('h', 'a'), undefined);
  assert.equal(await store.hSet('h', { a: '1', b: '2' }), 2);
  assert.equal(await store.hSet('h', { a: 'x', c: '3' }), 1);
  assert.equal(await store.hSetNX('h', 'a', 'no'), 0);
  assert.equal(await store.hSetNX('h', 'd', 'yes'), 1);
  assert.deepEqual(await store.hGetAll('h'), {
    a: 'x',
    b: '2',
    c: '3',
    d: 'yes',
  });
  assert.equal(await store.hIncrBy('h', 'n', 1), 1);
  assert.equal(await store.hIncrBy('h', 'n', 2), 3);
  assert.equal(await store.hGet('h', 'n'), '3');
  await assert.rejects(store.hIncrBy('h', 'a', 1), /not an integer/);
  await assert.rejects(store.hSet('h', {}), /wrong number of arguments/);
  assert.equal(await store.hDel('h', ['a', 'b', 'zz']), 2);
  assert.equal(await store.hDel('h', ['c', 'd', 'n']), 3);
  // An emptied hash is no key at all.
  assert.deepEqual(store.keys(), []);
  assert.equal(await store.hDel('h', ['a']), 0);
});

test('sorted sets: add, card, range by rank and by score', async () => {
  const { store } = fresh();
  assert.equal(await store.zCard('z'), 0);
  assert.deepEqual(await store.zRange('z', 0, -1), []);
  assert.equal(
    await store.zAdd(
      'z',
      { member: 'b', score: 2 },
      { member: 'a', score: 2 },
      { member: 'c', score: 1 }
    ),
    3
  );
  // Adding a member again only moves it.
  assert.equal(await store.zAdd('z', { member: 'c', score: 5 }), 0);
  assert.equal(await store.zCard('z'), 3);
  const members = async (...args: Parameters<typeof store.zRange>) =>
    (await store.zRange(...args)).map((m) => m.member);
  // Ties break by member, as in Redis.
  assert.deepEqual(await members('z', 0, -1), ['a', 'b', 'c']);
  assert.deepEqual(await members('z', 0, 0), ['a']);
  assert.deepEqual(await members('z', 1, 5), ['b', 'c']);
  assert.deepEqual(await members('z', -2, -1), ['b', 'c']);
  assert.deepEqual(await members('z', 0, 1, { by: 'rank', reverse: true }), [
    'c',
    'b',
  ]);
  assert.deepEqual(await members('z', 2, 2, { by: 'score' }), ['a', 'b']);
  assert.deepEqual(await members('z', 1, 9, { by: 'score', reverse: true }), [
    'c',
    'b',
    'a',
  ]);
  assert.deepEqual(store.peekZset('z'), [
    { member: 'a', score: 2 },
    { member: 'b', score: 2 },
    { member: 'c', score: 5 },
  ]);
});

test('a key has one type', async () => {
  const { store } = fresh();
  await store.set('s', '1');
  await store.hSet('h', { a: '1' });
  await store.zAdd('z', { member: 'm', score: 1 });
  await assert.rejects(store.hGet('s', 'a'), /WRONGTYPE/);
  await assert.rejects(store.hSet('z', { a: '1' }), /WRONGTYPE/);
  await assert.rejects(store.get('h'), /WRONGTYPE/);
  await assert.rejects(store.zAdd('h', { member: 'm', score: 1 }), /WRONGTYPE/);
  await assert.rejects(store.zCard('s'), /WRONGTYPE/);
});

test('calls started together interleave, and a watcher sees each one first', async () => {
  const { store } = fresh();
  // Two read-then-write increments started together both read 0: the store
  // answers on a later turn, which is what lets tests stage a race.
  const bump = async (): Promise<void> => {
    const seen = Number((await store.get('n')) ?? '0');
    await store.set('n', String(seen + 1));
  };
  await Promise.all([bump(), bump()]);
  assert.equal(await store.get('n'), '1');
  // hIncrBy is one command and loses nothing.
  await Promise.all([store.hIncrBy('h', 'n', 1), store.hIncrBy('h', 'n', 1)]);
  assert.equal(await store.hGet('h', 'n'), '2');

  const seen: string[] = [];
  const watched = watchedStore(store, (op, key, detail) => {
    seen.push(`${op} ${key} ${detail}`.trim());
    if (op === 'zCard') throw new Error('refused');
  });
  await watched.hSet('h', { a: '1', b: '2' });
  await watched.hSetNX('h', 'c', '3');
  await watched.get('n');
  await assert.rejects(watched.zCard('z'), /refused/);
  assert.deepEqual(seen, ['hSet h a,b', 'hSetNX h c', 'get n', 'zCard z']);
  assert.deepEqual(Object.keys(store.dump()), ['h', 'n']);
});

test('atomic: writes all or nothing, and nothing if a watched key changed', async () => {
  const clock = { now: 1_800_000_000_000 };
  const store = createMemoryStore(() => clock.now);
  await store.hSet('h', { a: '1' });

  // Applied: both writes, together.
  const applied = await store.atomic(['h'], async () => {
    const seen = await store.hGetAll('h');
    return [
      {
        op: 'hSet',
        key: 'h',
        fieldValues: { b: String(Number(seen['a']) + 1) },
      },
      { op: 'expire', key: 'h', seconds: 60 },
    ];
  });
  assert.equal(applied, 'applied');
  assert.deepEqual(store.peekHash('h'), { a: '1', b: '2' });
  assert.equal(store.ttl('h'), 60);

  // Skipped: the plan wanted nothing.
  assert.equal(await store.atomic(['h'], async () => null), 'skipped');

  // Conflict: somebody wrote the watched key between the watch and the
  // commit. Nothing of the transaction lands.
  const conflict = await store.atomic(['h'], async () => {
    await store.hSet('h', { c: 'theirs' });
    return [{ op: 'hDel', key: 'h', fields: ['a'] }];
  });
  assert.equal(conflict, 'conflict');
  assert.deepEqual(store.peekHash('h'), { a: '1', b: '2', c: 'theirs' });

  // A write to another key is no conflict; a no-op write is none either.
  const other = await store.atomic(['h'], async () => {
    await store.set('elsewhere', 'x');
    await store.hDel('h', ['missing']);
    await store.hSetNX('h', 'a', 'again');
    return [{ op: 'hDel', key: 'h', fields: ['c'] }];
  });
  assert.equal(other, 'applied');
  assert.deepEqual(store.peekHash('h'), { a: '1', b: '2' });
});

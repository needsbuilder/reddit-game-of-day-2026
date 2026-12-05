import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MIN_SALT_LENGTH,
  checkSalt,
  keyedRng,
  pickOne,
  shuffled,
} from './keyed.ts';

const SALT = 'keyed-test-salt-of-a-proper-length-0001';

const firstFew = (salt: string, ...purpose: (string | number)[]): string => {
  const rng = keyedRng(salt, ...purpose);
  return `${rng.next()}:${rng.next()}:${rng.next()}`;
};

test('the same salt and purpose give the same stream', () => {
  assert.equal(firstFew(SALT, 'hand', 3, 1), firstFew(SALT, 'hand', 3, 1));
});

test('a different salt, purpose or part of a purpose gives another stream', () => {
  const base = firstFew(SALT, 'hand', 3, 1);
  assert.notEqual(firstFew(`${SALT}x`, 'hand', 3, 1), base);
  assert.notEqual(firstFew(SALT, 'seeds', 3, 1), base);
  assert.notEqual(firstFew(SALT, 'hand', 3, 2), base);
  // (1, 12) and (11, 2) must not run together.
  assert.notEqual(firstFew(SALT, 'rule', 1, 12), firstFew(SALT, 'rule', 11, 2));
});

test('no two of 200,000 streams are the same stream', () => {
  // With 32 bits of state (the generator this replaced) about five pairs of
  // these collide, and a whole stream can be found by trying every state.
  const seen = new Set<string>();
  for (let i = 0; i < 200_000; i++) seen.add(firstFew(SALT, 'hand', i));
  assert.equal(seen.size, 200_000);
});

test('values are uniform enough to deal from', () => {
  const rng = keyedRng(SALT, 'uniform');
  const buckets = new Array<number>(10).fill(0);
  let sum = 0;
  for (let i = 0; i < 100_000; i++) {
    const x = rng.next();
    assert.ok(x >= 0 && x < 1);
    sum += x;
    const b = rng.int(10);
    buckets[b] = (buckets[b] ?? 0) + 1;
  }
  assert.ok(Math.abs(sum / 100_000 - 0.5) < 0.01);
  for (const count of buckets) assert.ok(count > 9_500 && count < 10_500);
});

test('a missing or short salt is refused', () => {
  assert.equal(MIN_SALT_LENGTH, 32);
  assert.throws(() => keyedRng('', 'rule', 1, 1), RangeError);
  assert.throws(() => keyedRng('x'.repeat(31), 'rule', 1, 1), RangeError);
  assert.throws(() => checkSalt(undefined), RangeError);
  assert.throws(() => checkSalt(null), RangeError);
  assert.doesNotThrow(() => keyedRng('x'.repeat(32), 'rule', 1, 1));
});

test('pickOne and shuffled draw from the stream', () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8];
  const a = shuffled(keyedRng(SALT, 'shuffle'), items);
  assert.deepEqual(a, shuffled(keyedRng(SALT, 'shuffle'), items));
  assert.deepEqual([...a].sort(), items);
  assert.ok(items.includes(pickOne(keyedRng(SALT, 'pick'), items)));
  assert.throws(() => pickOne(keyedRng(SALT, 'pick'), []), RangeError);
});

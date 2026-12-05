import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  baseTier,
  dateOfDay,
  dayNumber,
  flushTier,
  weekdayOfDay,
} from './calendar.ts';

const LAUNCH = '2026-12-07'; // a Monday

test('day 1 is the launch date, in UTC', () => {
  assert.equal(dayNumber(LAUNCH, Date.UTC(2026, 11, 7, 0, 0, 0)), 1);
  assert.equal(dayNumber(LAUNCH, Date.UTC(2026, 11, 7, 23, 59, 59, 999)), 1);
  assert.equal(dayNumber(LAUNCH, Date.UTC(2026, 11, 8, 0, 0, 0)), 2);
  assert.equal(dayNumber(LAUNCH, Date.UTC(2027, 0, 1, 12)), 26);
  // Before launch there is no day yet.
  assert.equal(dayNumber(LAUNCH, Date.UTC(2026, 11, 6, 23, 59)), 0);
});

test('dateOfDay and dayNumber are inverses', () => {
  assert.equal(dateOfDay(LAUNCH, 1), '2026-12-07');
  assert.equal(dateOfDay(LAUNCH, 26), '2027-01-01');
  for (let day = 1; day <= 400; day += 13) {
    const noon = Date.parse(`${dateOfDay(LAUNCH, day)}T12:00:00Z`);
    assert.equal(dayNumber(LAUNCH, noon), day);
  }
});

test('weekdayOfDay follows the UTC calendar', () => {
  assert.equal(weekdayOfDay(LAUNCH, 1), 1); // Monday
  assert.equal(weekdayOfDay(LAUNCH, 3), 3); // Wednesday
  assert.equal(weekdayOfDay(LAUNCH, 7), 0); // Sunday
  assert.equal(weekdayOfDay('2026-12-09', 1), 3);
});

test('the weekly ramp: Mon-Tue 1, Wed-Fri 2, Sat-Sun 3', () => {
  // Sunday = 0
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(baseTier), [3, 1, 1, 2, 2, 2, 3]);
  assert.throws(() => baseTier(7), RangeError);
  assert.throws(() => baseTier(1.5), RangeError);
});

test('each cracked flush is one tier harder, capped at 3', () => {
  // Monday
  assert.deepEqual(
    [1, 2, 3, 4, 9].map((f) => flushTier(LAUNCH, 1, f)),
    [1, 2, 3, 3, 3]
  );
  // Wednesday
  assert.deepEqual(
    [1, 2, 3].map((f) => flushTier(LAUNCH, 3, f)),
    [2, 3, 3]
  );
  // Saturday
  assert.deepEqual(
    [1, 2].map((f) => flushTier(LAUNCH, 6, f)),
    [3, 3]
  );
  // The following Monday starts over.
  assert.equal(flushTier(LAUNCH, 8, 1), 1);
  assert.throws(() => flushTier(LAUNCH, 1, 0), RangeError);
  assert.throws(() => flushTier(LAUNCH, 0, 1), RangeError);
});

test('a launch date must be a real UTC date', () => {
  for (const bad of [
    '',
    '2026-12-7',
    '07/12/2026',
    '2026-02-31',
    '2026-13-01',
    'tomorrow',
  ]) {
    assert.throws(() => dayNumber(bad, 0), RangeError, bad);
  }
});

// Stored records: strict on the way back in, and a player's running numbers
// worked out so that writing them twice is the same as writing them once.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeError, GameError } from './errors.ts';
import { dayStartMs, dayTtlSeconds } from './keys.ts';
import {
  NEW_USER,
  NO_NAMES,
  advanceUser,
  lifeValue,
  parseCfg,
  parseFace,
  parseHonourNames,
  parseLifeValue,
  parsePageRecord,
  parseSittingRecord,
  parseLife,
  parseUserState,
} from './records.ts';

test('advanceUser: a day is counted once however often it is written', () => {
  const lived = { points: 4, died: false, sync: 'a' };
  let user = advanceUser(NEW_USER, 3, lived);
  assert.deepEqual(user, {
    day: 3,
    streak: 1,
    points: 4,
    dayPoints: 4,
    deaths: 0,
    dayDied: false,
    deathDay: 0,
    deathDayBefore: 0,
    sync: 'a',
    caught: 0,
    foragedAt: 0,
  });
  // The same result again changes nothing.
  assert.deepEqual(advanceUser(user, 3, lived), user);
  // A better result the same day replaces the day's share.
  user = advanceUser(user, 3, { points: 9, died: false, sync: 'b' });
  assert.equal(user.points, 9);
  assert.equal(user.streak, 1);
  // Dying the same day empties the day's share and counts one death.
  user = advanceUser(user, 3, { points: 0, died: true, sync: 'c' });
  assert.deepEqual(
    [user.points, user.deaths, user.deathDay, user.streak],
    [0, 1, 3, 1]
  );
  assert.deepEqual(
    advanceUser(user, 3, { points: 0, died: true, sync: 'c' }),
    user
  );
  // And if the Log is later read without that death, it is taken back.
  user = advanceUser(user, 3, { points: 5, died: false, sync: 'd' });
  assert.deepEqual([user.points, user.deaths, user.deathDay], [5, 0, 0]);

  // The next day extends the streak; a gap starts it over.
  user = advanceUser(user, 4, { points: 2, died: true, sync: 'e' });
  assert.deepEqual(
    [user.streak, user.points, user.deaths, user.deathDay, user.deathDayBefore],
    [2, 7, 1, 4, 0]
  );
  user = advanceUser(user, 5, { points: 1, died: false, sync: 'f' });
  assert.deepEqual([user.streak, user.points, user.deathDay], [3, 8, 4]);
  user = advanceUser(user, 9, { points: 0, died: true, sync: 'g' });
  assert.deepEqual(
    [user.streak, user.deaths, user.deathDay, user.deathDayBefore],
    [1, 2, 9, 4]
  );

  // Through the store and back: one JSON string, numbers and digest together.
  user = { ...user, caught: 9 };
  assert.deepEqual(parseUserState(JSON.stringify(user)), user);
  assert.deepEqual(parseUserState(undefined), NEW_USER);
  assert.deepEqual(parseUserState('not json'), NEW_USER);
  assert.deepEqual(
    parseUserState(
      JSON.stringify({ day: -1, points: 'lots', streak: 1e99, sync: 7 })
    ),
    NEW_USER
  );
});

test('records are strict on the way back in', () => {
  const salt = 'ab'.repeat(32);
  assert.deepEqual(parseCfg({ salt, launch: '2026-12-09' }), {
    salt,
    launch: '2026-12-09',
  });
  assert.equal(parseCfg({ salt }), null);
  assert.equal(parseCfg({ salt: 'short', launch: '2026-12-09' }), null);
  assert.equal(parseCfg({ salt, launch: 'yesterday' }), null);

  const sitting = { flush: 2, hand: [1, 2, 3, 4, 5], at: 1_800_000_000_000 };
  assert.deepEqual(parseSittingRecord(JSON.stringify(sitting)), sitting);
  assert.equal(parseSittingRecord(undefined), null);
  assert.equal(parseSittingRecord('{'), null);
  assert.equal(
    parseSittingRecord(JSON.stringify({ ...sitting, flush: 0 })),
    null
  );
  assert.equal(
    parseSittingRecord(JSON.stringify({ ...sitting, hand: [1, 2, 3] })),
    null
  );
  assert.equal(
    parseSittingRecord(JSON.stringify({ ...sitting, rule: 'x' })),
    null
  );

  const page = {
    flush: 1,
    tier: 1,
    rule: { tier: 1, a: { trait: 'ring', value: 0, has: true } },
    tastings: 9,
    dead: 3,
    fed: 7,
    closedAt: 1_800_000_000_000,
    canary: { seq: 8, species: 12, eliminated: 4 },
    calledIt: null,
    dayTotals: { tastings: 15, fed: 11, dead: 4 },
  };
  assert.deepEqual(parsePageRecord(JSON.stringify(page)), page);
  // A page from before the day's totals were kept counts as its day's first.
  const { dayTotals: _kept, ...older } = page;
  assert.deepEqual(parsePageRecord(JSON.stringify(older)), {
    ...older,
    dayTotals: { tastings: 9, fed: 7, dead: 3 },
  });
  assert.equal(
    parsePageRecord(JSON.stringify({ ...page, dayTotals: { tastings: 1 } })),
    null
  );
  assert.equal(parsePageRecord(JSON.stringify({ ...page, tier: 2 })), null);
  assert.equal(
    parsePageRecord(JSON.stringify({ ...page, who: { uid: 't2_x' } })),
    null
  );
  assert.equal(
    parsePageRecord(
      JSON.stringify({ ...page, canary: { ...page.canary, who: 'ann' } })
    ),
    null
  );

  const names = { canary: { uid: 't2_a', name: 'ann' }, calledIt: null };
  assert.deepEqual(parseHonourNames(JSON.stringify(names)), names);
  // Names that are gone or unreadable are simply no names.
  assert.deepEqual(parseHonourNames(undefined), NO_NAMES);
  assert.deepEqual(parseHonourNames('{"canary":{"uid":1}}'), NO_NAMES);

  assert.deepEqual(parseFace('{"name":"ann","avatar":null}'), {
    name: 'ann',
    avatar: null,
  });
  assert.equal(
    parseFace('{"name":"ann","avatar":"javascript:alert(1)"}'),
    null
  );
  assert.equal(parseFace('{"name":"","avatar":null}'), null);

  assert.equal(lifeValue({ day: 12, fate: 'died' }), '12:died');
  assert.deepEqual(parseLifeValue('12:died'), { day: 12, fate: 'died' });
  assert.equal(parseLifeValue('12:maybe'), null);
  // The stored life list: one JSON object, and only what reads as one.
  assert.deepEqual(
    parseLife(
      JSON.stringify({ 7: '3:lived', 1440: '3:lived', x: '1:died', 9: 'no' })
    ),
    { 7: '3:lived' }
  );
  assert.deepEqual(parseLife(undefined), {});
  assert.deepEqual(parseLife('[]'), {});
});

test('a day key lives until 30 days after its day ends', () => {
  const launch = '2026-12-09';
  const start = Date.UTC(2026, 11, 9);
  assert.equal(dayStartMs(launch, 1), start);
  assert.equal(dayStartMs(launch, 3), start + 2 * 86_400_000);
  // Written at the first instant of the day, or at its last second: never
  // kept longer than thirty days.
  assert.equal(dayTtlSeconds(launch, 1, start), 30 * 86_400);
  assert.equal(dayTtlSeconds(launch, 1, start + 86_399_000), 29 * 86_400 + 1);
  // Written long after (a late read of an old day): soon, but not at once.
  assert.equal(dayTtlSeconds(launch, 1, start + 40 * 86_400_000), 60);
});

test('errors are logged without what they might be carrying', () => {
  assert.equal(describeError(new Error('plain')), 'Error: plain');
  assert.equal(
    describeError(new GameError('busy', 'another request is in flight')),
    'GameError: another request is in flight'
  );
  // A store error that echoes a value: everything from the first brace goes.
  const echoed = new Error(
    'HSETNX day:1 open:1 {"tier":1,"rule":{"tier":1,"a":{"trait":"ring"}}} failed'
  );
  assert.equal(describeError(echoed), 'Error: HSETNX day:1 open:1 (cut)');
  assert.equal(describeError(new Error('x'.repeat(500))).length, 167);
  assert.equal(describeError('a string'), 'a non-error was thrown');
});

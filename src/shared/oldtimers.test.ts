import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLogEntry } from './log.ts';
import { OLD_TIMERS, oldTimerByUid, oldTimerWho } from './oldtimers.ts';

test('there are six old-timers, Ambrose among them, all distinct', () => {
  assert.equal(OLD_TIMERS.length, 6);
  assert.equal(new Set(OLD_TIMERS.map((o) => o.uid)).size, 6);
  assert.equal(new Set(OLD_TIMERS.map((o) => o.name)).size, 6);
  assert.equal(new Set(OLD_TIMERS.map((o) => o.bio)).size, 6);
  assert.ok(OLD_TIMERS.some((o) => o.name === 'Ambrose'));
});

test('names carry no u/ prefix and bios are one line', () => {
  for (const o of OLD_TIMERS) {
    assert.doesNotMatch(o.name, /^u\//);
    assert.doesNotMatch(o.bio, /\n/);
    assert.ok(o.bio.length >= 20 && o.bio.length <= 140, o.bio);
    // Never mistakable for a Reddit account id.
    assert.match(o.uid, /^oldtimer:/);
  }
});

test('an old-timer is recognisable in the Log and findable by uid', () => {
  const [first] = OLD_TIMERS;
  assert.ok(first !== undefined);
  const who = oldTimerWho(first);
  assert.deepEqual(who, { uid: first.uid, name: first.name, oldTimer: true });
  assert.equal(oldTimerByUid(first.uid), first);
  assert.equal(oldTimerByUid('t2_abc'), null);
  const entry = {
    seq: 1,
    kind: 'eat',
    who,
    species: 0,
    fate: 'died',
    pay: 0,
    ts: 0,
  };
  assert.notEqual(parseLogEntry(entry), null);
});

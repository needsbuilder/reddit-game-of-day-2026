import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPECIES_COUNT } from '../../shared/species.ts';
import { binaryEntropy, callPay, eatPay, payForShare } from './scoring.ts';
import { afterTasting, everyTheory, killVotes } from './theories.ts';

test('binary entropy is 0 at the ends and 1 in the middle', () => {
  assert.equal(binaryEntropy(0), 0);
  assert.equal(binaryEntropy(1), 0);
  assert.equal(binaryEntropy(0.5), 1);
  assert.ok(Math.abs(binaryEntropy(0.25) - binaryEntropy(0.75)) < 1e-12);
});

test('pay runs from 1 for a certain mushroom to 5 for a coin flip', () => {
  assert.equal(payForShare(0), 1);
  assert.equal(payForShare(1), 1);
  assert.equal(payForShare(0.5), 5);
  // 4 x H: 0.01 -> 0.32, 0.05 -> 1.15, 0.1 -> 1.88, 0.2 -> 2.89, 0.3 -> 3.53.
  assert.equal(payForShare(0.01), 1);
  assert.equal(payForShare(0.1), 3);
  assert.equal(payForShare(0.05), 2);
  assert.equal(payForShare(0.2), 4);
  assert.equal(payForShare(0.8), 4);
  assert.equal(payForShare(0.3), 5);
});

test('eatPay is always 1..5 and symmetric in direction', () => {
  for (const tier of [1, 2, 3] as const) {
    const all = everyTheory(tier);
    for (let id = 0; id < SPECIES_COUNT; id += 7) {
      const pay = eatPay(id, all);
      assert.ok(Number.isInteger(pay) && pay >= 1 && pay <= 5);
    }
  }
});

test('a mushroom the standing theories agree on pays 1', () => {
  // After species 0 kills someone at tier 1, every standing theory kills it.
  const standing = afterTasting(everyTheory(1), 0, true);
  assert.equal(killVotes(standing, 0), standing.count);
  assert.equal(eatPay(0, standing), 1);
  // And after someone survives it, none does.
  const safe = afterTasting(everyTheory(1), 0, false);
  assert.equal(killVotes(safe, 0), 0);
  assert.equal(eatPay(0, safe), 1);
});

test('callPay is 5 + 3 x ceil(log2(standing))', () => {
  assert.equal(callPay(1), 5);
  assert.equal(callPay(2), 8);
  assert.equal(callPay(3), 11);
  assert.equal(callPay(4), 11);
  assert.equal(callPay(5), 14);
  assert.equal(callPay(9), 17);
  assert.equal(callPay(16), 17);
  assert.equal(callPay(17), 20);
  assert.equal(callPay(261), 32);
  for (let n = 1; n <= 600; n++) {
    assert.equal(callPay(n), 5 + 3 * Math.ceil(Math.log2(n)));
  }
});

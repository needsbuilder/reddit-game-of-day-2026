import assert from 'node:assert/strict';
import { test } from 'node:test';
import { speciesIdFromIndices } from '../../shared/species.ts';
import { EPITAPHS, SURVIVAL_LINES } from './lines.ts';
import {
  epitaphFor,
  epitaphsFor,
  fillEpitaph,
  remarkFor,
  survivalLineFor,
  wrongCallRemark,
} from './select.ts';

// A slate spotted dome cap, bare: indices are cap, colour, marks, stem, ring, under.
const SPOTTED_BARE = speciesIdFromIndices([1, 3, 1, 0, 1, 0]);
const PLAIN_RINGED = speciesIdFromIndices([1, 1, 0, 0, 0, 0]);

test('only the epitaphs whose condition holds are offered', () => {
  const first = epitaphsFor({
    key: 'k',
    who: 'u/a',
    species: SPOTTED_BARE,
    biteIndex: 0,
  });
  assert.ok(first.every((e) => e.when !== 'second bite or later'));
  assert.ok(
    first.every((e) => e.when !== 'ringed' && e.when !== 'not spotted')
  );
  assert.ok(first.some((e) => e.when === 'spotted'));
  const later = epitaphsFor({
    key: 'k',
    who: 'u/a',
    species: PLAIN_RINGED,
    biteIndex: 2,
  });
  assert.ok(
    later.every(
      (e) =>
        e.when !== 'first bite' && e.when !== 'spotted' && e.when !== 'bare'
    )
  );
  assert.ok(later.some((e) => e.when === 'ringed'));
});

test('an epitaph is the same for the same row, and fills every slot', () => {
  const facts = {
    key: '7:2:31',
    who: 'u/dampsocks',
    species: SPOTTED_BARE,
    biteIndex: 1,
  };
  assert.equal(epitaphFor(facts), epitaphFor(facts));
  for (const e of EPITAPHS) {
    const text = fillEpitaph(e.text, facts);
    assert.doesNotMatch(text, /[{}]/, e.text);
  }
  assert.match(
    fillEpitaph('{who} ate {a}; {the}; {colour}.', facts),
    /^u\/dampsocks ate a spotted dome cap; the spotted dome cap; slate\.$/
  );
});

test('different rows get different epitaphs often enough', () => {
  const seen = new Set<string>();
  for (let seq = 1; seq <= 40; seq++) {
    seen.add(
      epitaphFor({
        key: `7:1:${seq}`,
        who: 'X',
        species: PLAIN_RINGED,
        biteIndex: 0,
      })
    );
  }
  assert.ok(seen.size >= 10, `only ${seen.size} distinct epitaphs in 40 rows`);
});

test('the Log remark never names the forager again', () => {
  for (const who of ['Hester', 'u/shot_died_360', 'u/Mandatory_Wombat_888']) {
    for (let seq = 1; seq <= 60; seq++) {
      for (const biteIndex of [0, 1]) {
        const facts = {
          key: `r${seq}`,
          who,
          species: PLAIN_RINGED,
          biteIndex,
        };
        const remark = remarkFor(facts);
        assert.ok(!remark.includes(who), `${remark} names ${who}`);
        assert.doesNotMatch(remark, /^U\//, remark);
        assert.match(remark, /^[A-Z]/, remark);
        assert.doesNotMatch(remark, /[{}]/, remark);
        const full = epitaphFor(facts);
        // An epitaph that begins with the name is kept, the name taken off.
        if (full.startsWith(`${who} ate `)) {
          assert.equal(remark, `A${full.slice(who.length + 2)}`);
        }
        if (full.startsWith(`${who}. `)) {
          assert.equal(remark, full.slice(who.length + 2));
        }
      }
    }
  }
});

test('an epitaph that starts "{who} ate" becomes "Ate ..." under the row', () => {
  const facts = {
    key: 'k',
    who: 'u/shot_died_360',
    species: PLAIN_RINGED,
    biteIndex: 0,
  };
  const ate = fillEpitaph(
    '{who} ate {a} so that you would not have to.',
    facts
  );
  assert.ok(ate.startsWith('u/shot_died_360 ate'));
  let found = false;
  for (let seq = 1; seq <= 400 && !found; seq++) {
    const row = { ...facts, key: `s${seq}` };
    if (epitaphFor(row).startsWith('u/shot_died_360 ate a')) {
      found = true;
      assert.match(
        remarkFor(row),
        /^Ate an? .* so that you would not have to\.$/
      );
    }
  }
  assert.ok(found, 'no row chose the "{who} ate" epitaph');
});

test('survival lines come from the drafts, stably', () => {
  const line = survivalLineFor('7:1118');
  assert.ok(SURVIVAL_LINES.includes(line));
  assert.equal(survivalLineFor('7:1118'), line);
});

test("a wrong call's remark says what it cost, in words under twenty-one", () => {
  assert.equal(wrongCallRemark(2), 'Two points the poorer.');
  assert.equal(wrongCallRemark(1), 'One point the poorer.');
  assert.equal(wrongCallRemark(23), '23 points the poorer.');
  assert.equal(wrongCallRemark(0), 'Had nothing to lose.');
});

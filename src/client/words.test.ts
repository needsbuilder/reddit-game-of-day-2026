import assert from 'node:assert/strict';
import { test } from 'node:test';
import { speciesIdFromIndices } from '../shared/species.ts';
import {
  aMushroom,
  count,
  dateWords,
  nameOf,
  ordinal,
  patchName,
  shortName,
  tagJoin,
  tagWords,
  weekdayOf,
} from './words.ts';

test('print carries no figure under twenty-one', () => {
  assert.equal(count(0), 'no');
  assert.equal(count(11), 'eleven');
  assert.equal(count(20), 'twenty');
  assert.equal(count(21), '21');
  assert.equal(ordinal(14), 'fourteenth');
  assert.equal(ordinal(21), 'twenty-first');
  assert.equal(ordinal(30), 'thirtieth');
  assert.equal(patchName(14), 'Patch the Fourteenth');
  assert.equal(dateWords('2026-12-09'), 'the ninth of December');
  assert.equal(weekdayOf('2026-12-09'), 'Wednesday');
});

test('a mushroom said in words', () => {
  const id = speciesIdFromIndices([3, 3, 2, 2, 0, 2]);
  assert.equal(shortName(id), 'slate striped funnel cap');
  assert.equal(aMushroom(id), 'a striped funnel cap');
  assert.equal(
    aMushroom(speciesIdFromIndices([1, 1, 0, 0, 0, 0])),
    'an ochre dome cap'
  );
  const words = tagWords(id)
    .map((w, i) => w.word + tagJoin(i))
    .join('');
  assert.equal(words, 'slate striped funnel, crooked, ringed, pores');
});

test('names: old-timers plainly, players as u/name', () => {
  assert.equal(nameOf({ name: 'Hester', oldTimer: true }), 'Hester');
  assert.equal(nameOf({ name: 'dampsocks' }), 'u/dampsocks');
  assert.equal(nameOf({ name: 'u/already' }), 'u/already');
});

test('a forager who took their name out is signed as such, never as u/', () => {
  assert.equal(nameOf({ name: 'a forager' }), 'a forager');
  assert.equal(nameOf({ name: 'bramblewick' }), 'u/bramblewick');
});

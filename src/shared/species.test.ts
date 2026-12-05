import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SPECIES_COUNT,
  describeSpecies,
  speciesIdFromIndices,
  traitIndices,
} from './species.ts';

test('species ids round-trip through trait indices', () => {
  for (let id = 0; id < SPECIES_COUNT; id++) {
    assert.equal(speciesIdFromIndices(traitIndices(id)), id);
  }
});

test('describeSpecies reads like a specimen tag', () => {
  assert.equal(
    describeSpecies(0),
    'bone plain button cap, slender stem, ringed, pale gills'
  );
  assert.equal(
    describeSpecies(1439),
    'slate scaly bell cap, crooked stem, bare, pores'
  );
});

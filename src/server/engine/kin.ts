// Picking species by resemblance. Internal to the engine.

import type { Rng } from '../../shared/prng.ts';
import {
  SPECIES_COUNT,
  TRAITS,
  speciesIdFromIndices,
  traitIndices,
} from '../../shared/species.ts';

const SIZES: readonly number[] = TRAITS.map((t) => t.values.length);

// Every species' trait indices, worked out once: resemblance is asked many
// thousands of times per deal.
const ROWS: readonly (readonly number[])[] = Array.from(
  { length: SPECIES_COUNT },
  (_, id) => traitIndices(id)
);

const rowOf = (id: number): readonly number[] => {
  const row = ROWS[id];
  if (row === undefined) throw new RangeError(`species id out of range: ${id}`);
  return row;
};

/** How many of the six trait values two species have in common. */
export const sharedTraits = (a: number, b: number): number => {
  const x = rowOf(a);
  const y = rowOf(b);
  let shared = 0;
  for (let slot = 0; slot < SIZES.length; slot++) {
    if (x[slot] === y[slot]) shared += 1;
  }
  return shared;
};

export const randomSpecies = (rng: Rng): number => rng.int(SPECIES_COUNT);

/** The same species with one trait set to a given value. */
export const withTrait = (id: number, slot: number, value: number): number => {
  const indices: number[] = traitIndices(id);
  indices[slot] = value;
  return speciesIdFromIndices(indices);
};

/** A relative: the same species with exactly `changes` traits changed. */
export const relative = (rng: Rng, id: number, changes: number): number => {
  const indices: number[] = traitIndices(id);
  const slots = SIZES.map((_, slot) => slot);
  for (let done = 0; done < changes && slots.length > 0; done++) {
    const [slot] = slots.splice(rng.int(slots.length), 1);
    if (slot === undefined) break;
    const size = SIZES[slot] ?? 1;
    const current = indices[slot] ?? 0;
    // Any other value of this trait, uniformly.
    indices[slot] = (current + 1 + rng.int(size - 1)) % size;
  }
  return speciesIdFromIndices(indices);
};

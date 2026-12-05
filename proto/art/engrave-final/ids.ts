// Working aid: print the ids the harness samples, so dev.ts can zoom on them.
import { makeRng } from '../../../src/shared/prng.ts';
import { SPECIES_COUNT, describeSpecies } from '../../../src/shared/species.ts';

const sample = (count: number, salt: string): number[] => {
  const rng = makeRng(`1848:${salt}`);
  const ids = new Set<number>();
  while (ids.size < count) ids.add(rng.int(SPECIES_COUNT));
  return [...ids];
};
for (const salt of ['sheet', 'hand', 'log', 'blind']) {
  const n = salt === 'sheet' ? 48 : salt === 'hand' ? 5 : salt === 'log' ? 8 : 12;
  console.log(salt, sample(n, salt).join(' '));
  if (process.argv.includes('-v')) {
    sample(n, salt).forEach((id, i) => console.log(`  ${i} r${Math.floor(i / 8) + 1}c${(i % 8) + 1} ${id} ${describeSpecies(id)}`));
  }
}

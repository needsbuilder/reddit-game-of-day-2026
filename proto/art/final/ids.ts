// Prints the species ids the harness samples, in sheet order.
//   node proto/art/final/ids.ts [salt] [count] [seed]
import { makeRng } from '../../../src/shared/prng.ts';
import { describeSpecies } from '../../../src/shared/species.ts';

const salt = process.argv[2] ?? 'sheet';
const count = Number(process.argv[3] ?? '48');
const seed = Number(process.argv[4] ?? '1848');
const rng = makeRng(`${seed}:${salt}`);
const ids = new Set<number>();
while (ids.size < count) ids.add(rng.int(1440));
[...ids].forEach((id, i) => {
  console.log(
    `r${Math.floor(i / 8) + 1}c${(i % 8) + 1}\t${id}\t${describeSpecies(id)}`
  );
});

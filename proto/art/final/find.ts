// Prints species ids that match the given trait words, spread over the
// matches, for feeding to zoom.ts.
//   node proto/art/final/find.ts stout ringed [dome] [--n 8]
import { describeSpecies } from '../../../src/shared/species.ts';

const args = process.argv.slice(2);
const ni = args.indexOf('--n');
const limit = ni >= 0 ? Number(args[ni + 1] ?? '8') : 8;
const words = args.filter((_, i) => i !== ni && (ni < 0 || i !== ni + 1));
const hits: number[] = [];
for (let id = 0; id < 1440; id++) {
  const text = ` ${describeSpecies(id).replace(/,/g, '')} `;
  if (words.every((w) => text.includes(` ${w} `))) hits.push(id);
}
// A stride that is odd and not a multiple of 3 walks through every stem,
// ring and underside instead of landing on the same ones.
const picks: number[] = [];
for (let i = 0; picks.length < Math.min(limit, hits.length); i++) {
  const id = hits[(i * 37 + 5) % hits.length];
  if (id !== undefined && !picks.includes(id)) picks.push(id);
  if (i > hits.length * 2) break;
}
console.log(picks.join(' '));

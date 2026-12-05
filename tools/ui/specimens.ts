// Write mushroom drawings as a script a static mock-up can load.
//
//   node tools/ui/specimens.ts <generator.ts> <out.js> [count]
//
// The output defines window.SPECIMENS = { [speciesId]: { uri, name } } for
// `count` (default 60) species spread over the whole trait space, where uri is
// an SVG data URI and name is the specimen tag in words.

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeRng } from '../../src/shared/prng.ts';
import { SPECIES_COUNT, describeSpecies } from '../../src/shared/species.ts';

const [genArg, outArg, countArg] = process.argv.slice(2);
if (!genArg || !outArg) {
  console.error('usage: node tools/ui/specimens.ts <generator.ts> <out.js> [count]');
  process.exit(1);
}
const mod: unknown = await import(pathToFileURL(resolve(genArg)).href);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
if (!isRecord(mod) || typeof mod.specimenSvg !== 'function') {
  console.error('generator must export specimenSvg(id, opts)');
  process.exit(1);
}
const draw = mod.specimenSvg;
const rng = makeRng('mock-up');
const ids = new Set<number>();
const count = Number(countArg ?? '60');
while (ids.size < count) ids.add(rng.int(SPECIES_COUNT));
const out: Record<string, { uri: string; name: string }> = {};
for (const id of ids) {
  const svg: unknown = draw(id, { uid: `m${id}` });
  if (typeof svg !== 'string') throw new Error(`specimenSvg(${id}) did not return a string`);
  out[String(id)] = {
    uri: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    name: describeSpecies(id),
  };
}
writeFileSync(resolve(outArg), `window.SPECIMENS = ${JSON.stringify(out)};\n`);
console.log(`wrote ${resolve(outArg)} (${ids.size} specimens)`);

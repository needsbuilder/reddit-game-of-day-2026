// Working aid: run every species through the generator and check the contract.
//   node proto/art/engrave-final/check.ts
import { SPECIES_COUNT, species } from '../../../src/shared/species.ts';
import { paperTileSvg, specimenSvg } from './gen.ts';

let total = 0;
let max = 0;
let maxId = -1;
let bad = 0;
const byCap = new Map<string, number[]>();
let x0 = 200;
let y0 = 240;
let x1 = 0;
let y1 = 0;
const t0 = Date.now();
for (let id = 0; id < SPECIES_COUNT; id++) {
  const svg = specimenSvg(id, { uid: 'u' });
  if (svg !== specimenSvg(id, { uid: 'u' })) {
    bad++;
    console.log('not deterministic', id);
  }
  if (/NaN|Infinity|undefined/.test(svg)) {
    bad++;
    console.log('bad number', id);
  }
  if ((svg.match(/<filter/g) ?? []).length > 3) {
    bad++;
    console.log('filters', id);
  }
  for (const m of svg.matchAll(/ id="([^"]+)"/g)) {
    if (!(m[1] ?? '').startsWith('u')) {
      bad++;
      console.log('id prefix', id, m[1]);
    }
  }
  if ([...svg.matchAll(/ d="([^"]*)"/g)].some((m) => /\.[0-9]{2,}/.test(m[1] ?? ''))) {
    bad++;
    console.log('unrounded', id);
  }
  // Bounds of the drawing, read back from the filter region (drawing + 3).
  const f = /<filter[^>]* x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(svg);
  if (f) {
    const fx = Number(f[1]) + 3;
    const fy = Number(f[2]) + 3;
    x0 = Math.min(x0, fx);
    y0 = Math.min(y0, fy);
    x1 = Math.max(x1, fx + Number(f[3]) - 6);
    y1 = Math.max(y1, fy + Number(f[4]) - 6);
  }
  total += svg.length;
  if (svg.length > max) {
    max = svg.length;
    maxId = id;
  }
  const cap = species(id).cap + '/' + species(id).colour;
  const list = byCap.get(cap) ?? [];
  list.push(svg.length);
  byCap.set(cap, list);
}
const ms = (Date.now() - t0) / SPECIES_COUNT / 2;
console.log(`mean ${Math.round(total / SPECIES_COUNT)} B, max ${max} B (id ${maxId}), ${ms.toFixed(1)} ms each, problems ${bad}`);
console.log(`drawing bounds over all ids: x ${x0}..${x1}, y ${y0}..${y1}`);
for (const [k, v] of byCap) {
  console.log(k.padEnd(16), Math.round(v.reduce((a, b) => a + b, 0) / v.length), Math.max(...v));
}
console.log('paper tile', paperTileSvg().length, 'B');

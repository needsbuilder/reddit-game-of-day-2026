// Whole-space check for gen.ts: sizes, filter count, id prefixes, bounds.
//
//   node proto/art/final/check.ts
//
// Draws all 1,440 species as strings (no rendering) and reports the numbers
// the contract cares about.

import { specimenSvg } from './gen.ts';

const SPECIES = 1440;
let total = 0;
let max = 0;
let maxId = 0;
let worstEdge = Infinity;
let worstId = 0;
const problems: string[] = [];
const t0 = performance.now();
for (let id = 0; id < SPECIES; id++) {
  const svg = specimenSvg(id, { uid: `q${id}_` });
  total += svg.length;
  if (svg.length > max) {
    max = svg.length;
    maxId = id;
  }
  const filterCount = (svg.match(/<filter /g) ?? []).length;
  if (filterCount > 3) problems.push(`${id}: ${filterCount} filters`);
  for (const m of svg.matchAll(/ id="([^"]+)"/g)) {
    if (!(m[1] ?? '').startsWith(`q${id}_`)) problems.push(`${id}: id ${m[1]}`);
  }
  if (/NaN|Infinity|undefined/.test(svg)) problems.push(`${id}: bad number`);
  if (svg !== specimenSvg(id, { uid: `q${id}_` })) {
    problems.push(`${id}: not deterministic`);
  }
  // Bounds of every path: one absolute move, then relative lines.
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const dm of svg.matchAll(/ d="([^"]*)"/g)) {
    for (const sub of (dm[1] ?? '').split('M').slice(1)) {
      const nums = (sub.match(/-?\d*\.?\d+/g) ?? []).map(Number);
      let x = nums[0] ?? 0;
      let y = nums[1] ?? 0;
      const horizontal = /h/.test(sub);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      if (horizontal) continue;
      for (let i = 2; i + 1 < nums.length; i += 2) {
        x += nums[i] ?? 0;
        y += nums[i + 1] ?? 0;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
  }
  const edge = Math.min(x0, y0, 200 - x1, 240 - y1);
  if (edge < worstEdge) {
    worstEdge = edge;
    worstId = id;
  }
  if (edge < 5) problems.push(`${id}: ${edge.toFixed(1)} from the edge`);
}
const ms = (performance.now() - t0) / (SPECIES * 2);
console.log(
  `all ${SPECIES}: mean ${Math.round(total / SPECIES)} B, max ${max} B (id ${maxId}), ${ms.toFixed(2)} ms each`
);
console.log(`closest to an edge: ${worstEdge.toFixed(1)} units (id ${worstId})`);
console.log(problems.length ? problems.slice(0, 40).join('\n') : 'no problems');

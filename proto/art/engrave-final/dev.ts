// Working aid, not part of the generator: render chosen species large.
//
//   node proto/art/engrave-final/dev.ts <name> <width> <cols> <id|trait=value>...
//
// Trait filters ("cap=bell colour=slate") pick the first matching ids.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  SPECIES_COUNT,
  describeSpecies,
  species,
} from '../../../src/shared/species.ts';
import { paperTileSvg, specimenSvg } from './gen.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });

const [name = 'dev', widthArg = '300', colsArg = '4', ...rest] =
  process.argv.slice(2);
const width = Number(widthArg);
const cols = Number(colsArg);

const ids: number[] = [];
const filters: [string, string][] = [];
let count = 12;
let stride = 37;
for (const a of rest) {
  if (a.startsWith('n=')) count = Number(a.slice(2));
  else if (a.startsWith('stride=')) stride = Number(a.slice(7));
  else if (a.includes('=')) {
    const [k = '', v = ''] = a.split('=');
    filters.push([k, v.replace(/_/g, ' ')]);
  } else ids.push(Number(a));
}
if (filters.length > 0) {
  for (let k = 0; k < SPECIES_COUNT && ids.length < count; k++) {
    const id = (k * stride + 11) % SPECIES_COUNT;
    const sp: Record<string, unknown> = species(id);
    if (filters.every(([key, v]) => sp[key] === v)) ids.push(id);
  }
}

const uri = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const cells = ids
  .map(
    (id, i) =>
      `<div style="width:${width + 10}px;text-align:center;font:italic 11px Georgia;color:#3a2c1e"><img width="${width}" height="${Math.round(width * 1.2)}" style="display:block;mix-blend-mode:multiply" src="${uri(specimenSvg(id, { uid: `v${i}` }))}">${id}: ${describeSpecies(id)}</div>`
  )
  .join('');
const rows = Math.ceil(ids.length / cols);
const W = (width + 10) * cols;
const H = (Math.round(width * 1.2) + 30) * rows;
const html = `<!doctype html><html><body style="margin:0;width:${W}px;background:#efe6d2 url('${uri(paperTileSvg())}')"><div style="display:grid;grid-template-columns:repeat(${cols},${width + 10}px)">${cells}</div></body></html>`;
const htmlPath = join(outDir, `${name}.html`);
writeFileSync(htmlPath, html);
execFileSync(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=2',
    `--window-size=${W},${H}`,
    `--screenshot=${join(outDir, `${name}.png`)}`,
    pathToFileURL(htmlPath).href,
  ],
  { stdio: 'ignore', timeout: 120_000 }
);
console.log(join(outDir, `${name}.png`), ids.join(' '));

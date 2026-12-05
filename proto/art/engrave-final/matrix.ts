// Working aid, not part of the generator: cap shape x colour x markings at a
// chosen width, to check that tone and markings survive at phone sizes.
//
//   node proto/art/engrave-final/matrix.ts [width=72] [name=matrix72] [salt=0]

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { speciesIdFromIndices } from '../../../src/shared/species.ts';
import { paperTileSvg, specimenSvg } from './gen.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const outDir = join(dirname(fileURLToPath(import.meta.url)), 'out');
mkdirSync(outDir, { recursive: true });
const width = Number(process.argv[2] ?? '72');
const name = process.argv[3] ?? `matrix${width}`;
const salt = Number(process.argv[4] ?? '0');

const uri = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
let cells = '';
let n = 0;
for (let cap = 0; cap < 5; cap++) {
  for (let colour = 0; colour < 4; colour++) {
    for (let marks = 0; marks < 4; marks++) {
      const k = cap * 16 + colour * 4 + marks + salt * 7;
      const id = speciesIdFromIndices([cap, colour, marks, k % 3, (k >> 1) % 2, (k + colour) % 3]);
      cells += `<img width="${width}" height="${Math.round(width * 1.2)}" style="display:block;mix-blend-mode:multiply" src="${uri(specimenSvg(id, { uid: `m${n++}` }))}">`;
    }
  }
}
const W = (width + 6) * 16;
const H = (Math.round(width * 1.2) + 6) * 5;
const html = `<!doctype html><html><body style="margin:0;width:${W}px;background:#efe6d2 url('${uri(paperTileSvg())}')"><div style="display:grid;gap:6px;grid-template-columns:repeat(16,${width}px)">${cells}</div></body></html>`;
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
console.log(join(outDir, `${name}.png`));

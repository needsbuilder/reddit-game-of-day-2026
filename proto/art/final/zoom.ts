// Close-up helper for judging linework while tuning gen.ts.
//
//   node proto/art/final/zoom.ts <id> [<id> ...] [--w <px>] [--name <file>] [--scale <n>]
//
// Draws the given species side by side at a large size, the same way the
// contact-sheet harness does (an <img> data URI multiplied over paper), and
// writes out/<name>.png.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { paperTileSvg, specimenSvg } from './gen.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'out');
mkdirSync(outDir, { recursive: true });

const args = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const width = Number(flag('--w', '420'));
const name = flag('--name', 'zoom');
// Device scale: 2 with --w 72 or --w 118 is what a phone shows.
const scale = flag('--scale', '1');
const ids = args
  .filter((a, i) => !a.startsWith('--') && !(args[i - 1] ?? '').startsWith('--'))
  .map(Number);

const uri = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const cols = Math.min(ids.length, width < 200 ? 8 : 4);
const rows = Math.ceil(ids.length / cols);
const html = `<!doctype html><html><body style="margin:0;width:${cols * width}px;background:#efe6d2 url('${uri(paperTileSvg())}');display:grid;grid-template-columns:repeat(${cols},${width}px)">${ids
  .map(
    (id, i) =>
      `<img width="${width}" height="${width * 1.2}" style="display:block;mix-blend-mode:multiply" src="${uri(specimenSvg(id, { uid: `z${i}` }))}">`
  )
  .join('')}</body></html>`;
const htmlPath = join(outDir, `${name}.html`);
const pngPath = join(outDir, `${name}.png`);
writeFileSync(htmlPath, html);
execFileSync(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--force-device-scale-factor=${scale}`,
    `--window-size=${cols * width},${Math.round(rows * width * 1.2)}`,
    `--screenshot=${pngPath}`,
    pathToFileURL(htmlPath).href,
  ],
  { stdio: 'ignore', timeout: 120_000 }
);
console.log(`wrote ${pngPath}`);

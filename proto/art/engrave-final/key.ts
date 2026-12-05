// Working aid, not part of the generator: show the tone key as a page would,
// at phone width, with the colour names set under it by the page.
//
//   node proto/art/engrave-final/key.ts

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { paperTileSvg, toneKeySvg } from './gen.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const outDir = join(dirname(fileURLToPath(import.meta.url)), 'out');
mkdirSync(outDir, { recursive: true });
const uri = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const key = toneKeySvg();
const names = ['bone', 'ochre', 'madder', 'slate']
  .map((n) => `<span style="width:25%;text-align:center">${n}</span>`)
  .join('');
const block = (w: number): string =>
  `<div style="width:${w}px;margin:8px auto"><img width="${w}" height="${Math.round(w * 0.26)}" style="display:block;mix-blend-mode:multiply" src="${uri(key)}"><div style="display:flex;font:italic ${w > 300 ? 13 : 10}px Georgia;color:#3a2c1e">${names}</div></div>`;
const html = `<!doctype html><html><body style="margin:0;width:390px;background:#efe6d2 url('${uri(paperTileSvg())}')">${block(360)}${block(200)}</body></html>`;
const htmlPath = join(outDir, 'key.html');
writeFileSync(htmlPath, html);
execFileSync(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=2',
    '--window-size=390,230',
    `--screenshot=${join(outDir, 'key.png')}`,
    pathToFileURL(htmlPath).href,
  ],
  { stdio: 'ignore', timeout: 120_000 }
);
console.log(join(outDir, 'key.png'), `${key.length} B`);

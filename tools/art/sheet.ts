// Contact-sheet harness for the mushroom generator gate.
//
//   node tools/art/sheet.ts <generator-module.ts> [--out <dir>] [--seed <n>]
//
// The generator module must export
//   specimenSvg(id: number, opts?: { uid?: string }): string
// returning one self-contained <svg> (viewBox 0 0 200 240, transparent
// background). It may also export paperTileSvg(): string, a small tileable SVG
// used as the page background.
//
// Every specimen is drawn the way the game will draw it: as an <img> with an
// SVG data URI, multiplied over the paper. Anything that only works as inline
// SVG in a host document will therefore show up broken here, on purpose.
//
// Writes into <dir> (default: <module dir>/out):
//   sheet.png      48 species, 8 x 6, with trait captions (2x) - the gate image
//   detail.png     12 of them large, for judging linework
//   phone.png      a 390px-wide phone mock: hand of five plus Log-sized thumbs
//   blind.png      12 numbered specimens without captions, phone-sized
//   blind-key.json the traits of those 12, for legibility tests
//   stats.json     byte sizes of the generated SVG strings

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeRng } from '../../src/shared/prng.ts';
import {
  SPECIES_COUNT,
  describeSpecies,
  traitIndices,
  species,
} from '../../src/shared/species.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PAPER = '#efe6d2';
const INK = '#3a2c1e';

const args = process.argv.slice(2);
const modulePath = args[0];
if (!modulePath || modulePath.startsWith('--')) {
  console.error(
    'usage: node tools/art/sheet.ts <generator-module.ts> [--out <dir>] [--seed <n>]'
  );
  process.exit(1);
}
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const absModule = resolve(modulePath);
const outDir = resolve(flag('--out') ?? join(dirname(absModule), 'out'));
const seed = Number(flag('--seed') ?? '1848');
mkdirSync(outDir, { recursive: true });

const mod: unknown = await import(pathToFileURL(absModule).href);
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;
if (!isRecord(mod) || typeof mod.specimenSvg !== 'function') {
  console.error(`${modulePath} must export specimenSvg(id, opts)`);
  process.exit(1);
}
const specimenSvgFn = mod.specimenSvg;
const paperTileFn =
  typeof mod.paperTileSvg === 'function' ? mod.paperTileSvg : undefined;

const sizes: number[] = [];
const specimenSvg = (id: number, uid: string): string => {
  const svg: unknown = specimenSvgFn(id, { uid });
  if (typeof svg !== 'string' || !svg.trimStart().startsWith('<svg')) {
    throw new Error(`specimenSvg(${id}) did not return an <svg> string`);
  }
  sizes.push(svg.length);
  return svg;
};

// Deterministic sample: the same seed always shows the same species, so two
// generators can be compared side by side.
const sample = (count: number, salt: string): number[] => {
  const rng = makeRng(`${seed}:${salt}`);
  const ids = new Set<number>();
  while (ids.size < count) ids.add(rng.int(SPECIES_COUNT));
  return [...ids];
};

// A blind-test sample in which every value of every trait appears at least
// twice, so the test cannot be passed (or failed) on base rates.
const balancedSample = (count: number, salt: string): number[] => {
  for (let attempt = 0; attempt < 5000; attempt++) {
    const ids = sample(count, `${salt}:${attempt}`);
    const seen = new Map<string, number>();
    for (const id of ids) {
      traitIndices(id).forEach((value, trait) => {
        const key = `${trait}:${value}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
      });
    }
    const covered = [5, 4, 4, 3, 2, 3].every((size, trait) =>
      Array.from({ length: size }, (_, value) => value).every(
        (value) => (seen.get(`${trait}:${value}`) ?? 0) >= 2
      )
    );
    if (covered) return ids;
  }
  return sample(count, salt);
};

const dataUri = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

const paperCss = (): string => {
  if (!paperTileFn) return `background:${PAPER};`;
  const tile: unknown = paperTileFn();
  if (typeof tile !== 'string') return `background:${PAPER};`;
  return `background:${PAPER} url("${dataUri(tile)}");`;
};

const img = (id: number, uid: string, width: number): string =>
  `<img alt="" width="${width}" height="${Math.round(width * 1.2)}" src="${dataUri(specimenSvg(id, uid))}" style="display:block;mix-blend-mode:multiply">`;

const page = (width: number, body: string): string => `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html,body{margin:0;padding:0}
  body{width:${width}px;${paperCss()}color:${INK};font-family:Georgia,'Times New Roman',serif}
  .grid{display:grid;gap:0}
  .cell{display:flex;flex-direction:column;align-items:center;justify-content:flex-start}
  .cap{font-style:italic;font-size:10.5px;line-height:1.25;text-align:center;padding:0 6px;opacity:.85}
  .no{font-size:13px;font-variant:small-caps;letter-spacing:.04em}
  h1{font-weight:400;font-style:italic;font-size:15px;margin:0;padding:10px 14px 4px;opacity:.8}
</style></head><body>${body}</body></html>`;

const shoot = (
  name: string,
  html: string,
  width: number,
  height: number,
  scale: number
): void => {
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
      `--window-size=${width},${height}`,
      `--screenshot=${pngPath}`,
      pathToFileURL(htmlPath).href,
    ],
    { stdio: 'ignore', timeout: 120_000 }
  );
  console.log(`wrote ${pngPath}`);
};

// --- sheet.png: the gate image -------------------------------------------
{
  const ids = sample(48, 'sheet');
  const cellW = 150;
  const cellH = 222;
  const cells = ids
    .map(
      (id, i) =>
        `<div class="cell" style="width:${cellW}px;height:${cellH}px">${img(id, `s${i}`, 140)}<div class="cap">${describeSpecies(id)}</div></div>`
    )
    .join('');
  const width = cellW * 8 + 40;
  const height = cellH * 6 + 50;
  shoot(
    'sheet',
    page(
      width,
      `<div class="grid" style="grid-template-columns:repeat(8,${cellW}px);padding:20px">${cells}</div>`
    ),
    width,
    height,
    2
  );
}

// --- detail.png: linework close-up ----------------------------------------
{
  const ids = sample(48, 'sheet').slice(0, 12);
  const cellW = 300;
  const cellH = 384;
  const cells = ids
    .map(
      (id, i) =>
        `<div class="cell" style="width:${cellW}px;height:${cellH}px">${img(id, `d${i}`, 290)}<div class="cap" style="font-size:12px">${describeSpecies(id)}</div></div>`
    )
    .join('');
  const width = cellW * 4;
  const height = cellH * 3;
  shoot(
    'detail',
    page(
      width,
      `<div class="grid" style="grid-template-columns:repeat(4,${cellW}px)">${cells}</div>`
    ),
    width,
    height,
    1
  );
}

// --- phone.png: real sizes on a 390px phone --------------------------------
{
  const hand = sample(5, 'hand');
  const log = sample(8, 'log');
  const handRow = (ids: number[], w: number, tag: string): string =>
    `<div style="display:flex;justify-content:space-around;align-items:flex-end;padding:6px 8px">${ids
      .map((id, i) => img(id, `${tag}${i}`, w))
      .join('')}</div>`;
  const logRows = log
    .map(
      (id, i) =>
        `<div style="display:flex;align-items:center;gap:8px;padding:2px 14px;border-bottom:1px solid rgba(58,44,30,.18)">${img(id, `l${i}`, 40)}<span style="font-style:italic;font-size:13px">${describeSpecies(id)}</span></div>`
    )
    .join('');
  const body = `<h1>hand of five, three across then two (118px)</h1>${handRow(hand.slice(0, 3), 118, 'ha')}${handRow(hand.slice(3), 118, 'hb')}
    <h1>hand of five in one row (72px)</h1>${handRow(hand, 72, 'hc')}
    <h1>Log rows (40px)</h1>${logRows}`;
  shoot('phone', page(390, body), 390, 860, 2);
}

// --- blind.png: can the six traits be read without captions? ---------------
{
  const ids = balancedSample(12, 'blind');
  const cellW = 130;
  const cellH = 176;
  const cells = ids
    .map(
      (id, i) =>
        `<div class="cell" style="width:${cellW}px;height:${cellH}px">${img(id, `b${i}`, 118)}<div class="no">No. ${i + 1}</div></div>`
    )
    .join('');
  const width = cellW * 6;
  const height = cellH * 2;
  shoot(
    'blind',
    page(
      width,
      `<div class="grid" style="grid-template-columns:repeat(6,${cellW}px)">${cells}</div>`
    ),
    width,
    height,
    2
  );
  writeFileSync(
    join(outDir, 'blind-key.json'),
    JSON.stringify(
      ids.map((id, i) => ({ no: i + 1, ...species(id) })),
      null,
      2
    )
  );
}

const total = sizes.reduce((a, b) => a + b, 0);
const stats = {
  specimens: sizes.length,
  meanBytes: Math.round(total / Math.max(sizes.length, 1)),
  maxBytes: Math.max(...sizes),
};
writeFileSync(join(outDir, 'stats.json'), JSON.stringify(stats, null, 2));
console.log(
  `svg size: mean ${stats.meanBytes} B, max ${stats.maxBytes} B over ${stats.specimens} specimens`
);

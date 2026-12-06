// The demo subreddit's icon and banners, drawn with the game's own generator.
//
//   node tools/brand/assets.ts [--out dist/brand]
//
// Writes icon.png (256x256, Reddit crops it to a circle), banner-1920x384.png
// (desktop) and banner-1600x480.png (mobile). Headless Chrome renders each
// page, the way tools/art/sheet.ts does.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { paperTileSvg, specimenSvg } from '../../src/client/art/gen.ts';
import { speciesIdFromIndices } from '../../src/shared/species.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PAPER = '#f0e8d5';
const INK = '#2b2017';
const INK_SOFT = '#5a4836';

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const outDir = resolve(
  outIndex >= 0 ? (args[outIndex + 1] ?? 'dist/brand') : 'dist/brand'
);
mkdirSync(outDir, { recursive: true });
const fonts = resolve('public/fonts');

const dataUri = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// [cap, colour, marks, stem, ring, under] value indices (src/shared/species.ts).
const id = (traits: readonly number[]): number => speciesIdFromIndices(traits);

const img = (species: number, width: number, uid: string): string =>
  `<img alt="" width="${width}" height="${Math.round(width * 1.2)}" src="${dataUri(specimenSvg(species, { uid }))}" style="display:block;mix-blend-mode:multiply">`;

const page = (
  width: number,
  height: number,
  body: string
): string => `<!doctype html>
<html><head><meta charset="utf-8"><style>
  @font-face{font-family:'Fell';src:url('${pathToFileURL(join(fonts, 'fell-regular.woff2')).href}') format('woff2')}
  @font-face{font-family:'Fell';font-style:italic;src:url('${pathToFileURL(join(fonts, 'fell-italic.woff2')).href}') format('woff2')}
  @font-face{font-family:'Fell SC';src:url('${pathToFileURL(join(fonts, 'fell-sc.woff2')).href}') format('woff2')}
  html,body{margin:0;padding:0}
  body{width:${width}px;height:${height}px;overflow:hidden;background:${PAPER} url("${dataUri(paperTileSvg())}");color:${INK};font-family:'Fell',Georgia,serif}
</style></head><body>${body}</body></html>`;

const shoot = (
  name: string,
  html: string,
  width: number,
  height: number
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
      '--force-device-scale-factor=1',
      '--virtual-time-budget=4000',
      `--window-size=${width},${height}`,
      `--screenshot=${pngPath}`,
      pathToFileURL(htmlPath).href,
    ],
    { stdio: 'ignore', timeout: 120_000 }
  );
  console.log(`wrote ${pngPath}`);
};

// --- icon: one toadstool, centred for a circular crop -----------------------
// Headless Chrome will not lay out a window under 500px wide, so the icon is
// drawn at 512 and halved afterwards (sips, macOS).
{
  const toadstool = id([1, 2, 1, 1, 0, 0]); // madder spotted dome, stout, ringed, pale gills
  shoot(
    'icon-512',
    page(
      512,
      512,
      `<div style="display:flex;align-items:center;justify-content:center;width:512px;height:512px"><div style="transform:translate(14px,-6px)">${img(toadstool, 460, 'icon')}</div></div>`
    ),
    512,
    512
  );
  execFileSync(
    'sips',
    [
      '-z',
      '256',
      '256',
      join(outDir, 'icon-512.png'),
      '--out',
      join(outDir, 'icon.png'),
    ],
    { stdio: 'ignore' }
  );
  console.log(`wrote ${join(outDir, 'icon.png')}`);
}

// --- banners: a frieze of specimens between two rules ----------------------
// No words: Reddit prints the community's name beside the banner, crops the
// banner to the screen, and lays its own controls over the lower left.
const ROW = [
  [4, 3, 1, 0, 0, 1], // slate spotted bell
  [3, 1, 2, 2, 1, 2], // ochre striped funnel, crooked
  [0, 0, 3, 1, 1, 0], // bone scaly button
  [2, 2, 0, 0, 0, 1], // madder plain flat
  [4, 0, 2, 2, 0, 2], // bone striped bell, crooked
  [1, 1, 1, 1, 1, 0], // ochre spotted dome
  [3, 3, 3, 0, 1, 1], // slate scaly funnel
  [1, 2, 1, 1, 0, 0], // madder spotted dome
  [0, 1, 0, 2, 1, 1], // ochre plain button, crooked
  [2, 3, 1, 1, 0, 0], // slate spotted flat
  [4, 2, 3, 0, 1, 2], // madder scaly bell
].map(id);

const banner = (
  name: string,
  width: number,
  height: number,
  count: number
): void => {
  const w = Math.round((height - 40) / 1.2);
  // The drawings sit inside a roomy 200x240 box: let the boxes overlap.
  const overlap = Math.max(
    0,
    Math.ceil((count * w - width * 0.98) / (2 * count))
  );
  const figs = ROW.slice(0, count)
    .map(
      (species, i) =>
        `<div style="margin:0 -${overlap}px">${img(species, w, `${name}${i}`)}</div>`
    )
    .join('');
  const rule = `height:4px;border-top:3px solid ${INK};border-bottom:1px solid ${INK};box-sizing:content-box`;
  shoot(
    name,
    page(
      width,
      height,
      `<div style="position:absolute;left:0;right:0;top:10px;${rule};height:2px"></div>
       <div style="position:absolute;left:0;right:0;bottom:10px;${rule};height:2px"></div>
       <div style="position:absolute;left:0;right:0;top:20px;bottom:18px;display:flex;align-items:flex-end;justify-content:space-evenly">${figs}</div>`
    ),
    width,
    height
  );
};

banner('banner-1920x384', 1920, 384, 9);
banner('banner-1600x480', 1600, 480, 6);

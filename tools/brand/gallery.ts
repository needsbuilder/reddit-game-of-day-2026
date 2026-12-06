// Gallery images for the submission page (3:2, 1800x1200), made from real
// screenshots of the game: the video's DPR 3 stills (video/footage/stills,
// from tools/video/capture.ts) and the harness shots (dist/shots, from
// tools/dev/shoot.ts). Nothing here is drawn by hand.
//
//   node tools/brand/gallery.ts [--out dist/gallery]

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { paperTileSvg } from '../../src/client/art/gen.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PAPER = '#f0e8d5';
const INK = '#2b2017';
const INK_SOFT = '#5a4836';
const VERMILION = '#b32f18';
const PENCIL = '#6b6459';
const W = 1800;
const H = 1200;

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const outDir = resolve(
  outIndex >= 0 ? (args[outIndex + 1] ?? 'dist/gallery') : 'dist/gallery'
);
mkdirSync(outDir, { recursive: true });
const fonts = resolve('public/fonts');
const stills = resolve('video/footage/stills');
const shots = resolve('dist/shots');

const fileUrl = (path: string): string => {
  if (!existsSync(path)) throw new Error(`missing ${path}`);
  return pathToFileURL(path).href;
};
const font = (file: string): string => fileUrl(join(fonts, file));
const dataUri = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

const page = (body: string): string => `<!doctype html>
<html><head><meta charset="utf-8"><style>
  @font-face{font-family:'Fell';src:url('${font('fell-regular.woff2')}') format('woff2')}
  @font-face{font-family:'Fell';font-style:italic;src:url('${font('fell-italic.woff2')}') format('woff2')}
  @font-face{font-family:'Fell SC';src:url('${font('fell-sc.woff2')}') format('woff2')}
  @font-face{font-family:'Aurore';src:url('${font('aurore.woff2')}') format('woff2')}
  html,body{margin:0;padding:0}
  body{width:${W}px;height:${H}px;overflow:hidden;background:${PAPER} url("${dataUri(paperTileSvg())}");color:${INK};font-family:'Fell',Georgia,serif}
  .sheet{position:absolute;inset:28px;border:1px solid ${INK};outline:3px solid ${INK};outline-offset:5px;display:flex;align-items:center;gap:72px;padding:0 96px;box-sizing:border-box}
  .words{flex:1 1 0;min-width:0}
  .kicker{font-family:'Fell SC';font-size:30px;letter-spacing:.05em;color:${INK_SOFT};margin-bottom:22px}
  .caption{font-size:68px;line-height:1.14;margin:0}
  .caption em{font-style:normal;color:${VERMILION}}
  .note{font-family:'Aurore',cursive;font-size:44px;line-height:1.35;color:${PENCIL};margin-top:40px}
  .phones{display:flex;gap:36px;align-items:center;flex:none}
  .phone{border:1px solid ${INK};outline:2px solid ${INK};outline-offset:4px;line-height:0}
  .phone img{display:block;height:1000px;width:auto}
  .phones.two .phone img{height:960px}
  .card img{height:auto;width:780px}
</style></head><body>${body}</body></html>`;

const shoot = (name: string, html: string): void => {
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
      '--virtual-time-budget=6000',
      `--window-size=${W},${H}`,
      `--screenshot=${pngPath}`,
      pathToFileURL(htmlPath).href,
    ],
    { stdio: 'ignore', timeout: 120_000 }
  );
  console.log(`wrote ${pngPath}`);
};

type Slide = {
  name: string;
  kicker: string;
  caption: string;
  note: string;
  images: readonly string[];
  card?: boolean;
};

const SLIDES: readonly Slide[] = [
  {
    name: '1-title',
    kicker: 'A daily deduction game for Reddit',
    caption: 'Probably Edible',
    note: 'Eat one. Read the Log. Call the rule.',
    images: [join(stills, 'card-720.png')],
    card: true,
  },
  {
    name: '2-plate',
    kicker: 'Every day',
    caption:
      'Five invented mushrooms. A hidden rule decides which are <em>deadly</em>.',
    note: 'Tap a mushroom. See what happened to others like it.',
    images: [join(stills, 'plate.png')],
  },
  {
    name: '3-log',
    kicker: 'The only evidence',
    caption: 'The Log: what the subreddit ate today, and whether they lived.',
    note: 'Your death ruled out one theory.',
    images: [join(stills, 'log.png'), join(stills, 'died.png')],
  },
  {
    name: '4-call',
    kicker: 'Once a day',
    caption:
      'Call it. Early is worth more. Wrong calls are struck through for all to see.',
    note: 'deadly if it has a dome cap, or has pores.',
    images: [join(stills, 'call.png'), join(stills, 'call-result.png')],
  },
  {
    name: '5-cracked',
    kicker: 'Flushes',
    caption:
      "When one theory is left, it goes in the subreddit's Field Guide, and a harder flush sprouts.",
    note: 'Cracked in twelve tastings, three dead.',
    images: [join(stills, 'cracked.png'), join(stills, 'fieldguide.png')],
  },
  {
    name: '6-end',
    kicker: 'An account rendered',
    caption:
      'One card at the end of your day. Share it under the pinned comment, if you like.',
    note: 'None of these exist.',
    images: [join(shots, 'share-preview-390x844.png')],
  },
];

for (const slide of SLIDES) {
  const two = slide.images.length > 1;
  const phones = slide.images
    .map(
      (path) =>
        `<div class="phone${slide.card === true ? ' card' : ''}"><img alt="" src="${fileUrl(path)}"></div>`
    )
    .join('');
  shoot(
    slide.name,
    page(`<div class="sheet">
      <div class="words">
        <div class="kicker">${slide.kicker}</div>
        <p class="caption"${slide.card === true ? ' style="font-size:118px;line-height:1"' : ''}>${slide.caption}</p>
        <div class="note">${slide.note}</div>
      </div>
      <div class="phones${two ? ' two' : ''}">${phones}</div>
    </div>`)
  );
}

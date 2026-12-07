// Gallery images for the submission page (3:2, 1800x1200), made from real
// screenshots of the game. Nothing here is drawn by hand.
//
// Most slides tell one continuous story from the harness's seeded world, day 7
// (Patch the Seventh), recorded by tools/video/story.ts into video/footage2:
// u/thistledown eats Fig. 3 and lives, eats Fig. 4 and dies, then calls the
// rule right; u/mossgate_pip cracks it; the rule goes in the Field Guide. The
// crops are the regions story.ts measured on the page (regions.json), looked
// up by the time each still was taken (timing.json), so a crop follows the
// real layout instead of guessed pixels.
//
// Also used: the Log's old-timer rows of the same day from the first capture
// (video/footage/stills/log.png, tools/video/capture.ts) and screenshots of the
// game running on Reddit as a logged-out visitor sees it
// (video/footage/reddit-public, tools/brand/reddit-desktop.ts).
//
//   node tools/brand/gallery.ts [--out dist/gallery]

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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
// the stills are DPR 3; a crop may be shown at most this much larger than its
// still pixels, so the game's own lines stay crisp
const DPR = 3;
const MAX_ENLARGE = 1.2;

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const outDir = resolve(
  outIndex >= 0 ? (args[outIndex + 1] ?? 'dist/gallery') : 'dist/gallery'
);
mkdirSync(outDir, { recursive: true });
const fonts = resolve('public/fonts');
const footage2 = resolve('video/footage2');
const story = join(footage2, 'stills');
const firstStills = resolve('video/footage/stills');
const reddit = resolve('video/footage/reddit-public');

const fileUrl = (path: string): string => {
  if (!existsSync(path)) throw new Error(`missing ${path}`);
  return pathToFileURL(path).href;
};
const font = (file: string): string => fileUrl(join(fonts, file));
const dataUri = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// --- crops of the story stills ----------------------------------------------

// A box in CSS px of the captured page (multiply by DPR for still pixels).
type Box = { x: number; y: number; w: number; h: number };

type Region = { name: string; t: number; box: Box };
type RegionClip = { beat: string; regions: Region[] };
type Mark = { label: string; t: number };
type TimingClip = { beat: string; marks: Mark[] };

const regionClips: RegionClip[] = JSON.parse(
  readFileSync(join(footage2, 'regions.json'), 'utf8')
).clips;
const timingClips: TimingClip[] = JSON.parse(
  readFileSync(join(footage2, 'timing.json'), 'utf8')
).clips;

// The region `name` as it stood when the still `still` was taken: the latest
// measurement of that clip at or before the still's mark.
const region = (still: string, name: string): Box => {
  const label = `still:${still}`;
  for (const clip of timingClips) {
    const mark = clip.marks.find((m) => m.label === label);
    if (mark === undefined) continue;
    const found = regionClips
      .find((c) => c.beat === clip.beat)
      ?.regions.filter((r) => r.name === name && r.t <= mark.t + 1e-6)
      .sort((a, b) => b.t - a.t)[0];
    if (found === undefined) throw new Error(`no ${name} for still ${still}`);
    return found.box;
  }
  throw new Error(`no still ${still} in timing.json`);
};

// The union of some regions of a still, widened by `pad` on every side and
// optionally stretched to a given top or bottom.
const area = (
  still: string,
  names: readonly string[],
  opts: { pad?: number; top?: number; bottom?: number } = {}
): Box => {
  const boxes = names.map((n) => region(still, n));
  const pad = opts.pad ?? 4;
  const x0 = Math.min(...boxes.map((b) => b.x)) - pad;
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + pad;
  const y0 = opts.top ?? Math.min(...boxes.map((b) => b.y)) - pad;
  const y1 = opts.bottom ?? Math.max(...boxes.map((b) => b.y + b.h)) + pad;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

// width of a PNG in pixels, from its IHDR chunk
const pngWidth = (path: string): number => readFileSync(path).readUInt32BE(16);

type Panel = {
  path: string;
  box: Box;
  // shown width in slide px
  width: number;
  label?: string;
};

const panelHtml = (panel: Panel): string => {
  const scale = panel.width / panel.box.w;
  const enlarge = scale / DPR;
  if (enlarge > MAX_ENLARGE + 0.005)
    throw new Error(
      `${panel.path}: crop shown at ${enlarge.toFixed(2)}x its still pixels`
    );
  const pageW = pngWidth(panel.path) / DPR;
  const px = (n: number): string => `${Math.round(n * 100) / 100}px`;
  const crop = `<div class="crop" style="width:${px(panel.width)};height:${px(panel.box.h * scale)}"><img alt="" src="${fileUrl(panel.path)}" style="width:${px(pageW * scale)};left:${px(-panel.box.x * scale)};top:${px(-panel.box.y * scale)}"></div>`;
  const label =
    panel.label === undefined
      ? ''
      : `<figcaption style="width:${px(panel.width)}">${panel.label}</figcaption>`;
  return `<figure><div class="frame">${crop}</div>${label}</figure>`;
};

// --- page -------------------------------------------------------------------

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
  .sheet.stack{flex-direction:column;justify-content:center;align-items:flex-start;gap:44px}
  .sheet.stack .words{flex:none}
  .sheet.stack .caption{font-size:56px;white-space:nowrap}
  .sheet.stack .note{margin-top:14px}
  .sheet.stack .phones{align-items:flex-start;margin-left:5px}
  .sheet.stack .phone img{height:840px}

  /* crops of the story stills, each in the game's double ink rule */
  .panels{display:flex;gap:56px;flex:none}
  .panels.column{flex-direction:column;gap:34px}
  .panels.row{align-items:flex-start}
  figure{margin:0}
  .frame{border:1px solid ${INK};outline:2px solid ${INK};outline-offset:4px;line-height:0;width:max-content}
  .crop{position:relative;overflow:hidden}
  .crop img{position:absolute;max-width:none}
  figcaption{font-style:italic;font-size:29px;line-height:1.25;color:${INK_SOFT};margin-top:20px;word-break:keep-all}
  .sheet.spread{flex-direction:column;justify-content:center;align-items:center;gap:46px}
  .sheet.spread .words{flex:none;width:100%}
  .sheet.spread .kicker{margin-bottom:14px}
  .sheet.spread .caption{font-size:58px;line-height:1.12}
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

// --- slides -----------------------------------------------------------------

// A screenshot, or a screenshot cropped with CSS object-view-box (top right
// bottom left, in image px) so only part of the real capture is shown.
type Shot = string | { path: string; crop: string };

type Words = {
  kicker: string;
  caption: string;
  note?: string;
  // a larger caption, for the title
  big?: boolean;
};

type Slide = Words & { name: string } & (
    | {
        // words beside whole screenshots (the Reddit slide)
        kind: 'shots';
        images: readonly Shot[];
        stack?: boolean;
      }
    | {
        // words beside (side) or above (spread) crops of the story stills
        kind: 'panels';
        layout: 'side' | 'spread';
        direction: 'row' | 'column';
        panels: readonly Panel[];
      }
  );

const still = (name: string): string => join(story, `${name}.png`);

const SLIDES: readonly Slide[] = [
  {
    name: '1-title',
    kind: 'panels',
    layout: 'side',
    direction: 'row',
    kicker: 'A daily deduction game for Reddit',
    caption: 'Probably Edible',
    big: true,
    note: 'Read who died today.<br>Eat a mushroom.<br>Call the deadly rule.',
    // today's card as it sits in the feed, down to the line under its frame
    panels: [
      {
        path: still('card-720'),
        box: { x: 0, y: 0, w: 720, h: 448 },
        width: 800,
      },
    ],
  },
  {
    name: '2-reddit',
    kind: 'shots',
    kicker: 'On Reddit',
    caption: "It lives in the subreddit's feed. Theories go in the comments.",
    note: 'Patch No. 2: ate 1 and lived, 1 point. Streak: 1 day.',
    // logged out on desktop, cut to the post column: the feed card under the
    // banner, and the opened post down to the pinned comment and the one real
    // score reply
    images: [join(reddit, 'desk-feed.png'), join(reddit, 'desk-thread.png')],
    stack: true,
  },
  {
    name: '3-plate',
    kind: 'panels',
    layout: 'side',
    direction: 'column',
    kicker: 'Every day',
    caption:
      'Five invented mushrooms. A hidden rule makes some of them <em>deadly</em>.',
    note: 'Tap one. See what happened to others like it.',
    // u/thistledown's plate with Fig. 3 tapped, and Fig. 3's tag: its six
    // traits and how each has fared in today's Log
    panels: [
      {
        path: still('a-lived-tag'),
        // the stage frame and the line under it ("Today's rule concerns two
        // traits"), which a-plate measured at y 218.7-237.5
        box: area('a-lived-tag', ['plate-row'], {
          top: 42,
          bottom: 240,
          pad: 8,
        }),
        width: 820,
        label: 'The dots under each are what it pays if you live.',
      },
      {
        path: still('a-lived-tag'),
        box: area('a-lived-tag', ['tag-and-grid'], { pad: 3 }),
        width: 820,
        label: 'Fig. 3, well tested, so it pays one.',
      },
    ],
  },
  {
    name: '4-log',
    kind: 'panels',
    layout: 'spread',
    direction: 'row',
    kicker: 'Nobody is told the rule',
    caption:
      'The only evidence is the Log: who ate what today, and what became of them.',
    panels: [
      // the first capture, same seeded day: the Log's first rows, where the
      // old-timers have eaten before anyone else (rows 1 to 6)
      {
        path: join(firstStills, 'log.png'),
        box: { x: 8, y: 335, w: 374, h: 443 },
        width: 650,
        label: 'Six old-timers taste first, so even a quiet day has a Log.',
      },
      // u/thistledown's death: the erratum slip, then the Log's tally with the
      // theories struck from four to two
      {
        path: still('a-died'),
        box: area('a-died', ['erratum', 'log-header'], { pad: 3 }),
        width: 830,
        label: 'A death prints an erratum. Four theories became two.',
      },
    ],
  },
  {
    name: '5-live-die',
    kind: 'panels',
    layout: 'spread',
    direction: 'row',
    kicker: 'Three bites a day at most',
    caption: 'Live, and bank the points. Die, and lose the day&#8217;s points.',
    panels: [
      {
        path: still('a-lived'),
        box: area('a-lived', ['stage-frame', 'verdict-words'], { pad: 3 }),
        width: 660,
        label: 'Fig. 3 paid one. u/thistledown lived.',
      },
      {
        path: still('a-died'),
        box: area('a-died', ['stage-frame', 'erratum'], { pad: 3 }),
        width: 660,
        label: 'Then Fig. 4, worth five. The point banked is gone.',
      },
    ],
  },
  {
    name: '6-call',
    kind: 'panels',
    layout: 'spread',
    direction: 'row',
    kicker: 'Once a day',
    caption:
      'Call the rule from trait words. Right pays more while more theories stand.',
    note: 'The deceased may apply.',
    panels: [
      {
        path: still('a-call'),
        box: area('a-call', ['call-head', 'call-sentence', 'call-terms'], {
          pad: 3,
        }),
        width: 760,
        label: 'u/thistledown, already dead, fills in the blanks.',
      },
      {
        path: still('a-call-result'),
        box: area(
          'a-call-result',
          ['account-head', 'end-fate', 'account-bill', 'account-points-today'],
          { pad: 3, bottom: 400.5 }
        ),
        width: 760,
        label: 'Right, with two theories standing: eight points.',
      },
    ],
  },
  {
    name: '7-cracked',
    kind: 'panels',
    layout: 'spread',
    direction: 'row',
    kicker: 'When the rule is worked out',
    caption:
      "One theory left: the rule goes in the subreddit's Field Guide, and a harder one sprouts.",
    panels: [
      {
        path: still('cracked'),
        box: area('cracked', ['cracked-headline', 'cracked-figures'], {
          pad: 6,
        }),
        width: 600,
        label: 'u/mossgate_pip ate Fig. 2, lived, and left one theory.',
      },
      // the Field Guide's filled lines only, not the empty page below them
      {
        path: still('fieldguide'),
        box: area('fieldguide', ['guide-list', 'guide-lines'], {
          top: 40,
          bottom: 372,
        }),
        width: 600,
        label: 'Every rule the subreddit has cracked, newest first.',
      },
    ],
  },
];

const wordsHtml = (slide: Words, extraClass = ''): string => `
      <div class="words${extraClass}">
        <div class="kicker">${slide.kicker}</div>
        <p class="caption"${slide.big === true ? ' style="font-size:118px;line-height:1"' : ''}>${slide.caption}</p>
        ${slide.note === undefined ? '' : `<div class="note">${slide.note}</div>`}
      </div>`;

// clear slides an earlier run wrote under other names
const names = new Set(SLIDES.map((s) => s.name));
for (const file of readdirSync(outDir)) {
  const m = /^(\d+-[a-z-]+)\.(png|html)$/.exec(file);
  if (m !== null && !names.has(m[1] ?? '')) rmSync(join(outDir, file));
}

for (const slide of SLIDES) {
  if (slide.kind === 'shots') {
    const two = slide.images.length > 1;
    const phones = slide.images
      .map((shot) => {
        const path = typeof shot === 'string' ? shot : shot.path;
        const crop =
          typeof shot === 'string'
            ? ''
            : ` style="object-view-box:inset(${shot.crop})"`;
        return `<div class="phone"><img alt="" src="${fileUrl(path)}"${crop}></div>`;
      })
      .join('');
    shoot(
      slide.name,
      page(`<div class="sheet${slide.stack === true ? ' stack' : ''}">
      ${wordsHtml(slide)}
      <div class="phones${two ? ' two' : ''}">${phones}</div>
    </div>`)
    );
    continue;
  }
  const panels = `<div class="panels ${slide.direction}">${slide.panels.map(panelHtml).join('')}</div>`;
  shoot(
    slide.name,
    page(`<div class="sheet${slide.layout === 'spread' ? ' spread' : ''}">
      ${wordsHtml(slide)}
      ${panels}
    </div>`)
  );
}

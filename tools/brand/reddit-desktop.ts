// Capture the game on Reddit as a logged-out desktop visitor sees it, for the
// gallery's Reddit slide: the subreddit's post column with the game's feed
// card, and the opened post from its card down to the pinned comment and its
// replies.
//
//   node tools/brand/reddit-desktop.ts --sub ProbablyEdible \
//     --post /r/ProbablyEdible/comments/<id>/<slug>/ [--out video/footage/reddit-public]
//
// Writes into --out: desk-feed.png (the banner, the subreddit's name row and
// the newest post with its card, in the post column) and desk-thread.png (the
// opened post's card, its action bar and the comment tree, with "more
// replies" pressed). Both at 1440x900, DPR 2, cut to the post column (Reddit's
// main column), so neither the sign-up panel on the left nor the related posts
// on the right are in the picture.
//
// The browser is headless Chrome with a fresh temporary profile (no cookies of
// anyone's, deleted at the end), English, and a desktop Chrome user agent.
// Logged out, Reddit shows no moderator tools. Google's sign-in prompt and
// reCAPTCHA are not loaded. Nothing inside the game's frame is touched.

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import type { Page } from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const SUB = arg('--sub', '')
  .replace(/^\/?r\//, '')
  .replace(/\/+$/, '');
const POST = arg('--post', '');
const OUT = resolve(arg('--out', 'video/footage/reddit-public'));
if (SUB === '' || POST === '') {
  console.log(
    'usage: node tools/brand/reddit-desktop.ts --sub <name> --post <permalink path> [--out <dir>]'
  );
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

const REDDIT = 'https://www.reddit.com';
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const BLOCKED = [
  'https://accounts.google.com/gsi/',
  'https://www.google.com/recaptcha/',
  'https://www.gstatic.com/recaptcha/',
];
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
// white margin kept around the post column; the panels beside it start
// further out (the sign-up panel ends 43 px left of it, the sidebar 24 px right)
const PAD = 12;

type Box = { x: number; y: number; width: number; height: number };

// The rectangle of the first element matching a selector, in page coordinates.
const boxOf = (p: Page, selector: string): Promise<Box | null> =>
  p.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return {
      x: r.x + scrollX,
      y: r.y + scrollY,
      width: r.width,
      height: r.height,
    };
  }, selector);

const shot = async (p: Page, name: string, clip: Box): Promise<void> => {
  const path = join(OUT, name);
  const rounded = {
    x: Math.round(clip.x),
    y: Math.round(clip.y),
    width: Math.round(clip.width),
    height: Math.round(clip.height),
  };
  await p.screenshot({ path, clip: rounded, captureBeyondViewport: true });
  console.log(`shot ${name} (${rounded.width}x${rounded.height} CSS px at 2x)`);
};

const profile = mkdtempSync(join(tmpdir(), 'reddit-desktop-'));
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  userDataDir: profile,
  args: [
    '--lang=en-US',
    '--accept-lang=en-US,en',
    '--hide-scrollbars',
    '--force-color-profile=srgb',
  ],
});
try {
  const page = await browser.newPage();
  await page.setUserAgent({ userAgent: UA, platform: 'MacIntel' });
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (BLOCKED.some((prefix) => req.url().startsWith(prefix)))
      void req.abort();
    else void req.continue();
  });

  // The feed: banner to the bottom of the newest post, in the post column.
  const feed = await page.goto(`${REDDIT}/r/${SUB}/`, {
    waitUntil: 'networkidle2',
    timeout: 60_000,
  });
  console.log(`open /r/${SUB}/ (${feed?.status() ?? '?'})`);
  await sleep(3000);
  const column = await boxOf(page, 'main');
  const banner = await boxOf(page, '.community-banner');
  const post = await boxOf(page, 'shreddit-post');
  if (column === null || banner === null || post === null)
    throw new Error('feed: post column, banner or post not found');
  await shot(page, 'desk-feed.png', {
    x: column.x - PAD,
    y: banner.y,
    width: column.width + 2 * PAD,
    height: post.y + post.height - banner.y + PAD,
  });

  // The thread: the card down to the end of the comment tree.
  const thread = await page.goto(`${REDDIT}${POST}`, {
    waitUntil: 'networkidle2',
    timeout: 60_000,
  });
  console.log(`open ${POST} (${thread?.status() ?? '?'})`);
  await sleep(3000);
  const pressed = await page.evaluate(() => {
    const more = [
      ...document.querySelectorAll('shreddit-comment-tree button'),
    ].filter((b) => /more repl/i.test(b.textContent ?? ''));
    for (const b of more) (b as HTMLButtonElement).click();
    return more.length;
  });
  if (pressed > 0) await sleep(2500);
  const main = await boxOf(page, 'main');
  // the game's card: the post's media slot, which holds the Devvit web view
  const card = await boxOf(page, 'shreddit-post [slot="post-media-container"]');
  const tree = await boxOf(page, 'shreddit-comment-tree');
  if (main === null || card === null || tree === null)
    throw new Error('thread: post column, card or comment tree not found');
  const top = card.y - PAD;
  await shot(page, 'desk-thread.png', {
    x: main.x - PAD,
    y: top,
    width: main.width + 2 * PAD,
    height: tree.y + tree.height - top + PAD,
  });
  const cookie = (await browser.cookies()).some(
    (c) => c.name === 'reddit_session'
  );
  console.log(
    cookie
      ? 'WARNING: a reddit_session cookie is set'
      : 'logged out: no reddit_session cookie'
  );
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}

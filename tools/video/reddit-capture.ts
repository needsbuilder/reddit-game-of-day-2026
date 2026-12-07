// Capture the game on Reddit as a logged-out visitor sees it on a phone: the
// subreddit feed with the game's card, the opened post, its comments, and a
// calm scroll from the card down to the comments, for the demo video.
//
//   node tools/video/reddit-capture.ts --sub ProbablyEdible \
//     --post /r/ProbablyEdible/comments/<id>/<slug>/ [--out video/footage/reddit-public] [--hide-ads]
//
// Without --post it opens /r/<sub>/new/ first and takes the newest app post
// (a Devvit custom post) from there. The subreddit must be public: a logged-out
// visitor cannot see a private one.
//
// Writes into --out: feed.png (the subreddit page, scrolled just far enough
// that the game's feed card is fully in view), post.png (the opened post with
// its card), thread.png (the same page at the comments, with folded comments
// and collapsed replies opened) and feed-to-thread.mp4 (7 s: a still second on
// the card, a five second scroll down to the comments, a still second there).
// Every image is 390x844 at DPR 3, so 1170x2532. Reddit may place a promoted
// post between the card and the comments; --hide-ads takes promoted posts out
// of the layout (it is off by default, so the captures are as Reddit serves them).
//
// The browser is headless Chrome with a fresh temporary profile (no cookies of
// anyone's, deleted at the end), English (--lang and Accept-Language), an
// iPhone Safari user agent and a touch phone viewport. Logged out, Reddit shows
// no moderator boxes. Google's sign-in prompt and reCAPTCHA are not loaded, so
// neither is drawn over the page. Reddit's "open in app" sheet and its cookie
// banner are closed by their own buttons if they appear. Nothing inside the
// game's frame is touched; in the comments, folded comments are unfolded and
// "more replies" buttons pressed, nothing else. The clip is recorded the way
// tools/video/capture.ts records: CDP screencast frames resampled onto an even
// 30 fps grid and encoded by ffmpeg (H.264, yuv420p).

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import type { CDPSession, ElementHandle, Page } from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const SUB = arg('--sub', '').replace(/^\/?r\//, '').replace(/\/+$/, '');
const POST_ARG = arg('--post', '');
const OUT = resolve(arg('--out', 'video/footage/reddit-public'));
const HIDE_ADS = process.argv.includes('--hide-ads');
const FRAMES = join(OUT, '.frames');
if (SUB === '') {
  console.log('usage: node tools/video/reddit-capture.ts --sub <name> [--post <permalink path>] [--out <dir>] [--hide-ads]');
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

const REDDIT = 'https://www.reddit.com';
const PHONE = { width: 390, height: 844 };
const DPR = 3;
const FPS = 30;
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const ACCEPT_LANGUAGE = 'en-US,en;q=0.9';
// Google's one-tap sign-in sheet (it speaks the machine's language, not the
// page's) and reCAPTCHA's corner badge. A logged-out reader needs neither.
const BLOCKED = ['https://accounts.google.com/gsi/*', 'https://www.google.com/recaptcha/*', 'https://www.gstatic.com/recaptcha/*'];

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const paint = (p: Page): Promise<void> =>
  p.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
const permalinkOf = (value: string): string => {
  const path = value.startsWith('http') ? new URL(value).pathname : value;
  const withSlash = path.startsWith('/') ? path : `/${path}`;
  return withSlash.endsWith('/') ? withSlash : `${withSlash}/`;
};

let requests = 0;
const notes: string[] = [];
const note = (line: string): void => {
  if (notes.includes(line)) return;
  notes.push(line);
  console.log(`  ${line}`);
};

// --- the page ----------------------------------------------------------------------------

/** Open a Reddit page and wait for its posts (Reddit may answer a script challenge first). */
const visit = async (p: Page, path: string): Promise<void> => {
  const res = await p.goto(REDDIT + path, { waitUntil: 'domcontentloaded', timeout: 45000 });
  console.log(`open ${path} (${res?.status() ?? 'no answer'})`);
  const found = await p.waitForSelector('shreddit-post', { timeout: 30000 }).catch(() => null);
  if (found === null) {
    const text = await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300));
    await p.screenshot({ path: join(OUT, 'blocked.png') });
    throw new Error(`no post on ${path}; the page says: ${text} (see blocked.png)`);
  }
  await p.evaluate(() => document.fonts.ready.then(() => undefined));
  await sleep(1500);
  const lang = await p.evaluate(() => `${document.documentElement.lang} / ${navigator.language}`);
  if (!/^en/i.test(lang)) note(`page language is ${lang}, not English`);
};

/**
 * Close Reddit's own sheets laid over the page: the "open in app" sheet and
 * the cookie banner, found by their words, closed by their own button. The
 * header and the posts (with the game's frame) are never searched.
 */
const dismissSheets = async (p: Page): Promise<number> => {
  const done = await p.evaluate(() => {
    const all: Element[] = [];
    const walk = (root: Document | ShadowRoot | Element, into: Element[]): void => {
      for (const el of root.querySelectorAll('*')) {
        into.push(el);
        if (el.shadowRoot !== null) walk(el.shadowRoot, into);
      }
    };
    walk(document, all);
    const fenced = new Set<Element>();
    for (const el of all) {
      if (el.matches('reddit-header-small, shreddit-post, shreddit-comment-tree')) {
        fenced.add(el);
        const inside: Element[] = [];
        walk(el, inside);
        if (el.shadowRoot !== null) walk(el.shadowRoot, inside);
        for (const x of inside) fenced.add(x);
      }
    }
    const shown = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
    };
    const textOf = (node: Node): string => {
      if (node instanceof Element && node.matches('script, style, noscript, template')) return '';
      let s = node.nodeType === Node.TEXT_NODE ? (node.textContent ?? '') : '';
      if (node instanceof Element && node.shadowRoot !== null) s += ` ${textOf(node.shadowRoot)}`;
      for (const c of node.childNodes) s += ` ${textOf(c)}`;
      return s.replace(/\s+/g, ' ').trim();
    };
    const SHEET = /open in (the )?app|in the reddit app|reddit app|view in (the )?app|use the app|get the app|see reddit in|cookie/i;
    const CLOSE_TEXT = /^(reject optional cookies|reject all|reject|close|dismiss|not now|no thanks|maybe later|continue|continue in browser|stay in browser|x)$/i;
    const CLOSE_LABEL = /close|dismiss|reject/i;
    const out: string[] = [];
    const sheets = all
      .filter((el) => {
        if (fenced.has(el) || !shown(el)) return false;
        const tag = el.tagName.toLowerCase();
        const over =
          el.matches('dialog[open], [role="dialog"], [role="alertdialog"], rpl-bottom-sheet[open]') ||
          /sheet|banner|xpromo|cookie/.test(tag) ||
          getComputedStyle(el).position === 'fixed';
        return over && SHEET.test(textOf(el));
      })
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return ra.width * ra.height - rb.width * rb.height;
      });
    const handled = new Set<Element>();
    const unclosed: Element[] = [];
    const related = (a: Element, b: Element): boolean => a.contains(b) || b.contains(a);
    for (const sheet of sheets) {
      if ([...handled].some((h) => related(h, sheet))) continue;
      const inside: Element[] = [];
      walk(sheet, inside);
      if (sheet.shadowRoot !== null) walk(sheet.shadowRoot, inside);
      const controls = inside.filter(
        (el) =>
          el instanceof HTMLElement &&
          el.matches('button, [role="button"]') &&
          el.closest('a[href]') === null &&
          shown(el)
      );
      const rank = (el: Element): number => {
        const label = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`;
        const words = textOf(el);
        if (/reject optional/i.test(words)) return 0;
        if (CLOSE_LABEL.test(label)) return 1;
        if (CLOSE_TEXT.test(words)) return 2;
        return 9;
      };
      const best = controls.filter((el) => rank(el) < 9).sort((a, b) => rank(a) - rank(b))[0];
      const what = `${sheet.tagName.toLowerCase()} "${textOf(sheet).slice(0, 60)}"`;
      if (best instanceof HTMLElement) {
        best.click();
        handled.add(sheet);
        out.push(`closed ${what} with "${textOf(best) || best.getAttribute('aria-label') || 'its button'}"`);
      } else {
        unclosed.push(sheet);
      }
    }
    // Of the sheets with no button of their own, name only the outermost ones
    // that no closed sheet holds or sits in.
    for (const sheet of unclosed) {
      if ([...handled].some((h) => related(h, sheet))) continue;
      if (unclosed.some((o) => o !== sheet && o.contains(sheet))) continue;
      out.push(`found ${sheet.tagName.toLowerCase()} "${textOf(sheet).slice(0, 60)}" with no close button`);
    }
    return out;
  });
  for (const line of done) note(line);
  const closed = done.filter((line) => line.startsWith('closed')).length;
  if (closed > 0) await sleep(700);
  return closed;
};

/** The fixed header's bottom edge, which covers the top of the page. */
const headerBottom = (p: Page): Promise<number> =>
  p.evaluate(() => {
    const h = document.querySelector('reddit-header-small');
    const r = h?.getBoundingClientRect();
    return r === undefined || r.height === 0 ? 56 : Math.max(0, r.bottom);
  });

const scrollTo = async (p: Page, y: number): Promise<number> => {
  const at = await p.evaluate((top) => {
    window.scrollTo({ top, behavior: 'instant' });
    return window.scrollY;
  }, y);
  await paint(p);
  return at;
};

/** Scroll as little as possible to bring this box fully in view under the header. */
const bringIntoView = async (p: Page, el: ElementHandle<Element>): Promise<number> => {
  const head = await headerBottom(p);
  const at = await el.evaluate(
    (node, top, height) => {
      const r = node.getBoundingClientRect();
      const docTop = r.top + window.scrollY;
      const docBottom = r.bottom + window.scrollY;
      const margin = 12;
      let y = window.scrollY;
      if (docBottom - y > height - margin) y = docBottom - (height - margin);
      if (docTop - y < top + margin) y = docTop - top - margin;
      return Math.max(0, y);
    },
    head,
    PHONE.height
  );
  return scrollTo(p, at);
};

// --- the game's card -----------------------------------------------------------------------

type Look = { distinct: number; top: number };

/** How varied this part of a screenshot is: distinct colours at 5 bits, and the commonest colour's share. */
const lookAt = (png: Uint8Array, box: { x: number; y: number; width: number; height: number }): Look => {
  const x = Math.max(0, Math.round(box.x * DPR));
  const y = Math.max(0, Math.round(box.y * DPR));
  const w = Math.min(PHONE.width * DPR - x, Math.round(box.width * DPR));
  const h = Math.min(PHONE.height * DPR - y, Math.round(box.height * DPR));
  if (w < 8 || h < 8) return { distinct: 0, top: 1 };
  const raw = execFileSync(
    'ffmpeg',
    ['-loglevel', 'error', '-i', 'pipe:0', '-vf', `crop=${w}:${h}:${x}:${y},scale=64:-1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { input: png, maxBuffer: 1 << 24 }
  );
  const counts = new Map<number, number>();
  for (let i = 0; i + 2 < raw.length; i += 3) {
    const key = ((raw[i] ?? 0) >> 3) * 1024 + ((raw[i + 1] ?? 0) >> 3) * 32 + ((raw[i + 2] ?? 0) >> 3);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const most = Math.max(0, ...counts.values());
  return { distinct: counts.size, top: most / Math.max(1, raw.length / 3) };
};

const rendered = (look: Look): boolean => look.distinct >= 24 && look.top <= 0.92;

/** The game's frame inside this post, once its document has loaded and drawn something. */
const gameFrame = async (post: ElementHandle<Element>): Promise<ElementHandle<Element>> => {
  const iframe = await post.waitForSelector('pierce/iframe[src*="devvit.net"]', { timeout: 30000 });
  if (iframe === null) throw new Error('no game frame in the post');
  const frame = await iframe.contentFrame();
  if (frame === null) throw new Error('the game frame has no document');
  await frame
    .waitForFunction(
      () =>
        document.readyState === 'complete' &&
        document.body !== null &&
        document.body.innerText.trim().length + document.querySelectorAll('img, canvas, svg').length > 0,
      { timeout: 30000, polling: 200 }
    )
    .catch(() => note('the game frame did not report content within 30 s'));
  return iframe;
};

/**
 * Screenshot the viewport once the card in it is drawn: the frame's own
 * document says it has content, a few seconds pass for its art, and the
 * card's pixels are checked to be more than a blank or a spinner.
 */
const shootWithCard = async (p: Page, iframe: ElementHandle<Element>, name: string): Promise<void> => {
  await sleep(3000);
  let look: Look = { distinct: 0, top: 1 };
  let png: Uint8Array = new Uint8Array();
  for (let tries = 0; tries < 8; tries += 1) {
    await dismissSheets(p);
    await paint(p);
    png = await p.screenshot({ type: 'png' });
    const box = await iframe.boundingBox();
    if (box === null) throw new Error(`${name}: the game frame has no box`);
    look = lookAt(png, box);
    const head = await headerBottom(p);
    const inView = box.y >= head - 1 && box.y + box.height <= PHONE.height + 1;
    if (!inView) note(`${name}: the card is not fully in view (y ${Math.round(box.y)} to ${Math.round(box.y + box.height)})`);
    if (rendered(look)) break;
    await sleep(1500);
  }
  if (!rendered(look)) note(`${name}: the card still looks blank (${look.distinct} colours, top ${Math.round(look.top * 100)}%)`);
  writeFileSync(join(OUT, `${name}.png`), png);
  console.log(`shot ${name}.png (card: ${look.distinct} colours, commonest ${Math.round(look.top * 100)}%)`);
};

// --- the comments --------------------------------------------------------------------------

/**
 * Open what the comments page shows folded: a collapsed comment (a name
 * with a plus and no words) is unfolded like its plus would, and a "1 more
 * reply" button is pressed. Logged out, Reddit shows some comments folded,
 * replies and all. Buttons only, never a link out of the page.
 */
const expandReplies = async (p: Page): Promise<void> => {
  const url = p.url();
  for (let round = 0; round < 4; round += 1) {
    const done = await p.evaluate(() => {
      const tree = document.querySelector('shreddit-comment-tree');
      if (tree === null) return { opened: [], links: [] };
      const opened: string[] = [];
      const links: string[] = [];
      for (const c of tree.querySelectorAll('shreddit-comment')) {
        const details = c.querySelector(':scope > details');
        if (details instanceof HTMLDetailsElement && !details.open) {
          details.open = true;
          opened.push(`the folded comment by ${c.getAttribute('author') ?? 'someone'}`);
        }
      }
      const all: Element[] = [];
      const walk = (root: ShadowRoot | Element): void => {
        for (const el of root.querySelectorAll('*')) {
          all.push(el);
          if (el.shadowRoot !== null) walk(el.shadowRoot);
        }
      };
      walk(tree);
      for (const el of all) {
        const words = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (!/^\W*(\d+\s+more\s+repl(y|ies)|more repl(y|ies)|(view|show|see) (\d+ )?(more )?repl(y|ies))\W*$/i.test(words)) continue;
        if (!(el instanceof HTMLElement) || el.getBoundingClientRect().height === 0) continue;
        if (el.closest('a[href]') !== null) {
          links.push(words);
          continue;
        }
        if (!el.matches('button, [role="button"]')) continue;
        el.click();
        opened.push(`"${words}"`);
      }
      return { opened, links };
    });
    for (const line of done.opened) console.log(`  opened ${line}`);
    for (const line of done.links) note(`left "${line}" alone: it is a link out of the page`);
    if (done.opened.length === 0) break;
    await p.waitForNetworkIdle({ idleTime: 600, timeout: 8000 }).catch(() => undefined);
    await sleep(600);
    if (p.url() !== url) {
      note(`a reply button navigated to ${p.url()}; going back`);
      await p.goBack({ waitUntil: 'domcontentloaded' });
      break;
    }
  }
};

/** Where the comments start, scrolled to just under the header. */
const threadScroll = async (p: Page): Promise<number> => {
  const head = await headerBottom(p);
  return p.evaluate((top) => {
    const tree = document.querySelector('shreddit-comment-tree');
    const post = document.querySelector('shreddit-post');
    const anchor = tree ?? post;
    if (anchor === null) return 0;
    const r = anchor.getBoundingClientRect();
    const y = tree === null ? r.bottom + window.scrollY - top : r.top + window.scrollY - top - 8;
    const max = document.scrollingElement === null ? y : document.scrollingElement.scrollHeight - window.innerHeight;
    return Math.max(0, Math.min(max, y));
  }, head);
};

// --- recording -----------------------------------------------------------------------------

type Frame = { ts: number; file: string };

/** Record what act() does with a CDP screencast, resampled to an even FPS grid and encoded by ffmpeg. */
const record = async (p: Page, cdp: CDPSession, name: string, act: () => Promise<void>): Promise<string> => {
  const dir = join(FRAMES, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const frames: Frame[] = [];
  let offset = 0;
  const handler = (e: { data: string; metadata: { timestamp?: number }; sessionId: number }): void => {
    void cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => undefined);
    const wall = Date.now() / 1000;
    const stamp = e.metadata.timestamp ?? wall;
    if (frames.length === 0) offset = wall - stamp;
    const file = join(dir, `${String(frames.length).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(e.data, 'base64'));
    frames.push({ ts: stamp + offset, file });
  };
  cdp.on('Page.screencastFrame', handler);
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 95,
    maxWidth: PHONE.width * DPR,
    maxHeight: PHONE.height * DPR,
    everyNthFrame: 1,
  });
  // A still page sends nothing until it repaints: nudge one paint.
  await p.evaluate(() => {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01;pointer-events:none';
    document.documentElement.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.remove()));
  });
  for (let i = 0; i < 200 && frames.length === 0; i += 1) await sleep(10);
  const t0 = frames[0]?.ts ?? Date.now() / 1000;
  await act();
  const end = Date.now() / 1000;
  await cdp.send('Page.stopScreencast');
  cdp.off('Page.screencastFrame', handler);
  await sleep(100);
  const kept = frames.filter((f) => f.ts <= end);
  if (kept.length === 0) throw new Error(`${name}: no frames`);
  // Output frame k shows the last frame Chrome had painted by t0 + k / FPS.
  const seq = join(dir, 'seq');
  mkdirSync(seq, { recursive: true });
  const seconds = end - t0;
  const count = Math.max(1, Math.round(seconds * FPS));
  let j = 0;
  for (let k = 0; k < count; k += 1) {
    const t = t0 + k / FPS + 0.002;
    while (j + 1 < kept.length && (kept[j + 1]?.ts ?? Infinity) <= t) j += 1;
    symlinkSync(kept[j]?.file ?? '', join(seq, `${String(k).padStart(5, '0')}.jpg`));
  }
  const out = join(OUT, `${name}.mp4`);
  execFileSync('ffmpeg', [
    '-loglevel', 'error', '-y',
    '-framerate', String(FPS), '-i', join(seq, '%05d.jpg'),
    '-vf', `scale=${PHONE.width * DPR}:${PHONE.height * DPR}:flags=lanczos:in_range=full:out_range=tv,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-profile:v', 'high', '-g', String(FPS), '-r', String(FPS),
    '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
    '-movflags', '+faststart', '-an', out,
  ]);
  const gaps = kept.slice(1).map((f, i) => f.ts - (kept[i]?.ts ?? f.ts));
  const smooth = gaps.filter((g) => g <= 0.034).length;
  const halting = gaps.filter((g) => g > 0.034 && g < 0.2).length;
  console.log(
    `clip ${name}.mp4: ${seconds.toFixed(2)} s, ${kept.length} source frames (${smooth} gaps under 34 ms, ${halting} of 34-200 ms)`
  );
  if (process.env['KEEP_FRAMES'] === undefined) rmSync(dir, { recursive: true, force: true });
  return out;
};

/** A calm scroll of the page, eased in and out (half a cosine). */
const glide = (p: Page, from: number, to: number, ms: number): Promise<void> =>
  p.evaluate(
    (a, b, t) =>
      new Promise<void>((done) => {
        const t0 = performance.now();
        const step = (now: number): void => {
          const k = Math.min(1, (now - t0) / t);
          window.scrollTo({ top: a + (b - a) * (0.5 - Math.cos(Math.PI * k) / 2), behavior: 'instant' });
          if (k < 1) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      }),
    from,
    to,
    ms
  );

// --- the run -------------------------------------------------------------------------------

const run = async (p: Page, cdp: CDPSession): Promise<void> => {
  // Which post: the one asked for, or the newest app post in /new/.
  let permalink = POST_ARG === '' ? '' : permalinkOf(POST_ARG);
  if (permalink === '') {
    await visit(p, `/r/${SUB}/new/`);
    await dismissSheets(p);
    permalink = await p.evaluate(() => {
      const posts = [...document.querySelectorAll('shreddit-post')];
      const app = posts.find((x) => x.getAttribute('post-type') === 'customPost') ?? posts[0];
      return app?.getAttribute('permalink') ?? '';
    });
    if (permalink === '') throw new Error(`no post in /r/${SUB}/new/`);
    console.log(`newest app post: ${permalink}`);
  }

  // 1. The feed, scrolled just far enough for the post's card to be whole.
  await visit(p, `/r/${SUB}/`);
  await dismissSheets(p);
  const posts = await p.$$('shreddit-post');
  const seen = await Promise.all(
    posts.map((h) =>
      h.evaluate((x) => ({
        link: x.getAttribute('permalink') ?? '',
        app: x.getAttribute('post-type') === 'customPost',
        index: x.getAttribute('feedindex') ?? '?',
      }))
    )
  );
  let pick = seen.findIndex((s) => s.link === permalink);
  if (pick < 0) {
    pick = Math.max(0, seen.findIndex((s) => s.app));
    note('the asked-for post is not in the feed; shooting the first app post there');
  }
  const feedEl = posts[pick];
  if (feedEl === undefined) throw new Error('no post in the feed');
  console.log(`feed post at index ${seen[pick]?.index ?? '?'}: ${seen[pick]?.link ?? ''}`);
  await bringIntoView(p, feedEl);
  const feedFrame = await gameFrame(feedEl);
  await bringIntoView(p, feedEl);
  await bringIntoView(p, feedFrame);
  await shootWithCard(p, feedFrame, 'feed');

  // 2. The post page, with its card whole.
  await visit(p, permalink);
  await dismissSheets(p);
  const post = await p.waitForSelector('shreddit-post', { timeout: 10000 });
  if (post === null) throw new Error('no post on its page');
  const postFrame = await gameFrame(post);
  await bringIntoView(p, post);
  const postY = await bringIntoView(p, postFrame);
  await shootWithCard(p, postFrame, 'post');

  // 3. The comments, folded comments and collapsed replies opened.
  const count = await p.evaluate(() => document.querySelectorAll('shreddit-comment-tree shreddit-comment').length);
  if (count === 0) note('the post has no comments on its page (logged out)');
  await expandReplies(p);
  await scrollTo(p, await threadScroll(p));
  await sleep(800);
  await dismissSheets(p);
  await paint(p);
  await p.screenshot({ path: join(OUT, 'thread.png') });
  const shown = await p.evaluate(() =>
    [...document.querySelectorAll('shreddit-comment-tree shreddit-comment')]
      .filter((c) => {
        const r = c.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight;
      })
      .map((c) => `${c.getAttribute('depth') === '0' ? '' : 'reply '}${c.getAttribute('author') ?? '?'}`)
  );
  console.log(`shot thread.png (${count} comments on the page; in view: ${shown.join(', ') || 'none'})`);

  // 4. The scroll from the card down to the comments.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await scrollTo(p, postY);
    await sleep(1200);
    await dismissSheets(p);
    await paint(p);
    const to = await threadScroll(p);
    await record(p, cdp, 'feed-to-thread', async () => {
      await sleep(1000);
      await glide(p, postY, to, 5000);
      await sleep(1000);
    });
    if ((await dismissSheets(p)) === 0) break;
    if (attempt === 0) console.log('a sheet came up during the clip: recording it again');
  }
};

const profile = mkdtempSync(join(tmpdir(), 'reddit-capture-'));
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  userDataDir: profile,
  args: ['--lang=en-US', '--accept-lang=en-US,en', '--hide-scrollbars', '--font-render-hinting=none', '--force-color-profile=srgb'],
  env: { ...process.env, LANG: 'en_US.UTF-8', LANGUAGE: 'en_US' },
});
try {
  const page = await browser.newPage();
  page.on('request', () => {
    requests += 1;
  });
  await page.setUserAgent({ userAgent: UA, platform: 'iPhone' });
  await page.setExtraHTTPHeaders({ 'Accept-Language': ACCEPT_LANGUAGE });
  await page.setViewport({ ...PHONE, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', { urlPatterns: BLOCKED.map((urlPattern) => ({ urlPattern, block: true })) });
  await cdp.send('Emulation.setLocaleOverride', { locale: 'en_US' });
  if (HIDE_ADS) {
    // A constructed sheet, which Reddit's content security policy allows.
    await page.evaluateOnNewDocument(() => {
      if (!location.hostname.endsWith('reddit.com')) return;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        'shreddit-ad-post, shreddit-comments-page-ad, shreddit-sidebar-ad, .promotedlink { display: none !important; }'
      );
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    });
  }
  await run(page, cdp);
  const session = (await browser.cookies()).some((c) => c.name === 'reddit_session');
  console.log(session ? 'WARNING: a reddit_session cookie is set (logged in?)' : 'logged out: no reddit_session cookie');
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
  if (process.env['KEEP_FRAMES'] === undefined) rmSync(FRAMES, { recursive: true, force: true });
}

// What was captured, with sizes.
console.log(`\n${requests} requests from the page${HIDE_ADS ? ', promoted posts hidden' : ''}. Captured in ${OUT}:`);
for (const name of ['feed.png', 'post.png', 'thread.png', 'feed-to-thread.mp4']) {
  const file = join(OUT, name);
  let bytes = 0;
  try {
    bytes = statSync(file).size;
  } catch {
    console.log(`  ${name}: missing`);
    continue;
  }
  const fields = name.endsWith('.mp4')
    ? 'stream=width,height,codec_name,pix_fmt,r_frame_rate,nb_frames:format=duration'
    : 'stream=width,height';
  const probe = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', fields, '-of', 'default=noprint_wrappers=1', file,
  ])
    .toString()
    .trim()
    .split('\n')
    .filter((l) => !l.endsWith('=N/A'))
    .join(', ');
  console.log(`  ${name}: ${(bytes / 1024).toFixed(0)} KB, ${probe}`);
}
if (notes.length > 0) console.log(`notes:\n${notes.map((n) => `  ${n}`).join('\n')}`);

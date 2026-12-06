// Record the demo video's footage: one clip per beat of video/PLAN.md, from
// the local harness, as a calm human would play it.
//
//   npm run build && node tools/dev/serve.ts --port 5480 &
//   node tools/video/capture.ts [--base http://localhost:5480] [--out video/footage]
//                               [--only plate,log] [--dpr 3] [--fps 30]
//
// Each clip is recorded with CDP Page.startScreencast: Chrome sends a frame
// whenever the page repaints (up to 60 a second), stamped with the
// compositor's time. The frames are written to disk as they come, then
// resampled onto an even grid (output frame k is the last frame painted by
// k / fps) and encoded by ffmpeg, so the clip runs at exactly the speed it
// was played, whatever the gaps between frames. Output: video/footage/<beat>.mp4 (H.264, yuv420p),
// a PNG still per beat in video/footage/stills/, and video/footage/timing.json
// with the seconds of each key moment inside each clip.
//
// Taps are shown with a small ink ring that this script adds to the page
// (page.evaluate, outside #app); nothing in src/ knows about it. Before a
// clip starts, the script waits for the faces, for every specimen <img> to be
// a finished raster (not the SVG stand-in) and for two quiet frames, so
// nothing pops in on camera. Where a screen animates as it mounts (the
// sprouts of the cracked page), the page's animations are held at zero while
// it loads and released once recording has begun.

import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import type { Browser, BrowserContext, CDPSession, Page } from 'puppeteer-core';
import type { PatchState } from '../../src/shared/api.ts';
import { chipLabel, parseRule, ruleKills } from '../../src/shared/rules.ts';
import type { Rule } from '../../src/shared/rules.ts';
import { TRAITS } from '../../src/shared/species.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const BASE = arg('--base', 'http://localhost:5480');
const OUT = resolve(arg('--out', 'video/footage'));
const STILLS = join(OUT, 'stills');
const FRAMES = join(OUT, '.frames');
const DPR = Number(arg('--dpr', '3'));
const FPS = Number(arg('--fps', '30'));
const ONLY = arg('--only', '')
  .split(',')
  .filter(Boolean);
mkdirSync(STILLS, { recursive: true });

const PHONE = { width: 390, height: 844 };

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const json = async (path: string): Promise<unknown> => (await fetch(BASE + path)).json();
const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const isState = (x: unknown): x is PatchState =>
  isRecord(x) && isRecord(x['today']) && isRecord(x['flush']) && 'sitting' in x;
const isFlushRules = (x: unknown): x is { flush: number; rule: Rule }[] =>
  Array.isArray(x) && x.every((f) => isRecord(f) && typeof f['flush'] === 'number' && isRecord(f['rule']));

/** The seeded avatars (tools/dev/serve.ts), answered from the harness. */
const AVATAR = /^https:\/\/avatars\.invalid\/snoovatar\/([\w-]+)\.png$/;

// --- the ink ring ----------------------------------------------------------------------
// Injected into every document the capture opens. A 2px ring in the page's
// sepia ink, no fill: pressed in as the finger lands, lifted and faded as it
// leaves. __drag moves one along with the content it scrolls.

const RING_SCRIPT = `
(() => {
  const INK = 'rgba(43, 32, 23, 0.78)';
  const make = (x, y) => {
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;width:34px;height:34px;' +
      'margin:-17px 0 0 -17px;border-radius:50%;box-sizing:border-box;border:2px solid ' + INK + ';' +
      'left:' + x + 'px;top:' + y + 'px;opacity:0;';
    document.documentElement.appendChild(el);
    return el;
  };
  window.__ringDown = (x, y) => {
    const el = make(x, y);
    window.__ring = el;
    el.animate([{ opacity: 0, transform: 'scale(0.55)' }, { opacity: 1, transform: 'scale(1)' }],
      { duration: 150, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'forwards' });
  };
  window.__ringUp = () => {
    const el = window.__ring;
    if (!el) return;
    window.__ring = null;
    const a = el.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.35)' }],
      { duration: 420, easing: 'ease-out', fill: 'forwards' });
    a.onfinish = () => el.remove();
  };
  // A finger drag that scrolls a box by dy, the ring travelling with the content.
  window.__drag = (selector, x, y, dy, ms) => new Promise((done) => {
    const box = document.querySelector(selector);
    if (!box) return done(0);
    const from = box.scrollTop;
    const to = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, from + dy));
    const dist = to - from;
    window.__ringDown(x, y);
    const el = window.__ring;
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    setTimeout(() => {
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / ms);
        const d = dist * ease(t);
        box.scrollTop = from + d;
        el.style.top = (y - d) + 'px';
        if (t < 1) requestAnimationFrame(step);
        else setTimeout(() => { window.__ringUp(); done(dist); }, 90);
      };
      requestAnimationFrame(step);
    }, 170);
  });
})();
`;

// --- recording ---------------------------------------------------------------------------

type Mark = { label: string; t: number };
type Clip = { beat: string; file: string; seconds: number; frames: number; marks: Mark[]; size: string };
const clips: Clip[] = [];

/** One screencast, frames to disk as they come, encoded on stop. */
class Recorder {
  private frames: { ts: number; file: string }[] = [];
  private marks: Mark[] = [];
  private t0 = 0;
  private dir: string;
  private handler: ((e: { data: string; metadata: { timestamp?: number }; sessionId: number }) => void) | null = null;
  private page: Page;
  private cdp: CDPSession;
  private beat: string;
  private size: { width: number; height: number };

  constructor(page: Page, cdp: CDPSession, beat: string, size: { width: number; height: number }) {
    this.page = page;
    this.cdp = cdp;
    this.beat = beat;
    this.size = size;
    this.dir = join(FRAMES, beat);
    rmSync(this.dir, { recursive: true, force: true });
    mkdirSync(this.dir, { recursive: true });
  }

  /** Wall-clock seconds. */
  private now(): number {
    return Date.now() / 1000;
  }

  /**
   * Chrome stamps each frame on its own clock; the first frame fixes the
   * offset to the wall clock, so marks (taken on the wall clock) and frames
   * share one timeline whatever Chrome's clock is.
   */
  private offset = 0;

  async start(): Promise<void> {
    this.handler = (e) => {
      void this.cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => undefined);
      const wall = this.now();
      const stamp = e.metadata.timestamp ?? wall;
      if (this.frames.length === 0) this.offset = wall - stamp;
      const file = join(this.dir, `${String(this.frames.length).padStart(5, '0')}.jpg`);
      writeFileSync(file, Buffer.from(e.data, 'base64'));
      this.frames.push({ ts: stamp + this.offset, file });
    };
    this.cdp.on('Page.screencastFrame', this.handler);
    await this.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 95,
      maxWidth: this.size.width * DPR,
      maxHeight: this.size.height * DPR,
      everyNthFrame: 1,
    });
    // A static page sends nothing until it repaints: nudge one paint.
    await this.page.evaluate(() => {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01;pointer-events:none';
      document.documentElement.appendChild(el);
      requestAnimationFrame(() => requestAnimationFrame(() => el.remove()));
    });
    for (let i = 0; i < 200 && this.frames.length === 0; i += 1) await sleep(10);
    this.t0 = this.frames[0]?.ts ?? this.now();
    this.mark('start');
  }

  mark(label: string): void {
    this.marks.push({ label, t: Math.round((this.now() - this.t0) * 100) / 100 });
  }

  async still(name = this.beat): Promise<void> {
    await this.page.screenshot({ path: join(STILLS, `${name}.png`) });
    this.mark(`still:${name}`);
  }

  async stop(): Promise<void> {
    const end = this.now();
    this.mark('end');
    await this.cdp.send('Page.stopScreencast');
    if (this.handler !== null) this.cdp.off('Page.screencastFrame', this.handler);
    await sleep(100);
    const frames = this.frames.filter((f) => f.ts <= end);
    if (frames.length === 0) throw new Error(`${this.beat}: no frames`);
    // Resample by hand onto an even grid: output frame k shows the last
    // frame Chrome had painted by t0 + k / FPS. (The concat demuxer would
    // round every stamp to its own 1/25 s time base and judder the motion.)
    // The sequence is links to the frames on disk, read at exactly FPS.
    const seq = join(this.dir, 'seq');
    mkdirSync(seq, { recursive: true });
    const seconds = end - this.t0;
    const count = Math.max(1, Math.round(seconds * FPS));
    let j = 0;
    for (let k = 0; k < count; k += 1) {
      const t = this.t0 + k / FPS + 0.002;
      while (j + 1 < frames.length && (frames[j + 1]?.ts ?? Infinity) <= t) j += 1;
      const src = frames[j]?.file ?? '';
      symlinkSync(src, join(seq, `${String(k).padStart(5, '0')}.jpg`));
    }
    const out = join(OUT, `${this.beat}.mp4`);
    execFileSync('ffmpeg', [
      '-loglevel', 'error', '-y',
      '-framerate', String(FPS), '-i', join(seq, '%05d.jpg'),
      '-vf', `scale=${this.size.width * DPR}:${this.size.height * DPR}:flags=lanczos:in_range=full:out_range=tv,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-profile:v', 'high', '-g', String(FPS), '-r', String(FPS),
      '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
      '-movflags', '+faststart', '-an', out,
    ]);
    // Chrome sends a frame only on a repaint, so a long gap is a still page.
    // Gaps of 34-200 ms are the ones that could show as a stutter in motion.
    const gaps = frames.slice(1).map((f, i) => f.ts - (frames[i]?.ts ?? f.ts));
    const smooth = gaps.filter((g) => g <= 0.034).length;
    const halting = gaps.filter((g) => g > 0.034 && g < 0.2).length;
    clips.push({
      beat: this.beat,
      file: out,
      seconds: Math.round(seconds * 100) / 100,
      frames: frames.length,
      marks: this.marks,
      size: `${this.size.width}x${this.size.height}@${DPR}x`,
    });
    console.log(
      `clip ${this.beat}: ${seconds.toFixed(2)} s, ${frames.length} source frames (${smooth} gaps under 34 ms, ${halting} of 34-200 ms)`
    );
    if (process.env['KEEP_FRAMES'] === undefined) rmSync(this.dir, { recursive: true, force: true });
  }
}

// --- the page ----------------------------------------------------------------------------

type Session = { context: BrowserContext; page: Page; cdp: CDPSession; who: string };

/**
 * A fresh context as this viewer. frozen: the page's animations are held at
 * zero while it loads (Animation.setPlaybackRate 0), to be released once
 * recording has begun.
 */
const open = async (
  browser: Browser,
  who: string,
  size = PHONE,
  path = '/game.html',
  frozen = false
): Promise<Session> => {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log(`  page error (${who}): ${String(e)}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !AVATAR.test(m.location().url ?? '')) console.log(`  console (${who}): ${m.text()}`);
  });
  await page.setViewport({ ...size, deviceScaleFactor: DPR });
  await page.evaluateOnNewDocument(RING_SCRIPT);
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const avatar = AVATAR.exec(request.url());
    if (avatar !== null) {
      void fetch(`${BASE}/__dev/avatar/${avatar[1]}.svg`)
        .then((res) => res.text())
        .then((body) => request.respond({ status: 200, contentType: 'image/svg+xml', body }));
      return;
    }
    // The feed card's Forage would open game.html in the card's own frame
    // here (on Reddit it opens the expanded view): a 204 keeps the card on
    // screen after the tap.
    if (request.isNavigationRequest() && blockGame && /\/game\.html/.test(request.url())) {
      void request.respond({ status: 204, body: '' });
      return;
    }
    void request.continue();
  });
  const cdp = await page.createCDPSession();
  await cdp.send('Animation.enable');
  if (frozen) await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 });
  const sep = path.includes('?') ? '&' : '?';
  await page.goto(`${BASE}${path}${sep}as=${who}`, { waitUntil: 'domcontentloaded' });
  if (frozen) await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 });
  return { context, page, cdp, who };
};

let blockGame = false;

/** Faces loaded, every specimen a finished raster, then two quiet frames. */
const settle = async (p: Page, extra = 300): Promise<void> => {
  await p.evaluate(() => document.fonts.ready.then(() => undefined));
  await p
    .waitForFunction(
      () => {
        const imgs = [...document.querySelectorAll('img')].filter((i) => i.getBoundingClientRect().width > 0);
        return imgs.every(
          (i) => i.complete && i.naturalWidth > 0 && !i.src.startsWith('data:image/svg') && !i.src.includes('svg%2B')
        );
      },
      { timeout: 6000, polling: 100 }
    )
    .catch(() => console.log('  (some specimen images were still SVG stand-ins)'));
  await p.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  );
  await sleep(extra);
};

const screen = async (p: Page, kind: string, timeout = 8000): Promise<void> => {
  await p.waitForSelector(`#app[data-screen="${kind}"]`, { timeout });
};

const centre = async (p: Page, selector: string): Promise<{ x: number; y: number }> => {
  const el = await p.waitForSelector(selector, { timeout: 5000, visible: true });
  const box = el === null ? null : await el.boundingBox();
  if (box === null) throw new Error(`no box for ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** A button by its words. */
const buttonSel = (text: string) => `xpath///button[contains(normalize-space(.), ${JSON.stringify(text)})]`;

/** A calm tap: the ring lands, the finger rests a moment, lifts. */
const tapAt = async (p: Page, x: number, y: number): Promise<void> => {
  await p.mouse.move(x, y);
  await p.evaluate((a, b) => (window as unknown as { __ringDown: (x: number, y: number) => void }).__ringDown(a, b), x, y);
  await sleep(170);
  await p.mouse.down();
  await sleep(90);
  await p.mouse.up();
  await p.evaluate(() => (window as unknown as { __ringUp: () => void }).__ringUp());
};

const tap = async (p: Page, selector: string, rec?: Recorder, label?: string): Promise<void> => {
  const { x, y } = await centre(p, selector);
  rec?.mark(label ?? `tap ${selector}`);
  await tapAt(p, x, y);
};

const tapButton = async (p: Page, text: string, rec?: Recorder): Promise<void> =>
  tap(p, buttonSel(text), rec, `tap "${text}"`);

/** Plain, unrecorded click (setup between clips). */
const press = async (p: Page, selector: string): Promise<void> => {
  const { x, y } = await centre(p, selector);
  await p.mouse.click(x, y);
};

// --- the world, for choosing what to eat ---------------------------------------------------

const stateOf = async (p: Page): Promise<PatchState> => {
  const data: unknown = await p.evaluate(async () => (await fetch('/api/patch')).json());
  const state = isRecord(data) ? data['state'] : null;
  if (!isState(state)) throw new Error('no state');
  return state;
};

const ruleOf = async (day: number, flush: number): Promise<Rule> => {
  const data = await json('/__dev/state');
  const days = isRecord(data) && isRecord(data['days']) ? data['days'] : {};
  const list = days[String(day)];
  const found = isFlushRules(list) ? list.find((f) => f.flush === flush) : undefined;
  if (found === undefined) throw new Error('no such flush');
  const parsed = parseRule(found.rule);
  return parsed ?? found.rule;
};

const figSel = (i: number) => `.plate-figs .fig:nth-child(${i + 1})`;

/** From a first visit: past the cracked page, to the plate. */
const toPlate = async (p: Page): Promise<void> => {
  await p.waitForSelector('#app[data-screen="cracked"], #app[data-screen="plate"]', { timeout: 8000 });
  if ((await p.$('#app[data-screen="cracked"]')) !== null) await press(p, buttonSel('Forage the'));
  await screen(p, 'plate');
};

/** Unrecorded: eat figure i and wait for the verdict to settle. */
const eatQuiet = async (p: Page, i: number): Promise<void> => {
  await press(p, figSel(i));
  await press(p, buttonSel('Eat it'));
  await p.waitForSelector('.stage--lived, .stage--died', { timeout: 8000 });
  await sleep(1600);
};

type Plan = { who: string; safe: number; deadly: number; ruledOut: number; deathRuledOut: number };

/**
 * Rehearse off camera: for a forager, which safe figure to eat first (one
 * that rules out theories without cracking the flush), and which deadly one
 * after it does not crack the flush either but still rules something out,
 * so the death reads as evidence for the next forager.
 */
const rehearse = async (browser: Browser, who: string, needDeadly: boolean): Promise<Plan | null> => {
  const trial = async (steps: number[]): Promise<{ flush: number; standing: number; startFlush: number; startStanding: number } | null> => {
    await json('/__dev/reset');
    const s = await open(browser, who);
    try {
      await toPlate(s.page);
      const before = await stateOf(s.page);
      for (const [k, i] of steps.entries()) {
        if (k > 0) {
          await press(s.page, buttonSel('Eat another'));
          await screen(s.page, 'plate');
        }
        await eatQuiet(s.page, i);
      }
      const after = await stateOf(s.page);
      return {
        flush: after.flush.flush,
        standing: after.flush.standing,
        startFlush: before.flush.flush,
        startStanding: before.flush.standing,
      };
    } catch {
      return null;
    } finally {
      await s.context.close();
    }
  };
  await json('/__dev/reset');
  const s = await open(browser, who);
  await toPlate(s.page);
  const state = await stateOf(s.page);
  await s.context.close();
  const sitting = state.sitting;
  if (sitting === null) return null;
  const rule = await ruleOf(state.today.day, sitting.flush);
  const safe = sitting.hand.flatMap((id, i) => (ruleKills(rule, id) ? [] : [i]));
  const deadly = sitting.hand.flatMap((id, i) => (ruleKills(rule, id) ? [i] : []));
  let best: Plan | null = null;
  for (const a of safe) {
    const r = await trial([a]);
    if (r === null || r.flush !== r.startFlush || r.standing <= 1) continue;
    const ruledOut = r.startStanding - r.standing;
    if (!needDeadly) {
      if (best === null || ruledOut > best.ruledOut) best = { who, safe: a, deadly: -1, ruledOut, deathRuledOut: 0 };
      continue;
    }
    for (const d of deadly) {
      const r2 = await trial([a, d]);
      if (r2 === null || r2.flush !== r2.startFlush || r2.standing <= 1) continue;
      const deathRuledOut = r.standing - r2.standing;
      const better =
        best === null ||
        (deathRuledOut > 0 && best.deathRuledOut === 0) ||
        ((deathRuledOut > 0) === (best.deathRuledOut > 0) && ruledOut > best.ruledOut);
      if (better) best = { who, safe: a, deadly: d, ruledOut, deathRuledOut };
    }
  }
  console.log(`rehearsed ${who}: ${best === null ? 'no plan' : JSON.stringify(best)}`);
  return best;
};

const choose = async (browser: Browser, names: string[], needDeadly: boolean): Promise<Plan> => {
  for (const who of names) {
    const plan = await rehearse(browser, who, needDeadly);
    if (plan !== null && plan.ruledOut > 0 && (!needDeadly || plan.deathRuledOut > 0)) return plan;
  }
  throw new Error(`no forager among ${names.join(', ')} gives a clean plan`);
};

// --- the beats -------------------------------------------------------------------------------

const want = (beat: string) => ONLY.length === 0 || ONLY.includes(beat);

/** The scroll offset inside the Log that brings this row near the top. */
const rowOffset = (p: Page, text: string): Promise<number> =>
  p.evaluate((t) => {
    const box = document.querySelector('.log-rows');
    if (box === null) return 0;
    const row = [...box.querySelectorAll('li')].find((li) => (li.textContent ?? '').includes(t));
    if (row === undefined) return 0;
    return row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
  }, text);

const scrollTop = (p: Page): Promise<number> =>
  p.evaluate(() => document.querySelector('.log-rows')?.scrollTop ?? 0);

/** A finger drag inside the Log. */
const drag = async (p: Page, dy: number, ms: number, rec: Recorder, label: string): Promise<void> => {
  const box = await p.$eval('.log-rows', (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width * 0.7, top: r.top, bottom: r.bottom };
  });
  const y = Math.min(box.bottom - 30, box.top + Math.max(60, Math.min(dy, box.bottom - box.top - 40)) + 20);
  rec.mark(label);
  await p.evaluate(
    (sel, x, yy, d, t) =>
      (window as unknown as { __drag: (s: string, x: number, y: number, d: number, t: number) => Promise<number> }).__drag(sel, x, yy, d, t),
    '.log-rows',
    box.x,
    y,
    dy,
    ms
  );
};

const run = async (browser: Browser): Promise<void> => {
  // The main forager: plate, Log, a bite that lives and a bite that dies.
  const needMain = ['plate', 'log', 'lived', 'died'].some(want);
  const main = needMain
    ? await choose(browser, ['quietbracken', 'fernwhistle', 'mosscap_annie', 'old_inkcap', 'tansy_vale'], true)
    : null;

  if (main !== null) {
    await json('/__dev/reset');
    const s = await open(browser, main.who);
    const p = s.page;
    await toPlate(p);
    await settle(p, 500);

    if (want('plate')) {
      const rec = new Recorder(p, s.cdp, 'plate', PHONE);
      await rec.start();
      await sleep(2200);
      await tap(p, figSel(main.safe), rec, 'tap a mushroom');
      await sleep(500);
      rec.mark('tag open: traits and tallies');
      await sleep(1400);
      await rec.still();
      await sleep(3600);
      await rec.stop();
      await p.reload({ waitUntil: 'domcontentloaded' });
      await toPlate(p);
      await settle(p, 500);
    }

    if (want('log')) {
      const rec = new Recorder(p, s.cdp, 'log', PHONE);
      await rec.start();
      rec.mark('Log top: an old-timer, struck-through wrong calls');
      await sleep(2600);
      const death = await rowOffset(p, 'saltmarsh');
      const top = await scrollTop(p);
      // Two unhurried drags to bring the death up, a pause on it.
      const first = Math.round((death - top) * 0.5);
      await drag(p, first, 1300, rec, 'drag 1');
      await sleep(900);
      await drag(p, death - top - first - 8, 1300, rec, 'drag 2');
      await sleep(400);
      rec.mark('a death with its epitaph in view');
      await sleep(1200);
      await rec.still();
      await sleep(1600);
      // An old-timer's name opens what the patch knows of them.
      const old = await p.evaluate(() => {
        const box = document.querySelector('.log-rows');
        if (box === null) return -1;
        const br = box.getBoundingClientRect();
        const names = [...box.querySelectorAll('.who--old')];
        return names.findIndex((n) => {
          const r = n.getBoundingClientRect();
          return r.top > br.top + 10 && r.bottom < br.bottom - 120;
        });
      });
      if (old >= 0) {
        const pos = await p.evaluate((k) => {
          const n = document.querySelectorAll('.log-rows .who--old')[k];
          const r = n?.getBoundingClientRect();
          return r === undefined ? null : { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2 };
        }, old);
        if (pos !== null) {
          rec.mark('tap an old-timer');
          await tapAt(p, pos.x, pos.y);
          await sleep(600);
          rec.mark("old-timer's bio open");
          await sleep(2600);
        }
      } else {
        await sleep(1500);
      }
      await rec.stop();
      await p.reload({ waitUntil: 'domcontentloaded' });
      await toPlate(p);
      await settle(p, 500);
    }

    if (want('lived') || want('died')) {
      if (want('lived')) {
        const rec = new Recorder(p, s.cdp, 'lived', PHONE);
        await rec.start();
        await sleep(1400);
        await tap(p, figSel(main.safe), rec, 'tap a mushroom');
        await sleep(1700);
        await tapButton(p, 'Eat it', rec);
        rec.mark('chewing');
        await p.waitForSelector('.stage--lived', { timeout: 8000 });
        rec.mark('verdict: tick, points, "You lived."');
        await sleep(1500);
        rec.mark('survival line and points banked, settled');
        await rec.still();
        await sleep(3000);
        await rec.stop();
      } else {
        await eatQuiet(p, main.safe);
      }
      await press(p, buttonSel('Eat another'));
      await screen(p, 'plate');
      await settle(p, 500);
      if (want('died')) {
        const rec = new Recorder(p, s.cdp, 'died', PHONE);
        await rec.start();
        await sleep(1400);
        await tap(p, figSel(main.deadly), rec, 'tap a mushroom');
        await sleep(1700);
        await tapButton(p, 'Eat it', rec);
        rec.mark('chewing');
        await p.waitForSelector('.stage--died', { timeout: 8000 });
        rec.mark('verdict: the cross stamp');
        await sleep(450);
        rec.mark('erratum slip tips in');
        await sleep(1300);
        rec.mark('slip and epitaph settled');
        await rec.still();
        await sleep(3800);
        await rec.stop();
      }
    }
    await s.context.close();
  }

  // The call, then its account and the share.
  if (want('call') || want('end')) {
    const caller = await choose(browser, ['fernhollow', 'wren_at_dusk', 'bracket_fungus', 'hazel_moor'], false);
    await json('/__dev/reset');
    const s = await open(browser, caller.who);
    const p = s.page;
    await toPlate(p);
    await eatQuiet(p, caller.safe);
    await press(p, buttonSel('Eat another'));
    await screen(p, 'plate');
    await settle(p, 500);
    const state = await stateOf(p);
    const rule = await ruleOf(state.today.day, state.flush.flush);
    const lits = rule.tier === 1 ? [rule.a] : [rule.a, rule.b];

    const rec = want('call') ? new Recorder(p, s.cdp, 'call', PHONE) : null;
    if (rec !== null) {
      await rec.start();
      await sleep(1400);
      await tapButton(p, 'Call it', rec);
      await screen(p, 'call');
      await settle(p, 0);
      rec.mark('Form of Assertion open');
      await sleep(2000);
      for (const [k, lit] of lits.entries()) {
        const t = TRAITS.find((x) => x.key === lit.trait);
        if (t === undefined) continue;
        await tap(p, `.words-trait::-p-text(${t.label})`, rec, `blank ${k + 1}: trait "${t.label}"`);
        await sleep(1100);
        const word = chipLabel(lit);
        await tap(p, `xpath///button[@class="word"][normalize-space(.)=${JSON.stringify(word)}]`, rec, `blank ${k + 1}: "${word}"`);
        await sleep(1400);
      }
      rec.mark('sentence complete');
      await sleep(1000);
      await rec.still();
      await sleep(1400);
      await tapButton(p, 'Sign and call it', rec);
      await screen(p, 'end');
      await sleep(300);
      rec.mark('result: the account with the call');
      await sleep(1500);
      await rec.still('call-result');
      await sleep(2200);
      await rec.stop();
    } else {
      await press(p, buttonSel('Call it'));
      for (const lit of lits) {
        const t = TRAITS.find((x) => x.key === lit.trait);
        if (t === undefined) continue;
        await p.locator(`.words-trait::-p-text(${t.label})`).click();
        await p.locator(`.word::-p-text(${chipLabel(lit)})`).click();
      }
      await press(p, buttonSel('Sign and call it'));
      await screen(p, 'end');
      await settle(p, 400);
    }

    if (want('end')) {
      await settle(p, 300);
      const end = new Recorder(p, s.cdp, 'end', PHONE);
      await end.start();
      end.mark('end card: account rendered');
      await sleep(3200);
      await end.still('end');
      await sleep(600);
      await tapButton(p, 'Share this under the pinned comment', end);
      await p
        .waitForFunction(() => document.body.innerText.includes('Shared under the pinned comment'), { timeout: 8000 })
        .catch(() => console.log('  (the share line did not appear)'));
      end.mark('"Shared under the pinned comment."');
      await sleep(1600);
      await end.still('end-shared');
      await sleep(2000);
      await end.stop();
    }
    await s.context.close();
  }

  // A first visit to a cracked flush: its page, then the Field Guide.
  if (want('cracked')) {
    await json('/__dev/reset');
    const s = await open(browser, 'mossgate_pip', PHONE, '/game.html', true);
    const p = s.page;
    await screen(p, 'cracked');
    await settle(p, 300);
    const rec = new Recorder(p, s.cdp, 'cracked', PHONE);
    await rec.start();
    await sleep(300);
    rec.mark('animations released: the sprouts come up');
    await s.cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
    await sleep(1500);
    rec.mark('cracked page settled: rule, figures, honours');
    await sleep(1500);
    await rec.still();
    await sleep(2700);
    await tapButton(p, 'Field Guide', rec);
    await p.waitForSelector('.gline', { timeout: 8000 });
    await settle(p, 0);
    rec.mark('the Field Guide');
    await sleep(1600);
    await rec.still('fieldguide');
    await sleep(2400);
    await rec.stop();
    await s.context.close();
  }

  // The feed card, settled, then a tap on Forage.
  if (want('card')) {
    for (const size of [
      { width: 390, height: 512 },
      { width: 720, height: 512 },
    ]) {
      await json('/__dev/reset');
      blockGame = true;
      const s = await open(browser, 'reader', size, '/splash.html', true);
      const p = s.page;
      await p.waitForSelector('.tally .num', { timeout: 8000 });
      await settle(p, 300);
      const beat = size.width === 390 ? 'card' : `card-${size.width}`;
      const rec = new Recorder(p, s.cdp, beat, size);
      await rec.start();
      await s.cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
      rec.mark('card settled');
      await sleep(1800);
      await rec.still(beat);
      await sleep(1600);
      await tapButton(p, 'Forage', rec);
      await sleep(1600);
      await rec.stop();
      blockGame = false;
      await s.context.close();
    }
  }
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--hide-scrollbars', '--font-render-hinting=none', '--force-color-profile=srgb'],
});
try {
  await run(browser);
} finally {
  await browser.close();
  if (process.env['KEEP_FRAMES'] === undefined) rmSync(FRAMES, { recursive: true, force: true });
}

// Probe each clip as written and keep the timing beside the footage.
for (const c of clips) {
  const probe = execFileSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=codec_name,pix_fmt,width,height,r_frame_rate,nb_frames:format=duration',
    '-of', 'json', c.file,
  ]).toString();
  console.log(`${c.beat}: ${probe.replace(/\s+/g, ' ')}`);
}
const timingPath = join(OUT, 'timing.json');
let previous: Clip[] = [];
try {
  const { readFileSync } = await import('node:fs');
  const old: unknown = JSON.parse(readFileSync(timingPath, 'utf8'));
  if (Array.isArray(old)) previous = old.filter((c): c is Clip => isRecord(c) && typeof c['beat'] === 'string');
} catch {
  previous = [];
}
const merged = [...previous.filter((c) => !clips.some((n) => n.beat === c.beat)), ...clips].map((c) => ({
  ...c,
  file: c.file.replace(`${resolve('.')}/`, ''),
}));
writeFileSync(timingPath, `${JSON.stringify(merged, null, 2)}\n`);
console.log(`done; ${clips.length} clip(s) in ${OUT}`);

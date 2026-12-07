// The recording kit of tools/video/capture.ts, as a module, for scripts that
// record footage from the local harness (tools/video/story.ts). capture.ts
// keeps its own copy so the old video's footage can be remade exactly.
//
// A clip is recorded with CDP Page.startScreencast: Chrome sends a frame
// whenever the page repaints, stamped with the compositor's time. Frames go
// to disk as they come, are resampled onto an even grid (output frame k is
// the last frame painted by k / fps) and encoded by ffmpeg (H.264, yuv420p),
// so a clip runs at exactly the speed it was played.
//
// Taps are shown with a small ink ring injected into the page (outside #app);
// nothing in src/ knows about it. Before a clip starts, settle() waits for
// the faces, for every specimen <img> to be a finished raster and for two
// quiet frames, so nothing pops in on camera.
//
// Regions: region() reads bounding boxes from the DOM at the moment they
// matter, in CSS px of the page, stamped with the clip's time, so a composer
// can zoom into exactly that part of the frame.

import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import type { Browser, BrowserContext, CDPSession, Page } from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export type Size = { width: number; height: number };
export const PHONE: Size = { width: 390, height: 844 };

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The seeded avatars (tools/dev/serve.ts), answered from the harness. */
const AVATAR = /^https:\/\/avatars\.invalid\/snoovatar\/([\w-]+)\.png$/;

// --- the ink ring ----------------------------------------------------------------------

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
})();
`;

// --- regions ------------------------------------------------------------------------------

/**
 * What to measure. A selector names the first visible match; `text` narrows
 * it to the first whose text contains that; `first: n` takes the union of the
 * first n visible matches; `union` the union of several specs.
 */
export type Spec = string | { sel: string; text?: string; first?: number } | { union: Spec[] };

export type Box = { x: number; y: number; w: number; h: number };
export type Region = { name: string; t: number; box: Box; text: string; clipped: boolean; note?: string };

/** Measured in the page: a plain function, serialised by puppeteer. */
const measure = (spec: unknown): { box: { x: number; y: number; w: number; h: number }; text: string } | null => {
  type S = string | { sel: string; text?: string; first?: number } | { union: S[] };
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const one = (s: S): { l: number; t: number; r: number; b: number; text: string } | null => {
    if (typeof s !== 'string' && 'union' in s) {
      const parts = s.union.map(one).filter((p): p is NonNullable<typeof p> => p !== null);
      if (parts.length === 0) return null;
      return {
        l: Math.min(...parts.map((p) => p.l)),
        t: Math.min(...parts.map((p) => p.t)),
        r: Math.max(...parts.map((p) => p.r)),
        b: Math.max(...parts.map((p) => p.b)),
        text: parts.map((p) => p.text).join(' / '),
      };
    }
    const sel = typeof s === 'string' ? s : s.sel;
    let els = [...document.querySelectorAll(sel)].filter(visible);
    if (typeof s !== 'string' && s.text !== undefined) {
      const want = s.text;
      els = els.filter((e) => (e.textContent ?? '').replace(/\s+/g, ' ').includes(want));
    }
    const n = typeof s !== 'string' && s.first !== undefined ? s.first : 1;
    els = els.slice(0, n);
    if (els.length === 0) return null;
    const rs = els.map((e) => e.getBoundingClientRect());
    return {
      l: Math.min(...rs.map((r) => r.left)),
      t: Math.min(...rs.map((r) => r.top)),
      r: Math.max(...rs.map((r) => r.right)),
      b: Math.max(...rs.map((r) => r.bottom)),
      text: els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).join(' | ').slice(0, 160),
    };
  };
  const got = one(spec as S);
  if (got === null) return null;
  return { box: { x: got.l, y: got.t, w: got.r - got.l, h: got.b - got.t }, text: got.text };
};

// --- recording ---------------------------------------------------------------------------

export type Mark = { label: string; t: number; x?: number; y?: number };
export type Clip = {
  beat: string;
  file: string;
  seconds: number;
  frames: number;
  size: string;
  marks: Mark[];
  regions: Region[];
};

export type Kit = {
  base: string;
  out: string;
  stills: string;
  dpr: number;
  fps: number;
  clips: Clip[];
  /** While true, a navigation to game.html answers 204 (the feed card's Forage). */
  blockGame: boolean;
};

export const makeKit = (base: string, out: string, dpr = 3, fps = 30): Kit => {
  const stills = join(out, 'stills');
  mkdirSync(stills, { recursive: true });
  return { base, out, stills, dpr, fps, clips: [], blockGame: false };
};

/** One screencast, frames to disk as they come, encoded on stop. */
export class Recorder {
  private frames: { ts: number; file: string }[] = [];
  readonly marks: Mark[] = [];
  readonly regions: Region[] = [];
  private t0 = 0;
  private offset = 0;
  private dir: string;
  private handler: ((e: { data: string; metadata: { timestamp?: number }; sessionId: number }) => void) | null = null;

  private kit: Kit;
  private page: Page;
  private cdp: CDPSession;
  readonly beat: string;
  private size: Size;

  constructor(kit: Kit, page: Page, cdp: CDPSession, beat: string, size: Size = PHONE) {
    this.kit = kit;
    this.page = page;
    this.cdp = cdp;
    this.beat = beat;
    this.size = size;
    this.dir = join(kit.out, '.frames', beat);
    rmSync(this.dir, { recursive: true, force: true });
    mkdirSync(this.dir, { recursive: true });
  }

  private now(): number {
    return Date.now() / 1000;
  }

  /** Seconds since the clip's first frame. */
  t(): number {
    return Math.round((this.now() - this.t0) * 100) / 100;
  }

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
      maxWidth: this.size.width * this.kit.dpr,
      maxHeight: this.size.height * this.kit.dpr,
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

  mark(label: string, at?: { x: number; y: number }): void {
    this.marks.push({ label, t: this.t(), ...(at === undefined ? {} : { x: Math.round(at.x), y: Math.round(at.y) }) });
  }

  /** Measure named regions now. A missing one is reported, not fatal. */
  async region(named: Record<string, Spec>, note?: string): Promise<void> {
    const t = this.t();
    for (const [name, spec] of Object.entries(named)) {
      const got = await this.page.evaluate(measure, spec);
      if (got === null) {
        console.log(`  (${this.beat}: region "${name}" not found)`);
        continue;
      }
      const b = got.box;
      const clipped = b.x < 0 || b.y < 0 || b.x + b.w > this.size.width + 0.5 || b.y + b.h > this.size.height + 0.5;
      const box = {
        x: Math.round(b.x * 10) / 10,
        y: Math.round(b.y * 10) / 10,
        w: Math.round(b.w * 10) / 10,
        h: Math.round(b.h * 10) / 10,
      };
      this.regions.push({ name, t, box, text: got.text, clipped, ...(note === undefined ? {} : { note }) });
    }
  }

  async still(name = this.beat): Promise<void> {
    await this.page.screenshot({ path: join(this.kit.stills, `${name}.png`) });
    this.mark(`still:${name}`);
  }

  async stop(): Promise<Clip> {
    const end = this.now();
    this.mark('end');
    await this.cdp.send('Page.stopScreencast');
    if (this.handler !== null) this.cdp.off('Page.screencastFrame', this.handler);
    await sleep(100);
    const frames = this.frames.filter((f) => f.ts <= end);
    if (frames.length === 0) throw new Error(`${this.beat}: no frames`);
    const seq = join(this.dir, 'seq');
    mkdirSync(seq, { recursive: true });
    const seconds = end - this.t0;
    const fps = this.kit.fps;
    const count = Math.max(1, Math.round(seconds * fps));
    let j = 0;
    for (let k = 0; k < count; k += 1) {
      const t = this.t0 + k / fps + 0.002;
      while (j + 1 < frames.length && (frames[j + 1]?.ts ?? Infinity) <= t) j += 1;
      symlinkSync(frames[j]?.file ?? '', join(seq, `${String(k).padStart(5, '0')}.jpg`));
    }
    const out = join(this.kit.out, `${this.beat}.mp4`);
    const dpr = this.kit.dpr;
    execFileSync('ffmpeg', [
      '-loglevel', 'error', '-y',
      '-framerate', String(fps), '-i', join(seq, '%05d.jpg'),
      '-vf', `scale=${this.size.width * dpr}:${this.size.height * dpr}:flags=lanczos:in_range=full:out_range=tv,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-profile:v', 'high', '-g', String(fps), '-r', String(fps),
      '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
      '-movflags', '+faststart', '-an', out,
    ]);
    const gaps = frames.slice(1).map((f, i) => f.ts - (frames[i]?.ts ?? f.ts));
    const halting = gaps.filter((g) => g > 0.034 && g < 0.2).length;
    const clip: Clip = {
      beat: this.beat,
      file: out,
      seconds: Math.round(seconds * 100) / 100,
      frames: frames.length,
      size: `${this.size.width}x${this.size.height}@${dpr}x`,
      marks: this.marks,
      regions: this.regions,
    };
    this.kit.clips.push(clip);
    console.log(`clip ${this.beat}: ${seconds.toFixed(2)} s, ${frames.length} source frames (${halting} gaps of 34-200 ms)`);
    if (process.env['KEEP_FRAMES'] === undefined) rmSync(this.dir, { recursive: true, force: true });
    return clip;
  }
}

// --- the page ----------------------------------------------------------------------------

export type Session = { context: BrowserContext; page: Page; cdp: CDPSession; who: string };

export const launch = (): Promise<Browser> =>
  puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--hide-scrollbars', '--font-render-hinting=none', '--force-color-profile=srgb'],
  });

/** A fresh context as this viewer. frozen: animations held at zero while it loads. */
export const open = async (
  kit: Kit,
  browser: Browser,
  who: string,
  size: Size = PHONE,
  path = '/game.html',
  frozen = false
): Promise<Session> => {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log(`  page error (${who}): ${String(e)}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !AVATAR.test(m.location().url ?? '')) console.log(`  console (${who}): ${m.text()}`);
  });
  await page.setViewport({ ...size, deviceScaleFactor: kit.dpr });
  await page.evaluateOnNewDocument(RING_SCRIPT);
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const avatar = AVATAR.exec(request.url());
    if (avatar !== null) {
      void fetch(`${kit.base}/__dev/avatar/${avatar[1]}.svg`)
        .then((res) => res.text())
        .then((body) => request.respond({ status: 200, contentType: 'image/svg+xml', body }));
      return;
    }
    if (request.isNavigationRequest() && kit.blockGame && /\/game\.html/.test(request.url())) {
      void request.respond({ status: 204, body: '' });
      return;
    }
    void request.continue();
  });
  const cdp = await page.createCDPSession();
  await cdp.send('Animation.enable');
  if (frozen) await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 });
  const sep = path.includes('?') ? '&' : '?';
  await page.goto(`${kit.base}${path}${sep}as=${who}`, { waitUntil: 'domcontentloaded' });
  if (frozen) await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 });
  return { context, page, cdp, who };
};

/** Faces loaded, every specimen a finished raster, then two quiet frames. */
export const settle = async (p: Page, extra = 300): Promise<void> => {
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
  await p.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await sleep(extra);
};

export const screen = async (p: Page, kind: string, timeout = 8000): Promise<void> => {
  await p.waitForSelector(`#app[data-screen="${kind}"]`, { timeout });
};

export const centre = async (p: Page, selector: string): Promise<{ x: number; y: number }> => {
  const el = await p.waitForSelector(selector, { timeout: 5000, visible: true });
  const box = el === null ? null : await el.boundingBox();
  if (box === null) throw new Error(`no box for ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** A button by its words. */
export const buttonSel = (text: string) => `xpath///button[contains(normalize-space(.), ${JSON.stringify(text)})]`;

/** A calm tap: the ring lands, the finger rests a moment, lifts. */
export const tapAt = async (p: Page, x: number, y: number): Promise<void> => {
  await p.mouse.move(x, y);
  await p.evaluate((a, b) => (window as unknown as { __ringDown: (x: number, y: number) => void }).__ringDown(a, b), x, y);
  await sleep(170);
  await p.mouse.down();
  await sleep(90);
  await p.mouse.up();
  await p.evaluate(() => (window as unknown as { __ringUp: () => void }).__ringUp());
};

export const tap = async (p: Page, selector: string, rec: Recorder | null, label: string): Promise<void> => {
  const at = await centre(p, selector);
  rec?.mark(label, at);
  await tapAt(p, at.x, at.y);
};

export const tapButton = async (p: Page, text: string, rec: Recorder | null): Promise<void> =>
  tap(p, buttonSel(text), rec, `tap "${text}"`);

/** Plain, unrecorded click (setup between clips). */
export const press = async (p: Page, selector: string): Promise<void> => {
  const { x, y } = await centre(p, selector);
  await p.mouse.click(x, y);
};

// Record the demo video's footage as ONE continuous story on one flush of the
// local harness's seeded world, with the screen regions a composer zooms into.
//
//   npm run build && node tools/dev/serve.ts --port 5480 &
//   node tools/video/story.ts [--base http://localhost:5480] [--out video/footage2] [--only a-plate,a-call]
//
// The cast is chosen first by tools/video/story-plan.ts (rehearsed off camera
// against the real /api routes), then the story is played once, in order,
// on a world reset once:
//
//   card, card-720   today's feed card, before anyone below has played
//   a-plate          A opens today's patch: the plate, five mushrooms, pay dots
//   a-lived          A taps one whose tag looks safe, eats it, lives
//   a-died           A taps a riskier one that pays more, eats it, dies; the
//                    erratum slip; the Log's theories-left count goes down
//   a-call           A, dead, calls the true rule from chips, signs: right
//   b-crack          B, same flush, eats the one that leaves one theory: cracked
//   b-guide          B stops; the account says the tasting cracked the flush;
//                    the Field Guide's newest line is the rule A called
//   cracked          the next visitor opens the patch: the cracked page, the
//                    same rule, its honours, then the Field Guide
//   a-end            A comes back: A's end card
//   card-after       the feed card afterwards (the next flush already open)
//
// Output in --out: <beat>.mp4 (H.264 yuv420p, 30 fps, 390x844 at DPR 3),
// stills/<name>.png, timing.json (clips, marks, taps), regions.json
// (bounding boxes in CSS px of the page, with the time in the clip), plan.json.

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import type { Page } from 'puppeteer-core';
import type { PatchState } from '../../src/shared/api.ts';
import { chipLabel, describeRule } from '../../src/shared/rules.ts';
import { TRAITS } from '../../src/shared/species.ts';
import { plan, reset } from './story-plan.ts';
import type { StoryPlan } from './story-plan.ts';
import {
  PHONE,
  Recorder,
  buttonSel,
  launch,
  makeKit,
  open,
  press,
  screen,
  settle,
  sleep,
  tap,
  tapButton,
} from './recorder.ts';
import type { Clip, Kit, Spec } from './recorder.ts';

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const BASE = arg('--base', 'http://localhost:5480');
const OUT = resolve(arg('--out', 'video/footage2'));
const ONLY = arg('--only', '').split(',').filter(Boolean);
const want = (beat: string) => ONLY.length === 0 || ONLY.includes(beat);

const kit: Kit = makeKit(BASE, OUT, Number(arg('--dpr', '3')), Number(arg('--fps', '30')));

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

const isState = (x: unknown): x is PatchState =>
  isRecord(x) && isRecord(x['today']) && isRecord(x['flush']) && 'sitting' in x;

const stateOf = async (p: Page): Promise<PatchState> => {
  const data: unknown = await p.evaluate(async () => (await fetch('/api/patch')).json());
  const state = isRecord(data) ? data['state'] : null;
  if (!isState(state)) throw new Error('no state');
  return state;
};

const figSel = (i: number) => `.plate-figs .fig:nth-child(${i + 1})`;

/** From a first visit: past the first flush's cracked page (off camera), to the plate. */
const toPlate = async (p: Page): Promise<void> => {
  await p.waitForSelector('#app[data-screen="cracked"], #app[data-screen="plate"]', { timeout: 8000 });
  if ((await p.$('#app[data-screen="cracked"]')) !== null) await press(p, buttonSel('Forage the'));
  await screen(p, 'plate');
};

// The regions, by screen. Names are what regions.json carries.
const R = {
  plate: {
    'plate-row': '.plate-figs',
    'plate-caption': '.plate-caption',
    'first-visit-hint': '.explain',
    'log-header': '.log-head',
    'log-tally': '.log-head .tally',
    'log-first-rows': { sel: '.log-rows > li', first: 2 },
  },
  tag: (fig: number): Record<string, Spec> => ({
    'plate-row': '.plate-figs',
    'chosen-figure': figSel(fig),
    'tag-head': '.explain-tag',
    'tag-pay': '.explain-pay',
    'tag-tally-grid': '.stats',
    'tag-and-grid': { union: ['.explain-tag', '.stats'] },
    'eat-button': '.btn--primary',
  }),
  verdict: {
    verdict: { union: ['.stage-mark', '.stage-result', '.stage-fate'] },
    'verdict-words': '.stage-text',
    'stage-frame': '.stage-frame',
    'log-header': '.log-head',
    'log-tally': '.log-head .tally',
    'log-first-rows': { sel: '.log-rows > li', first: 2 },
  } satisfies Record<string, Spec>,
  died: {
    verdict: { union: ['.stage-mark', '.stage-result', '.stage-fate'] },
    'stage-frame': '.stage-frame',
    erratum: '.erratum',
    'erratum-epitaph': '.epitaph',
    'erratum-ruled-out': { sel: '.erratum p, .erratum div, .erratum span', text: 'ruled out' },
    'log-header': '.log-head',
    'log-tally': '.log-head .tally',
    'log-first-rows': { sel: '.log-rows > li', first: 2 },
  } satisfies Record<string, Spec>,
  call: {
    'call-head': '.call-head',
    'call-sentence': '.sentence',
    'call-blanks': { sel: '.blank', first: 2 },
    'call-terms': '.verdict',
    'call-trait-chips': '.words-traits',
    'call-word-chips': '.words-values',
    'call-chips': '.words',
    'sign-button': '.btn--primary',
  } satisfies Record<string, Spec>,
  account: {
    'account-head': '.account-head',
    'end-fate': '.end-fate',
    'account-bill': '.bill',
    'account-call-row': { sel: '.bill-item', text: 'calling it' },
    'account-ledger': '.ledger',
    'account-points-today': { sel: '.ledger > *', first: 1 },
    'end-figs': '.end-hand',
    'log-header': '.log-head',
    'log-call-row': { sel: '.log-rows > li', text: 'called it' },
    'log-first-rows': { sel: '.log-rows > li', first: 2 },
  } satisfies Record<string, Spec>,
  cracked: {
    'cracked-headline': '.guide-top',
    'cracked-rule': '.guide-rule',
    'cracked-record': '.guide-record',
    'cracked-figures': '.guide-figs',
    honours: '.honours',
    'honour-canary': { sel: '.honour', text: 'Canary' },
    'honour-called-it': { sel: '.honour', text: 'Called' },
    'next-flush': '.sprout',
  } satisfies Record<string, Spec>,
  guide: {
    'guide-list': '.list',
    'guide-first-line': '.gline',
    'guide-lines': { sel: '.gline', first: 3 },
  } satisfies Record<string, Spec>,
  card: {
    card: '.card',
    'card-head': '.card-head',
    'card-figs': '.card-figs',
    'card-lately': '.lately',
    'card-tally': '.card .tally',
    'card-forage': '.card .btn--primary',
    'card-tally-and-forage': { union: ['.card .tally', '.card .btn--primary'] },
  } satisfies Record<string, Spec>,
};

const recordCard = async (
  browser: Awaited<ReturnType<typeof launch>>,
  beat: string,
  size: { width: number; height: number }
) => {
  kit.blockGame = true;
  const s = await open(kit, browser, 'reader', size, '/splash.html', true);
  const p = s.page;
  await p.waitForSelector('.tally .num', { timeout: 8000 });
  await settle(p, 300);
  const rec = new Recorder(kit, p, s.cdp, beat, size);
  await rec.start();
  await s.cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
  rec.mark('card animations released');
  await sleep(1200);
  rec.mark('card settled: plate, Lately, tally, Forage');
  await rec.region(R.card);
  await sleep(1400);
  await rec.still(beat);
  await sleep(800);
  await tapButton(p, 'Forage', rec);
  await sleep(1300);
  await rec.stop();
  kit.blockGame = false;
  await s.context.close();
};

const run = async (P: StoryPlan): Promise<void> => {
  const browser = await launch();
  try {
    await reset();

    // The feed card for today, before the story's foragers sit down.
    if (want('card')) await recordCard(browser, 'card', { width: 390, height: 512 });
    if (want('card-720')) await recordCard(browser, 'card-720', { width: 720, height: 512 });

    // --- A ---------------------------------------------------------------------------
    const a = await open(kit, browser, P.a);
    const pa = a.page;
    await toPlate(pa);
    const sa = await stateOf(pa);
    if (JSON.stringify(sa.sitting?.hand) !== JSON.stringify(P.aHand))
      throw new Error(`A's hand ${JSON.stringify(sa.sitting?.hand)} is not the planned ${JSON.stringify(P.aHand)}`);
    await settle(pa, 600);

    {
      const rec = new Recorder(kit, pa, a.cdp, 'a-plate');
      await rec.start();
      await sleep(300);
      rec.mark('the plate: five mushrooms, pay dots under each; the Log below');
      await rec.region(R.plate);
      await sleep(1500);
      await rec.still('a-plate');
      await sleep(1600);
      await rec.stop();
    }

    {
      const rec = new Recorder(kit, pa, a.cdp, 'a-lived');
      await rec.start();
      await sleep(700);
      await tap(pa, figSel(P.aSafe), rec, `tap Fig. ${P.aSafe + 1} (looks safe, pays ${P.aDots[P.aSafe]})`);
      await sleep(550);
      rec.mark('tag open: six traits, each with what the Log says');
      await rec.region(R.tag(P.aSafe));
      await sleep(1200);
      await rec.still('a-lived-tag');
      await sleep(2000);
      await tapButton(pa, 'Eat it', rec);
      rec.mark('chewing');
      await pa.waitForSelector('.stage--lived', { timeout: 8000 });
      rec.mark('verdict: tick, points, "You lived."');
      await sleep(900);
      await rec.region(R.verdict);
      await sleep(600);
      await rec.still('a-lived');
      await sleep(2200);
      await rec.stop();
    }

    {
      const rec = new Recorder(kit, pa, a.cdp, 'a-died');
      await rec.start();
      await sleep(600);
      await tapButton(pa, 'Eat another', rec);
      await screen(pa, 'plate');
      await settle(pa, 0);
      rec.mark('back at the plate, Fig. 3 ticked +1');
      await sleep(700);
      await tap(pa, figSel(P.aDeadly), rec, `tap Fig. ${P.aDeadly + 1} (riskier, pays ${P.aDots[P.aDeadly]})`);
      await sleep(550);
      rec.mark('tag open: riskier tallies');
      await rec.region(R.tag(P.aDeadly));
      await rec.region({ 'log-header-before': '.log-head', 'log-tally-before': '.log-head .tally' });
      await sleep(1200);
      await rec.still('a-died-tag');
      await sleep(1900);
      await tapButton(pa, 'Eat it', rec);
      rec.mark('chewing');
      await pa.waitForSelector('.stage--died', { timeout: 8000 });
      rec.mark('verdict: the black cross, "You died."');
      await sleep(450);
      rec.mark('erratum slip tips in');
      await sleep(1300);
      rec.mark('slip settled: epitaph, "Your death ruled out two theories"; Log header 4 -> 2 theories left');
      await rec.region(R.died);
      await rec.still('a-died');
      await sleep(3400);
      await rec.stop();
    }

    {
      const rec = new Recorder(kit, pa, a.cdp, 'a-call');
      await rec.start();
      await sleep(700);
      await tapButton(pa, 'Call it anyway', rec);
      await screen(pa, 'call');
      await settle(pa, 0);
      rec.mark('Form of Assertion open ("The deceased may apply.")');
      await rec.region(R.call, 'empty form');
      await sleep(1600);
      const lits = P.rule.tier === 1 ? [P.rule.a] : [P.rule.a, P.rule.b];
      for (const [k, lit] of lits.entries()) {
        const t = TRAITS.find((x) => x.key === lit.trait);
        if (t === undefined) continue;
        await tap(pa, `.words-trait::-p-text(${t.label})`, rec, `blank ${k + 1}: trait "${t.label}"`);
        await sleep(900);
        const word = chipLabel(lit);
        await tap(
          pa,
          `xpath///button[@class="word"][normalize-space(.)=${JSON.stringify(word)}]`,
          rec,
          `blank ${k + 1}: "${word}"`
        );
        await sleep(1100);
      }
      rec.mark('sentence complete; the clerk: right pays eight');
      await rec.region(R.call, 'filled form');
      await sleep(900);
      await rec.still('a-call');
      await sleep(1300);
      await tapButton(pa, 'Sign and call it', rec);
      await screen(pa, 'end');
      await sleep(400);
      rec.mark('result: the account, "To calling it, with two theories standing +8"; Log: called it, right +8');
      await rec.region(R.account);
      await sleep(1300);
      await rec.still('a-call-result');
      await sleep(2600);
      await rec.stop();
    }
    await a.context.close();

    // --- B ---------------------------------------------------------------------------
    const b = await open(kit, browser, P.b);
    const pb = b.page;
    await toPlate(pb);
    const sb = await stateOf(pb);
    if (JSON.stringify(sb.sitting?.hand) !== JSON.stringify(P.bHand))
      throw new Error(`B's hand ${JSON.stringify(sb.sitting?.hand)} is not the planned ${JSON.stringify(P.bHand)}`);
    await settle(pb, 600);

    {
      const rec = new Recorder(kit, pb, b.cdp, 'b-crack');
      await rec.start();
      await sleep(300);
      rec.mark(`B's plate; Log: 2 theories left, top row "u/${P.a} called it, right +8"`);
      await rec.region(R.plate);
      await sleep(1700);
      await rec.still('b-plate');
      await tap(pb, figSel(P.bCrack), rec, `tap Fig. ${P.bCrack + 1} (pays ${P.bDots[P.bCrack]})`);
      await sleep(550);
      rec.mark('tag open');
      await rec.region(R.tag(P.bCrack));
      await sleep(2300);
      await tapButton(pb, 'Eat it', rec);
      rec.mark('chewing');
      await pb.waitForSelector(P.bLives ? '.stage--lived' : '.stage--died', { timeout: 8000 });
      rec.mark(P.bLives ? 'verdict: "You lived." +5' : 'verdict: died');
      await sleep(1000);
      rec.mark('"That tasting cracked the flush. Its rule goes in the field guide."');
      await rec.region({
        ...R.verdict,
        'cracked-note': { sel: '.stage-note', text: 'cracked' },
        'log-note': '.log-note',
      });
      await sleep(600);
      await rec.still('b-crack');
      await sleep(2600);
      await rec.stop();
    }

    {
      const rec = new Recorder(kit, pb, b.cdp, 'b-guide');
      await rec.start();
      await sleep(600);
      await tapButton(pb, 'Stop here', rec);
      await screen(pb, 'end');
      await settle(pb, 0);
      rec.mark('B\'s account: "Your tasting cracked the flush: its rule is in the field guide now"');
      await rec.region({ ...R.account, 'end-cracked': '.end-cracked' });
      await sleep(1400);
      await rec.still('b-end');
      await sleep(1400);
      await tapButton(pb, 'Field Guide', rec);
      await pb.waitForSelector('.gline', { timeout: 8000 });
      await settle(pb, 0);
      rec.mark('the Field Guide: newest line is the rule A called');
      await rec.region(R.guide);
      await sleep(1500);
      await rec.still('b-guide');
      await sleep(2400);
      await rec.stop();
    }
    await b.context.close();

    // --- the next visitor: the cracked page --------------------------------------------
    if (want('cracked')) {
      const c = await open(kit, browser, 'heathbell', PHONE, '/game.html', true);
      const pc = c.page;
      await screen(pc, 'cracked');
      await settle(pc, 300);
      const rec = new Recorder(kit, pc, c.cdp, 'cracked');
      await rec.start();
      await sleep(300);
      rec.mark('animations released: the sprouts come up');
      await c.cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
      await sleep(1500);
      rec.mark('cracked page settled: rule, record, figures, honours');
      await rec.region(R.cracked);
      await sleep(1200);
      await rec.still('cracked');
      await sleep(2800);
      await tapButton(pc, 'Field Guide', rec);
      await pc.waitForSelector('.gline', { timeout: 8000 });
      await settle(pc, 0);
      rec.mark('the Field Guide');
      await rec.region(R.guide);
      await sleep(1400);
      await rec.still('fieldguide');
      await sleep(2200);
      await rec.stop();
      await c.context.close();
    }

    // --- A comes back: the end card ----------------------------------------------------
    if (want('a-end')) {
      const a2 = await open(kit, browser, P.a);
      const p2 = a2.page;
      await screen(p2, 'end');
      await settle(p2, 500);
      const rec = new Recorder(kit, p2, a2.cdp, 'a-end');
      await rec.start();
      await sleep(300);
      rec.mark("A's end card: account rendered");
      await rec.region({ ...R.account, endcard: '.endcard', 'log-note': '.log-note' });
      await sleep(1500);
      await rec.still('a-end');
      await sleep(2700);
      await rec.stop();
      await a2.context.close();
    }

    if (want('card-after')) await recordCard(browser, 'card-after', { width: 390, height: 512 });
  } finally {
    await browser.close();
    if (process.env['KEEP_FRAMES'] === undefined) rmSync(join(OUT, '.frames'), { recursive: true, force: true });
  }
};

const P = await plan(false);
console.log(`cast: A=${P.a} (safe Fig. ${P.aSafe + 1}, deadly Fig. ${P.aDeadly + 1}), B=${P.b} (Fig. ${P.bCrack + 1})`);
await run(P);

const rel = (f: string) => f.replace(`${resolve('.')}/`, '');
const probe = (c: Clip) =>
  JSON.parse(
    execFileSync('ffprobe', [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,pix_fmt,width,height,r_frame_rate,nb_frames:format=duration',
      '-of', 'json', c.file,
    ]).toString()
  ) as unknown;

const merge = <T extends { beat: string }>(path: string, fresh: T[]): T[] => {
  let old: T[] = [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const list = isRecord(parsed) && Array.isArray(parsed['clips']) ? parsed['clips'] : [];
    old = list.filter((c): c is T => isRecord(c) && typeof c['beat'] === 'string');
  } catch {
    old = [];
  }
  return [...old.filter((c) => !fresh.some((n) => n.beat === c.beat)), ...fresh];
};

const story = {
  a: P.a,
  b: P.b,
  nextVisitor: 'heathbell',
  day: P.day,
  flush: P.flush,
  rule: P.rule,
  ruleSentence: describeRule(P.rule),
};
const timing = merge(
  join(OUT, 'timing.json'),
  kit.clips.map((c) => ({ beat: c.beat, file: rel(c.file), seconds: c.seconds, frames: c.frames, size: c.size, marks: c.marks, probe: probe(c) }))
);
writeFileSync(join(OUT, 'timing.json'), `${JSON.stringify({ story, clips: timing }, null, 2)}\n`);
const regions = merge(
  join(OUT, 'regions.json'),
  kit.clips.map((c) => ({ beat: c.beat, file: rel(c.file), page: c.size.split('@')[0], regions: c.regions }))
);
writeFileSync(
  join(OUT, 'regions.json'),
  `${JSON.stringify({ units: 'CSS px of the page (multiply by DPR 3 for video pixels); t in seconds from the clip start', clips: regions }, null, 2)}\n`
);
writeFileSync(join(OUT, 'plan.json'), `${JSON.stringify(P, null, 2)}\n`);
console.log(`done; ${kit.clips.length} clip(s) in ${OUT}`);

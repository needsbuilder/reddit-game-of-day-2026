// Drive headless Chrome through real flows against the harness and write a
// screenshot of every state. Prints each page's console errors.
//
//   npm run build && node tools/dev/serve.ts &
//   node tools/dev/shoot.ts [--out dist/shots] [--only plate,died] [--size 320x568] [--base http://localhost:5178]
//
// Phone sizes are emulated with setViewport (headless Chrome will not lay
// out a window narrower than 500px, but an emulated viewport is fine). Every
// shot gets a fresh browser context (no cookies, no localStorage) and the
// world is reset before each flow, so shots do not depend on one another.

import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import puppeteer from 'puppeteer-core';
import type { Browser, Page } from 'puppeteer-core';
import type { PatchState } from '../../src/shared/api.ts';
import {
  chipLabel,
  parseRule,
  ruleKills,
  traitChips,
} from '../../src/shared/rules.ts';
import type { Rule } from '../../src/shared/rules.ts';
import { TRAITS } from '../../src/shared/species.ts';
import {
  contradiction,
  linesOf,
  sameRule,
} from '../../src/client/view/model.ts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const BASE = arg('--base', 'http://localhost:5178');
const OUT = resolve(arg('--out', 'dist/shots'));
const ONLY = arg('--only', '').split(',').filter(Boolean);
// --size 320x568 takes every chosen shot at that one size instead of its own.
const SIZE = /^(\d+)x(\d+)$/.exec(arg('--size', ''));
mkdirSync(OUT, { recursive: true });

type Size = [number, number];
const PHONE: Size = [390, 844];
const MAIN: Size[] = [[360, 640], PHONE, [430, 932], [900, 640]];
// The feed card: the reference's three widths, and Devvit's narrowest and
// widest inline sizes.
const CARD: Size[] = [
  [288, 512],
  [320, 512],
  [390, 512],
  [720, 512],
  [880, 512],
];

/** Ten hours on from the seeded 14:25: past 00:00 UTC, the next day. */
const PAST_MIDNIGHT = 10 * 3_600_000;

type Shot = {
  name: string;
  sizes: Size[];
  run: (p: Page, who: string) => Promise<void>;
};

/**
 * A page's own POST bodies, changed on the way out (the shot of a page that
 * shows a sitting the patch has moved on from). null sends it as it was.
 */
const rewrites = new WeakMap<
  Page,
  (url: string, body: unknown) => object | null
>();

let errors = 0;

/** The seeded avatars (tools/dev/serve.ts). */
const AVATAR = /^https:\/\/avatars\.invalid\/snoovatar\/([\w-]+)\.png$/;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const json = async (path: string): Promise<unknown> =>
  (await fetch(BASE + path)).json();

const screen = async (p: Page, kind: string, timeout = 8000): Promise<void> => {
  await p.waitForSelector(`#app[data-screen="${kind}"]`, { timeout });
};

const click = async (p: Page, text: string): Promise<void> => {
  await p.locator(`button::-p-text(${text})`).setTimeout(5000).click();
};

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

// The harness's own answers, trusted as far as picking a mushroom to shoot.
const isState = (x: unknown): x is PatchState =>
  isRecord(x) && isRecord(x['today']) && isRecord(x['flush']) && 'sitting' in x;

const isFlushRules = (x: unknown): x is { flush: number; rule: Rule }[] =>
  Array.isArray(x) &&
  x.every(
    (f) => isRecord(f) && typeof f['flush'] === 'number' && isRecord(f['rule'])
  );

/** The viewer's state, read from the page itself (same cookie). */
const stateOf = async (p: Page): Promise<PatchState> => {
  const data: unknown = await p.evaluate(async () => {
    // A guest's sitting lives in the token the page keeps.
    const guest = window.localStorage.getItem('pe:guest');
    const query = guest === null ? '' : `?guest=${encodeURIComponent(guest)}`;
    return (await fetch(`/api/patch${query}`)).json();
  });
  const state = isRecord(data) ? data['state'] : null;
  if (!isState(state)) throw new Error('no state');
  return state;
};

const ruleOf = async (
  day: number,
  flush: number,
  practice = false
): Promise<Rule> => {
  const data = await json('/__dev/state');
  const days = isRecord(data) && isRecord(data['days']) ? data['days'] : {};
  if (practice) {
    const rule = days[`${day}:practice`];
    if (!isRecord(rule)) throw new Error('no practice flush');
    const parsed = parseRule(rule);
    if (parsed === null) throw new Error('no practice rule');
    return parsed;
  }
  const list = days[String(day)];
  const found = isFlushRules(list)
    ? list.find((f) => f.flush === flush)
    : undefined;
  if (found === undefined) throw new Error('no such flush');
  return found.rule;
};

/** The index of an uneaten figure that is safe (or deadly) under the rule. */
const pickFig = async (p: Page, want: 'safe' | 'deadly'): Promise<number> => {
  const state = await stateOf(p);
  const sitting = state.sitting;
  if (sitting === null) throw new Error('no sitting');
  const rule = await ruleOf(state.today.day, sitting.flush, sitting.practice);
  const i = sitting.hand.findIndex(
    (id) =>
      !sitting.bites.some((b) => b.species === id) &&
      ruleKills(rule, id) === (want === 'deadly')
  );
  if (i < 0) throw new Error(`no ${want} figure in the hand`);
  return i;
};

const figButton = (i: number) => `.plate-figs .fig:nth-child(${i + 1})`;

/** From a first visit: past the cracked page, to the plate. */
const toPlate = async (p: Page): Promise<void> => {
  await p.waitForSelector(
    '#app[data-screen="cracked"], #app[data-screen="plate"]',
    { timeout: 8000 }
  );
  if ((await p.$('#app[data-screen="cracked"]')) !== null) {
    await click(p, 'Forage the');
  }
  await screen(p, 'plate');
};

const eat = async (p: Page, want: 'safe' | 'deadly'): Promise<void> => {
  const i = await pickFig(p, want);
  await p.click(figButton(i));
  await click(p, 'Eat it');
  await p.waitForSelector(`.stage--${want === 'safe' ? 'lived' : 'died'}`, {
    timeout: 8000,
  });
  await sleep(1400);
};

/** Wait until the page says this, anywhere. */
const waitText = async (
  p: Page,
  text: string,
  timeout = 5000
): Promise<void> => {
  await p.waitForFunction(
    (t) => document.body.innerText.replace(/\s+/g, ' ').includes(t),
    { timeout },
    text
  );
};

/** Reload the page and wait until it has landed somewhere. */
const reload = async (p: Page): Promise<void> => {
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#app:not([data-screen="loading"])', {
    timeout: 8000,
  });
};

/**
 * Make a wrong call through the page's own API, with a guess the Log still
 * allows (so the server takes it and strikes it): the shooter tries guesses
 * until one is a theory. Then the page is reloaded onto its account.
 */
const wrongCall = async (p: Page): Promise<void> => {
  const state = await stateOf(p);
  const truth = await ruleOf(state.today.day, state.flush.flush);
  const tier = state.flush.tier;
  const lines = linesOf(state.flush);
  const chips = TRAITS.flatMap((t) => traitChips(t.key));
  const guesses: Rule[] = [];
  for (const a of chips) {
    if (tier === 1) guesses.push({ tier: 1, a: a.literal });
    else
      for (const b of chips) {
        if (a.literal.trait !== b.literal.trait)
          guesses.push({ tier, a: a.literal, b: b.literal });
      }
  }
  for (const rule of guesses) {
    if (sameRule(rule, truth) || contradiction(lines, rule) !== null) continue;
    const verdict: unknown = await p.evaluate(
      async (body) => {
        const res = await fetch('/api/call', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        });
        const data: unknown = await res.json();
        return typeof data === 'object' && data !== null && 'call' in data
          ? data.call
          : null;
      },
      JSON.stringify({
        rule,
        day: state.today.day,
        flush: state.sitting?.flush ?? state.flush.flush,
      })
    );
    if (isRecord(verdict) && verdict['verdict'] === 'ok') {
      await reload(p);
      return;
    }
  }
  throw new Error('no wrong call was taken');
};

/** Fill the form's blanks with these literals, in order. */
const fill = async (p: Page, rule: Rule): Promise<void> => {
  const lits = rule.tier === 1 ? [rule.a] : [rule.a, rule.b];
  for (const lit of lits) {
    const t = TRAITS.find((x) => x.key === lit.trait);
    if (t === undefined) continue;
    await p.locator(`.words-trait::-p-text(${t.label})`).click();
    await p.locator(`.word::-p-text(${chipLabel(lit)})`).click();
  }
};

/** A guess the Log contradicts, for the refusal shot. */
const refutedGuess = (state: PatchState): Rule | null => {
  const tier = state.flush.tier;
  const lines = linesOf(state.flush);
  const chips = TRAITS.flatMap((t) => traitChips(t.key));
  for (const a of chips) {
    if (tier === 1) {
      const rule: Rule = { tier: 1, a: a.literal };
      if (contradiction(lines, rule)?.struck === false) return rule;
      continue;
    }
    for (const b of chips) {
      if (a.literal.trait === b.literal.trait) continue;
      const rule: Rule = { tier, a: a.literal, b: b.literal };
      if (contradiction(lines, rule)?.struck === false) return rule;
    }
  }
  return null;
};

const SHOTS: Shot[] = [
  {
    name: 'inline',
    sizes: CARD,
    run: async (p) =>
      void (await p.waitForSelector('.tally .num', { timeout: 8000 })),
  },
  {
    name: 'inline-old',
    sizes: CARD,
    run: async (p) =>
      void (await p.waitForSelector('.card-result', { timeout: 8000 })),
  },
  {
    name: 'loading',
    sizes: [PHONE],
    run: async (p) => {
      await p.waitForSelector('.notice-line');
      await sleep(300);
    },
  },
  { name: 'retry', sizes: [PHONE], run: async (p) => screen(p, 'retry') },
  {
    name: 'cracked',
    // Also at 320 wide: the longest primary label must wrap there, not run
    // off the page.
    sizes: [...MAIN, [320, 640]],
    run: async (p) => {
      await screen(p, 'cracked');
      // The sprouts come up through the ground line: shoot them settled.
      await sleep(1300);
    },
  },
  { name: 'plate', sizes: MAIN, run: async (p) => toPlate(p) },
  {
    name: 'selected',
    sizes: MAIN,
    run: async (p) => {
      await toPlate(p);
      await p.click(figButton(0));
      await sleep(400);
    },
  },
  {
    name: 'log',
    sizes: MAIN,
    run: async (p) => {
      await toPlate(p);
      await p.click(figButton(1));
      await p.click('.stat:nth-child(5)');
      const old = await p.$('.who--old');
      if (old !== null) await old.click();
      await sleep(400);
    },
  },
  {
    name: 'chew',
    sizes: MAIN,
    run: async (p) => {
      await toPlate(p);
      await p.click(figButton(await pickFig(p, 'safe')));
      await click(p, 'Eat it');
      await sleep(1100);
    },
  },
  {
    name: 'lived',
    sizes: MAIN,
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
    },
  },
  {
    name: 'died',
    sizes: MAIN,
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'deadly');
    },
  },
  {
    name: 'call-empty',
    sizes: [PHONE, [360, 640]],
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
      await click(p, 'Stop here');
      await screen(p, 'end');
      await click(p, 'Call it');
      await screen(p, 'call');
    },
  },
  {
    name: 'call',
    sizes: MAIN,
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
      await click(p, 'Eat another');
      await screen(p, 'plate');
      await click(p, 'Call it');
      await screen(p, 'call');
      const guess = refutedGuess(await stateOf(p));
      if (guess !== null) await fill(p, guess);
      await sleep(300);
    },
  },
  {
    name: 'call-ok',
    sizes: MAIN,
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
      await click(p, 'Eat another');
      await click(p, 'Call it');
      await screen(p, 'call');
      const state = await stateOf(p);
      await fill(p, await ruleOf(state.today.day, state.flush.flush));
      await sleep(300);
    },
  },
  {
    name: 'call-eat-first',
    sizes: [PHONE],
    run: async (p) => {
      await toPlate(p);
      await click(p, 'Call it');
      await screen(p, 'call');
    },
  },
  {
    name: 'end',
    sizes: MAIN,
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
      await click(p, 'Stop here');
      await screen(p, 'end');
    },
  },
  {
    name: 'end-called',
    sizes: [PHONE],
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
      await click(p, 'Eat another');
      await click(p, 'Call it');
      const state = await stateOf(p);
      await fill(p, await ruleOf(state.today.day, state.flush.flush));
      await click(p, 'Sign and call it');
      await screen(p, 'end');
      await sleep(300);
    },
  },
  {
    name: 'end-dead',
    sizes: MAIN,
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'deadly');
      await click(p, 'See your day');
      await screen(p, 'end');
    },
  },
  { name: 'done', sizes: MAIN, run: async (p) => screen(p, 'end') },
  {
    name: 'lifelist',
    sizes: [PHONE, [900, 640]],
    run: async (p) => {
      await screen(p, 'end');
      await click(p, 'Your life list');
      await p.waitForSelector('.life');
    },
  },
  {
    name: 'fieldguide',
    sizes: [PHONE, [900, 640]],
    run: async (p) => {
      await screen(p, 'end');
      await click(p, 'Field Guide');
      await p.waitForSelector('.gline');
    },
  },
  {
    name: 'chewing-cracked',
    sizes: [PHONE, [360, 640]],
    run: async (p) => {
      await screen(p, 'plate');
      await p.click(figButton(await pickFig(p, 'safe')));
      await sleep(300);
    },
  },
  {
    name: 'chewing-cracked-end',
    sizes: [PHONE],
    run: async (p) => {
      await screen(p, 'plate');
      await click(p, 'Stop here');
      await screen(p, 'end');
    },
  },
  { name: 'guest', sizes: [PHONE, [360, 640]], run: async (p) => toPlate(p) },
  {
    // The practice plate over (dead): the practice rule is told in print.
    name: 'guest-end',
    sizes: MAIN,
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'deadly');
      await click(p, 'See your day');
      await screen(p, 'end');
      await p.waitForSelector('.end-practice', { timeout: 5000 });
    },
  },
  {
    // Reddit posts the share under the app's name: taken down, said once.
    name: 'share-not-as-you',
    sizes: [PHONE, [360, 640], [900, 640]],
    run: async (p) => {
      await screen(p, 'end');
      await click(p, 'Share it');
      await waitText(p, 'nothing of yours is up', 8000);
    },
  },
  {
    // Before the tap: the very line Share would post, and whose name it
    // goes out under, in print.
    name: 'share-preview',
    sizes: MAIN,
    run: async (p) => {
      await screen(p, 'end');
      await p.waitForSelector('.end-share-preview', { timeout: 5000 });
      await waitText(p, 'under the pinned comment.', 5000);
    },
  },
  {
    // Sharing is switched off for this viewer: no Share, no line to post.
    name: 'share-hidden',
    sizes: [PHONE],
    run: async (p) => {
      await screen(p, 'end');
      await sleep(300);
      if ((await p.$('.end-share-preview')) !== null)
        throw new Error('the share line is shown while sharing is off');
      if ((await p.$('button::-p-text(Share this)')) !== null)
        throw new Error('Share is offered while sharing is off');
    },
  },
  {
    // Switched off between the page's read and the tap: the server says
    // 'off' and nothing is posted.
    name: 'share-off',
    sizes: [PHONE, [360, 640]],
    run: async (p) => {
      await screen(p, 'end');
      await p.waitForSelector('.end-share-preview', { timeout: 5000 });
      await json('/__dev/share-mode?mode=off');
      await click(p, 'Share it');
      await waitText(p, 'Sharing is not open here yet', 8000);
    },
  },
  {
    // Reddit has not given the game leave to post for the player: nothing
    // is sent at all.
    name: 'share-no-consent',
    sizes: [PHONE, [360, 640]],
    run: async (p) => {
      await screen(p, 'end');
      await p.waitForSelector('.end-share-preview', { timeout: 5000 });
      // What Reddit's own check reads first: a permission state that asks
      // for nothing (src/client/platform.ts answers false outside Reddit).
      await p.evaluate(() => {
        const devvit: unknown = Reflect.get(globalThis, 'devvit');
        if (typeof devvit === 'object' && devvit !== null) {
          Reflect.set(devvit, 'appPermissionState', {
            requestedScopes: [],
            grantedScopes: [],
            consentStatus: 0,
          });
        }
      });
      const shares: string[] = [];
      p.on('request', (r) => {
        if (r.url().includes('/api/share')) shares.push(r.url());
      });
      await click(p, 'Share it');
      await waitText(p, 'has not given the game leave', 5000);
      if (shares.length > 0) throw new Error('a share was sent without leave');
      // Asking again is a tap of its own, with the line still in print.
      await p.waitForSelector('button::-p-text(Try again)', { timeout: 5000 });
      if ((await p.$('.end-share-preview')) === null)
        throw new Error('Try again is offered without the line it would post');
    },
  },
  {
    // The share could not reach the patch: Try again posts, so the
    // line and the name stay in print above it.
    name: 'share-failed',
    sizes: [PHONE, [360, 640]],
    run: async (p) => {
      await screen(p, 'end');
      await p.waitForSelector('.end-share-preview', { timeout: 5000 });
      await json('/__dev/fail?n=1');
      await click(p, 'Share it');
      await p.waitForSelector('button::-p-text(Try again)', { timeout: 12000 });
      if ((await p.$('.end-share-preview')) === null)
        throw new Error('Try again is offered without the line it would post');
    },
  },
  {
    // Another window ate again after this page printed its line: the server
    // refuses the old line ('stale', nothing posted) and the account lands
    // again with the line as it stands.
    name: 'stale-share-line',
    sizes: [PHONE],
    run: async (p) => {
      await screen(p, 'end');
      await p.waitForSelector('.end-share-preview', { timeout: 5000 });
      rewrites.set(p, (url, body) => {
        if (!url.endsWith('/api/share') || !isRecord(body)) return null;
        return {
          ...body,
          shown: 'Patch No. 7: ate 9 and lived, 45 points. Streak: 1 day.',
        };
      });
      await click(p, 'Share it');
      await waitText(p, 'The patch had moved on', 8000);
      await p.waitForSelector('.end-share-preview', { timeout: 5000 });
      const posted = await json('/__dev/state');
      if (
        isRecord(posted) &&
        Array.isArray(posted['replies']) &&
        posted['replies'].length > 0
      ) {
        throw new Error(
          'a share was posted from a line the server no longer writes'
        );
      }
    },
  },
  {
    // The account left open over midnight, then Share: the server refuses
    // the old day ('stale', nothing posted) and the page lands on what a
    // first visit to the (now earlier) post sees.
    name: 'stale-share',
    sizes: [PHONE, [360, 640]],
    run: async (p) => {
      await screen(p, 'end');
      await p.waitForSelector('.end-share-preview', { timeout: 5000 });
      await json(`/__dev/clock?advance=${PAST_MIDNIGHT}`);
      await click(p, 'Share it');
      await screen(p, 'past', 12000);
      await p.waitForSelector('.past-page', { timeout: 8000 });
      const posted = await json('/__dev/state');
      if (
        isRecord(posted) &&
        Array.isArray(posted['replies']) &&
        posted['replies'].length > 0
      ) {
        throw new Error('a stale share was posted');
      }
    },
  },
  {
    // A sitting another tab moved on from: the eat is refused as stale and
    // the page lands where the sitting now stands, saying why.
    name: 'stale-eat',
    sizes: [PHONE],
    run: async (p) => {
      await toPlate(p);
      await p.click(figButton(await pickFig(p, 'safe')));
      // The page's own eat names a flush the patch has moved on from.
      rewrites.set(p, (url, body) => {
        if (!url.endsWith('/api/eat') || !isRecord(body)) return null;
        return { ...body, flush: Number(body['flush']) + 1 };
      });
      await click(p, 'Eat it');
      await screen(p, 'plate', 12000);
      await waitText(p, 'The patch had moved on', 8000);
    },
  },
  {
    // The life list's plain link, then the one line that asks.
    name: 'forget-ask',
    sizes: [PHONE, [360, 640]],
    run: async (p) => {
      await screen(p, 'end');
      await click(p, 'Your life list');
      await p.waitForSelector('.life');
      await click(p, 'Take my name out of the Log');
      await waitText(p, 'Strike your name and face', 5000);
    },
  },
  {
    // ...and what was done, in print; the Log signs "a forager" after.
    name: 'forget-done',
    sizes: [PHONE, [900, 640]],
    run: async (p) => {
      await screen(p, 'end');
      await click(p, 'Your life list');
      await p.waitForSelector('.life');
      await click(p, 'Take my name out of the Log');
      await click(p, 'Strike it out');
      await waitText(p, 'Done.', 8000);
      const state = await stateOf(p);
      const mine = linesOf(state.flush).filter(
        (l) => !('oldTimer' in l.who) && l.who.name === 'bramblewick'
      );
      if (mine.length > 0)
        throw new Error('the Log still signs the forgotten name');
    },
  },
  {
    // How a forager's name is used, from the end card's footer.
    name: 'privacy',
    sizes: [PHONE, [360, 640], [900, 640]],
    run: async (p) => {
      await screen(p, 'end');
      await click(p, 'How your name is used');
      await screen(p, 'privacy');
      await waitText(p, 'Nothing is sent anywhere outside Reddit', 5000);
    },
  },
  {
    // The UTC day turns while the plate is open: the next tap lands on the
    // start a first visit to this (now yesterday's) post would see.
    name: 'midnight',
    sizes: [PHONE, [360, 640]],
    run: async (p) => {
      await toPlate(p);
      await json(`/__dev/clock?advance=${PAST_MIDNIGHT}`);
      await p.click(figButton(0));
      await click(p, 'Eat it');
      await screen(p, 'past', 12000);
      await p.waitForSelector('.past-page', { timeout: 8000 });
    },
  },
  {
    // ...and its Forage button deals today's hand.
    name: 'midnight-today',
    sizes: [PHONE],
    run: async (p) => {
      await toPlate(p);
      await json(`/__dev/clock?advance=${PAST_MIDNIGHT}`);
      await p.click(figButton(0));
      await click(p, 'Eat it');
      await screen(p, 'past', 12000);
      await click(p, 'Forage today');
      await screen(p, 'plate', 12000);
    },
  },
  {
    // A guest over midnight: the old token is dropped, a new plate dealt.
    name: 'midnight-guest',
    sizes: [PHONE],
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
      await click(p, 'Eat another');
      await screen(p, 'plate');
      await json(`/__dev/clock?advance=${PAST_MIDNIGHT}`);
      const before = await p.evaluate(() =>
        window.localStorage.getItem('pe:guest')
      );
      // Its sitting is gone now (the token is of yesterday): any uneaten one.
      await p.click('.plate-figs .fig:not([disabled])');
      await click(p, 'Eat it');
      await screen(p, 'past', 12000);
      await click(p, 'Forage today');
      await screen(p, 'plate', 12000);
      const after = await p.evaluate(() =>
        window.localStorage.getItem('pe:guest')
      );
      if (after === before)
        throw new Error(`the stale guest token was kept (${before})`);
    },
  },
  {
    // A right call, then the flush cracked by others: the account still
    // says how many theories stood when the call was made.
    name: 'end-right-cracked',
    sizes: [PHONE, [900, 640]],
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
      await click(p, 'Eat another');
      await click(p, 'Call it');
      const state = await stateOf(p);
      await fill(p, await ruleOf(state.today.day, state.flush.flush));
      await click(p, 'Sign and call it');
      await screen(p, 'end');
      const cracked = await json('/__dev/crack');
      if (!isRecord(cracked) || cracked['ok'] !== true)
        throw new Error('the flush did not crack');
      await reload(p);
      await screen(p, 'end');
      await waitText(p, 'theories standing', 5000);
    },
  },
  {
    // A wrong call, and the keeper's remark under it in the Log.
    name: 'wrong-call',
    sizes: [PHONE, [900, 640]],
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
      await click(p, 'Eat another');
      await screen(p, 'plate');
      await wrongCall(p);
      await screen(p, 'end');
      await p.waitForSelector('.obs--wrong.obs--you .obs-remark', {
        timeout: 5000,
      });
    },
  },
  {
    // The player's own bite cracked the flush, and the page was reloaded:
    // the plate still says whose tasting it was.
    name: 'self-cracked',
    sizes: [PHONE, [360, 640]],
    run: async (p, who) => {
      await toPlate(p);
      const done = await json(`/__dev/crack?by=${who}`);
      if (!isRecord(done) || done['ok'] !== true)
        throw new Error('no bite of this hand could crack it');
      await reload(p);
      await waitText(p, 'Your tasting cracked', 8000);
    },
  },
  {
    name: 'self-cracked-end',
    sizes: [PHONE],
    run: async (p, who) => {
      await toPlate(p);
      const done = await json(`/__dev/crack?by=${who}`);
      if (!isRecord(done) || done['ok'] !== true)
        throw new Error('no bite of this hand could crack it');
      await reload(p);
      if ((await p.$('#app[data-screen="plate"]')) !== null)
        await click(p, 'Stop here');
      await screen(p, 'end');
      await waitText(p, 'Your tasting cracked the flush', 5000);
    },
  },
  {
    name: 'past',
    sizes: [PHONE, [900, 640]],
    run: async (p) => void (await p.waitForSelector('.past-page')),
  },
  {
    // Reddit's longest name (20 characters): the signature loses its tail,
    // never the whole of itself, and "called it" is never cut.
    name: 'long-name',
    sizes: [[360, 640], PHONE],
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
    },
  },
  {
    name: 'long-name-called',
    sizes: [[360, 640], PHONE],
    run: async (p) => {
      await toPlate(p);
      await eat(p, 'safe');
      await click(p, 'Eat another');
      await click(p, 'Call it');
      const state = await stateOf(p);
      await fill(p, await ruleOf(state.today.day, state.flush.flush));
      await click(p, 'Sign and call it');
      await screen(p, 'end');
    },
  },
];

/** Where each shot starts: which page, as whom, and what the world does first. */
const START: Record<
  string,
  { path: string; as: string | null; before?: string; expect?: RegExp }
> = {
  inline: { path: '/splash.html', as: 'reader' },
  'inline-old': { path: '/splash.html?post=old', as: 'reader' },
  loading: { path: '/game.html', as: null, before: '/__dev/slow?ms=6000' },
  // The 503s it asked for are the point of the shot, not errors.
  retry: {
    path: '/game.html',
    as: null,
    before: '/__dev/fail?n=4',
    expect: /\/api\/patch/,
  },
  done: { path: '/game.html', as: 'bramblewick' },
  lifelist: { path: '/game.html', as: 'bramblewick' },
  fieldguide: { path: '/game.html', as: 'bramblewick' },
  'chewing-cracked': { path: '/game.html', as: 'latecomer' },
  'chewing-cracked-end': { path: '/game.html', as: 'latecomer' },
  guest: { path: '/game.html', as: 'guest' },
  'guest-end': { path: '/game.html', as: 'guest' },
  'midnight-guest': { path: '/game.html', as: 'guest' },
  'share-not-as-you': {
    path: '/game.html',
    as: 'bramblewick',
    before: '/__dev/share-as-app?on=1',
  },
  'share-preview': { path: '/game.html', as: 'bramblewick' },
  'share-hidden': {
    path: '/game.html',
    as: 'bramblewick',
    before: '/__dev/share-mode?mode=off',
  },
  'share-off': { path: '/game.html', as: 'bramblewick' },
  'share-no-consent': { path: '/game.html', as: 'bramblewick' },
  'stale-share': { path: '/game.html', as: 'bramblewick' },
  'share-failed': {
    path: '/game.html',
    as: 'bramblewick',
    expect: /\/api\/share/,
  },
  'stale-share-line': { path: '/game.html', as: 'bramblewick' },
  'forget-ask': { path: '/game.html', as: 'bramblewick' },
  'forget-done': { path: '/game.html', as: 'bramblewick' },
  privacy: { path: '/game.html', as: 'bramblewick' },
  // A fresh flush (the third, wide open), so the wrong call cannot crack it.
  'wrong-call': { path: '/game.html', as: null, before: '/__dev/crack' },
  'long-name': { path: '/game.html', as: 'Mandatory_Wombat_888' },
  'long-name-called': { path: '/game.html', as: 'Mandatory_Wombat_888' },
  past: { path: '/game.html?post=old', as: null },
};

/**
 * What the reference's audit checked: no sideways scroll, every visible
 * control at least 44 by 44, print at least 15px and handwriting at least
 * 17px. Problems are printed, not counted as failures.
 */
const audit = (p: Page): Promise<string[]> =>
  p.evaluate(() => {
    const out: string[] = [];
    const vw = window.innerWidth;
    if (document.documentElement.scrollWidth > vw + 1) {
      out.push(
        `page is ${document.documentElement.scrollWidth}px wide in a ${vw}px viewport`
      );
    }
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.textContent ?? '').trim().slice(0, 24)}"`;
    for (const el of document.querySelectorAll('button')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (getComputedStyle(el).visibility === 'hidden') continue;
      if (r.height < 43.5 || r.width < 43.5)
        out.push(
          `small target ${Math.round(r.width)}x${Math.round(r.height)}: ${name(el)}`
        );
      // The whole target must take a tap: probe inside each edge, where the
      // button is fully in view of every box that clips it.
      if (el.disabled) continue;
      let view = { top: 0, left: 0, bottom: window.innerHeight, right: vw };
      for (let a = el.parentElement; a !== null; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const ar = a.getBoundingClientRect();
        view = {
          top: Math.max(view.top, ar.top),
          left: Math.max(view.left, ar.left),
          bottom: Math.min(view.bottom, ar.bottom),
          right: Math.min(view.right, ar.right),
        };
      }
      const inView =
        r.top >= view.top - 0.5 &&
        r.bottom <= view.bottom + 0.5 &&
        r.left >= view.left - 0.5 &&
        r.right <= view.right + 0.5;
      if (!inView) {
        const partly =
          r.bottom > view.top &&
          r.top < view.bottom &&
          r.right > view.left &&
          r.left < view.right;
        // Cut by its own row's clip, not by a list scrolled past it.
        const scroller = el.closest('.log-rows, .list, .past, .call, .endcard');
        if (partly && scroller === null)
          out.push(`target cut to view: ${name(el)}`);
        continue;
      }
      const cx = (r.left + r.right) / 2;
      for (const y of [r.top + 4, r.bottom - 4]) {
        const hit = document.elementFromPoint(cx, y);
        if (hit === null || (hit !== el && !el.contains(hit))) {
          out.push(
            `hit area clipped at ${Math.round(y - r.top)}px of ${Math.round(r.height)}: ${name(el)}`
          );
          break;
        }
      }
    }
    // Pages the reference fits on one screen: nothing scrolls inside them.
    for (const el of document.querySelectorAll<HTMLElement>(
      '.endcard, .page--cracked .guide'
    )) {
      if (el.scrollHeight > el.clientHeight + 1) {
        out.push(
          `${name(el).split(' ')[0]} scrolls inside itself: ${el.scrollHeight} in ${el.clientHeight}px`
        );
      }
    }
    // A Log on screen keeps room for a couple of rows.
    for (const el of document.querySelectorAll<HTMLElement>('.log-rows')) {
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.height < 75)
        out.push(`the Log is squeezed to ${Math.round(r.height)}px`);
    }
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT
    );
    const seen = new Set<Element>();
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      const el = n.parentElement;
      if (el === null || seen.has(el) || (n.textContent ?? '').trim() === '')
        continue;
      seen.add(el);
      if (el.closest('.sr, .sorts') !== null) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      const px = parseFloat(cs.fontSize);
      const hand = /Aurore/.test(cs.fontFamily);
      if (px < (hand ? 17 : 15) - 0.01)
        out.push(`${hand ? 'hand' : 'print'} at ${px}px: ${name(el)}`);
    }
    return out;
  });

const shoot = async (
  browser: Browser,
  shot: Shot,
  [w, h]: Size
): Promise<void> => {
  await json('/__dev/reset');
  const start = START[shot.name] ?? { path: '/game.html', as: null };
  if (start.before !== undefined) await json(start.before);
  const who = start.as ?? `shot_${shot.name.replace(/-/g, '_')}_${w}`;
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const messages: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // Only the seeded avatars may fail to load (opened by hand they name a
    // host that never resolves); every other failure counts.
    if (AVATAR.test(m.location().url ?? '')) return;
    if (start.expect?.test(m.location().url ?? '') === true) return;
    messages.push(
      `${m.text()}${m.location().url === undefined ? '' : ` (${m.location().url})`}`
    );
  });
  page.on('pageerror', (e) => messages.push(String(e)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  // Avatars name a host that never resolves; answer them from the harness.
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const avatar = AVATAR.exec(request.url());
    if (avatar === null) {
      const rewrite = rewrites.get(page);
      const text = request.postData();
      let changed: object | null = null;
      if (rewrite !== undefined && text !== undefined) {
        try {
          changed = rewrite(request.url(), JSON.parse(text));
        } catch {
          changed = null;
        }
      }
      void request.continue(
        changed === null ? {} : { postData: JSON.stringify(changed) }
      );
      return;
    }
    void fetch(`${BASE}/__dev/avatar/${avatar[1]}.svg`)
      .then((res) => res.text())
      .then((body) =>
        request.respond({ status: 200, contentType: 'image/svg+xml', body })
      );
  });
  const sep = start.path.includes('?') ? '&' : '?';
  const label = `${shot.name}-${w}x${h}`;
  try {
    await page.goto(`${BASE}${start.path}${sep}as=${who}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await shot.run(page, who);
    await sleep(250);
    await page.screenshot({ path: join(OUT, `${label}.png`) });
    console.log(`shot ${label}`);
    for (const problem of await audit(page))
      console.log(`  audit (${label}): ${problem}`);
  } catch (error) {
    errors += 1;
    await page
      .screenshot({ path: join(OUT, `${label}-FAILED.png`) })
      .catch(() => undefined);
    console.log(
      `FAILED ${label}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  for (const m of messages) console.log(`  console error (${label}): ${m}`);
  errors += messages.length;
  await context.close();
  await json('/__dev/slow?ms=0');
  await json('/__dev/fail?n=0');
  await json('/__dev/share-as-app?on=0');
  await json('/__dev/share-mode?mode=everyone');
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--hide-scrollbars', '--font-render-hinting=none'],
});
try {
  for (const shot of SHOTS) {
    if (ONLY.length > 0 && !ONLY.includes(shot.name)) continue;
    const sizes: Size[] =
      SIZE === null ? shot.sizes : [[Number(SIZE[1]), Number(SIZE[2])]];
    for (const size of sizes) await shoot(browser, shot, size);
  }
} finally {
  await browser.close();
}
console.log(
  `${errors === 0 ? 'done' : `done with ${errors} problem(s)`}; shots in ${OUT}`
);
process.exitCode = errors === 0 ? 0 : 1;

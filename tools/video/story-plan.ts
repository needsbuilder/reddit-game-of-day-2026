// Choose the cast for the demo video's one continuous story (tools/video/story.ts),
// by rehearsing it off camera against the local harness's real /api routes.
//
//   node tools/video/story-plan.ts [--base http://localhost:5480] [--json out.json]
//
// The story, on today's open flush of the seeded world:
//   A sits down, eats one that looks safe (lives), eats a riskier one that
//   pays more (dies, the death rules out theories and does not crack the
//   flush), then, dead, calls the true rule (right). B, another name, sits
//   down to the same flush and eats one mushroom that leaves exactly one
//   theory: the flush is cracked, its page prints the rule A called.
//
// Every trial starts from /__dev/reset, so a trial is the world exactly as
// the recording will find it. Nothing here touches the browser.

import { writeFileSync } from 'node:fs';
import type { LogLine, PatchState } from '../../src/shared/api.ts';
import { traitStats } from '../../src/shared/log.ts';
import type { EatEntry, TraitStat } from '../../src/shared/log.ts';
import { parseRule, ruleKills } from '../../src/shared/rules.ts';
import type { Rule } from '../../src/shared/rules.ts';

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
export const BASE = arg('--base', 'http://localhost:5480');

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const isState = (x: unknown): x is PatchState =>
  isRecord(x) && isRecord(x['today']) && isRecord(x['flush']) && 'sitting' in x;

const get = async (path: string): Promise<unknown> => (await fetch(BASE + path)).json();

/** One /api request as this player, on today's post. */
const api = async (who: string, path: string, body?: object): Promise<Record<string, unknown>> => {
  const res = await fetch(BASE + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { cookie: `dev_as=${who}; dev_post=today`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data: unknown = await res.json();
  if (!isRecord(data)) throw new Error(`${path}: not an object`);
  return data;
};

const stateIn = (data: Record<string, unknown>): PatchState => {
  const s = data['state'];
  if (!isState(s)) throw new Error(`no state: ${JSON.stringify(data).slice(0, 200)}`);
  return s;
};

export const reset = async (): Promise<void> => {
  await get('/__dev/reset');
};
export const start = async (who: string): Promise<PatchState> =>
  stateIn(await api(who, '/api/sitting/start', { guest: null }));
export const eat = async (who: string, s: PatchState, species: number): Promise<PatchState> =>
  stateIn(await api(who, '/api/eat', { species, day: s.today.day, flush: s.flush.flush, guest: null }));
export const call = async (who: string, s: PatchState, rule: Rule): Promise<PatchState> =>
  stateIn(await api(who, '/api/call', { rule, day: s.today.day, flush: s.flush.flush }));

export const ruleOf = async (day: number, flush: number): Promise<Rule> => {
  const data = await get('/__dev/state');
  const days = isRecord(data) && isRecord(data['days']) ? data['days'] : {};
  const list = days[String(day)];
  if (!Array.isArray(list)) throw new Error('no day');
  const found: unknown = list.find((f: unknown) => isRecord(f) && f['flush'] === flush);
  if (!isRecord(found) || !isRecord(found['rule'])) throw new Error('no flush');
  const parsed = parseRule(found['rule']);
  if (parsed === null) throw new Error('rule did not parse');
  return parsed;
};

const eatsOf = (s: PatchState): EatEntry[] =>
  [...s.flush.seeds, ...s.flush.log]
    .filter((l): l is Extract<LogLine, { kind: 'eat' }> => l.kind === 'eat')
    .map((l) => ({ seq: l.seq, kind: 'eat', who: l.who, species: l.species, fate: l.fate, pay: l.pay, ts: l.ts }));

export const statsOf = (s: PatchState, species: number): TraitStat[] => traitStats(eatsOf(s), species);

/** How safe a tag looks: traits with something eaten and nobody dead, minus any deaths. */
const safeLook = (stats: TraitStat[]): { clean: number; dead: number; eaten: number } => ({
  clean: stats.filter((t) => t.eaten > 0 && t.dead === 0).length,
  dead: stats.reduce((n, t) => n + t.dead, 0),
  eaten: stats.reduce((n, t) => n + t.eaten, 0),
});

export type StoryPlan = {
  a: string;
  b: string;
  day: number;
  flush: number;
  rule: Rule;
  /** Hand indices (figure number - 1). */
  aSafe: number;
  aDeadly: number;
  bCrack: number;
  aHand: number[];
  aDots: number[];
  bHand: number[];
  bDots: number[];
  standing: { open: number; afterSafe: number; afterDeath: number; afterCrack: number };
  safeLook: { clean: number; dead: number; eaten: number };
  callPay: number;
  bLives: boolean;
  canary: string | null;
  calledIt: string | null;
  score: number;
};

const A_NAMES = [
  'quietbracken', 'mosscap_annie', 'old_inkcap', 'tansy_vale', 'fernhollow', 'wren_at_dusk',
  'bracket_fungus', 'hazel_moor', 'mossgate_pip', 'rowan_reads', 'birchpolypore', 'thistledown',
  'lantern_moth', 'peat_and_rain', 'sorrel_finch', 'cobnut', 'hawthorn_bea', 'gorse_and_ling',
];
const B_NAMES = [
  'mossgate_pip', 'nettle_kit', 'ditchwater', 'heathbell', 'larch_and_lee', 'puddingstone',
  'yarrow_sue', 'otterbank', 'wildgarlic', 'stonecrop', 'beechmast', 'tarn_walker',
  'quillwort', 'mallow_mae', 'sloe_gin_sam', 'fen_lantern',
];

/** Replay A's part from a reset: start, safe, deadly, call. */
const playA = async (a: string, safe: number, deadly: number, rule: Rule) => {
  await reset();
  const s0 = await start(a);
  const hand = s0.sitting?.hand ?? [];
  const s1 = await eat(a, s0, hand[safe] ?? -1);
  const s2 = await eat(a, s1, hand[deadly] ?? -1);
  const s3 = await call(a, s2, rule);
  return { s0, s1, s2, s3 };
};

export const plan = async (verbose = true): Promise<StoryPlan> => {
  const plans: StoryPlan[] = [];
  for (const a of A_NAMES) {
    await reset();
    const s0 = await start(a);
    const sit = s0.sitting;
    if (sit === null) continue;
    const day = s0.today.day;
    const flush = s0.flush.flush;
    const rule = await ruleOf(day, flush);
    const idx = sit.hand.map((_, i) => i);
    const safe = idx.filter((i) => !ruleKills(rule, sit.hand[i] ?? 0));
    const deadly = idx.filter((i) => ruleKills(rule, sit.hand[i] ?? 0));
    for (const si of safe) {
      const look = safeLook(statsOf(s0, sit.hand[si] ?? 0));
      if (look.clean < 3) continue;
      for (const di of deadly) {
        if ((sit.dots[di] ?? 0) <= (sit.dots[si] ?? 0)) continue;
        const { s1, s2, s3 } = await playA(a, si, di, rule);
        const lived = s1.sitting?.bites[0]?.fate === 'lived';
        const died = s2.sitting?.dead === true;
        if (!lived || !died) continue;
        if (s1.flush.flush !== flush || s2.flush.flush !== flush) continue;
        const open = s0.flush.standing;
        const afterSafe = s1.flush.standing;
        const afterDeath = s2.flush.standing;
        if (afterDeath < 2 || afterDeath >= afterSafe) continue;
        if (s3.sitting?.callCorrect !== true) continue;
        const callPay = s3.sitting.callPay;
        // B: any name whose hand, dealt now, holds one bite that leaves one theory.
        for (const b of B_NAMES) {
          if (b === a) continue;
          const sb = await start(b);
          const bHand = sb.sitting?.hand ?? [];
          const bDots = sb.sitting?.dots ?? [];
          for (let x = 0; x < bHand.length; x += 1) {
            const { s3: again } = await playA(a, si, di, rule);
            void again;
            const sb2 = await start(b);
            const after = await eat(b, sb2, bHand[x] ?? -1);
            // Cracked: the flush moved on, or the sitting says so.
            const cracked = after.sitting?.flushCracked === true;
            if (!cracked) continue;
            const page = after.pages.find((p) => p.flush === flush);
            const bLives = after.sitting?.bites[0]?.fate === 'lived';
            const p: StoryPlan = {
              a, b, day, flush, rule,
              aSafe: si, aDeadly: di, bCrack: x,
              aHand: sit.hand, aDots: sit.dots, bHand, bDots,
              standing: { open, afterSafe, afterDeath, afterCrack: 1 },
              safeLook: look,
              callPay,
              bLives,
              canary: page?.honours.canary?.who?.name ?? null,
              calledIt: page?.honours.calledIt?.who?.name ?? null,
              score:
                look.clean * 3 - look.dead * 2 +
                (open - afterSafe > 0 ? 2 : 0) +
                (afterSafe - afterDeath) * 2 +
                (bLives ? 3 : 0) +
                ((sit.dots[di] ?? 0) - (sit.dots[si] ?? 0)) +
                (page?.honours.calledIt?.who?.name === a ? 5 : -20) +
                (page?.honours.canary?.who?.name === a ? 4 : 0),
            };
            if (verbose) console.log(`fits: ${JSON.stringify({ ...p, rule: undefined, aHand: undefined, bHand: undefined })}`);
            plans.push(p);
            break;
          }
          // Restore A's state for the next B (playA resets the world).
          await playA(a, si, di, rule);
          if (plans.some((q) => q.a === a && q.aSafe === si && q.aDeadly === di)) break;
        }
      }
    }
    if (plans.length >= 40) break;
  }
  plans.sort((x, y) => y.score - x.score);
  const best = plans[0];
  if (best === undefined) throw new Error('no cast fits the story');
  return best;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const best = await plan();
  console.log(`best: ${JSON.stringify(best)}`);
  const out = arg('--json', '');
  if (out !== '') writeFileSync(out, `${JSON.stringify(best, null, 2)}\n`);
}

// The books: a player's life list, and the subreddit's Field Guide (every
// flush it has cracked, a page each).

import type {
  DayGuide,
  GuideLine,
  LifeListRow,
  Unsolved,
} from '../../shared/api.ts';
import { GUIDE_PAGE } from '../../shared/api.ts';
import { describeRule } from '../../shared/rules.ts';
import { dateOfDay, parseOpenedFlush } from '../engine/index.ts';
import { GameError } from './errors.ts';
import { DAY, KEYS, PAGES } from './keys.ts';
import { ensureCfg, lastOpened, todayOf } from './patch.ts';
import type { Deps } from './patch.ts';
import { pagesOf } from './read.ts';
import {
  parseJson,
  parseLife,
  parseLifeValue,
  parsePageRecord,
} from './records.ts';
import { unnamerFor } from './state.ts';

/** Every species the player has eaten, newest first. Empty for guests. */
export const lifeList = async (
  deps: Deps,
  uid: string | null,
  now: number
): Promise<LifeListRow[]> => {
  if (uid === null) return [];
  const cfg = await ensureCfg(deps, now);
  const raw = parseLife(await deps.store.get(KEYS.life(uid)));
  const rows: LifeListRow[] = [];
  for (const [field, text] of Object.entries(raw)) {
    const entry = parseLifeValue(text);
    if (entry === null || entry.day < 1) continue;
    const species = Number(field);
    rows.push({
      species,
      day: entry.day,
      date: dateOfDay(cfg.launch, entry.day),
      fate: entry.fate,
    });
  }
  return rows.sort((a, b) => b.day - a.day || a.species - b.species);
};

/**
 * One screenful of the Field Guide: a line per cracked flush across all
 * days, newest first, starting `offset` lines in.
 */
export const guideLines = async (
  deps: Deps,
  offset: number,
  now: number
): Promise<{ lines: GuideLine[]; next: number | null }> => {
  const { store } = deps;
  const cfg = await ensureCfg(deps, now);
  // One more than a screenful, to know whether there is another.
  const members = await store.zRange(KEYS.guide, offset, offset + GUIDE_PAGE, {
    by: 'rank',
    reverse: true,
  });
  const shown = members.slice(0, GUIDE_PAGE);
  const found = await Promise.all(
    shown.map(async ({ member }): Promise<GuideLine | null> => {
      const match = /^(\d{1,6})\.(\d{1,4})$/.exec(member);
      if (match === null) return null;
      const day = Number(match[1]);
      const flush = Number(match[2]);
      if (day < 1) return null;
      const record = parsePageRecord(
        await store.hGet(KEYS.pages(day), PAGES.flush(flush))
      );
      if (record === null) return null;
      return {
        day,
        flush,
        date: dateOfDay(cfg.launch, day),
        tier: record.tier,
        rule: record.rule,
        sentence: describeRule(record.rule),
        tastings: record.tastings,
        dead: record.dead,
      };
    })
  );
  const lines: GuideLine[] = [];
  for (const line of found) if (line !== null) lines.push(line);
  return {
    lines,
    next: members.length > GUIDE_PAGE ? offset + GUIDE_PAGE : null,
  };
};

/**
 * One day's pages, for an old post's historical view. A day that is over
 * also tells the rule of the flush nobody cracked: the patch is closed, and
 * the next day's field guide already counts on everybody knowing it. Today's
 * open flush is never told here.
 */
export const dayGuide = async (
  deps: Deps,
  day: number,
  now: number,
  viewerUid: string | null
): Promise<DayGuide> => {
  const { store } = deps;
  const cfg = await ensureCfg(deps, now);
  const today = todayOf(cfg, now);
  if (!Number.isSafeInteger(day) || day < 1 || day > today) {
    throw new GameError('bad-request', 'no such day');
  }
  const [meta, stored, names] = await Promise.all([
    store.hGetAll(KEYS.day(day)),
    store.hGetAll(KEYS.pages(day)),
    store.hGetAll(KEYS.names(day)),
  ]);
  let unsolved: Unsolved | null = null;
  const last = lastOpened(meta);
  if (day < today && last > 0 && stored[PAGES.flush(last)] === undefined) {
    const opened = parseOpenedFlush(parseJson(meta[DAY.open(last)]));
    if (opened !== null) {
      unsolved = {
        flush: last,
        tier: opened.tier,
        rule: opened.rule,
        sentence: describeRule(opened.rule),
      };
    }
  }
  return {
    day,
    date: dateOfDay(cfg.launch, day),
    pages: pagesOf(day, stored, names, unnamerFor(cfg.salt, day, viewerUid)),
    unsolved,
  };
};

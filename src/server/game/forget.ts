// POST /api/forget: "Take my name out of the Log". A player takes their name
// and face out of everything the store still holds that shows them to
// others, for every day still kept (KEEP_DAYS):
//   - their Log rows are signed FORAGER instead of their name (the uid stays
//     in the row: it is what ties the player's own sitting and numbers to
//     it, and it expires with the day like everything else). A row, board
//     line or honour signed FORAGER is sent to anyone but the player under
//     an opaque handle for the day instead of the uid (state.ts,
//     unnamerFor);
//   - their name and avatar for the day (names:{d} u:{uid}) become
//     { name: FORAGER, avatar: null }, which the board shows as "a forager"
//     and which tells the game to sign the rest of that day's rows FORAGER
//     (play.ts, signedAs);
//   - the Field Guide honours they won (names:{d} h:{f}) lose the name: the
//     deed stays, told as a forager's.
// Their numbers stay: points, streak, the life list, the board's score. A
// later sitting (another day) signs the Log again.
//
// Nothing a player writes is free text (calls are built from chips), and
// their share reply is a Reddit comment of their own, which they can delete
// on Reddit (the delete trigger then forgets its id).

import type { PatchState } from '../../shared/api.ts';
import { parseLogEntry } from '../../shared/log.ts';
import type { Who } from '../../shared/log.ts';
import type { TxWrite } from '../store.ts';
import {
  FORAGER,
  FORGOTTEN_FACE,
  KEEP_DAYS,
  KEYS,
  LOG,
  NAMES,
  SIT,
  dayTtlSeconds,
} from './keys.ts';
import { expiringHash, loadPatch } from './patch.ts';
import type { Deps } from './patch.ts';
import { writeIfStill } from './persist.ts';
import { withLock } from './player.ts';
import { parseHonourNames, parseJson, parseSittingRecord } from './records.ts';
import type { Cfg } from './records.ts';
import { readFull, readState } from './read.ts';
import type { Req } from './read.ts';

export { FORGOTTEN_FACE } from './keys.ts';

// One day: the rows of the player's sitting, the honours, the face. Answers
// how many entries (rows and honours) it changed.
const forgetDay = async (
  deps: Deps,
  cfg: Cfg,
  day: number,
  uid: string,
  now: number,
  today: boolean
): Promise<number> => {
  const { store } = deps;
  let changed = 0;
  const record = parseSittingRecord(
    await store.hGet(KEYS.sittings(day), SIT.sitting(uid))
  );

  // A sitting's rows are all in its one flush.
  if (record !== null) {
    const key = KEYS.log(day, record.flush);
    const count = { rows: 0 };
    await writeIfStill(deps, key, (raw) => {
      const fieldValues: Record<string, string> = {};
      for (const [field, text] of Object.entries(raw)) {
        if (field === LOG.counter) continue;
        const row = parseLogEntry(parseJson(text));
        if (row === null || row.who.uid !== uid || row.who.name === FORAGER) {
          continue;
        }
        fieldValues[field] = JSON.stringify({
          ...row,
          who: { uid, name: FORAGER },
        });
      }
      count.rows = Object.keys(fieldValues).length;
      return count.rows === 0 ? null : [{ op: 'hSet', key, fieldValues }];
    });
    changed += count.rows;
  }

  const namesKey = KEYS.names(day);
  const names = await store.hGetAll(namesKey);
  if (Object.keys(names).length === 0 && !(today && record !== null)) {
    return changed;
  }
  // Today's hash may not exist yet: it gets its expiry before the mark.
  if (today) {
    await expiringHash(store, namesKey, dayTtlSeconds(cfg.launch, day, now));
  }
  const count = { honours: 0 };
  await writeIfStill(deps, namesKey, (hash) => {
    if (Object.keys(hash).length === 0) return null;
    const fieldValues: Record<string, string> = {};
    const face = NAMES.forager(uid);
    if (hash[face] !== FORGOTTEN_FACE && (hash[face] !== undefined || today)) {
      fieldValues[face] = FORGOTTEN_FACE;
    }
    let honours = 0;
    for (const [field, text] of Object.entries(hash)) {
      if (!/^h:\d+$/.test(field)) continue;
      const won = parseHonourNames(text);
      const strip = (who: Who | null): Who | null =>
        who !== null && who.uid === uid ? null : who;
      const canary = strip(won.canary);
      const calledIt = strip(won.calledIt);
      const taken =
        (canary !== won.canary ? 1 : 0) + (calledIt !== won.calledIt ? 1 : 0);
      if (taken === 0) continue;
      honours += taken;
      fieldValues[field] = JSON.stringify({ canary, calledIt });
    }
    count.honours = honours;
    const writes: TxWrite[] =
      Object.keys(fieldValues).length === 0
        ? []
        : [{ op: 'hSet', key: namesKey, fieldValues }];
    return writes.length === 0 ? null : writes;
  });
  return changed + count.honours;
};

/**
 * Take the viewer's name and face out of every Log line and Field Guide page
 * the store still holds (see the top of this file). Safe to repeat: a
 * second time changes nothing and answers 0. A guest has nothing stored.
 */
export const forget = async (
  deps: Deps,
  req: Req
): Promise<{ state: PatchState; forgot: number }> => {
  const { viewer } = req;
  if (viewer === null) return { state: await readState(deps, req), forgot: 0 };
  return withLock(deps, viewer.uid, req.now, async () => {
    const patch = await loadPatch(deps, req.now);
    let forgot = 0;
    for (
      let day = patch.day;
      day >= 1 && day > patch.day - KEEP_DAYS - 1;
      day--
    ) {
      forgot += await forgetDay(
        deps,
        patch.cfg,
        day,
        viewer.uid,
        req.now,
        day === patch.day
      );
    }
    const { state } = await readFull(deps, req, true);
    return { state, forgot };
  });
};

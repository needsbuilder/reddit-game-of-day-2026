// Scheduler tasks (devvit.json, scheduler.tasks). Both do the same thing:
// make sure today exists in full. The game does not wait for them: a late or
// missed run costs nothing but the hour the day's post appears.
//
//   daily  00:01 UTC  the day's post and its pinned comment
//   tick   every 30 minutes  finishes whatever an earlier run could not
//          (a post or pinned comment that was deleted is made again), adds
//          the old-timers' tastings that are due, so that a quiet
//          subreddit's Log has moved by the time somebody looks, and deletes
//          any share reply Reddit posted under the app's name that could not
//          be deleted at once (game/share.ts)

import { Hono } from 'hono';
import type { TaskResponse } from '@devvit/web/server';
import { game } from '../devvit.ts';
import { describeError } from '../game/index.ts';

export const cron = new Hono();

const run = async (label: string): Promise<boolean> => {
  try {
    const today = await game.ensureToday(Date.now());
    if (today.held) {
      console.log(
        `[cron] ${label}: day ${today.day} is held: a moderator removed its post or pinned comment ("Open today's patch" makes it again)`
      );
    } else if (!today.pinned) {
      console.log(`[cron] ${label}: day ${today.day} is not complete yet`);
    }
    return true;
  } catch (error) {
    console.error(`[cron] ${label} failed: ${describeError(error)}`);
    return false;
  }
};

cron.post('/daily', async (c) =>
  c.json<TaskResponse>({}, (await run('daily')) ? 200 : 500)
);

cron.post('/tick', async (c) =>
  c.json<TaskResponse>({}, (await run('tick')) ? 200 : 500)
);

// Triggers (devvit.json, triggers). Delivery is at least once, so both are
// safe to repeat.

import { Hono } from 'hono';
import type { TriggerResponse } from '@devvit/web/shared';
import { game } from '../devvit.ts';
import { describeError } from '../game/index.ts';

export const triggers = new Hono();

// A fresh install: set the installation up and open the first patch.
triggers.post('/on-app-install', async (c) => {
  try {
    await game.ensureToday(Date.now());
    return c.json<TriggerResponse>({});
  } catch (error) {
    // The half-hourly tick finishes whatever is missing.
    console.error(`[trigger] install failed: ${describeError(error)}`);
    return c.json<TriggerResponse>({}, 500);
  }
});

// Every playtest save is an upgrade: never post from here.
triggers.post('/on-app-upgrade', async (c) => {
  try {
    await game.ensureInstalled(Date.now());
    return c.json<TriggerResponse>({});
  } catch (error) {
    console.error(`[trigger] upgrade failed: ${describeError(error)}`);
    return c.json<TriggerResponse>({}, 500);
  }
});

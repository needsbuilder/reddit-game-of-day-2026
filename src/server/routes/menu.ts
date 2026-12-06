// Moderator menu items (devvit.json, menu.items).

import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { game } from '../devvit.ts';
import { describeError } from '../game/index.ts';

export const menu = new Hono();

// What the menu says when its tap made again what a moderator removed.
const REMADE = {
  post: "Today's patch was posted again.",
  comment: "Today's pinned comment was posted again.",
  pin: "Today's comment for theories was pinned again.",
} as const;

// "Open today's patch": make sure today's post exists, then go to it. A
// moderator asking is on purpose: a post or pinned comment that a moderator
// removed earlier today is made again (the tick never does that), and the
// toast says so, since the same item is also just the way to the post.
menu.post('/open-today', async (c) => {
  try {
    const today = await game.ensureToday(Date.now(), 'menu');
    if (today.post === null) {
      return c.json<UiResponse>({
        showToast: "Today's patch is being opened. Try again in a moment.",
      });
    }
    if (today.remade !== null) {
      return c.json<UiResponse>({
        navigateTo: today.post.url,
        showToast: REMADE[today.remade],
      });
    }
    return c.json<UiResponse>({ navigateTo: today.post.url });
  } catch (error) {
    console.error(`[menu] open-today failed: ${describeError(error)}`);
    return c.json<UiResponse>({
      showToast: "Could not open today's patch. Try again in a moment.",
    });
  }
});

// "Open a patch for testing": one more post for today. It is a second door
// to the same patch, not a second patch.
menu.post('/open-test', async (c) => {
  try {
    const post = await game.openTestPost(Date.now());
    return c.json<UiResponse>({ navigateTo: post.url });
  } catch (error) {
    console.error(`[menu] open-test failed: ${describeError(error)}`);
    return c.json<UiResponse>({
      showToast: 'Could not open a test post. Try again in a moment.',
    });
  }
});

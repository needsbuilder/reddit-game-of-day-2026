// Triggers (devvit.json, triggers). Delivery is at least once and in any
// order, so every handler is safe to repeat and to receive late.
//
//   on-app-install     set up and make today's post
//   on-app-upgrade     set up, never post (every playtest save is one)
//   on-post-delete     forget a deleted daily post (game/deletions.ts)
//   on-comment-delete  forget a deleted pinned comment or share reply
//
// The delete triggers fire for every post and comment deleted in the
// subreddit; anything that is not ours is ignored. They answer 200 with {}
// even when the body is not what was expected: there is nothing to retry.

import { Hono } from 'hono';
import type {
  OnCommentDeleteRequest,
  OnPostDeleteRequest,
  TriggerResponse,
} from '@devvit/web/shared';
import { game } from '../devvit.ts';
import { describeError } from '../game/index.ts';
import type { DeletedComment } from '../game/index.ts';
import { isRecord } from '../../shared/rules.ts';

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

// A request body as JSON, or null when there is none or it is not JSON.
const bodyOf = async (read: () => Promise<unknown>): Promise<unknown> => {
  try {
    return await read();
  } catch {
    return null;
  }
};

const isId = (x: unknown, prefix: string): x is string =>
  typeof x === 'string' && x.startsWith(prefix) && x.length <= 32;

/** What the game needs of an OnPostDeleteRequest, or null. */
export const parsePostDelete = (
  x: unknown
): Pick<OnPostDeleteRequest, 'postId'> | null =>
  isRecord(x) && isId(x['postId'], 't3_') ? { postId: x['postId'] } : null;

/** What the game needs of an OnCommentDeleteRequest, or null. */
export const parseCommentDelete = (x: unknown): DeletedComment | null => {
  if (!isRecord(x)) return null;
  const { commentId, parentId, author } = x;
  if (!isId(commentId, 't1_') || typeof parentId !== 'string') return null;
  const ids: Pick<OnCommentDeleteRequest, 'commentId' | 'parentId'> = {
    commentId,
    parentId,
  };
  const authorId =
    isRecord(author) && isId(author['id'], 't2_') ? author['id'] : null;
  return { ...ids, authorId };
};

triggers.post('/on-post-delete', async (c) => {
  const body = parsePostDelete(await bodyOf(() => c.req.json()));
  if (body === null) return c.json<TriggerResponse>({});
  const { postId } = body;
  try {
    const done = await game.postDeleted(Date.now(), postId);
    if (done !== 'ignored') console.log(`[trigger] ${postId}: ${done}`);
    return c.json<TriggerResponse>({});
  } catch (error) {
    console.error(`[trigger] post delete failed: ${describeError(error)}`);
    return c.json<TriggerResponse>({}, 500);
  }
});

triggers.post('/on-comment-delete', async (c) => {
  const deleted = parseCommentDelete(await bodyOf(() => c.req.json()));
  if (deleted === null) return c.json<TriggerResponse>({});
  try {
    const done = await game.commentDeleted(Date.now(), deleted);
    if (done !== 'ignored') {
      console.log(`[trigger] ${deleted.commentId}: ${done}`);
    }
    return c.json<TriggerResponse>({});
  } catch (error) {
    console.error(`[trigger] comment delete failed: ${describeError(error)}`);
    return c.json<TriggerResponse>({}, 500);
  }
});

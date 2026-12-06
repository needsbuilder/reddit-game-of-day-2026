// The one place where Devvit meets the game: its Redis client adapted to the
// Store port, its Reddit client and request context adapted to the Reddit
// port. Everything was checked against the installed 0.15.4 types
// (docs/devvit-notes.md); nothing here has run on Reddit yet.

import { randomBytes } from 'node:crypto';
import { EntrypointHeight, context, reddit, redis } from '@devvit/web/server';
import { isT1, isT3 } from '@devvit/web/shared';
import { createGame } from './game/index.ts';
import type { Game } from './game/index.ts';
import type { RedditPort } from './reddit.ts';
import type { Store } from './store.ts';

// The Devvit client answers a missing key or field with undefined in its
// types and, on some paths, with null at run time; counts come back through
// a protobuf layer. The game is strict about both, so they are made plain
// here: undefined for "not there", {} and [] for "empty", real numbers, and
// hSetNX as exactly 1 or 0.
const store: Store = {
  get: async (key) => (await redis.get(key)) ?? undefined,
  set: (key, value, options) => redis.set(key, value, options),
  del: (...keys) => redis.del(...keys),
  expire: (key, seconds) => redis.expire(key, seconds),
  hGet: async (key, field) => (await redis.hGet(key, field)) ?? undefined,
  hGetAll: async (key) => (await redis.hGetAll(key)) ?? {},
  hSet: (key, fieldValues) => redis.hSet(key, fieldValues),
  hSetNX: async (key, field, value) =>
    Number(await redis.hSetNX(key, field, value)) > 0 ? 1 : 0,
  hDel: (key, fields) => redis.hDel(key, fields),
  hIncrBy: async (key, field, value) =>
    Number(await redis.hIncrBy(key, field, value)),
  zAdd: (key, ...members) => redis.zAdd(key, ...members),
  zRange: async (key, start, stop, options) =>
    (await redis.zRange(key, start, stop, options)) ?? [],
  zCard: async (key) => Number((await redis.zCard(key)) ?? 0),
};

const urlOfPost = (id: string): string =>
  `https://www.reddit.com/r/${context.subredditName}/comments/${id.replace(/^t3_/, '')}`;

// Reddit hands some text back with HTML entities in it, and may trim it.
// Two texts are the same if their letters and digits are.
const plain = (text: string): string =>
  text
    .replace(/&#?\w+;/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

// How far back the look for an earlier attempt's work goes.
const LOOK_AT = 30;

const port: RedditPort = {
  createPost: async (post) => {
    try {
      const made = await reddit.submitCustomPost({
        title: post.title,
        entry: 'default',
        postData: post.card,
        textFallback: { text: post.fallback },
        styles: {
          height: EntrypointHeight.TALL,
          backgroundColor: '#F3EDE0FF',
          backgroundColorDark: '#1C1A17FF',
        },
      });
      return { id: made.id, url: `https://www.reddit.com${made.permalink}` };
    } catch (error) {
      // submitCustomPost is two calls: the submission, then a fetch of the
      // post it made. When only the fetch fails the post exists, and the
      // SDK's message names it ("no post t3_abc": @devvit/reddit Post.js,
      // getById). Any other failure is passed on with its outcome unknown.
      const lost =
        error instanceof Error
          ? /^no post (t3_[a-z0-9]+)$/i.exec(error.message)
          : null;
      const id = lost?.[1];
      if (id === undefined) throw error;
      return { id, url: urlOfPost(id) };
    }
  },

  findPost: async (title) => {
    const app = await reddit.getAppUser();
    if (app === undefined) return null;
    const newest = await reddit
      .getNewPosts({
        subredditName: context.subredditName,
        limit: LOOK_AT,
        pageSize: LOOK_AT,
      })
      .all();
    const found = newest.find(
      (post) =>
        post.authorName === app.username && plain(post.title) === plain(title)
    );
    return found === undefined
      ? null
      : { id: found.id, url: `https://www.reddit.com${found.permalink}` };
  },

  comment: async (postId, text) => {
    if (!isT3(postId)) throw new Error('not a post id');
    const made = await reddit.submitComment({ id: postId, text });
    return made.id;
  },

  findComment: async (postId, text) => {
    if (!isT3(postId)) throw new Error('not a post id');
    const app = await reddit.getAppUser();
    if (app === undefined) return null;
    const top = await reddit
      .getComments({ postId, depth: 1, limit: LOOK_AT, pageSize: LOOK_AT })
      .all();
    const found = top.find(
      (comment) =>
        comment.parentId === postId &&
        comment.authorName === app.username &&
        plain(comment.body) === plain(text)
    );
    return found?.id ?? null;
  },

  sticky: async (commentId) => {
    if (!isT1(commentId)) throw new Error('not a comment id');
    const comment = await reddit.getCommentById(commentId);
    // Distinguishes as a moderator and pins it. Safe to repeat.
    await comment.distinguish(true);
  },

  replyAsUser: async (commentId, text) => {
    if (!isT1(commentId)) throw new Error('not a comment id');
    // Needs permissions.reddit.asUser: ["SUBMIT_COMMENT"] in devvit.json.
    const made = await reddit.submitComment({
      id: commentId,
      text,
      runAs: 'USER',
    });
    // The name the comment came back under: the player's, or, before the
    // app is approved, the app account's. If the answer does not say, the
    // comment is looked up once. "[deleted]" or nothing says nothing, and the
    // game then treats the reply as not the player's (game/share.ts).
    const named = (name: string | undefined): string | null =>
      name === undefined || name === '' || name === '[deleted]' ? null : name;
    let author = named(made.authorName);
    if (author === null) {
      try {
        author = named((await reddit.getCommentById(made.id)).authorName);
      } catch {
        author = null;
      }
    }
    return { id: made.id, author };
  },

  deleteComment: async (commentId) => {
    if (!isT1(commentId)) throw new Error('not a comment id');
    // The app account's own comment, so a plain delete (not a moderator's
    // removal). What Reddit answers for a comment that is gone already is
    // UNVERIFIED: a throw is tried again by later ticks, a few times
    // (game/share.ts).
    const comment = await reddit.getCommentById(commentId);
    await comment.delete();
  },

  viewer: async () => {
    const { userId, snoovatar } = context;
    if (userId === undefined) return null;
    const name = context.username ?? (await reddit.getCurrentUsername());
    if (name === undefined) return null;
    return { uid: userId, name, avatar: snoovatar ?? null };
  },

  snoovatar: async (name) => (await reddit.getSnoovatarUrl(name)) ?? null,
};

/** The game, wired to this installation's Redis and Reddit. */
export const game: Game = createGame({
  store,
  reddit: port,
  random: () => randomBytes(32).toString('hex'),
  sleep: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
});

/** Who is asking, or null for a logged-out visitor. */
export const currentViewer = port.viewer;

/** The postData of the post being looked at, if any. */
export const currentPostData = (): unknown => context.postData;

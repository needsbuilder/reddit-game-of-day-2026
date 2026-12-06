// The one place where Devvit meets the game: its Redis client adapted to the
// Store port, its Reddit client and request context adapted to the Reddit
// port. Everything was checked against the installed 0.15.4 types
// (docs/devvit-notes.md); nothing here has run on Reddit yet.

import { randomBytes } from 'node:crypto';
import {
  EntrypointHeight,
  context,
  reddit,
  redis,
  settings,
} from '@devvit/web/server';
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
  // WATCH, the plan's reads (plain reads after the watch: the watch is what
  // makes the commit fail if a key changes), then MULTI, the writes, EXEC.
  // Reddit's client answers EXEC with the replies of the queued commands; an
  // EXEC refused because a watched key changed (Redis answers nil) comes back
  // with none. UNVERIFIED on Reddit: whether that refusal comes back empty or
  // as an error. An error that says so ("transaction failed", the go-redis
  // wording, or EXECABORT) is read as a conflict; any other is passed on, and
  // the caller reads back to learn whether the writes landed. The count of
  // replies is not compared with the writes: Reddit's client drops a reply it
  // cannot map. An early exit opens and discards the transaction, which also
  // unwatches.
  atomic: async (keys, plan) => {
    const tx = await redis.watch(...keys);
    const close = async (): Promise<void> => {
      try {
        await tx.multi();
        await tx.discard();
      } catch {
        // The transaction is dropped with the request.
      }
    };
    let writes;
    try {
      writes = await plan();
    } catch (error) {
      await close();
      throw error;
    }
    if (writes === null) {
      await close();
      return 'skipped';
    }
    await tx.multi();
    for (const write of writes) {
      if (write.op === 'hSet') await tx.hSet(write.key, write.fieldValues);
      else if (write.op === 'hDel') await tx.hDel(write.key, write.fields);
      else await tx.expire(write.key, write.seconds);
    }
    let out: unknown;
    try {
      out = await tx.exec();
    } catch (error) {
      const text = error instanceof Error ? error.message : '';
      if (/transaction failed|execabort/i.test(text)) return 'conflict';
      throw error;
    }
    return Array.isArray(out) && out.length > 0 ? 'applied' : 'conflict';
  },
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

// How many of a pinned comment's newest replies the share check reads.
const REPLIES_READ = 200;

// How deep a read of the replies under one comment goes. The SDK keeps only
// what lies above this depth, counted with the comment asked about at 0
// (@devvit/reddit Comment.js, _Comment_buildCommentsTree drops every child
// whose depth >= options.depth), and sends the same number to Reddit. Its
// direct replies are at depth 1, so 2 keeps them and nothing below them.
const REPLY_DEPTH = 2;

// The post's top-level comments are at depth 0: a read of the post's
// comments with depth 1 keeps them and no replies.
const TOP_LEVEL_DEPTH = 1;

/**
 * The Reddit port on Devvit's own client. Exported for the test that runs it
 * against a stub of the installed SDK's plugins (devvit.test.ts).
 */
export const redditPort: RedditPort = {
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
      .getComments({
        postId,
        depth: TOP_LEVEL_DEPTH,
        limit: LOOK_AT,
        pageSize: LOOK_AT,
      })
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

  stillPinned: async (commentId) => {
    if (!isT1(commentId)) throw new Error('not a comment id');
    const comment = await reddit.getCommentById(commentId);
    return comment.stickied && !comment.removed;
  },

  repliesTo: async (commentId) => {
    if (!isT1(commentId)) throw new Error('not a comment id');
    const parent = await reddit.getCommentById(commentId);
    const app = await reddit.getAppUser();
    const replies = await reddit
      .getComments({
        postId: parent.postId,
        commentId,
        depth: REPLY_DEPTH,
        sort: 'new',
        limit: REPLIES_READ,
        pageSize: 100,
      })
      .all();
    return replies
      .filter((reply) => reply.parentId === commentId)
      .map((reply) => {
        const name = reply.authorName;
        const author =
          name === '' || name === '[deleted]' ? null : (name ?? null);
        return {
          id: reply.id,
          author,
          byApp:
            author !== null &&
            app !== undefined &&
            author.toLowerCase() === app.username.toLowerCase(),
          text: reply.body,
        };
      });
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

  // Global settings come back as strings when set with `devvit settings set`
  // (it always sends a string), with devvit.json's defaultValue filled in
  // for one never set (@devvit/settings, getSettingsValues).
  appSettings: async () => {
    const all: Record<string, unknown> = await settings.getAll();
    return { ...all };
  },
};

/** The game, wired to this installation's Redis and Reddit. */
export const game: Game = createGame({
  store,
  reddit: redditPort,
  random: () => randomBytes(32).toString('hex'),
  sleep: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
});

/** Who is asking, or null for a logged-out visitor. */
export const currentViewer = redditPort.viewer;

/** The postData of the post being looked at, if any. */
export const currentPostData = (): unknown => context.postData;

// A Reddit that remembers what it was asked to do, for tests.

import type { NewPost, RedditPort, ViewerId } from './reddit.ts';

export type FakePost = NewPost & { id: string };

/** The name the fake app account posts under. */
export const FAKE_APP_NAME = 'probably-edible-game';

export type FakeComment = {
  id: string;
  /** The post or comment it hangs under. */
  parent: string;
  text: string;
  /** Asked for as the viewer (runAs USER). */
  asUser: boolean;
  /** The name it was posted under: the viewer's, or FAKE_APP_NAME. */
  author: string;
  sticky: boolean;
};

type Op =
  | 'createPost'
  | 'findPost'
  | 'comment'
  | 'findComment'
  | 'sticky'
  | 'replyAsUser'
  | 'deleteComment'
  | 'snoovatar'
  | 'stillPinned'
  | 'repliesTo'
  | 'appSettings';

const urlOf = (id: string): string =>
  `https://www.reddit.com/r/test/comments/${id.slice(3)}`;

export type FakeReddit = RedditPort & {
  posts: FakePost[];
  /** The comments that exist. A deleted one leaves this list. */
  comments: FakeComment[];
  /** The ids of the comments deleted, in order. */
  deleted: string[];
  /** Make the next `times` calls of an operation throw before doing anything. */
  failNext(op: Op, times?: number): void;
  /**
   * Make the next `times` calls of an operation do their work and then throw,
   * as a call does that Reddit accepted and whose answer was lost.
   */
  acceptThenFail(op: Op, times?: number): void;
  /** Who viewer() answers with. */
  signIn(viewer: ViewerId | null): void;
  /**
   * While on, replies asked for as the viewer come back posted under the app
   * account's name, as Reddit does before the app is approved.
   */
  setRepliesAsApp(on: boolean): void;
  /**
   * What appSettings() answers: the app's global settings as the developer
   * set them. The fake starts with sharing on for everyone
   * ({ shareMode: 'everyone', shareTesters: '' }), so that tests and the
   * local harness can share without setting anything; the installed app's
   * default (devvit.json) is 'off'. Pass {} for settings never set.
   */
  setSettings(values: Record<string, unknown>): void;
  /** A moderator unpins a comment (it stays up, no longer stickied). */
  unpin(commentId: string): void;
};

export const createFakeReddit = (): FakeReddit => {
  const posts: FakePost[] = [];
  const comments: FakeComment[] = [];
  const deleted: string[] = [];
  let made = 0;
  let asApp = false;
  const failing = new Map<Op, number>();
  const lost = new Map<Op, number>();
  let current: ViewerId | null = null;
  let settings: Record<string, unknown> = {
    shareMode: 'everyone',
    shareTesters: '',
  };

  const step = async (op: Op): Promise<void> => {
    await Promise.resolve();
    const left = failing.get(op) ?? 0;
    if (left > 0) {
      failing.set(op, left - 1);
      throw new Error(`reddit is unwell (${op})`);
    }
  };

  // After the work is done: the answer is lost on the way back.
  const answer = (op: Op): void => {
    const left = lost.get(op) ?? 0;
    if (left > 0) {
      lost.set(op, left - 1);
      throw new Error(`DEADLINE_EXCEEDED (${op})`);
    }
  };

  return {
    posts,
    comments,
    deleted,
    failNext: (op, times = 1) => {
      failing.set(op, times);
    },
    acceptThenFail: (op, times = 1) => {
      lost.set(op, times);
    },
    signIn: (viewer) => {
      current = viewer;
    },
    setRepliesAsApp: (on) => {
      asApp = on;
    },
    setSettings: (values) => {
      settings = { ...values };
    },
    unpin: (commentId) => {
      const comment = comments.find((c) => c.id === commentId);
      if (comment !== undefined) comment.sticky = false;
    },

    createPost: async (post) => {
      await step('createPost');
      const id = `t3_post${posts.length + 1}`;
      posts.push({ ...post, id });
      answer('createPost');
      return { id, url: urlOf(id) };
    },
    findPost: async (title) => {
      await step('findPost');
      const post = posts.find((p) => p.title === title);
      return post === undefined ? null : { id: post.id, url: urlOf(post.id) };
    },
    comment: async (postId, text) => {
      await step('comment');
      made += 1;
      const id = `t1_comment${made}`;
      comments.push({
        id,
        parent: postId,
        text,
        asUser: false,
        author: FAKE_APP_NAME,
        sticky: false,
      });
      answer('comment');
      return id;
    },
    findComment: async (postId, text) => {
      await step('findComment');
      const comment = comments.find(
        (c) => c.parent === postId && c.text === text && !c.asUser
      );
      return comment?.id ?? null;
    },
    sticky: async (commentId) => {
      await step('sticky');
      const comment = comments.find((c) => c.id === commentId);
      if (comment === undefined) throw new Error('no such comment');
      comment.sticky = true;
    },
    stillPinned: async (commentId) => {
      await step('stillPinned');
      return comments.some((c) => c.id === commentId && c.sticky);
    },
    repliesTo: async (commentId) => {
      await step('repliesTo');
      return comments
        .filter((c) => c.parent === commentId)
        .reverse()
        .map((c) => ({
          id: c.id,
          author: c.author,
          byApp: c.author === FAKE_APP_NAME,
          text: c.text,
        }));
    },
    replyAsUser: async (commentId, text, viewerName) => {
      await step('replyAsUser');
      made += 1;
      const id = `t1_comment${made}`;
      const author = asApp ? FAKE_APP_NAME : viewerName;
      comments.push({
        id,
        parent: commentId,
        text,
        asUser: true,
        author,
        sticky: false,
      });
      answer('replyAsUser');
      return { id, author };
    },
    deleteComment: async (commentId) => {
      await step('deleteComment');
      const at = comments.findIndex((c) => c.id === commentId);
      const comment = comments[at];
      if (comment !== undefined) {
        // The app can delete only what was posted under its own name.
        if (comment.author !== FAKE_APP_NAME) throw new Error('not yours');
        comments.splice(at, 1);
        deleted.push(commentId);
      }
      answer('deleteComment');
    },
    viewer: async () => {
      await Promise.resolve();
      return current;
    },
    snoovatar: async (name) => {
      await step('snoovatar');
      return `https://i.redd.it/snoovatar/${name}.png`;
    },
    appSettings: async () => {
      await step('appSettings');
      return { ...settings };
    },
  };
};

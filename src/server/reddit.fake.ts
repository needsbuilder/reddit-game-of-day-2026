// A Reddit that remembers what it was asked to do, for tests.

import type { NewPost, RedditPort, ViewerId } from './reddit.ts';

export type FakePost = NewPost & { id: string };

export type FakeComment = {
  id: string;
  /** The post or comment it hangs under. */
  parent: string;
  text: string;
  asUser: boolean;
  sticky: boolean;
};

type Op =
  | 'createPost'
  | 'findPost'
  | 'comment'
  | 'findComment'
  | 'sticky'
  | 'replyAsUser'
  | 'snoovatar';

const urlOf = (id: string): string =>
  `https://www.reddit.com/r/test/comments/${id.slice(3)}`;

export type FakeReddit = RedditPort & {
  posts: FakePost[];
  comments: FakeComment[];
  /** Make the next `times` calls of an operation throw before doing anything. */
  failNext(op: Op, times?: number): void;
  /**
   * Make the next `times` calls of an operation do their work and then throw,
   * as a call does that Reddit accepted and whose answer was lost.
   */
  acceptThenFail(op: Op, times?: number): void;
  /** Who viewer() answers with. */
  signIn(viewer: ViewerId | null): void;
};

export const createFakeReddit = (): FakeReddit => {
  const posts: FakePost[] = [];
  const comments: FakeComment[] = [];
  const failing = new Map<Op, number>();
  const lost = new Map<Op, number>();
  let current: ViewerId | null = null;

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
    failNext: (op, times = 1) => {
      failing.set(op, times);
    },
    acceptThenFail: (op, times = 1) => {
      lost.set(op, times);
    },
    signIn: (viewer) => {
      current = viewer;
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
      const id = `t1_comment${comments.length + 1}`;
      comments.push({ id, parent: postId, text, asUser: false, sticky: false });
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
    replyAsUser: async (commentId, text) => {
      await step('replyAsUser');
      const id = `t1_comment${comments.length + 1}`;
      comments.push({
        id,
        parent: commentId,
        text,
        asUser: true,
        sticky: false,
      });
      answer('replyAsUser');
      return id;
    },
    viewer: async () => {
      await Promise.resolve();
      return current;
    },
    snoovatar: async (name) => {
      await step('snoovatar');
      return `https://i.redd.it/snoovatar/${name}.png`;
    },
  };
};

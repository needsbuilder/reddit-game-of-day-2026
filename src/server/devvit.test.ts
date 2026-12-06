// The real Reddit adapter (devvit.ts) run against the installed SDK
// (@devvit/reddit 0.15.4), with only the plugins underneath it stubbed: the
// listing, the info call and the user lookup answer as Reddit's API does.
// The fake Reddit the game's tests use returns replies directly, so it can
// never show how the SDK filters a listing. This test can.

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { Context, runWithContext } from '@devvit/web/server';
import { redditPort } from './devvit.ts';

const APP = 'probably-edible-game';

type Thing = { kind: string; data: Record<string, unknown> };

// A comment as Reddit's API sends it (the SDK's Comment constructor checks
// these fields). `depth` is counted from the post: a top-level comment is 0.
const commentData = (args: {
  id: string;
  parent: string;
  author: string;
  body: string;
  depth: number;
  stickied?: boolean;
  replies?: Thing[];
}): Record<string, unknown> => ({
  id: args.id,
  name: `t1_${args.id}`,
  body: args.body,
  createdUtc: 1_796_774_400,
  author: args.author,
  parentId: args.parent,
  linkId: 't3_post',
  permalink: `/r/test/comments/post/x/${args.id}/`,
  subreddit: 'test',
  subredditId: 't5_test',
  depth: args.depth,
  stickied: args.stickied ?? false,
  removed: false,
  ...(args.replies === undefined
    ? {}
    : { replyList: { data: { children: args.replies } } }),
});

const reply = (id: string, author: string, depth = 1): Thing => ({
  kind: 't1',
  data: commentData({
    id,
    parent: 't1_pin',
    author,
    body: `Patch No. 1: ate 1 and lived, 5 points. Streak: 1 day. (${id})`,
    depth,
  }),
});

// A reply to a reply: depth 2, never a share.
const nested: Thing = {
  kind: 't1',
  data: commentData({
    id: 'deep',
    parent: 't1_r1',
    author: 'carl',
    body: 'a reply to a reply',
    depth: 2,
  }),
};

const pinned = (replies: Thing[]): Thing => ({
  kind: 't1',
  data: commentData({
    id: 'pin',
    parent: 't3_post',
    author: APP,
    body: 'Theories go here. Spoiler-tag anything you are sure of.',
    depth: 0,
    stickied: true,
    replies,
  }),
});

type Asked = { method: string; request: Record<string, unknown> };

// The plugins the SDK asks globalThis.devvit.config for, by service name.
const stubPlugins = (
  asked: Asked[],
  listing: () => Thing[]
): Record<string, Record<string, unknown>> => {
  const note =
    (method: string, answer: (request: Record<string, unknown>) => unknown) =>
    async (request: Record<string, unknown>): Promise<unknown> => {
      asked.push({ method, request });
      return answer(request);
    };
  return {
    Listings: {
      Comments: note('Comments', () => ({
        listings: [
          { data: { children: [] } },
          { data: { children: listing() } },
        ],
      })),
    },
    LinksAndComments: {
      Info: note('Info', () => ({
        data: { children: [pinned([])] },
      })),
    },
    Users: {
      UserAbout: note('UserAbout', () => ({
        data: { id: 't2_app', name: APP, createdUtc: 1_700_000_000 },
      })),
    },
  };
};

const withReddit = async <T>(
  plugins: Record<string, Record<string, unknown>>,
  run: () => Promise<T>
): Promise<T> => {
  Reflect.set(globalThis, 'devvit', {
    config: {
      use: (definition: { name: string }) => plugins[definition.name] ?? {},
      uses: () => true,
    },
  });
  return runWithContext(
    Context({ 'devvit-subreddit': 't5_test', 'devvit-app': APP }),
    run
  );
};

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'devvit');
});

test('repliesTo reads the pinned comment’s direct replies through the real SDK', async () => {
  const asked: Asked[] = [];
  const plugins = stubPlugins(asked, () => [
    pinned([reply('r1', 'ann'), reply('r2', APP), nested]),
  ]);
  const replies = await withReddit(plugins, () =>
    redditPort.repliesTo('t1_pin')
  );
  assert.deepEqual(
    replies.map((r) => ({ id: r.id, author: r.author, byApp: r.byApp })),
    [
      { id: 't1_r1', author: 'ann', byApp: false },
      { id: 't1_r2', author: APP, byApp: true },
    ]
  );
  // The listing was asked for the replies under the pinned comment, deep
  // enough to hold them.
  const listing = asked.find((a) => a.method === 'Comments');
  assert.ok(listing !== undefined);
  assert.equal(listing.request['article'], 'post');
  assert.equal(listing.request['comment'], 'pin');
  assert.equal(listing.request['depth'], 2);
  assert.equal(listing.request['sort'], 'new');
});

test('stillPinned reads the comment’s stickied flag through the real SDK', async () => {
  const asked: Asked[] = [];
  const plugins = stubPlugins(asked, () => []);
  assert.equal(
    await withReddit(plugins, () => redditPort.stillPinned('t1_pin')),
    true
  );
  const info = asked.find((a) => a.method === 'Info');
  assert.deepEqual(info?.request['thingIds'], ['t1_pin']);
});

test('findComment reads the post’s top-level comments through the real SDK', async () => {
  const asked: Asked[] = [];
  const top: Thing = {
    kind: 't1',
    data: commentData({
      id: 'mine',
      parent: 't3_post',
      author: APP,
      body: 'Theories go here. Spoiler-tag anything you are sure of.',
      depth: 0,
      replies: [reply('r1', 'ann')],
    }),
  };
  const plugins = stubPlugins(asked, () => [top]);
  assert.equal(
    await withReddit(plugins, () =>
      redditPort.findComment(
        't3_post',
        'Theories go here. Spoiler-tag anything you are sure of.'
      )
    ),
    't1_mine'
  );
  const listing = asked.find((a) => a.method === 'Comments');
  assert.equal(listing?.request['comment'], undefined);
  assert.equal(listing?.request['depth'], 1);
});

// The routes outside Reddit. There is no Devvit request context in a test
// process, so every call into the game fails the way a store outage would.
// That is the point: whatever goes wrong, every /api route still answers JSON
// with a stable code, and every /internal route answers what Reddit expects.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAppConfig } from '@devvit/shared-types/schemas/config-file.v1.js';
import { readFileSync } from 'node:fs';
import { isRecord } from '../../shared/rules.ts';
import { api } from './api.ts';
import { cron } from './cron.ts';
import { menu } from './menu.ts';
import { parseCommentDelete, parsePostDelete, triggers } from './triggers.ts';

const logged: string[] = [];
console.error = (...args: unknown[]): void => {
  logged.push(args.map(String).join(' '));
};
console.log = console.error;

const json = { 'Content-Type': 'application/json' };

const ask = async (
  app: typeof api,
  method: 'GET' | 'POST',
  path: string,
  body?: string
): Promise<{ status: number; body: unknown }> => {
  const res = await app.request(path, {
    method,
    headers: json,
    ...(body === undefined ? {} : { body }),
  });
  const parsed: unknown = await res.json();
  return { status: res.status, body: parsed };
};

test('every /api route answers an outage with 503 and a code to retry on', async () => {
  const rule = { tier: 1, a: { trait: 'ring', value: 0, has: true } };
  const calls: ['GET' | 'POST', string, string?][] = [
    ['GET', '/patch'],
    ['GET', '/patch?guest=1.1.'],
    ['POST', '/sitting/start'],
    ['POST', '/sitting/start', '{"guest":"1.1."}'],
    ['POST', '/eat', '{"species":3,"day":1,"flush":1}'],
    ['POST', '/call', JSON.stringify({ rule, day: 1, flush: 1 })],
    ['POST', '/share', '{"day":1,"shown":"Patch No. 1: ate 1 and lived."}'],
    ['POST', '/forget', '{}'],
    ['POST', '/forget'],
    ['GET', '/lifelist'],
    ['GET', '/guide'],
    ['GET', '/guide?offset=20'],
    ['GET', '/guide/3'],
  ];
  for (const [method, path, body] of calls) {
    const out = await ask(api, method, path, body);
    assert.equal(out.status, 503, `${method} ${path}`);
    assert.ok(isRecord(out.body));
    assert.equal(out.body['ok'], false);
    assert.equal(out.body['code'], 'unavailable');
    // The message is ours, not the fault's.
    assert.equal(
      out.body['message'],
      'The patch is out of reach just now. Try again in a moment.'
    );
  }
  assert.ok(logged.every((line) => line.startsWith('[api] ')));
  // One line per failure, and the actions are timed besides.
  assert.equal(
    logged.filter((line) => line.includes(' failed: ')).length,
    calls.length
  );
  const timed = logged.filter((line) => / took \d+ ms$/.test(line));
  assert.deepEqual(timed.map((line) => line.split(' ')[1]).sort(), [
    'call',
    'eat',
    'forget',
    'forget',
    'share',
    'start',
    'start',
  ]);
  assert.equal(logged.length, calls.length + timed.length);
});

test('every /api route refuses a body or a parameter that is not to the contract', async () => {
  logged.length = 0;
  const calls: ['GET' | 'POST', string, string?][] = [
    ['POST', '/sitting/start', '{"guest":5}'],
    ['POST', '/sitting/start', '"start"'],
    ['POST', '/eat'],
    ['POST', '/eat', 'not json'],
    ['POST', '/eat', '{"species":3}'],
    ['POST', '/eat', '{"species":"3","day":1,"flush":1}'],
    ['POST', '/eat', '{"species":1440,"day":1,"flush":1}'],
    ['POST', '/eat', '{"species":3,"day":1,"flush":1,"uid":"t2_someone"}'],
    ['POST', '/call', '{"rule":"ring","day":1,"flush":1}'],
    [
      'POST',
      '/call',
      '{"rule":{"tier":1,"a":{"trait":"smell","value":0,"has":true}},"day":1,"flush":1}',
    ],
    // A share takes no text to post: the server writes the line, and only
    // compares it with the one the page showed.
    ['POST', '/share', '{"day":1,"text":"Never again."}'],
    ['POST', '/share', '{"day":1}'],
    ['POST', '/share', '{"day":1,"shown":""}'],
    ['POST', '/share', '{"text":""}'],
    ['POST', '/share', '{}'],
    ['POST', '/share'],
    ['POST', '/share', '"share"'],
    ['POST', '/forget', '{"uid":"t2_someone"}'],
    // Malformed JSON is refused before the game is asked anything, even
    // where an empty body would do.
    ['POST', '/sitting/start', '{'],
    ['POST', '/share', '{'],
    ['POST', '/forget', '{"'],
    ['GET', '/guide?offset=-1'],
    ['GET', '/guide?offset=many'],
    ['GET', '/guide/today'],
    ['GET', '/guide/1.5'],
  ];
  for (const [method, path, body] of calls) {
    const out = await ask(api, method, path, body);
    assert.equal(out.status, 400, `${method} ${path} ${body ?? ''}`);
    assert.ok(isRecord(out.body));
    assert.deepEqual(
      { ok: out.body['ok'], code: out.body['code'] },
      { ok: false, code: 'bad-request' }
    );
  }
  // A bad request is the client's doing: nothing to log.
  assert.deepEqual(logged, []);
});

test('the internal routes answer what Reddit expects, even when they fail', async () => {
  logged.length = 0;
  for (const path of ['/daily', '/tick']) {
    const out = await ask(cron, 'POST', path, '{"name":"x","data":{}}');
    assert.deepEqual(out, { status: 500, body: {} });
  }
  for (const path of ['/on-app-install', '/on-app-upgrade']) {
    const out = await ask(triggers, 'POST', path, '{"type":"AppInstall"}');
    assert.deepEqual(out, { status: 500, body: {} });
  }
  // A delete of something the trigger can make sense of reaches the game
  // (and fails here, to be delivered again); one it cannot is answered at
  // once, since there is nothing to retry.
  const deletes: [string, string, number][] = [
    ['/on-post-delete', '{"type":"PostDelete","postId":"t3_abc"}', 500],
    [
      '/on-comment-delete',
      '{"type":"CommentDelete","commentId":"t1_abc","postId":"t3_abc","parentId":"t1_def","author":{"id":"t2_ann"}}',
      500,
    ],
    ['/on-post-delete', '{"type":"PostDelete"}', 200],
    ['/on-post-delete', 'not json', 200],
    ['/on-comment-delete', '{"type":"CommentDelete","commentId":5}', 200],
  ];
  for (const [path, body, status] of deletes) {
    const out = await ask(triggers, 'POST', path, body);
    assert.deepEqual(out, { status, body: {} }, `${path} ${body}`);
  }
  // A menu action always answers 200 with something to show the moderator.
  for (const path of ['/open-today', '/open-test']) {
    const out = await ask(menu, 'POST', path, '{}');
    assert.equal(out.status, 200);
    assert.ok(isRecord(out.body) && typeof out.body['showToast'] === 'string');
  }
  assert.equal(logged.length, 8);
});

test('the delete triggers read what they need and nothing else', () => {
  // The author's own deletion (source USER, as a number or a name) and a
  // removal by anyone else, or by nobody the trigger names.
  assert.deepEqual(
    parsePostDelete({ type: 'PostDelete', postId: 't3_x', source: 1 }),
    { postId: 't3_x', byModerator: false }
  );
  assert.deepEqual(parsePostDelete({ postId: 't3_x', source: 'USER' }), {
    postId: 't3_x',
    byModerator: false,
  });
  for (const source of [2, 3, 'MODERATOR', 'ADMIN', 0, undefined]) {
    assert.deepEqual(
      parsePostDelete({ postId: 't3_x', source, reason: 1 }),
      { postId: 't3_x', byModerator: true },
      String(source)
    );
  }
  assert.equal(parsePostDelete({ postId: 't1_x' }), null);
  assert.equal(parsePostDelete(null), null);
  assert.deepEqual(
    parseCommentDelete({
      commentId: 't1_a',
      postId: 't3_p',
      parentId: 't1_b',
      author: { id: 't2_ann', name: 'ann' },
      source: 1,
    }),
    {
      commentId: 't1_a',
      parentId: 't1_b',
      authorId: 't2_ann',
      byModerator: false,
    }
  );
  // No author, or one without an id: the game copes without it.
  assert.deepEqual(
    parseCommentDelete({ commentId: 't1_a', parentId: 't3_p', source: 3 }),
    { commentId: 't1_a', parentId: 't3_p', authorId: null, byModerator: true }
  );
  assert.equal(parseCommentDelete({ commentId: 't3_a', parentId: 'x' }), null);
});

test('devvit.json is valid and names every route that exists', () => {
  const text = readFileSync(
    new URL('../../../devvit.json', import.meta.url),
    'utf8'
  );
  // Throws on anything the installed schema does not allow.
  const config = parseAppConfig(text, false);
  assert.equal(config.name, 'probably-edible-game');
  const raw: unknown = JSON.parse(text);
  const endpoints = [...text.matchAll(/"(\/internal\/[a-z/-]+)"/g)].map(
    (match) => match[1]
  );
  assert.deepEqual(endpoints.sort(), [
    '/internal/cron/daily',
    '/internal/cron/tick',
    '/internal/menu/open-test',
    '/internal/menu/open-today',
    '/internal/triggers/on-app-install',
    '/internal/triggers/on-app-upgrade',
    '/internal/triggers/on-comment-delete',
    '/internal/triggers/on-post-delete',
  ]);
  assert.ok(isRecord(raw) && isRecord(raw['permissions']));
  assert.deepEqual(raw['permissions'], {
    redis: true,
    reddit: { enable: true, asUser: ['SUBMIT_COMMENT'] },
  });
  // Sharing is switched by two global settings, off by default.
  assert.ok(isRecord(raw['settings']) && isRecord(raw['settings']['global']));
  const global = raw['settings']['global'];
  assert.ok(isRecord(global['shareMode']) && isRecord(global['shareTesters']));
  assert.equal(global['shareMode']['defaultValue'], 'off');
  assert.equal(global['shareTesters']['defaultValue'], '');
  // The template's leftovers are gone.
  assert.ok(!text.includes('example'));
  assert.equal(raw['forms'], undefined);
});

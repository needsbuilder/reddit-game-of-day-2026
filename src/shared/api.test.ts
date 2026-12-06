// The contract's parsers: what the server will take from a client.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_SHARE_LENGTH,
  encodeGuest,
  parseCallRequest,
  parseEatRequest,
  parseGuest,
  parsePostCard,
  parseShareRequest,
  parseStartRequest,
  shareTextProblem,
  tidyShareText,
} from './api.ts';

test('a guest token goes round, and junk does not parse', () => {
  const sitting = {
    day: 14,
    flush: 2,
    bites: [
      { species: 107, pay: 3 },
      { species: 551, pay: 0 },
    ],
  };
  assert.equal(encodeGuest(sitting), '14.2.107-3_551-0');
  assert.deepEqual(parseGuest('14.2.107-3_551-0'), sitting);
  assert.deepEqual(parseGuest('1.1.'), { day: 1, flush: 1, bites: [] });
  assert.deepEqual(parseGuest(encodeGuest({ day: 9, flush: 1, bites: [] })), {
    day: 9,
    flush: 1,
    bites: [],
  });
  for (const junk of [
    null,
    undefined,
    7,
    '',
    '1.1',
    '0.1.',
    '1.0.',
    '1.1.5',
    '1.1.5-',
    '1.1.1440-1',
    '1.1.5-6',
    '1.1.5-1_5-1',
    '1.1.1-1_2-1_3-1_4-1',
    '1.1.5-1_',
    ' 1.1.',
    '1.1.5-1\n',
    '-1.1.',
    '1e3.1.',
    `1.1.${'1'.repeat(70)}`,
  ]) {
    assert.equal(parseGuest(junk), null, String(junk));
  }
});

test('request bodies are taken strictly', () => {
  assert.deepEqual(parseStartRequest(undefined), { guest: null });
  assert.deepEqual(parseStartRequest(null), { guest: null });
  assert.deepEqual(parseStartRequest({}), { guest: null });
  assert.deepEqual(parseStartRequest({ guest: null }), { guest: null });
  assert.deepEqual(parseStartRequest({ guest: '1.1.' }), { guest: '1.1.' });
  assert.equal(parseStartRequest({ guest: 5 }), null);
  assert.equal(parseStartRequest({ uid: 't2_someone' }), null);
  assert.equal(parseStartRequest('start'), null);

  assert.deepEqual(parseEatRequest({ species: 12 }), {
    species: 12,
    guest: null,
  });
  assert.deepEqual(parseEatRequest({ species: 0, guest: '1.1.' }), {
    species: 0,
    guest: '1.1.',
  });
  for (const bad of [
    {},
    { species: '12' },
    { species: 1440 },
    { species: -1 },
    { species: 1.5 },
    { species: 12, flush: 1 },
    { species: 12, guest: 'x'.repeat(65) },
    [12],
    null,
  ]) {
    assert.equal(parseEatRequest(bad), null, JSON.stringify(bad));
  }

  const rule = { tier: 1, a: { trait: 'ring', value: 0, has: true } };
  assert.deepEqual(parseCallRequest({ rule }), { rule });
  assert.equal(parseCallRequest({ rule: { ...rule, tier: 2 } }), null);
  assert.equal(parseCallRequest({ rule, guest: '1.1.' }), null);
  assert.equal(parseCallRequest({ rule: 'ring' }), null);
  assert.equal(parseCallRequest(null), null);

  // A share needs the player's own sentence, trimmed and of a sane length.
  assert.deepEqual(parseShareRequest({ text: '  Never again. ' }), {
    text: 'Never again.',
  });
  assert.equal(parseShareRequest({ text: '' }), null);
  assert.equal(parseShareRequest({ text: '   \n ' }), null);
  assert.equal(
    parseShareRequest({ text: 'x'.repeat(MAX_SHARE_LENGTH + 1) }),
    null
  );
  assert.ok(parseShareRequest({ text: 'x'.repeat(MAX_SHARE_LENGTH) }) !== null);
  assert.equal(parseShareRequest({ text: 'hi', line: 'forged' }), null);
  assert.equal(parseShareRequest({ text: 5 }), null);
});

test('a shared sentence is tidied to one plain line, and must say something', () => {
  // Line breaks, tabs, control and invisible characters all become spaces.
  assert.equal(
    tidyShareText('  Never\n\n# again\t\u200b.\u2028 \u202e '),
    'Never # again .'
  );
  assert.deepEqual(parseShareRequest({ text: 'one\r\ntwo' }), {
    text: 'one two',
  });
  // Nothing but invisible characters or punctuation is nothing.
  assert.equal(shareTextProblem(tidyShareText('\u200b')), 'empty');
  assert.equal(shareTextProblem(tidyShareText('\u2060\ufeff')), 'empty');
  assert.equal(shareTextProblem('...!'), 'empty');
  assert.equal(parseShareRequest({ text: '\u200b' }), null);
  // Links are refused, with or without a scheme.
  for (const text of [
    'read https://evil.example/x now',
    'HTTP://EVIL.EXAMPLE',
    'www.evil.example',
    'free gold at evil.com',
    'ftp://x',
  ]) {
    assert.equal(shareTextProblem(text), 'link', text);
    assert.equal(parseShareRequest({ text }), null, text);
  }
  // A sentence that only looks a little like one is fine.
  for (const text of [
    'Never again.',
    'Ate 3. Died once. It was the ring.Come on.',
    'It was the com, the net and the org.',
    'u/someone told me so',
  ]) {
    assert.equal(shareTextProblem(text), null, text);
  }
  assert.equal(shareTextProblem('x'.repeat(MAX_SHARE_LENGTH + 1)), 'too-long');
  // A body far beyond a sentence is not even tidied.
  assert.equal(
    parseShareRequest({ text: ' '.repeat(9 * MAX_SHARE_LENGTH) + 'x' }),
    null
  );
});

test("a post's card is read from its postData, and nothing else is", () => {
  const card = {
    day: 14,
    no: 14,
    date: '2026-12-22',
    tier: 1,
    plate: [3, 99, 1439],
  };
  assert.deepEqual(parsePostCard(card), card);
  // Extra keys are ignored: another version of the app may have added some.
  assert.deepEqual(parsePostCard({ ...card, extra: true }), card);
  for (const bad of [
    undefined,
    null,
    {},
    { ...card, day: 0 },
    { ...card, day: '14' },
    { ...card, date: 'tomorrow' },
    { ...card, tier: 4 },
    { ...card, plate: [1440] },
    { ...card, plate: 'none' },
  ]) {
    assert.equal(parsePostCard(bad), null, JSON.stringify(bad));
  }
});

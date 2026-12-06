import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tokenAfter } from './api.ts';

const today = { day: 8 };
const guest = { kind: 'guest' as const };
const player = {
  kind: 'player' as const,
  uid: 't2_a',
  name: 'a',
  avatar: null,
};

test("a guest keeps exactly the server's token, and only one of the day", () => {
  assert.equal(
    tokenAfter({ viewer: guest, guest: '8.1.107-3', today }),
    '8.1.107-3'
  );
  // The server answered null (it refused the old token): drop it.
  assert.equal(tokenAfter({ viewer: guest, guest: null, today }), null);
  // A token of another day is dead: sent again it would only be refused.
  assert.equal(tokenAfter({ viewer: guest, guest: '7.1.107-3', today }), null);
  assert.equal(tokenAfter({ viewer: guest, guest: 'nonsense', today }), null);
});

test('a player keeps no guest token', () => {
  assert.equal(tokenAfter({ viewer: player, guest: '8.1.107-3', today }), null);
});

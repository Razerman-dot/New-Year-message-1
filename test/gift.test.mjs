import test from 'node:test';
import assert from 'node:assert/strict';
import { PERIOD, checkCode, currentCode, isOwner, seal, unseal } from '../lib/gift.js';
import { POST } from '../api/gift.js';

const S = 'x'.repeat(40), T = 1_800_000_000_000, MIN = 60_000;
const words = { to: 'Zoë', from: 'Tunde', message: 'Happy New Year 🎉\n\nSee you soon' };

test('a gift survives the round trip and hides its text', () => {
  const { gift } = seal(S, words, T);
  assert.deepEqual(unseal(S, gift), { ...words, created: T });
  assert.ok(!Buffer.from(gift, 'base64url').includes('Tunde'));
});

test('damaged links and links from another server are refused', () => {
  const { gift } = seal(S, words, T);
  assert.equal(unseal(S, gift.slice(0, -3)), null);
  assert.equal(unseal(S, gift + '='), null);
  assert.equal(unseal('y'.repeat(40), gift), null);
});

test('the code holds for 15 minutes, then changes, with one minute of grace', () => {
  const { gift } = seal(S, words, T);
  const first = currentCode(S, gift, T, T);
  assert.equal(first.msLeft, 15 * MIN);
  assert.match(first.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(currentCode(S, gift, T, T + PERIOD - 1).code, first.code);
  assert.notEqual(currentCode(S, gift, T, T + PERIOD).code, first.code);
  assert.ok(checkCode(S, gift, T, first.code, T + PERIOD + MIN - 1));
  assert.ok(!checkCode(S, gift, T, first.code, T + PERIOD + MIN));
  assert.ok(checkCode(S, gift, T, ` ${first.code.slice(0, 3).toLowerCase()}-${first.code.slice(3)} `, T));
});

test('the API gives the message only for the right code, and the code only to the sender', async () => {
  process.env.GIFT_SECRET = S;
  const call = async (body) => {
    const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }));
    return [r.status, await r.json()];
  };
  const [, made] = await call({ action: 'create', ...words });
  const { gift, owner, code } = made;
  assert.ok(isOwner(S, gift, owner));
  assert.deepEqual(await call({ action: 'names', gift }), [200, { to: 'Zoë', from: 'Tunde' }]);
  assert.deepEqual(await call({ action: 'open', gift, code }), [200, words]);
  assert.equal((await call({ action: 'code', gift, owner }))[1].code, code);
  for (const bad of [{ action: 'open', gift, code: 'AAAAA' }, { action: 'open', gift }, { action: 'code', gift }]) {
    const [status, body] = await call(bad);
    assert.equal(status, 403);
    assert.deepEqual(Object.keys(body), ['error']);
  }
  assert.equal((await call({ action: 'create', ...words, message: '  ' }))[0], 400);
  assert.equal((await call({ action: 'create', ...words, message: 'a'.repeat(1501) }))[0], 400);
});

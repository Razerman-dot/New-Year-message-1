import test from 'node:test';
import assert from 'node:assert/strict';
import { PERIOD, checkCode, currentCode, isOwner, seal, unseal } from '../lib/gift.js';
import { POST } from '../api/gift.js';
import { POST as upload } from '../api/photo.js';
import { parseSong } from '../lib/song.js';
import { checkPass, makePass } from '../lib/gift.js';

const S = 'x'.repeat(40), T = 1_800_000_000_000, MIN = 60_000;
const words = { to: 'Zoë', from: 'Tunde', message: 'Happy New Year 🎉\n\nSee you soon' };

test('a gift survives the round trip and hides its text', () => {
  const { gift } = seal(S, words, T);
  assert.deepEqual(unseal(S, gift), { ...words, created: T, extras: {} });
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
  assert.match(gift, /^[A-Za-z0-9]{10}$/);
  assert.equal((await call({ action: 'names', gift: 'AAAAAAAAAA' }))[0], 404);
  assert.deepEqual(await call({ action: 'names', gift }), [200, { to: 'Zoë', from: 'Tunde' }]);
  const [status, opened] = await call({ action: 'open', gift, code });
  const { pass, ...rest } = opened;
  assert.equal(status, 200);
  assert.deepEqual(rest, { ...words, photos: [], notes: [], song: null });
  assert.equal((await call({ action: 'code', gift, owner }))[1].code, code);
  for (const bad of [{ action: 'open', gift, code: 'AAAAA' }, { action: 'open', gift }, { action: 'code', gift }]) {
    const [status, body] = await call(bad);
    assert.equal(status, 403);
    assert.deepEqual(Object.keys(body), ['error']);
  }
  assert.equal((await call({ action: 'create', ...words, message: '  ' }))[0], 400);
  assert.equal((await call({ action: 'create', ...words, message: 'a'.repeat(200_001) }))[0], 400);
  const long = 'Many words. '.repeat(9000).trim();
  const [, big] = await call({ action: 'create', ...words, message: long, notes: ['n'.repeat(900)] });
  const [, read] = await call({ action: 'open', gift: big.gift, code: big.code });
  assert.equal(read.message, long);
  assert.equal(read.notes[0].length, 900);
});

test('photos are stored encrypted and only come back with a pass', async () => {
  process.env.GIFT_SECRET = S;
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(500, 'photo')]);
  const send = (body) => upload(new Request('http://x', { method: 'POST', body }));
  const ask = (body) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }));
  assert.equal((await send(Buffer.alloc(500))).status, 400);
  assert.equal((await send(Buffer.alloc(900_001, 0xff))).status, 413);
  const { id } = await (await send(jpeg)).json();
  const file = new URL('../.data/photos/' + id, import.meta.url);
  const { readFile, rm } = await import('node:fs/promises');
  assert.ok(!(await readFile(file)).includes('photophoto'));
  const { gift, code } = await (await ask({ action: 'create', ...words, photos: [{ id, caption: ' Us ' }], notes: ['a', ' '], song: 'https://youtu.be/dQw4w9WgXcQ' })).json();
  const opened = await (await ask({ action: 'open', gift, code })).json();
  assert.deepEqual([opened.photos, opened.notes, opened.song], [['Us'], ['a'], { kind: 'youtube', id: 'dQw4w9WgXcQ' }]);
  const got = await ask({ action: 'photo', gift, pass: opened.pass, index: 0 });
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), jpeg);
  assert.equal((await ask({ action: 'photo', gift, index: 0 })).status, 403);
  assert.equal((await ask({ action: 'photo', gift, pass: opened.pass, index: 1 })).status, 404);
  assert.equal((await ask({ action: 'create', ...words, photos: [{ id: '../../secret' }] })).status, 400);
  await rm(file);
});

test('a pass runs out after 10 minutes and works for one gift only', () => {
  const pass = makePass(S, 'g', T);
  assert.ok(checkPass(S, 'g', pass, T + 10 * MIN - 1));
  assert.ok(!checkPass(S, 'g', pass, T + 10 * MIN));
  assert.ok(!checkPass(S, 'h', pass, T));
});

test('only YouTube and Spotify songs are accepted', () => {
  const yt = { kind: 'youtube', id: 'dQw4w9WgXcQ' };
  for (const l of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'youtu.be/dQw4w9WgXcQ?si=x', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com/shorts/dQw4w9WgXcQ']) assert.deepEqual(parseSong(l), yt);
  assert.deepEqual(parseSong('https://open.spotify.com/intl-fr/track/4uLU6hMCjMI75M1A2tKUQC?si=1'), { kind: 'spotify', id: 'track/4uLU6hMCjMI75M1A2tKUQC' });
  for (const l of ['https://evil.com/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'hello', 'https://youtube.com/watch']) assert.equal(parseSong(l), null);
});

test('long links made before short ones still work', async () => {
  process.env.GIFT_SECRET = S;
  const ask = async (body) => (await POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }))).json();
  const { gift, owner } = seal(S, words);
  assert.ok(isOwner(S, gift, owner));
  const { code } = await ask({ action: 'code', gift, owner });
  assert.equal((await ask({ action: 'open', gift, code })).message, words.message);
});

test('the sender can edit a gift: same link, same code, removed photos deleted', async () => {
  process.env.GIFT_SECRET = S;
  const ask = async (body) => { const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) })); return [r.status, await r.json()]; };
  const photo = async (fill) => (await (await upload(new Request('http://x', { method: 'POST', body: Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(300, fill)]) }))).json()).id;
  const [one, two] = [await photo('1'), await photo('2')];
  const { existsSync } = await import('node:fs');
  const there = (id) => existsSync(new URL('../.data/photos/' + id, import.meta.url));
  const [, { gift, owner, code }] = await ask({ action: 'create', ...words, photos: [{ id: one }, { id: two, caption: 'Two' }], notes: ['hi'], song: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC' });
  const [, form] = await ask({ action: 'edit', gift, owner });
  assert.equal(form.song, 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
  assert.deepEqual(form.photos.map((p) => p.id), [one, two]);
  for (const action of ['edit', 'update']) assert.equal((await ask({ action, gift, owner: 'x', ...words }))[0], 403);
  assert.equal((await ask({ action: 'update', gift, owner, ...words, message: '' }))[0], 400);
  assert.ok(there(one));
  for (const message of ['Changed', 'Changed twice']) {
    const [status, again] = await ask({ action: 'update', gift, owner, ...form, message, photos: [form.photos[1]] });
    assert.deepEqual([status, again.code], [200, code]);
    const [, opened] = await ask({ action: 'open', gift, code });
    assert.deepEqual([opened.message, opened.photos, opened.notes], [message, ['Two'], ['hi']]);
  }
  assert.deepEqual([there(one), there(two)], [false, true]);
  const old = seal(S, words);
  assert.equal((await ask({ action: 'update', gift: old.gift, owner: old.owner, ...words }))[0], 400);
});

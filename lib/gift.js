// A gift is an encrypted token. It is stored under a short id, and the link carries only that id.
// Older links carry the whole token and still work. The token holds the ids of its photos.
// Everything is derived from GIFT_SECRET: changing it breaks every link already sent.
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

export const PERIOD = 15 * 60 * 1000;
const GRACE = 60 * 1000; // the old code still works for a minute after a change
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 characters, no I, O, 0 or 1
// The message has no practical limit: this only stops someone filling the storage with junk.
export const LIMITS = { to: 40, from: 40, message: 200_000 };

const mac = (secret, purpose, data = '') => createHmac('sha256', secret).update(`${purpose}\n${data}`).digest();

const same = (a, b) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const ID_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export const newId = () => Array.from({ length: 10 }, () => ID_LETTERS[randomInt(ID_LETTERS.length)]).join('');
export const isId = (text) => /^[A-Za-z0-9]{10}$/.test(text);

export function seal(secret, { to, from, message, extras = {} }, now = Date.now()) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mac(secret, 'encrypt'), iv);
  const plain = deflateRawSync(JSON.stringify([to, from, message, now, extras]));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  const gift = Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
  return { gift, owner: ownerKey(secret, gift) };
}

// Returns null when the link is damaged or was not made by this server.
export function unseal(secret, gift) {
  try {
    const raw = Buffer.from(gift, 'base64url');
    // One gift has exactly one spelling, because codes are derived from the text of the token.
    if (raw.length < 29 || raw.toString('base64url') !== gift) return null;
    const d = createDecipheriv('aes-256-gcm', mac(secret, 'encrypt'), raw.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(raw.subarray(12, 28));
    const plain = Buffer.concat([d.update(raw.subarray(28)), d.final()]);
    const [to, from, message, created, extras = {}] = JSON.parse(inflateRawSync(plain));
    return { to, from, message, created, extras };
  } catch {
    return null;
  }
}

export function sealPhoto(secret, id, bytes) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', mac(secret, 'photo'), iv).setAAD(Buffer.from(id));
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function unsealPhoto(secret, id, raw) {
  const d = createDecipheriv('aes-256-gcm', mac(secret, 'photo'), raw.subarray(0, 12), { authTagLength: 16 });
  d.setAAD(Buffer.from(id)).setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]);
}

// A correct code earns a short pass, so photos still load if the code changes meanwhile.
const passMac = (secret, gift, until) => mac(secret, 'pass', `${until}\n${gift}`).toString('base64url');
export function makePass(secret, gift, now = Date.now()) {
  const until = now + 10 * 60 * 1000;
  return `${until}.${passMac(secret, gift, until)}`;
}
export function checkPass(secret, gift, pass, now = Date.now()) {
  const [until, sign] = String(pass).split('.');
  return Number(until) > now && same(passMac(secret, gift, until), sign ?? '');
}

const ownerKey = (secret, gift) => mac(secret, 'owner', gift).subarray(0, 16).toString('base64url');
export const isOwner = (secret, gift, owner) => same(ownerKey(secret, gift), String(owner));

function codeAt(secret, gift, created, time) {
  const step = Math.floor((time - created) / PERIOD);
  const bytes = mac(secret, 'code', `${step}\n${gift}`);
  return Array.from(bytes.subarray(0, 6), (b) => ALPHABET[b % 32]).join('');
}

export function currentCode(secret, gift, created, now = Date.now()) {
  return { code: codeAt(secret, gift, created, now), msLeft: PERIOD - ((now - created) % PERIOD) };
}

export function checkCode(secret, gift, created, typed, now = Date.now()) {
  const code = String(typed).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return same(codeAt(secret, gift, created, now), code) || same(codeAt(secret, gift, created, now - GRACE), code);
}

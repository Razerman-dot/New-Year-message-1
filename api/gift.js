import { LIMITS, checkCode, checkPass, currentCode, isId, isOwner, makePass, newId, seal, unseal, unsealPhoto } from '../lib/gift.js';
import { parseSong } from '../lib/song.js';
import { load, save } from '../lib/store.js';

const reply = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

// Optional parts of a gift. Returns an error message as a string when something is wrong.
function readExtras({ photos = [], notes = [], song = '' }) {
  if (!Array.isArray(photos) || photos.length > 10) return 'You can add up to 10 photos.';
  if (photos.some((p) => !/^[\w-]{22}$/.test(p?.id))) return 'A photo did not upload properly. Add it again.';
  if (!Array.isArray(notes) || notes.length > 6) return 'You can add up to 6 flower notes.';
  const extras = {};
  if (photos.length) extras.photos = photos.map((p) => ({ id: p.id, caption: clean(p.caption, 40) }));
  const kept = notes.map((n) => clean(n, 120)).filter(Boolean);
  if (kept.length) extras.notes = kept;
  if (clean(song, 500)) {
    extras.song = parseSong(clean(song, 500));
    if (!extras.song) return 'The song must be a YouTube or Spotify link.';
  }
  return extras;
}

export async function POST(request) {
  const secret = process.env.GIFT_SECRET;
  if (!secret || secret.length < 32) {
    console.error('GIFT_SECRET is missing or shorter than 32 characters');
    return reply(500, { error: 'The gift server is not set up yet.' });
  }

  let input;
  try { input = await request.json(); } catch { input = null; }
  if (!input || typeof input !== 'object') return reply(400, { error: 'That request could not be read.' });

  if (input.action === 'create') {
    const gift = {};
    for (const [field, max] of Object.entries(LIMITS)) {
      const value = typeof input[field] === 'string' ? input[field].trim() : '';
      if (!value || value.length > max) return reply(400, { error: `The ${field} field must be 1 to ${max} characters.` });
      gift[field] = value;
    }
    gift.extras = readExtras(input);
    if (typeof gift.extras === 'string') return reply(400, { error: gift.extras });
    const now = Date.now();
    const made = seal(secret, gift, now);
    let link = newId();
    try {
      await save('gifts', link, Buffer.from(made.gift));
    } catch (e) {
      console.error('Gift could not be stored, using a long link instead', e);
      link = made.gift;
    }
    return reply(200, { gift: link, owner: made.owner, ...currentCode(secret, made.gift, now, now) });
  }

  let token = typeof input.gift === 'string' && input.gift.length < 12000 ? input.gift : '';
  if (isId(token)) {
    try {
      token = String((await load('gifts', token)) ?? '');
    } catch (e) {
      console.error('Gift could not be read', e);
      return reply(502, { error: 'The gift could not be loaded. Try again in a moment.' });
    }
  }
  const found = unseal(secret, token);
  if (!found) return reply(404, { error: 'This gift link is incomplete or damaged. Ask for the link again.' });
  const { to, from, message, created, extras } = found;

  switch (input.action) {
    case 'names':
      return reply(200, { to, from });
    case 'code':
      if (!isOwner(secret, token, input.owner)) return reply(403, { error: 'Only the sender can see the code.' });
      return reply(200, currentCode(secret, token, created));
    case 'open':
      if (!checkCode(secret, token, created, input.code)) {
        return reply(403, { error: `That code is wrong or has changed. Ask ${from} for the latest one.` });
      }
      return reply(200, {
        to, from, message,
        photos: (extras.photos ?? []).map((p) => p.caption),
        notes: extras.notes ?? [],
        song: extras.song ?? null,
        pass: makePass(secret, token),
      });
    case 'photo': {
      if (!checkPass(secret, token, input.pass)) return reply(403, { error: 'Open the gift again to see the photos.' });
      const photo = Number.isInteger(input.index) ? extras.photos?.[input.index] : null;
      try {
        const raw = photo && (await load('photos', photo.id));
        if (!raw) return reply(404, { error: 'That photo is missing.' });
        return new Response(unsealPhoto(secret, photo.id, raw), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } });
      } catch (e) {
        console.error('Photo could not be read', e);
        return reply(502, { error: 'That photo could not be loaded.' });
      }
    }
    default:
      return reply(400, { error: 'Unknown action.' });
  }
}

import { LIMITS, checkCode, checkPass, currentCode, isId, isOwner, makePass, newId, seal, unseal, unsealPhoto } from '../lib/gift.js';
import { parseSong, songLink } from '../lib/song.js';
import { load, remove, save } from '../lib/store.js';

const reply = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

// Optional parts of a gift. Returns an error message as a string when something is wrong.
function readExtras({ photos = [], notes = [], song = '' }) {
  if (!Array.isArray(photos) || photos.length > 10) return 'You can add up to 10 photos.';
  if (photos.some((p) => !/^[\w-]{22}$/.test(p?.id))) return 'A photo did not upload properly. Add it again.';
  if (!Array.isArray(notes) || notes.length > 6) return 'You can add up to 6 flower notes.';
  const extras = {};
  if (photos.length) extras.photos = photos.map((p) => ({ id: p.id, caption: clean(p.caption, 200) }));
  const kept = notes.map((n) => clean(n, 5000)).filter(Boolean);
  if (kept.length) extras.notes = kept;
  if (clean(song, 500)) {
    extras.song = parseSong(clean(song, 500));
    if (!extras.song) return 'The song must be a YouTube or Spotify link.';
  }
  return extras;
}

// Reads everything the sender typed. Returns an error message as a string when something is wrong.
function readGift(input) {
  const gift = {};
  for (const [field, max] of Object.entries(LIMITS)) {
    const value = typeof input[field] === 'string' ? input[field].trim() : '';
    if (!value || value.length > max) return `The ${field} field must be 1 to ${max} characters.`;
    gift[field] = value;
  }
  gift.extras = readExtras(input);
  return typeof gift.extras === 'string' ? gift.extras : gift;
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
    const gift = readGift(input);
    if (typeof gift === 'string') return reply(400, { error: gift });
    const now = Date.now();
    const made = seal(secret, gift, now);
    let link = newId();
    try {
      await save('gifts', link, Buffer.from(made.gift));
    } catch (e) {
      console.error('Gift could not be stored', e);
      // A short gift can still travel inside the link. A long one would make a link that chat apps cut off.
      if (made.gift.length > 4000) return reply(502, { error: 'Your gift could not be saved. Try again in a moment.' });
      link = made.gift;
    }
    return reply(200, { gift: link, owner: made.owner, ...currentCode(secret, made.gift, now, now) });
  }

  // Codes and the sender's key come from the first version (root), so an edit does not change them.
  let token = typeof input.gift === 'string' && input.gift.length < 12000 ? input.gift : '';
  const id = isId(token) ? token : null;
  if (id) {
    try {
      token = String((await load('gifts', id)) ?? '');
    } catch (e) {
      console.error('Gift could not be read', e);
      return reply(502, { error: 'The gift could not be loaded. Try again in a moment.' });
    }
  }
  let root;
  [token, root = token] = token.split('\n');
  const found = unseal(secret, token);
  if (!found) return reply(404, { error: 'This gift link is incomplete or damaged. Ask for the link again.' });
  const { to, from, message, created, extras } = found;

  switch (input.action) {
    case 'names':
      return reply(200, { to, from });
    case 'code':
      if (!isOwner(secret, root, input.owner)) return reply(403, { error: 'Only the sender can see the code.' });
      return reply(200, currentCode(secret, root, created));
    case 'edit':
      if (!isOwner(secret, root, input.owner)) return reply(403, { error: 'Only the sender can edit this gift.' });
      return reply(200, { to, from, message, photos: extras.photos ?? [], notes: extras.notes ?? [], song: songLink(extras.song), pass: makePass(secret, root) });
    case 'update': {
      if (!isOwner(secret, root, input.owner)) return reply(403, { error: 'Only the sender can edit this gift.' });
      if (!id) return reply(400, { error: 'This older gift cannot be edited. Make a new one instead.' });
      const changed = readGift(input);
      if (typeof changed === 'string') return reply(400, { error: changed });
      try {
        await save('gifts', id, Buffer.from(`${seal(secret, changed, created).gift}\n${root}`));
      } catch (e) {
        console.error('Edit could not be saved', e);
        return reply(502, { error: 'Your changes could not be saved. Try again.' });
      }
      const kept = new Set((changed.extras.photos ?? []).map((p) => p.id));
      await Promise.all((extras.photos ?? []).filter((p) => !kept.has(p.id))
        .map((p) => remove('photos', p.id).catch((e) => console.error('Old photo was not deleted', e))));
      return reply(200, currentCode(secret, root, created));
    }
    case 'open':
      if (!checkCode(secret, root, created, input.code)) {
        return reply(403, { error: `That code is wrong or has changed. Ask ${from} for the latest one.` });
      }
      return reply(200, {
        to, from, message,
        photos: (extras.photos ?? []).map((p) => p.caption),
        notes: extras.notes ?? [],
        song: extras.song ?? null,
        pass: makePass(secret, root),
      });
    case 'photo': {
      if (!checkPass(secret, root, input.pass)) return reply(403, { error: 'Open the gift again to see the photos.' });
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

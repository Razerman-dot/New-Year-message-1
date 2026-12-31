import { LIMITS, checkCode, currentCode, isOwner, seal, unseal } from '../lib/gift.js';

const reply = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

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
    const now = Date.now();
    const made = seal(secret, gift, now);
    return reply(200, { ...made, ...currentCode(secret, made.gift, now, now) });
  }

  const found = typeof input.gift === 'string' && input.gift.length < 12000 ? unseal(secret, input.gift) : null;
  if (!found) return reply(404, { error: 'This gift link is incomplete or damaged. Ask for the link again.' });
  const { to, from, message, created } = found;

  switch (input.action) {
    case 'names':
      return reply(200, { to, from });
    case 'code':
      if (!isOwner(secret, input.gift, input.owner)) return reply(403, { error: 'Only the sender can see the code.' });
      return reply(200, currentCode(secret, input.gift, created));
    case 'open':
      if (!checkCode(secret, input.gift, created, input.code)) {
        return reply(403, { error: `That code is wrong or has changed. Ask ${from} for the latest one.` });
      }
      return reply(200, { to, from, message });
    default:
      return reply(400, { error: 'Unknown action.' });
  }
}

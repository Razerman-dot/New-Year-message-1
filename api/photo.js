import { randomBytes } from 'node:crypto';
import { sealPhoto } from '../lib/gift.js';
import { save, storeReady } from '../lib/store.js';

const MAX = 900_000;
const reply = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

// Receives one JPEG, already shrunk by the browser, and stores it encrypted.
export async function POST(request) {
  const secret = process.env.GIFT_SECRET;
  if (!secret || secret.length < 32 || !storeReady()) return reply(500, { error: 'Photos are not set up yet. Send the gift without them.' });
  if (Number(request.headers.get('content-length')) > MAX) return reply(413, { error: 'That photo is too large.' });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > MAX) return reply(413, { error: 'That photo is too large.' });
  if (bytes.length < 100 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return reply(400, { error: 'That file is not a photo.' });
  const id = randomBytes(16).toString('base64url');
  try {
    await save('photos', id, sealPhoto(secret, id, bytes));
  } catch (e) {
    console.error('Photo upload failed', e);
    return reply(502, { error: 'A photo could not be saved. Try again.' });
  }
  return reply(200, { id });
}

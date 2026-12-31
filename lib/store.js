// Storage for encrypted photos and gifts: Vercel Blob when deployed, a local folder during development.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { get, put } from '@vercel/blob';

const useBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const folder = new URL('../.data/', import.meta.url);
export const storeReady = () => useBlob() || !process.env.VERCEL;

export async function save(kind, id, bytes) {
  if (useBlob()) {
    await put(`${kind}/${id}`, bytes, { access: 'private', addRandomSuffix: false, contentType: 'application/octet-stream' });
  } else {
    await mkdir(new URL(`${kind}/`, folder), { recursive: true });
    await writeFile(new URL(`${kind}/${id}`, folder), bytes);
  }
}

export async function load(kind, id) {
  if (useBlob()) {
    const found = await get(`${kind}/${id}`, { access: 'private' });
    return found?.stream ? Buffer.from(await new Response(found.stream).arrayBuffer()) : null;
  }
  return readFile(new URL(`${kind}/${id}`, folder)).catch(() => null);
}

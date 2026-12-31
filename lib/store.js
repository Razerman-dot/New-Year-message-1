// Encrypted photo storage: Vercel Blob when deployed, a local folder during development.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { get, put } from '@vercel/blob';

const useBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const folder = new URL('../.data/', import.meta.url);
export const storeReady = () => useBlob() || !process.env.VERCEL;

export async function save(id, bytes) {
  if (useBlob()) {
    await put(`photos/${id}`, bytes, { access: 'private', addRandomSuffix: false, contentType: 'application/octet-stream' });
  } else {
    await mkdir(folder, { recursive: true });
    await writeFile(new URL(id, folder), bytes);
  }
}

export async function load(id) {
  if (useBlob()) {
    const found = await get(`photos/${id}`, { access: 'private' });
    return found?.stream ? Buffer.from(await new Response(found.stream).arrayBuffer()) : null;
  }
  return readFile(new URL(id, folder)).catch(() => null);
}

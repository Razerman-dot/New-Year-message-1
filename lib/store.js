// Storage for encrypted photos and gifts: Vercel Blob when deployed, a local folder during development.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { del, get, put } from '@vercel/blob';

const useBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const folder = new URL('../.data/', import.meta.url);
export const storeReady = () => useBlob() || !process.env.VERCEL;

export async function save(kind, id, bytes) {
  if (useBlob()) {
    await put(`${kind}/${id}`, bytes, { access: 'private', addRandomSuffix: false, allowOverwrite: kind === 'gifts', contentType: 'application/octet-stream' });
  } else {
    await mkdir(new URL(`${kind}/`, folder), { recursive: true });
    await writeFile(new URL(`${kind}/${id}`, folder), bytes);
  }
}

export async function load(kind, id) {
  if (useBlob()) {
    const found = await get(`${kind}/${id}`, { access: 'private', useCache: kind !== 'gifts' }); // gifts can be edited
    return found?.stream ? Buffer.from(await new Response(found.stream).arrayBuffer()) : null;
  }
  return readFile(new URL(`${kind}/${id}`, folder)).catch(() => null);
}

export async function remove(kind, id) {
  if (useBlob()) await del(`${kind}/${id}`);
  else await rm(new URL(`${kind}/${id}`, folder), { force: true });
}

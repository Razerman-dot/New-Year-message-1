// Local preview only. On Vercel the pages and api/ folder are served directly.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import * as gift from './api/gift.js';
import * as photo from './api/photo.js';

// Without GIFT_SECRET, links made here stop working when the server restarts.
process.env.GIFT_SECRET ||= randomBytes(32).toString('hex');
const apis = { '/api/gift': gift.POST, '/api/photo': photo.POST };
const pages = { '/': 'index.html', '/gift': 'gift.html', '/bouquet.webp': 'bouquet.webp' };
const port = process.env.PORT || 5180;

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (apis[pathname] && req.method === 'POST') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const out = await apis[pathname](new Request('http://localhost' + pathname, { method: 'POST', body: Buffer.concat(chunks) }));
    res.writeHead(out.status, Object.fromEntries(out.headers)).end(Buffer.from(await out.arrayBuffer()));
  } else if (pages[pathname]) {
    res.writeHead(200, { 'content-type': pathname.endsWith('.webp') ? 'image/webp' : 'text/html; charset=utf-8' }).end(await readFile(new URL(pages[pathname], import.meta.url)));
  } else {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));

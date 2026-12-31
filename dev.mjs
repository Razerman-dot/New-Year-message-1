// Local preview only. On Vercel the pages and api/ folder are served directly.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { POST } from './api/gift.js';

// Without GIFT_SECRET, links made here stop working when the server restarts.
process.env.GIFT_SECRET ||= randomBytes(32).toString('hex');
const pages = { '/': 'index.html', '/gift': 'gift.html' };
const port = process.env.PORT || 5180;

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/api/gift' && req.method === 'POST') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const out = await POST(new Request('http://localhost/api/gift', { method: 'POST', body: Buffer.concat(chunks) }));
    res.writeHead(out.status, Object.fromEntries(out.headers)).end(await out.text());
  } else if (pages[pathname]) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(await readFile(new URL(pages[pathname], import.meta.url)));
  } else {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));

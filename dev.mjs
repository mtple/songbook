// Local development server: serves public/ and runs the api/ functions the way Vercel does,
// with the same response headers as vercel.json.
// Usage: npm run dev   (or: node dev.mjs 8080)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2]) || 3000;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const rules = JSON.parse(await readFile(path.join(root, 'vercel.json'), 'utf8')).headers || [];
const headersFor = (pathname) =>
  Object.fromEntries(rules.filter((rule) => new RegExp(`^${rule.source}$`).test(pathname)).flatMap((rule) => rule.headers.map((h) => [h.key, h.value])));

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    try {
      if (url.pathname.startsWith('/api/')) {
        const name = url.pathname.slice(5).replace(/[^a-z]/g, '');
        const handler = (await import(`./api/${name}.js`))[req.method];
        if (!handler) return res.writeHead(405).end();
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = Buffer.concat(chunks);
        const response = await handler(new Request(url, { method: req.method, headers: req.headers, body: body.length ? body : undefined }));
        res.writeHead(response.status, Object.fromEntries(response.headers));
        return res.end(Buffer.from(await response.arrayBuffer()));
      }
      const file = path.join(root, 'public', path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
      const data = await readFile(file);
      res.writeHead(200, { ...headersFor(url.pathname), 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch (e) {
      res.writeHead(e.code === 'ENOENT' || e.code === 'EISDIR' ? 404 : 500).end(String(e.message));
    }
  })
  .listen(port, () => console.log(`Songbook is running at http://localhost:${port}`));

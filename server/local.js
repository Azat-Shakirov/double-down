'use strict';
// Local dev/test server: serves demo/ and the same /api/room handler with an in-memory store (or Redis if env vars are set).
// Usage: node server/local.js [port]
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { handle } = require('../src/room.js');
const { storeFromEnv, memoryStore } = require('../src/store.js');
const store = storeFromEnv() || memoryStore();
const root = path.join(__dirname, '..', 'demo');
const TYPES = { '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

function createServer(opts) {
  const st = (opts && opts.store) || store;
  return http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/api/room') {
      if (req.method !== 'POST') { res.statusCode = 405; return res.end('{}'); }
      let data = ''; req.on('data', (c) => { data += c; if (data.length > 4096) req.destroy(); });
      req.on('end', async () => {
        let body = null; try { body = JSON.parse(data); } catch (e) { /* bad json */ }
        const out = await handle(st, body, Date.now(), { ip: req.socket.remoteAddress });
        res.statusCode = out.status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(out.json));
      });
      return;
    }
    const file = path.normalize(path.join(root, url === '/' ? 'index.html' : url));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream'); fs.createReadStream(file).pipe(res);
  });
}
module.exports = { createServer };
if (require.main === module) {
  const port = +process.argv[2] || 3000;
  createServer().listen(port, () => console.log('Double Down on http://localhost:' + port + ' (store: ' + store.kind + ')'));
}

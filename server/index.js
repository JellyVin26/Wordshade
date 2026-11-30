'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { handle, store } = require('./handler.js');

const PORT = Number(process.env.PORT || 3000);
const staticDir = path.join(__dirname, '..', 'public');
const FILES = {
 'index.html': 'text/html; charset=utf-8',
 'style.css': 'text/css; charset=utf-8',
 'app.js': 'application/javascript; charset=utf-8',
};

function send(res, status, data) {
 res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
 res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
 const url = new URL(req.url, `http://localhost:${PORT}`);
 if (url.pathname === '/api') {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  let raw = '';
  req.on('data', chunk => { raw += chunk; if (raw.length > 10000) req.destroy(); });
  req.on('end', async () => {
   let body;
   try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'Invalid request.' }); }
   try { send(res, 200, await handle(body)); } catch (e) {
    // `suggestions` is a private hint for a misspelt clue; other errors carry only a message.
    const out = { error: e.message };
    if (Array.isArray(e.suggestions) && e.suggestions.length) out.suggestions = e.suggestions;
    send(res, 400, out);
   }
  });
  return;
 }
 const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
 if (!Object.hasOwn(FILES, rel)) { res.writeHead(404); return res.end('Not found'); }
 const file = path.join(staticDir, rel);
 if (!fs.existsSync(file)) { res.writeHead(503); return res.end('Interface not built yet.'); }
 res.writeHead(200, { 'content-type': FILES[rel], 'cache-control': 'no-cache' });
 fs.createReadStream(file).pipe(res);
});

setInterval(() => store.dropIdle(30 * 60 * 1000), 60000).unref();
server.listen(PORT, process.env.HOST || '127.0.0.1', () => console.log(`Wordshade listening on http://localhost:${PORT}`));

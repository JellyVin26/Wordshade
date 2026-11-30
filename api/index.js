'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { handle } = require('../server/handler.js');

const FILES = {
 '/': ['index.html', 'text/html; charset=utf-8'],
 '/index.html': ['index.html', 'text/html; charset=utf-8'],
 '/style.css': ['style.css', 'text/css; charset=utf-8'],
 '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
};

module.exports = async (req, res) => {
 if (req.url === '/api' || req.url.startsWith('/api?')) {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') {
   res.statusCode = 405;
   res.setHeader('content-type', 'application/json; charset=utf-8');
   return res.end(JSON.stringify({ error: 'Use POST.' }));
  }
  let raw = '';
  for await (const chunk of req) {
   raw += chunk;
   if (raw.length > 10000) {
    res.statusCode = 413;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ error: 'Request too large.' }));
   }
  }
  let body;
  try { body = JSON.parse(raw); } catch {
   res.statusCode = 400;
   res.setHeader('content-type', 'application/json; charset=utf-8');
   return res.end(JSON.stringify({ error: 'Invalid request.' }));
  }
  try {
   const data = await handle(body);
   res.statusCode = 200;
   res.setHeader('content-type', 'application/json; charset=utf-8');
   res.end(JSON.stringify(data));
  } catch (e) {
   const out = { error: e.message };
   if (Array.isArray(e.suggestions) && e.suggestions.length) out.suggestions = e.suggestions;
   res.statusCode = 400;
   res.setHeader('content-type', 'application/json; charset=utf-8');
   res.end(JSON.stringify(out));
  }
  return;
 }
 const rel = req.url.split('?')[0];
 const file = FILES[rel];
 if (!file) { res.statusCode = 404; return res.end('Not found'); }
 const full = path.join(__dirname, '..', 'public', file[0]);
 if (!fs.existsSync(full)) { res.statusCode = 503; return res.end('Interface not built yet.'); }
 res.statusCode = 200;
 res.setHeader('content-type', file[1]);
 res.setHeader('cache-control', 'no-cache');
 fs.createReadStream(full).pipe(res);
};

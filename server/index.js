const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const G = require('./game.js');

const PORT = Number(process.env.PORT || 3000);
const rooms = new Map();
const GRACE = 2 * 60 * 1000;
const IDLE = 30 * 60 * 1000;
const staticDir = path.join(__dirname, '..', 'public');

function required(ok, message) { if (!ok) throw new Error(message); }
function newToken() { return crypto.randomBytes(24).toString('hex'); }
function newCode() { let c; do { c = String(crypto.randomInt(100000, 1000000)); } while (rooms.has(c)); return c; }
function cleanName(v, fallback) { const s = typeof v === 'string' ? v.trim().slice(0, 24) : ''; return s || fallback; }
function online(seat) { return Boolean(seat.last) && Date.now() - seat.last < GRACE; }

// In pass-and-play the device belongs to whoever must act next.
function actor(r, seatIndex) {
 if (r.mode !== 'pass' || !r.game) return seatIndex;
 if (['select', 'clue'].includes(r.game.phase)) return r.game.giver;
 if (r.game.phase === 'guess') return 1 - r.game.giver;
 return seatIndex;
}

function snapshot(r, seatIndex) {
 const who = actor(r, seatIndex);
 const live = r.game && r.game.phase !== 'final';
 const paused = r.mode === 'online' && live && r.seats.some((s, i) => i !== seatIndex && !online(s));
 return {
  code: r.code, rev: r.rev, you: who, mode: r.mode, names: [...r.names],
  game: r.game ? G.view(r.game, who) : null,
  notice: r.notice || '', paused, ready:r.seats.every(online), host: seatIndex === 0,
  invite: `/?room=${r.code}`,
 };
}

function setNotice(r, text) { r.notice = text; r.noticeUntil = Date.now() + 5000; }

const NOTICES = {
 select: 'Secret chosen. Type your first clue.',
 clue: 'Clue accepted and published.',
 fallback: 'Game clue published.',
 guess: 'Answer submitted.',
 skip: 'Clue revealed.',
 next: 'Next round.',
 rematch: 'Rematch agreed.',
};

function expire(r) {
 if (r.mode !== 'online') return;
 for (let i=1;i>=0;i--) {
  const seat=r.seats[i];
  if (!seat.token || Date.now()-seat.last < GRACE) continue;
  if (r.game) setNotice(r,'The other player did not return. Match ended.');
  r.game=null; r.seats[i]={token:null,last:0}; r.names[i]=''; r.rev++;
 }
 if (!r.seats[0].token && r.seats[1].token) {
  r.seats.reverse(); r.names.reverse();
 }
}
function state(r,i) {
 if (r.noticeUntil && Date.now() > r.noticeUntil) { r.notice = ''; r.noticeUntil = 0; }
 return snapshot(r,i);
}

function handle(body) {
 required(body && typeof body==='object' && !Array.isArray(body), 'Invalid request.');
 const type = body.type;
 if (type === 'create') {
  const mode = ['online', 'pass', 'solo'].includes(body.mode) ? body.mode : 'online';
  const id = newCode();
  const r = {
   code: id, mode, names: [cleanName(body.name, 'Host'), mode === 'online' ? '' : cleanName(body.other, 'Player 2')],
   seats: [{ token: newToken(), last: Date.now() }, { token: null, last: 0 }],
   game: mode === 'solo' ? G.match('solo') : mode === 'pass' ? G.match('pass') : null,
   rev: 1, last: Date.now(), notice: '', noticeUntil: 0, graceAt: 0,
  };
  rooms.set(id, r);
  return { code: id, token: r.seats[0].token };
 }
 if (type === 'join') {
  const r = rooms.get(String(body.code || '').trim());
  required(r, 'Room not found. Check the code and try again.');
  required(r.mode === 'online', 'That room is not open for online play.');
  expire(r);
  required(!r.seats[1].token, 'That room is full.');
  r.names[1] = cleanName(body.name, 'Guest');
  r.seats[1] = { token: newToken(), last: Date.now() };
  r.rev++; r.last=Date.now();
  return { code: r.code, token: r.seats[1].token };
 }

 const r = rooms.get(String(body.code || '').trim());
 required(r, 'That room has expired. Create a new one.');
 expire(r);
 const seat = r.seats.findIndex(s => s.token && s.token === body.token);
 required(seat >= 0, 'Session expired. Rejoin the room.');
 r.seats[seat].last = Date.now();
 r.last = Date.now();

 if (type === 'state') return state(r, seat);
 if (type === 'leave') {
  if (r.mode === 'online' && r.seats[1-seat].token) {
   r.seats[seat]={token:null,last:0}; r.names[seat]=''; r.game=null; r.rev++;
   if (seat===0) { r.seats.reverse(); r.names.reverse(); }
   setNotice(r,'The other player left the room.');
  } else rooms.delete(r.code);
  return { left: true };
 }
 if (type === 'start') {
  required(r.mode === 'online', 'Only online rooms need a start.');
  required(!r.game, 'The match already started.');
  required(seat===0 && online(r.seats[1]), 'The host can start when both players are here.');
  required(body.rev === r.rev, 'The room changed. Try again.');
  r.game = G.match('online'); r.rev++;
  setNotice(r, 'Match started.');
  return state(r, seat);
 }

 const who = actor(r, seat);
 required(r.game, 'No match in progress.');
 required(body.rev === r.rev, 'The match moved on. Refresh before acting.');
 required(r.mode !== 'online' || online(r.seats[1 - seat]), 'Waiting for the other player to reconnect.');
 G.action(r.game, who, type, body.value);
 r.rev++;
 r.last = Date.now();
 setNotice(r, type==='rematch' && r.game.phase==='final' ? 'Waiting for the other player.' : NOTICES[type] || '');
 return state(r, seat);
}

function send(res, status, data) {
 res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
 res.end(JSON.stringify(data));
}

const FILES = { 'index.html': 'text/html; charset=utf-8', 'style.css': 'text/css; charset=utf-8', 'app.js': 'application/javascript; charset=utf-8' };

const server = http.createServer((req, res) => {
 const url = new URL(req.url, `http://localhost:${PORT}`);
 if (url.pathname === '/api') {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  let raw = '';
  req.on('data', chunk => { raw += chunk; if (raw.length > 10000) req.destroy(); });
  req.on('end', () => {
   let body;
   try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'Invalid request.' }); }
   try { send(res, 200, handle(body)); } catch (e) {
    // `suggestions` is a private hint for a misspelt clue; other errors carry only a message.
    const out = { error: e.message };
    if (Array.isArray(e.suggestions) && e.suggestions.length) out.suggestions = e.suggestions;
    send(res, 400, out);
   }
  });
  return;
 }
 const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
 if (!Object.hasOwn(FILES,rel)) { res.writeHead(404); return res.end('Not found'); }
 const file = path.join(staticDir, rel);
 if (!fs.existsSync(file)) { res.writeHead(503); return res.end('Interface not built yet.'); }
 res.writeHead(200, { 'content-type': FILES[rel], 'cache-control': 'no-cache' });
 fs.createReadStream(file).pipe(res);
});

setInterval(() => {
 const now = Date.now();
 for (const [id, r] of rooms) if (now - r.last > IDLE) rooms.delete(id);
}, 60000).unref();

server.listen(PORT, process.env.HOST || '127.0.0.1', () => console.log(`Wordshade listening on http://localhost:${PORT}`));

'use strict';
// Shared request handler for local Node and Ververless. No HTTP-specific code here.
const crypto = require('node:crypto');
const G = require('./game.js');
const { memoryStore, redisStore } = require('./store.js');

const GRACE = 2 * 60 * 1000;
const store = process.env.UPSTASH_REDIS_REST_URL ? redisStore() : memoryStore();

function required(ok, message) { if (!ok) throw new Error(message); }
function newToken() { return crypto.randomBytes(24).toString('hex'); }
function cleanName(v, fallback) { const s = typeof v === 'string' ? v.trim().slice(0, 24) : ''; return s || fallback; }
function online(seat) { return Boolean(seat.last) && Date.now() - seat.last < GRACE; }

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
  notice: r.notice || '', paused, ready: r.seats.every(online), host: seatIndex === 0,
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
 for (let i = 1; i >= 0; i--) {
  const seat = r.seats[i];
  if (!seat.token || Date.now() - seat.last < GRACE) continue;
  if (r.game) setNotice(r, 'The other player did not return. Match ended.');
  r.game = null; r.seats[i] = { token: null, last: 0 }; r.names[i] = ''; r.rev++;
 }
 if (!r.seats[0].token && r.seats[1].token) { r.seats.reverse(); r.names.reverse(); }
}

function state(r, i) {
 if (r.noticeUntil && Date.now() > r.noticeUntil) { r.notice = ''; r.noticeUntil = 0; }
 return snapshot(r, i);
}

async function handle(body) {
 required(body && typeof body === 'object' && !Array.isArray(body), 'Invalid request.');
 const type = body.type;
 if (type === 'create') {
  const mode = ['online', 'pass', 'solo'].includes(body.mode) ? body.mode : 'online';
  const id = await store.newCode();
  const r = {
   code: id, mode,
   names: [cleanName(body.name, 'Host'), mode === 'online' ? '' : cleanName(body.other, 'Player 2')],
   seats: [{ token: newToken(), last: Date.now() }, { token: null, last: 0 }],
   game: mode === 'solo' ? G.match('solo') : mode === 'pass' ? G.match('pass') : null,
   rev: 1, last: Date.now(), notice: '', noticeUntil: 0,
  };
  await store.set(id, r);
  return { code: id, token: r.seats[0].token };
 }
 if (type === 'join') {
  const code = String(body.code || '').trim();
  const r = await store.get(code);
  required(r, 'Room not found. Check the code and try again.');
  required(r.mode === 'online', 'That room is not open for online play.');
  expire(r);
  required(!r.seats[1].token, 'That room is full.');
  r.names[1] = cleanName(body.name, 'Guest');
  r.seats[1] = { token: newToken(), last: Date.now() };
  r.rev++; r.last = Date.now();
  await store.set(code, r);
  return { code: r.code, token: r.seats[1].token };
 }

 const code = String(body.code || '').trim();
 const r = await store.get(code);
 required(r, 'That room has expired. Create a new one.');
 const readRev = r.rev;
 const save = async () => required(await store.swap(code, r, readRev), 'The match moved on. Refresh before acting.');
 const live = r.seats.filter(s => s.token);
 const seenAt = await store.seen(live.map(s => s.token));
 live.forEach((s, i) => { s.last = Math.max(s.last, seenAt[i]); });
 expire(r);
 const seat = r.seats.findIndex(s => s.token && s.token === body.token);
 required(seat >= 0, 'Session expired. Rejoin the room.');
 const quiet = Date.now() - r.seats[seat].last > 15000;
 r.seats[seat].last = Date.now();
 r.last = Date.now();

 if (type === 'state') {
  // Polls never write the room (a stale copy would overwrite the other player's move).
  // Liveness goes to a separate key, at most every 15s to stay inside Redis free-tier limits.
  if (quiet) await store.touch(body.token);
  return state(r, seat);
 }
 if (type === 'leave') {
  if (r.mode === 'online' && r.seats[1 - seat].token) {
   r.seats[seat] = { token: null, last: 0 }; r.names[seat] = ''; r.game = null; r.rev++;
   if (seat === 0) { r.seats.reverse(); r.names.reverse(); }
   setNotice(r, 'The other player left the room.');
   await save();
   } else await store.del(code);
  return { left: true };
 }
 if (type === 'start') {
  required(r.mode === 'online', 'Only online rooms need a start.');
  required(!r.game, 'The match already started.');
  required(seat === 0 && online(r.seats[1]), 'The host can start when both players are here.');
  required(body.rev === r.rev, 'The room changed. Try again.');
  r.game = G.match('online'); r.rev++;
  setNotice(r, 'Match started.');
  await save();
  return state(r, seat);
 }

 const who = actor(r, seat);
 required(r.game, 'No match in progress.');
 required(body.rev === r.rev, 'The match moved on. Refresh before acting.');
 required(r.mode !== 'online' || online(r.seats[1 - seat]), 'Waiting for the other player to reconnect.');
 G.action(r.game, who, type, body.value);
 r.rev++;
 r.last = Date.now();
 setNotice(r, type === 'rematch' && r.game.phase === 'final' ? 'Waiting for the other player.' : NOTICES[type] || '');
 await save();
 return state(r, seat);
}

module.exports = { handle, store };

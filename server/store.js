'use strict';
// Room persistence. Local development uses memory; Vercel uses Upstash REST.
// Rooms are plain JSON, so no client library is needed.
const crypto = require('node:crypto');

function memoryStore() {
  const rooms = new Map();
  const seenAt = new Map();
  return {
    async seen(tokens) { return tokens.map(t => seenAt.get(t) || 0); },
    async touch(token) { seenAt.set(token, Date.now()); },
    // Clone like Redis would, so callers never mutate the stored copy in place.
    async get(code) { return rooms.has(code) ? structuredClone(rooms.get(code)) : null; },
    async set(code, room) { rooms.set(code, structuredClone(room)); },
    async swap(code, room, rev) {
      if ((rooms.get(code) || {}).rev !== rev) return false;
      rooms.set(code, structuredClone(room)); return true;
    },
    async del(code) { rooms.delete(code); },
    async has(code) { return rooms.has(code); },
    async newCode() {
      let c;
      do { c = String(crypto.randomInt(100000, 1000000)); } while (rooms.has(c));
      return c;
    },
    async all() { return [...rooms.values()]; },
    async dropIdle(maxAge) {
      const now = Date.now();
      for (const [id, r] of rooms) if (now - r.last > maxAge) rooms.delete(id);
    },
  };
}

function redisStore() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Room storage is not configured.');
  const base = url.replace(/\/$/, '');
  const prefix = 'wordshade:room:';

  async function cmd(...args) {
    const res = await fetch(base + '/', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error('Room storage returned HTTP ' + res.status);
    const out = await res.json();
    if (out.error) throw new Error(out.error);
    return out.result;
  }

  return {
    // Liveness lives in per-token keys so polls never rewrite (and clobber) the room record.
    async seen(tokens) {
      if (!tokens.length) return [];
      return (await cmd('MGET', ...tokens.map(t => 'wordshade:seen:' + t))).map(v => Number(v) || 0);
    },
    async touch(token) { await cmd('SET', 'wordshade:seen:' + token, String(Date.now()), 'EX', 1800); },
    async get(code) {
      const raw = await cmd('GET', prefix + code);
      return raw ? JSON.parse(raw) : null;
    },
    async set(code, room) {
      // 30-minute expiry; every action refreshes it.
      await cmd('SET', prefix + code, JSON.stringify(room), 'EX', 1800);
    },
    // Compare-and-set: write only if the stored room is still at `rev` (two players acting at once).
    async swap(code, room, rev) {
      const lua = "local c=redis.call('GET',KEYS[1]) if not c or cjson.decode(c).rev~=tonumber(ARGV[2]) then return 0 end redis.call('SET',KEYS[1],ARGV[1],'EX',1800) return 1";
      return (await cmd('EVAL', lua, '1', prefix + code, JSON.stringify(room), String(rev))) === 1;
    },
    async del(code) { await cmd('DEL', prefix + code); },
    async has(code) { return Boolean(await cmd('EXISTS', prefix + code)); },
    async newCode() {
      for (let i = 0; i < 20; i++) {
        const c = String(crypto.randomInt(100000, 1000000));
        if (!await this.has(c)) return c;
      }
      throw new Error('Could not allocate a room code.');
    },
    async dropIdle() {}, // Redis expiry handles this.
  };
}

module.exports = { memoryStore, redisStore };

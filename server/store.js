'use strict';
// Room persistence. Local development uses memory; Vercel uses Upstash REST.
// Rooms are plain JSON, so no client library is needed.
const crypto = require('node:crypto');

function memoryStore() {
  const rooms = new Map();
  return {
    async get(code) { return rooms.get(code) || null; },
    async set(code, room) { rooms.set(code, room); },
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
    async get(code) {
      const raw = await cmd('GET', prefix + code);
      return raw ? JSON.parse(raw) : null;
    },
    async set(code, room) {
      // 30-minute expiry; every action refreshes it.
      await cmd('SET', prefix + code, JSON.stringify(room), 'EX', 1800);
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

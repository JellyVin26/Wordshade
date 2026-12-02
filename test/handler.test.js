'use strict';
// A stale copy of a room must never overwrite a newer one (two serverless instances racing).
const test = require('node:test');
const assert = require('node:assert');
const { handle } = require('../server/handler.js');

test('polls never write the room and stale actions are rejected', async () => {
 const host = await handle({ type: 'create', mode: 'pass', name: 'A', other: 'B' });
 const s = await handle({ type: 'state', ...host });
 const moved = await handle({ type: 'select', ...host, rev: s.rev, value: s.game.options[0] });
 assert.equal(moved.rev, s.rev + 1);
 await assert.rejects(handle({ type: 'select', ...host, rev: s.rev, value: s.game.options[1] }), /moved on/);
 const after = await handle({ type: 'state', ...host });
 assert.equal(after.rev, moved.rev);
 assert.equal(after.game.phase, 'clue');
});

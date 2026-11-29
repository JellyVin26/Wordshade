const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const X = require('../tools/export-signals.js');

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'wordshade-pack-')); }

function writeSources(dir) {
  const swow = [
    'cue\tresponse\tR123\tN\tR123.Strength',
    'piano\tmusic\t120\t300\t0.4',
    'piano\tabsentword\t100\t300\t0.2',
  ].join('\n') + '\n';
  const vec = [
    '3 2',
    'piano 1 0',
    'music 0 1',
    'unused 1 1',
  ].join('\n') + '\n';
  const s = path.join(dir, 'strength.csv');
  const v = path.join(dir, 'vectors.vec');
  fs.writeFileSync(s, swow);
  fs.writeFileSync(v, vec);
  return { swow: s, vectors: v };
}

test('edges use word IDs, not vector rows, when a word has no vector', async () => {
  const dir = tmpdir();
  const src = writeSources(dir);
  const out = path.join(dir, 'pack');
  await X.exportPack({ ...src, out, words: ['piano', 'music', 'absentword', 'zzlast'] });
  const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));

  // Sorted words: absentword(0), music(1), piano(2), zzlast(3).
  // Vector rows: absentword=-1, music=0, piano=1, zzlast=-1.
  assert.deepEqual(index.words, ['absentword', 'music', 'piano', 'zzlast']);
  assert.deepEqual(index.vectorRow, [-1, 0, 1, -1]);

  const pianoEdges = index.edges[2]; // word ID 2 = piano
  assert.equal(pianoEdges.length, 4); // two edges, two numbers each
  // Sorted by target word: absentword(0) before music(1).
  assert.equal(pianoEdges[0], 0, 'piano->absentword points to word ID 0');
  assert.equal(pianoEdges[1], 0.2);
  assert.equal(pianoEdges[2], 1, 'piano->music points to word ID 1');
  assert.equal(pianoEdges[3], 0.4);
});

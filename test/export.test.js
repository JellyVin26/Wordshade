const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const X = require('../tools/export-signals.js');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wordshade-pack-'));
}

// SWOW strength rows: cue, response, R123, N, R123.Strength
const swow = [
  'cue\tresponse\tR123\tN\tR123.Strength',
  'piano\tmusic\t120\t300\t0.4',
  'music\tpiano\t90\t300\t0.3',
  'piano\tinstrument\t60\t300\t0.2',
  'apple\tfruit\t100\t300\t0.333333333333333',
].join('\n') + '\n';

// fastText text format: first line `<count> <dim>`, then `word v1 v2 ...`
const vec = [
  '5 3',
  'piano 0.6 0.8 0.0',
  'music 0.6 0.8 0.0',
  'instrument 0.8 0.6 0.0',
  'apple -0.6 -0.8 0.0',
  'fruit 0.0 0.0 1.0',
].join('\n') + '\n';

function writeSources(dir) {
  const s = path.join(dir, 'strength.csv');
  const v = path.join(dir, 'vectors.vec');
  fs.writeFileSync(s, swow);
  fs.writeFileSync(v, vec);
  return { swow: s, vectors: v };
}

test('exports a versioned pack with normalised vectors and directional strengths', async () => {
  const dir = tmpdir();
  const src = writeSources(dir);
  const out = path.join(dir, 'pack');
  const manifest = await X.exportPack({ ...src, out, words: ['piano', 'music', 'instrument', 'apple', 'fruit'] });

  assert.equal(manifest.schema, 'wordshade-lexical-pack/1');
  assert.equal(manifest.version, 'v2.0.0');
  assert.equal(manifest.dimension, 3);
  assert.equal(manifest.wordCount, 5);
  assert.equal(manifest.sources.swow.sha256.length, 64);
  assert.equal(manifest.sources.fasttext.dimension, 3);
  assert.deepEqual(manifest.knots.association, [[0, 0], [0.01, 20], [0.05, 50], [0.15, 75], [0.30, 95], [1, 100]]);

  const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
  assert.deepEqual(index.words, ['apple', 'fruit', 'instrument', 'music', 'piano']);
  assert.equal(index.words.length, index.vectorRow.length);

  // directional: cue=piano -> response=music exists; the reverse edge is separate
  const piano = index.words.indexOf('piano');
  const music = index.words.indexOf('music');
  const pianoEdges = index.edges[piano];
  assert.equal(pianoEdges.length % 2, 0);
  const musicAt = pianoEdges.indexOf(music);
  assert.ok(musicAt >= 0, 'piano->music edge present');
  assert.equal(pianoEdges[musicAt + 1], 0.4);
});

test('vector rows are unit length float32 little-endian', async () => {
  const dir = tmpdir();
  const src = writeSources(dir);
  const out = path.join(dir, 'pack');
  const manifest = await X.exportPack({ ...src, out, words: ['piano', 'music'] });
  const buf = fs.readFileSync(path.join(out, 'vectors.f32le'));
  assert.equal(buf.length, manifest.wordCount * manifest.dimension * 4);
  for (let r = 0; r < manifest.wordCount; r++) {
    let sum = 0;
    for (let d = 0; d < manifest.dimension; d++) {
      const v = buf.readFloatLE((r * manifest.dimension + d) * 4);
      sum += v * v;
    }
    assert.ok(Math.abs(Math.sqrt(sum) - 1) < 1e-5, `row ${r} unit length`);
  }
});

test('repeat export is byte identical', async () => {
  const dir = tmpdir();
  const src = writeSources(dir);
  const a = path.join(dir, 'a');
  const b = path.join(dir, 'b');
  await X.exportPack({ ...src, out: a, words: ['piano', 'music', 'instrument'] });
  await X.exportPack({ ...src, out: b, words: ['piano', 'music', 'instrument'] });
  for (const f of ['index.json', 'vectors.f32le']) {
    assert.deepEqual(fs.readFileSync(path.join(a, f)), fs.readFileSync(path.join(b, f)), f);
  }
});

test('words with no vector get row -1 and no invented data', async () => {
  const dir = tmpdir();
  const src = writeSources(dir);
  const out = path.join(dir, 'pack');
  const manifest = await X.exportPack({ ...src, out, words: ['piano', 'absentword'] });
  const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
  assert.equal(index.vectorRow[index.words.indexOf('absentword')], -1);
  assert.equal(manifest.vectorCount, 1);
  assert.equal(manifest.wordCount, 2);
});

test('rejects a malformed SWOW header instead of guessing columns', async () => {
  const dir = tmpdir();
  const src = writeSources(dir);
  fs.writeFileSync(src.swow, 'cue,response,strength\npiano,music,0.4\n');
  await assert.rejects(() => X.exportPack({ ...src, out: path.join(dir, 'pack'), words: ['piano', 'music'] }), /header/i);
});

test('rejects a vector dimension mismatch against the manifest', async () => {
  const dir = tmpdir();
  const src = writeSources(dir);
  fs.writeFileSync(src.vectors, '2 4\npiano 1 0 0 0\nmusic 1 0 0 0\n');
  await assert.rejects(() => X.exportPack({ ...src, out: path.join(dir, 'pack'), words: ['piano', 'music'], dimension: 3 }), /dimension/i);
});

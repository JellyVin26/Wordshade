'use strict';
// Offline exporter: SWOW-EN18 association strengths + fastText text vectors
// -> a compact, versioned, byte-identical pack that the server reads at startup.
// Keep the sources and generated pack local; neither ships with this repository.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');

const SCHEMA = 'wordshade-lexical-pack/1';
const VERSION = 'v2.0.0';
const KNOTS = [[0, 0], [0.01, 20], [0.05, 50], [0.15, 75], [0.30, 95], [1, 100]];
const SOURCES = {
  swow: {
    name: 'SWOW-EN18',
    url: 'https://smallworldofwords.org/en/project/research',
    file: 'strength.SWOW-EN.R123.20180827.csv',
    license: 'CC BY-NC-ND 3.0',
    citation: 'De Deyne, Navarro, Perfors, Brysbaert & Storms (2019), Behavior Research Methods 51, 987-1006',
  },
  fasttext: {
    name: 'fastText wiki-news-300d-1M',
    url: 'https://fasttext.cc/docs/en/english-vectors.html',
    file: 'wiki-news-300d-1M.vec',
    license: 'CC BY-SA 3.0',
  },
};
const SWOW_HEADER = ['cue', 'response', 'R123', 'N', 'R123.Strength'];

function sha256(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.allocUnsafe(1 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest('hex');
}

function unit(vec) {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const len = Math.sqrt(sum);
  if (!len) return null;
  return vec.map(v => v / len);
}

// Stream the .vec file once; keep only requested words. First line is `<count> <dim>`.
async function readVectors(file, wanted, dimension) {
  const rows = new Map();
  const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  let dim = 0;
  let first = true;
  for await (const line of rl) {
    if (!line) continue;
    if (first) {
      first = false;
      const parts = line.trim().split(/\s+/);
      dim = Number(parts[1]);
      if (!Number.isInteger(dim) || dim < 1) throw new Error('vector header is malformed: expected `<count> <dim>`');
      if (dimension && dim !== dimension) throw new Error(`vector dimension ${dim} does not match expected ${dimension}`);
      continue;
    }
    const sp = line.indexOf(' ');
    if (sp < 0) continue;
    const word = line.slice(0, sp);
    if (!wanted.has(word)) continue;
    const nums = line.slice(sp + 1).split(' ');
    if (nums.length !== dim) throw new Error(`vector for "${word}" has ${nums.length} values, expected ${dim}`);
    const vec = new Array(dim);
    for (let i = 0; i < dim; i++) {
      const v = Number(nums[i]);
      if (!Number.isFinite(v)) throw new Error(`vector for "${word}" has a non-finite value`);
      vec[i] = v;
    }
    const u = unit(vec);
    if (u) rows.set(word, u);
  }
  if (first) throw new Error('vector file is empty');
  return { dim, rows };
}

// Stream SWOW strengths; keep directed edges where both ends are retained words.
async function readEdges(file, wanted) {
  const edges = new Map(); // cue -> [responseIndex..., strength...]
  const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  let first = true;
  let count = 0;
  for await (const line of rl) {
    if (!line) continue;
    const cells = line.split('\t');
    if (first) {
      first = false;
      if (cells.length !== SWOW_HEADER.length || cells.some((c, i) => c.trim() !== SWOW_HEADER[i])) {
        throw new Error(`SWOW header is unexpected: ${cells.join(',')}`);
      }
      continue;
    }
    if (cells.length < 5) continue;
    const cue = cells[0].trim();
    const response = cells[1].trim();
    if (!wanted.has(cue) || !wanted.has(response)) continue;
    const strength = Number(cells[4]);
    if (!Number.isFinite(strength) || strength < 0 || strength > 1) continue;
    if (!edges.has(cue)) edges.set(cue, []);
    edges.get(cue).push([response, strength]);
    count++;
  }
  if (first) throw new Error('SWOW strength file is empty');
  return { edges, count };
}

async function exportPack({ swow, vectors, out, words, dimension }) {
  const list = [...new Set(words.map(w => String(w).trim().toLowerCase()).filter(Boolean))].sort();
  if (!list.length) throw new Error('no words requested');
  const wanted = new Set(list);

  const { dim, rows } = await readVectors(vectors, wanted, dimension);
  const { edges, count: edgeCount } = await readEdges(swow, wanted);

  fs.mkdirSync(out, { recursive: true });

  // Vectors: only rows that exist, contiguous float32 little-endian.
  const present = list.filter(w => rows.has(w));
  const vecBuf = Buffer.allocUnsafe(present.length * dim * 4);
  const rowOf = new Map();
  present.forEach((w, i) => {
    rowOf.set(w, i);
    const vec = rows.get(w);
    for (let d = 0; d < dim; d++) vecBuf.writeFloatLE(vec[d], (i * dim + d) * 4);
  });
  fs.writeFileSync(path.join(out, 'vectors.f32le'), vecBuf);

  // Edges: per cue, sorted alternating [responseRow, strength].
  const index = list.map(w => rowOf.has(w) ? rowOf.get(w) : -1);
  const wordId = new Map(list.map((word, id) => [word, id]));
  const edgeRows = list.map(cue => {
    const list2 = edges.get(cue);
    if (!list2) return [];
    return list2
      .filter(([r]) => wanted.has(r))
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .flatMap(([r, s]) => [wordId.get(r), s]);
  });

  const indexJson = {
    schema: SCHEMA,
    version: VERSION,
    words: list,
    vectorRow: index,
    edges: edgeRows,
  };
  const indexBuf = Buffer.from(JSON.stringify(indexJson), 'utf8');
  fs.writeFileSync(path.join(out, 'index.json'), indexBuf);

  const manifest = {
    schema: SCHEMA,
    version: VERSION,
    dimension: dim,
    wordCount: list.length,
    vectorCount: present.length,
    edgeCount,
    knots: { association: KNOTS, embedding: { floor: 0.1, span: 0.6 } },
    sources: {
      swow: { ...SOURCES.swow, sha256: sha256(swow), bytes: fs.statSync(swow).size },
      fasttext: { ...SOURCES.fasttext, sha256: sha256(vectors), bytes: fs.statSync(vectors).size, dimension: dim },
    },
    files: {
      'index.json': { bytes: indexBuf.length, sha256: crypto.createHash('sha256').update(indexBuf).digest('hex') },
      'vectors.f32le': { bytes: vecBuf.length, sha256: crypto.createHash('sha256').update(vecBuf).digest('hex') },
    },
  };
  fs.writeFileSync(path.join(out, 'manifest.json'), Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8'));
  return manifest;
}

module.exports = { exportPack, SCHEMA, VERSION, KNOTS };

if (require.main === module) {
  const [swow, vectors, out, wordsFile] = process.argv.slice(2);
  if (!swow || !vectors || !out || !wordsFile) {
    console.error('usage: node tools/export-signals.js <swow.csv> <vectors.vec> <outDir> <words.txt>');
    process.exit(2);
  }
  const words = fs.readFileSync(wordsFile, 'utf8').split('\n').map(w => w.trim()).filter(Boolean);
  exportPack({ swow, vectors, out, words })
    .then(m => console.log(`wrote ${m.wordCount} words, ${m.vectorCount} vectors, ${m.edgeCount} edges to ${out}`))
    .catch(e => { console.error(e.message); process.exit(1); });
}

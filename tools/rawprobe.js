const L = require('../server/lexical.js');
const M = require('../data/lexical/v2.0.0/manifest.json');

console.log('manifest knots', JSON.stringify(M.weights || M.association_knots || M, null, 1).slice(0, 600));

const pairs = [
  ['lava', 'volcano'], ['pianist', 'piano'], ['handlebars', 'bicycle'], ['music', 'piano'],
  ['eruption', 'volcano'], ['key', 'lock'], ['clock', 'time'], ['ocean', 'water'],
  ['wheels', 'bicycle'], ['smoke', 'volcano'], ['fire', 'volcano'], ['handle', 'bicycle'],
  ['rainbow', 'colour'], ['rainbow', 'color'], ['colour', 'rainbow'],
];
for (const [clue, answer] of pairs) {
  const a = L.association(clue, answer);
  const e = L.embedding(clue, answer);
  console.log(
    `${clue}->${answer}`.padEnd(20),
    'ascScore', String(a.score).padStart(3), 'raw', String(a.raw ?? a.strength ?? '-').padStart(7),
    a.reason.padEnd(16),
    'embScore', String(e.score).padStart(3), 'cos', String(e.cosine ?? '-').padStart(6),
    e.reason.padEnd(16),
    'isWord', L.isWord(answer)
  );
}

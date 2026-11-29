const L = require('../server/lexical.js');
const pairs = [
  ['lava', 'volcano', 'strong holdout'],
  ['pianist', 'piano', 'strong holdout'],
  ['handlebars', 'bicycle', 'strong holdout'],
  ['music', 'piano', 'strong holdout'],
  ['eruption', 'volcano', 'strong dev'],
  ['key', 'lock', 'strong dev'],
  ['music', 'piano', 'strong dev'],
  ['rainbow', 'colour', 'is-a but 0'],
  ['clock', 'time', 'is-a high'],
  ['ocean', 'water', 'is-a high'],
  ['wheels', 'bicycle', 'spelling variant 70'],
  ['handle', 'bicycle', 'part-of 8'],
  ['smoke', 'volcano', 'medium but 17'],
  ['fire', 'volcano', 'medium but 15'],
];
for (const [clue, answer, note] of pairs) {
  const s = L.scorePair(answer, clue);
  const a = L.association(clue, answer);
  const e = L.embedding(clue, answer);
  console.log(
    `${clue}->${answer}`.padEnd(22),
    'tot', String(s.score).padStart(3),
    'sem', String(s.components.semantic).padStart(3),
    'asc', String(s.components.association).padStart(3),
    'emb', String(s.components.embedding).padStart(3),
    '|', (a.reason || '').padEnd(16), (e.reason || '').padEnd(16), note
  );
}

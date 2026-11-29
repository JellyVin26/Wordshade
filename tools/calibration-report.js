// Report scorer band agreement against proposed editorial bands.
// Human_band column is intentionally ignored until raters fill it.
// Usage: node tools/calibration-report.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const L = require('../server/lexical.js');

const TSV = path.join(__dirname, '..', 'test', 'fixtures', 'clue-calibration.tsv');
const rows = fs.readFileSync(TSV, 'utf8').split('\n').slice(1)
  .filter(r => r.trim())
  .map(r => {
    const [clue, answer, split, proposed] = r.split('\t');
    return { clue, answer, split, proposed: Number(proposed) };
  });

const bandOf = score => score < 25 ? 0 : score < 40 ? 1 : score < 70 ? 2 : 3;
const grouped = new Map();
for (const row of rows) {
  const s = L.scorePair(row.answer, row.clue);
  const got = bandOf(s.score);
  if (!grouped.has(row.proposed)) grouped.set(row.proposed, []);
  grouped.get(row.proposed).push({ ...row, score: s.score, got, ok: got === row.proposed });
}

console.log('Scorer vs proposed bands (editorial hypotheses, NOT human ratings):\n');
for (const [proposed, items] of [...grouped].sort((a,b) => a[0]-b[0])) {
  const scores = items.map(i => i.score).sort((a,b) => a-b);
  const median = scores.length % 2
    ? scores[(scores.length-1)/2]
    : (scores[scores.length/2-1] + scores[scores.length/2]) / 2;
  console.log(`band ${proposed} (n=${items.length}): median ${median}, agreement ${items.filter(i=>i.ok).length}/${items.length}`);
  for (const i of items) {
    if (!i.ok) console.log(`  MISS ${i.clue} -> ${i.answer} [${i.split}] score ${i.score} (band ${i.got})`);
  }
}
console.log('\nFill human_band, then rerun. Release gate: holdout ordered medians, 0 unrelated holdout >=25, 3/4 strong holdout >=70.');

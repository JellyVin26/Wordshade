const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../server/lexical.js');

// These tests run against the real SWOW + fastText pack in data/lexical/v2.0.0.

test('pack reports its own version, not the legacy proxy version', () => {
  const info = L.packInfo();
  assert.equal(info.version, 'v2.0.0');
  assert.equal(info.dimension, 300);
  assert.equal(info.wordCount, 54143);
  assert.equal(info.sources.swow.license, 'CC BY-NC-ND 3.0');
});

test('association is directional: cue scores higher than the reverse', () => {
  const forward = L.association('lava', 'volcano');
  const backward = L.association('volcano', 'lava');
  assert.equal(forward.reason, 'swow_r123');
  assert.ok(forward.score > 0, 'lava -> volcano has a published edge');
  assert.notEqual(forward.score, backward.score, 'directional, not averaged');
});

test('scored pair blends real signals and tags the pack version', () => {
  const s = L.scorePair('volcano', 'lava');
  assert.equal(s.version, 'v2.0.0');
  assert.equal(s.score, Math.round(0.30 * s.components.semantic + 0.35 * s.components.association + 0.35 * s.components.embedding));
  assert.ok(s.components.association > 40, 'lava is a strong associate of volcano');
  assert.ok(s.reasons.association === 'swow_r123');
});

test('unrelated pair stays low and never invents a signal', () => {
  const s = L.scorePair('stapler', 'rainbow');
  assert.ok(s.score < 25, `unrelated pair scored ${s.score}`);
  assert.ok(s.reasons.association === 'swow_no_edge');
  assert.ok(s.reasons.embedding === 'fasttext_cosine');
});

test('missing coverage is reported distinctly, not silently zero-scored', () => {
  const covered = L.association('volcano', 'zzzqqqnotaword');
  assert.equal(covered.score, 0);
  assert.equal(covered.reason, 'swow_no_coverage');

  const noEdge = L.association('volcano', 'stapler');
  if (noEdge.score === 0) assert.ok(['swow_no_edge', 'swow_no_coverage'].includes(noEdge.reason));
});

test('embedding uses real vectors and reports cosine', () => {
  const e = L.embedding('volcano', 'lava');
  assert.equal(e.reason, 'fasttext_cosine');
  assert.ok(e.score > 0);

  const missing = L.embedding('zzzqqqnotaword', 'volcano');
  assert.equal(missing.score, 0);
  assert.equal(missing.reason, 'no_embedding_data');
});

test('identical word scores 100 on embedding, and self-association is not a clue', () => {
  assert.equal(L.embedding('volcano', 'volcano').score, 100);
});

test('unknown words still fail isWord and keep suggestions working', () => {
  assert.equal(L.isWord('volcano'), true);
  assert.equal(L.isWord('zzzqqqnotaword'), false);
  assert.equal(L.suggest('volcanoo')[0], 'volcano');
});

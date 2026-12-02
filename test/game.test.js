const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../server/game.js');
const L = require('../server/lexical.js');

test('recognised words, blocker forms, and blended score', () => {
 const s = L.scorePair('piano', 'instrument');
 assert.equal(L.isWord('piano'), true);
 assert.equal(L.isWord('zzzzqqqq'), false);
 assert.equal(s.score, Math.round(.30 * s.components.semantic + .35 * s.components.association + .35 * s.components.embedding));
 assert.equal(s.version, 'v2.0.0');
});

test('misspelt clue gets a private correction that never reveals the answer', () => {
 assert.equal(L.suggest('wheell')[0], 'wheel');
 const m = G.match('pass'); m.options = ['piano', 'rainbow', 'volcano'];
 G.action(m, m.giver, 'select', 'piano');
 assert.throws(
  () => G.action(m, m.giver, 'clue', 'wheell'),
  e => e.message === 'Enter a recognised English word.' && e.suggestions?.[0] === 'wheel'
 );
 const blocked = L.suggest('pianoo', 3, ['piano', 'pianos']);
 assert.ok(!blocked.includes('piano') && !blocked.includes('pianos'));
 assert.equal(m.clues.length, 0);
});

test('role, choice, and clue validation stay private', () => {
 const m = G.match('pass');
 const g = m.giver;
 assert.throws(() => G.action(m, 1 - g, 'select', m.options[0]), /not your turn/);
 assert.throws(() => G.action(m, g, 'select', 'notaword'), /offered words/);
 G.action(m, g, 'select', m.options[0]);
 assert.equal(G.view(m, 1 - g).secret, undefined);
 assert.equal(G.view(m, g).secret, m.answer);
 assert.throws(() => G.action(m, 1 - g, 'clue', 'music'), /not your turn/);
 assert.throws(() => G.action(m, g, 'clue', m.answer), /give away/);
 assert.throws(() => G.action(m, g, 'clue', 'two words'), /one English word/);
 assert.throws(() => G.action(m, g, 'clue', 'zzzzqqqq'), /recognised English word/);
 assert.equal(m.clues.length, 0);
});

test('a low-scoring clue is accepted but cannot unlock guessing', () => {
 const m = G.match('pass'); m.options = ['piano', 'rainbow', 'volcano'];
 G.action(m, m.giver, 'select', 'piano');
 G.action(m, m.giver, 'clue', 'apple');
 assert.equal(m.clues[0].score, L.scorePair('piano', 'apple').score);
 assert.ok(m.clues[0].score < 25);
 assert.throws(() => G.action(m, 1-m.giver, 'guess', 'piano'), /not your turn/);
 assert.throws(() => G.action(m, m.giver, 'clue', 'apple'), /already used/);
 assert.equal(m.turn, 1);
 assert.equal(m.clues.length, 1);
});

test('game clues below 95 keep guessing locked even past clue five', () => {
 const m = G.match('pass'); m.options = ['piano', 'rainbow', 'volcano'];
 G.action(m, m.giver, 'select', 'piano');
 for (let t = 0; t < 9; t++) {
  G.action(m, m.giver, 'fallback');
  assert.ok(m.clues[t].score < 95);
  assert.equal(m.phase, 'clue');
  assert.throws(() => G.action(m, 1 - m.giver, 'guess', 'piano'), /not your turn/);
 }
 G.action(m, m.giver, 'fallback');
 assert.equal(m.phase, 'guess');
 assert.equal(m.clues[9].score, 95);
 assert.equal(m.clues.length, 10);
 G.action(m, 1 - m.giver, 'guess', 'apple');
 assert.equal(m.result.award, 3);
 assert.equal(m.scores[m.giver], 3);
});

for (const final of ['carrot', 'pianist']) {
 test(`clue 20 ${final === 'pianist' ? 'can unlock guessing' : 'ends the round below 95'}`, () => {
  const m = G.match('online'); m.options = ['piano', 'rainbow', 'volcano'];
  G.action(m, m.giver, 'select', 'piano');
  for (const word of 'apple ocean chair dog book mountain river pencil shirt shoe banana cloud rain desk spoon bowl lemon beach tomato'.split(' ')) {
   G.action(m, m.giver, 'clue', word);
   assert.equal(m.phase, 'clue');
  }
  assert.equal(m.clues.length, 19);
  G.action(m, m.giver, 'clue', final);
  assert.equal(m.clues.length, 20);
  assert.throws(() => G.action(m, m.giver, 'clue', 'potato'), /not your turn/);
  if (final === 'pianist') {
   assert.equal(m.phase, 'guess');
   G.action(m, 1 - m.giver, 'guess', 'piano');
   assert.equal(m.result.award, 1);
  } else {
   assert.equal(m.phase, 'result');
   assert.throws(() => G.action(m, 1 - m.giver, 'guess', 'piano'), /not your turn/);
   assert.equal(m.result.award, 3);
  }
 });
}

for (const [answer, clue] of [['piano', 'pianoforte'], ['volcano', 'lava']]) {
 test(`${clue} unlocks guessing for ${answer} when two signals agree`, () => {
  const m = G.match('pass'); m.options = [answer];
  G.action(m, m.giver, 'select', answer);
  G.action(m, m.giver, 'clue', clue);
  assert.ok(m.clues[0].score >= 95);
  assert.equal(m.phase, 'guess');
 });
}

test('correct guess awards turn points once and roles swap', () => {
 const m = G.match('pass'); m.options = ['piano', 'rainbow', 'volcano'];
 const g = m.giver;
 G.action(m, g, 'select', 'piano');
 G.action(m, g, 'clue', 'pianist');
 assert.equal(m.clues[0].score, 95);
 assert.throws(() => G.action(m, g, 'guess', 'piano'), /not your turn/);
 G.action(m, 1 - g, 'guess', ' Piano ');
 assert.equal(m.result.award, 5);
 assert.equal(m.result.correct, true);
 assert.throws(() => G.action(m, 1 - g, 'guess', 'piano'), /not your turn/);
 G.action(m, 0, 'next');
 assert.equal(m.giver, 1 - g);
 assert.equal(m.round, 2);
 assert.equal(m.scores[1 - g], 5);
});

test('solo reveals clues without allowing guesses below 95 and replays a fresh puzzle', () => {
 const m = G.match('solo');
 assert.equal(G.view(m, 0).secret, undefined);
 assert.equal(m.clues.length, 1);
 while (m.phase === 'clue') {
  assert.throws(() => G.action(m, 0, 'guess', m.answer), /not your turn/);
  G.action(m, 0, 'skip');
 }
 assert.equal(m.clues.at(-1).score, 95);
 G.action(m, 0, 'guess', 'not the answer');
 assert.equal(m.result.award, 0);
 const previous = m.answer;
 G.action(m, 0, 'next');
 assert.notEqual(m.answer, previous);
 assert.equal(m.clues.length, 1);
});

test('the larger word bank gives every answer a legal 95-point game clue', () => {
 assert.ok(Object.keys(G.bank).length >= 30);
 assert.equal(Object.keys(G.bank).length % 3, 0, 'each draw needs three options');
 for (const [answer, clues] of Object.entries(G.bank)) {
  assert.equal(new Set(clues.map(c => c.word)).size, clues.length, answer);
  assert.match(answer, /^[a-z]+$/);
  const m = G.match('pass'); m.options = [answer];
  G.action(m, m.giver, 'select', answer);
  const last = clues.at(-1);
  G.action(m, m.giver, 'clue', last.word);
  assert.equal(m.clues[0].score, 95, answer);
  assert.equal(m.phase, 'guess');
 }
});

test('four rounds end the match and both players must agree to a rematch', () => {
 const m = G.match('online');
 const seen = new Set();
 const checkOptions = () => {
  assert.equal(m.options.length, 3);
  for (const word of m.options) {
   assert.ok(!seen.has(word), `repeated option: ${word}`);
   seen.add(word);
  }
 };
 for (let r = 0; r < 4; r++) {
  checkOptions();
  if (m.phase === 'select') G.action(m, m.giver, 'select', m.options[0]);
  for (let i = 0; i < 20 && m.phase === 'clue'; i++) G.action(m, m.giver, 'fallback');
  G.action(m, 1 - m.giver, 'guess', m.answer);
  if (r < 3) G.action(m, 0, 'next');
 }
 assert.equal(m.phase, 'result');
 assert.equal(G.view(m, 0).history, undefined);
 G.action(m, 0, 'next');
 assert.equal(m.phase, 'final');
 const recap = G.view(m, 0).history;
 assert.equal(recap.length, 4);
 for (const [i, h] of recap.entries()) {
  assert.equal(h.round, i + 1);
  assert.ok(h.answer && [0, 1].includes(h.giver) && h.clues.length >= 1);
  assert.ok(h.clues.at(-1).score >= 95 && h.correct);
 }
 assert.deepEqual(G.view(m, 1).history, recap);
 G.action(m, 0, 'rematch');
 assert.equal(m.phase, 'final');
 G.action(m, 1, 'rematch');
 checkOptions();
 assert.equal(m.round, 1);
 assert.deepEqual(m.scores, [0, 0]);
});

'use strict';
const $ = id => document.getElementById(id);
const KEY = 'wordshade';
const saved = (() => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; } })();
let s = saved && saved.code && saved.token ? saved : { code: '', token: '', name: '' };
let st = null, covered = false, key = '';
const invite = new URLSearchParams(location.search).get('room');

const node = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
const save = () => sessionStorage.setItem(KEY, JSON.stringify(s));
const say = (msg, ok) => { const p = $('error'); p.textContent = msg; p.className = ok ? 'info' : 'error'; };
function showSuggestions(words, value) {
 const input = $('f-clue');
 if (!words?.length || !input || input.value !== value) return;
 for (const word of words) {
  const button = node('button', `Did you mean “${word}”?`, 'suggest');
  button.type = 'button';
  button.onclick = () => {
   if (input.isConnected && input.value === value) { input.value = word; input.focus(); }
   say('');
  };
  $('error').append(button);
 }
}

async function api(body) {
 const res = await fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
 const data = await res.json();
 if (data.error) { const e = new Error(data.error); e.suggestions = data.suggestions; throw e; }
 return data;
}

function reset() { s = { code: '', token: '', name: s.name }; save(); st = null; key = ''; covered = false; $('notice').textContent = ''; }

// Queue actions: a fast second click must not be silently dropped mid-request.
let chain = Promise.resolve();
function send(type, value) {
 if (!s.code) return;
 const { code, token } = s;
 chain = chain.then(async () => {
  if (s.token !== token) return;
  say('');
  try {
   // Resolve rev when the action actually runs: a poll may advance it while queued.
   const data = await api({ type, code, token, rev: st?.rev, value });
   if (s.token !== token) return;
   if (type === 'leave') { reset(); return lobby(); }
   apply(data);
  } catch (e) {
   if (s.token !== token) return;
   say(e.message);
   if (type === 'clue') showSuggestions(e.suggestions, value);
   if (/expired|not found|rejoin/i.test(e.message)) { reset(); lobby(); }
  }
 });
 return chain;
}

function apply(next) {
 if (st && next.rev < st.rev) return;
 if (next.mode === 'pass' && ['select','clue','guess'].includes(next.game?.phase) && (!st || next.you !== st.you || (next.game.phase === 'select' && st.game?.phase !== 'select'))) { covered = true; say(''); }
 st = next;
 const notice = covered ? '' : st.notice || '';
 if ($('notice').textContent !== notice) $('notice').textContent = notice;
 render();
}

function act(label, type, value, primary) {
 const b = node('button', label, primary ? 'primary' : '');
 b.type = 'button';
 b.addEventListener('click', () => send(type, value));
 return b;
}

function form(label, type, placeholder) {
 const f = node('form', null, 'fields');
 const l = node('label', label), input = node('input');
 l.htmlFor = `f-${type}`; input.id = l.htmlFor; input.placeholder = placeholder; input.maxLength = 80;
 input.autocomplete = 'off'; input.enterKeyHint = 'send';
 if (type === 'clue') {
  input.spellcheck = true;
  input.addEventListener('input', () => { if ($('error').querySelector('.suggest')) say(''); });
 }
 f.append(l, input);
 f.addEventListener('submit', e => { e.preventDefault(); send(type, input.value); });
 const submit = node('button', type === 'clue' ? 'Send clue' : 'Guess', 'primary'); submit.type = 'submit';
 f.append(submit);
 return f;
}

function clueList(g) {
 const box = node('section');
 box.append(node('h2', 'Clues so far'));
 if (!g.clues.length) box.append(node('p', 'No clues yet.', 'muted'));
 g.clues.forEach((c, i) => {
  const row = node('div', null, 'clue');
  row.append(node('span', `${i + 1}`, 'n'), node('span', c.word, 'w'), node('span', c.score, 'score'));
  if (i === g.clues.length - 1 && g.guesses[0]) row.append(node('span', `guessed ${g.guesses[0].text}`, 'muted'));
  box.append(row);
 });
 return box;
}

function head(g) {
 const box = node('section');
 const role = st.mode === 'solo' ? 'Solo puzzle'
  : g.giver === st.you ? 'You give the clues'
  : `${st.names[g.giver]} gives the clues`;
 box.append(node('p', role, 'phase'), node('h2', st.mode === 'solo' ? 'Guess the word' : `Round ${g.round} of 4`));
 const row = node('p', null, 'row');
 row.append(
  node('span', st.mode === 'solo' ? `Score: ${g.scores[0]}` : `${st.names[0]} ${g.scores[0]} : ${g.scores[1]} ${st.names[1]}`, 'score'),
  node('span', `${g.clues.length} / ${g.maxClues} clues`, 'muted')
 );
 const pts = `${g.points} point${g.points === 1 ? '' : 's'}`;
 if (g.phase === 'select' || g.phase === 'clue') {
  box.append(node('p', `Guessing unlocks when a clue scores ${g.unlock} or more.`, 'muted turn-note'));
 } else if (g.phase === 'guess') {
  box.append(node('p', st.mode === 'solo' ? `Solve now for ${pts}.` : `One guess. A correct answer earns ${pts}.`, 'muted turn-note'));
 }
 return box;
}

function board(g) {
 const stack = node('div', null, 'stack');
 const main = node('section', null, 'turn');
 stack.append(head(g));
 if (g.phase !== 'select') stack.append(clueList(g));
 stack.append(main);
 const giver = st.mode !== 'solo' && g.giver === st.you;

 if (g.phase === 'select') {
  if (g.options) {
   main.append(node('p', 'Choose the secret word. The other player cannot see this.', 'muted'));
   const row = node('div', null, 'actions word-choices');
   g.options.forEach(w => row.append(act(w, 'select', w, true)));
   main.append(row);
  } else main.append(node('p', 'Waiting for the clue-giver to choose a word.', 'muted'));
 }

 if (g.phase === 'clue') {
  if (st.mode === 'solo') main.append(act('Reveal next clue', 'skip', null, true));
  else if (giver) {
   if (g.secret) { const p = node('p', null, 'wrap'); p.append(node('span', 'Secret', 'label'), node('span', g.secret, 'secret')); main.append(p); }
   main.append(form('Your clue, one word', 'clue', 'A single English word'));
   const nudge = node('button', 'Need a nudge?');
   nudge.type = 'button';
   const hint = node('p', '', 'muted');
   hint.setAttribute('role', 'status');
   const prompts = ['What does it look like?', 'Where would you find it?', 'What does it do?'];
   let next = 0;
   nudge.addEventListener('click', () => { hint.textContent = prompts[next++ % prompts.length]; });
   main.append(nudge, hint);
   main.append(act('Use a game clue', 'fallback'));
  } else main.append(node('p', 'Waiting for the next clue.', 'muted'));
 }

 if (g.phase === 'guess') {
  if (giver) main.append(node('p', 'Waiting for a guess.', 'muted'));
  else {
   main.append(form('Your answer', 'guess', 'Type your guess'));

  }
 }

 if (g.phase === 'result' && g.result) {
  const r = g.result;
  main.append(node('p', `The word was ${r.answer}.`, 'secret'));
  if (!g.guesses.length) main.append(node('p', `No clue reached ${g.unlock}. Guessing stayed locked.`, 'muted'));
  const line = r.correct ? `Solved. ${r.award} point${r.award === 1 ? '' : 's'} to ${st.names[r.winner] || 'you'}.`
   : r.award ? `Not solved. ${r.award} points to ${st.names[r.winner]} for the defence.`
   : 'Not solved. No points this round.';
  main.append(node('p', line, r.correct ? 'correct' : 'wrong'));
  main.append(act(st.mode === 'solo' ? 'Play again' : g.round === 4 ? 'Match results' : 'Next round', 'next', null, true));
 }

 if (g.phase === 'final') {
  const [a, b] = g.scores;
  main.append(node('p', `${a} to ${b}`, 'secret'));
  main.append(node('p', a === b ? 'A draw.' : `${st.names[a > b ? 0 : 1]} wins.`, 'muted'));
 if (g.history?.length) {
  const list = node('ol', null, 'recap');
  list.setAttribute('aria-label', 'Match recap');
  for (const h of g.history) {
   const item = node('li');
   const head = node('p', null, 'recap-head');
   head.append(node('strong', h.answer), node('span', ` · ${st.names[h.giver]} gave clues`, 'muted'));
   const best = h.clues.at(-1);
   const outcome = h.correct
    ? `Solved after ${h.clues.length} clue${h.clues.length === 1 ? '' : 's'}. +${h.award} to ${st.names[h.winner]}.`
    : h.award ? `Not solved. +${h.award} to ${st.names[h.winner]}.` : 'Not solved.';
   item.append(head,
    node('p', h.clues.map(c => c.word).join(', '), 'recap-clues'),
    node('p', best && best.score >= g.unlock ? `${outcome} Unlocked by “${best.word}” (${best.score}).` : outcome, 'muted'));
   list.append(item);
  }
  main.append(list);
 }
  const row = node('div', null, 'actions');
  row.append(act('Play again', 'rematch', null, true), act('Leave room', 'leave'));
  main.append(row);
  return stack;
 }

 if (!st.paused) main.append(act(st.mode === 'online' ? 'Leave room' : 'Back to home', 'leave'));
 if (st.paused) {
  main.prepend(node('p', 'The other player is disconnected. Waiting up to two minutes.', 'info'));
  main.querySelectorAll('button, input').forEach(n => { n.disabled = true; });
  const out = act('Leave room', 'leave');
  out.disabled = false;
  main.append(out);
 }
 return stack;
}

function render() {
 const host = $('board');
 if (!st) return lobby();
 if (!st.game) {
  const lobbyKey = `lobby|${st.rev}|${st.ready}|${st.you}`;
  if (key === lobbyKey) return;
  key = lobbyKey;
  host.replaceChildren();
  const box = node('section', null, 'room');
  box.append(node('h2', `Room ${st.code}`), node('p', st.names[1] ? `${st.names[0]} and ${st.names[1]}` : `${st.names[0]} is waiting for a second player`, 'muted'));
  if (st.mode === 'online') {
   const p = node('p', null, 'muted');
   const a = node('a', 'Share this invite link'); a.href = st.invite;
   p.append(a, document.createTextNode(` or give the code ${st.code}.`));
   const copy = node('button', 'Copy invite link');
   copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(new URL(a.href, location.href).href); say('Invite copied.', true); }
    catch { say('Open the invite link and copy its address.'); }
   });
   box.append(p, copy);
   if (st.host) { const start = act('Start match', 'start', null, true); start.disabled = !st.ready; box.append(start); }
   else box.append(node('p', 'The host starts the match.', 'muted'));
  }
  box.append(act('Leave room', 'leave'));
  host.append(box);
  return;
 }
 if (covered) {
  if (key === `cover|${st.you}|${st.game.round}`) return;
  key = `cover|${st.you}|${st.game.round}`;
  host.replaceChildren();
  const box = node('section', null, 'handoff');
  box.append(node('h2', `Pass the device to ${st.names[st.you]}`), node('p', 'Nothing from the last turn is on screen.', 'muted'));
  const ready = node('button', 'I’m ready', 'primary');
  ready.type = 'button';
  ready.addEventListener('click', () => { covered = false; key = ''; render(); }, { once: true });
  box.append(ready);
  host.append(box);
  ready.focus();
  return;
 }
 // rev is excluded: a poll bumping rev must not wipe text being typed.
 // Delete-only after phase change; an older rev must not roll back a newer turn.
 const next = [st.you, st.game.phase, st.game.round, st.game.turn, st.game.clues.length, st.game.guesses.length, !!st.game.result, !!st.game.options, st.paused].join('|');
 if (key === next) return;
 key = next;
 host.replaceChildren(board(st.game));
}

function lobby() {
 st = null; key = '';
 const host = $('board');
 host.replaceChildren();
 const intro = node('div', null, 'intro');
 intro.append(node('h1', 'Guess the secret word'), node('p', 'Give one-word clues or guess from clues that get closer each turn.'));
 const card = node('section', null, 'setup');
 card.append(node('h2', 'Start a game'));
 const f = node('form', null, 'fields');
 const mk = (label, tag, id, extra = {}) => {
  const l = node('label', label), input = node(tag);
  l.htmlFor = id; input.id = id;
  Object.entries(extra).forEach(([k, v]) => { input[k] = v; });
  f.append(l, input);
  return input;
 };
 const name = mk('Your name', 'input', 'l-name', { maxLength: 24, value: s.name || '', autocomplete: 'nickname', placeholder: 'Your name' });
 const mode = mk('Mode', 'select', 'l-mode');
 [['online', 'Online room'], ['pass', 'Pass and play'], ['solo', 'Solo practice']].forEach(([v, t]) => { const o = node('option', t); o.value = v; mode.append(o); });
 const other = mk('Second player', 'input', 'l-other', { maxLength: 24, placeholder: 'Name for pass and play' });
 const go = node('button', mode.value === 'online' ? 'Create room' : mode.value === 'pass' ? 'Start game' : 'Start practice', 'primary');
 go.type = 'submit';
 const sync = () => { const hide = mode.value !== 'pass'; other.hidden = hide; other.previousElementSibling.hidden = hide; if (hide) other.value = ''; go.textContent = mode.value === 'online' ? 'Create room' : mode.value === 'pass' ? 'Start game' : 'Start practice'; };
 mode.addEventListener('change', sync); sync();
 f.addEventListener('submit', async e => {
  e.preventDefault(); say('');
  s.name = name.value.trim() || 'Player 1'; save();
  try {
   const data = await api({ type: 'create', mode: mode.value, name: s.name, other: other.value });
   s.code = data.code; s.token = data.token; save();
   covered = mode.value === 'pass';
   apply(await api({ type: 'state', code: s.code, token: s.token }));
  } catch (err) { say(err.message); }
 });
 f.append(go);
 card.append(f);

 const join = node('section', null, 'setup');
 join.append(node('h2', 'Join a room'));
 const jf = node('form', null, 'fields');
 const cl = node('label', 'Room code'), ci = node('input');
 cl.htmlFor = 'j-code'; ci.id = cl.htmlFor; ci.maxLength = 6; ci.inputMode = 'numeric'; ci.value = (invite || '').replace(/\D/g, '').slice(0, 6);
 const nl = node('label', 'Your name'), ni = node('input');
 nl.htmlFor = 'j-name'; ni.id = nl.htmlFor; ni.maxLength = 24; ni.value = s.name || ''; ni.autocomplete = 'nickname';
 const jb = node('button', 'Join room'); jb.type = 'submit';
 ci.placeholder = '6 digits'; ni.placeholder = 'Your name';
 jf.append(cl, ci, nl, ni, jb);
 jf.addEventListener('submit', async e => {
  e.preventDefault(); say('');
  try {
   const data = await api({ type: 'join', code: ci.value, name: ni.value });
   s = { code: data.code, token: data.token, name: ni.value.trim() || 'Guest' }; save();
   apply(await api({ type: 'state', code: s.code, token: s.token }));
  } catch (err) { say(err.message); }
 });
 join.append(jf);
 host.append(intro, card, join);
}

let polling = false;
async function poll() {
 if (!s.code || polling) return;
 polling = true;
 const token = s.token;
 try {
  const data = await api({ type: 'state', code: s.code, token });
  if (s.token === token) apply(data);
 } catch (e) {
  if (s.token === token && /expired|not found|rejoin/i.test(e.message)) { reset(); lobby(); say(e.message); }
 } finally { polling = false; }
}

lobby();
if (s.code && s.token) poll();
setInterval(poll, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });

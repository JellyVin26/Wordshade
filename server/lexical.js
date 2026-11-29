// Lexical signals from local WordNet 3.0 data (wordnet-db). No network, no model download.
// THREE signals per PRD §5: semantic (lexical relations), association (definition overlap),
// embedding (character-trigram cosine as a documented stand-in for fastText vectors).
const fs = require("node:fs");
const path = require("node:path");

const DB = require("wordnet-db").path;
const POS = { n: "noun", v: "verb", a: "adj", s: "adj", r: "adv" };
const FILES = { noun: "data.noun", verb: "data.verb", adj: "data.adj", adv: "data.adv" };

const STOP = new Set(
  "a an the of to in on at for with and or is are be as by from that this it its into not no".split(" ")
);

let loaded = null;

function load() {
  if (loaded) return loaded;
  const synsets = new Map(); // "pos:offset" -> {pos, offset, words:Set, glossTokens:Set, hypernyms:[]}
  const forms = new Map(); // lemma -> Set("pos:offset")
  const lemmas = new Set();

  for (const [pos, file] of Object.entries(FILES)) {
    const raw = fs.readFileSync(path.join(DB, file), "utf8");
    for (const line of raw.split("\n")) {
      if (!line || line.startsWith(" ")) continue;
      const bar = line.indexOf("|");
      if (bar < 0) continue;
      const head = line.slice(0, bar).trim().split(/\s+/);
      const gloss = line.slice(bar + 1).trim();
      const offset = head[0];
      const wCnt = parseInt(head[3], 16);
      if (!Number.isFinite(wCnt)) continue;
      const words = new Set();
      for (let i = 0; i < wCnt; i++) {
        const w = head[4 + i * 2];
        if (w) words.add(w.replace(/_/g, " "));
      }
      const pCnt = parseInt(head[4 + wCnt * 2], 10) || 0;
      const hypernyms = [];
      for (let i = 0; i < pCnt; i++) {
        const base = 5 + wCnt * 2 + i * 4;
        const sym = head[base];
        const tPos = POS[head[base + 2]];
        const tOff = head[base + 1]; // target synset offset; base + 3 is source/target word metadata.
        if (!sym || !tPos || !tOff) continue;
        if (sym === "@" || sym === "@i") hypernyms.push(`${tPos}:${tOff}`);
        if (sym === "=") hypernyms.push(`${tPos}:${tOff}`);
      }
      const glossTokens = new Set(
        gloss.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter(w => w.length > 2 && !STOP.has(w))
      );
      const key = `${pos}:${offset}`;
      synsets.set(key, { pos, offset, words, glossTokens, gloss, hypernyms });
      for (const w of words) {
        lemmas.add(w);
        if (!forms.has(w)) forms.set(w, new Set());
        forms.get(w).add(key);
      }
    }
  }
  loaded = { synsets, forms, lemmas };
  return loaded;
}

function isWord(word) {
  const { lemmas } = load();
  const w = normalise(word);
  if (!w) return false;
  if (lemmas.has(w)) return true;
  if (lemmas.has(w.replace(/s$/, ""))) return true;
  if (lemmas.has(w.replace(/es$/, ""))) return true;
  if (lemmas.has(w.replace(/ies$/, "y"))) return true;
  return false;
}

function normalise(word) {
  return String(word || "").toLowerCase().trim().replace(/\s+/g, " ").replace(/[^a-z ]/g, "");
}

function synsetKeys(word) {
  const { forms } = load();
  const w = normalise(word);
  const keys = new Set(forms.get(w) || []);
  if (!keys.size) {
    for (const alt of [w.replace(/s$/, ""), w.replace(/es$/, ""), w.replace(/ies$/, "y")]) {
      for (const k of forms.get(alt) || []) keys.add(k);
    }
  }
  return [...keys];
}

function hypernymChain(key, depth = 3, seen = new Set()) {
  const { synsets } = load();
  const out = new Map();
  let frontier = [key];
  for (let d = 1; d <= depth; d++) {
    const next = [];
    for (const k of frontier) {
      const s = synsets.get(k);
      if (!s) continue;
      for (const h of s.hypernyms) {
        if (seen.has(h) || out.has(h)) continue;
        out.set(h, d);
        next.push(h);
      }
    }
    frontier = next;
    if (!frontier.length) break;
  }
  return out;
}

function semantic(wordA, wordB) {
  const a = synsetKeys(wordA);
  const b = synsetKeys(wordB);
  if (!a.length || !b.length) return { score: 0, reason: "no_wordnet_entry" };
  const bSet = new Set(b);
  for (const k of a) if (bSet.has(k)) return { score: 100, reason: "same_synset" };

  let best = 0;
  let reason = "unrelated";
  for (const ka of a) {
    const chainA = hypernymChain(ka);
    for (const kb of b) {
      if (chainA.has(kb)) { // a is a kind of b
        const d = chainA.get(kb);
        best = Math.max(best, 88 - d * 5);
        reason = "is_a";
        continue;
      }
      const chainB = hypernymChain(kb);
      if (chainB.has(ka)) {
        const d = chainB.get(ka);
        best = Math.max(best, 88 - d * 5);
        reason = "has_kind";
        continue;
      }
      for (const [hk, dA] of chainA) {
        if (chainB.has(hk)) {
          const d = Math.min(dA, chainB.get(hk));
          best = Math.max(best, 74 - d * 6); // siblings under a shared parent
          reason = "sibling";
        }
      }
    }
  }
  return { score: clamp(best), reason };
}

function glossOverlap(wordA, wordB) {
  const { synsets } = load();
  const ta = new Set();
  const tb = new Set();
  for (const k of synsetKeys(wordA)) {
    const s = synsets.get(k);
    if (s) for (const t of s.glossTokens) ta.add(t);
  }
  for (const k of synsetKeys(wordB)) {
    const s = synsets.get(k);
    if (s) for (const t of s.glossTokens) tb.add(t);
  }
  if (!ta.size || !tb.size) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.min(ta.size, tb.size);
}

function proxyAssociation(wordA, wordB) {
  const direct = glossOverlap(wordA, wordB);
  if (direct > 0) return { score: clamp(Math.round(30 + direct * 70)), reason: "shared_definitions" };
  // second order: neighbour terms appearing in each other's glosses
  const { synsets } = load();
  const a = new Set(synsetKeys(wordA));
  const b = new Set(synsetKeys(wordB));
  let hits = 0;
  for (const k of a) {
    const s = synsets.get(k);
    if (s && s.glossTokens.has(normalise(wordB))) hits++;
  }
  for (const k of b) {
    const s = synsets.get(k);
    if (s && s.glossTokens.has(normalise(wordA))) hits++;
  }
  if (hits) return { score: clamp(55 + hits * 10), reason: "mentioned_in_definition" };
  return { score: 0, reason: "no_association_data" };
}

function trigrams(word) {
  const w = `#${normalise(word).replace(/ /g, "_")}#`;
  const out = new Map();
  for (let i = 0; i < w.length - 2; i++) {
    const g = w.slice(i, i + 3);
    out.set(g, (out.get(g) || 0) + 1);
  }
  return out;
}

function proxyEmbedding(wordA, wordB) {
  // ponytail: char-trigram cosine stands in for fastText. Swap in real vectors when an
  // offline .vec file ships; keep this as the documented no-coverage fallback.
  const a = trigrams(wordA);
  const b = trigrams(wordB);
  if (!a.size || !b.size) return { score: 0, reason: "no_embedding_data" };
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [g, ca] of a) {
    na += ca * ca;
    const cb = b.get(g);
    if (cb) dot += ca * cb;
  }
  for (const [, cb] of b) nb += cb * cb;
  const cos = dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
  return { score: clamp(Math.round(cos * 100)), reason: "trigram_cosine" };
}

function clamp(n) {
  return Math.max(0, Math.min(100, Math.round(n)));
}

// Cheap edit distance with an early exit: candidates further than `cap` are abandoned.
function distance(a, b, cap) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > cap) return cap + 1;
  let prev = new Array(n + 1), cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    let best = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur[j] = v;
      if (v < best) best = v;
    }
    if (best > cap) return cap + 1;
    const swap = prev; prev = cur; cur = swap;
  }
  return prev[n];
}

// Nearest known words, for the "did you mean" hint on a misspelt clue.
// `blocked` keeps the secret answer and its forms out of the suggestions.
function suggest(word, limit = 3, blocked = []) {
  const { lemmas, forms } = load();
  const w = normalise(word);
  if (!/^[a-z]{2,40}$/.test(w)) return [];
  const skip = new Set(blocked.map(normalise));
  const cap = w.length <= 4 ? 1 : 2;
  const hits = [];
  for (const cand of lemmas) {
    if (!/^[a-z]{2,40}$/.test(cand) || skip.has(cand)) continue;
    if (Math.abs(cand.length - w.length) > cap) continue;
    let prefix = 0;
    while (prefix < w.length && w[prefix] === cand[prefix]) prefix++;
    const swapped = w.length === cand.length && prefix + 1 < w.length &&
      w[prefix] === cand[prefix + 1] && w[prefix + 1] === cand[prefix] && w.slice(prefix + 2) === cand.slice(prefix + 2);
    const d = swapped ? 0.5 : distance(w, cand, cap);
    if (d > 0 && d <= cap) hits.push([d, cand, prefix]);
  }
  // ponytail: use WordNet sense count as a familiarity proxy until corpus frequency is needed.
  hits.sort((x, y) => x[0] - y[0] || y[2] - x[2] || forms.get(y[1]).size - forms.get(x[1]).size || x[1].localeCompare(y[1]));
  return hits.slice(0, limit).map(h => h[1]);
}

// ---- Pack-backed signals (SWOW association strengths + fastText vectors) ----
// The pack is built offline by tools/export-signals.js. Its absence is an explicit
// opt-in legacy mode, never a silent mix of proxy and real data.

const PACK_DIR = path.join(__dirname, "..", "data", "lexical", "v2.0.0");
let packCache = null;

function loadPack() {
  if (packCache !== null) return packCache;
  const manifestPath = path.join(PACK_DIR, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    if (process.env.WORDSHADE_LEGACY_SCORER === "1") { packCache = { legacy: true }; return packCache; }
    throw new Error(
      "lexical pack missing at " + PACK_DIR + ". Build it with tools/export-signals.js, " +
      "or set WORDSHADE_LEGACY_SCORER=1 to run the documented proxy scorer."
    );
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.schema !== "wordshade-lexical-pack/1") {
    throw new Error("unsupported lexical pack schema: " + manifest.schema);
  }
  const index = JSON.parse(fs.readFileSync(path.join(PACK_DIR, "index.json"), "utf8"));
  if (index.words.length !== manifest.wordCount) {
    throw new Error("lexical pack word count does not match its manifest");
  }
  const vecBuf = fs.readFileSync(path.join(PACK_DIR, "vectors.f32le"));
  const expected = manifest.vectorCount * manifest.dimension * 4;
  if (vecBuf.length !== expected) {
    throw new Error("lexical pack vector file is " + vecBuf.length + " bytes, expected " + expected);
  }
  const wordId = new Map(index.words.map((w, i) => [w, i]));
  packCache = { manifest, index, vecBuf, wordId, dim: manifest.dimension, legacy: false };
  return packCache;
}

function packInfo() {
  const p = loadPack();
  if (p.legacy) return { legacy: true, version: "local-lexical-1" };
  return {
    version: p.manifest.version,
    dimension: p.manifest.dimension,
    wordCount: p.manifest.wordCount,
    vectorCount: p.manifest.vectorCount,
    edgeCount: p.manifest.edgeCount,
    sources: p.manifest.sources,
  };
}

// Piecewise-linear normalisation through the manifest's provisional knots.
function knotScore(p, knots) {
  if (p <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const [x1, y1] = knots[i];
    const [x0, y0] = knots[i - 1];
    if (p <= x1) return y0 + ((p - x0) / (x1 - x0)) * (y1 - y0);
  }
  return knots[knots.length - 1][1];
}

// Directional by design: the guesser reads the clue first, so only cue->answer counts.
function packAssociation(clue, answer) {
  const p = loadPack();
  if (p.legacy) return null;
  const cueId = p.wordId.get(normalise(clue));
  const answerId = p.wordId.get(normalise(answer));
  if (cueId === undefined || answerId === undefined) return { score: 0, reason: "swow_no_coverage" };
  const row = p.index.edges[cueId];
  if (!row || !row.length) return { score: 0, reason: "swow_no_edge" };
  for (let i = 0; i < row.length; i += 2) {
    if (row[i] === answerId) {
      const strength = row[i + 1];
      return {
        score: clamp(knotScore(strength, p.manifest.knots.association)),
        reason: "swow_r123",
        strength,
      };
    }
  }
  return { score: 0, reason: "swow_no_edge" };
}

function packEmbedding(clue, answer) {
  const p = loadPack();
  if (p.legacy) return null;
  const a = p.wordId.get(normalise(clue));
  const b = p.wordId.get(normalise(answer));
  if (a === undefined || b === undefined) return { score: 0, reason: "no_embedding_data" };
  const ra = p.index.vectorRow[a];
  const rb = p.index.vectorRow[b];
  if (ra < 0 || rb < 0) return { score: 0, reason: "no_embedding_data" };
  const dim = p.dim;
  let dot = 0;
  for (let d = 0; d < dim; d++) {
    dot += p.vecBuf.readFloatLE((ra * dim + d) * 4) * p.vecBuf.readFloatLE((rb * dim + d) * 4);
  }
  const cos = Math.max(-1, Math.min(1, dot));
  const { floor, span } = p.manifest.knots.embedding;
  return { score: clamp(100 * Math.max(0, Math.min(1, (cos - floor) / span))), reason: "fasttext_cosine", cosine: cos };
}

// Public signal API: real pack data when present, documented proxy only in explicit legacy mode.
function association(clue, answer) {
  const packed = packAssociation(clue, answer);
  return packed || proxyAssociation(clue, answer);
}

function embedding(clue, answer) {
  const packed = packEmbedding(clue, answer);
  return packed || proxyEmbedding(clue, answer);
}

function scorePair(wordA, wordB) {
  const s = semantic(wordA, wordB);
  const a = association(wordB, wordA);
  const e = embedding(wordB, wordA);
  const blended = 0.30 * s.score + 0.35 * a.score + 0.35 * e.score;
  return {
    score: clamp(blended),
    components: {
      semantic: s.score,
      association: a.score,
      embedding: e.score,
    },
    reasons: { semantic: s.reason, association: a.reason, embedding: e.reason },
    version: loadPack().legacy ? "local-lexical-1" : loadPack().manifest.version,
  };
}

module.exports = { load, isWord, normalise, semantic, association, embedding, scorePair, synsetKeys, suggest, packInfo };

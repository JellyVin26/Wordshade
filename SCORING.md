# Playtest scorer (v2.0.0 — real signals)

Three signals, blended 30 / 35 / 35:

- **Semantic (30%)** — WordNet 3.0 lexical relations (same synset, is-a, shared parent).
- **Association (35%)** — directional **SWOW-EN18 R123** strength from clue to answer (guessers read the clue first). Normalised piecewise through the manifest knots `(0,0) (.01,20) (.05,50) (.15,75) (.30,95) (1,100)`.
- **Embedding (35%)** — **fastText wiki-news-300d-1M** unit-vector cosine. Normalised `100 × clamp((cos − 0.10) / 0.60, 0, 1)`; cosine ≤ 0.10 scores 0.

## Missing data is reported, never invented

- `swow_r123` — published directional strength found.
- `swow_no_edge` — both words covered, no published edge → association 0.
- `swow_no_coverage` — a word is outside the pack → association 0.
- `fasttext_cosine` / `no_embedding_data` — embedding present or absent.
- `no_wordnet_entry` — semantic 0.

## Sources and licensing

| Source | File | License |
|---|---|---|
| SWOW-EN18 | `strength.SWOW-EN.R123.20180827.csv` | CC BY-NC-ND 3.0 (non-commercial, no derivatives) |
| fastText | `wiki-news-300d-1M.vec` | CC BY-SA 3.0 |

Obtain the listed files from the [SWOW research page](https://smallworldofwords.org/en/project/research) and [fastText English vectors](https://fasttext.cc/docs/en/english-vectors.html). Create a local `words.txt` with one word per line, including answer and clue words you want covered. Build a local pack with:

```sh
node tools/export-signals.js strength.SWOW-EN.R123.20180827.csv wiki-news-300d-1M.vec data/lexical/v2.0.0 words.txt
```

The manifest records the source hashes and dimensions. A different vocabulary can change coverage and scores; the original playtest vocabulary is not included. Keep the source data, generated vocabulary, and pack out of the repository.

## Legacy mode

If the pack is absent, start the server with `WORDSHADE_LEGACY_SCORER=1` to enable typed clues. Otherwise the server starts but cannot score typed clues. The fallback uses WordNet, definition overlap, and character trigrams, and reports version `local-lexical-1`. It never silently mixes proxy and real data.

## Notes

- Gameplay: a typed clue reaches at least 95 if one of the three signals scores at least 95 and another scores at least 80. Otherwise, the preset (if available) or blended score applies. Solo and “Use a game clue” use presets without the boost. This bonus is for playtesting, not human-calibrated.

- WordNet can still rate broad nouns as `sibling`; that is a real relation, not a bug. The proxy fix (pointer field order + hex word count) corrected unrelated pairs.
- Scores remain playtest estimates, not calibrated human similarity. Human calibration (the 48-pair reviewed set) is the remaining gate before release.
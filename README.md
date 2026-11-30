# Wordshade playtest

Works in a browser. No accounts or internet connection required.

Run `npm ci`, then `WORDSHADE_LEGACY_SCORER=1 npm start` (Bash), or `$env:WORDSHADE_LEGACY_SCORER='1'; npm start` (PowerShell). Open http://localhost:3000. This uses the fallback scorer; its typed-clue scores differ from the full playtest scorer.

Choose solo practice, pass and play, or an online room. For an online room, share the invite link or the six-digit room code. Two people on the same Wi-Fi can play by starting the server with the address of the PC running it and sharing that LAN address; no public hosting is included.

Rooms are stored in Upstash Redis when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set; otherwise they are held in memory. Refreshing the same browser tab restores your seat. Scoring is documented in SCORING.md: real SWOW association strengths plus fastText vectors, blended with WordNet. Scores are playtest estimates, not calibrated human similarity.

Vercel deployment serves `public/` as static files and `/api` as one serverless function (`api/index.js`). Set `WORDSHADE_LEGACY_SCORER=1` plus the two Redis environment variables on Vercel when the licensed lexical pack is unavailable.

This source-only repository does not include the lexical pack or generated vocabulary. See [SCORING.md](SCORING.md) to build a pack locally. Once it is built, run `npm start` for the full scorer.

Without the pack, run the exporter tests with `node --test test/export.test.js test/edge-ids.test.js`. The full `npm test` suite expects the playtest pack. Browser test, with Python Playwright and Edge installed and the server running: `python test/browser.py http://127.0.0.1:3000`.

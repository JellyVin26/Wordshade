# First two-player playtest

Use two separate browsers or devices. A room code identifies a room, not a player. Never share browser storage to simulate a second player.

1. Create a room, join from the other browser, then attempt to join from a third. Only the first two should have seats.
2. Select a secret. In the guesser's browser, check the rendered page and its network responses: neither should include the secret, the other choices or future clues.
3. Try the answer, a blocked plural, and two words. None should appear in the guesser's history. A valid weak clue should appear but leave guessing locked.
4. Refresh each browser in turn. Roles should stay the same. Reveal game clues until one scores 95 and unlocks one guess. A preset 95 clue first should also unlock immediately. At 20 clues below 95 the round ends without a guess.
5. Miss the guess: the giver earns 3. Finish three more rounds; check role swaps, totals, winner and rematch consent.
6. In a separate match, disconnect and return within two minutes; then try letting the grace period expire. No unfinished round should earn points.
7. Try pass-and-play using only Tab and Enter. On handoff, neither the visible board nor the focus order should expose the previous player's secret. On a narrow phone, complete a solo puzzle and replay.

Record unexpected scores as `secret | typed clue | turn | expected accept/reject | displayed result`. Keep scorer disagreements separate from game-rule bugs. These are manual checks, not a record of passed tests.
Name the device/browser, match mode and scorer version when reporting results.
Next playtest decision: review solve rates by turn before changing thresholds or the defence reward.
Save playtest notes locally; do not publish unrevealed puzzle content.
No public deployment is needed for a local playtest.

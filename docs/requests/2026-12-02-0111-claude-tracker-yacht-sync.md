# Stream tracked games to YACHT
- Agent: Claude
- Time: 2026-12-02 01:11 (UTC)
- Ask: Wire the Move Tracker to YACHT's live endpoint so each tracked game is streamed, with the result at the end. Merge to main once checks pass.

## Tasks
- [x] Session module that feeds tracker results to the live sync and finishes games with a result
- [x] Hook into the game plugin behind the `VITE_YACHT_URL` setting
- [x] Tests for the outcome mapping
- [ ] Merge to main once CI is green

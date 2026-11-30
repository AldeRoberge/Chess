# Speed up board redraws
- Agent: Claude
- Time: 2026-11-30 22:01 (UTC)
- Ask: Implement the perf ideas in HANDOFF.md in AldeRoberge/Chess: redraw the Game board only when state changes, cache node-view wire end positions instead of measuring every 400 ms, check Move Tracker spikes, run check:ci, and open a PR.

## Tasks
- [x] Read HANDOFF.md and locate the Game board, node editor wires and Move Tracker code
- [x] Redraw the Game board canvas only when its inputs change (30 fps heartbeat for animations)
- [x] Cache node pin offsets in the node editor; reuse until the node's size or pins change
- [x] Check Move Tracker spikes: candidate search reviewed, not changed (no profile taken, see PR)
- [x] Run check:ci
- [x] Commit, push, open PR (#5; review request skipped: Alex is the PR author)

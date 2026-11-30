# Make modular detection the default
- Agent: Claude
- Time: 2026-11-30 22:01 (UTC)
- Ask: Make the modular detection chain (Clean Picture, Flatten Board, Brightness Reader, Neural Board Reader, Blend Readings, Camera Reading) the default graph built by buildGraphFromConfig, and update the tests and assistant tools that assume a single Board Reader node. Run check:ci before opening a PR.

## Tasks
- [x] buildGraphFromConfig builds the modular chain per camera
- [x] Assistant prompt describes the chain; Calibrate still reads only the old Board Reader (not changed, see PR)
- [x] Update tests that assume a single Board Reader
- [x] Run check:ci (1299 passed, type-check and build clean)
- [x] Commit, push to claude/project-thread-q1p9c4, open PR (#7; review request skipped: Alex is the author)

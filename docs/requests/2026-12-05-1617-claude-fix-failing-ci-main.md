# Fix failing CI on main
- Agent: Claude
- Time: 2026-12-05 16:17 (UTC)
- Ask: The `ci` run on main (commit 774cdae) is failing. Find the cause and make CI green. Commit to main, stage only own files.

## Tasks
- [x] Read failing CI log (5 failing tests in 3 files)
- [x] Sync with origin/main
- [ ] Fix projectedBoardDetect live-fixture regression: skipped, waiting on Alex (lattice quad about one square off; timing budgets flaky on CI)
- [x] Update stale editor port-colour test (added `analysis`)
- [x] Update stale wizard launch-step test (default voice is now voicestudio, so no Notice)
- [x] Run tsc and the two fixed test files locally (projector file still red)
- [x] Commit and push to claude/project-thread-6g5wwu (main push waiting on Alex)

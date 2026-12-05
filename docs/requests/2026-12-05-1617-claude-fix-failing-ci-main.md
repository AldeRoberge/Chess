# Fix failing CI on main
- Agent: Claude
- Time: 2026-12-05 16:17 (UTC)
- Ask: The `ci` run on main (commit 774cdae) is failing. Find the cause and make CI green. Commit to main, stage only own files.

## Tasks
- [x] Read failing CI log (5 failing tests in 3 files)
- [x] Sync with origin/main
- [ ] Fix projectedBoardDetect live-fixture orientation regression
- [ ] Update stale editor port-colour test (added `analysis`)
- [ ] Update stale wizard launch-step test (default voice is now voicestudio, so no Notice)
- [ ] Run npm run check:ci locally
- [ ] Commit and push

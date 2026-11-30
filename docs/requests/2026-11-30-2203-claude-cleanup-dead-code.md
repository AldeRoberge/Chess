# Clean up dead code and junk files
- Agent: Claude
- Time: 2026-11-30 22:03 (UTC)
- Ask: Remove unused exports, modules and dependencies, dead code, stale generated files and leftover scratch files from the Chess repo. Ask before deleting anything ambiguous (docs/requests and HANDOFF.md are treated as records). Avoid src/core/graph.ts, src/setup/config.ts, src/remote and board-redraw code because other threads are editing them. Verify with check:ci before opening a PR.

## Tasks
- [x] Set up branch and read project rules
- [x] Find unused exports, modules, dependencies and junk files
- [x] Remove confirmed dead code and junk, skipping protected areas
- [x] Run check:ci
- [x] Commit, push and open PR (https://github.com/AldeRoberge/Chess/pull/8)

## Follow-up: "you decide", "keep going until everything is done"
- [x] Delete icon-options/ and .cursor/agent-board.md
- [x] Strip the export keyword from 176 file-local exports (skipped src/core/graph.ts, src/setup/config.ts, src/remote/)
- [x] Keep HANDOFF.md, docs/requests/, fx/sounds.ts sound methods, startMusic
- [x] Re-run check:ci
- [ ] Push to PR #8

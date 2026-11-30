# Fix issues found in a real phone game
- Agent: Claude
- Time: 2026-11-30 22:01 (local)
- Ask: Review the phone remote flow (src/remote, QR/join) and HANDOFF.md item 8, walk through a phone game as far as possible, fix the landscape layout that still scrolls, add tests where CI misses coverage, and open a PR with the fixes.

## Tasks
- [x] read the remote flow, HANDOFF item 8 and the landscape CSS
- [~] walk through a phone game with virtual cameras: skipped the full game. The phone page has no relay in this container, so only the layout and join popup were checked in a browser at phone sizes
- [x] fix the landscape layout that still scrolls (page no longer scrolls at 844x390 and 667x375; moves panel scrolls inside)
- [x] add tests where CI misses coverage (wrapper and controls test in src/remote/client.test.ts)
- [x] run tests and type-check (tsc clean; vitest excluding e2e: 1299 passed)
- [x] commit, push and open a PR (PR #6)

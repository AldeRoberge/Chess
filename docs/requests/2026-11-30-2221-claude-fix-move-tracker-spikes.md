# Fix Move Tracker timing spikes
- Agent: Claude
- Time: 2026-11-30 22:21 (UTC)
- Ask: Profile the Move Tracker pair-of-moves search (up to 190 ms spikes per HANDOFF.md), fix the cause without changing move-tracking behaviour, add a test or benchmark guarding it, run check:ci, and open a PR.

## Tasks
- [x] Read HANDOFF.md and src/chess/tracker.ts
- [x] Install dependencies and benchmark the pair search
- [x] Fix the cause without changing behaviour
- [x] Add a test or benchmark guarding it
- [x] Run check:ci
- [ ] Commit, push, open PR (assign and request review from AldeRoberge)

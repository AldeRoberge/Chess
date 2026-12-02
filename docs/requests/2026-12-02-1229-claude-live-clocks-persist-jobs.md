# Add live move clocks and durable analysis jobs
- Agent: Claude
- Time: 2026-12-02 12:29 (UTC)
- Ask: Continue moving Chess analysis into YACHT. Add clock values with confidence to live per-move events (Chess tracker, ingest endpoint, live store, SSE), persist YACHT analysis jobs in the database and resume or requeue them on startup, add tests, keep CI green, and merge each PR to main as work proceeds.

## Tasks
- [x] Chess: carry the clock (ms and confidence) of each tracked move into the live sync
- [x] Chess: tests for clock values in the live sync and session
- [x] YACHT: add clockConfidence to the live move contract (ADR 0004)
- [x] YACHT: tests for clock round-trip through ingest, store and SSE
- [x] YACHT: persist analysis jobs in SQLite
- [x] YACHT: resume or requeue unfinished jobs on startup
- [ ] Open draft PRs, make CI green, merge to main

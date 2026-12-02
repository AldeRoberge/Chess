# Move Chess analysis to YACHT
- Agent: Claude
- Time: 2026-12-02 00:47 (UTC)
- Ask: Replace Chess's local Stockfish analysis with calls to the YACHT API and emit per-move data to YACHT, per the Chess vs Chess-Stats gap analysis. Alex asked to merge each PR to main as it is done.

## Tasks
- [x] Route analyzePosition through the YACHT API when a YACHT URL is set; the local worker stays as fallback
- [x] Live per-move sync client (start, move, takeback, end) with retry
- [ ] Wire the live sync into the tracker bus (follow-up)
- [ ] Merge to main once checks pass

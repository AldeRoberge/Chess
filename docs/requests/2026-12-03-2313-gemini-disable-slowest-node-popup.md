# Stop showing "slowest node" performance popup
- Agent: Gemini
- Time: 2026-12-03 23:13 (local)
- Ask: Remove/disable the annoying "Webcam is the slowest node" (and similar slowest-node) popup notifications.

## Tasks
- [x] Inspect `src/core/perfAdvisor.ts` and where its advice is displayed as a popup/notification
- [x] Stop triggering the unsolicited popup notification
- [x] Update/run tests and typecheck

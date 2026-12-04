# Detect already-open projector output windows across rebuilds/reloads
- Agent: Gemini
- Time: 2026-12-03 23:15 (local)
- Ask: Fix "Open the output window for table first..." error when the projector output window is already open (e.g. after a rebuild/reload).

## Tasks
- [x] Add `ping` / `pong` (or `alive` heartbeat / `ping` on `OutMsg`) between `WorldPanel` and `outputPage.ts` over `BroadcastChannel`
- [x] Update `WorldPanel.calibrate(i)` to check for live output window via `wins` OR `ping` response (and track `seenOutput` timestamps)
- [x] Update `panels.test.ts` to test both closed/missing output windows and already-open output windows responding over `BroadcastChannel`
- [x] Run typecheck and tests

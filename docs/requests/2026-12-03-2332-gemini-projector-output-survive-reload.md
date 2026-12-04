# Make projector output survive a reload
- Agent: Gemini
- Time: 2026-12-03 23:32 (local)
- Ask: Make the projector output window survive a page reload.

## Tasks
- [x] Inspect how projector output windows are opened, communicated with, and reconnected
- [x] Design and implement reload survival for projector output (`src/outputPage.ts` sessionStorage persistence + `src/ui/panels.ts` re-sync on `size`)
- [x] Run tests and type-check to verify

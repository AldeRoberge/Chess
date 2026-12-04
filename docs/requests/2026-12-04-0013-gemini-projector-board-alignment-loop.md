# Fix projector-to-chessboard alignment with fast iteration loop
- Agent: Gemini
- Time: 2026-12-04 00:13 (local)
- Ask: Build a fast, repeatable test-and-iteration loop for projector-to-chessboard alignment by capturing a real white-illuminated live frame + camToProj, writing fast Vitest unit/integration tests, iterating on board corner detection until it aligns tightly on the tilted piece-occupied board (ignoring the projector border), and verifying end-to-end in the live browser.

## Tasks
- [x] Phase 1: Capture real white-illuminated frame + camToProj from live browser (`http://localhost:5173/#/settings/projectors`) and save as local test fixture
- [x] Phase 1: Add fast Vitest unit/integration tests covering synthetic tilted/occluded boards and the captured live frame
- [x] Phase 1: Add a fast re-detect board action/hook in the calibration UI to iterate on step 3 quickly
- [ ] Phase 2: Mask out projector border using `invertH(camToProj)` and implement robust rotation-invariant board detection for tilted/piece-occupied boards + verify orientation (`a8, h8, h1, a1`)
- [ ] Phase 3: Run 2–3 consecutive live calibrations on `http://localhost:5173/#/settings/projectors`, toggle `Show grid` and `Outline board`, and screenshot `Calibration / Board Grid` and `Camera` preview to visually verify alignment
- [ ] Phase 3: Run `npm run typecheck` and `npm test`, update request log, and commit only edited files

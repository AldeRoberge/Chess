# Fix Calibrate projector page table overflow
- Agent: Gemini
- Time: 2026-12-03 23:09 (local)
- Ask: Fix the Calibrate projector page so its table fits within 1920x1080 without overflowing.

## Tasks
- [x] Inspect `src/ui/projectorCalibrationView.ts` and related CSS styles
- [x] Identify why the table overflows on 1920x1080
- [x] Update layout/styles so the table fits cleanly in 1920x1080 with no overflow
- [x] Verify with type-check/tests and visual/DOM check if possible (ran `npm run typecheck`, `npm run build`, and calibration vitest tests)

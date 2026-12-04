# Hide unmapped board buttons and highlight Start calibration
- Agent: Gemini
- Time: 2026-12-03 23:54 (local)
- Ask: When the board is not mapped yet, hide the buttons that require a mapped board instead of showing an error on click, and highlight the Start calibration button.

## Tasks
- [x] Update `src/ui/projectorCalibrate.ts` to hide `Illuminate board` and `Outline board` (and `Apply corners` when uncalibrated) until calibration/board mapping exists, and highlight `Start calibration` (`hot` class) when calibration/board mapping is needed.
- [x] Style `.projector-calibration-actions button.hot` in `src/style.css` so `Start calibration` stands out clearly as the primary action.
- [x] Add/update unit tests in `src/ui/wizard.test.ts` and run tests + `tsc --noEmit` + `vite build`.

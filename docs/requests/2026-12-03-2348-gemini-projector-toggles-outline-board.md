# Projector calibration toggles: Illuminate board, Show grid, and Outline board
- Agent: Gemini
- Time: 2026-12-03 23:48 (local)
- Ask: Make "Illuminate board" and "Show grid" independent toggles (both can be true), make "Illuminate board" illuminate only the game board, and add an "Outline board" toggle that highlights the board with cyan blue.

## Tasks
- [x] Read `src/ui/projectorCalibrate.ts` and `src/outputPage.ts` to understand current pattern commands and output rendering.
- [x] Support combined overlay command / flags in `CalibCmd`, `drawBoardGrid.ts`, and `outputPage.ts` so `illuminate` (white game board only), `grid` (focus/board grid), and `outline` (cyan blue board outline) can be toggled independently in any combination.
- [x] Update `ProjectorCalibrationView` and `openProjectorCalibration` to expose `illuminate`, `grid`, and `outline` as toggle buttons (`aria-pressed`), and send the combined command.
- [x] Run tests and typecheck, and rebuild `dist/chess`.

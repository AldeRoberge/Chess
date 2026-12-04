# Add shortcuts to outline board, highlight board, show detected table (grid)
- Agent: Gemini
- Time: 2026-12-03 23:11 (local)
- Ask: Add shortcuts to outline board, highlight board, and show detected table (grid).

## Tasks
- [x] Add `boardhighlight` command to `CalibCmd` (`src/ui/channel.ts`) and render it in `src/outputPage.ts` and `src/mapping/drawBoardGrid.ts`
- [x] Add quick-action buttons/toggles in `WorldPanel` (`src/ui/panels.ts`) for Outline board (`O`), Highlight board (`H`), and Detected table grid (`G`), plus keyboard shortcut handling when World panel is active
- [x] Add unit tests in `src/ui/panels.test.ts` covering the new controls and keyboard shortcuts
- [x] Run typecheck and tests to verify

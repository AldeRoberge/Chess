# Add ArUco 4x4_50 marker detection, printable sheet, and board orientation

- Agent: DeepSeek
- Time: 2026-12-03 23:30 (local)
- Ask: Add ArUco marker support for physical chessboard corner/orientation detection and live preview + printable marker sheet.

## Tasks
- [ ] Implement `src/vision/aruco.ts` (DICT_4X4_50 markers 0..7, adaptive threshold, quad extraction, Hamming decode, boardCornersFromAruco, printable SVG/HTML sheet)
- [ ] Show detected ArUco markers on live camera preview and add "Print ArUco markers" button in `src/ui/projectorCalibrationView.ts`
- [ ] Use `detectArucoMarkers` / `boardCornersFromAruco` in `src/ui/panels.ts` (`WorldPanel.calibrate`) before falling back to `AutoAligner`
- [ ] Add unit tests in `src/vision/aruco.test.ts`
- [ ] Run typecheck, Vitest suites, and production build, then commit and push to origin/main

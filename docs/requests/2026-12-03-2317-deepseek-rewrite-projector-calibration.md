# Rewrite projector calibration with multi-stage circle and shape sequence

- Agent: DeepSeek
- Time: 2026-12-03 23:17 (local)
- Ask: Rewrite projector calibration completely because the current square calibration does not work reliably; use a coarse-to-fine sequence (center circle to locate/measure projection, 4 smaller circles for homography, then triangles/checks to verify), study why the current calibration fails, and verify everything with tests, typecheck, and build.

## Tasks
- [x] Analyze why the current calibration fails in real-world projector+webcam setups
- [x] Design and implement multi-stage circle + triangle calibration (`circleCalibration.ts` / `squareCalibration.ts`)
- [x] Update `CalibCmd` (`src/ui/channel.ts`), `src/outputPage.ts`, and `src/ui/projectorCalibrationView.ts` to render circles and triangles
- [x] Update `src/ui/panels.ts` (`WorldPanel.calibrate`) to use the new calibration pipeline and pose/board estimation
- [x] Update/add regression tests (`circleCalibration.test.ts`, `panels.test.ts`, `sim/calibrationScene.ts`)
- [x] Run typecheck, Vitest suites, and production build, then commit and push to origin/main

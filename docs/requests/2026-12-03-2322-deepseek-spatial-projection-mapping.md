# Complete spatial projection mapping and calibration system

- Agent: DeepSeek
- Time: 2026-12-03 23:22 (local)
- Ask: Implement a complete automatic projector calibration and spatial projection mapping system with 3 coordinate spaces (board mm, camera px, projector px), sequential structured-light calibration with validation and mm error metrics, interactive board cell projection, and live diagnostics.

## Tasks
- [x] Create `src/mapping/spatialMapping.ts` with 3-space coordinate transforms (`boardMmToCam`, `camToProj`, `boardMmToProj`, `projToBoardMm`, `boardSqToMm`, `mmToBoardSq`), validation & mm error metrics (mean, RMS, max), and adaptive dot/shape placement
- [x] Add `requestVideoFrameCallback` support in `src/plugins/sources.ts` for actual webcam frame capture
- [x] Add interactive board cell highlight / projection overlay support (`highlightCell` in `CalibCmd` / `outputPage.ts` / `ProjectorCalibrationView`)
- [x] Enhance `ProjectorCalibrationView` & `WorldPanel.calibrate` with live mm alignment errors, calibration duration, confidence, projector coverage area, accepted/rejected correspondences, and automatic retry/refinement
- [x] Add comprehensive unit & integration tests (`src/mapping/spatialMapping.test.ts`)
- [x] Run `npm run typecheck`, Vitest suites, and `npm run build`, then commit and push to `origin/main`

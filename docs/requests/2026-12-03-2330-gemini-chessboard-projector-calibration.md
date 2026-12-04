# Physical chessboard detection and automatic projector calibration
- Agent: Gemini
- Time: 2026-12-03 23:30 (local)
- Ask: Implement physical chessboard detection (getUserMedia, OpenCV.js 7x7 corner grid / ArUco, local coordinate system, orientation resolution, board-to-camera homography, optional intrinsics/pose) and automatic projector calibration using sequential structured-light dot projection (black reference frame, 9-16 bright dots, stabilization, subtraction, thresholding + connected components, subpixel centroid, outlier rejection, RANSAC camera-to-projector homography).

## Tasks
- [x] Explore existing codebase (`package.json`, `src/`, camera/projector/calibration modules, tests)
- [x] Design and implement physical chessboard detection module & OpenCV.js integration (`src/vision/chessboardDetector.ts`)
- [x] Design and implement automatic projector calibration via sequential structured-light dot projection (`src/mapping/dotCalibration.ts`)
- [x] Integrate dot projection parameters (`r`, `projW`, `projH`) into `src/ui/channel.ts` and `src/outputPage.ts`
- [x] Add unit tests (`src/vision/chessboardDetector.test.ts`, `src/mapping/dotCalibration.test.ts`) and run type-check & test suite

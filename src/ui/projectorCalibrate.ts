import { boardProjection } from "../mapping/boardProjection";
import { detectProjectedBoardCorners } from "../mapping/projectedBoardDetect";
import { runColorSquareCalibration, type ColorSquareCalibPattern } from "../mapping/colorSquareCalibration";
import { fitHomographyRansac, runDotCalibration, type DotCalibPair, type DotCalibPattern } from "../mapping/dotCalibration";
import { estimateCalibrationPoses } from "../mapping/poseEstimate";
import { grabSettledFrame } from "../mapping/settledCapture";
import { createSpatialTransform, projectorCoverageInCamera, validateAlignmentMm } from "../mapping/spatialMapping";
import type { MappingConfig } from "../mapping/store";
import {
  correspondencesFromProjectedAruco,
  detectArucoMarkers,
  projectedArucoGrid,
  projectedArucoGrid3x2,
  type ProjectedArucoSpec,
} from "../vision/aruco";
import { checkCameraSignal } from "../vision/chessboardDetector";
import { applyH, solveHomography } from "../vision/homography";
import { findBoardCorners } from "../vision/findBoard";
import { cameraPoseFromBoard } from "../vision/boardPose";
import { TABLE_Y } from "../world/coords";
import { sqName, type GrayFrame, type Pt } from "../vision/types";
import type { CalibCmd } from "./channel";
import { ProjectorCalibrationView, type CameraFixControl } from "./projectorCalibrationView";
import { quadValid } from "./quadRules";

export interface ProjectorCalibrateOpts {
  index: number;
  cfg: MappingConfig;
  projSize: { w: number; h: number };
  host: HTMLElement;
  readFrame: () => GrayFrame | null;
  boardSeed: (frame: GrayFrame) => Pt[] | null;
  sendCalib: (cmd: CalibCmd) => void;
  setStatus: (text: string) => void;
  onSave: (poses?: ReturnType<typeof estimateCalibrationPoses>) => void;
  cameraFix?: CameraFixControl;
}

/** Opens the projector calibration modal for one head and saves the resulting camera/board mapping. */
export function openProjectorCalibration(opts: ProjectorCalibrateOpts): ProjectorCalibrationView | null {
  const { index: i, cfg, projSize, host, readFrame, boardSeed, sendCalib, setStatus, onSave, cameraFix } = opts;
  const p = cfg.projectors[i];
  if (!p || host.querySelector(".projector-calibration")) return null;
  const view = new ProjectorCalibrationView(p.id, readFrame, cameraFix);
  view.projectorFov.value = String(p.fovY);
  host.append(view.root);
  let closed = false;
  let pattern: CalibCmd["kind"] = "end";
  let patternSequence = 0;
  const show = (cmd: CalibCmd) => {
    const full = cmd.kind === "square" || cmd.kind === "circle" || cmd.kind === "triangle" || cmd.kind === "boardgrid" || cmd.kind === "boardoverlay" || cmd.kind === "cell" || cmd.kind === "dot" || cmd.kind === "aruco" || cmd.kind === "colorsquares"
      ? { ...cmd, projW: cmd.projW ?? projSize.w, projH: cmd.projH ?? projSize.h, head: i }
      : { ...cmd, head: i };
    pattern = full.kind;
    patternSequence++;
    const location = full.kind === "dot" ? ` at (${full.x.toFixed(1)}, ${full.y.toFixed(1)})` : "";
    view.addDetail(`Output #${patternSequence}: sending ${pattern}${location} to head ${i} (${p.id}).`);
    view.showPattern(full);
    sendCalib(full);
  };
  const capture = (settleMs: number, timeoutMs: number) => {
    const label = `Capture #${patternSequence} (${pattern})`;
    return grabSettledFrame(readFrame, () => closed, settleMs, timeoutMs, 2,
      (message) => view.addDetail(`${label}: ${message}`));
  };
  const logError = (stage: string, error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    view.addDetail(`${stage}: ${error instanceof Error ? `${error.name}: ` : ""}${message}`);
    if (error instanceof Error && error.stack) view.addDetail(error.stack.split("\n").slice(1).join("\n"));
    return message;
  };

  const toggles = { grid: false, illuminate: false, outline: false };
  const syncToggles = () => {
    view.grid.setAttribute("aria-pressed", String(toggles.grid));
    view.illuminate.setAttribute("aria-pressed", String(toggles.illuminate));
    view.outline.setAttribute("aria-pressed", String(toggles.outline));
  };
  const applyOverlay = () => {
    syncToggles();
    if (!toggles.grid && !toggles.illuminate && !toggles.outline) {
      show({ kind: "end" });
      view.setStatus("Projector overlay off.");
      return;
    }
    const cal = cfg.calibration[p.id];
    const ps = cal?.projSize ?? projSize;
    show({
      kind: "boardoverlay",
      boardToProj: cal?.boardToProj,
      illuminate: toggles.illuminate,
      grid: toggles.grid,
      outline: toggles.outline,
      projW: ps.w,
      projH: ps.h,
    });
    const active = [
      toggles.illuminate && "illuminate board",
      toggles.grid && "grid",
      toggles.outline && "cyan outline",
    ].filter(Boolean);
    view.setStatus(`Showing: ${active.join(" + ")}.`);
  };
  const resetToggles = () => {
    toggles.grid = false;
    toggles.illuminate = false;
    toggles.outline = false;
    syncToggles();
  };
  const hasUsableCalibration = () => {
    const cal = cfg.calibration[p.id];
    return !!cal && cal.camToProj.length === 9 && Number.isFinite(cal.rms) && cal.rms <= 12;
  };
  const syncButtonVisibility = () => {
    const cal = cfg.calibration[p.id];
    const hasCal = hasUsableCalibration();
    const hasBoard = !!cal?.boardToProj;
    view.illuminate.hidden = !hasBoard;
    view.outline.hidden = !hasBoard;
    view.detectBoard.hidden = !hasCal;
    view.applyBoard.hidden = !hasCal || view.getPoseInputs().corners.length !== 4;
    view.start.classList.toggle("hot", !hasCal || !hasBoard);
  };
  syncButtonVisibility();

  view.lines.onclick = () => { resetToggles(); show({ kind: "lines" }); view.setStatus("Showing mapping lines."); };
  view.illuminate.onclick = () => {
    if (!toggles.illuminate && !cfg.calibration[p.id]?.boardToProj) {
      view.setStatus("Board not mapped yet — run calibration or Apply corners first to illuminate only the board.");
      return;
    }
    toggles.illuminate = !toggles.illuminate;
    applyOverlay();
  };
  view.outline.onclick = () => {
    if (!toggles.outline && !cfg.calibration[p.id]?.boardToProj) {
      view.setStatus("Board not mapped yet — run calibration or Apply corners first to outline the board.");
      return;
    }
    toggles.outline = !toggles.outline;
    applyOverlay();
  };
  view.grid.onclick = () => {
    toggles.grid = !toggles.grid;
    applyOverlay();
  };
  const cleanupDebug = () => {
    const g = globalThis as Record<string, unknown>;
    if ((g.__chessCalibDebug as { projector?: string } | undefined)?.projector === p.id) {
      delete g.__chessCalibDebug;
    }
  };
  view.close.onclick = () => { closed = true; cleanupDebug(); show({ kind: "end" }); view.dispose(); };

  view.applyBoard.onclick = () => {
    const input = view.getPoseInputs(), calibration = cfg.calibration[p.id], frame = readFrame();
    if (!calibration || !hasUsableCalibration()) {
      view.setStatus("Run calibration first.");
      return;
    }
    if (!frame || input.width !== frame.width || input.height !== frame.height || !quadValid(input.corners)) {
      view.setStatus("Adjust the four board corners on the current camera preview.");
      return;
    }
    try {
      const h = boardProjection(input.corners, calibration.camToProj);
      const points = input.corners.map((c) => applyH(calibration.camToProj, c.x, c.y));
      if (!points.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y))) throw new Error("Corners project outside the valid mapping.");
      calibration.boardToProj = h;
      calibration.board = { cameraCorners: input.corners, projectorCorners: points, width: frame.width, height: frame.height, confidence: 1 };
      liveCorners = input.corners.map((c) => ({ ...c }));
      liveFrameSize = { w: frame.width, h: frame.height };
      liveCamToProj = calibration.camToProj.slice();
      const poses = updateWorldPreview("Updated");
      if (poses) {
        calibration.poses = poses;
        cfg.projectors[i] = { ...cfg.projectors[i], pos: poses.projector.pos, target: poses.projector.target, fovY: poses.projectorFov, aspect: projSize.w / projSize.h };
      }
      onSave(poses);
      view.showBoard(frame, input.corners);
      syncButtonVisibility();
      toggles.grid = true;
      applyOverlay();
      view.setStatus("Board corners applied.");
    } catch (error) {
      view.setStatus(`Invalid board corners: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const previous = cfg.calibration[p.id];
  if (previous && !hasUsableCalibration()) {
    view.setStatus(`Previous calibration unreliable (RMS ${previous.rms.toFixed(1)} px).`);
  }

  let liveCorners: Pt[] = previous?.board?.cameraCorners?.length === 4 ? previous.board.cameraCorners.map((c) => ({ ...c })) : [];
  let liveFrameSize: { w: number; h: number } | null = previous?.board ? { w: previous.board.width, h: previous.board.height } : null;
  let liveCamToProj: number[] = previous?.camToProj?.length === 9 ? previous.camToProj.slice() : [];

  const updateWorldPreview = (statusText?: string) => {
    const input = view.getPoseInputs();
    const corners = input.corners.length === 4 ? input.corners : liveCorners;
    const frame = readFrame();
    const w = input.corners.length === 4 ? input.width : (liveFrameSize?.w ?? frame?.width ?? input.width);
    const h = input.corners.length === 4 ? input.height : (liveFrameSize?.h ?? frame?.height ?? input.height);
    const camFov = Number.isFinite(input.cameraFov) && input.cameraFov >= 10 && input.cameraFov <= 170 ? input.cameraFov : 60;
    const projFov = Number.isFinite(input.projectorFov) && input.projectorFov >= 10 && input.projectorFov <= 170 ? input.projectorFov : p.fovY;
    const projAspect = projSize.w / projSize.h;

    if (corners.length === 4 && liveCamToProj.length === 9) {
      try {
        const poses = estimateCalibrationPoses(corners, w, h, liveCamToProj, camFov, projFov, projSize);
        view.setWorldState({
          camera: poses.camera,
          projector: poses.projector,
          cameraFov: poses.cameraFov,
          projectorFov: poses.projectorFov,
          cameraAspect: w / h,
          projAspect,
          cameraLabel: "Camera",
          projectorLabel: p.id,
          status: statusText,
        });
        return poses;
      } catch { /* fall through to partial pose */ }
    }

    let camPose = previous?.poses?.camera ?? null;
    if (corners.length === 4 && w > 0 && h > 0) {
      try {
        const est = cameraPoseFromBoard(corners, w, h, camFov);
        if ([...est.pos, ...est.target].every(Number.isFinite) && est.pos[1] > TABLE_Y) camPose = est;
      } catch { /* ignore */ }
    }
    const projPose = previous?.poses?.projector ?? (p.pos && p.target ? { pos: p.pos, target: p.target } : null);
    view.setWorldState({
      camera: camPose,
      projector: projPose,
      cameraFov: camFov,
      projectorFov: projFov,
      cameraAspect: w > 0 && h > 0 ? w / h : 4 / 3,
      projAspect,
      cameraLabel: camPose ? "Camera" : "Camera",
      projectorLabel: previous?.poses?.projector ? p.id : `${p.id} (saved)`,
      status: statusText,
    });
    return undefined;
  };

  view.setInputsChangedHandler(() => { updateWorldPreview(); syncButtonVisibility(); });
  view.setCellPickHandler((sq) => {
    const boardToProj = cfg.calibration[p.id]?.boardToProj;
    if (!boardToProj || view.start.disabled) return;
    show({ kind: "cell", boardToProj, sq, color: "#00ffaa" });
    view.setStatus(`Highlighting ${sqName(sq)}.`);
  });
  const showEditableBoard = (frame: GrayFrame, corners: Pt[]) => {
    const { width: w, height: h } = frame;
    view.showBoard(frame, quadValid(corners) ? corners : [
      { x: w * 0.25, y: h * 0.25 }, { x: w * 0.75, y: h * 0.25 },
      { x: w * 0.75, y: h * 0.75 }, { x: w * 0.25, y: h * 0.75 },
    ]);
  };
  {
    const initFrame = readFrame();
    if (initFrame && (liveFrameSize?.w !== initFrame.width || liveFrameSize?.h !== initFrame.height)) liveCorners = [];
    if (initFrame && liveCorners.length !== 4) {
      const seed = boardSeed(initFrame) ?? findBoardCorners(initFrame);
      if (seed && seed.length === 4) { liveCorners = seed; liveFrameSize = { w: initFrame.width, h: initFrame.height }; }
    }
    if (initFrame && hasUsableCalibration()) showEditableBoard(initFrame, liveCorners);
    syncButtonVisibility();
    updateWorldPreview(previous?.poses ? "Saved poses" : "Detecting…");
  }

  let lastBoardFrame: GrayFrame | null = null;
  const setButtonsDisabled = (disabled: boolean) => {
    view.start.disabled = disabled;
    view.grid.disabled = disabled;
    view.lines.disabled = disabled;
    view.illuminate.disabled = disabled;
    view.outline.disabled = disabled;
    view.detectBoard.disabled = disabled;
    view.applyBoard.disabled = disabled;
  };
  const fmtPt = (pt: Pt) => `(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`;

  const runBoardDetectionStep = async (
    camToProj: number[],
    ps: { w: number; h: number },
    fallbackFrame: GrayFrame,
  ): Promise<{ boardFrame: GrayFrame; corners: Pt[]; source: string; durationMs: number }> => {
    view.setStatus("Illuminating board to detect corners…");
    show({ kind: "white" });
    let boardFrame = fallbackFrame;
    try {
      boardFrame = await capture(550, 4000);
      if (closed) return { boardFrame, corners: [], source: "closed", durationMs: 0 };
    } catch (error) {
      if (closed) return { boardFrame, corners: [], source: "closed", durationMs: 0 };
      logError("White-frame capture failed", error);
      const latest = readFrame();
      boardFrame = latest ?? fallbackFrame;
      view.addDetail(`Board detection is using the ${latest ? "latest available" : "previous calibration"} frame.`);
    }
    lastBoardFrame = boardFrame;
    const signal = checkCameraSignal(boardFrame);
    view.addDetail(`Detecting board on ${boardFrame.width}x${boardFrame.height} frame (luma=${signal.min}..${signal.max}, mean=${signal.mean.toFixed(1)}, projector=${ps.w}x${ps.h}).`);
    const det = detectProjectedBoardCorners(boardFrame, { camToProj, projSize: ps, boardSeed });
    view.addDetail(`Board detector: source=${det.source}, corners=${det.corners.length}, time=${det.durationMs.toFixed(1)}ms${det.latticeRmsPx == null ? "" : `, lattice inliers=${det.inlierCount}, RMS=${det.latticeRmsPx.toFixed(2)}px`}.`);
    return { boardFrame, corners: det.corners, source: det.source, durationMs: det.durationMs };
  };

  view.detectBoard.onclick = async () => {
    const cal = cfg.calibration[p.id];
    if (!cal || cal.camToProj.length !== 9 || !Number.isFinite(cal.rms) || cal.rms > 12) {
      view.setStatus("Run full calibration first.");
      return;
    }
    const initial = readFrame();
    if (!initial) {
      view.setStatus("No live camera frame.");
      return;
    }
    resetToggles();
    view.clearBoardCorners();
    setButtonsDisabled(true);
    try {
      const ps = cal.projSize ?? projSize;
      const det = await runBoardDetectionStep(cal.camToProj, ps, initial);
      if (closed) return;
      const { boardFrame, corners, source, durationMs } = det;
      view.addDetail(`Re-detect board (${source}, ${durationMs.toFixed(1)}ms): ${corners.length === 4 ? corners.map(fmtPt).join(" ") : "not available"}`);
      if (corners.length === 4) {
        liveCorners = corners.map((c) => ({ ...c }));
        liveFrameSize = { w: boardFrame.width, h: boardFrame.height };
      }
      showEditableBoard(boardFrame, corners);
      liveCamToProj = cal.camToProj.slice();
      view.setCoverage(projectorCoverageInCamera(cal.camToProj, ps.w, ps.h));
      const projectedCorners = corners.map((c) => applyH(cal.camToProj, c.x, c.y));
      let boardToProj: number[] | undefined;
      try { if (quadValid(corners)) boardToProj = boardProjection(corners, cal.camToProj); } catch { /* invalid quad */ }
      const boardMapping = boardToProj && projectedCorners.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y))
        ? { cameraCorners: corners.map((c) => ({ ...c })), projectorCorners: projectedCorners, width: boardFrame.width, height: boardFrame.height, confidence: source.startsWith("auto:") ? 0.9 : 0.7 }
        : undefined;
      const input = view.getPoseInputs();
      let poses = cal.poses;
      try {
        poses = estimateCalibrationPoses(corners, boardFrame.width, boardFrame.height, cal.camToProj, input.cameraFov, input.projectorFov, ps);
      } catch { /* 3D pose optional */ }
      updateWorldPreview(poses ? "Calibrated" : "Board unmapped");
      cfg.calibration[p.id] = { ...cal, board: boardMapping, boardToProj, poses };
      if (poses) cfg.projectors[i] = { ...cfg.projectors[i], pos: poses.projector.pos, target: poses.projector.target, fovY: poses.projectorFov, aspect: ps.w / ps.h };
      onSave(poses);
      syncButtonVisibility();
      if (boardMapping) {
        toggles.grid = true;
        applyOverlay();
        const msg = `Board detected (${source}, ${durationMs.toFixed(0)}ms) · showing grid.`;
        setStatus(msg); view.setStatus(msg);
      } else {
        show({ kind: "end" });
        const msg = `Board detection failed (${source}). Drag the corners, then select Apply corners.`;
        setStatus(msg); view.setStatus(msg);
      }
    } catch (error) {
      if (!closed) {
        const message = logError("Board re-detection failed", error);
        const status = `Board detection failed: ${message}`;
        view.setStatus(status);
        setStatus(status);
        show({ kind: "end" });
      }
    } finally {
      if (!closed) setButtonsDisabled(false);
    }
  };

  const frameToPngDataUrl = (frame: GrayFrame | null): string | null => {
    if (!frame || typeof document === "undefined") return null;
    const cv = document.createElement("canvas");
    cv.width = frame.width;
    cv.height = frame.height;
    const ctx = cv.getContext("2d");
    if (!ctx) return null;
    const img = ctx.createImageData(frame.width, frame.height);
    if (frame.rgba && frame.rgba.length === frame.width * frame.height * 4) img.data.set(frame.rgba);
    else for (let k = 0; k < frame.data.length; k++) { const v = frame.data[k]; img.data[k * 4] = v; img.data[k * 4 + 1] = v; img.data[k * 4 + 2] = v; img.data[k * 4 + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL("image/png");
  };
  (globalThis as Record<string, unknown>).__chessCalibDebug = {
    projector: p.id,
    getLastBoardFramePng: () => frameToPngDataUrl(lastBoardFrame),
    getLiveFramePng: () => frameToPngDataUrl(readFrame()),
    getCalibration: () => cfg.calibration[p.id] ?? null,
    getProjSize: () => projSize,
    showWhite: () => show({ kind: "white" }),
    showEnd: () => show({ kind: "end" }),
    redetectBoard: () => { view.detectBoard.click(); },
  };

  view.start.onclick = async () => {
    resetToggles();
    view.clearBoardCorners();
    view.clearDetails();
    patternSequence = 0;
    setButtonsDisabled(true);
    const io = {
      show: (cmd: DotCalibPattern) => show(cmd),
      grab: () => capture(500, 4500),
    };
    setStatus(`Calibrating ${p.id}…`);
    view.setStatus("Checking camera signal…");
    view.addDetail(`Start calibration for projector "${p.id}" (projSize=${projSize.w}x${projSize.h})`);
    let stage = "Checking camera signal";
    try {
      const initial = readFrame();
      if (!initial) throw new Error("No live camera frame. Check camera connection.");
      const sig = checkCameraSignal(initial);
      view.addDetail(`Camera frame: ${initial.width}x${initial.height} src="${initial.source ?? "unknown"}" luma=[${sig.min}..${sig.max}] mean=${sig.mean.toFixed(1)} ok=${sig.ok}`);
      if (!sig.ok) throw new Error(sig.error ?? "Camera video feed has no signal.");
      liveFrameSize = { w: initial.width, h: initial.height };
      if (view.getPoseInputs().corners.length !== 4 && liveCorners.length !== 4) {
        stage = "Finding initial board corners";
        const configuredSeed = boardSeed(initial);
        const seed = configuredSeed ?? findBoardCorners(initial);
        view.addDetail(`Initial board seed: ${seed?.length === 4 ? `${configuredSeed ? "configured" : "camera-detected"} ${seed.map(fmtPt).join(" ")}` : "none"}.`);
        if (seed && seed.length === 4) liveCorners = seed;
      }
      updateWorldPreview("Detecting…");

      let arucoFrame = initial;
      let camToProj: number[] = [];
      let rmsError = Infinity;
      let usedCount = 0;
      let totalCount = 12;
      let calibMethod = "ColorSquares";
      let inlierPairs: { proj: Pt; cam: Pt }[] = [];

      // 1. Color-square calibration (2 frames x 6 colored squares = 12 points) when color RGBA is available
      if (initial.rgba && initial.rgba.length === initial.width * initial.height * 4) {
        stage = "Color-square calibration";
        view.setStatus("Projecting colored calibration squares…");
        view.addDetail("Running 2-frame colored-square calibration (Red, Green, Blue, Yellow, Cyan, Magenta)...");
        const csRes = await runColorSquareCalibration(
          {
            show: (cmd: ColorSquareCalibPattern) => show(cmd),
            grab: () => capture(550, 4500),
          },
          projSize,
          {
            inlierThresholdPx: 8.0,
            minInliers: 6,
            onStep: (step) => {
              arucoFrame = step.lit;
              view.showDifference(step.dark, step.lit, step.detected[0]?.cam ?? null);
              view.addDetail(`Color frame ${step.frameIndex}/${step.totalFrames}: detected ${step.detected.length}/${step.specs.length}`);
              for (const d of step.detected) {
                view.addDetail(`  [${d.color}] proj=${fmtPt(d.proj)} -> cam=${fmtPt(d.cam)} area=${d.area} peak=${d.peak.toFixed(1)}`);
              }
              for (const m of step.missed) {
                view.addDetail(`  [${m.color}] proj=${fmtPt(m.proj)} -> MISSED (${m.reason})`);
              }
            },
          },
        );
        if (closed) return;
        camToProj = csRes.camToProj;
        rmsError = csRes.rmsError;
        usedCount = csRes.inliers.length;
        totalCount = csRes.totalSquares;
        inlierPairs = csRes.inliers.map((x) => ({ proj: x.proj, cam: x.cam }));
        view.addDetail(`ColorSquares RANSAC: ${csRes.inliers.length}/${csRes.totalSquares} inliers, ${csRes.outliers.length} outliers, RMS=${Number.isFinite(rmsError) ? rmsError.toFixed(2) : "Infinity"}px (${(csRes.durationMs / 1000).toFixed(2)}s)`);
        for (const outlier of csRes.outliers) {
          view.addDetail(`  Color outlier [${outlier.color}]: proj=${fmtPt(outlier.proj)} cam=${fmtPt(outlier.cam)}.`);
        }
        if (camToProj.length === 9 && Number.isFinite(rmsError) && rmsError <= 12) {
          liveCamToProj = camToProj.slice();
          updateWorldPreview("ColorSquares fit");
        }
      } else view.addDetail("Skipping colored squares because the camera frame has no usable RGBA data.");

      // 2. If color squares didn't yield a valid homography, try multi-scale projected ArUco
      if (!camToProj.length || !Number.isFinite(rmsError) || rmsError > 12) {
        stage = "ArUco calibration";
        view.addDetail("Trying ArUco because the color-square stage did not produce a usable fit.");
        calibMethod = "ArUco";
        const arucoSpecsList: { label: string; specs: ProjectedArucoSpec[] }[] = [
          { label: "6-marker medium", specs: projectedArucoGrid3x2(projSize.w, projSize.h, 0.11) },
          { label: "compact medium", specs: projectedArucoGrid(projSize.w, projSize.h, { scale: 0.11, inset: 0.34 }) },
          { label: "shifted medium", specs: projectedArucoGrid(projSize.w, projSize.h, { scale: 0.105, inset: 0.36, offsetX: 0.06, offsetY: -0.05 }) },
        ];
        const allArucoPairs: { proj: Pt; cam: Pt }[] = [];
        const seenMarkerIds = new Set<number>();
        let bootstrapAdded = false;

        for (let ai = 0; ai < arucoSpecsList.length; ai++) {
          const attempt = arucoSpecsList[ai];
          const specs = attempt.specs;
          view.addDetail(`ArUco "${attempt.label}": ${specs.map((s) => `id=${s.id}@(${Math.round(s.x)},${Math.round(s.y)}) s=${s.size}`).join(", ")}`);
          show({ kind: "aruco", markers: specs, projW: projSize.w, projH: projSize.h });
          view.setStatus(`Projecting ArUco (${attempt.label})…`);
          arucoFrame = await capture(600, 4500);
          if (closed) return;
          let aSig = checkCameraSignal(arucoFrame);
          let detected = detectArucoMarkers(arucoFrame, { allowedIds: [0, 1, 2, 3, 4, 5], maxHamming: 1 });
          if (detected.length === 0) {
            // Give camera exposure / focus one extra settle pass before giving up on this layout.
            arucoFrame = await capture(450, 3000);
            if (closed) return;
            aSig = checkCameraSignal(arucoFrame);
            detected = detectArucoMarkers(arucoFrame, { allowedIds: [0, 1, 2, 3, 4, 5], maxHamming: 1 });
          }
          view.addDetail(`  frame luma=[${aSig.min}..${aSig.max}] mean=${aSig.mean.toFixed(1)} -> detected ${detected.length} marker(s)`);
          for (const m of detected) {
            view.addDetail(`    id=${m.id} hamming=${m.hamming} center=${fmtPt(m.center)} corners=[${m.corners.map(fmtPt).join(" ")}]`);
            seenMarkerIds.add(m.id);
          }
          const pairs = correspondencesFromProjectedAruco(detected, specs);
          allArucoPairs.push(...pairs);

          if (!bootstrapAdded && detected.length >= 1 && seenMarkerIds.size < 4) {
            const m = detected[0];
            const spec = specs.find((s) => s.id === m.id);
            if (spec) {
              try {
                const half = spec.size / 2;
                const hRough = solveHomography(m.corners, [
                  { x: spec.x - half, y: spec.y - half },
                  { x: spec.x + half, y: spec.y - half },
                  { x: spec.x + half, y: spec.y + half },
                  { x: spec.x - half, y: spec.y + half },
                ]);
                const camTargets = [
                  { id: 0, x: arucoFrame.width * 0.3, y: arucoFrame.height * 0.3 },
                  { id: 1, x: arucoFrame.width * 0.7, y: arucoFrame.height * 0.3 },
                  { id: 2, x: arucoFrame.width * 0.7, y: arucoFrame.height * 0.7 },
                  { id: 3, x: arucoFrame.width * 0.3, y: arucoFrame.height * 0.7 },
                ];
                const guidedSpecs: ProjectedArucoSpec[] = camTargets
                  .map((t) => ({ id: t.id, ...applyH(hRough, t.x, t.y), size: spec.size }))
                  .filter((p) => p.x > spec.size && p.x < projSize.w - spec.size && p.y > spec.size && p.y < projSize.h - spec.size);
                if (guidedSpecs.length >= 2) {
                  bootstrapAdded = true;
                  arucoSpecsList.splice(ai + 1, 0, { label: "camera-guided", specs: guidedSpecs });
                  view.addDetail(`  Bootstrapped ${guidedSpecs.length} camera-guided markers from id=${m.id}.`);
                }
              } catch { /* ignore */ }
            }
          }

          if (seenMarkerIds.size >= 3 && allArucoPairs.length >= 12) break;
        }

        totalCount = allArucoPairs.length;
        if (seenMarkerIds.size >= 2 && allArucoPairs.length >= 8) {
          const dotLike: DotCalibPair[] = allArucoPairs.map((pair) => ({
            proj: pair.proj,
            cam: pair.cam,
            detection: { center: pair.cam, area: 100, peak: 200, meanStrength: 200, clipped: false, compactness: 1 },
          }));
          const fit = fitHomographyRansac(dotLike, { inlierThresholdPx: 8.0, minInliers: 6 });
          camToProj = fit.camToProj;
          rmsError = fit.rmsError;
          usedCount = fit.inliers.length;
          inlierPairs = fit.inliers.map((x) => ({ proj: x.proj, cam: x.cam }));
          view.addDetail(`ArUco RANSAC: ${fit.inliers.length}/${allArucoPairs.length} inliers, ${fit.outliers.length} outliers, RMS=${Number.isFinite(rmsError) ? rmsError.toFixed(2) : "Infinity"}px`);
          if (camToProj.length === 9 && Number.isFinite(rmsError) && rmsError <= 12) {
            liveCamToProj = camToProj.slice();
            updateWorldPreview("ArUco fit");
          }
        } else {
          view.addDetail(`ArUco insufficient (${seenMarkerIds.size} unique markers, ${allArucoPairs.length} corners); falling back to 12-dot scan.`);
        }
      }

      // 3. Final fallback: 12-dot sequential scan
      if (!camToProj.length || !Number.isFinite(rmsError) || rmsError > 12) {
        stage = "Dot calibration";
        view.addDetail("Trying sequential dots because the ArUco stage did not produce a usable fit.");
        calibMethod = "Dots";
        view.setStatus("Running 12-dot calibration…");
        const out = await runDotCalibration(io, projSize, {
          cols: 4,
          rows: 3,
          inlierThresholdPx: 6.0,
          minInliers: 6,
          onStep: (step) => {
            view.showDifference(step.dark, step.lit, step.detection?.center ?? null);
            if (step.detection) {
              const d = step.detection;
              view.addDetail(`Dot ${step.index}/${step.total} proj=${fmtPt(step.proj)} -> cam=${fmtPt(d.center)} area=${d.area} peak=${d.peak.toFixed(1)} mean=${d.meanStrength.toFixed(1)} compact=${d.compactness.toFixed(2)} clipped=${d.clipped}`);
            } else {
              view.addDetail(`Dot ${step.index}/${step.total} proj=${fmtPt(step.proj)} -> REJECTED (${step.rejectReason ?? "missed"})`);
            }
            const msg = step.detection
              ? `Dot ${step.index}/${step.total}: (${Math.round(step.detection.center.x)}, ${Math.round(step.detection.center.y)})`
              : `Dot ${step.index}/${step.total}: ${step.rejectReason ?? "missed"}`;
            view.setStatus(msg);
            setStatus(msg);
          },
        });
        if (closed) return;
        camToProj = out.camToProj;
        rmsError = out.rmsError;
        usedCount = out.inliers.length;
        totalCount = out.totalDots;
        inlierPairs = out.inliers.map((x) => ({ proj: x.proj, cam: x.cam }));
        view.addDetail(`Dot RANSAC: inliers=${out.inliers.length}/${out.totalDots}, outliers=${out.outliers.length}, rejected=${out.rejectedDetections.length}, RMS=${Number.isFinite(out.rmsError) ? out.rmsError.toFixed(2) : "Infinity"}px (${(out.durationMs / 1000).toFixed(2)}s)`);
        if (camToProj.length === 9 && Number.isFinite(rmsError) && rmsError <= 12) {
          liveCamToProj = camToProj.slice();
          updateWorldPreview("Dots fit");
        }
        for (const o of out.outliers) {
          const mapped = camToProj.length === 9 ? applyH(camToProj, o.cam.x, o.cam.y) : null;
          const errPx = mapped ? Math.hypot(mapped.x - o.proj.x, mapped.y - o.proj.y).toFixed(1) : "?";
          view.addDetail(`  Dot outlier: proj=${fmtPt(o.proj)} cam=${fmtPt(o.cam)} err=${errPx}px`);
        }
      }

      if (!camToProj.length || !Number.isFinite(rmsError) || rmsError > 12) {
        const msg = `Calibration failed (${calibMethod}: ${usedCount}/${totalCount}, RMS ${Number.isFinite(rmsError) ? rmsError.toFixed(1) : "∞"} px).`;
        view.addDetail(`FAILED: ${msg}`);
        setStatus(msg); view.setStatus(msg);
        return;
      }

      view.addDetail(`camToProj = [${camToProj.map((v) => v.toFixed(5)).join(", ")}]`);

      // 3. Illuminate the projection plane in white and automatically detect the chessboard corners
      stage = "Detecting the board under white illumination";
      const input = view.getPoseInputs();
      const det = await runBoardDetectionStep(camToProj, projSize, arucoFrame);
      if (closed) return;
      const boardFrame = det.boardFrame;
      const boardCorners = det.corners;
      const cornerSource = det.source;
      stage = "Mapping board corners to the projector";
      view.addDetail(`Board corners (${cornerSource}, ${det.durationMs.toFixed(1)}ms): ${boardCorners.length === 4 ? boardCorners.map(fmtPt).join(" ") : "not available"}`);
      if (boardCorners.length === 4) {
        liveCorners = boardCorners.map((c) => ({ ...c }));
        liveFrameSize = { w: boardFrame.width, h: boardFrame.height };
      }
      showEditableBoard(boardFrame, boardCorners);
      liveCamToProj = camToProj.slice();

      view.setCoverage(projectorCoverageInCamera(camToProj, projSize.w, projSize.h));
      const corners = boardCorners;
      const projectedCorners = corners.map((c) => applyH(camToProj, c.x, c.y));
      let boardToProj: number[] | undefined;
      try { if (quadValid(corners)) boardToProj = boardProjection(corners, camToProj); }
      catch (error) { logError("Board homography failed", error); }

      const boardMapping = boardToProj && projectedCorners.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y))
        ? { cameraCorners: corners.map((c) => ({ ...c })), projectorCorners: projectedCorners, width: boardFrame.width, height: boardFrame.height, confidence: cornerSource.startsWith("auto:") ? 0.9 : 0.7 }
        : undefined;
      view.addDetail(boardMapping
        ? `Projector board corners (a8, h8, h1, a1): ${projectedCorners.map(fmtPt).join(" ")}.`
        : "Board mapping unavailable: four valid camera corners and finite projected corners are required.");

      if (corners.length === 4) {
        try {
          const spatial = createSpatialTransform(corners, camToProj);
          const report = validateAlignmentMm(spatial, inlierPairs, 2.0);
          view.addDetail(`Fit residuals in board coordinates: n=${report.count}, RMS=${report.rmsMm.toFixed(2)}mm, max=${report.maxMm.toFixed(2)}mm, within 2mm RMS=${report.passed}.`);
        } catch (error) { logError("Board alignment check failed", error); }
      }

      let poses: ReturnType<typeof estimateCalibrationPoses> | undefined;
      try {
        poses = estimateCalibrationPoses(corners, arucoFrame.width, arucoFrame.height, camToProj, input.cameraFov, input.projectorFov, projSize);
      } catch (error) { logError("3D pose estimation failed", error); }
      view.addDetail(`3D pose ${poses ? "estimated" : "unavailable"} (camera FOV=${input.cameraFov}°, projector FOV=${input.projectorFov}°).`);
      updateWorldPreview(poses ? "Calibrated" : "Board unmapped");

      stage = "Saving projector calibration";
      view.addDetail(`Saving calibration for ${p.id} (method=${calibMethod}, board mapped=${Boolean(boardMapping)}, 3D pose=${Boolean(poses)}).`);
      cfg.calibration[p.id] = { camToProj, rms: rmsError, projSize, board: boardMapping, boardToProj, poses };
      if (poses) cfg.projectors[i] = { ...cfg.projectors[i], pos: poses.projector.pos, target: poses.projector.target, fovY: poses.projectorFov, aspect: projSize.w / projSize.h };
      onSave(poses);
      syncButtonVisibility();

      const boardNote = boardMapping ? "Board mapped" : "Drag the corners, then select Apply corners";
      const msg = `Calibrated (${calibMethod}): ${usedCount}/${totalCount} · ${rmsError.toFixed(2)} px RMS · ${boardNote}.`;
      view.addDetail(msg);
      setStatus(msg); view.setStatus(msg);
    } catch (error) {
      if (!closed) {
        const msg = logError(stage, error);
        setStatus(`${stage} failed: ${msg}`); view.setStatus(`${stage} failed: ${msg}`);
      }
    } finally {
      if (!closed) {
        show({ kind: "end" });
        setButtonsDisabled(false);
      }
    }
  };
  queueMicrotask(() => {
    if (!closed && !view.start.disabled && !hasUsableCalibration()) view.start.click();
  });
  return view;
}

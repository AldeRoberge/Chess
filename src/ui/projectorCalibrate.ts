import { boardProjection } from "../mapping/boardProjection";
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
import { sqName, type GrayFrame, type Pt } from "../vision/types";
import type { CalibCmd } from "./channel";
import { ProjectorCalibrationView, type CameraFixControl } from "./projectorCalibrationView";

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
  const show = (cmd: CalibCmd) => {
    const full = cmd.kind === "square" || cmd.kind === "circle" || cmd.kind === "triangle" || cmd.kind === "boardgrid" || cmd.kind === "boardoverlay" || cmd.kind === "cell" || cmd.kind === "dot" || cmd.kind === "aruco" || cmd.kind === "colorsquares"
      ? { ...cmd, projW: cmd.projW ?? projSize.w, projH: cmd.projH ?? projSize.h, head: i }
      : { ...cmd, head: i };
    view.showPattern(full);
    sendCalib(full);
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
  const syncButtonVisibility = () => {
    const cal = cfg.calibration[p.id];
    const hasCal = !!cal && Number.isFinite(cal.rms) && cal.rms <= 8;
    const hasBoard = !!cal?.boardToProj;
    view.illuminate.hidden = !hasBoard;
    view.outline.hidden = !hasBoard;
    view.applyBoard.hidden = !hasCal;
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
  view.close.onclick = () => { closed = true; show({ kind: "end" }); view.dispose(); };

  view.applyBoard.onclick = () => {
    const input = view.getPoseInputs(), calibration = cfg.calibration[p.id], frame = readFrame();
    if (!calibration || !Number.isFinite(calibration.rms) || calibration.rms > 8) {
      view.setStatus("Run calibration first.");
      return;
    }
    if (!frame || input.corners.length !== 4 || input.width !== frame.width || input.height !== frame.height) {
      view.setStatus("Mark 4 corners (a8, h8, h1, a1) or place ArUco markers 0–3.");
      return;
    }
    try {
      const h = boardProjection(input.corners, calibration.camToProj);
      const points = input.corners.map((c) => applyH(calibration.camToProj, c.x, c.y));
      calibration.boardToProj = h;
      calibration.board = { cameraCorners: input.corners, projectorCorners: points, width: frame.width, height: frame.height, confidence: 1 };
      onSave();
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
  if (previous && (!Number.isFinite(previous.rms) || previous.rms > 8)) {
    view.setStatus(`Previous calibration unreliable (RMS ${previous.rms.toFixed(1)} px).`);
  }

  view.start.onclick = async () => {
    resetToggles();
    view.clearDetails();
    view.start.disabled = true; view.grid.disabled = true; view.lines.disabled = true; view.illuminate.disabled = true; view.outline.disabled = true; view.applyBoard.disabled = true;
    const fmtPt = (pt: Pt) => `(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`;
    const io = {
      show: (cmd: DotCalibPattern) => show(cmd),
      grab: () => grabSettledFrame(readFrame, () => closed, 250, 2200, 2),
    };
    setStatus(`Calibrating ${p.id}…`);
    view.setStatus("Checking camera signal…");
    view.addDetail(`Start calibration for projector "${p.id}" (projSize=${projSize.w}x${projSize.h})`);
    try {
      const initial = readFrame();
      if (!initial) throw new Error("No live camera frame. Check camera connection.");
      const sig = checkCameraSignal(initial);
      view.addDetail(`Camera frame: ${initial.width}x${initial.height} src="${initial.source ?? "unknown"}" luma=[${sig.min}..${sig.max}] mean=${sig.mean.toFixed(1)} ok=${sig.ok}`);
      if (!sig.ok) throw new Error(sig.error ?? "Camera video feed has no signal.");

      let arucoFrame = initial;
      let camToProj: number[] = [];
      let rmsError = Infinity;
      let usedCount = 0;
      let totalCount = 12;
      let calibMethod = "ColorSquares";
      let inlierPairs: { proj: Pt; cam: Pt }[] = [];

      // 1. Color-square calibration (2 frames x 6 colored squares = 12 points) when color RGBA is available
      if (initial.rgba && initial.rgba.length === initial.width * initial.height * 4) {
        view.setStatus("Projecting colored calibration squares…");
        view.addDetail("Running 2-frame colored-square calibration (Red, Green, Blue, Yellow, Cyan, Magenta)...");
        const csRes = await runColorSquareCalibration(
          {
            show: (cmd: ColorSquareCalibPattern) => show(cmd),
            grab: () => grabSettledFrame(readFrame, () => closed, 300, 2200, 2),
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
      }

      // 2. If color squares didn't yield a valid homography, try multi-scale projected ArUco
      if (!camToProj.length || !Number.isFinite(rmsError) || rmsError > 12) {
        calibMethod = "ArUco";
        const arucoSpecsList: { label: string; specs: ProjectedArucoSpec[] }[] = [
          { label: "6-marker small", specs: projectedArucoGrid3x2(projSize.w, projSize.h, 0.085) },
          { label: "compact small", specs: projectedArucoGrid(projSize.w, projSize.h, { scale: 0.09, inset: 0.34 }) },
          { label: "shifted small", specs: projectedArucoGrid(projSize.w, projSize.h, { scale: 0.085, inset: 0.36, offsetX: 0.06, offsetY: -0.05 }) },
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
          arucoFrame = await grabSettledFrame(readFrame, () => closed, 300, 2200, 2);
          if (closed) return;
          const aSig = checkCameraSignal(arucoFrame);
          const detected = detectArucoMarkers(arucoFrame, { allowedIds: [0, 1, 2, 3, 4, 5], maxHamming: 1 });
          view.addDetail(`  frame luma=[${aSig.min}..${aSig.max}] mean=${aSig.mean.toFixed(1)} -> detected ${detected.length} marker(s)`);
          for (const m of detected) {
            view.addDetail(`    id=${m.id} hamming=${m.hamming} center=${fmtPt(m.center)} corners=[${m.corners.map(fmtPt).join(" ")}]`);
            seenMarkerIds.add(m.id);
          }
          const pairs = correspondencesFromProjectedAruco(detected, specs);
          allArucoPairs.push(...pairs);

          if (!bootstrapAdded && detected.length >= 1 && seenMarkerIds.size < 3) {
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
        } else {
          view.addDetail(`ArUco insufficient (${seenMarkerIds.size} unique markers, ${allArucoPairs.length} corners); falling back to 12-dot scan.`);
        }
      }

      // 3. Final fallback: 12-dot sequential scan
      if (!camToProj.length || !Number.isFinite(rmsError) || rmsError > 12) {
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

      // 3. Board corners: use manually clicked corners or boardSeed
      const input = view.getPoseInputs();
      const manual = input.corners.length === 4 && input.width === arucoFrame.width && input.height === arucoFrame.height;
      const seed = boardSeed(arucoFrame);
      const boardCorners = manual ? input.corners : (seed ?? []);
      view.addDetail(`Board corners (${manual ? "manual" : seed ? "boardSeed" : "none"}): ${boardCorners.length === 4 ? boardCorners.map(fmtPt).join(" ") : "not available"}`);
      if (boardCorners.length === 4) view.showBoard(arucoFrame, boardCorners);

      view.setCoverage(projectorCoverageInCamera(camToProj, projSize.w, projSize.h));
      const corners = boardCorners;
      const projectedCorners = corners.map((c) => applyH(camToProj, c.x, c.y));
      let boardToProj: number[] | undefined;
      try { if (corners.length === 4) boardToProj = boardProjection(corners, camToProj); } catch { /* invalid quad */ }

      const boardMapping = boardToProj && projectedCorners.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y))
        ? { cameraCorners: corners.map((c) => ({ ...c })), projectorCorners: projectedCorners, width: arucoFrame.width, height: arucoFrame.height, confidence: manual ? 1 : 0.7 }
        : undefined;

      if (corners.length === 4) {
        try {
          const spatial = createSpatialTransform(corners, camToProj);
          validateAlignmentMm(spatial, inlierPairs, 2.0);
        } catch { /* ignore */ }
      }
      if (boardToProj) {
        const b2p = boardToProj;
        view.setCellPickHandler((sq) => {
          show({ kind: "cell", boardToProj: b2p, sq, color: "#00ffaa" });
          view.setStatus(`Highlighting ${sqName(sq)}.`);
        });
      }

      let poses: ReturnType<typeof estimateCalibrationPoses> | undefined;
      try {
        poses = estimateCalibrationPoses(corners, arucoFrame.width, arucoFrame.height, camToProj, input.cameraFov, input.projectorFov, projSize);
      } catch { /* 3D pose optional */ }

      cfg.calibration[p.id] = { camToProj, rms: rmsError, projSize, board: boardMapping, boardToProj, poses };
      if (poses) cfg.projectors[i] = { ...cfg.projectors[i], pos: poses.projector.pos, target: poses.projector.target, fovY: poses.projectorFov, aspect: projSize.w / projSize.h };
      onSave(poses);
      syncButtonVisibility();

      const boardNote = boardMapping ? "Board mapped" : "Click 4 board corners to map board";
      const msg = `Calibrated (${calibMethod}): ${usedCount}/${totalCount} · ${rmsError.toFixed(2)} px RMS · ${boardNote}.`;
      setStatus(msg); view.setStatus(msg);
    } catch (error) {
      if (!closed) {
        const msg = error instanceof Error ? error.message : String(error);
        setStatus(msg); view.setStatus(msg);
      }
    } finally {
      if (!closed) {
        show({ kind: "end" });
        view.start.disabled = false; view.grid.disabled = false; view.lines.disabled = false; view.illuminate.disabled = false; view.outline.disabled = false; view.applyBoard.disabled = false;
      }
    }
  };
  queueMicrotask(() => {
    if (!closed && !view.start.disabled) view.start.click();
  });
  return view;
}

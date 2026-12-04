import { boardProjection } from "../mapping/boardProjection";
import { runCircleCalibration, type CircleCalibPattern } from "../mapping/circleCalibration";
import { estimateCalibrationPoses } from "../mapping/poseEstimate";
import { grabSettledFrame } from "../mapping/settledCapture";
import { createSpatialTransform, projectorCoverageInCamera, validateAlignmentMm } from "../mapping/spatialMapping";
import type { MappingConfig } from "../mapping/store";
import { FRAME_H, FRAME_W } from "../sim/rigs";
import { applyH } from "../vision/homography";
import { sqName, type GrayFrame, type Pt } from "../vision/types";
import { AutoAligner } from "./autoAlign";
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
    const full = cmd.kind === "square" || cmd.kind === "circle" || cmd.kind === "triangle" || cmd.kind === "boardgrid" || cmd.kind === "cell"
      ? { ...cmd, projW: cmd.projW ?? projSize.w, projH: cmd.projH ?? projSize.h, head: i }
      : { ...cmd, head: i };
    view.showPattern(full);
    sendCalib(full);
  };
  view.lines.onclick = () => { show({ kind: "lines" }); view.setStatus("Showing the sampled projector region. These lines are not yet aligned to a measured table or board."); };
  view.illuminate.onclick = () => { show({ kind: "white" }); view.setStatus("White light is on. Mark the four board corners in the camera view in order a8, h8, h1, a1."); };
  view.applyBoard.onclick = () => {
    const input = view.getPoseInputs(), calibration = cfg.calibration[p.id], frame = readFrame();
    if (!calibration || !Number.isFinite(calibration.rms) || calibration.rms > 5) { view.setStatus("Run a successful camera-to-projector calibration first."); return; }
    if (!frame || input.corners.length !== 4 || input.width !== frame.width || input.height !== frame.height) { view.setStatus("Mark all four board corners in the live camera view first, in order a8, h8, h1, a1."); return; }
    try {
      const ps = calibration.projSize ?? projSize;
      const h = boardProjection(input.corners, calibration.camToProj), points = input.corners.map(c => applyH(calibration.camToProj, c.x, c.y));
      calibration.boardToProj = h; calibration.board = { cameraCorners: input.corners, projectorCorners: points, width: frame.width, height: frame.height, confidence: 1 };
      onSave(); view.showBoard(frame, input.corners); show({ kind: "boardgrid", boardToProj: h, projW: ps.w, projH: ps.h });
      view.setStatus("Board corners applied. Check that the cyan projected grid matches the physical board; select Live to return to content.");
    } catch (error) { view.setStatus(`Could not use those board corners: ${error instanceof Error ? error.message : String(error)}`); }
  };
  view.grid.onclick = () => { show({ kind: "grid" }); view.setStatus("Focus grid displayed. Adjust the projector lens while watching the camera preview."); };
  view.close.onclick = () => { closed = true; show({ kind: "end" }); view.dispose(); };
  const previous = cfg.calibration[p.id];
  if (previous && (!Number.isFinite(previous.rms) || previous.rms > 5)) view.setStatus(`Previous result is unreliable (RMS ${previous.rms.toFixed(1)} px). Focus the grid and run calibration again.`);
  view.start.onclick = async () => {
    view.start.disabled = true; view.grid.disabled = true; view.lines.disabled = true; view.illuminate.disabled = true; view.applyBoard.disabled = true; view.clearDetails();
    const io = {
      show: (cmd: CircleCalibPattern) => show(cmd),
      grab: () => grabSettledFrame(readFrame, () => closed, 700, 6000, 2),
    };
    setStatus(`Calibrating ${p.id}…`);
    view.setStatus("Capturing reference frames; allowing the projector and camera to settle after each pattern…");
    try {
      show({ kind: "white" });
      view.setStatus("Illuminating the board and waiting for camera exposure to settle…");
      const boardFrame = await io.grab();
      const seed = boardSeed(boardFrame);
      let alignFrame = boardFrame, alignSeed = seed;
      if (boardFrame.width > FRAME_W || boardFrame.height > FRAME_H) {
        const s = Math.min(FRAME_W / boardFrame.width, FRAME_H / boardFrame.height);
        const aw = Math.max(1, Math.round(boardFrame.width * s)), ah = Math.max(1, Math.round(boardFrame.height * s));
        const data = new Uint8ClampedArray(aw * ah);
        for (let y = 0; y < ah; y++) {
          const sy = Math.min(boardFrame.height - 1, Math.floor((y + 0.5) * boardFrame.height / ah));
          for (let x = 0; x < aw; x++) {
            const sx = Math.min(boardFrame.width - 1, Math.floor((x + 0.5) * boardFrame.width / aw));
            data[y * aw + x] = boardFrame.data[sy * boardFrame.width + sx];
          }
        }
        alignFrame = { width: aw, height: ah, data, t: boardFrame.t, source: boardFrame.source };
        alignSeed = seed ? seed.map(pt => ({ x: pt.x * aw / boardFrame.width, y: pt.y * ah / boardFrame.height })) : null;
      }
      const board = new AutoAligner(alignFrame, alignSeed, 0, undefined, [], true);
      // Board finding is helpful, but must not hold the projector scan hostage.
      const searchDeadline = performance.now() + 2500;
      while (!board.done && !closed && performance.now() < searchDeadline) {
        board.step(20); view.setStatus(`Finding chessboard: ${board.label}`);
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
      if (closed) return;
      const boardFound = board.phase === "done" && board.corners.length === 4 && board.confidence >= 0.45;
      const boardCorners = boardFound
        ? board.corners.map(pt => ({ x: pt.x * boardFrame.width / alignFrame.width, y: pt.y * boardFrame.height / alignFrame.height }))
        : (seed ?? []);
      if (boardCorners.length === 4) {
        view.showBoard(boardFrame, boardCorners);
        view.addDetail(boardFound ? `Chessboard fit: ${Math.round(board.confidence * 100)}% confidence. Verify the grid and orientation.` : "Using the connected board reader's corners. Verify the grid and orientation.");
      } else view.addDetail("Board not found quickly. Mark its corners in the camera preview to map the board.");
      view.addDetail("Measuring center circle, 4 smaller circles, and 3 verification triangles…");
      const out = await runCircleCalibration(io, projSize, (step) => {
        view.showDifference(step.dark, step.lit, step.detection?.center ?? null);
        const kind = step.stage === "center" ? "Center circle" : step.stage === "circle" ? "Small circle" : "Triangle";
        const info = step.detection
          ? `found at (${Math.round(step.detection.center.x)}, ${Math.round(step.detection.center.y)}), r≈${step.detection.radius.toFixed(1)}px`
          : "not detected";
        const message = `${kind} (${step.index}/${step.total}): ${info}`;
        view.addDetail(message); view.setStatus(message); setStatus(message);
      });
      if (closed) return;
      if (!out || !Number.isFinite(out.rms) || !Number.isFinite(out.validationRms) || out.rms > 15 || out.validationRms > 20) {
        const msg = out
          ? `Calibration rejected: circle fit ${out.rms.toFixed(2)}px, triangle check ${out.validationRms.toFixed(2)}px. Existing calibration retained.`
          : "Calibration could not locate enough projected circles/triangles. Check camera coverage and exposure; existing calibration retained.";
        setStatus(msg); view.setStatus(msg);
      } else {
        view.addDetail(`Circle fit ${out.rms.toFixed(2)}px RMS (${out.circles} circles); triangle check ${out.validationRms.toFixed(2)}px RMS (${out.triangles} triangles).`);
        view.addDetail(`Accepted ${out.accepted}/${out.accepted + out.rejected} correspondences in ${(out.durationMs / 1000).toFixed(2)}s · confidence ${Math.round(out.confidence * 100)}%.`);
        view.setCoverage(projectorCoverageInCamera(out.camToProj, projSize.w, projSize.h));
        const input = view.getPoseInputs();
        const manual = input.corners.length === 4 && input.width === boardFrame.width && input.height === boardFrame.height;
        const corners = manual ? input.corners : boardCorners;
        const projectedCorners = corners.map(c => applyH(out.camToProj, c.x, c.y));
        let boardToProj: number[] | undefined;
        try { if (corners.length === 4) boardToProj = boardProjection(corners, out.camToProj); } catch { /* invalid board quadrilateral */ }
        const boardMapping = boardToProj && projectedCorners.every(c => Number.isFinite(c.x) && Number.isFinite(c.y))
          ? { cameraCorners: corners.map(c => ({ ...c })), projectorCorners: projectedCorners, width: boardFrame.width, height: boardFrame.height, confidence: manual ? 1 : board.confidence } : undefined;
        if (manual && boardMapping) { view.showBoard(boardFrame, corners); view.addDetail("Using the four manually marked board corners for projected placement."); }
        if (corners.length === 4) {
          try {
            const spatial = createSpatialTransform(corners, out.camToProj);
            const err = validateAlignmentMm(spatial, out.validationPairs, 2.0);
            if (err.count > 0) view.addDetail(`Board alignment error: mean ${err.meanMm.toFixed(2)}mm, RMS ${err.rmsMm.toFixed(2)}mm, max ${err.maxMm.toFixed(2)}mm.`);
          } catch { /* degenerate board transform */ }
        }
        if (boardToProj) {
          const b2p = boardToProj;
          view.setCellPickHandler(sq => {
            show({ kind: "cell", boardToProj: b2p, sq, color: "#00ffaa" });
            view.setStatus(`Highlighting square ${sqName(sq)} on the physical board.`);
          });
        }
        let poses: ReturnType<typeof estimateCalibrationPoses> | undefined;
        let poseStatus: string;
        try { poses = estimateCalibrationPoses(corners, boardFrame.width, boardFrame.height, out.camToProj, input.cameraFov, input.projectorFov, projSize); poseStatus = "Estimated camera and projector positions are shown in 3D."; }
        catch (error) { poseStatus = `3D positions unavailable: ${error instanceof Error ? error.message : String(error)}`; }
        cfg.calibration[p.id] = { camToProj: out.camToProj, rms: out.rms, projSize, board: boardMapping, boardToProj, poses };
        if (poses) cfg.projectors[i] = { ...cfg.projectors[i], pos: poses.projector.pos, target: poses.projector.target, fovY: poses.projectorFov, aspect: projSize.w / projSize.h };
        onSave(poses);
        const msg = `${p.id} calibrated: circle fit ${out.rms.toFixed(2)}px RMS; triangle check ${out.validationRms.toFixed(2)}px. ${boardMapping ? "Chessboard mapped; verify its orientation." : "Chessboard not found; projector mapping saved without board placement."} ${poseStatus}`;
        setStatus(msg); view.setStatus(msg);
      }
    } catch (error) {
      if (!closed) { const msg = `Calibration failed: ${error instanceof Error ? error.message : String(error)}`; setStatus(msg); view.setStatus(msg); }
    } finally {
      if (!closed) { show({ kind: "end" }); view.start.disabled = false; view.grid.disabled = false; view.lines.disabled = false; view.illuminate.disabled = false; view.applyBoard.disabled = false; }
    }
  };
  return view;
}

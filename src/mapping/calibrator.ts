import type { GrayFrame, Pt } from "../vision/types";
import { calibrate, detectDot, dotGrid, quadFromLit, type CalibrationResult } from "./autocal";
import { applyH } from "../vision/homography";

interface CalibIO {
  /** Make the projector show: black, full white, or a single dot at projector pixel (x,y). */
  show(cmd: { kind: "black" } | { kind: "white" } | { kind: "dot"; x: number; y: number }): void;
  /** Wait for the projector + camera to settle, then return the newest camera frame. */
  grab(): Promise<GrayFrame | null>;
}

interface CalibrationOutput {
  result: CalibrationResult | null;
  /** The projector's lit footprint in camera pixels (table / wall extent), TL,TR,BR,BL. */
  footprint: Pt[] | null;
  hits: number;
  missed: number;
  validation?: { detected: number; rms: number };
}

/**
 * Structured-light auto-calibration with a webcam: black reference, white frame (footprint = the
 * surface the projector actually reaches), then one dot at a time. Dots that aren't seen are skipped
 * and outliers are dropped by `calibrate`, so a partially occluded table still solves.
 */
export async function runCalibration(io: CalibIO, proj: { w: number; h: number }, onProgress: (p: number, stats: { hits: number; missed: number }) => void = () => {}, onKeyed: (dark: GrayFrame, frame: GrayFrame, detected: Pt | null) => void = () => {}, grid: { cols: number; rows: number; inset: number } = { cols: 5, rows: 4, inset: 0.1 }): Promise<CalibrationOutput> {
  io.show({ kind: "black" });
  const dark = await io.grab();
  if (!dark) return { result: null, footprint: null, hits: 0, missed: 0 };
  io.show({ kind: "white" });
  const white = await io.grab();
  const footprint = white ? quadFromLit(dark, white) : null;
  const dots = dotGrid(proj.w, proj.h, grid.cols, grid.rows, grid.inset);
  const hits: { proj: Pt; cam: Pt }[] = [];
  let missed = 0;
  for (let i = 0; i < dots.length; i++) {
    io.show({ kind: "dot", x: dots[i].x, y: dots[i].y });
    const f = await io.grab();
    const d = f && detectDot(dark, f);
    if (f) onKeyed(dark, f, d?.pt ?? null);
    if (d) hits.push({ proj: dots[i], cam: d.pt }); else missed++;
    onProgress((i + 1) / dots.length, { hits: hits.length, missed });
  }
  if (hits.length < 6) { io.show({ kind: "black" }); return { result: null, footprint, hits: hits.length, missed }; }
  const result = calibrate(hits);
  if (!usableCalibration(result, hits.length)) { io.show({ kind: "black" }); return { result, footprint, hits: hits.length, missed }; }
  // These intermediate points were not used to fit the mapping.
  const checks = [[0.3125, 0.3125], [0.6875, 0.3125], [0.6875, 0.6875], [0.3125, 0.6875]];
  const errors: number[] = [];
  for (const [x, y] of checks) {
    const point = { x: proj.w * x, y: proj.h * y };
    io.show({ kind: "dot", ...point });
    const f = await io.grab(), d = f && detectDot(dark, f);
    if (f) onKeyed(dark, f, d?.pt ?? null);
    if (d) { const predicted = applyH(result.camToProj, d.pt.x, d.pt.y); const error = Math.hypot(predicted.x - point.x, predicted.y - point.y); if (Number.isFinite(error)) errors.push(error); }
  }
  io.show({ kind: "black" });
  return { result, footprint, hits: hits.length, missed, validation: { detected: errors.length, rms: errors.length ? Math.sqrt(errors.reduce((sum, e) => sum + e * e, 0) / errors.length) : Infinity } };
}

/** Reject numerically invalid or poorly supported fits before storing them. */
export function usableCalibration(result: CalibrationResult, hits: number): boolean {
  return Number.isFinite(result.rmsError) && result.rmsError <= 5 && result.used >= 6 && result.used >= hits / 2 && result.camToProj.every(Number.isFinite);
}

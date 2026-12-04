import { applyH } from "../vision/homography";
import type { GrayFrame, Pt } from "../vision/types";
import { fitHomographyRansac, type DotCalibPair } from "./dotCalibration";

export type SquareColor = "red" | "green" | "blue" | "yellow" | "cyan" | "magenta";

export interface ColorSquareSpec {
  color: SquareColor;
  x: number;
  y: number;
  size: number;
}

export const SQUARE_COLOR_HEX: Record<SquareColor, string> = {
  red: "#ff0000",
  green: "#00ff00",
  blue: "#0000ff",
  yellow: "#ffff00",
  cyan: "#00ffff",
  magenta: "#ff00ff",
};

export interface ColorSquareDetection {
  color: SquareColor;
  proj: Pt;
  cam: Pt;
  area: number;
  peak: number;
}

export interface ColorSquareCalibStep {
  frameIndex: number;
  totalFrames: number;
  specs: ColorSquareSpec[];
  detected: ColorSquareDetection[];
  missed: { color: SquareColor; proj: Pt; reason: string }[];
  dark: GrayFrame;
  lit: GrayFrame;
}

export interface ColorSquareCalibResult {
  camToProj: number[];
  projToCam: number[];
  rmsError: number;
  inliers: ColorSquareDetection[];
  outliers: ColorSquareDetection[];
  totalSquares: number;
  durationMs: number;
}

/** Generate 2 frames of 6 distinctly colored squares (12 total correspondences). */
export function colorSquareFrames(projW: number, projH: number): ColorSquareSpec[][] {
  const size = Math.max(28, Math.round(Math.min(projW, projH) * 0.08));
  const f1: ColorSquareSpec[] = [
    { color: "red", x: projW * 0.25, y: projH * 0.32, size },
    { color: "green", x: projW * 0.5, y: projH * 0.32, size },
    { color: "blue", x: projW * 0.75, y: projH * 0.32, size },
    { color: "yellow", x: projW * 0.25, y: projH * 0.68, size },
    { color: "cyan", x: projW * 0.5, y: projH * 0.68, size },
    { color: "magenta", x: projW * 0.75, y: projH * 0.68, size },
  ];
  const f2: ColorSquareSpec[] = [
    { color: "cyan", x: projW * 0.35, y: projH * 0.24, size },
    { color: "magenta", x: projW * 0.65, y: projH * 0.24, size },
    { color: "yellow", x: projW * 0.35, y: projH * 0.5, size },
    { color: "red", x: projW * 0.65, y: projH * 0.5, size },
    { color: "blue", x: projW * 0.35, y: projH * 0.76, size },
    { color: "green", x: projW * 0.65, y: projH * 0.76, size },
  ];
  return [f1, f2];
}

function colorScore(color: SquareColor, dr: number, dg: number, db: number): number {
  switch (color) {
    case "red": return dr - Math.max(dg, db);
    case "green": return dg - Math.max(dr, db);
    case "blue": return db - Math.max(dr, dg);
    case "yellow": return Math.min(dr, dg) - db - 0.5 * Math.abs(dr - dg);
    case "cyan": return Math.min(dg, db) - dr - 0.5 * Math.abs(dg - db);
    case "magenta": return Math.min(dr, db) - dg - 0.5 * Math.abs(dr - db);
  }
}

/**
 * Isolate a single colored square from `lit.rgba - dark.rgba` using color-opponent scoring
 * and connected-component subpixel centroiding.
 */
export function detectColorSquare(
  dark: GrayFrame,
  lit: GrayFrame,
  color: SquareColor,
  opts: { minPeak?: number; minArea?: number; maxAreaFrac?: number } = {},
): { center: Pt; area: number; peak: number } | null {
  if (
    !dark.rgba || !lit.rgba ||
    dark.width !== lit.width || dark.height !== lit.height ||
    dark.rgba.length !== lit.rgba.length
  ) {
    return null;
  }
  const w = lit.width, h = lit.height, n = w * h;
  const scores = new Float32Array(n);
  let peak = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const dr = Math.max(0, lit.rgba[j] - dark.rgba[j]);
    const dg = Math.max(0, lit.rgba[j + 1] - dark.rgba[j + 1]);
    const db = Math.max(0, lit.rgba[j + 2] - dark.rgba[j + 2]);
    const s = colorScore(color, dr, dg, db);
    if (s > 0) {
      scores[i] = s;
      if (s > peak) peak = s;
    }
  }

  const minPeak = opts.minPeak ?? 28;
  if (peak < minPeak) return null;

  const thr = Math.max(18, peak * 0.38);
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (scores[i] > thr) mask[i] = 1;

  const minArea = opts.minArea ?? 12;
  const maxArea = n * (opts.maxAreaFrac ?? 0.12);
  const queue = new Int32Array(n);
  let best: { center: Pt; area: number; weight: number; peak: number } | null = null;

  for (let start = 0; start < n; start++) {
    if (!mask[start]) continue;
    let head = 0, tail = 0, sx = 0, sy = 0, sw = 0, compPeak = 0;
    queue[tail++] = start;
    mask[start] = 0;
    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w, y = (idx - x) / w;
      const wgt = scores[idx];
      sx += x * wgt; sy += y * wgt; sw += wgt;
      if (wgt > compPeak) compPeak = wgt;
      if (x > 0 && mask[idx - 1]) { mask[idx - 1] = 0; queue[tail++] = idx - 1; }
      if (x + 1 < w && mask[idx + 1]) { mask[idx + 1] = 0; queue[tail++] = idx + 1; }
      if (y > 0 && mask[idx - w]) { mask[idx - w] = 0; queue[tail++] = idx - w; }
      if (y + 1 < h && mask[idx + w]) { mask[idx + w] = 0; queue[tail++] = idx + w; }
    }
    if (tail < minArea || tail > maxArea || sw <= 0) continue;
    if (!best || sw > best.weight) {
      best = { center: { x: sx / sw, y: sy / sw }, area: tail, weight: sw, peak: compPeak };
    }
  }

  return best ? { center: best.center, area: best.area, peak: best.peak } : null;
}

export type ColorSquareCalibPattern =
  | { kind: "black" }
  | { kind: "colorsquares"; squares: ColorSquareSpec[]; projW?: number; projH?: number };

export async function runColorSquareCalibration(
  io: { show: (cmd: ColorSquareCalibPattern) => void; grab: () => Promise<GrayFrame> },
  projSize: { w: number; h: number },
  opts: {
    inlierThresholdPx?: number;
    minInliers?: number;
    onStep?: (step: ColorSquareCalibStep) => void;
  } = {},
): Promise<ColorSquareCalibResult> {
  const started = performance.now();
  const frames = colorSquareFrames(projSize.w, projSize.h);
  io.show({ kind: "black" });
  const dark = await io.grab();

  const detections: ColorSquareDetection[] = [];
  let totalSquares = 0;

  for (let fi = 0; fi < frames.length; fi++) {
    const specs = frames[fi];
    totalSquares += specs.length;
    io.show({ kind: "colorsquares", squares: specs, projW: projSize.w, projH: projSize.h });
    const lit = await io.grab();

    const frameDetected: ColorSquareDetection[] = [];
    const missed: { color: SquareColor; proj: Pt; reason: string }[] = [];

    for (const s of specs) {
      const det = detectColorSquare(dark, lit, s.color);
      if (det) {
        const item: ColorSquareDetection = {
          color: s.color,
          proj: { x: s.x, y: s.y },
          cam: det.center,
          area: det.area,
          peak: det.peak,
        };
        frameDetected.push(item);
        detections.push(item);
      } else {
        missed.push({ color: s.color, proj: { x: s.x, y: s.y }, reason: lit.rgba ? "low-snr" : "no-rgba" });
      }
    }

    opts.onStep?.({
      frameIndex: fi + 1,
      totalFrames: frames.length,
      specs,
      detected: frameDetected,
      missed,
      dark,
      lit,
    });
  }

  const pairs: DotCalibPair[] = detections.map((d) => ({
    proj: d.proj,
    cam: d.cam,
    detection: { center: d.cam, area: d.area, peak: d.peak, meanStrength: d.peak, clipped: false, compactness: 1 },
  }));

  const fit = fitHomographyRansac(pairs, {
    inlierThresholdPx: opts.inlierThresholdPx ?? 8.0,
    minInliers: opts.minInliers ?? 6,
  });

  const inlierSet = new Set(fit.inliers.map((x) => `${x.proj.x},${x.proj.y}`));
  const inliers = detections.filter((d) => inlierSet.has(`${d.proj.x},${d.proj.y}`));
  const outliers = detections.filter((d) => !inlierSet.has(`${d.proj.x},${d.proj.y}`));

  // Verify finite mapping
  const valid = fit.camToProj.length === 9 && Number.isFinite(fit.rmsError) &&
    inliers.every((d) => { const p = applyH(fit.camToProj, d.cam.x, d.cam.y); return Number.isFinite(p.x) && Number.isFinite(p.y); });

  return {
    camToProj: valid ? fit.camToProj : [],
    projToCam: valid ? fit.projToCam : [],
    rmsError: valid ? fit.rmsError : Infinity,
    inliers,
    outliers,
    totalSquares,
    durationMs: performance.now() - started,
  };
}

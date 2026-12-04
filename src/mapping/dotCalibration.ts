import { fitNormalizedHomography } from "../vision/chessboardDetector";
import { applyH, invertH } from "../vision/homography";
import type { GrayFrame, Pt } from "../vision/types";
import { grabSettledFrame } from "./settledCapture";

export type DotCalibPattern =
  | { kind: "black" }
  | { kind: "dot"; x: number; y: number; r?: number; projW?: number; projH?: number };

export interface DotDetection {
  /** Subpixel intensity-weighted centroid in camera pixels. */
  center: Pt;
  /** Number of pixels in the isolated connected component. */
  area: number;
  /** Peak intensity difference (lit - dark - bgOffset). */
  peak: number;
  /** Mean intensity difference inside the component. */
  meanStrength: number;
  /** True if the component touches the image border. */
  clipped: boolean;
  /** Compactness / fill ratio of the component inside its bounding box (0..1). */
  compactness: number;
}

export type DotRejectReason =
  | "frame-mismatch"
  | "low-snr"
  | "too-small"
  | "too-large"
  | "clipped"
  | "non-compact"
  | "ambiguous"
  | "not-found";

export interface DotDetectOutcome {
  detection: DotDetection | null;
  rejectReason?: DotRejectReason;
}

export interface DotCalibPair {
  proj: Pt;
  cam: Pt;
  detection: DotDetection;
}

export interface DotCalibStep {
  index: number;
  total: number;
  proj: Pt;
  dark: GrayFrame;
  lit: GrayFrame;
  detection: DotDetection | null;
  rejectReason?: DotRejectReason;
}

export interface DotCalibResult {
  camToProj: number[];
  projToCam: number[];
  rmsError: number;
  inliers: DotCalibPair[];
  outliers: DotCalibPair[];
  rejectedDetections: { proj: Pt; reason: DotRejectReason }[];
  totalDots: number;
  durationMs: number;
}

export interface DotCalibIO {
  show: (cmd: DotCalibPattern) => void;
  grab: () => Promise<GrayFrame>;
}

/**
 * Generate a 9–16 dot grid in projector pixel coordinates, inset from the borders
 * so dots reliably land inside the camera's field of view.
 */
export function generateDotGrid(
  projW: number,
  projH: number,
  opts: { cols?: number; rows?: number; inset?: number } = {},
): Pt[] {
  const cols = Math.max(3, Math.min(4, Math.round(opts.cols ?? 4)));
  const rows = Math.max(3, Math.min(4, Math.round(opts.rows ?? 4)));
  const inset = opts.inset ?? 0.15;
  const pts: Pt[] = [];
  for (let r = 0; r < rows; r++) {
    const v = inset + (1 - 2 * inset) * (r / (rows - 1));
    for (let c = 0; c < cols; c++) {
      const u = inset + (1 - 2 * inset) * (c / (cols - 1));
      pts.push({ x: projW * u, y: projH * v });
    }
  }
  return pts;
}

/**
 * Subtract `dark` reference frame from `lit` frame, apply adaptive thresholding and 8-connected
 * component analysis, reject unreliable blobs, and compute the subpixel intensity-weighted centroid.
 */
export function detectProjectedDot(
  dark: GrayFrame,
  lit: GrayFrame,
  opts: {
    minPeak?: number;
    minDelta?: number;
    relativeThreshold?: number;
    minArea?: number;
    maxAreaFrac?: number;
    minCompactness?: number;
    ambiguityRatio?: number;
  } = {},
): DotDetectOutcome {
  if (dark.width !== lit.width || dark.height !== lit.height || dark.width === 0 || dark.height === 0) {
    return { detection: null, rejectReason: "frame-mismatch" };
  }
  const w = lit.width, h = lit.height, n = w * h;

  // Estimate global exposure drift via median of (lit - dark).
  const hist = new Uint32Array(511);
  for (let i = 0; i < n; i++) hist[lit.data[i] - dark.data[i] + 255]++;
  let count = 0, bgOffset = 0;
  for (let i = 0; i < hist.length; i++) {
    count += hist[i];
    if (count > n * 0.5) { bgOffset = i - 255; break; }
  }

  // Smooth the signed difference (lit - dark - bgOffset) with a 3x3 box filter
  // to suppress 1-px camera compression / edge jitter while preserving projected dots.
  const rawDiff = new Float32Array(n);
  for (let i = 0; i < n; i++) rawDiff[i] = lit.data[i] - dark.data[i] - bgOffset;

  const smooth = new Float32Array(n);
  let peak = 0;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 1), y1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - 1), x1 = Math.min(w - 1, x + 1);
      let s = 0, c = 0;
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) { s += rawDiff[yy * w + xx]; c++; }
      }
      const v = s / c;
      smooth[y * w + x] = v;
      if (v > peak) peak = v;
    }
  }

  const minPeak = opts.minPeak ?? 38;
  if (peak < minPeak) {
    return { detection: null, rejectReason: "low-snr" };
  }

  const minDelta = opts.minDelta ?? 12;
  const rel = opts.relativeThreshold ?? 0.35;
  const thr = Math.max(minDelta, peak * rel);

  const mask = new Uint8Array(n);
  const diff = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const d = smooth[i];
    if (d > thr) {
      mask[i] = 1;
      diff[i] = d;
    }
  }

  const minArea = opts.minArea ?? 4;
  const maxArea = n * (opts.maxAreaFrac ?? 0.05);
  const queue = new Int32Array(n);
  const components: {
    center: Pt;
    area: number;
    weight: number;
    peak: number;
    clipped: boolean;
    compactness: number;
  }[] = [];

  for (let start = 0; start < n; start++) {
    if (!mask[start]) continue;
    let head = 0, tail = 0;
    let sx = 0, sy = 0, sw = 0, compPeak = 0;
    let minX = w, maxX = 0, minY = h, maxY = 0;
    let clipped = false;
    queue[tail++] = start;
    mask[start] = 0;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx - x) / w;
      const wgt = diff[idx];
      sx += x * wgt;
      sy += y * wgt;
      sw += wgt;
      if (wgt > compPeak) compPeak = wgt;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x === 0 || x === w - 1 || y === 0 || y === h - 1) clipped = true;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const ni = ny * w + nx;
          if (mask[ni]) {
            mask[ni] = 0;
            queue[tail++] = ni;
          }
        }
      }
    }

    const bboxArea = (maxX - minX + 1) * (maxY - minY + 1);
    const compactness = bboxArea > 0 ? tail / bboxArea : 0;
    const aspect = Math.max(maxX - minX + 1, maxY - minY + 1) / Math.max(1, Math.min(maxX - minX + 1, maxY - minY + 1));
    const effectiveCompactness = aspect > 3.5 ? compactness * 0.25 : compactness;

    if (sw > 0) {
      components.push({
        center: { x: sx / sw, y: sy / sw },
        area: tail,
        weight: sw,
        peak: compPeak,
        clipped,
        compactness: effectiveCompactness,
      });
    }
  }

  if (components.length === 0) {
    return { detection: null, rejectReason: "not-found" };
  }

  components.sort((a, b) => b.weight - a.weight);
  const best = components[0];

  if (best.area < minArea) return { detection: null, rejectReason: "too-small" };
  if (best.area > maxArea) return { detection: null, rejectReason: "too-large" };
  if (best.clipped) return { detection: null, rejectReason: "clipped" };
  if (best.compactness < (opts.minCompactness ?? 0.25)) {
    return { detection: null, rejectReason: "non-compact" };
  }
  if (components.length > 1 && components[1].weight >= best.weight * (opts.ambiguityRatio ?? 0.75)) {
    return { detection: null, rejectReason: "ambiguous" };
  }

  return {
    detection: {
      center: best.center,
      area: best.area,
      peak: best.peak,
      meanStrength: best.weight / best.area,
      clipped: best.clipped,
      compactness: best.compactness,
    },
  };
}

function isCollinear3(a: Pt, b: Pt, c: Pt): boolean {
  const area2 = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  return area2 < 1e-3;
}

function hasCollinearTriple(pts: Pt[]): boolean {
  return (
    isCollinear3(pts[0], pts[1], pts[2]) ||
    isCollinear3(pts[0], pts[1], pts[3]) ||
    isCollinear3(pts[0], pts[2], pts[3]) ||
    isCollinear3(pts[1], pts[2], pts[3])
  );
}

/**
 * Compute camera-to-projector homography using RANSAC and normalized DLT refinement.
 */
export function fitHomographyRansac(
  pairs: DotCalibPair[],
  opts: {
    inlierThresholdPx?: number;
    maxTrials?: number;
    minInliers?: number;
    seed?: number;
  } = {},
): {
  camToProj: number[];
  projToCam: number[];
  rmsError: number;
  inliers: DotCalibPair[];
  outliers: DotCalibPair[];
} {
  const minInliers = opts.minInliers ?? 6;
  if (pairs.length < minInliers) {
    return {
      camToProj: [],
      projToCam: [],
      rmsError: Infinity,
      inliers: [],
      outliers: pairs.slice(),
    };
  }

  const threshold = opts.inlierThresholdPx ?? 4.0;
  const maxTrials = opts.maxTrials ?? 1000;
  let rng = opts.seed ?? 1729;
  const rand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  let bestInliers: DotCalibPair[] = [];
  let bestSse = Infinity;

  for (let trial = 0; trial < maxTrials; trial++) {
    const picked = new Set<number>();
    while (picked.size < 4) picked.add(Math.floor(rand() * pairs.length));
    const sample = [...picked].map((i) => pairs[i]);
    if (hasCollinearTriple(sample.map((p) => p.cam)) || hasCollinearTriple(sample.map((p) => p.proj))) {
      continue;
    }

    let h: number[];
    try {
      h = fitNormalizedHomography(sample.map((p) => p.cam), sample.map((p) => p.proj));
    } catch {
      continue;
    }
    if (!h.every(Number.isFinite)) continue;

    const inliers: DotCalibPair[] = [];
    let sse = 0;
    for (const pair of pairs) {
      const q = applyH(h, pair.cam.x, pair.cam.y);
      const err = Math.hypot(q.x - pair.proj.x, q.y - pair.proj.y);
      if (Number.isFinite(err) && err <= threshold) {
        inliers.push(pair);
        sse += err * err;
      }
    }

    if (inliers.length > bestInliers.length || (inliers.length === bestInliers.length && sse < bestSse)) {
      bestInliers = inliers;
      bestSse = sse;
    }
  }

  if (bestInliers.length < minInliers) {
    return {
      camToProj: [],
      projToCam: [],
      rmsError: Infinity,
      inliers: [],
      outliers: pairs.slice(),
    };
  }

  const camToProj = fitNormalizedHomography(
    bestInliers.map((p) => p.cam),
    bestInliers.map((p) => p.proj),
  );
  const projToCam = invertH(camToProj);

  const inlierSet = new Set(bestInliers);
  const outliers = pairs.filter((p) => !inlierSet.has(p));

  let sse = 0;
  for (const p of bestInliers) {
    const q = applyH(camToProj, p.cam.x, p.cam.y);
    const e = Math.hypot(q.x - p.proj.x, q.y - p.proj.y);
    sse += e * e;
  }

  return {
    camToProj,
    projToCam,
    rmsError: Math.sqrt(sse / bestInliers.length),
    inliers: bestInliers,
    outliers,
  };
}

/**
 * Create a `DotCalibIO` adapter from a pattern sender and a live frame reader,
 * waiting for projector + camera exposure stabilization after each pattern.
 */
export function createSettledDotIO(
  send: (cmd: DotCalibPattern) => void,
  readFrame: () => GrayFrame | null,
  cancelled: () => boolean,
  opts: { settleMs?: number; timeoutMs?: number; stableFrames?: number } = {},
): DotCalibIO {
  return {
    show: send,
    grab: () =>
      grabSettledFrame(
        readFrame,
        cancelled,
        opts.settleMs ?? 400,
        opts.timeoutMs ?? 4000,
        opts.stableFrames ?? 2,
      ),
  };
}

/**
 * Run automatic projector calibration via sequential structured-light dot projection:
 * 1. Display black fullscreen image on projector.
 * 2. Capture reference webcam frame.
 * 3. Sequentially project 9–16 bright dots at known projector pixel coordinates.
 * 4. Wait for stabilization before capturing each frame.
 * 5. Subtract reference frame, threshold + connected components, subpixel centroid.
 * 6. Reject unreliable detections and fit camera-to-projector homography via RANSAC.
 */
export async function runDotCalibration(
  io: DotCalibIO,
  projSize: { w: number; h: number },
  opts: {
    cols?: number;
    rows?: number;
    inset?: number;
    dotRadiusPx?: number;
    inlierThresholdPx?: number;
    minInliers?: number;
    onStep?: (step: DotCalibStep) => void;
  } = {},
): Promise<DotCalibResult> {
  const started = performance.now();
  const dots = generateDotGrid(projSize.w, projSize.h, {
    cols: opts.cols ?? 4,
    rows: opts.rows ?? 4,
    inset: opts.inset ?? 0.15,
  });
  const dotRadius = opts.dotRadiusPx ?? Math.max(8, Math.round(Math.min(projSize.w, projSize.h) / 60));

  // Step 1 & 2: Display black fullscreen image and capture reference webcam frame.
  io.show({ kind: "black" });
  const dark = await io.grab();

  const pairs: DotCalibPair[] = [];
  const rejectedDetections: { proj: Pt; reason: DotRejectReason }[] = [];

  // Step 3–9: Sequentially project each dot, stabilize, capture, subtract, isolate, subpixel centroid, reject unreliable.
  for (let i = 0; i < dots.length; i++) {
    const proj = dots[i];
    io.show({ kind: "dot", x: proj.x, y: proj.y, r: dotRadius, projW: projSize.w, projH: projSize.h });
    const lit = await io.grab();
    const outcome = detectProjectedDot(dark, lit);

    opts.onStep?.({
      index: i + 1,
      total: dots.length,
      proj,
      dark,
      lit,
      detection: outcome.detection,
      rejectReason: outcome.rejectReason,
    });

    if (outcome.detection) {
      pairs.push({ proj, cam: outcome.detection.center, detection: outcome.detection });
    } else {
      rejectedDetections.push({ proj, reason: outcome.rejectReason ?? "not-found" });
    }
  }

  // Step 10: Compute camera-to-projector homography using RANSAC.
  const fit = fitHomographyRansac(pairs, {
    inlierThresholdPx: opts.inlierThresholdPx ?? 4.0,
    minInliers: opts.minInliers ?? 6,
  });

  return {
    camToProj: fit.camToProj,
    projToCam: fit.projToCam,
    rmsError: fit.rmsError,
    inliers: fit.inliers,
    outliers: fit.outliers,
    rejectedDetections,
    totalDots: dots.length,
    durationMs: performance.now() - started,
  };
}

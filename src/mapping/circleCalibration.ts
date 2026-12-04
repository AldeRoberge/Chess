import type { GrayFrame, Pt } from "../vision/types";
import { applyH } from "../vision/homography";
import { calibrate, fitHomography } from "./autocal";

export type CircleCalibPattern =
  | { kind: "black" }
  | { kind: "circle"; x: number; y: number; r: number }
  | { kind: "triangle"; x: number; y: number; size: number; angle?: number };

export interface ShapeDetection {
  center: Pt;
  area: number;
  radius: number;
  strength: number;
  clipped: boolean;
}

export interface CircleCalibStep {
  stage: "center" | "circle" | "triangle";
  index: number;
  total: number;
  proj: Pt;
  detection: ShapeDetection | null;
  dark: GrayFrame;
  lit: GrayFrame;
}

export interface CircleCalibResult {
  camToProj: number[];
  projToCam: number[];
  rms: number;
  validationRms: number;
  circles: number;
  triangles: number;
  accepted: number;
  rejected: number;
  durationMs: number;
  confidence: number;
  center: ShapeDetection | null;
  validationPairs: { proj: Pt; cam: Pt }[];
}

/**
 * Locate the projected bright shape in `lit` relative to `dark`, compensating for global
 * auto-exposure drift via the median difference and bridging dark-square / piece gaps with
 * a 3x3 morphological closing. Returns the intensity-weighted centroid and equivalent radius.
 */
export function detectProjectedShape(
  dark: GrayFrame,
  lit: GrayFrame,
  opts: { minArea?: number; maxAreaFrac?: number } = {},
): ShapeDetection | null {
  if (dark.width !== lit.width || dark.height !== lit.height) return null;
  const w = lit.width, h = lit.height, n = w * h;
  if (n === 0) return null;

  const hist = new Uint32Array(511);
  for (let i = 0; i < n; i++) hist[lit.data[i] - dark.data[i] + 255]++;

  let total = 0, offset = 0;
  for (let i = 0; i < hist.length; i++) {
    total += hist[i];
    if (total > n * 0.5) { offset = i - 255; break; }
  }

  let peak = 0, topCount = 0;
  for (let i = hist.length - 1; i >= 0; i--) {
    topCount += hist[i];
    if (topCount >= 16) { peak = (i - 255) - offset; break; }
  }
  if (peak < 10) return null;

  const thr = Math.max(8, Math.min(24, peak * 0.25));
  const raw = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (lit.data[i] - dark.data[i] - offset > thr) raw[i] = 1;
  }

  // 3x3 morphological closing (dilate then erode) to bridge dark chessboard squares and thin shadows.
  const dilated = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let hit = 0;
      for (let dy = -1; dy <= 1 && !hit; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w && raw[yy * w + xx]) { hit = 1; break; }
        }
      }
      dilated[y * w + x] = hit;
    }
  }

  const mask = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let all = 1;
      for (let dy = -1; dy <= 1 && all; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w && !dilated[yy * w + xx]) { all = 0; break; }
        }
      }
      mask[y * w + x] = all;
    }
  }

  const minArea = opts.minArea ?? 12;
  const maxArea = n * (opts.maxAreaFrac ?? 0.35);
  const queue = new Int32Array(n);
  let best: (ShapeDetection & { weight: number }) | null = null;

  for (let start = 0; start < n; start++) {
    if (!mask[start]) continue;
    let head = 0, tail = 0, sx = 0, sy = 0, sw = 0, clipped = false;
    queue[tail++] = start;
    mask[start] = 0;
    while (head < tail) {
      const i = queue[head++], x = i % w, y = Math.floor(i / w);
      if (x <= 1 || y <= 1 || x >= w - 2 || y >= h - 2) clipped = true;
      const d = Math.max(1, lit.data[i] - dark.data[i] - offset);
      sx += x * d;
      sy += y * d;
      sw += d;
      const add = (j: number) => { if (mask[j]) { mask[j] = 0; queue[tail++] = j; } };
      if (x > 0) add(i - 1);
      if (x + 1 < w) add(i + 1);
      if (y > 0) add(i - w);
      if (y + 1 < h) add(i + w);
    }
    if (tail < minArea || tail > maxArea || sw <= 0) continue;
    if (!best || sw > best.weight) {
      best = {
        center: { x: sx / sw, y: sy / sw },
        area: tail,
        radius: Math.sqrt(tail / Math.PI),
        strength: sw / tail,
        clipped,
        weight: sw,
      };
    }
  }

  if (!best) return null;
  const { weight: _, ...result } = best;
  return result;
}

const rmsOf = (h: number[], pairs: { proj: Pt; cam: Pt }[]) => {
  if (!pairs.length) return Infinity;
  let sum = 0;
  for (const p of pairs) {
    const q = applyH(h, p.cam.x, p.cam.y);
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return Infinity;
    const e = Math.hypot(q.x - p.proj.x, q.y - p.proj.y);
    sum += e * e;
  }
  return Math.sqrt(sum / pairs.length);
};

/**
 * Coarse-to-fine structured-light calibration:
 * 1. Show a large circle in the center to locate and measure the projection.
 * 2. Show 4 smaller circles around the center to fit the homography.
 * 3. Show 3 triangles at distinct positions to independently validate the fit (and provide fallback points).
 */
export async function runCircleCalibration(
  io: { show(cmd: CircleCalibPattern): void; grab(): Promise<GrayFrame | null> },
  size: { w: number; h: number },
  onStep: (step: CircleCalibStep) => void = () => {},
): Promise<CircleCalibResult | null> {
  const startedAt = performance.now();
  io.show({ kind: "black" });
  const dark = await io.grab();
  if (!dark) return null;

  const side = Math.min(size.w, size.h);
  const centerProj: Pt = { x: size.w * 0.5, y: size.h * 0.5 };
  const smallCircles: { x: number; y: number; r: number }[] = [
    { x: size.w * 0.30, y: size.h * 0.30, r: side * 0.055 },
    { x: size.w * 0.70, y: size.h * 0.30, r: side * 0.055 },
    { x: size.w * 0.70, y: size.h * 0.70, r: side * 0.055 },
    { x: size.w * 0.30, y: size.h * 0.70, r: side * 0.055 },
  ];
  const triangles: { x: number; y: number; size: number; angle: number }[] = [
    { x: size.w * 0.50, y: size.h * 0.25, size: side * 0.08, angle: 0 },
    { x: size.w * 0.25, y: size.h * 0.55, size: side * 0.08, angle: Math.PI / 6 },
    { x: size.w * 0.72, y: size.h * 0.58, size: side * 0.08, angle: -Math.PI / 6 },
  ];
  const total = 1 + smallCircles.length + triangles.length;

  // Stage 1: Center circle
  io.show({ kind: "circle", x: centerProj.x, y: centerProj.y, r: side * 0.13 });
  const litCenter = await io.grab();
  if (!litCenter) { io.show({ kind: "black" }); return null; }
  const centerDet = detectProjectedShape(dark, litCenter, { minArea: 20 });
  onStep({ stage: "center", index: 1, total, proj: centerProj, detection: centerDet, dark, lit: litCenter });

  const circleHits: { proj: Pt; cam: Pt }[] = [];
  if (centerDet) circleHits.push({ proj: centerProj, cam: centerDet.center });

  // Stage 2: 4 smaller circles
  for (let i = 0; i < smallCircles.length; i++) {
    const c = smallCircles[i];
    io.show({ kind: "circle", x: c.x, y: c.y, r: c.r });
    const lit = await io.grab();
    if (!lit) { io.show({ kind: "black" }); return null; }
    const det = detectProjectedShape(dark, lit, { minArea: 10 });
    const proj = { x: c.x, y: c.y };
    if (det) circleHits.push({ proj, cam: det.center });
    onStep({ stage: "circle", index: 2 + i, total, proj, detection: det, dark, lit });
  }

  // Stage 3: 3 triangles
  const triHits: { proj: Pt; cam: Pt }[] = [];
  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i];
    io.show({ kind: "triangle", x: t.x, y: t.y, size: t.size, angle: t.angle });
    const lit = await io.grab();
    if (!lit) { io.show({ kind: "black" }); return null; }
    const det = detectProjectedShape(dark, lit, { minArea: 10 });
    const proj = { x: t.x, y: t.y };
    if (det) triHits.push({ proj, cam: det.center });
    onStep({ stage: "triangle", index: 2 + smallCircles.length + i, total, proj, detection: det, dark, lit });
  }

  io.show({ kind: "black" });

  // Fit homography: prefer the 5 circle points, validated independently on the 3 triangles.
  if (circleHits.length >= 4) {
    try {
      const camToProj = fitHomography(circleHits.map(p => p.cam), circleHits.map(p => p.proj));
      const projToCam = fitHomography(circleHits.map(p => p.proj), circleHits.map(p => p.cam));
      const rms = rmsOf(camToProj, circleHits);
      const validationRms = triHits.length > 0 ? rmsOf(camToProj, triHits) : rms;
      if (Number.isFinite(rms) && Number.isFinite(validationRms) && rms <= 15 && validationRms <= 20) {
        const confidence = Math.max(0, Math.min(1, 1 - Math.max(rms, validationRms) / 20));
        return {
          camToProj,
          projToCam,
          rms,
          validationRms,
          circles: circleHits.length,
          triangles: triHits.length,
          accepted: circleHits.length + triHits.length,
          rejected: total - (circleHits.length + triHits.length),
          durationMs: performance.now() - startedAt,
          confidence,
          center: centerDet,
          validationPairs: triHits,
        };
      }
    } catch { /* fall through to RANSAC over all hits */ }
  }

  const allHits = [...circleHits, ...triHits];
  if (allHits.length < 4) return null;
  if (allHits.length >= 6) {
    const res = calibrate(allHits, 6);
    if (res.camToProj.length === 9 && Number.isFinite(res.rmsError)) {
      const validationRms = triHits.length > 0 ? rmsOf(res.camToProj, triHits) : res.rmsError;
      const confidence = Math.max(0, Math.min(1, (res.used / total) * (1 - Math.min(1, res.rmsError / 20))));
      return {
        camToProj: res.camToProj,
        projToCam: res.projToCam,
        rms: res.rmsError,
        validationRms,
        circles: circleHits.length,
        triangles: triHits.length,
        accepted: res.used,
        rejected: total - res.used,
        durationMs: performance.now() - startedAt,
        confidence,
        center: centerDet,
        validationPairs: triHits,
      };
    }
  }

  try {
    const camToProj = fitHomography(allHits.map(p => p.cam), allHits.map(p => p.proj));
    const projToCam = fitHomography(allHits.map(p => p.proj), allHits.map(p => p.cam));
    const rms = rmsOf(camToProj, allHits);
    if (!Number.isFinite(rms)) return null;
    const validationRms = triHits.length > 0 ? rmsOf(camToProj, triHits) : rms;
    return {
      camToProj,
      projToCam,
      rms,
      validationRms,
      circles: circleHits.length,
      triangles: triHits.length,
      accepted: allHits.length,
      rejected: total - allHits.length,
      durationMs: performance.now() - startedAt,
      confidence: Math.max(0, Math.min(1, 1 - rms / 20)),
      center: centerDet,
      validationPairs: triHits,
    };
  } catch {
    return null;
  }
}

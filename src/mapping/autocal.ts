import { applyH, solveHomography } from "../vision/homography";
import type { GrayFrame, Pt } from "../vision/types";

/** Grid of calibration dots in projector pixel space, inset from the edges. */
export function dotGrid(w: number, h: number, cols = 5, rows = 4, inset = 0.1): Pt[] {
  const out: Pt[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      out.push({ x: w * (inset + (1 - 2 * inset) * (i / (cols - 1))), y: h * (inset + (1 - 2 * inset) * (j / (rows - 1))) });
  return out;
}

/** Locate a single compact bright component in the keyed image. Broad exposure changes and
 * disconnected highlights must not pull the dot centroid across the whole frame. */
export function detectDot(dark: GrayFrame, lit: GrayFrame, minDelta = 20): { pt: Pt; strength: number } | null {
  if (dark.width !== lit.width || dark.height !== lit.height) return null;
  const { width: w, height: h } = lit, size = w * h;
  // Remove a uniform exposure drift before thresholding; a projected dot affects only
  // a small part of the image, so the median difference estimates the background.
  const histogram = new Uint32Array(511);
  for (let i = 0; i < size; i++) histogram[lit.data[i] - dark.data[i] + 255]++;
  let count = 0, offset = 0;
  for (let i = 0; i < histogram.length; i++) { count += histogram[i]; if (count > size / 2) { offset = i - 255; break; } }
  const mask = new Uint8Array(size), queue = new Int32Array(size);
  for (let i = 0; i < size; i++) if (lit.data[i] - dark.data[i] - offset > minDelta) mask[i] = 1;
  let best: { pt: Pt; strength: number; weight: number } | null = null;
  for (let start = 0; start < size; start++) {
    if (!mask[start]) continue;
    let head = 0, tail = 0, sx = 0, sy = 0, sw = 0; queue[tail++] = start; mask[start] = 0;
    while (head < tail) {
      const i = queue[head++], x = i % w, y = Math.floor(i / w), d = lit.data[i] - dark.data[i] - offset;
      sx += x * d; sy += y * d; sw += d;
      const add = (j: number) => { if (mask[j]) { mask[j] = 0; queue[tail++] = j; } };
      if (x > 0) add(i - 1); if (x + 1 < w) add(i + 1); if (y > 0) add(i - w); if (y + 1 < h) add(i + w);
    }
    if (tail < 4 || tail > size * 0.08) continue;
    if (!best || sw > best.weight) best = { pt: { x: sx / sw, y: sy / sw }, strength: sw / tail, weight: sw };
  }
  return best && { pt: best.pt, strength: best.strength };
}

/** Least-squares homography from N>=4 pairs (normal equations on the DLT system, h33 = 1). */
export function fitHomography(src: Pt[], dst: Pt[]): number[] {
  if (src.length < 4) throw new Error("need >= 4 correspondences");
  if (src.length === 4) return solveHomography(src, dst);
  const AtA = Array.from({ length: 8 }, () => new Array(9).fill(0));
  const acc = (row: number[], rhs: number) => {
    for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]; AtA[i][8] += row[i] * rhs; }
  };
  for (let k = 0; k < src.length; k++) {
    const { x, y } = src[k], { x: u, y: v } = dst[k];
    acc([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    acc([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(AtA[r][c]) > Math.abs(AtA[p][c])) p = r;
    [AtA[c], AtA[p]] = [AtA[p], AtA[c]];
    const d = AtA[c][c];
    for (let k = c; k < 9; k++) AtA[c][k] /= d;
    for (let r = 0; r < 8; r++) if (r !== c) { const f = AtA[r][c]; for (let k = c; k < 9; k++) AtA[r][k] -= f * AtA[c][k]; }
  }
  return [...AtA.map((r) => r[8]), 1];
}

export interface CalibrationResult {
  camToProj: number[];
  projToCam: number[];
  rmsError: number; // in projector pixels
  used: number;
}

/** Fit from a consensus of independent dots; discard false highlights before least-squares refinement. */
export function calibrate(hits: { proj: Pt; cam: Pt }[], maxRms = 2): CalibrationResult {
  if (hits.length < 6) throw new Error("need at least six dots");
  let seed = 1729;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  let best: typeof hits = [], bestError = Infinity;
  const limit = Math.max(5, maxRms * 2.5);
  for (let trial = 0; trial < 1000; trial++) {
    const indices = new Set<number>(); while (indices.size < 4) indices.add(Math.floor(random() * hits.length));
    const sample = [...indices].map(i => hits[i]);
    let h: number[];
    try { h = fitHomography(sample.map(p => p.cam), sample.map(p => p.proj)); } catch { continue; }
    if (!h.every(Number.isFinite)) continue;
    const inliers: typeof hits = []; let error = 0;
    for (const p of hits) {
      const q = applyH(h, p.cam.x, p.cam.y), e = Math.hypot(q.x - p.proj.x, q.y - p.proj.y);
      if (Number.isFinite(e) && e <= limit) { inliers.push(p); error += e * e; }
    }
    if (inliers.length > best.length || (inliers.length === best.length && error < bestError)) { best = inliers; bestError = error; }
  }
  // Return an explicitly invalid result if there is no supported model; never fit a handful of coincidental points.
  if (best.length < 6) return { camToProj: [], projToCam: [], rmsError: Infinity, used: best.length };
  const camToProj = fitHomography(best.map(p => p.cam), best.map(p => p.proj));
  const projToCam = fitHomography(best.map(p => p.proj), best.map(p => p.cam));
  const errors = best.map(p => { const q = applyH(camToProj, p.cam.x, p.cam.y); return Math.hypot(q.x - p.proj.x, q.y - p.proj.y); });
  return { camToProj, projToCam, rmsError: Math.sqrt(errors.reduce((sum, e) => sum + e * e, 0) / errors.length), used: best.length };
}

/** Approximate quad (TL,TR,BR,BL) of the lit region: extreme points along both diagonals. */
export function quadFromLit(dark: GrayFrame, lit: GrayFrame, minDelta = 40): Pt[] | null {
  let a = { v: 1e9, p: { x: 0, y: 0 } }, b = { v: -1e9, p: { x: 0, y: 0 } }, c = { v: -1e9, p: { x: 0, y: 0 } }, d = { v: 1e9, p: { x: 0, y: 0 } };
  let any = false;
  for (let y = 0; y < lit.height; y++)
    for (let x = 0; x < lit.width; x++) {
      if (lit.data[y * lit.width + x] - dark.data[y * dark.width + x] <= minDelta) continue;
      any = true;
      const s = x + y, df = x - y;
      if (s < a.v) a = { v: s, p: { x, y } }; // TL
      if (s > b.v) b = { v: s, p: { x, y } }; // BR
      if (df > c.v) c = { v: df, p: { x, y } }; // TR
      if (df < d.v) d = { v: df, p: { x, y } }; // BL
    }
  return any ? [a.p, c.p, b.p, d.p] : null;
}

import { applyBorderLabels, detectCornersByShape } from "../setup/corners";
import { fitNormalizedHomography } from "../vision/chessboardDetector";
import { findBoardCorners } from "../vision/findBoard";
import { applyH, invertH } from "../vision/homography";
import type { GrayFrame, Pt } from "../vision/types";

export interface ProjectedBoardDetectOpts {
  camToProj?: number[];
  projSize?: { w: number; h: number };
  boardSeed?: (frame: GrayFrame) => Pt[] | null;
  /** Fraction of projector width/height to inset when masking out the projector beam border (default 0.035). */
  projectorInset?: number;
}

export interface ProjectedBoardDetectResult {
  corners: Pt[];
  source: string;
  durationMs: number;
  inlierCount?: number;
  latticeRmsPx?: number;
}

interface InteriorPredicate {
  contains(x: number, y: number): boolean;
}

function makeProjectorInteriorPredicate(
  camToProj: number[] | undefined,
  projSize: { w: number; h: number } | undefined,
  inset = 0.035,
): InteriorPredicate | null {
  if (!camToProj || camToProj.length !== 9 || !camToProj.every(Number.isFinite) || !projSize || projSize.w <= 0 || projSize.h <= 0) {
    return null;
  }
  let projToCam: number[];
  try {
    projToCam = invertH(camToProj);
  } catch {
    return null;
  }
  const centerCam = applyH(projToCam, projSize.w * 0.5, projSize.h * 0.5);
  if (!Number.isFinite(centerCam.x) || !Number.isFinite(centerCam.y)) return null;
  const centerDenom = camToProj[6] * centerCam.x + camToProj[7] * centerCam.y + camToProj[8];
  if (Math.abs(centerDenom) < 1e-9) return null;
  const sign = centerDenom > 0 ? 1 : -1;

  const xMin = projSize.w * inset;
  const xMax = projSize.w * (1 - inset);
  const yMin = projSize.h * inset;
  const yMax = projSize.h * (1 - inset);
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = camToProj;

  return {
    contains(x: number, y: number): boolean {
      const d = h6 * x + h7 * y + h8;
      if (d * sign <= 1e-9) return false;
      const px = (h0 * x + h1 * y + h2) / d;
      const py = (h3 * x + h4 * y + h5) / d;
      return px >= xMin && px <= xMax && py >= yMin && py <= yMax;
    },
  };
}

/**
 * Mask pixels outside the inset projector interior to a flat neutral value (median interior luma/color)
 * so edge/texture-based fallback detectors never lock onto the sharp white->black projector beam border.
 */
export function maskFrameToProjectorInterior(
  frame: GrayFrame,
  camToProj: number[],
  projSize: { w: number; h: number },
  inset = 0.035,
): GrayFrame {
  const pred = makeProjectorInteriorPredicate(camToProj, projSize, inset);
  if (!pred) return frame;

  const { width: w, height: h, data, rgba } = frame;
  // Estimate flat neutral fill from interior samples
  let sumG = 0, sumR = 0, sumGr = 0, sumB = 0, count = 0;
  const hasRgba = !!rgba && rgba.length === w * h * 4;
  const step = Math.max(4, Math.floor(Math.min(w, h) / 40));
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      if (!pred.contains(x, y)) continue;
      const i = y * w + x;
      sumG += data[i];
      if (hasRgba) {
        sumR += rgba![i * 4];
        sumGr += rgba![i * 4 + 1];
        sumB += rgba![i * 4 + 2];
      }
      count++;
    }
  }
  if (count < 16) return frame;

  const fillG = Math.round(sumG / count);
  const fillR = hasRgba ? Math.round(sumR / count) : fillG;
  const fillGr = hasRgba ? Math.round(sumGr / count) : fillG;
  const fillB = hasRgba ? Math.round(sumB / count) : fillG;

  const outData = new Uint8ClampedArray(data.length);
  const outRgba = hasRgba ? new Uint8ClampedArray(rgba!.length) : undefined;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (pred.contains(x, y)) {
        outData[i] = data[i];
        if (outRgba) {
          outRgba[i * 4] = rgba![i * 4];
          outRgba[i * 4 + 1] = rgba![i * 4 + 1];
          outRgba[i * 4 + 2] = rgba![i * 4 + 2];
          outRgba[i * 4 + 3] = 255;
        }
      } else {
        outData[i] = fillG;
        if (outRgba) {
          outRgba[i * 4] = fillR;
          outRgba[i * 4 + 1] = fillGr;
          outRgba[i * 4 + 2] = fillB;
          outRgba[i * 4 + 3] = 255;
        }
      }
    }
  }

  return { width: w, height: h, data: outData, rgba: outRgba, t: frame.t, source: frame.source };
}

function frameToImageData(frame: GrayFrame): ImageData {
  const { width: w, height: h } = frame;
  const rgba = frame.rgba && frame.rgba.length === w * h * 4
    ? frame.rgba
    : (() => {
        const buf = new Uint8ClampedArray(w * h * 4);
        for (let k = 0; k < frame.data.length; k++) {
          const v = frame.data[k];
          buf[k * 4] = v;
          buf[k * 4 + 1] = v;
          buf[k * 4 + 2] = v;
          buf[k * 4 + 3] = 255;
        }
        return buf;
      })();
  return { width: w, height: h, data: rgba } as ImageData;
}

// --- Rotation-invariant X-junction (saddle) detector & projective partial-grid lattice fitter ---

const RING_N = 16;
const COS2 = new Float64Array(8);
const SIN2 = new Float64Array(8);
const RING_UX = new Float64Array(RING_N);
const RING_UY = new Float64Array(RING_N);
for (let k = 0; k < RING_N; k++) {
  const phi = (2 * Math.PI * k) / RING_N;
  RING_UX[k] = Math.cos(phi);
  RING_UY[k] = Math.sin(phi);
}
for (let k = 0; k < 8; k++) {
  const phi2 = (4 * Math.PI * k) / RING_N;
  COS2[k] = Math.cos(phi2);
  SIN2[k] = Math.sin(phi2);
}

interface XJunctionCandidate {
  x: number;
  y: number;
  score: number;
}

function buildRingOffsets(r: number, sw: number): Int32Array {
  const off = new Int32Array(RING_N);
  for (let k = 0; k < RING_N; k++) {
    const dx = Math.round(RING_UX[k] * r);
    const dy = Math.round(RING_UY[k] * r);
    off[k] = dy * sw + dx;
  }
  return off;
}

/**
 * Evaluate the rotation-invariant 16-point circular ring X-junction response at `(x, y)` in a blurred gray buffer.
 * Returns 0 if the point looks like a straight edge, thin line, shadow, or flat region.
 */
function xJunctionRingScore(buf: Float32Array, idx: number, ringOff: Int32Array): number {
  let oddSum = 0;
  let c2 = 0;
  let s2 = 0;
  let sum = 0;
  let lo = 255;
  let hi = 0;

  for (let k = 0; k < 8; k++) {
    const a = buf[idx + ringOff[k]];
    const b = buf[idx + ringOff[k + 8]];
    oddSum += Math.abs(a - b);
    const m = 0.5 * (a + b);
    c2 += m * COS2[k];
    s2 += m * SIN2[k];
    sum += a + b;
    if (a < lo) lo = a;
    if (a > hi) hi = a;
    if (b < lo) lo = b;
    if (b > hi) hi = b;
  }

  const contrast = hi - lo;
  if (contrast < 22) return 0;

  const mean = sum / 16;
  const up = hi - mean;
  const dn = mean - lo;
  const maxSide = Math.max(up, dn);
  if (maxSide < 1) return 0;
  const balance = Math.min(up, dn) / maxSide;
  // Reject thin lines / single dark stripes where one side of the ring dominates
  if (balance < 0.36) return 0;

  const a2 = Math.hypot(c2, s2) * 0.25;
  const oddMean = oddSum * 0.125;
  if (a2 < 14 || a2 < oddMean * 1.9) return 0;

  // Penalize high 4th harmonic or tiny 2nd harmonic relative to total contrast
  if (a2 < contrast * 0.22) return 0;

  const lin = a2 - 1.4 * oddMean;
  if (lin < 12) return 0;

  // Purity-weighted score: cap raw amplitude so noisy ultra-high-contrast piece/shadow edges
  // never outrank clean, symmetric checkerboard X-junctions.
  return Math.min(lin, 55) * (a2 / (oddMean + 5)) * (0.5 + 0.5 * balance);
}

/** Subpixel saddle refinement via gradient-orthogonality minimization on the full-resolution frame. */
function refineSaddleSubpixel(frame: GrayFrame, pt: Pt, halfWin = 5): Pt {
  const { width: w, height: h, data } = frame;
  let curX = pt.x;
  let curY = pt.y;

  for (let iter = 0; iter < 2; iter++) {
    const cx = Math.round(curX);
    const cy = Math.round(curY);
    if (cx < halfWin + 1 || cy < halfWin + 1 || cx >= w - halfWin - 1 || cy >= h - halfWin - 1) break;

    let a = 0, b = 0, c = 0, rhsX = 0, rhsY = 0;
    for (let dy = -halfWin; dy <= halfWin; dy++) {
      const y = cy + dy;
      const row = y * w;
      for (let dx = -halfWin; dx <= halfWin; dx++) {
        const x = cx + dx;
        const gx = (data[row + x + 1] - data[row + x - 1]) * 0.5;
        const gy = (data[row + w + x] - data[row - w + x]) * 0.5;
        const gxx = gx * gx;
        const gxy = gx * gy;
        const gyy = gy * gy;
        a += gxx;
        b += gxy;
        c += gyy;
        rhsX += gxx * x + gxy * y;
        rhsY += gxy * x + gyy * y;
      }
    }
    const det = a * c - b * b;
    if (Math.abs(det) < 1e-3) break;
    const nx = (c * rhsX - b * rhsY) / det;
    const ny = (a * rhsY - b * rhsX) / det;
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) break;
    if (Math.hypot(nx - pt.x, ny - pt.y) > halfWin + 1) break;
    curX = nx;
    curY = ny;
  }
  return { x: curX, y: curY };
}

/** Detect rotation-invariant chessboard X-junction candidates in full-resolution camera pixels. */
function detectXJunctions(
  frame: GrayFrame,
  interior: InteriorPredicate | null,
): { candidates: XJunctionCandidate[]; workGray: Float32Array; scale: number; sw: number; sh: number } {
  const { width: w, height: h, data } = frame;
  const scale = w >= 900 ? 2 : 1;
  const sw = Math.floor(w / scale);
  const sh = Math.floor(h / scale);
  const n = sw * sh;

  // 1. Downscale to working resolution (at most ~640x480)
  const raw = new Float32Array(n);
  if (scale === 1) {
    for (let i = 0; i < n; i++) raw[i] = data[i];
  } else {
    for (let y = 0; y < sh; y++) {
      const y2 = y * 2;
      const r0 = y2 * w;
      const r1 = r0 + w;
      const outRow = y * sw;
      for (let x = 0; x < sw; x++) {
        const x2 = x * 2;
        raw[outRow + x] = 0.25 * (data[r0 + x2] + data[r0 + x2 + 1] + data[r1 + x2] + data[r1 + x2 + 1]);
      }
    }
  }

  // 2. Fast 3x3 separable blur to suppress sensor noise & tablecloth grain
  const tmp = new Float32Array(n);
  const blur = new Float32Array(n);
  for (let y = 0; y < sh; y++) {
    const row = y * sw;
    tmp[row] = raw[row];
    for (let x = 1; x < sw - 1; x++) tmp[row + x] = (raw[row + x - 1] + 2 * raw[row + x] + raw[row + x + 1]) * 0.25;
    tmp[row + sw - 1] = raw[row + sw - 1];
  }
  for (let x = 0; x < sw; x++) {
    blur[x] = tmp[x];
    blur[(sh - 1) * sw + x] = tmp[(sh - 1) * sw + x];
  }
  for (let y = 1; y < sh - 1; y++) {
    const row = y * sw;
    for (let x = 0; x < sw; x++) blur[row + x] = (tmp[row - sw + x] + 2 * tmp[row + x] + tmp[row + sw + x]) * 0.25;
  }

  // 3. Evaluate circular ring response on a 2px coarse grid, then hill-climb ONLY coarse 3x3 local maxima
  const r = Math.max(4, Math.min(7, Math.round(Math.min(sw, sh) / 80)));
  const ringOff = buildRingOffsets(r, sw);
  const pad = r + 2;
  const cw = (sw + 1) >> 1;
  const ch = (sh + 1) >> 1;
  const coarse = new Float32Array(cw * ch);

  for (let y = pad; y < sh - pad; y += 2) {
    const gy = y >> 1;
    const gRow = gy * cw;
    const row = y * sw;
    const fy = (y + 0.5) * scale;
    for (let x = pad; x < sw - pad; x += 2) {
      if (interior && !interior.contains((x + 0.5) * scale, fy)) continue;
      const sc = xJunctionRingScore(blur, row + x, ringOff);
      if (sc > 0) coarse[gRow + (x >> 1)] = sc;
    }
  }

  const rawPeaks: { x: number; y: number; score: number }[] = [];
  for (let gy = 1; gy < ch - 1; gy++) {
    const gRow = gy * cw;
    for (let gx = 1; gx < cw - 1; gx++) {
      const sc = coarse[gRow + gx];
      if (sc <= 0) continue;
      // Keep only 3x3 local maxima on the coarse grid
      if (
        sc < coarse[gRow - cw + gx - 1] || sc < coarse[gRow - cw + gx] || sc < coarse[gRow - cw + gx + 1] ||
        sc < coarse[gRow + gx - 1] || sc < coarse[gRow + gx + 1] ||
        sc < coarse[gRow + cw + gx - 1] || sc < coarse[gRow + cw + gx] || sc < coarse[gRow + cw + gx + 1]
      ) continue;

      // Refine 1px locally around this peak
      let bx = gx * 2, by = gy * 2, bs = sc;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = by + dy;
        if (ny < pad || ny >= sh - pad) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = bx + dx;
          if (nx < pad || nx >= sw - pad) continue;
          const ns = xJunctionRingScore(blur, ny * sw + nx, ringOff);
          if (ns > bs) { bs = ns; bx = nx; by = ny; }
        }
      }
      rawPeaks.push({ x: bx, y: by, score: bs });
    }
  }

  // 4. Greedy non-maximum suppression (radius ~10 px in working coords)
  rawPeaks.sort((a, b) => b.score - a.score);
  const nmsR = Math.max(7, r + 3);
  const nmsR2 = nmsR * nmsR;
  const kept: XJunctionCandidate[] = [];
  for (const p of rawPeaks) {
    let close = false;
    for (const k of kept) {
      const dx = p.x - k.x;
      const dy = p.y - k.y;
      if (dx * dx + dy * dy < nmsR2) { close = true; break; }
    }
    if (!close) {
      kept.push(p);
      if (kept.length >= 110) break;
    }
  }

  // 5. Lift to full-resolution coordinates and refine subpixel
  const candidates: XJunctionCandidate[] = kept.map((p) => {
    const fullPt = { x: (p.x + 0.5) * scale, y: (p.y + 0.5) * scale };
    const refined = refineSaddleSubpixel(frame, fullPt, Math.max(4, Math.round(r * scale * 0.55)));
    return { x: refined.x, y: refined.y, score: p.score };
  });

  return { candidates, workGray: blur, scale, sw, sh };
}

interface FittedLattice {
  H: number[]; // integer grid (u, v) -> camera (x, y)
  inliers: Map<string, { u: number; v: number; pt: Pt }>;
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
  rmsPx: number;
}

const gridKey = (u: number, v: number) => `${u},${v}`;

function fitProjectiveLattice(
  candidates: XJunctionCandidate[],
  frame: GrayFrame,
  workGray: Float32Array,
  scale: number,
  sw: number,
  sh: number,
  interior: InteriorPredicate | null,
): FittedLattice | null {
  const n = candidates.length;
  if (n < 9) return null;

  const minStep = Math.max(14, Math.min(frame.width, frame.height) * 0.02);
  const maxStep = Math.max(frame.width, frame.height) * 0.22;

  let best = null as FittedLattice | null;
  let bestScore = -Infinity;
  let bestCandidateIndices = new Set<number>();

  const maxSeeds = Math.min(n, 36);
  const triedSeeds = new Set<string>();

  for (let i0 = 0; i0 < maxSeeds; i0++) {
    // Skip points already explained by a strong discovered lattice (avoids rediscovering the same grid)
    if (best && best.inliers.size >= 16 && bestCandidateIndices.has(i0)) continue;
    const p0 = candidates[i0];
    // Find closest neighbors within plausible square size
    const neigh: { idx: number; dx: number; dy: number; d: number }[] = [];
    for (let j = 0; j < n; j++) {
      if (j === i0) continue;
      const dx = candidates[j].x - p0.x;
      const dy = candidates[j].y - p0.y;
      const d = Math.hypot(dx, dy);
      if (d >= minStep && d <= maxStep) neigh.push({ idx: j, dx, dy, d });
    }
    neigh.sort((a, b) => a.d - b.d);
    const near = neigh.slice(0, 6);
    if (near.length < 3) continue;

    // Try pairs (a, b) forming a valid 1x1 cell with a 4th corner p3 ≈ p1 + p2 - p0
    for (let ia = 0; ia < near.length; ia++) {
      const na = near[ia];
      for (let ib = ia + 1; ib < near.length; ib++) {
        const nb = near[ib];
        if (best && best.inliers.size >= 16 && bestCandidateIndices.has(i0) && bestCandidateIndices.has(na.idx) && bestCandidateIndices.has(nb.idx)) continue;
        const ratio = Math.max(na.d, nb.d) / Math.min(na.d, nb.d);
        if (ratio > 2.2) continue;
        const cosAng = (na.dx * nb.dx + na.dy * nb.dy) / (na.d * nb.d);
        if (Math.abs(cosAng) > 0.78) continue; // angle must be in ~[39°, 141°]

        // Ensure screen-clockwise basis: cross(v1, v2) > 0
        const cross = na.dx * nb.dy - na.dy * nb.dx;
        const n1 = cross > 0 ? na : nb;
        const n2 = cross > 0 ? nb : na;

        const p1 = candidates[n1.idx];
        const p2 = candidates[n2.idx];
        const pred3x = p1.x + p2.x - p0.x;
        const pred3y = p1.y + p2.y - p0.y;
        const tol3 = 0.28 * Math.min(n1.d, n2.d);

        let i3 = -1;
        let bestD3 = tol3;
        for (let k = 0; k < n; k++) {
          if (k === i0 || k === n1.idx || k === n2.idx) continue;
          const d3 = Math.hypot(candidates[k].x - pred3x, candidates[k].y - pred3y);
          if (d3 < bestD3) { bestD3 = d3; i3 = k; }
        }
        if (i3 < 0) continue;

        const p3 = candidates[i3];
        // Reject sqrt(2)-rotated diagonal sub-lattices: a true 1x1 chessboard square has NO X-junction
        // at its center and has uniform interior brightness across its 4 interior quadrants!
        const cx = 0.25 * (p0.x + p1.x + p2.x + p3.x);
        const cy = 0.25 * (p0.y + p1.y + p2.y + p3.y);
        const minEdge = Math.min(n1.d, n2.d);
        let centerHasCandidate = false;
        for (let k = 0; k < n; k++) {
          if (Math.hypot(candidates[k].x - cx, candidates[k].y - cy) < minEdge * 0.28) {
            centerHasCandidate = true;
            break;
          }
        }
        if (centerHasCandidate) continue;
        // Also check interior uniformity on blurred working image (a real square is uniform inside;
        // a diagonal cell straddles 2 light + 2 dark quarters with huge spread!)
        const qVals: number[] = [];
        for (const [u, v] of [[0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]]) {
          const sx = Math.round(((1 - u) * (1 - v) * p0.x + u * (1 - v) * p1.x + u * v * p3.x + (1 - u) * v * p2.x) / scale - 0.5);
          const sy = Math.round(((1 - u) * (1 - v) * p0.y + u * (1 - v) * p1.y + u * v * p3.y + (1 - u) * v * p2.y) / scale - 0.5);
          if (sx >= 0 && sy >= 0 && sx < sw && sy < sh) qVals.push(workGray[sy * sw + sx]);
        }
        if (qVals.length === 4 && Math.max(...qVals) - Math.min(...qVals) > 45) continue;

        const seedId = [i0, n1.idx, n2.idx, i3].sort((a, b) => a - b).join(",");
        if (triedSeeds.has(seedId)) continue;
        triedSeeds.add(seedId);

        // Grow projective lattice from this 1x1 seed cell
        const assigned = new Map<string, { u: number; v: number; idx: number; pt: Pt }>();
        const usedIdx = new Set<number>([i0, n1.idx, n2.idx, i3]);
        assigned.set(gridKey(0, 0), { u: 0, v: 0, idx: i0, pt: p0 });
        assigned.set(gridKey(1, 0), { u: 1, v: 0, idx: n1.idx, pt: p1 });
        assigned.set(gridKey(1, 1), { u: 1, v: 1, idx: i3, pt: candidates[i3] });
        assigned.set(gridKey(0, 1), { u: 0, v: 1, idx: n2.idx, pt: p2 });

        let H: number[];
        try {
          H = fitNormalizedHomography(
            [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
            [p0, p1, candidates[i3], p2],
          );
        } catch {
          continue;
        }

        let minU = 0, maxU = 1, minV = 0, maxV = 1;
        for (let round = 0; round < 7; round++) {
          const frontier = new Set<string>();
          for (const item of assigned.values()) {
            for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const nu = item.u + du;
              const nv = item.v + dv;
              if (Math.max(maxU, nu) - Math.min(minU, nu) > 6) continue;
              if (Math.max(maxV, nv) - Math.min(minV, nv) > 6) continue;
              const k = gridKey(nu, nv);
              if (!assigned.has(k)) frontier.add(k);
            }
          }
          if (!frontier.size) break;

          let added = 0;
          for (const fk of frontier) {
            const [u, v] = fk.split(",").map(Number);
            const pred = applyH(H, u, v);
            if (!Number.isFinite(pred.x) || !Number.isFinite(pred.y)) continue;
            if (pred.x < 0 || pred.y < 0 || pred.x >= frame.width || pred.y >= frame.height) continue;
            const px1 = applyH(H, u + 1, v);
            const py1 = applyH(H, u, v + 1);
            const step = Math.min(Math.hypot(px1.x - pred.x, px1.y - pred.y), Math.hypot(py1.x - pred.x, py1.y - pred.y));
            if (!Number.isFinite(step) || step < minStep * 0.5 || step > maxStep * 1.5) continue;
            const tol = Math.max(4, step * 0.22);

            let matchIdx = -1;
            let bestD = tol;
            for (let k = 0; k < n; k++) {
              if (usedIdx.has(k)) continue;
              const d = Math.hypot(candidates[k].x - pred.x, candidates[k].y - pred.y);
              if (d < bestD) { bestD = d; matchIdx = k; }
            }
            if (matchIdx >= 0) {
              usedIdx.add(matchIdx);
              assigned.set(fk, { u, v, idx: matchIdx, pt: candidates[matchIdx] });
              if (u < minU) minU = u;
              if (u > maxU) maxU = u;
              if (v < minV) minV = v;
              if (v > maxV) maxV = v;
              added++;
            }
          }
          if (!added) break;

          const src: Pt[] = [];
          const dst: Pt[] = [];
          for (const item of assigned.values()) {
            src.push({ x: item.u, y: item.v });
            dst.push(item.pt);
          }
          try {
            H = fitNormalizedHomography(src, dst);
          } catch {
            break;
          }
        }

        if (assigned.size < 9) continue;

        // Prune outliers (> 4px or > 0.14*step) and compute final RMS
        let sse = 0;
        const clean = new Map<string, { u: number; v: number; pt: Pt }>();
        for (const [k, item] of assigned) {
          const pred = applyH(H, item.u, item.v);
          const err = Math.hypot(pred.x - item.pt.x, pred.y - item.pt.y);
          if (err <= 5.0) {
            clean.set(k, { u: item.u, v: item.v, pt: item.pt });
            sse += err * err;
          }
        }
        if (clean.size < 9) continue;

        // Re-fit on clean inliers
        const src: Pt[] = [];
        const dst: Pt[] = [];
        let cMinU = Infinity, cMaxU = -Infinity, cMinV = Infinity, cMaxV = -Infinity;
        for (const item of clean.values()) {
          src.push({ x: item.u, y: item.v });
          dst.push(item.pt);
          if (item.u < cMinU) cMinU = item.u;
          if (item.u > cMaxU) cMaxU = item.u;
          if (item.v < cMinV) cMinV = item.v;
          if (item.v > cMaxV) cMaxV = item.v;
        }
        if (cMaxU - cMinU > 6 || cMaxV - cMinV > 6) continue;
        try {
          H = fitNormalizedHomography(src, dst);
        } catch {
          continue;
        }
        sse = 0;
        for (let k = 0; k < src.length; k++) {
          const pred = applyH(H, src[k].x, src[k].y);
          const dx = pred.x - dst[k].x;
          const dy = pred.y - dst[k].y;
          sse += dx * dx + dy * dy;
        }
        const rmsPx = Math.sqrt(sse / src.length);
        if (rmsPx > 3.5) continue;

        const score = clean.size - rmsPx * 1.5;
        if (score > bestScore) {
          bestScore = score;
          best = { H, inliers: clean, minU: cMinU, maxU: cMaxU, minV: cMinV, maxV: cMaxV, rmsPx };
          bestCandidateIndices = new Set(usedIdx);
        }
      }
    }
    // Early exit if we already found a rock-solid lattice with >= 24 inliers
    if (best && best.inliers.size >= 24 && best.rmsPx < 3.0) break;
  }

  if (!best) return null;

  // Tight outlier trim on final lattice (drops piece-shifted edge junctions > 2.5px when plenty of clean junctions exist)
  if (best.inliers.size >= 16) {
    const tight = new Map<string, { u: number; v: number; pt: Pt }>();
    const srcT: Pt[] = [];
    const dstT: Pt[] = [];
    for (const [k, item] of best.inliers) {
      const pred = applyH(best.H, item.u, item.v);
      if (Math.hypot(pred.x - item.pt.x, pred.y - item.pt.y) <= 2.5) {
        tight.set(k, item);
        srcT.push({ x: item.u, y: item.v });
        dstT.push(item.pt);
      }
    }
    if (tight.size >= 12 && tight.size < best.inliers.size) {
      try {
        const Ht = fitNormalizedHomography(srcT, dstT);
        let sse = 0;
        for (let k = 0; k < srcT.length; k++) {
          const pred = applyH(Ht, srcT[k].x, srcT[k].y);
          sse += (pred.x - dstT[k].x) ** 2 + (pred.y - dstT[k].y) ** 2;
        }
        const rmsT = Math.sqrt(sse / srcT.length);
        if (rmsT < best.rmsPx) {
          // Keep full min/max range of inliers for window search, but use the tighter homography Ht
          best = { ...best, H: Ht, rmsPx: rmsT };
        }
      } catch { /* keep original H */ }
    }
  }

  // Second-pass rescue: project all lattice nodes within a 7x7 neighborhood and pull in any crisp X-junctions
  // that were slightly below the initial NMS threshold, then re-fit H for maximal accuracy.
  const r = Math.max(4, Math.min(7, Math.round(Math.min(sw, sh) / 80)));
  const ringOff = buildRingOffsets(r, sw);
  const pad = r + 2;
  const expanded = new Map(best.inliers);
  let minU = best.minU, maxU = best.maxU, minV = best.minV, maxV = best.maxV;

  for (let v = best.minV - 3; v <= best.maxV + 3; v++) {
    for (let u = best.minU - 3; u <= best.maxU + 3; u++) {
      const k = gridKey(u, v);
      if (expanded.has(k)) continue;
      if (Math.max(maxU, u) - Math.min(minU, u) > 6) continue;
      if (Math.max(maxV, v) - Math.min(minV, v) > 6) continue;
      const pred = applyH(best.H, u, v);
      if (!Number.isFinite(pred.x) || !Number.isFinite(pred.y)) continue;
      if (interior && !interior.contains(pred.x, pred.y)) continue;
      const wx = Math.round(pred.x / scale - 0.5);
      const wy = Math.round(pred.y / scale - 0.5);
      if (wx < pad || wy < pad || wx >= sw - pad || wy >= sh - pad) continue;
      let bestLocal = 0, lx = wx, ly = wy;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const sc = xJunctionRingScore(workGray, (wy + dy) * sw + (wx + dx), ringOff);
          if (sc > bestLocal) { bestLocal = sc; lx = wx + dx; ly = wy + dy; }
        }
      }
      if (bestLocal < 35) continue;
      const refPt = refineSaddleSubpixel(frame, { x: (lx + 0.5) * scale, y: (ly + 0.5) * scale }, 5);
      if (Math.hypot(refPt.x - pred.x, refPt.y - pred.y) <= 4.0) {
        expanded.set(k, { u, v, pt: refPt });
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
  }

  if (expanded.size > best.inliers.size) {
    const src: Pt[] = [];
    const dst: Pt[] = [];
    for (const item of expanded.values()) {
      src.push({ x: item.u, y: item.v });
      dst.push(item.pt);
    }
    try {
      const H2 = fitNormalizedHomography(src, dst);
      let sse = 0;
      for (let k = 0; k < src.length; k++) {
        const pred = applyH(H2, src[k].x, src[k].y);
        sse += (pred.x - dst[k].x) ** 2 + (pred.y - dst[k].y) ** 2;
      }
      const rms2 = Math.sqrt(sse / src.length);
      if (rms2 <= 3.0) {
        return { H: H2, inliers: expanded, minU, maxU, minV, maxV, rmsPx: rms2 };
      }
    } catch { /* keep original best */ }
  }

  return best;
}

// --- Step 4: Locate the exact 8x8 board window [u0..u0+8] x [v0..v0+8] in lattice coordinates ---

interface Rgb { r: number; g: number; b: number; l: number }

function sampleRgb(frame: GrayFrame, x: number, y: number): Rgb | null {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= frame.width || iy >= frame.height) return null;
  const i = iy * frame.width + ix;
  const l = frame.data[i];
  if (frame.rgba && frame.rgba.length === frame.width * frame.height * 4) {
    return { r: frame.rgba[i * 4], g: frame.rgba[i * 4 + 1], b: frame.rgba[i * 4 + 2], l };
  }
  return { r: l, g: l, b: l, l };
}

function medianVal(xs: number[]): number {
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

function medianRgb(samples: Rgb[]): Rgb {
  return {
    r: medianVal(samples.map((s) => s.r)),
    g: medianVal(samples.map((s) => s.g)),
    b: medianVal(samples.map((s) => s.b)),
    l: medianVal(samples.map((s) => s.l)),
  };
}

function rgbDist(a: Rgb, b: Rgb): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

/**
 * Given a fitted lattice homography `H` covering matched internal X-junctions `[minU..maxU] x [minV..maxV]`,
 * find the exact integer board origin `(u0, v0)` such that `[u0..u0+8] x [v0..v0+8]` is the 8x8 playing surface.
 */
function findBoardWindowInLattice(
  frame: GrayFrame,
  lattice: FittedLattice,
  interior: InteriorPredicate | null,
): { u0: number; v0: number; lightParity: number; lightRgb: Rgb; darkRgb: Rgb } | null {
  const { H, inliers, minU, maxU, minV, maxV } = lattice;

  // 1. Sample clean interior squares enclosed by matched X-junctions to learn exact dark & light square colors
  const parSamples: [Rgb[], Rgb[]] = [[], []];
  for (let v = minV; v < maxV; v++) {
    for (let u = minU; u < maxU; u++) {
      // Require at least 3 of the 4 corners of this cell to be matched X-junctions
      let corners = 0;
      if (inliers.has(gridKey(u, v))) corners++;
      if (inliers.has(gridKey(u + 1, v))) corners++;
      if (inliers.has(gridKey(u + 1, v + 1))) corners++;
      if (inliers.has(gridKey(u, v + 1))) corners++;
      if (corners < 3) continue;
      const p = applyH(H, u + 0.5, v + 0.5);
      const s = sampleRgb(frame, p.x, p.y);
      if (!s) continue;
      const par = ((u + v) % 2 + 2) % 2;
      parSamples[par].push(s);
    }
  }
  if (parSamples[0].length < 2 || parSamples[1].length < 2) return null;

  const med0 = medianRgb(parSamples[0]);
  const med1 = medianRgb(parSamples[1]);
  const lightParity = med0.l >= med1.l ? 0 : 1;
  const lightRgb = lightParity === 0 ? med0 : med1;
  const darkRgb = lightParity === 0 ? med1 : med0;
  const colorSep = rgbDist(lightRgb, darkRgb);
  if (colorSep < 18) return null;

  // 2. Determine valid candidate 8x8 board origins (u0, v0).
  // Use grid lines with >= 3 matched X-junctions as the dense core span so 1-2 stray
  // piece-head reflections near the border can never lock out the true 8x8 board window.
  const uCounts = new Map<number, number>();
  const vCounts = new Map<number, number>();
  for (const item of inliers.values()) {
    uCounts.set(item.u, (uCounts.get(item.u) ?? 0) + 1);
    vCounts.set(item.v, (vCounts.get(item.v) ?? 0) + 1);
  }
  const coreLines = (counts: Map<number, number>, lo: number, hi: number): [number, number] => {
    const strong = [...counts.entries()].filter(([, c]) => c >= 3).map(([k]) => k);
    if (strong.length >= 2) return [Math.min(...strong), Math.max(...strong)];
    const med = [...counts.entries()].filter(([, c]) => c >= 2).map(([k]) => k);
    if (med.length >= 2) return [Math.min(...med), Math.max(...med)];
    return [lo, hi];
  };
  const [cMinU, cMaxU] = coreLines(uCounts, minU, maxU);
  const [cMinV, cMaxV] = coreLines(vCounts, minV, maxV);

  const uSpan = cMaxU - cMinU;
  const vSpan = cMaxV - cMinV;
  const u0Lo = uSpan <= 6 ? cMaxU - 7 : cMinU - 1;
  const u0Hi = uSpan <= 6 ? cMinU - 1 : cMaxU - 7;
  const v0Lo = vSpan <= 6 ? cMaxV - 7 : cMinV - 1;
  const v0Hi = vSpan <= 6 ? cMinV - 1 : cMaxV - 7;

  // 3. Lighting-gradient-invariant scorer: measure the signed local luma step across every
  // internal square-to-square edge (light-parity square minus adjacent dark-parity square).
  // Adjacent squares share the same local projector illumination, and sampling near the two
  // ends of each shared edge avoids pieces sitting in square centers.
  const edgeCache = new Map<string, number>();
  const sampleEdgeStep = (u1: number, v1: number, u2: number, v2: number): number => {
    const key = `${u1},${v1}:${u2},${v2}`;
    const cached = edgeCache.get(key);
    if (cached !== undefined) return cached;

    const par1 = (((u1 + v1) % 2) + 2) % 2;
    const sign = par1 === lightParity ? 1 : -1; // +1 if cell 1 is expected light, -1 if dark
    const isVert = u2 !== u1; // shared edge runs along v
    const off = 0.17;
    const deltas: number[] = [];

    for (const t of [0.16, 0.38, 0.62, 0.84]) {
      const p1 = isVert ? applyH(H, u2 - off, v1 + t) : applyH(H, u1 + t, v2 - off);
      const p2 = isVert ? applyH(H, u2 + off, v1 + t) : applyH(H, u1 + t, v2 + off);
      if (!Number.isFinite(p1.x) || !Number.isFinite(p1.y) || !Number.isFinite(p2.x) || !Number.isFinite(p2.y)) continue;
      if (interior && (!interior.contains(p1.x, p1.y) || !interior.contains(p2.x, p2.y))) continue;
      const s1 = sampleRgb(frame, p1.x, p1.y);
      const s2 = sampleRgb(frame, p2.x, p2.y);
      if (!s1 || !s2) continue;
      deltas.push(sign * (s1.l - s2.l));
    }

    if (deltas.length < 2) {
      edgeCache.set(key, -25);
      return -25;
    }
    deltas.sort((a, b) => b - a);
    // Symmetric median across the 4 edge-side sample pairs: real checkerboard edges agree
    // across all 8 squares of a rank/file; uniform piece shadows crossing onto a border have
    // opposite signs on alternating squares and cancel symmetrically to ~0!
    const mid = deltas.length >= 4 ? 0.5 * (deltas[1] + deltas[2]) : deltas[Math.floor(deltas.length / 2)];
    const score = Math.max(-65, Math.min(65, mid));
    edgeCache.set(key, score);
    return score;
  };

  let bestU0 = Math.min(u0Lo, u0Hi);
  let bestV0 = Math.min(v0Lo, v0Hi);
  let bestWinScore = -Infinity;

  const uStart = Math.min(u0Lo, u0Hi), uEnd = Math.max(u0Lo, u0Hi);
  const vStart = Math.min(v0Lo, v0Hi), vEnd = Math.max(v0Lo, v0Hi);

  const debugWindow = typeof process !== "undefined" && Boolean(process.env?.DEBUG_W);
  if (debugWindow) {
    for (let u = uStart - 1; u <= uEnd + 8; u++) {
      let withinRow = 0, nextRow = 0;
      for (let v = vStart; v < vStart + 7; v++) withinRow += sampleEdgeStep(u, v, u, v + 1);
      for (let v = vStart; v < vStart + 8; v++) nextRow += sampleEdgeStep(u, v, u + 1, v);
      console.log(`  row u=${u}: within=${withinRow.toFixed(1)} toNext=${nextRow.toFixed(1)}`);
    }
  }
  for (let v0 = vStart; v0 <= vEnd; v0++) {
    for (let u0 = uStart; u0 <= uEnd; u0++) {
      let edgeSum = 0;
      // All 7x8 = 56 internal vertical edges (between (u0+c, v0+r) and (u0+c+1, v0+r))
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 7; c++) {
          edgeSum += sampleEdgeStep(u0 + c, v0 + r, u0 + c + 1, v0 + r);
        }
      }
      // All 8x7 = 56 internal horizontal edges (between (u0+c, v0+r) and (u0+c, v0+r+1))
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 8; c++) {
          edgeSum += sampleEdgeStep(u0 + c, v0 + r, u0 + c, v0 + r + 1);
        }
      }

      if (debugWindow) {
        console.log(`  win (${u0},${v0}) edgeSum=${edgeSum.toFixed(1)}`);
      }
      if (edgeSum > bestWinScore) {
        bestWinScore = edgeSum;
        bestU0 = u0;
        bestV0 = v0;
      }
    }
  }

  return { u0: bestU0, v0: bestV0, lightParity, lightRgb, darkRgb };
}

// --- Step 5: Orient [a8, h8, h1, a1] cleanly ---

function rotateQuad(c: Pt[], r: number): Pt[] {
  return [0, 1, 2, 3].map((i) => c[(i + r) % 4]);
}

function orientDetectedQuad(frame: GrayFrame, corners: Pt[], lightRgb: Rgb, darkRgb: Rgb): { corners: Pt[]; orientSource: string } {
  // Ensure clockwise winding in image space (positive shoelace area in y-down coords)
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    area += a.x * b.y - b.x * a.y;
  }
  const cw = area >= 0 ? corners : [corners[0], corners[3], corners[2], corners[1]];

  // 1. Kill 90° spin using square polarity across the full board (using rim medians so pieces don't confuse polarity).
  // a8 (col=0, row=0) is LIGHT; dark when (col + row) % 2 === 1.
  const polarityOf = (q: Pt[]): number => {
    const H = fitNormalizedHomography([{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], q);
    let score = 0;
    // Focus on middle ranks 3..6 (rows 2..5) first, plus all squares, so pieces on ranks 1-2 & 7-8 never flip polarity
    for (let row = 2; row <= 5; row++) {
      for (let col = 0; col < 8; col++) {
        const p = applyH(H, col + 0.5, row + 0.5);
        const s = sampleRgb(frame, p.x, p.y);
        if (!s) continue;
        const isDark = (col + row) % 2 === 1;
        const dDark = rgbDist(s, darkRgb);
        const dLight = rgbDist(s, lightRgb);
        score += isDark ? (dLight - dDark) : (dDark - dLight);
      }
    }
    return score;
  };

  const p0 = polarityOf(cw);
  const p1 = polarityOf(rotateQuad(cw, 1));
  const baseR = p0 >= p1 ? 0 : 1;
  const candA = rotateQuad(cw, baseR);
  const candB = rotateQuad(cw, (baseR + 2) % 4);

  // 2. Kill 180° spin:
  // (a) Piece brightness wing delta: ranks 1-2 (rows 6-7, White pieces) vs ranks 7-8 (rows 0-1, Black pieces).
  const wingBrightness = (q: Pt[]): number => {
    const H = fitNormalizedHomography([{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], q);
    const meanRows = (rows: number[]) => {
      let s = 0, n = 0;
      for (const row of rows) {
        for (let col = 0; col < 8; col++) {
          for (const [du, dv] of [[0.5, 0.5], [0.4, 0.5], [0.6, 0.5], [0.5, 0.4], [0.5, 0.6]]) {
            const p = applyH(H, col + du, row + dv);
            const px = sampleRgb(frame, p.x, p.y);
            if (px) { s += px.l; n++; }
          }
        }
      }
      return n ? s / n : 0;
    };
    return meanRows([6, 7]) - meanRows([0, 1]);
  };

  const deltaA = wingBrightness(candA);
  if (Math.abs(deltaA) > 15) {
    return { corners: deltaA > 0 ? candA : candB, orientSource: "pieces" };
  }

  // (b) Printed border labels (a-h / 1-8)
  const imgData = frameToImageData(frame);
  const labeled = applyBorderLabels(imgData, candA);
  if (labeled.labels) {
    // Only accept 0° or 180° rotation consistent with square polarity
    const dToA = Math.hypot(labeled.corners[0].x - candA[0].x, labeled.corners[0].y - candA[0].y);
    const dToB = Math.hypot(labeled.corners[0].x - candB[0].x, labeled.corners[0].y - candB[0].y);
    if (dToA < 10 || dToB < 10) {
      return { corners: dToA <= dToB ? candA : candB, orientSource: "labels" };
    }
  }

  // (c) Canonical tie-break: place rank 1 (h1, a1) toward the bottom of the camera image
  const lowA = 0.5 * (candA[2].y + candA[3].y);
  const lowB = 0.5 * (candB[2].y + candB[3].y);
  return { corners: lowA >= lowB ? candA : candB, orientSource: "canonical" };
}

/**
 * Rotation-invariant, occlusion-tolerant chessboard detector using circular-ring X-junctions
 * and projective partial-grid lattice growing.
 */
export function detectBoardByLattice(
  frame: GrayFrame,
  opts: { camToProj?: number[]; projSize?: { w: number; h: number }; projectorInset?: number } = {},
): { corners: Pt[]; inlierCount: number; rmsPx: number; orientSource: string } | null {
  if (frame.width < 64 || frame.height < 64) return null;
  const interior = makeProjectorInteriorPredicate(opts.camToProj, opts.projSize, opts.projectorInset ?? 0.035);

  const { candidates, workGray, scale, sw, sh } = detectXJunctions(frame, interior);
  if (candidates.length < 9) return null;

  const lattice = fitProjectiveLattice(candidates, frame, workGray, scale, sw, sh, interior);
  if (!lattice) return null;

  const win = findBoardWindowInLattice(frame, lattice, interior);
  if (!win) return null;

  const rawCorners: Pt[] = [
    applyH(lattice.H, win.u0, win.v0),
    applyH(lattice.H, win.u0 + 8, win.v0),
    applyH(lattice.H, win.u0 + 8, win.v0 + 8),
    applyH(lattice.H, win.u0, win.v0 + 8),
  ];
  if (rawCorners.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;

  // Reject degenerate quads or tiny regions
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = rawCorners[i], b = rawCorners[(i + 1) % 4];
    area += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(area) * 0.5 < frame.width * frame.height * 0.015) return null;

  const oriented = orientDetectedQuad(frame, rawCorners, win.lightRgb, win.darkRgb);
  return {
    corners: oriented.corners,
    inlierCount: lattice.inliers.size,
    rmsPx: lattice.rmsPx,
    orientSource: oriented.orientSource,
  };
}

/**
 * Automatically locate the 4 physical chessboard corners [a8, h8, h1, a1] in a white-illuminated
 * projector calibration camera frame.
 *
 * 1. Rotation-invariant X-junction lattice detector (masked to projector interior when `camToProj` is known).
 * 2. Fallback to `detectCornersByShape` + `applyBorderLabels` on the projector-masked frame.
 * 3. Fallback to `findBoardCorners` on the projector-masked frame.
 * 4. Optional `boardSeed` fallback.
 */
export function detectProjectedBoardCorners(
  frame: GrayFrame,
  opts: ProjectedBoardDetectOpts = {},
): ProjectedBoardDetectResult {
  const t0 = performance.now();

  // 1. Primary: rotation-invariant partial-grid X-junction lattice detector
  const lattice = detectBoardByLattice(frame, {
    camToProj: opts.camToProj,
    projSize: opts.projSize,
    projectorInset: opts.projectorInset,
  });
  if (lattice) {
    return {
      corners: lattice.corners,
      source: `auto:lattice(${lattice.inlierCount}pts,${lattice.orientSource})`,
      durationMs: performance.now() - t0,
      inlierCount: lattice.inlierCount,
      latticeRmsPx: lattice.rmsPx,
    };
  }

  // 2. Fallback: mask out projector border before running legacy shape/edge detectors
  const masked = opts.camToProj && opts.projSize
    ? maskFrameToProjectorInterior(frame, opts.camToProj, opts.projSize, opts.projectorInset ?? 0.04)
    : frame;

  const imgData = frameToImageData(masked);
  const shape = detectCornersByShape(imgData);
  if (shape) {
    const labeled = applyBorderLabels(imgData, shape.corners);
    return {
      corners: labeled.corners,
      source: labeled.labels ? "auto:shape+labels" : "auto:shape",
      durationMs: performance.now() - t0,
    };
  }

  const fb = findBoardCorners(masked);
  if (fb && fb.length === 4) {
    return { corners: fb, source: "auto:findBoard", durationMs: performance.now() - t0 };
  }

  const seed = opts.boardSeed?.(frame) ?? null;
  if (seed && seed.length === 4) {
    return { corners: seed, source: "boardSeed", durationMs: performance.now() - t0 };
  }

  return { corners: [], source: "none", durationMs: performance.now() - t0 };
}

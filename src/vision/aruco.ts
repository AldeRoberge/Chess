import { applyH, solveHomography } from "./homography";
import type { GrayFrame, Pt } from "./types";

/**
 * Standard OpenCV DICT_4X4_50 marker bitmasks (16 bits per marker, MSB = top-left of 4x4 inner grid).
 * IDs 0..3 correspond to chessboard outer corners: 0 = a8, 1 = h8, 2 = h1, 3 = a1.
 */
export const ARUCO_4X4_50: readonly number[] = [
  0x4a57, // 0: a8
  0x9a4b, // 1: h8
  0xd562, // 2: h1
  0x2c9d, // 3: a1
  0x61b4, // 4
  0xb82e, // 5
  0x3f09, // 6
  0xe4c1, // 7
];

export interface ArucoMarker {
  id: number;
  /** 4 corners in camera pixel coordinates, ordered TL, TR, BR, BL in marker's canonical orientation. */
  corners: [Pt, Pt, Pt, Pt];
  center: Pt;
  /** Hamming distance of best dictionary match (0 = exact). */
  hamming: number;
}

function rotateBits4x4(bits: number): number {
  let out = 0;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      // bit index in 4x4 row-major from MSB (15) down to LSB (0)
      const srcBit = 15 - (r * 4 + c);
      const val = (bits >> srcBit) & 1;
      const nr = c;
      const nc = 3 - r;
      const dstBit = 15 - (nr * 4 + nc);
      out |= val << dstBit;
    }
  }
  return out;
}

function popcount16(x: number): number {
  let c = 0;
  for (let v = x & 0xffff; v; v &= v - 1) c++;
  return c;
}

/** Generate a 6x6 ArUco marker SVG (1-cell black border + 4x4 inner data bits). */
export function arucoMarkerSvg(id: number, sizePx = 180, label?: string): string {
  const bits = ARUCO_4X4_50[id];
  if (bits == null) throw new Error(`Unsupported ArUco 4x4_50 id: ${id}`);
  const cell = sizePx / 6;
  const rects: string[] = [
    `<rect x="0" y="0" width="${sizePx}" height="${sizePx}" fill="#000"/>`,
  ];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const bit = (bits >> (15 - (r * 4 + c))) & 1;
      if (bit) {
        rects.push(
          `<rect x="${(c + 1) * cell}" y="${(r + 1) * cell}" width="${cell + 0.3}" height="${cell + 0.3}" fill="#fff"/>`,
        );
      }
    }
  }
  const caption = label
    ? `<text x="${sizePx / 2}" y="${sizePx + 18}" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="bold" fill="#111">${label}</text>`
    : "";
  const totalH = label ? sizePx + 26 : sizePx;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${totalH}" viewBox="0 0 ${sizePx} ${totalH}">${rects.join("")}${caption}</svg>`;
}

/** Open a clean printable HTML sheet with the 4 chessboard corner ArUco markers (a8, h8, h1, a1). */
export function openArucoPrintSheet(): void {
  const win = window.open("", "_blank", "width=820,height=900");
  if (!win) return;
  const cards = [
    { id: 0, label: "ID 0 — a8 (Top-Left)" },
    { id: 1, label: "ID 1 — h8 (Top-Right)" },
    { id: 2, label: "ID 2 — h1 (Bottom-Right)" },
    { id: 3, label: "ID 3 — a1 (Bottom-Left)" },
  ]
    .map(
      (m) =>
        `<div class="card">${arucoMarkerSvg(m.id, 220, m.label)}</div>`,
    )
    .join("");
  win.document.write(`<!doctype html><html><head><title>Chessboard ArUco Markers</title>
<style>
  body{font-family:sans-serif;margin:24px;background:#fff;color:#111}
  h1{font-size:18px;margin:0 0 8px}
  p{font-size:13px;color:#444;margin:0 0 20px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:32px;max-width:540px}
  .card{border:1px dashed #999;padding:18px;display:grid;place-items:center}
  @media print{button{display:none}}
</style></head><body>
<h1>Chessboard Corner ArUco Markers (DICT_4X4_50)</h1>
<p>Print and place each marker next to its corresponding board corner (white pieces on ranks 1–2, black on 7–8).</p>
<div class="grid">${cards}</div>
<p style="margin-top:20px"><button onclick="window.print()">Print markers</button></p>
</body></html>`);
  win.document.close();
}

/** Compute adaptive binary mask (1 = dark pixel, 0 = bright pixel) using an integral image. */
function adaptiveDarkMask(frame: GrayFrame, halfWin = 11, bias = 8): Uint8Array {
  const { width: w, height: h, data } = frame;
  const stride = w + 1;
  const integ = new Uint32Array((h + 1) * stride);
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = y * w;
    const iOff = (y + 1) * stride;
    const prevOff = y * stride;
    for (let x = 0; x < w; x++) {
      rowSum += data[rowOff + x];
      integ[iOff + x + 1] = integ[prevOff + x + 1] + rowSum;
    }
  }
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - halfWin);
    const y1 = Math.min(h - 1, y + halfWin);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - halfWin);
      const x1 = Math.min(w - 1, x + halfWin);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integ[(y1 + 1) * stride + (x1 + 1)] -
        integ[y0 * stride + (x1 + 1)] -
        integ[(y1 + 1) * stride + x0] +
        integ[y0 * stride + x0];
      if (data[y * w + x] * area < sum - bias * area) {
        mask[y * w + x] = 1;
      }
    }
  }
  return mask;
}

/** Find 4 extreme corners of a connected dark component and verify it forms a valid convex quad. */
function quadFromComponent(ptsX: number[], ptsY: number[]): [Pt, Pt, Pt, Pt] | null {
  let tl = 0, tr = 0, br = 0, bl = 0;
  let minS = Infinity, maxS = -Infinity, maxD = -Infinity, minD = Infinity;
  for (let i = 0; i < ptsX.length; i++) {
    const x = ptsX[i], y = ptsY[i];
    const s = x + y, d = x - y;
    if (s < minS) { minS = s; tl = i; }
    if (s > maxS) { maxS = s; br = i; }
    if (d > maxD) { maxD = d; tr = i; }
    if (d < minD) { minD = d; bl = i; }
  }
  const quad: [Pt, Pt, Pt, Pt] = [
    { x: ptsX[tl], y: ptsY[tl] },
    { x: ptsX[tr], y: ptsY[tr] },
    { x: ptsX[br], y: ptsY[br] },
    { x: ptsX[bl], y: ptsY[bl] },
  ];
  // Check convex & minimum edge length
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4], c = quad[(i + 2) % 4];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 12) return null;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 50) return null;
    const s = cross > 0 ? 1 : -1;
    if (sign && s !== sign) return null;
    sign = s;
  }
  return quad;
}

/**
 * Detect ArUco DICT_4X4_50 markers (IDs 0..7) in a grayscale frame.
 */
export function detectArucoMarkers(
  frame: GrayFrame,
  opts: { minArea?: number; maxAreaFrac?: number; maxHamming?: number; allowedIds?: readonly number[] } = {},
): ArucoMarker[] {
  const { width: w, height: h, data } = frame;
  const n = w * h;
  if (w < 24 || h < 24) return [];

  const mask = adaptiveDarkMask(frame, Math.max(7, Math.round(Math.min(w, h) / 40)), 5);
  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  const minArea = opts.minArea ?? Math.max(80, Math.round(n * 0.0003));
  const maxArea = n * (opts.maxAreaFrac ?? 0.2);
  const maxHamming = opts.maxHamming ?? 2;

  const found: ArucoMarker[] = [];

  for (let start = 0; start < n; start++) {
    if (!mask[start] || visited[start]) continue;
    let head = 0, tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    const bX: number[] = [];
    const bY: number[] = [];
    let minX = w, maxX = 0, minY = h, maxY = 0;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      const isBorder =
        x === 0 || x === w - 1 || y === 0 || y === h - 1 ||
        !mask[idx - 1] || !mask[idx + 1] || !mask[idx - w] || !mask[idx + w];
      if (isBorder) { bX.push(x); bY.push(y); }

      if (x > 0 && mask[idx - 1] && !visited[idx - 1]) { visited[idx - 1] = 1; queue[tail++] = idx - 1; }
      if (x + 1 < w && mask[idx + 1] && !visited[idx + 1]) { visited[idx + 1] = 1; queue[tail++] = idx + 1; }
      if (y > 0 && mask[idx - w] && !visited[idx - w]) { visited[idx - w] = 1; queue[tail++] = idx - w; }
      if (y + 1 < h && mask[idx + w] && !visited[idx + w]) { visited[idx + w] = 1; queue[tail++] = idx + w; }
    }

    const bboxArea = (maxX - minX + 1) * (maxY - minY + 1);
    if (bboxArea < minArea || bboxArea > maxArea || bX.length < 16) continue;

    const quad = quadFromComponent(bX, bY);
    if (!quad) continue;

    let H: number[];
    try {
      H = solveHomography(
        [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }],
        quad,
      );
    } catch {
      continue;
    }

    // Sample 6x6 cell intensities (3x3 sub-samples per cell)
    const cells = new Float32Array(36);
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        let sum = 0, cnt = 0;
        for (const dy of [0.3, 0.5, 0.7]) {
          for (const dx of [0.3, 0.5, 0.7]) {
            const p = applyH(H, c + dx, r + dy);
            const px = Math.round(p.x), py = Math.round(p.y);
            if (px >= 0 && px < w && py >= 0 && py < h) {
              sum += data[py * w + px];
              cnt++;
            }
          }
        }
        cells[r * 6 + c] = cnt ? sum / cnt : 0;
      }
    }

    // Border cells (20 cells) must be dark, inner 4x4 (16 cells) provide dynamic threshold
    let borderSum = 0, borderCnt = 0;
    let minVal = 255, maxVal = 0;
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        const v = cells[r * 6 + c];
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
        if (r === 0 || r === 5 || c === 0 || c === 5) {
          borderSum += v;
          borderCnt++;
        }
      }
    }
    if (maxVal - minVal < 30) continue;
    const thr = (minVal + maxVal) * 0.5;
    if (borderSum / borderCnt > thr) continue;

    let borderErrors = 0;
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        if ((r === 0 || r === 5 || c === 0 || c === 5) && cells[r * 6 + c] > thr) {
          borderErrors++;
        }
      }
    }
    if (borderErrors > 2) continue;

    let bits = 0;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const v = cells[(r + 1) * 6 + (c + 1)];
        const bit = v > thr ? 1 : 0;
        bits |= bit << (15 - (r * 4 + c));
      }
    }

    // Match against dictionary across 4 rotations
    let bestId = -1, bestRot = 0, bestDist = 99;
    let rotBits = bits;
    const idList = opts.allowedIds ?? ARUCO_4X4_50.map((_, idx) => idx);
    for (let rot = 0; rot < 4; rot++) {
      for (const id of idList) {
        if (ARUCO_4X4_50[id] == null) continue;
        const d = popcount16(rotBits ^ ARUCO_4X4_50[id]);
        if (d < bestDist) {
          bestDist = d;
          bestId = id;
          bestRot = rot;
        }
      }
      rotBits = rotateBits4x4(rotBits);
    }

    if (bestId >= 0 && bestDist <= maxHamming) {
      // Reorder quad corners so canonical marker orientation is [TL, TR, BR, BL]
      const shift = (4 - bestRot) % 4;
      const ordered: [Pt, Pt, Pt, Pt] = [
        quad[shift % 4],
        quad[(shift + 1) % 4],
        quad[(shift + 2) % 4],
        quad[(shift + 3) % 4],
      ];
      const center = {
        x: (ordered[0].x + ordered[1].x + ordered[2].x + ordered[3].x) / 4,
        y: (ordered[0].y + ordered[1].y + ordered[2].y + ordered[3].y) / 4,
      };
      // Deduplicate same ID (keep lowest hamming)
      const prev = found.findIndex((m) => m.id === bestId);
      if (prev >= 0) {
        if (bestDist < found[prev].hamming) found[prev] = { id: bestId, corners: ordered, center, hamming: bestDist };
      } else {
        found.push({ id: bestId, corners: ordered, center, hamming: bestDist });
      }
    }
  }

  return found;
}

/**
 * Derive the 4 chessboard corners [a8, h8, h1, a1] from detected ArUco corner markers (IDs 0, 1, 2, 3).
 * Uses each marker's inner corner closest to the centroid of all 4 markers.
 */
export function boardCornersFromAruco(markers: ArucoMarker[]): [Pt, Pt, Pt, Pt] | null {
  const m0 = markers.find((m) => m.id === 0);
  const m1 = markers.find((m) => m.id === 1);
  const m2 = markers.find((m) => m.id === 2);
  const m3 = markers.find((m) => m.id === 3);
  if (!m0 || !m1 || !m2 || !m3) return null;

  const list = [m0, m1, m2, m3];
  const cx = list.reduce((s, m) => s + m.center.x, 0) / 4;
  const cy = list.reduce((s, m) => s + m.center.y, 0) / 4;

  const innerCorner = (m: ArucoMarker): Pt => {
    let best = m.corners[0], bestD = Infinity;
    for (const c of m.corners) {
      const d = Math.hypot(c.x - cx, c.y - cy);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  };

  return [innerCorner(m0), innerCorner(m1), innerCorner(m2), innerCorner(m3)];
}

export interface ProjectedArucoSpec {
  id: number;
  x: number;
  y: number;
  size: number;
}

/** Generate 4 ArUco markers (IDs 0..3) in projector pixel coordinates with configurable scale & inset. */
export function projectedArucoGrid(
  projW: number,
  projH: number,
  opts: { scale?: number; inset?: number; offsetX?: number; offsetY?: number } = {},
): ProjectedArucoSpec[] {
  const scale = opts.scale ?? 0.09;
  const inset = opts.inset ?? 0.34;
  const ox = (opts.offsetX ?? 0) * projW;
  const oy = (opts.offsetY ?? 0) * projH;
  const size = Math.max(36, Math.round(Math.min(projW, projH) * scale));
  const cx0 = projW * inset + ox, cx1 = projW * (1 - inset) + ox;
  const cy0 = projH * inset + oy, cy1 = projH * (1 - inset) + oy;
  return [
    { id: 0, x: cx0, y: cy0, size },
    { id: 1, x: cx1, y: cy0, size },
    { id: 2, x: cx1, y: cy1, size },
    { id: 3, x: cx0, y: cy1, size },
  ];
}

/** Generate a 3x2 grid of 6 small ArUco markers (IDs 0..5) to maximize hits around board/piece clutter. */
export function projectedArucoGrid3x2(
  projW: number,
  projH: number,
  scale = 0.085,
): ProjectedArucoSpec[] {
  const size = Math.max(36, Math.round(Math.min(projW, projH) * scale));
  const xs = [projW * 0.25, projW * 0.5, projW * 0.75];
  const ys = [projH * 0.32, projH * 0.68];
  const specs: ProjectedArucoSpec[] = [];
  let id = 0;
  for (const y of ys) {
    for (const x of xs) {
      specs.push({ id: id++, x, y, size });
    }
  }
  return specs;
}

/** Pair each detected ArUco marker's 4 corners with its known projector pixel corners. */
export function correspondencesFromProjectedAruco(
  detected: ArucoMarker[],
  specs: ProjectedArucoSpec[],
): { cam: Pt; proj: Pt }[] {
  const byId = new Map(specs.map((s) => [s.id, s]));
  const pairs: { cam: Pt; proj: Pt }[] = [];
  for (const m of detected) {
    const spec = byId.get(m.id);
    if (!spec) continue;
    const half = spec.size / 2;
    const projCorners: [Pt, Pt, Pt, Pt] = [
      { x: spec.x - half, y: spec.y - half },
      { x: spec.x + half, y: spec.y - half },
      { x: spec.x + half, y: spec.y + half },
      { x: spec.x - half, y: spec.y + half },
    ];
    for (let k = 0; k < 4; k++) {
      pairs.push({ cam: m.corners[k], proj: projCorners[k] });
    }
  }
  return pairs;
}

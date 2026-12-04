import type { Pt } from "../vision/types";
import { applyH, invertH, solveHomography } from "../vision/homography";
import { sqIndex } from "../vision/types";

export const DEFAULT_SQUARE_MM = 50;

export interface SpatialTransform {
  squareMm: number;
  boardMmToCam: number[];
  camToBoardMm: number[];
  camToProj: number[];
  projToCam: number[];
  boardMmToProj: number[];
  projToBoardMm: number[];
  toCamFromBoardMm(p: Pt): Pt;
  toBoardMmFromCam(p: Pt): Pt;
  toProjFromCam(p: Pt): Pt;
  toCamFromProj(p: Pt): Pt;
  toProjFromBoardMm(p: Pt): Pt;
  toBoardMmFromProj(p: Pt): Pt;
}

export interface AlignmentErrorReport {
  count: number;
  meanMm: number;
  rmsMm: number;
  maxMm: number;
  passed: boolean;
  points: { expectedMm: Pt; measuredMm: Pt; errorMm: number }[];
}

/** Convert board square coordinates (u, v in [0..8]) to physical board millimeters. */
export function boardSqToMm(u: number, v: number, squareMm = DEFAULT_SQUARE_MM): Pt {
  return { x: u * squareMm, y: v * squareMm };
}

/** Convert physical board millimeters to board square coordinates (u, v in [0..8]). */
export function mmToBoardSq(xMm: number, yMm: number, squareMm = DEFAULT_SQUARE_MM): Pt {
  return { x: xMm / squareMm, y: yMm / squareMm };
}

/** Return the 4 corners (a8-corner-relative TL, TR, BR, BL) of a chessboard square (0..63 or algebraic name like "e4") in mm. */
export function boardCellPolygonMm(square: number | string, squareMm = DEFAULT_SQUARE_MM): Pt[] {
  const idx = typeof square === "string" ? sqIndex(square) : square;
  if (idx < 0 || idx > 63) throw new Error(`Invalid square: ${square}`);
  const col = idx % 8;
  const row = Math.floor(idx / 8);
  return [
    { x: col * squareMm, y: row * squareMm },
    { x: (col + 1) * squareMm, y: row * squareMm },
    { x: (col + 1) * squareMm, y: (row + 1) * squareMm },
    { x: col * squareMm, y: (row + 1) * squareMm },
  ];
}

/** Row-major 3x3 matrix multiplication B * A, normalized so H[8] = 1 when non-zero. */
export function composeHomographies(b: number[], a: number[]): number[] {
  if (b.length !== 9 || a.length !== 9) throw new Error("Expected 3x3 homographies");
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        b[r * 3 + 0] * a[0 * 3 + c] +
        b[r * 3 + 1] * a[1 * 3 + c] +
        b[r * 3 + 2] * a[2 * 3 + c];
    }
  }
  const s = Math.abs(out[8]) > 1e-12 ? out[8] : 1;
  return out.map((v) => v / s);
}

/** Determinant of a 3x3 matrix. */
function det3(m: number[]): number {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  );
}

/** Check that a homography maps a rectangle of (srcW, srcH) to a non-degenerate convex quad. */
export function isDegenerateHomography(h: number[], srcW = 1, srcH = 1): boolean {
  if (h.length !== 9 || !h.every(Number.isFinite)) return true;
  if (Math.abs(det3(h)) < 1e-10) return true;
  const corners = [
    applyH(h, 0, 0),
    applyH(h, srcW, 0),
    applyH(h, srcW, srcH),
    applyH(h, 0, srcH),
  ];
  if (corners.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return true;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4], c = corners[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return true;
    const s = cross > 0 ? 1 : -1;
    if (sign && s !== sign) return true;
    sign = s;
  }
  return false;
}

/** Build a complete 3-space transform between Board (mm), Camera (px), and Projector (px). */
export function createSpatialTransform(
  boardCornersCam: Pt[],
  camToProj: number[],
  squareMm = DEFAULT_SQUARE_MM,
): SpatialTransform {
  if (boardCornersCam.length !== 4) throw new Error("Four board corners in camera coordinates are required");
  if (camToProj.length !== 9 || !camToProj.every(Number.isFinite)) throw new Error("Valid camera-to-projector homography is required");
  const sizeMm = 8 * squareMm;
  const boardMmCorners: Pt[] = [
    { x: 0, y: 0 },
    { x: sizeMm, y: 0 },
    { x: sizeMm, y: sizeMm },
    { x: 0, y: sizeMm },
  ];
  const boardMmToCam = solveHomography(boardMmCorners, boardCornersCam);
  const camToBoardMm = invertH(boardMmToCam);
  const projToCam = invertH(camToProj);
  const boardMmToProj = composeHomographies(camToProj, boardMmToCam);
  const projToBoardMm = invertH(boardMmToProj);

  if (isDegenerateHomography(boardMmToProj, sizeMm, sizeMm)) {
    throw new Error("Board-to-projector transformation is degenerate");
  }

  return {
    squareMm,
    boardMmToCam,
    camToBoardMm,
    camToProj,
    projToCam,
    boardMmToProj,
    projToBoardMm,
    toCamFromBoardMm: (p: Pt) => applyH(boardMmToCam, p.x, p.y),
    toBoardMmFromCam: (p: Pt) => applyH(camToBoardMm, p.x, p.y),
    toProjFromCam: (p: Pt) => applyH(camToProj, p.x, p.y),
    toCamFromProj: (p: Pt) => applyH(projToCam, p.x, p.y),
    toProjFromBoardMm: (p: Pt) => applyH(boardMmToProj, p.x, p.y),
    toBoardMmFromProj: (p: Pt) => applyH(projToBoardMm, p.x, p.y),
  };
}

/**
 * Validate alignment accuracy in physical millimeters by comparing expected projector positions
 * with detected camera positions mapped into board millimeter space.
 */
export function validateAlignmentMm(
  transform: SpatialTransform,
  pairs: { proj: Pt; cam: Pt }[],
  thresholdMm = 2.0,
): AlignmentErrorReport {
  const points: { expectedMm: Pt; measuredMm: Pt; errorMm: number }[] = [];
  for (const pair of pairs) {
    const expectedMm = transform.toBoardMmFromProj(pair.proj);
    const measuredMm = transform.toBoardMmFromCam(pair.cam);
    if (![expectedMm.x, expectedMm.y, measuredMm.x, measuredMm.y].every(Number.isFinite)) continue;
    const errorMm = Math.hypot(measuredMm.x - expectedMm.x, measuredMm.y - expectedMm.y);
    points.push({ expectedMm, measuredMm, errorMm });
  }
  if (!points.length) {
    return { count: 0, meanMm: Infinity, rmsMm: Infinity, maxMm: Infinity, passed: false, points: [] };
  }
  const sum = points.reduce((s, p) => s + p.errorMm, 0);
  const sumSq = points.reduce((s, p) => s + p.errorMm * p.errorMm, 0);
  const maxMm = points.reduce((m, p) => Math.max(m, p.errorMm), 0);
  const meanMm = sum / points.length;
  const rmsMm = Math.sqrt(sumSq / points.length);
  return {
    count: points.length,
    meanMm,
    rmsMm,
    maxMm,
    passed: rmsMm <= thresholdMm,
    points,
  };
}

/** Project the 4 projector output corners into camera pixel space to visualize projector coverage. */
export function projectorCoverageInCamera(camToProj: number[], projW: number, projH: number): Pt[] | null {
  try {
    const projToCam = invertH(camToProj);
    const corners = [
      applyH(projToCam, 0, 0),
      applyH(projToCam, projW, 0),
      applyH(projToCam, projW, projH),
      applyH(projToCam, 0, projH),
    ];
    return corners.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) ? corners : null;
  } catch {
    return null;
  }
}

import { openStream } from "../setup/devices";
import { applyH, invertH } from "./homography";
import type { GrayFrame, Pt } from "./types";

export const DEFAULT_CHESSBOARD_SQUARE_MM = 50;

/** Minimal interface for the subset of OpenCV.js used for chessboard & ArUco detection. */
export interface OpenCvLike {
  Mat: new (...args: unknown[]) => {
    data: Uint8Array;
    data32F?: Float32Array;
    data64F?: Float64Array;
    rows: number;
    cols: number;
    delete(): void;
  };
  Size: new (width: number, height: number) => unknown;
  TermCriteria?: new (type: number, maxCount: number, epsilon: number) => unknown;
  matFromImageData?: (imageData: ImageData) => unknown;
  matFromArray?: (rows: number, cols: number, type: number, array: number[]) => unknown;
  cvtColor?: (src: unknown, dst: unknown, code: number) => void;
  findChessboardCorners?: (
    image: unknown,
    patternSize: unknown,
    corners: unknown,
    flags?: number,
  ) => boolean;
  cornerSubPix?: (
    image: unknown,
    corners: unknown,
    winSize: unknown,
    zeroZone: unknown,
    criteria: unknown,
  ) => void;
  findHomography?: (srcPoints: unknown, dstPoints: unknown, method?: number, ransacReprojThreshold?: number) => unknown;
  solvePnP?: (
    objectPoints: unknown,
    imagePoints: unknown,
    cameraMatrix: unknown,
    distCoeffs: unknown,
    rvec: unknown,
    tvec: unknown,
  ) => boolean;
  Rodrigues?: (src: unknown, dst: unknown) => void;
  aruco?: {
    getPredefinedDictionary?: (dict: number) => unknown;
    DetectorParameters?: new () => unknown;
    ArucoDetector?: new (dict: unknown, params?: unknown) => {
      detectMarkers: (img: unknown, corners: unknown, ids: unknown) => void;
    };
    detectMarkers?: (img: unknown, dict: unknown, corners: unknown, ids: unknown) => void;
    DICT_4X4_50?: number;
  };
  COLOR_RGBA2GRAY?: number;
  CALIB_CB_ADAPTIVE_THRESH?: number;
  CALIB_CB_NORMALIZE_IMAGE?: number;
  CALIB_CB_FAST_CHECK?: number;
  CV_32FC2?: number;
  CV_32FC3?: number;
  CV_64FC1?: number;
  RANSAC?: number;
}

export interface CameraIntrinsics {
  fx: number;
  fy: number;
  cx: number;
  cy: number;
  distCoeffs?: number[];
  width?: number;
  height?: number;
}

export type BoardCornerName = "a8" | "h8" | "h1" | "a1";

export interface ReferenceMarkerHint {
  /** Marker center (or corner) in camera pixel coordinates. */
  pt: Pt;
  /** Which outer board corner this marker is nearest to. */
  corner: BoardCornerName;
  /** Optional marker ID if detected via ArUco. */
  id?: number;
}

export interface BoardPose3D {
  /** 3x3 rotation matrix mapping board local 3D (mm) -> camera 3D (mm). */
  rotation: number[][];
  /** 3-element translation vector in mm (board origin in camera frame). */
  translationMm: [number, number, number];
  /** Camera optical center in board local 3D coordinates (mm). */
  cameraPosMm: [number, number, number];
  /** Transform a 3D point on/above the board (mm) into camera 3D coordinates (mm). */
  boardToCamera3D(xMm: number, yMm: number, zMm?: number): [number, number, number];
  /** Intersect a camera pixel ray with the board plane (z = 0) in board mm. */
  cameraPixelToBoardMm(camPt: Pt): Pt | null;
}

export interface ChessboardDetectionResult {
  /** 49 internal corners (7x7) in row-major order from a8-side to h1-side, in camera px. */
  internalCorners: Pt[];
  /** 49 corresponding local coordinates in mm: ((col+1)*sq, (row+1)*sq). */
  localCoordsMm: Pt[];
  /** Extrapolated 4 outer board corners [a8, h8, h1, a1] in camera px. */
  outerCorners: [Pt, Pt, Pt, Pt];
  /** Physical square dimension in millimeters. */
  squareSizeMm: number;
  /** 3x3 row-major homography mapping board mm (0..8*sq) -> camera px. */
  boardMmToCam: number[];
  /** 3x3 row-major homography mapping camera px -> board mm. */
  camToBoardMm: number[];
  /** 3x3 row-major homography mapping board square units (0..8) -> camera px. */
  boardSqToCam: number[];
  /** RMS reprojection error across all 49 internal corners in camera pixels. */
  rmsErrorPx: number;
  /** True if board orientation was unambiguously resolved via marker or polarity+marker. */
  orientationResolved: boolean;
  /** Which detector backend produced the corners. */
  backend: "opencv" | "opencv-aruco" | "fallback";
  /** Optional 3D pose if camera intrinsics were provided. */
  pose3D?: BoardPose3D;
}

export interface CameraSignalCheck {
  ok: boolean;
  min: number;
  max: number;
  mean: number;
  error?: string;
}

/**
 * Check whether a camera frame has usable visual signal or is pure black / dead / flat.
 */
export function checkCameraSignal(frame: GrayFrame): CameraSignalCheck {
  const n = frame.data.length;
  if (!n || frame.width <= 0 || frame.height <= 0) {
    return { ok: false, min: 0, max: 0, mean: 0, error: "Camera returned an empty video frame." };
  }
  let min = 255, max = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    const v = frame.data[i];
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const mean = sum / n;
  if (max <= 8) {
    return {
      ok: false,
      min,
      max,
      mean,
      error: `Camera video feed is pure black (max luma ${max}/255). Check lens cap, cable, or camera selection.`,
    };
  }
  if (max - min <= 3) {
    return {
      ok: false,
      min,
      max,
      mean,
      error: `Camera video feed is flat/uniform (luma ${min}–${max}). Check that the camera is not covered or stalled.`,
    };
  }
  return { ok: true, min, max, mean };
}

export interface WebcamHandle {
  stream: MediaStream;
  video: HTMLVideoElement;
  grabFrame(): GrayFrame;
  /** Grab a frame and throw a descriptive error if the video feed is pure black or flat. */
  grabCheckedFrame(): GrayFrame;
  stop(): void;
}

/**
 * Access a webcam using `navigator.mediaDevices.getUserMedia()`, attach it to a video element,
 * wait for live dimensions, and expose a synchronous `grabFrame()` helper.
 */
export async function openWebcam(opts: {
  deviceId?: string;
  width?: number;
  height?: number;
  facingMode?: VideoFacingModeEnum;
  timeoutMs?: number;
} = {}): Promise<WebcamHandle> {
  const videoConstraints: MediaTrackConstraints = {
    width: { ideal: opts.width ?? 1280 },
    height: { ideal: opts.height ?? 720 },
  };
  if (opts.deviceId) videoConstraints.deviceId = { exact: opts.deviceId };
  else if (opts.facingMode) videoConstraints.facingMode = opts.facingMode;

  const stream = await openStream({ video: videoConstraints, audio: false }, opts.timeoutMs ?? 6000);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;

  await new Promise<void>((resolve, reject) => {
    const onReady = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error("Webcam video failed to load metadata.")); };
    const cleanup = () => {
      video.removeEventListener("loadedmetadata", onReady);
      video.removeEventListener("error", onError);
    };
    if (video.readyState >= 1 && video.videoWidth > 0) { resolve(); return; }
    video.addEventListener("loadedmetadata", onReady);
    video.addEventListener("error", onError);
  });
  await video.play().catch(() => { /* headless / autoplay policies */ });

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error("Could not acquire 2D canvas context for webcam capture.");
  }

  return {
    stream,
    video,
    grabFrame(): GrayFrame {
      const w = video.videoWidth || opts.width || 640;
      const h = video.videoHeight || opts.height || 480;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.drawImage(video, 0, 0, w, h);
      const img = ctx.getImageData(0, 0, w, h);
      const rgba = new Uint8ClampedArray(img.data);
      const data = new Uint8ClampedArray(w * h);
      for (let i = 0, j = 0; i < data.length; i++, j += 4) {
        data[i] = Math.round(0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]);
      }
      return { width: w, height: h, data, rgba, t: performance.now(), source: opts.deviceId ?? "webcam" };
    },
    grabCheckedFrame(): GrayFrame {
      const frame = this.grabFrame();
      const sig = checkCameraSignal(frame);
      if (!sig.ok) throw new Error(sig.error ?? "Camera video feed has no signal.");
      return frame;
    },
    stop() {
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    },
  };
}

/** Resolve an already-loaded OpenCV.js instance or optionally load it from a script URL. */
export async function loadOpenCv(url?: string, timeoutMs = 10000): Promise<OpenCvLike | null> {
  const g = globalThis as unknown as { cv?: OpenCvLike & { onRuntimeInitialized?: () => void } };
  if (g.cv && typeof g.cv.Mat === "function") return g.cv;

  if (url && typeof document !== "undefined") {
    await new Promise<void>((resolve, reject) => {
      const existing = document.querySelector(`script[src="${url}"]`);
      if (existing) { resolve(); return; }
      const script = document.createElement("script");
      script.src = url;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Failed to load OpenCV.js from ${url}`));
      document.head.appendChild(script);
    }).catch(() => null);
  }

  if (!g.cv) return null;
  if (typeof g.cv.Mat === "function") return g.cv;

  return new Promise<OpenCvLike | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    const prev = g.cv!.onRuntimeInitialized;
    g.cv!.onRuntimeInitialized = () => {
      clearTimeout(timer);
      prev?.();
      resolve(g.cv ?? null);
    };
  });
}

/** Generate the 49 local 2D coordinates (in mm) for the 7x7 internal corners of an 8x8 chessboard. */
export function internalGridLocalCoordsMm(squareSizeMm = DEFAULT_CHESSBOARD_SQUARE_MM): Pt[] {
  const pts: Pt[] = [];
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 7; col++) {
      pts.push({ x: (col + 1) * squareSizeMm, y: (row + 1) * squareSizeMm });
    }
  }
  return pts;
}

/** Hartley isotropic normalization: translate centroid to origin and scale mean distance to sqrt(2). */
function normalizePoints(pts: Pt[]): { norm: Pt[]; T: number[] } {
  const n = pts.length;
  let mx = 0, my = 0;
  for (const p of pts) { mx += p.x; my += p.y; }
  mx /= n; my /= n;
  let dist = 0;
  for (const p of pts) dist += Math.hypot(p.x - mx, p.y - my);
  dist /= n;
  const s = dist > 1e-9 ? Math.SQRT2 / dist : 1;
  const norm = pts.map((p) => ({ x: (p.x - mx) * s, y: (p.y - my) * s }));
  const T = [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1];
  return { norm, T };
}

function matMul3(a: number[], b: number[]): number[] {
  const out = new Array<number>(9).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        a[r * 3] * b[c] +
        a[r * 3 + 1] * b[3 + c] +
        a[r * 3 + 2] * b[6 + c];
    }
  }
  return out;
}

/**
 * Normalized DLT least-squares homography mapping `src[i] -> dst[i]` for N >= 4 pairs.
 * Normalizing both point sets avoids ill-conditioning when mixing mm and pixel scales.
 */
export function fitNormalizedHomography(src: Pt[], dst: Pt[]): number[] {
  if (src.length < 4 || src.length !== dst.length) {
    throw new Error("fitNormalizedHomography requires >= 4 matching point pairs.");
  }
  const { norm: sN, T: Ts } = normalizePoints(src);
  const { norm: dN, T: Td } = normalizePoints(dst);

  const AtA = Array.from({ length: 8 }, () => new Array<number>(9).fill(0));
  const acc = (row: number[], rhs: number) => {
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j];
      AtA[i][8] += row[i] * rhs;
    }
  };
  for (let k = 0; k < sN.length; k++) {
    const { x, y } = sN[k], { x: u, y: v } = dN[k];
    acc([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    acc([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(AtA[r][c]) > Math.abs(AtA[p][c])) p = r;
    [AtA[c], AtA[p]] = [AtA[p], AtA[c]];
    const d = AtA[c][c];
    if (Math.abs(d) < 1e-12) throw new Error("Degenerate homography configuration.");
    for (let k = c; k < 9; k++) AtA[c][k] /= d;
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = AtA[r][c];
      if (f) for (let k = c; k < 9; k++) AtA[r][k] -= f * AtA[c][k];
    }
  }
  const Hn = [...AtA.map((r) => r[8]), 1];
  const H = matMul3(invertH(Td), matMul3(Hn, Ts));
  const scale = Math.abs(H[8]) > 1e-12 ? H[8] : 1;
  return H.map((v) => v / scale);
}

/** Rotate a 7x7 row-major grid by `rot` * 90 degrees clockwise in board coordinates. */
export function rotateGrid7x7(grid: Pt[], rot: 0 | 1 | 2 | 3): Pt[] {
  if (grid.length !== 49) throw new Error("Expected 49 points in 7x7 grid.");
  if (rot === 0) return grid.map((p) => ({ ...p }));
  const out = new Array<Pt>(49);
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      let sr = r, sc = c;
      if (rot === 1) { sr = 6 - c; sc = r; }
      else if (rot === 2) { sr = 6 - r; sc = 6 - c; }
      else if (rot === 3) { sr = c; sc = 6 - r; }
      out[r * 7 + c] = { ...grid[sr * 7 + sc] };
    }
  }
  return out;
}

function sampleGray(frame: GrayFrame, x: number, y: number): number {
  const ix = Math.max(0, Math.min(frame.width - 1, Math.round(x)));
  const iy = Math.max(0, Math.min(frame.height - 1, Math.round(y)));
  return frame.data[iy * frame.width + ix];
}

/**
 * Compute board homography and outer corners from a 7x7 internal corner grid.
 */
export function computeBoardHomographyFromGrid(
  internalCorners: Pt[],
  squareSizeMm = DEFAULT_CHESSBOARD_SQUARE_MM,
): {
  localCoordsMm: Pt[];
  boardMmToCam: number[];
  camToBoardMm: number[];
  boardSqToCam: number[];
  outerCorners: [Pt, Pt, Pt, Pt];
  rmsErrorPx: number;
} {
  if (internalCorners.length !== 49) throw new Error("Expected 49 internal corners (7x7).");
  const localCoordsMm = internalGridLocalCoordsMm(squareSizeMm);
  const boardMmToCam = fitNormalizedHomography(localCoordsMm, internalCorners);
  const camToBoardMm = invertH(boardMmToCam);
  const sqCoords = localCoordsMm.map((p) => ({ x: p.x / squareSizeMm, y: p.y / squareSizeMm }));
  const boardSqToCam = fitNormalizedHomography(sqCoords, internalCorners);

  const sizeMm = 8 * squareSizeMm;
  const outerCorners: [Pt, Pt, Pt, Pt] = [
    applyH(boardMmToCam, 0, 0),
    applyH(boardMmToCam, sizeMm, 0),
    applyH(boardMmToCam, sizeMm, sizeMm),
    applyH(boardMmToCam, 0, sizeMm),
  ];

  let sse = 0;
  for (let i = 0; i < 49; i++) {
    const p = applyH(boardMmToCam, localCoordsMm[i].x, localCoordsMm[i].y);
    const dx = p.x - internalCorners[i].x, dy = p.y - internalCorners[i].y;
    sse += dx * dx + dy * dy;
  }
  return {
    localCoordsMm,
    boardMmToCam,
    camToBoardMm,
    boardSqToCam,
    outerCorners,
    rmsErrorPx: Math.sqrt(sse / 49),
  };
}

/**
 * Resolve the 4-way rotational ambiguity of a 7x7 chessboard grid using:
 * 1) A reference marker hint (unambiguous), and/or
 * 2) Standard chess square polarity (a8 and h1 are light squares, h8 and a1 are dark).
 */
export function resolveGridOrientation(
  grid7x7: Pt[],
  frame: GrayFrame,
  opts: {
    referenceMarker?: ReferenceMarkerHint;
    checkSquarePolarity?: boolean;
    squareSizeMm?: number;
  } = {},
): { grid: Pt[]; rotation: 0 | 1 | 2 | 3; resolved: boolean } {
  const sqMm = opts.squareSizeMm ?? DEFAULT_CHESSBOARD_SQUARE_MM;
  const checkPolarity = opts.checkSquarePolarity ?? true;
  const cornerIndex: Record<BoardCornerName, number> = { a8: 0, h8: 1, h1: 2, a1: 3 };

  let bestRot: 0 | 1 | 2 | 3 = 0;
  let bestScore = -Infinity;
  let resolved = false;

  const candidates: { rot: 0 | 1 | 2 | 3; grid: Pt[]; outer: [Pt, Pt, Pt, Pt]; polarityScore: number }[] = [];
  for (const rot of [0, 1, 2, 3] as const) {
    const rotated = rotateGrid7x7(grid7x7, rot);
    const { boardSqToCam, outerCorners } = computeBoardHomographyFromGrid(rotated, sqMm);
    let polarityScore = 0;
    if (checkPolarity) {
      const a8 = applyH(boardSqToCam, 0.5, 0.5);
      const h8 = applyH(boardSqToCam, 7.5, 0.5);
      const h1 = applyH(boardSqToCam, 7.5, 7.5);
      const a1 = applyH(boardSqToCam, 0.5, 7.5);
      polarityScore = (sampleGray(frame, a8.x, a8.y) + sampleGray(frame, h1.x, h1.y)) -
        (sampleGray(frame, h8.x, h8.y) + sampleGray(frame, a1.x, a1.y));
    }
    candidates.push({ rot, grid: rotated, outer: outerCorners, polarityScore });
  }

  if (opts.referenceMarker) {
    const idx = cornerIndex[opts.referenceMarker.corner];
    let minD = Infinity;
    for (const c of candidates) {
      const d = Math.hypot(c.outer[idx].x - opts.referenceMarker.pt.x, c.outer[idx].y - opts.referenceMarker.pt.y);
      if (d < minD) {
        minD = d;
        bestRot = c.rot;
      }
    }
    resolved = true;
    return { grid: candidates[bestRot].grid, rotation: bestRot, resolved };
  }

  // Without a reference marker, polarity narrows 4 rotations to 2 (0° vs 180°),
  // and we tie-break canonically by placing a8 near top-left (smallest x + y).
  const maxPol = Math.max(...candidates.map((c) => c.polarityScore));
  const minPol = Math.min(...candidates.map((c) => c.polarityScore));
  const polarityUseful = checkPolarity && maxPol - minPol > 15;
  const valid = polarityUseful
    ? candidates.filter((c) => c.polarityScore >= maxPol - 10)
    : candidates;

  for (const c of valid) {
    const canonical = -(c.outer[0].x + c.outer[0].y);
    if (canonical > bestScore) {
      bestScore = canonical;
      bestRot = c.rot;
    }
  }
  return { grid: candidates[bestRot].grid, rotation: bestRot, resolved };
}

/**
 * Refine a single corner to subpixel accuracy by locating the minimum gradient-orthogonality
 * saddle point in a local window.
 */
function refineCornerSubpixel(frame: GrayFrame, pt: Pt, halfWin = 4): Pt {
  const { width: w, height: h, data } = frame;
  const cx = Math.round(pt.x), cy = Math.round(pt.y);
  if (cx < halfWin + 1 || cy < halfWin + 1 || cx >= w - halfWin - 1 || cy >= h - halfWin - 1) return pt;

  let a = 0, b = 0, c = 0, rhsX = 0, rhsY = 0;
  for (let dy = -halfWin; dy <= halfWin; dy++) {
    for (let dx = -halfWin; dx <= halfWin; dx++) {
      const x = cx + dx, y = cy + dy;
      const gx = (data[y * w + x + 1] - data[y * w + x - 1]) * 0.5;
      const gy = (data[(y + 1) * w + x] - data[(y - 1) * w + x]) * 0.5;
      const gxx = gx * gx, gxy = gx * gy, gyy = gy * gy;
      a += gxx; b += gxy; c += gyy;
      rhsX += gxx * x + gxy * y;
      rhsY += gxy * x + gyy * y;
    }
  }
  const det = a * c - b * b;
  if (Math.abs(det) < 1e-3) return pt;
  const nx = (c * rhsX - b * rhsY) / det;
  const ny = (a * rhsY - b * rhsX) / det;
  if (Math.hypot(nx - pt.x, ny - pt.y) > halfWin) return pt;
  return { x: nx, y: ny };
}

/**
 * Pure-TS 7x7 internal chessboard corner detector fallback.
 * Uses a seeded initial quad (if provided) or detects the board's dark/light transition corners
 * via gradient saddle response, then refines all 49 internal corners to subpixel precision.
 */
export function detectChessboard7x7Fallback(
  frame: GrayFrame,
  seedOuterCorners?: Pt[],
): Pt[] | null {
  if (seedOuterCorners && seedOuterCorners.length === 4) {
    const H = fitNormalizedHomography(
      [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }],
      seedOuterCorners,
    );
    const grid: Pt[] = [];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 7; col++) {
        const rough = applyH(H, col + 1, row + 1);
        grid.push(refineCornerSubpixel(frame, rough, 5));
      }
    }
    return grid;
  }

  // Without a seed quad, compute a saddle-corner response map:
  // at a checkerboard X-junction, |I(x+r,y+r) + I(x-r,y-r) - I(x+r,y-r) - I(x-r,y+r)| is large
  // while diagonal symmetry holds.
  const { width: w, height: h, data } = frame;
  if (w < 32 || h < 32) return null;
  const r = Math.max(3, Math.round(Math.min(w, h) / 80));
  const step = Math.max(1, Math.floor(Math.min(w, h) / 240));
  const peaks: { x: number; y: number; score: number }[] = [];

  for (let y = r + 2; y < h - r - 2; y += step) {
    for (let x = r + 2; x < w - r - 2; x += step) {
      const a = data[(y - r) * w + (x - r)];
      const b = data[(y - r) * w + (x + r)];
      const c = data[(y + r) * w + (x + r)];
      const d = data[(y + r) * w + (x - r)];
      const cross = Math.abs((a + c) - (b + d));
      const sameDiag = Math.abs(a - c) + Math.abs(b - d);
      const minOpp = Math.min(Math.abs(a - b), Math.abs(c - d), Math.abs(a - d), Math.abs(b - c));
      const score = cross - 1.2 * sameDiag;
      if (score > 80 && minOpp > 40) peaks.push({ x, y, score });
    }
  }
  if (peaks.length < 49) return null;

  // Cluster nearby peak pixels (plateaus around each X-junction) into their centroid, then refine subpixel.
  const clusterRadius = Math.max(12, r * 3);
  const clusters: { sx: number; sy: number; sw: number; cx: number; cy: number; maxScore: number }[] = [];
  for (const p of peaks) {
    let matched = false;
    for (const cl of clusters) {
      if (Math.hypot(p.x - cl.cx, p.y - cl.cy) <= clusterRadius) {
        cl.sx += p.x * p.score;
        cl.sy += p.y * p.score;
        cl.sw += p.score;
        cl.cx = cl.sx / cl.sw;
        cl.cy = cl.sy / cl.sw;
        if (p.score > cl.maxScore) cl.maxScore = p.score;
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({ sx: p.x * p.score, sy: p.y * p.score, sw: p.score, cx: p.x, cy: p.y, maxScore: p.score });
    }
  }
  if (clusters.length < 49) return null;

  clusters.sort((a, b) => b.maxScore - a.maxScore);
  const top49 = clusters.slice(0, 49).map((cl) =>
    refineCornerSubpixel(frame, { x: cl.cx, y: cl.cy }, Math.max(4, r)),
  );
  const cx = top49.reduce((s, p) => s + p.x, 0) / 49;
  const cy = top49.reduce((s, p) => s + p.y, 0) / 49;
  // Find primary axis via covariance
  let cxx = 0, cxy = 0, cyy = 0;
  for (const p of top49) {
    const dx = p.x - cx, dy = p.y - cy;
    cxx += dx * dx; cxy += dx * dy; cyy += dy * dy;
  }
  const aniso = Math.hypot(2 * cxy, cxx - cyy);
  const angle = aniso > 0.05 * (cxx + cyy) ? 0.5 * Math.atan2(2 * cxy, cxx - cyy) : 0;
  let ux = Math.cos(angle), uy = Math.sin(angle);
  let vx = -uy, vy = ux;
  // Ensure u points roughly +x and v points roughly +y
  if (ux < 0) { ux = -ux; uy = -uy; }
  if (vy < 0) { vx = -vx; vy = -vy; }

  const withUV = top49.map((p) => ({
    p,
    u: (p.x - cx) * ux + (p.y - cy) * uy,
    v: (p.x - cx) * vx + (p.y - cy) * vy,
  }));
  withUV.sort((a, b) => a.v - b.v);
  const ordered: Pt[] = [];
  for (let row = 0; row < 7; row++) {
    const slice = withUV.slice(row * 7, (row + 1) * 7).sort((a, b) => a.u - b.u);
    for (const item of slice) ordered.push(item.p);
  }
  return ordered;
}

/**
 * Detect 7x7 internal chessboard corners using OpenCV.js (`findChessboardCorners` + `cornerSubPix`).
 */
export function detectChessboard7x7OpenCv(cv: OpenCvLike, frame: GrayFrame): Pt[] | null {
  if (!cv.findChessboardCorners || !cv.Size) return null;
  const mat = new cv.Mat(frame.height, frame.width, 0 /* CV_8UC1 */);
  const corners = new cv.Mat();
  try {
    mat.data.set(frame.data);
    const patternSize = new cv.Size(7, 7);
    const flags =
      (cv.CALIB_CB_ADAPTIVE_THRESH ?? 1) |
      (cv.CALIB_CB_NORMALIZE_IMAGE ?? 2) |
      (cv.CALIB_CB_FAST_CHECK ?? 8);
    const found = cv.findChessboardCorners(mat, patternSize, corners, flags);
    if (!found) return null;

    if (cv.cornerSubPix && cv.TermCriteria) {
      const criteria = new cv.TermCriteria(3, 30, 0.01);
      cv.cornerSubPix(mat, corners, new cv.Size(5, 5), new cv.Size(-1, -1), criteria);
    }

    const buf = corners.data32F;
    if (!buf || buf.length < 98) return null;
    const pts: Pt[] = [];
    for (let i = 0; i < 49; i++) {
      pts.push({ x: buf[i * 2], y: buf[i * 2 + 1] });
    }
    return pts;
  } finally {
    mat.delete();
    corners.delete();
  }
}

/**
 * Decompose the board-to-camera homography `H` with camera intrinsics `K` into a 3D pose (R, t)
 * in millimeters, or use `cv.solvePnP` when OpenCV.js is provided.
 */
export function estimateBoardPose3D(
  boardMmToCam: number[],
  intrinsics: CameraIntrinsics,
): BoardPose3D {
  const { fx, fy, cx, cy } = intrinsics;
  const col = (k: number): [number, number, number] => [
    (boardMmToCam[k] - cx * boardMmToCam[6 + k]) / fx,
    (boardMmToCam[3 + k] - cy * boardMmToCam[6 + k]) / fy,
    boardMmToCam[6 + k],
  ];
  let b1 = col(0), b2 = col(1), b3 = col(2);
  const norm3 = (v: [number, number, number]) => Math.hypot(v[0], v[1], v[2]);
  const dot3 = (a: [number, number, number], b: [number, number, number]) =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross3 = (a: [number, number, number], b: [number, number, number]): [number, number, number] => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit3 = (v: [number, number, number]): [number, number, number] => {
    const l = norm3(v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };

  let lambda = 2 / (norm3(b1) + norm3(b2));
  if (b3[2] < 0) lambda = -lambda;
  b1 = [b1[0] * lambda, b1[1] * lambda, b1[2] * lambda];
  b2 = [b2[0] * lambda, b2[1] * lambda, b2[2] * lambda];
  const t: [number, number, number] = [b3[0] * lambda, b3[1] * lambda, b3[2] * lambda];

  const r1 = unit3(b1);
  const proj = dot3(b2, r1);
  const r2 = unit3([b2[0] - proj * r1[0], b2[1] - proj * r1[1], b2[2] - proj * r1[2]]);
  const r3 = cross3(r1, r2);

  // R has columns [r1, r2, r3]
  const R = [
    [r1[0], r2[0], r3[0]],
    [r1[1], r2[1], r3[1]],
    [r1[2], r2[2], r3[2]],
  ];
  // Camera center in board local 3D frame: C = -R^T * t
  const cameraPosMm: [number, number, number] = [
    -dot3(r1, t),
    -dot3(r2, t),
    -dot3(r3, t),
  ];

  const camToBoardMm = invertH(boardMmToCam);
  return {
    rotation: R,
    translationMm: t,
    cameraPosMm,
    boardToCamera3D(xMm: number, yMm: number, zMm = 0): [number, number, number] {
      return [
        R[0][0] * xMm + R[0][1] * yMm + R[0][2] * zMm + t[0],
        R[1][0] * xMm + R[1][1] * yMm + R[1][2] * zMm + t[1],
        R[2][0] * xMm + R[2][1] * yMm + R[2][2] * zMm + t[2],
      ];
    },
    cameraPixelToBoardMm(camPt: Pt): Pt | null {
      const p = applyH(camToBoardMm, camPt.x, camPt.y);
      return Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
    },
  };
}

/**
 * Full physical chessboard detection pipeline:
 * 1. Detect the 7x7 internal corner grid via OpenCV.js (or pure-TS fallback).
 * 2. Resolve board orientation unambiguously via reference marker / square polarity.
 * 3. Establish the local mm coordinate system using `squareSizeMm`.
 * 4. Compute board-to-camera homography and outer corners [a8, h8, h1, a1].
 * 5. Optionally compute 3D pose from camera intrinsics.
 */
export function detectPhysicalChessboard(
  frame: GrayFrame,
  opts: {
    cv?: OpenCvLike | null;
    squareSizeMm?: number;
    referenceMarker?: ReferenceMarkerHint;
    seedOuterCorners?: Pt[];
    intrinsics?: CameraIntrinsics;
    checkSquarePolarity?: boolean;
  } = {},
): ChessboardDetectionResult | null {
  const squareSizeMm = opts.squareSizeMm ?? DEFAULT_CHESSBOARD_SQUARE_MM;
  let rawGrid: Pt[] | null = null;
  let backend: ChessboardDetectionResult["backend"] = "fallback";

  if (opts.cv) {
    rawGrid = detectChessboard7x7OpenCv(opts.cv, frame);
    if (rawGrid) backend = "opencv";
  }
  if (!rawGrid) {
    rawGrid = detectChessboard7x7Fallback(frame, opts.seedOuterCorners);
    backend = "fallback";
  }
  if (!rawGrid || rawGrid.length !== 49) return null;

  const oriented = resolveGridOrientation(rawGrid, frame, {
    referenceMarker: opts.referenceMarker,
    checkSquarePolarity: opts.checkSquarePolarity,
    squareSizeMm,
  });

  const hom = computeBoardHomographyFromGrid(oriented.grid, squareSizeMm);
  const pose3D = opts.intrinsics
    ? estimateBoardPose3D(hom.boardMmToCam, opts.intrinsics)
    : undefined;

  return {
    internalCorners: oriented.grid,
    localCoordsMm: hom.localCoordsMm,
    outerCorners: hom.outerCorners,
    squareSizeMm,
    boardMmToCam: hom.boardMmToCam,
    camToBoardMm: hom.camToBoardMm,
    boardSqToCam: hom.boardSqToCam,
    rmsErrorPx: hom.rmsErrorPx,
    orientationResolved: oriented.resolved,
    backend,
    pose3D,
  };
}

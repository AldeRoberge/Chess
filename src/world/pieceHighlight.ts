import { Chess } from "chess.js";
import * as THREE from "three";
import { sqIndex, type Pt } from "../vision/types";
import { SQUARE, boardToWorld } from "./coords";
import { PROFILES, profileHeight, profileMaxRadius } from "./profiles";

export type PieceCode = "p" | "n" | "b" | "r" | "q" | "k";

export interface PieceHighlight {
  square: string;
  col: number;
  row: number;
  pieceType: PieceCode;
  pieceColor: "w" | "b" | null;
  color: string;
  outline: boolean;
  fill: boolean;
  outlineWidth: number;
  opacity: number;
  /** World 3D base centre [x, y, z] in metres (y = TABLE_Y). */
  worldPos: [number, number, number];
  /** Horizontal radius scale in metres (piece units -> metres). */
  xzScale: number;
  /** Vertical height scale in metres (piece units -> metres). */
  yScale: number;
  /** Estimated total height in metres. */
  heightM: number;
  /** Yaw rotation in radians (for asymmetric pieces like knight/king cross). */
  yawRad: number;
  /** Pulse frequency in Hz (0 = steady). */
  pulse: number;
}

export interface ResolvePieceHighlightOpts {
  enabled: boolean;
  square: string;
  pieceType: "auto" | PieceCode;
  color: string;
  outline: boolean;
  fill: boolean;
  outlineWidth: number;
  opacity: number;
  pieceScale: number;
  heightScale: number;
  heightMm: number;
  yawDeg: number;
  pulse: number;
  fen?: string | null;
  lastTo?: string | null;
  lifted?: string | null;
}

const KNIGHT_BASE: [number, number][] = [
  [0, 0], [0.5, 0], [0.5, 0.05], [0.44, 0.1], [0.36, 0.15], [0.3, 0.22], [0.28, 0.3], [0, 0.3],
];

/** Side silhouette of the Staunton horse head in piece units (facing +x), matching world/pieces.ts. */
const KNIGHT_HEAD: [number, number][] = [
  [-0.2, 0.2], [-0.27, 0.5], [-0.28, 0.73], [-0.18, 0.95], [-0.12, 1.12], [-0.02, 1.0],
  [0.1, 0.95], [0.2, 0.85], [0.34, 0.8], [0.36, 0.66], [0.34, 0.57], [0.28, 0.52],
  [0.2, 0.5], [0.16, 0.42], [0.2, 0.3], [0.22, 0.2],
];

const PIECE_NAMES: Record<PieceCode, string> = {
  p: "Pawn", n: "Knight", b: "Bishop", r: "Rook", q: "Queen", k: "King",
};

let cachedFen = "";
let cachedBoard: ReturnType<Chess["board"]> = [];
function boardAt(fen: string, col: number, row: number): { type: PieceCode; color: "w" | "b" } | null {
  if (fen !== cachedFen) {
    try { cachedBoard = new Chess(fen).board(); cachedFen = fen; } catch { cachedBoard = []; }
  }
  const p = cachedBoard[row]?.[col];
  return p ? { type: p.type as PieceCode, color: p.color } : null;
}

/** Canonical height in piece units including extruded/box top details (king cross, rook merlons, knight ear). */
export function canonicalPieceHeight(type: PieceCode): number {
  switch (type) {
    case "k": return 1.62;
    case "n": return 1.12;
    case "r": return 1.0;
    default: return profileHeight(type);
  }
}

export function isValidSquare(sq: string): boolean {
  return /^[a-h][1-8]$/.test(sq);
}

export function resolvePieceHighlight(o: ResolvePieceHighlightOpts): PieceHighlight | null {
  if (!o.enabled) return null;
  let sq = o.square.trim().toLowerCase();
  if (sq === "last") sq = o.lastTo?.toLowerCase() ?? "";
  else if (sq === "lifted") sq = o.lifted?.toLowerCase() ?? "";
  if (!isValidSquare(sq)) return null;

  const idx = sqIndex(sq);
  const col = idx % 8;
  const row = Math.floor(idx / 8);
  const onBoard = o.fen ? boardAt(o.fen, col, row) : null;
  const pieceType: PieceCode = o.pieceType === "auto" ? (onBoard?.type ?? "p") : o.pieceType;
  const pieceColor = onBoard?.color ?? null;

  const xzScale = SQUARE * Math.max(0.2, o.pieceScale);
  const canonH = canonicalPieceHeight(pieceType);
  const heightScale = Math.max(0.2, o.heightScale);
  const heightM = o.heightMm > 0
    ? (o.heightMm / 1000) * heightScale
    : canonH * xzScale * heightScale;
  const yScale = heightM / canonH;

  const baseYaw = (o.yawDeg * Math.PI) / 180;
  const yawRad = baseYaw + (pieceType === "n" && pieceColor === "w" ? Math.PI : 0);

  return {
    square: sq,
    col,
    row,
    pieceType,
    pieceColor,
    color: o.color || "#00ffaa",
    outline: o.outline,
    fill: o.fill,
    outlineWidth: Math.max(0.5, o.outlineWidth),
    opacity: Math.max(0, Math.min(1, o.opacity)),
    worldPos: boardToWorld(col + 0.5, row + 0.5),
    xzScale,
    yScale,
    heightM,
    yawRad,
    pulse: Math.max(0, o.pulse),
  };
}

/** Parse a CSS hex color (#rgb or #rrggbb) into [r, g, b] 0..255. */
export function parseHexColor(hex: string): [number, number, number] {
  const s = hex.trim().replace(/^#/, "");
  if (s.length === 3) {
    return [parseInt(s[0] + s[0], 16) || 0, parseInt(s[1] + s[1], 16) || 0, parseInt(s[2] + s[2], 16) || 0];
  }
  if (s.length === 6) {
    const n = parseInt(s, 16);
    if (Number.isFinite(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return [0, 255, 170];
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHexColor(hex);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

const _v4 = new THREE.Vector4();
const _vp = new THREE.Matrix4();

export function projectWorldPoint(vp: THREE.Matrix4, x: number, y: number, z: number, width: number, height: number): Pt | null {
  _v4.set(x, y, z, 1).applyMatrix4(vp);
  if (_v4.w <= 1e-5) return null;
  const nx = _v4.x / _v4.w;
  const ny = _v4.y / _v4.w;
  return { x: (nx * 0.5 + 0.5) * width, y: (0.5 - ny * 0.5) * height };
}

export interface StauntonSilhouette {
  /** Closed lathe body contour in 2D screen pixels. */
  body: Pt[];
  /** Base plinth ring on the board plane (y = TABLE_Y). */
  baseRing: Pt[];
  /** Extra top details (knight head, king cross, rook merlons). */
  extras: Pt[][];
}

/**
 * Projects a Staunton piece's 3D world-space silhouette (using world coordinates & height estimation)
 * through a 3D camera (e.g. the calibrated projector pose) into 2D image coordinates.
 */
export function projectStauntonSilhouette(
  hl: PieceHighlight,
  cam: THREE.Camera,
  width: number,
  height: number,
): StauntonSilhouette | null {
  if (width <= 0 || height <= 0) return null;
  cam.updateMatrixWorld(true);
  _vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);

  const [wx, wy, wz] = hl.worldPos;
  const { xzScale, yScale, yawRad, pieceType } = hl;
  const camPos = cam.position;
  const dx = wx - camPos.x;
  const dz = wz - camPos.z;
  const horiz = Math.hypot(dx, dz);

  const proj = (x: number, y: number, z: number) => projectWorldPoint(_vp, x, y, z, width, height);

  // Base plinth ring on the table surface (y = wy)
  const baseR = (PROFILES[pieceType]?.[1]?.[0] ?? 0.45) * xzScale;
  const baseRing: Pt[] = [];
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const pt = proj(wx + Math.cos(a) * baseR, wy, wz + Math.sin(a) * baseR);
    if (pt) baseRing.push(pt);
  }

  const body: Pt[] = [];
  if (horiz > 1e-4) {
    // Tangent vector perpendicular to the horizontal view ray from camera to piece
    const tx = -dz / horiz;
    const tz = dx / horiz;
    const prof = pieceType === "n" ? KNIGHT_BASE : (PROFILES[pieceType] ?? PROFILES.p);
    const left: Pt[] = [];
    const right: Pt[] = [];
    for (const [ru, hu] of prof) {
      const r = ru * xzScale;
      const y = wy + hu * yScale;
      const pr = proj(wx + tx * r, y, wz + tz * r);
      const pl = proj(wx - tx * r, y, wz - tz * r);
      if (pr) right.push(pr);
      if (pl) left.push(pl);
    }
    body.push(...right, ...left.reverse());
  } else {
    // Camera is directly overhead: project maximum radius footprint
    const maxR = profileMaxRadius(pieceType) * xzScale;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const pt = proj(wx + Math.cos(a) * maxR, wy + profileHeight(pieceType) * 0.5 * yScale, wz + Math.sin(a) * maxR);
      if (pt) body.push(pt);
    }
  }

  const extras: Pt[][] = [];
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  const localPt = (lx: number, ly: number, lz = 0): Pt | null =>
    proj(wx + (lx * cosY - lz * sinY) * xzScale, wy + ly * yScale, wz + (lx * sinY + lz * cosY) * xzScale);

  if (pieceType === "n") {
    const head: Pt[] = [];
    for (const [lx, ly] of KNIGHT_HEAD) {
      const p = localPt(lx, ly);
      if (p) head.push(p);
    }
    if (head.length >= 3) extras.push(head);
  } else if (pieceType === "k") {
    // Cross on top of the king's crown (vertical + horizontal bar)
    const vBar: Pt[] = [];
    for (const [lx, ly] of [[-0.035, 1.42], [0.035, 1.42], [0.035, 1.62], [-0.035, 1.62]]) {
      const p = localPt(lx, ly);
      if (p) vBar.push(p);
    }
    const hBar: Pt[] = [];
    for (const [lx, ly] of [[-0.1, 1.51], [0.1, 1.51], [0.1, 1.57], [-0.1, 1.57]]) {
      const p = localPt(lx, ly);
      if (p) hBar.push(p);
    }
    if (vBar.length >= 3) extras.push(vBar);
    if (hBar.length >= 3) extras.push(hBar);
  } else if (pieceType === "r") {
    // Left and right parapet merlons in the camera-facing plane
    const tx = horiz > 1e-4 ? -dz / horiz : 1;
    const tz = horiz > 1e-4 ? dx / horiz : 0;
    for (const sign of [-1, 1]) {
      const merlon: Pt[] = [];
      const cx = wx + tx * sign * 0.3 * xzScale;
      const cz = wz + tz * sign * 0.3 * xzScale;
      const hw = 0.08 * xzScale;
      for (const [s, y] of [[-1, 0.9], [1, 0.9], [1, 1.0], [-1, 1.0]]) {
        const p = proj(cx + tx * s * hw, wy + y * yScale, cz + tz * s * hw);
        if (p) merlon.push(p);
      }
      if (merlon.length >= 3) extras.push(merlon);
    }
  }

  if (body.length < 3 && extras.length === 0) return null;
  return { body, baseRing, extras };
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

/**
 * Draws the 3D-projected Staunton outline & color fill onto a projector canvas.
 */
export function drawProjectedPieceHighlight(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  hl: PieceHighlight,
  cam: THREE.Camera,
  t = 0,
): boolean {
  const sil = projectStauntonSilhouette(hl, cam, width, height);
  if (!sil) return false;

  const pulseAlpha = hl.pulse > 0 ? 0.65 + 0.35 * Math.sin(t * hl.pulse * Math.PI * 2) : 1;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const polys = [sil.body, ...sil.extras].filter((p) => p.length >= 3);
  if (hl.fill) {
    ctx.fillStyle = hexWithAlpha(hl.color, hl.opacity * pulseAlpha);
    for (const poly of polys) {
      tracePoly(ctx, poly);
      ctx.fill();
    }
  }
  if (hl.outline) {
    ctx.strokeStyle = hexWithAlpha(hl.color, Math.min(1, (0.85 + 0.15 * pulseAlpha)));
    ctx.lineWidth = hl.outlineWidth;
    ctx.shadowColor = hl.color;
    ctx.shadowBlur = hl.outlineWidth * 2;
    for (const poly of polys) {
      tracePoly(ctx, poly);
      ctx.stroke();
    }
    if (sil.baseRing.length >= 3) {
      ctx.lineWidth = Math.max(1, hl.outlineWidth * 0.7);
      tracePoly(ctx, sil.baseRing);
      ctx.stroke();
    }
  }
  ctx.restore();
  return true;
}

/**
 * Draws a 2D Staunton outline & color highlight on a top-down board canvas (e.g. TablePanel).
 */
export function drawBoardPieceHighlight(
  ctx: CanvasRenderingContext2D,
  px: number,
  hl: PieceHighlight,
  t = 0,
  flip = false,
) {
  const j = flip ? 63 - (hl.row * 8 + hl.col) : hl.row * 8 + hl.col;
  const cx = ((j % 8) + 0.5) * px;
  const cy = (Math.floor(j / 8) + 0.5) * px;
  const pulseAlpha = hl.pulse > 0 ? 0.65 + 0.35 * Math.sin(t * hl.pulse * Math.PI * 2) : 1;

  ctx.save();
  if (hl.fill) {
    ctx.fillStyle = hexWithAlpha(hl.color, hl.opacity * 0.45 * pulseAlpha);
    ctx.fillRect((j % 8) * px, Math.floor(j / 8) * px, px, px);
  }
  // Draw Staunton side-profile silhouette centered in the square
  const prof = PROFILES[hl.pieceType] ?? PROFILES.p;
  const maxH = canonicalPieceHeight(hl.pieceType);
  const scale = (px * 0.72) / maxH;
  const baseY = cy + px * 0.36;

  ctx.beginPath();
  for (let i = 0; i < prof.length; i++) {
    const [r, h] = prof[i];
    const x = cx + r * scale;
    const y = baseY - h * scale;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  for (let i = prof.length - 1; i >= 0; i--) {
    const [r, h] = prof[i];
    ctx.lineTo(cx - r * scale, baseY - h * scale);
  }
  ctx.closePath();

  if (hl.fill) {
    ctx.fillStyle = hexWithAlpha(hl.color, hl.opacity * 0.65 * pulseAlpha);
    ctx.fill();
  }
  if (hl.outline) {
    ctx.strokeStyle = hl.color;
    ctx.lineWidth = Math.max(1.5, px * 0.055);
    ctx.lineJoin = "round";
    ctx.shadowColor = hl.color;
    ctx.shadowBlur = px * 0.14;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws the node preview in the graph editor showing the Staunton silhouette, world 3D coords, and height estimation.
 */
export function drawPreviewPieceHighlight(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  hl: PieceHighlight | null,
) {
  ctx.fillStyle = "#04101c";
  ctx.fillRect(0, 0, w, h);
  if (!hl) {
    ctx.fillStyle = "#5a6b82";
    ctx.font = `500 11px "Chakra Petch",system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("highlight off", w / 2, h / 2);
    return;
  }

  const prof = PROFILES[hl.pieceType] ?? PROFILES.p;
  const maxH = canonicalPieceHeight(hl.pieceType);
  const iconH = h * 0.72;
  const scale = iconH / maxH;
  const cx = w * 0.24;
  const baseY = h * 0.86;

  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < prof.length; i++) {
    const [r, y] = prof[i];
    const px = cx + r * scale;
    const py = baseY - y * scale;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  for (let i = prof.length - 1; i >= 0; i--) {
    const [r, y] = prof[i];
    ctx.lineTo(cx - r * scale, baseY - y * scale);
  }
  ctx.closePath();
  if (hl.fill) {
    ctx.fillStyle = hexWithAlpha(hl.color, hl.opacity);
    ctx.fill();
  }
  if (hl.outline) {
    ctx.strokeStyle = hl.color;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.shadowColor = hl.color;
    ctx.shadowBlur = 6;
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = "#e2ecff";
  ctx.font = `600 12px "Chakra Petch",system-ui,sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(`${hl.square.toUpperCase()} · ${PIECE_NAMES[hl.pieceType]}`, w * 0.44, 10);

  ctx.fillStyle = "#8ca4cc";
  ctx.font = `500 10px "IBM Plex Mono",monospace`;
  const mm = Math.round(hl.heightM * 1000);
  ctx.fillText(`h ≈ ${mm} mm`, w * 0.44, 29);
  const [wx, wy, wz] = hl.worldPos;
  ctx.fillText(`${wx.toFixed(2)}, ${wy.toFixed(2)}, ${wz.toFixed(2)}`, w * 0.44, 44);
}

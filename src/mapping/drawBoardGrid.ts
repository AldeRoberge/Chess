import { applyH } from "../vision/homography";
/** Draw the board-space grid through a board-to-projector transform (`projSize` logical pixels). */
export function drawProjectedBoardGrid(ctx: CanvasRenderingContext2D, w: number, h: number, transform: number[], projSize = { w: 1280, h: 720 }) {
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = "#00ffff"; ctx.lineWidth = Math.max(2, w / 640);
  for (let n = 0; n <= 8; n++) for (let axis = 0; axis < 2; axis++) {
    const a = applyH(transform, axis ? 0 : n, axis ? n : 0), b = applyH(transform, axis ? 8 : n, axis ? n : 8);
    if ([a.x, a.y, b.x, b.y].every(Number.isFinite)) { ctx.beginPath(); ctx.moveTo(a.x * w / projSize.w, a.y * h / projSize.h); ctx.lineTo(b.x * w / projSize.w, b.y * h / projSize.h); ctx.stroke(); }
  }
}

/** Highlight the detected board quad in white through a board-to-projector transform (`projSize` logical pixels). */
export function drawProjectedBoardHighlight(ctx: CanvasRenderingContext2D, w: number, h: number, transform: number[], projSize = { w: 1280, h: 720 }) {
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h);
  const corners = [[0, 0], [8, 0], [8, 8], [0, 8]].map(([x, y]) => applyH(transform, x, y));
  if (corners.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    corners.forEach((p, i) => (i ? ctx.lineTo(p.x * w / projSize.w, p.y * h / projSize.h) : ctx.moveTo(p.x * w / projSize.w, p.y * h / projSize.h)));
    ctx.closePath();
    ctx.fill();
  }
}

export interface BoardOverlayOpts {
  boardToProj?: number[];
  illuminate?: boolean;
  grid?: boolean;
  outline?: boolean;
  projSize?: { w: number; h: number };
}

/** Draws any combination of board-only white illumination, 8x8 grid, and cyan-blue board outline. */
export function drawProjectedBoardOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, opts: BoardOverlayOpts) {
  const { boardToProj, illuminate, grid, outline, projSize = { w: 1280, h: 720 } } = opts;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  const boardPts = boardToProj
    ? [[0, 0], [8, 0], [8, 8], [0, 8]].map(([x, y]) => applyH(boardToProj, x, y))
    : null;
  const validBoard = !!boardPts && boardPts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y));

  if (illuminate && validBoard && boardPts) {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    boardPts.forEach((p, i) => (i ? ctx.lineTo(p.x * w / projSize.w, p.y * h / projSize.h) : ctx.moveTo(p.x * w / projSize.w, p.y * h / projSize.h)));
    ctx.closePath();
    ctx.fill();
  }

  if (grid) {
    if (validBoard && boardToProj) {
      ctx.strokeStyle = illuminate ? "#0088aa" : "#00ffff";
      ctx.lineWidth = Math.max(2, w / 640);
      for (let n = 0; n <= 8; n++) for (let axis = 0; axis < 2; axis++) {
        const a = applyH(boardToProj, axis ? 0 : n, axis ? n : 0), b = applyH(boardToProj, axis ? 8 : n, axis ? n : 8);
        if ([a.x, a.y, b.x, b.y].every(Number.isFinite)) {
          ctx.beginPath();
          ctx.moveTo(a.x * w / projSize.w, a.y * h / projSize.h);
          ctx.lineTo(b.x * w / projSize.w, b.y * h / projSize.h);
          ctx.stroke();
        }
      }
    } else {
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        ctx.fillStyle = (x + y) % 2 ? "#fff" : "#111";
        ctx.fillRect(x * w / 8, y * h / 8, w / 8 + 1, h / 8 + 1);
      }
    }
  }

  if (outline && validBoard && boardPts) {
    ctx.strokeStyle = "#00e5ff";
    ctx.lineWidth = Math.max(4, w / 240);
    ctx.beginPath();
    boardPts.forEach((p, i) => (i ? ctx.lineTo(p.x * w / projSize.w, p.y * h / projSize.h) : ctx.moveTo(p.x * w / projSize.w, p.y * h / projSize.h)));
    ctx.closePath();
    ctx.stroke();
  }
}

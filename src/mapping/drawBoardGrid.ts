import { applyH } from "../vision/homography";
/** Draw the board-space grid through a board-to-projector transform (`projSize` logical pixels). */
export function drawProjectedBoardGrid(ctx: CanvasRenderingContext2D, w: number, h: number, transform: number[], projSize = { w: 1280, h: 720 }) {
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = "#00ffff"; ctx.lineWidth = Math.max(2, w / 640);
  for (let n = 0; n <= 8; n++) for (let axis = 0; axis < 2; axis++) {
    const a = applyH(transform, axis ? 0 : n, axis ? n : 0), b = applyH(transform, axis ? 8 : n, axis ? n : 8);
    if ([a.x, a.y, b.x, b.y].every(Number.isFinite)) { ctx.beginPath(); ctx.moveTo(a.x * w / projSize.w, a.y * h / projSize.h); ctx.lineTo(b.x * w / projSize.w, b.y * h / projSize.h); ctx.stroke(); }
  }
}

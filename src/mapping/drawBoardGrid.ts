import { applyH } from "../vision/homography";
/** Draw the board-space grid through a board-to-projector transform (1280 x 720 logical pixels). */
export function drawProjectedBoardGrid(ctx: CanvasRenderingContext2D, w: number, h: number, transform: number[]) {
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = "#00ffff"; ctx.lineWidth = Math.max(2, w / 640);
  for (let n = 0; n <= 8; n++) for (let axis = 0; axis < 2; axis++) {
    const a = applyH(transform, axis ? 0 : n, axis ? n : 0), b = applyH(transform, axis ? 8 : n, axis ? n : 8);
    if ([a.x, a.y, b.x, b.y].every(Number.isFinite)) { ctx.beginPath(); ctx.moveTo(a.x * w / 1280, a.y * h / 720); ctx.lineTo(b.x * w / 1280, b.y * h / 720); ctx.stroke(); }
  }
}

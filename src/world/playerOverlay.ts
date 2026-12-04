export interface PlayerOverlay {
  white: string;
  black: string;
  position: "edge" | "margin";
  turn?: "w" | "b" | null;
  scale: number;
}

function pillPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/**
 * Draws the white and black players' names onto the projected table overlay,
 * in board coordinates (board = 0..8, ctx already translated by the margin).
 * In unflipped table space, Black sits at the top (-y) and is rotated 180° to face them.
 */
export function drawPlayerOverlay(ctx: CanvasRenderingContext2D, px: number, o: PlayerOverlay, t: number, flip = false) {
  const scale = Math.max(0.4, Math.min(2.5, o.scale || 1));
  const fs = px * 0.28 * scale;
  const padX = fs * 0.65;
  const boxH = fs * 1.65;
  const dotR = fs * 0.24;
  const gap = fs * 0.4;
  const maxW = 7.4 * px;

  const sides: { side: "w" | "b"; name: string; y: number; rot: number }[] = [
    {
      side: "w",
      name: o.white.trim(),
      y: flip ? (o.position === "margin" ? -0.55 : 0.28) : (o.position === "margin" ? 8.55 : 7.72),
      rot: 0,
    },
    {
      side: "b",
      name: o.black.trim(),
      y: flip ? (o.position === "margin" ? 8.55 : 7.72) : (o.position === "margin" ? -0.55 : 0.28),
      rot: flip ? 0 : Math.PI,
    },
  ];

  ctx.save();
  ctx.font = `600 ${fs}px system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  for (const s of sides) {
    if (!s.name) continue;
    const active = o.turn === s.side;
    const pulse = active ? 0.72 + 0.28 * Math.sin(t * 4) : 1;
    const measured = ctx.measureText(s.name).width;
    const textW = Math.min(measured, maxW - padX * 2 - dotR * 2 - gap);
    const boxW = padX * 2 + dotR * 2 + gap + textW;
    const x0 = -boxW / 2;
    const y0 = -boxH / 2;

    ctx.save();
    ctx.translate(4 * px, s.y * px);
    if (s.rot) ctx.rotate(s.rot);

    // Backdrop pill for legibility over both light and dark squares
    ctx.fillStyle = active ? "rgba(12, 20, 38, 0.86)" : "rgba(8, 12, 24, 0.72)";
    pillPath(ctx, x0, y0, boxW, boxH, boxH / 2);
    ctx.fill();

    ctx.strokeStyle = active ? `rgba(98, 227, 164, ${0.75 * pulse})` : "rgba(150, 185, 240, 0.42)";
    ctx.lineWidth = Math.max(1, px * (active ? 0.045 : 0.025));
    ctx.stroke();

    // Side color badge
    const dotX = x0 + padX + dotR;
    ctx.beginPath();
    ctx.arc(dotX, 0, dotR, 0, Math.PI * 2);
    ctx.fillStyle = s.side === "w" ? "#f6f3e8" : "#262421";
    ctx.fill();
    ctx.strokeStyle = s.side === "w" ? "rgba(255, 255, 255, 0.4)" : "rgba(210, 225, 245, 0.75)";
    ctx.lineWidth = Math.max(1, px * 0.02);
    ctx.stroke();

    // Player name
    ctx.fillStyle = active ? "#ffffff" : "#d8e4f5";
    ctx.fillText(s.name, dotX + dotR + gap, 0, textW);

    ctx.restore();
  }

  ctx.restore();
}

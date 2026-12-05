import type { TrackResult } from "../chess/tracker";
import { drawBoard } from "../plugins/shared";

export type TrackerPreview = Pick<TrackResult, "fen" | "status" | "diff" | "fidelity" | "ply" | "turn" | "over" | "lifted"> & { lastMove?: string };

const CARD_WIDTH = 100;
export const TRACKER_GRID_WIDTH_RATIO = 90 / CARD_WIDTH;
export const TRACKER_GRID_TOP_RATIO = 18 / CARD_WIDTH;

/** Width units are pixels. The card is 1.35 times as tall as it is wide. */
export function drawTrackerPreview(ctx: CanvasRenderingContext2D, width: number, game: TrackerPreview | null) {
  ctx.save();
  ctx.scale(width / CARD_WIDTH, width / CARD_WIDTH);
  ctx.fillStyle = "#101c2a";
  ctx.fillRect(0, 0, CARD_WIDTH, 135);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = "700 10px system-ui";
  ctx.fillStyle = "#f5f9ff";
  ctx.fillText("Move Tracker", 5, 9, 90);
  if (game) {
    ctx.save();
    ctx.translate(5, TRACKER_GRID_TOP_RATIO * CARD_WIDTH);
    const gridSize = TRACKER_GRID_WIDTH_RATIO * CARD_WIDTH;
    drawBoard(ctx, gridSize, gridSize, null, { fen: game.fen, diff: game.diff });
    ctx.restore();
    ctx.fillStyle = game.diff.length ? "#ff9aa6" : "#8ff0cc";
    ctx.fillText(`${game.status} · ${Math.round(game.fidelity * 100)}%`, 5, 116, 90);
    ctx.font = "600 8px system-ui";
    ctx.fillStyle = "#e0eaf6";
    const detail = game.lifted ? `Lifted ${game.lifted}` : game.over ? "Game over" : `${game.turn === "w" ? "White" : "Black"} to move`;
    ctx.fillText([game.lastMove ?? `Ply ${game.ply}`, detail].join(" · "), 5, 128, 90);
  } else {
    ctx.fillText("Waiting for game", 5, 27, 90);
  }
  ctx.restore();
}

import { describe, expect, it, vi } from "vitest";
import { drawProjectedBoardGrid } from "./drawBoardGrid";
describe("projected board grid", () => {
  it("draws the board edges and eight-square divisions through the measured transform", () => {
    const ctx = document.createElement("canvas").getContext("2d")!, move = vi.spyOn(ctx, "moveTo"), line = vi.spyOn(ctx, "lineTo");
    drawProjectedBoardGrid(ctx, 1280, 720, [100, 0, 100, 0, 50, 100, 0, 0, 1]);
    expect(move).toHaveBeenCalledTimes(18); expect(line).toHaveBeenCalledTimes(18);
    expect(move).toHaveBeenCalledWith(100, 100); expect(line).toHaveBeenCalledWith(100, 500);
  });
});

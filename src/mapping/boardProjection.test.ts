import { describe, expect, it } from "vitest";
import { boardProjection } from "./boardProjection";
import { applyH, solveHomography } from "../vision/homography";

describe("board projection", () => {
  it("composes board corners with the measured camera-to-projector warp", () => {
    const board = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }];
    const corners = [{ x: 150, y: 90 }, { x: 410, y: 110 }, { x: 390, y: 320 }, { x: 120, y: 300 }];
    const cameraToProjector = solveHomography([{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 400 }, { x: 0, y: 400 }], [{ x: 30, y: 40 }, { x: 1100, y: 60 }, { x: 1050, y: 680 }, { x: 60, y: 650 }]);
    const h = boardProjection(corners, cameraToProjector);
    for (let i = 0; i < 4; i++) { const expected = applyH(cameraToProjector, corners[i].x, corners[i].y), actual = applyH(h, board[i].x, board[i].y); expect(actual.x).toBeCloseTo(expected.x, 6); expect(actual.y).toBeCloseTo(expected.y, 6); }
    const boardToCamera = solveHomography(board, corners), c = applyH(boardToCamera, 3.2, 5.7), want = applyH(cameraToProjector, c.x, c.y), actual = applyH(h, 3.2, 5.7);
    expect(actual.x).toBeCloseTo(want.x, 6); expect(actual.y).toBeCloseTo(want.y, 6);
  });
  it("rejects degenerate or incomplete board geometry", () => {
    expect(() => boardProjection([], [])).toThrow();
    expect(() => boardProjection(Array(4).fill({ x: 1, y: 1 }), [1, 0, 0, 0, 1, 0, 0, 0, 1])).toThrow();
  });
});

import { describe, expect, it } from "vitest";
import { applyH, solveHomography } from "../vision/homography";
import type { GrayFrame } from "../vision/types";
import {
  colorSquareFrames,
  detectColorSquare,
  runColorSquareCalibration,
  SQUARE_COLOR_HEX,
  type ColorSquareCalibPattern,
} from "./colorSquareCalibration";

function makeColorFrame(w: number, h: number, r = 30, g = 30, b = 30): GrayFrame {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const data = new Uint8ClampedArray(w * h);
  const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    rgba[j] = r; rgba[j + 1] = g; rgba[j + 2] = b; rgba[j + 3] = 255;
    data[i] = luma;
  }
  return { width: w, height: h, data, rgba, t: 0 };
}

function paintRgbSquare(frame: GrayFrame, cx: number, cy: number, half: number, hex: string) {
  const rr = parseInt(hex.slice(1, 3), 16);
  const gg = parseInt(hex.slice(3, 5), 16);
  const bb = parseInt(hex.slice(5, 7), 16);
  const { width: w, height: h, rgba, data } = frame;
  if (!rgba) return;
  for (let y = Math.max(0, Math.round(cy - half)); y <= Math.min(h - 1, Math.round(cy + half)); y++) {
    for (let x = Math.max(0, Math.round(cx - half)); x <= Math.min(w - 1, Math.round(cx + half)); x++) {
      const idx = y * w + x;
      const j = idx * 4;
      rgba[j] = Math.min(255, rgba[j] + rr * 0.8);
      rgba[j + 1] = Math.min(255, rgba[j + 1] + gg * 0.8);
      rgba[j + 2] = Math.min(255, rgba[j + 2] + bb * 0.8);
      data[idx] = Math.round(0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]);
    }
  }
}

describe("colorSquareCalibration", () => {
  it("isolates 6 distinct colored squares in one frame", () => {
    const dark = makeColorFrame(320, 240, 40, 35, 30);
    const lit = makeColorFrame(320, 240, 40, 35, 30);
    const specs = colorSquareFrames(320, 240)[0];
    for (const s of specs) paintRgbSquare(lit, s.x, s.y, 10, SQUARE_COLOR_HEX[s.color]);

    for (const s of specs) {
      const det = detectColorSquare(dark, lit, s.color);
      expect(det).not.toBeNull();
      expect(det!.center.x).toBeCloseTo(s.x, 0);
      expect(det!.center.y).toBeCloseTo(s.y, 0);
    }
  });

  it("calibrates camera-to-projector homography in 2 color-square frames", async () => {
    const projW = 1280, projH = 720, camW = 320, camH = 240;
    const projToCamTrue = solveHomography(
      [{ x: 0, y: 0 }, { x: projW, y: 0 }, { x: projW, y: projH }, { x: 0, y: projH }],
      [{ x: 40, y: 25 }, { x: 285, y: 35 }, { x: 270, y: 215 }, { x: 30, y: 205 }],
    );
    const dark = makeColorFrame(camW, camH, 35, 30, 28);
    let current: ColorSquareCalibPattern = { kind: "black" };

    const res = await runColorSquareCalibration(
      {
        show(cmd) { current = cmd; },
        async grab() {
          if (current.kind === "black") return dark;
          const frame = makeColorFrame(camW, camH, 35, 30, 28);
          for (const sq of current.squares) {
            const p = applyH(projToCamTrue, sq.x, sq.y);
            paintRgbSquare(frame, p.x, p.y, 8, SQUARE_COLOR_HEX[sq.color]);
          }
          return frame;
        },
      },
      { w: projW, h: projH },
    );

    expect(res.inliers.length).toBe(12);
    expect(res.rmsError).toBeLessThan(2.0);
  });
});

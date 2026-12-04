import { describe, expect, it } from "vitest";
import { applyH, solveHomography } from "../vision/homography";
import type { GrayFrame, Pt } from "../vision/types";
import {
  detectProjectedDot,
  fitHomographyRansac,
  generateDotGrid,
  runDotCalibration,
  type DotCalibIO,
} from "./dotCalibration";

function makeFrame(w: number, h: number, base = 30): GrayFrame {
  const data = new Uint8ClampedArray(w * h).fill(base);
  return { width: w, height: h, data, t: 0 };
}

function paintGaussianDot(frame: GrayFrame, cx: number, cy: number, amp = 180, sigma = 2.5) {
  const { width: w, height: h, data } = frame;
  const r = Math.ceil(sigma * 3.5);
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) {
      const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      const v = Math.round(amp * Math.exp(-d2 / (2 * sigma * sigma)));
      data[y * w + x] = Math.min(255, data[y * w + x] + v);
    }
  }
}

describe("dotCalibration", () => {
  it("generates 9 to 16 inset dot coordinates in projector space", () => {
    const g9 = generateDotGrid(1280, 720, { cols: 3, rows: 3 });
    const g16 = generateDotGrid(1280, 720, { cols: 4, rows: 4 });
    expect(g9).toHaveLength(9);
    expect(g16).toHaveLength(16);
    for (const p of g16) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(1280);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(720);
    }
  });

  it("isolates a projected dot via subtraction + connected components and computes subpixel centroid", () => {
    const dark = makeFrame(320, 240, 25);
    const lit = makeFrame(320, 240, 32); // +7 global exposure drift
    paintGaussianDot(lit, 143.37, 98.64, 190, 2.4);

    const out = detectProjectedDot(dark, lit);
    expect(out.detection).not.toBeNull();
    expect(Math.abs(out.detection!.center.x - 143.37)).toBeLessThan(0.15);
    expect(Math.abs(out.detection!.center.y - 98.64)).toBeLessThan(0.15);
    expect(out.detection!.clipped).toBe(false);
  });

  it("rejects unreliable detections (low SNR, clipped, too large, ambiguous)", () => {
    const dark = makeFrame(160, 120, 20);

    // Low SNR
    const dim = makeFrame(160, 120, 20);
    paintGaussianDot(dim, 80, 60, 8, 2);
    expect(detectProjectedDot(dark, dim).rejectReason).toBe("low-snr");

    // Clipped at border
    const clipped = makeFrame(160, 120, 20);
    paintGaussianDot(clipped, 1.5, 60, 180, 2.5);
    expect(detectProjectedDot(dark, clipped).rejectReason).toBe("clipped");

    // Ambiguous double reflection of equal strength
    const dbl = makeFrame(160, 120, 20);
    paintGaussianDot(dbl, 40, 40, 180, 2.5);
    paintGaussianDot(dbl, 120, 80, 178, 2.5);
    expect(detectProjectedDot(dark, dbl).rejectReason).toBe("ambiguous");

    // Too large (ambient glare covering ~12% of frame)
    const glare = makeFrame(160, 120, 20);
    for (let y = 30; y < 70; y++) {
      for (let x = 40; x < 100; x++) glare.data[y * 160 + x] = 200;
    }
    expect(detectProjectedDot(dark, glare).rejectReason).toBe("too-large");
  });

  it("runs sequential dot calibration and recovers camToProj homography via RANSAC despite outliers", async () => {
    const projW = 1280, projH = 720;
    const camW = 320, camH = 240;

    // Ground-truth projector -> camera homography
    const projToCamTrue = solveHomography(
      [{ x: 0, y: 0 }, { x: projW, y: 0 }, { x: projW, y: projH }, { x: 0, y: projH }],
      [{ x: 40, y: 25 }, { x: 285, y: 35 }, { x: 270, y: 215 }, { x: 30, y: 205 }],
    );

    const dark = makeFrame(camW, camH, 24);
    let currentPattern: { kind: string; x?: number; y?: number } = { kind: "black" };
    let dotCounter = 0;

    const io: DotCalibIO = {
      show(cmd) {
        currentPattern = cmd;
      },
      async grab() {
        if (currentPattern.kind === "black") return dark;
        dotCounter++;
        const frame = makeFrame(camW, camH, 26);
        if (dotCounter === 5) {
          // Inject a false reflection outlier at an unrelated camera position
          paintGaussianDot(frame, 290, 20, 200, 2.2);
          return frame;
        }
        if (dotCounter === 11) {
          // Simulate a blocked/missed dot (low SNR)
          return frame;
        }
        const camPt = applyH(projToCamTrue, currentPattern.x!, currentPattern.y!);
        paintGaussianDot(frame, camPt.x, camPt.y, 200, 2.2);
        return frame;
      },
    };

    const result = await runDotCalibration(io, { w: projW, h: projH }, { cols: 4, rows: 4 });

    expect(result.totalDots).toBe(16);
    expect(result.rejectedDetections.length).toBe(1);
    expect(result.rejectedDetections[0].reason).toBe("low-snr");
    expect(result.outliers.length).toBe(1);
    expect(result.inliers.length).toBe(14);
    expect(result.rmsError).toBeLessThan(1.5);

    // Check forward/inverse homography accuracy on a test point
    const testProj: Pt = { x: 640, y: 360 };
    const expectedCam = applyH(projToCamTrue, testProj.x, testProj.y);
    const mappedProj = applyH(result.camToProj, expectedCam.x, expectedCam.y);
    expect(mappedProj.x).toBeCloseTo(testProj.x, 0);
    expect(mappedProj.y).toBeCloseTo(testProj.y, 0);
  });

  it("returns invalid result cleanly when fewer than minInliers pairs are available", () => {
    const res = fitHomographyRansac([], { minInliers: 6 });
    expect(res.camToProj).toEqual([]);
    expect(res.rmsError).toBe(Infinity);
  });
});

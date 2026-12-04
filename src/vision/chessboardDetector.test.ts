import { describe, expect, it, vi } from "vitest";
import {
  checkCameraSignal,
  computeBoardHomographyFromGrid,
  detectPhysicalChessboard,
  estimateBoardPose3D,
  fitNormalizedHomography,
  internalGridLocalCoordsMm,
  rotateGrid7x7,
  type OpenCvLike,
} from "./chessboardDetector";
import { applyH, solveHomography } from "./homography";
import type { GrayFrame, Pt } from "./types";

function renderSyntheticChessboard(
  width: number,
  height: number,
  outerCorners: [Pt, Pt, Pt, Pt],
): GrayFrame {
  // Inverse homography: camera px -> board square coords (0..8)
  const camToSq = solveHomography(outerCorners, [
    { x: 0, y: 0 },
    { x: 8, y: 0 },
    { x: 8, y: 8 },
    { x: 0, y: 8 },
  ]);
  const data = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = applyH(camToSq, x, y);
      if (p.x >= 0 && p.x <= 8 && p.y >= 0 && p.y <= 8) {
        const col = Math.min(7, Math.floor(p.x));
        const row = Math.min(7, Math.floor(p.y));
        // a8 (col=0, row=0) is a light square in standard chess
        data[y * width + x] = (col + row) % 2 === 0 ? 225 : 35;
      } else {
        data[y * width + x] = 110;
      }
    }
  }
  return { width, height, data, t: 100 };
}

describe("chessboardDetector", () => {
  it("generates 49 local coordinates in mm for 7x7 internal corners", () => {
    const pts = internalGridLocalCoordsMm(45);
    expect(pts).toHaveLength(49);
    expect(pts[0]).toEqual({ x: 45, y: 45 });
    expect(pts[6]).toEqual({ x: 315, y: 45 });
    expect(pts[48]).toEqual({ x: 315, y: 315 });
  });

  it("detects 7x7 internal corners, computes board-to-camera homography, and extrapolates outer corners", () => {
    const outer: [Pt, Pt, Pt, Pt] = [
      { x: 140, y: 80 },
      { x: 500, y: 95 },
      { x: 530, y: 410 },
      { x: 110, y: 395 },
    ];
    const frame = renderSyntheticChessboard(640, 480, outer);
    const result = detectPhysicalChessboard(frame, {
      squareSizeMm: 50,
      seedOuterCorners: outer,
    });

    expect(result).not.toBeNull();
    expect(result!.internalCorners).toHaveLength(49);
    expect(result!.localCoordsMm).toHaveLength(49);
    expect(result!.rmsErrorPx).toBeLessThan(1.0);
    for (let i = 0; i < 4; i++) {
      expect(result!.outerCorners[i].x).toBeCloseTo(outer[i].x, 0);
      expect(result!.outerCorners[i].y).toBeCloseTo(outer[i].y, 0);
    }

    // Verify boardMmToCam and camToBoardMm roundtrip
    const centerCam = applyH(result!.boardMmToCam, 200, 200);
    const centerMm = applyH(result!.camToBoardMm, centerCam.x, centerCam.y);
    expect(centerMm.x).toBeCloseTo(200, 1);
    expect(centerMm.y).toBeCloseTo(200, 1);
  });

  it("detects an unseeded 8x8 checkerboard using the saddle-corner fallback", () => {
    const outer: [Pt, Pt, Pt, Pt] = [
      { x: 120, y: 60 },
      { x: 440, y: 60 },
      { x: 440, y: 380 },
      { x: 120, y: 380 },
    ];
    const frame = renderSyntheticChessboard(560, 440, outer);
    const result = detectPhysicalChessboard(frame, { squareSizeMm: 40 });
    expect(result).not.toBeNull();
    expect(result!.internalCorners).toHaveLength(49);
    expect(result!.rmsErrorPx).toBeLessThan(2.0);
  });

  it("resolves 180-degree board orientation unambiguously using a reference marker", () => {
    const outer: [Pt, Pt, Pt, Pt] = [
      { x: 120, y: 80 },
      { x: 440, y: 80 },
      { x: 440, y: 400 },
      { x: 120, y: 400 },
    ];
    const frame = renderSyntheticChessboard(560, 480, outer);
    const sqToCam = solveHomography(
      [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }],
      outer,
    );
    const grid0: Pt[] = [];
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) grid0.push(applyH(sqToCam, c + 1, r + 1));
    }
    // Rotate 180 degrees so the raw grid is upside down
    const flipped = rotateGrid7x7(grid0, 2);

    // Mock OpenCV returning the flipped 7x7 grid
    const mockCv: OpenCvLike = {
      Mat: class {
        data = new Uint8Array(560 * 480);
        data32F = new Float32Array(flipped.flatMap((p) => [p.x, p.y]));
        rows = 49;
        cols = 1;
        delete = vi.fn();
      } as unknown as OpenCvLike["Mat"],
      Size: class {
        constructor(public w: number, public h: number) {}
      } as unknown as OpenCvLike["Size"],
      findChessboardCorners: () => true,
    };

    const result = detectPhysicalChessboard(frame, {
      cv: mockCv,
      squareSizeMm: 50,
      // Marker placed near h1 (bottom-right)
      referenceMarker: { pt: { x: 445, y: 405 }, corner: "h1" },
    });

    expect(result).not.toBeNull();
    expect(result!.backend).toBe("opencv");
    expect(result!.orientationResolved).toBe(true);
    // a8 should now be near (120, 80) and h1 near (440, 400)
    expect(result!.outerCorners[0].x).toBeCloseTo(120, 1);
    expect(result!.outerCorners[0].y).toBeCloseTo(80, 1);
    expect(result!.outerCorners[2].x).toBeCloseTo(440, 1);
    expect(result!.outerCorners[2].y).toBeCloseTo(400, 1);
  });

  it("estimates 3D board pose when camera intrinsics are provided", () => {
    // Camera looking straight down from z = 800mm above board center (200, 200)
    const fx = 600, fy = 600, cx = 320, cy = 240;
    const sqMm = 50;
    const project = (xMm: number, yMm: number): Pt => ({
      x: fx * ((xMm - 200) / 800) + cx,
      y: fy * ((yMm - 200) / 800) + cy,
    });
    const internal: Pt[] = [];
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) internal.push(project((c + 1) * sqMm, (r + 1) * sqMm));
    }
    const hom = computeBoardHomographyFromGrid(internal, sqMm);
    const pose = estimateBoardPose3D(hom.boardMmToCam, { fx, fy, cx, cy });

    expect(pose.cameraPosMm[0]).toBeCloseTo(200, 0);
    expect(pose.cameraPosMm[1]).toBeCloseTo(200, 0);
    expect(Math.abs(pose.cameraPosMm[2])).toBeCloseTo(800, 0);

    const cam3d = pose.boardToCamera3D(200, 200, 0);
    expect(cam3d[0]).toBeCloseTo(0, 1);
    expect(cam3d[1]).toBeCloseTo(0, 1);
    expect(cam3d[2]).toBeCloseTo(800, 1);

    const backMm = pose.cameraPixelToBoardMm({ x: cx, y: cy });
    expect(backMm?.x).toBeCloseTo(200, 1);
    expect(backMm?.y).toBeCloseTo(200, 1);
  });

  it("fits normalized homography accurately across mixed mm and pixel scales", () => {
    const src = internalGridLocalCoordsMm(50);
    const Htrue = [1.2, 0.05, 110, -0.04, 1.15, 70, 0.0001, -0.00005, 1];
    const dst = src.map((p) => applyH(Htrue, p.x, p.y));
    const Hfit = fitNormalizedHomography(src, dst);
    for (const p of src) {
      const a = applyH(Htrue, p.x, p.y);
      const b = applyH(Hfit, p.x, p.y);
      expect(b.x).toBeCloseTo(a.x, 4);
      expect(b.y).toBeCloseTo(a.y, 4);
    }
  });

  it("reports an error message when the video feed is pure black or flat", () => {
    const black: GrayFrame = { width: 64, height: 48, data: new Uint8ClampedArray(64 * 48).fill(0), t: 0 };
    const blackSig = checkCameraSignal(black);
    expect(blackSig.ok).toBe(false);
    expect(blackSig.error).toMatch(/pure black/i);

    const flat: GrayFrame = { width: 64, height: 48, data: new Uint8ClampedArray(64 * 48).fill(42), t: 0 };
    const flatSig = checkCameraSignal(flat);
    expect(flatSig.ok).toBe(false);
    expect(flatSig.error).toMatch(/flat|uniform/i);
  });
});

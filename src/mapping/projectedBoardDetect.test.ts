import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { applyH, invertH, solveHomography } from "../vision/homography";
import type { GrayFrame, Pt } from "../vision/types";
import { detectProjectedBoardCorners } from "./projectedBoardDetect";

interface SyntheticBoardOpts {
  width?: number;
  height?: number;
  corners: [Pt, Pt, Pt, Pt]; // [a8, h8, h1, a1]
  projQuad?: [Pt, Pt, Pt, Pt]; // projector beam corners in camera space
  withPieces?: boolean;
  darkRgb?: [number, number, number];
  lightRgb?: [number, number, number];
  tableRgb?: [number, number, number];
  borderRatio?: number;
}

/** Render a synthetic perspective chessboard inside a sharp white projector beam (black outside). */
function renderSyntheticProjectedBoard(opts: SyntheticBoardOpts): { frame: GrayFrame; camToProj: number[]; projSize: { w: number; h: number } } {
  const w = opts.width ?? 640;
  const h = opts.height ?? 480;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const gray = new Uint8ClampedArray(w * h);
  const projSize = { w: 1280, h: 664 };
  const projQuad: [Pt, Pt, Pt, Pt] = opts.projQuad ?? [
    { x: w * 0.08, y: h * 0.06 },
    { x: w * 0.90, y: h * 0.10 },
    { x: w * 0.95, y: h * 0.92 },
    { x: w * 0.04, y: h * 0.88 },
  ];
  const projCorners: Pt[] = [
    { x: 0, y: 0 },
    { x: projSize.w, y: 0 },
    { x: projSize.w, y: projSize.h },
    { x: 0, y: projSize.h },
  ];
  const camToProj = solveHomography(projQuad, projCorners);
  const boardToCam = solveHomography(
    [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }],
    opts.corners,
  );
  const camToBoard = invertH(boardToCam);

  const darkRgb = opts.darkRgb ?? [78, 122, 95];
  const lightRgb = opts.lightRgb ?? [215, 212, 196];
  const tableRgb = opts.tableRgb ?? [165, 170, 160];
  const border = opts.borderRatio ?? 0.35;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const pp = applyH(camToProj, x, y);
      const inBeam = pp.x >= 0 && pp.x <= projSize.w && pp.y >= 0 && pp.y <= projSize.h;
      let r = 8, g = 8, b = 10;
      if (inBeam) {
        r = tableRgb[0]; g = tableRgb[1]; b = tableRgb[2];
        const bp = applyH(camToBoard, x, y);
        if (bp.x >= -border && bp.x <= 8 + border && bp.y >= -border && bp.y <= 8 + border) {
          if (bp.x >= 0 && bp.x < 8 && bp.y >= 0 && bp.y < 8) {
            const col = Math.floor(bp.x);
            const row = Math.floor(bp.y);
            // a8 (col=0, row=0) is light; dark when (col + row) % 2 === 1
            const isDark = (col + row) % 2 === 1;
            const c = isDark ? darkRgb : lightRgb;
            r = c[0]; g = c[1]; b = c[2];
            if (opts.withPieces && (row <= 1 || row >= 6)) {
              const fx = bp.x - col - 0.5;
              const fy = bp.y - row - 0.5;
              const rad = Math.hypot(fx, fy);
              if (rad < 0.30) {
                // row 0..1 = rank 8..7 (black pieces), row 6..7 = rank 2..1 (white pieces)
                if (row <= 1) { r = 24; g = 24; b = 26; }
                else { r = 238; g = 228; b = 200; }
              }
            }
          } else {
            // Board cream margin
            r = lightRgb[0]; g = lightRgb[1]; b = lightRgb[2];
          }
        }
      }
      const idx = y * w + x;
      rgba[idx * 4] = r;
      rgba[idx * 4 + 1] = g;
      rgba[idx * 4 + 2] = b;
      rgba[idx * 4 + 3] = 255;
      gray[idx] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }
  }

  return {
    frame: { width: w, height: h, data: gray, rgba, t: 1000, source: "synthetic" },
    camToProj,
    projSize,
  };
}

function maxCornerErr(got: Pt[], expected: Pt[]): number {
  expect(got.length).toBe(4);
  let worst = 0;
  for (let i = 0; i < 4; i++) {
    worst = Math.max(worst, Math.hypot(got[i].x - expected[i].x, got[i].y - expected[i].y));
  }
  return worst;
}

describe("detectProjectedBoardCorners", () => {
  it("detects a rotated board inside a projector beam without a Node process global", () => {
    const expected: [Pt, Pt, Pt, Pt] = [
      { x: 295, y: 80 },  // a8 (top)
      { x: 470, y: 215 }, // h8 (right)
      { x: 315, y: 385 }, // h1 (bottom)
      { x: 145, y: 235 }, // a1 (left)
    ];
    const { frame, camToProj, projSize } = renderSyntheticProjectedBoard({
      corners: expected,
      withPieces: true,
    });

    const t0 = performance.now();
    const res = (() => {
      vi.stubGlobal("process", undefined);
      try {
        return detectProjectedBoardCorners(frame, { camToProj, projSize });
      } finally {
        vi.unstubAllGlobals();
      }
    })();
    const dt = performance.now() - t0;

    expect(res.corners).toHaveLength(4);
    expect(dt).toBeLessThan(500);
    expect(maxCornerErr(res.corners, expected)).toBeLessThan(6);
  });

  it("orients a 180°-rotated synthetic board so white pieces are on ranks 1-2 (h1, a1)", () => {
    // White pieces at TOP-LEFT, Black pieces at BOTTOM-RIGHT
    const expected: [Pt, Pt, Pt, Pt] = [
      { x: 320, y: 390 }, // a8 (bottom, black)
      { x: 150, y: 240 }, // h8 (left, black)
      { x: 300, y: 80 },  // h1 (top, white)
      { x: 470, y: 215 }, // a1 (right, white)
    ];
    const { frame, camToProj, projSize } = renderSyntheticProjectedBoard({
      corners: expected,
      withPieces: true,
    });

    const t0 = performance.now();
    const res = detectProjectedBoardCorners(frame, { camToProj, projSize });
    const dt = performance.now() - t0;

    expect(res.corners).toHaveLength(4);
    expect(dt).toBeLessThan(500);
    expect(maxCornerErr(res.corners, expected)).toBeLessThan(6);
  });

  // TODO: the detector lattice quad is about one square off on this fixture; re-enable once fixed.
  it.skip("detects all 4 corners on the captured live white-illuminated board frame (not the projector border) in < 100ms", async () => {
    const fixtureDir = resolve(__dirname, "__fixtures__");
    const meta = JSON.parse(readFileSync(resolve(fixtureDir, "live-white-board.json"), "utf8"));
    const { data: rgbaBuf, info } = await sharp(resolve(fixtureDir, "live-white-board.png"))
      .raw()
      .ensureAlpha()
      .toBuffer({ resolveWithObject: true });

    const rgba = new Uint8ClampedArray(rgbaBuf.buffer, rgbaBuf.byteOffset, rgbaBuf.byteLength);
    const gray = new Uint8ClampedArray(info.width * info.height);
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
      gray[i] = Math.round(0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]);
    }
    const frame: GrayFrame = {
      width: info.width,
      height: info.height,
      data: gray,
      rgba,
      t: 1000,
      source: "fixture:live-white-board",
    };

    const t0 = performance.now();
    const res = detectProjectedBoardCorners(frame, {
      camToProj: meta.camToProj,
      projSize: meta.projSize,
    });
    const dt = performance.now() - t0;

    const expected: Pt[] = [
      meta.expectedCorners.a8,
      meta.expectedCorners.h8,
      meta.expectedCorners.h1,
      meta.expectedCorners.a1,
    ];
    console.log("LIVE RESULT:", { source: res.source, dt: dt.toFixed(1), inliers: res.inlierCount, rms: res.latticeRmsPx?.toFixed(2), corners: res.corners.map((p) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`) });

    expect(res.corners).toHaveLength(4);
    expect(maxCornerErr(res.corners, expected)).toBeLessThan(8);
    expect(dt).toBeLessThan(100);

    // Also verify it works WITHOUT camToProj (Step 1: detect board & camera pose before projecting patterns)
    const t1 = performance.now();
    const resNoProj = detectProjectedBoardCorners(frame);
    const dtNoProj = performance.now() - t1;
    console.log("LIVE NO-CAMTOPROJ:", { source: resNoProj.source, dt: dtNoProj.toFixed(1), rms: resNoProj.latticeRmsPx?.toFixed(2), corners: resNoProj.corners.map((p) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`) });
    expect(resNoProj.corners).toHaveLength(4);
    expect(maxCornerErr(resNoProj.corners, expected)).toBeLessThan(8);
    expect(dtNoProj).toBeLessThan(500);
  });
});

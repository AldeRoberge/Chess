import { describe, expect, it } from "vitest";
import { solveHomography } from "../vision/homography";
import {
  boardCellPolygonMm,
  boardSqToMm,
  composeHomographies,
  createSpatialTransform,
  isDegenerateHomography,
  mmToBoardSq,
  projectorCoverageInCamera,
  validateAlignmentMm,
} from "./spatialMapping";

describe("spatial projection mapping (board mm <-> camera px <-> projector px)", () => {
  const camBoard = [
    { x: 120, y: 80 },
    { x: 380, y: 90 },
    { x: 360, y: 310 },
    { x: 100, y: 300 },
  ];
  const camToProj = solveHomography(
    [
      { x: 0, y: 0 },
      { x: 480, y: 0 },
      { x: 480, y: 360 },
      { x: 0, y: 360 },
    ],
    [
      { x: 100, y: 60 },
      { x: 1180, y: 90 },
      { x: 1140, y: 690 },
      { x: 140, y: 660 },
    ],
  );

  it("converts between square coordinates and millimeters and builds cell polygons", () => {
    expect(boardSqToMm(4, 3, 50)).toEqual({ x: 200, y: 150 });
    expect(mmToBoardSq(200, 150, 50)).toEqual({ x: 4, y: 3 });
    const e4 = boardCellPolygonMm("e4", 50);
    expect(e4).toEqual([
      { x: 200, y: 200 },
      { x: 250, y: 200 },
      { x: 250, y: 250 },
      { x: 200, y: 250 },
    ]);
  });

  it("composes homographies and round-trips points across all three coordinate systems", () => {
    const t = createSpatialTransform(camBoard, camToProj, 50);
    const pMm = { x: 225, y: 175 };
    const pCam = t.toCamFromBoardMm(pMm);
    const pProj = t.toProjFromBoardMm(pMm);
    const pProjViaCam = t.toProjFromCam(pCam);

    expect(pProj.x).toBeCloseTo(pProjViaCam.x, 4);
    expect(pProj.y).toBeCloseTo(pProjViaCam.y, 4);

    const backMm = t.toBoardMmFromProj(pProj);
    expect(backMm.x).toBeCloseTo(pMm.x, 4);
    expect(backMm.y).toBeCloseTo(pMm.y, 4);

    const backCam = t.toCamFromProj(pProj);
    expect(backCam.x).toBeCloseTo(pCam.x, 4);
    expect(backCam.y).toBeCloseTo(pCam.y, 4);

    expect(composeHomographies([1, 0, 0, 0, 1, 0, 0, 0, 1], camToProj)).toEqual(camToProj.map((v) => v / camToProj[8]));
  });

  it("detects degenerate homographies and computes millimeter alignment error reports", () => {
    expect(isDegenerateHomography([1, 0, 0, 0, 1, 0, 0, 0, 1], 100, 100)).toBe(false);
    expect(isDegenerateHomography([1, 0, 0, 1, 0, 0, 0, 0, 1], 100, 100)).toBe(true);
    expect(isDegenerateHomography([NaN, 0, 0, 0, 1, 0, 0, 0, 1], 100, 100)).toBe(true);

    const t = createSpatialTransform(camBoard, camToProj, 50);
    const exact = [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 200, y: 300 },
    ].map((mm) => ({ proj: t.toProjFromBoardMm(mm), cam: t.toCamFromBoardMm(mm) }));

    const report = validateAlignmentMm(t, exact, 2.0);
    expect(report.count).toBe(3);
    expect(report.rmsMm).toBeLessThan(1e-4);
    expect(report.passed).toBe(true);
  });

  it("computes the projector coverage polygon in camera coordinates", () => {
    const cov = projectorCoverageInCamera(camToProj, 1280, 720);
    expect(cov).toHaveLength(4);
    expect(cov!.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  });
});

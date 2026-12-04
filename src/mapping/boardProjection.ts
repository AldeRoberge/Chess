import type { Pt } from "../vision/types";
import { applyH, boardToImage } from "../vision/homography";
import { fitHomography } from "./autocal";

/** Compose board -> camera -> projector using measured camera-space board corners. */
export function boardProjection(corners: Pt[], cameraToProjector: number[]): number[] {
  if (corners.length !== 4 || cameraToProjector.length !== 9 || !cameraToProjector.every(Number.isFinite)) throw new Error("Board corners and camera-to-projector calibration are required");
  const projectorCorners = corners.map(p => applyH(cameraToProjector, p.x, p.y));
  if (!projectorCorners.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) throw new Error("Board corners cannot be projected");
  // Validate that the input board is a real quadrilateral before solving the composed transform.
  boardToImage(corners);
  const board = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }];
  const result = fitHomography(board, projectorCorners);
  if (!result.every(Number.isFinite)) throw new Error("Board-to-projector mapping is degenerate");
  return result;
}

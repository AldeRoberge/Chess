import { cameraPoseFromBoard } from "../vision/boardPose";
import { applyH } from "../vision/homography";
import type { Pt } from "../vision/types";
import type { PoseEstimate } from "./store";
import { TABLE_Y } from "../world/coords";

/** Estimates poses assuming an undistorted pinhole lens and dots on the same plane as the board. */
export function estimateCalibrationPoses(corners: Pt[], width: number, height: number, camToProj: number[], cameraFov: number, projectorFov: number, projSize = { w: 1280, h: 720 }): { camera: PoseEstimate; projector: PoseEstimate; cameraFov: number; projectorFov: number } {
  if (corners.length !== 4 || width <= 0 || height <= 0 || corners.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.y < 0 || p.x > width || p.y > height)) throw new Error("Mark all four board corners in the camera image.");
  if (![cameraFov, projectorFov].every(f => Number.isFinite(f) && f >= 10 && f <= 170)) throw new Error("Enter vertical fields of view between 10 and 170 degrees.");
  if (camToProj.length !== 9 || !camToProj.every(Number.isFinite)) throw new Error("The projector mapping is invalid.");
  const projected = corners.map(p => applyH(camToProj, p.x, p.y));
  if (projected.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) throw new Error("The board cannot be mapped into the projector image.");
  const camera = cameraPoseFromBoard(corners, width, height, cameraFov);
  const projector = cameraPoseFromBoard(projected, projSize.w, projSize.h, projectorFov);
  if (![camera, projector].every(p => [...p.pos, ...p.target].every(Number.isFinite) && p.pos[1] > TABLE_Y)) throw new Error("The estimated positions are invalid. Check corner order and lens fields of view.");
  return { camera, projector, cameraFov, projectorFov };
}

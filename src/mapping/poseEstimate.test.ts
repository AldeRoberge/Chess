import { describe, expect, it } from "vitest";
import { RIGS, rigCorners, FRAME_W, FRAME_H } from "../sim/rigs";
import { cameraMatrix, project } from "../vision/triangulate";
import { solveHomography } from "../vision/homography";
import { boardToWorld } from "../world/coords";
import { estimateCalibrationPoses } from "./poseEstimate";

describe("calibration pose estimates", () => {
  it("recovers camera and projector positions from board correspondences and lens FOVs", () => {
    const camera = RIGS.A, projector = RIGS.B, corners = rigCorners(camera, 0);
    const matrix = cameraMatrix(projector.pos, projector.target, projector.fovY, 1280, 720);
    const projected = [[0, 0], [8, 0], [8, 8], [0, 8]].map(([x, y]) => project(matrix, boardToWorld(x, y)));
    const result = estimateCalibrationPoses(corners, FRAME_W, FRAME_H, solveHomography(corners, projected), camera.fovY, projector.fovY);
    camera.pos.forEach((v, i) => expect(result.camera.pos[i]).toBeCloseTo(v, 4));
    projector.pos.forEach((v, i) => expect(result.projector.pos[i]).toBeCloseTo(v, 4));
  });
  it("rejects missing corners, invalid fields of view, and degenerate points", () => {
    const c = rigCorners(RIGS.A, 0), h = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    expect(() => estimateCalibrationPoses([], 480, 360, h, 60, 40)).toThrow();
    expect(() => estimateCalibrationPoses(c, 480, 360, h, 0, 40)).toThrow();
    expect(() => estimateCalibrationPoses([c[0], c[0], c[0], c[0]], 480, 360, h, 60, 40)).toThrow();
  });
});

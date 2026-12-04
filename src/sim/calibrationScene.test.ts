import { describe, expect, it } from "vitest";
import { runCalibration } from "../mapping/calibrator";
import { detectDot } from "../mapping/autocal";
import { applyH } from "../vision/homography";
import { createCalibrationScene, SIM_PROJECTOR_SIZE } from "./calibrationScene";

describe("virtual projector calibration", () => {
  it("learns the mapping from camera pixels and predicts fresh projected dots", async () => {
    const scene = createCalibrationScene();
    const result = await runCalibration(scene, SIM_PROJECTOR_SIZE);
    expect(result.result).not.toBeNull();
    expect(result.hits).toBeGreaterThanOrEqual(6);
    expect(result.footprint).not.toBeNull();
    scene.show({ kind: "black" });
    const dark = await scene.grab();
    for (const point of [{ x: 270, y: 190 }, { x: 370, y: 280 }, { x: 320, y: 240 }]) {
      scene.show({ kind: "dot", ...point });
      const dot = detectDot(dark, await scene.grab());
      expect(dot).not.toBeNull();
      const predicted = applyH(result.result!.camToProj, dot!.pt.x, dot!.pt.y);
      expect(Math.hypot(predicted.x - point.x, predicted.y - point.y)).toBeLessThan(4);
    }
  });
});

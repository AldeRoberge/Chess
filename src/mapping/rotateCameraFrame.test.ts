import { describe, expect, it } from "vitest";
import { rotatedCameraFrame } from "./rotateCameraFrame";
describe("rotated camera view", () => {
  it("maps pixels back to the original camera for diagonal board finding", () => {
    const f = { width: 5, height: 3, data: new Uint8ClampedArray(15), t: 17 }; f.data[7] = 200;
    const rotated = rotatedCameraFrame(f, 45), mid = (rotated.frame.width - 1) / 2;
    expect(rotated.toOriginal({ x: mid, y: mid })).toEqual({ x: 2, y: 1 });
    expect(rotated.frame.t).toBe(17);
  });
});

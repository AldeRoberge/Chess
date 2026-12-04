import { describe, expect, it } from "vitest";
import { createCalibrationScene, SIM_PROJECTOR_SIZE } from "../sim/calibrationScene";
import { detectProjectedShape, runCircleCalibration } from "./circleCalibration";

describe("circle and triangle projector calibration", () => {
  it("calibrates the ray-cast virtual camera scene through center circle, 4 small circles, and 3 triangles", async () => {
    const scene = createCalibrationScene();
    const stages: string[] = [];
    const result = await runCircleCalibration(scene, SIM_PROJECTOR_SIZE, (step) => {
      stages.push(`${step.stage}:${!!step.detection}`);
    });
    expect(stages).toHaveLength(8);
    expect(stages.filter((s) => s.endsWith(":true"))).toHaveLength(8);
    expect(result).not.toBeNull();
    expect(result!.circles).toBe(5);
    expect(result!.triangles).toBe(3);
    expect(result!.center).not.toBeNull();
    expect(result!.rms).toBeLessThan(3);
    expect(result!.validationRms).toBeLessThan(4);
  });

  it("detects a projected circle over a checkerboard background with auto-exposure drift", () => {
    const w = 240, h = 180;
    const bg = (x: number, y: number) => ((Math.floor(x / 14) + Math.floor(y / 14)) % 2 ? 32 : 98);
    const dark = new Uint8ClampedArray(w * h), lit = new Uint8ClampedArray(w * h);
    const cx = 130, cy = 92, r = 22;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const b = bg(x, y);
        dark[y * w + x] = b;
        const inside = Math.hypot(x - cx, y - cy) <= r;
        const delta = inside ? (b < 50 ? 18 : 85) : -7;
        lit[y * w + x] = Math.max(0, Math.min(255, b + delta));
      }
    }
    const det = detectProjectedShape({ width: w, height: h, data: dark, t: 0 }, { width: w, height: h, data: lit, t: 1 });
    expect(det).not.toBeNull();
    expect(Math.hypot(det!.center.x - cx, det!.center.y - cy)).toBeLessThan(3);
    expect(det!.radius).toBeGreaterThan(r * 0.75);
  });

  it("still solves via RANSAC/triangles if one of the smaller circles is occluded", async () => {
    const scene = createCalibrationScene();
    let idx = 0, darkFrame: Awaited<ReturnType<typeof scene.grab>> | null = null;
    const io = {
      show: scene.show,
      grab: async () => {
        const f = await scene.grab();
        if (idx === 0) darkFrame = f;
        // Occlude the 2nd small circle (grab index 3: 0=black, 1=center, 2=c1, 3=c2)
        if (idx++ === 3 && darkFrame) return darkFrame;
        return f;
      },
    };
    const result = await runCircleCalibration(io, SIM_PROJECTOR_SIZE);
    expect(result).not.toBeNull();
    expect(result!.circles).toBe(4);
    expect(result!.triangles).toBe(3);
    expect(result!.rms).toBeLessThan(4);
    expect(result!.validationRms).toBeLessThan(5);
  });
});

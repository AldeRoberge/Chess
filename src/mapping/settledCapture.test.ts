import { afterEach, describe, expect, it, vi } from "vitest";
import { grabSettledFrame } from "./settledCapture";
import type { GrayFrame } from "../vision/types";
const frame = (t: number, value: number): GrayFrame => ({ width: 1, height: 1, data: new Uint8ClampedArray([value]), t });
afterEach(() => { vi.useRealTimers(); });
describe("settled projector capture", () => {
  it("waits through output latency and iris adjustment until three fresh frames stabilize", async () => {
    vi.useFakeTimers(); let current = frame(1, 0);
    for (const [time, t, value] of [[450, 2, 0], [900, 3, 100], [1700, 4, 145], [2000, 5, 180], [2300, 6, 200], [2600, 7, 200], [2900, 8, 200], [3200, 9, 200]] as const) setTimeout(() => { current = frame(t, value); }, time);
    const pending = grabSettledFrame(() => current, () => false);
    await vi.advanceTimersByTimeAsync(450); expect(current.data[0]).toBe(0);
    await vi.advanceTimersByTimeAsync(2800);
    expect((await pending).data[0]).toBe(200);
  });
  it("fails when the camera is frozen", async () => {
    vi.useFakeTimers(); const pending = grabSettledFrame(() => frame(1, 0), () => false, 100, 300);
    const result = expect(pending).rejects.toThrow("No fresh camera frame"); await vi.advanceTimersByTimeAsync(500); await result;
  });
  it("fails when exposure keeps changing", async () => {
    vi.useFakeTimers(); let t = 0; const pending = grabSettledFrame(() => frame(++t, t % 2 ? 10 : 100), () => false, 100, 500);
    const result = expect(pending).rejects.toThrow("exposure did not settle"); await vi.advanceTimersByTimeAsync(700); await result;
  });
});

import type { GrayFrame } from "../vision/types";

/** Sample frame changes to check exposure settling without copying full-resolution pictures. */
function difference(a: GrayFrame, b: GrayFrame): { mean: number; pixel: number } {
  if (a.width !== b.width || a.height !== b.height) return { mean: Infinity, pixel: Infinity };
  const step = Math.max(1, Math.floor(a.data.length / 4096));
  let signed = 0, absolute = 0, n = 0;
  for (let i = 0; i < a.data.length; i += step) { const d = b.data[i] - a.data[i]; signed += d; absolute += Math.abs(d); n++; }
  return { mean: Math.abs(signed / n), pixel: absolute / n };
}

/** Wait for output latency, then require consecutive fresh, visually stable camera frames. */
export async function grabSettledFrame(read: () => GrayFrame | null, cancelled: () => boolean, settleMs = 400, timeoutMs = 4000, stableFrames = 2): Promise<GrayFrame> {
  const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
  await sleep(settleMs);
  if (cancelled()) throw new Error("Calibration cancelled");
  let previous = read(), stable = 0, fresh = false;
  let bestFrame: GrayFrame | null = null;
  let bestScore = Infinity;
  const started = performance.now();
  while (performance.now() - started < timeoutMs) {
    await sleep(100);
    if (cancelled()) throw new Error("Calibration cancelled");
    const frame = read();
    if (!frame || (previous && frame.t <= previous.t)) continue;
    fresh = true;
    if (previous) {
      const d = difference(previous, frame);
      stable = d.mean <= 2.5 && d.pixel <= 8 ? stable + 1 : 0;
      if (stable >= stableFrames) return frame;
      const score = d.mean * 2 + d.pixel;
      if (d.mean <= 6 && d.pixel <= 15 && score < bestScore) {
        bestScore = score;
        bestFrame = frame;
      }
    }
    previous = frame;
  }
  if (bestFrame) return bestFrame;
  throw new Error(fresh ? "Camera exposure did not settle. Keep the scene still and check camera auto exposure." : "No fresh camera frame after the projector settled. Check that the camera is producing live frames.");
}

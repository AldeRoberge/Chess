import type { GrayFrame, Pt } from "../vision/types";

/** Rotate a camera image around its center without cropping; map detected corners back afterwards. */
export function rotatedCameraFrame(frame: GrayFrame, degrees: number): { frame: GrayFrame; toOriginal(p: Pt): Pt } {
  const angle = degrees * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
  const w = frame.width, h = frame.height, side = Math.ceil(Math.hypot(w, h));
  const data = new Uint8ClampedArray(side * side), cx = (w - 1) / 2, cy = (h - 1) / 2, center = (side - 1) / 2;
  const toOriginal = (p: Pt) => ({ x: cx + c * (p.x - center) + s * (p.y - center), y: cy - s * (p.x - center) + c * (p.y - center) });
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const q = toOriginal({ x, y }), sx = Math.round(q.x), sy = Math.round(q.y);
    if (sx >= 0 && sx < w && sy >= 0 && sy < h) data[y * side + x] = frame.data[sy * w + sx];
  }
  return { frame: { width: side, height: side, data, t: frame.t, source: frame.source }, toOriginal };
}

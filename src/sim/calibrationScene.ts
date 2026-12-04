import { cameraBasis } from "./camera";
import { RIGS } from "./rigs";
import { projectToProjector, type ProjectorDef } from "../mapping/projector";
import { SQUARE, TABLE_Y } from "../world/coords";
import type { GrayFrame } from "../vision/types";

export type SimPattern =
  | { kind: "black" }
  | { kind: "white" }
  | { kind: "dot"; x: number; y: number }
  | { kind: "circle"; x: number; y: number; r: number }
  | { kind: "triangle"; x: number; y: number; size: number; angle?: number }
  | { kind: "square"; x: number; y: number; size: number };
export const SIM_PROJECTOR_SIZE = { w: 640, h: 480 };

function inTriangle(x: number, y: number, cx: number, cy: number, size: number, angle: number) {
  const a0 = angle - Math.PI / 2;
  const v = [0, 1, 2].map(k => ({ x: cx + size * Math.cos(a0 + k * 2 * Math.PI / 3), y: cy + size * Math.sin(a0 + k * 2 * Math.PI / 3) }));
  const c0 = (v[1].x - v[0].x) * (y - v[0].y) - (v[1].y - v[0].y) * (x - v[0].x);
  const c1 = (v[2].x - v[1].x) * (y - v[1].y) - (v[2].y - v[1].y) * (x - v[1].x);
  const c2 = (v[0].x - v[2].x) * (y - v[2].y) - (v[0].y - v[2].y) * (x - v[2].x);
  return (c0 >= 0 && c1 >= 0 && c2 >= 0) || (c0 <= 0 && c1 <= 0 && c2 <= 0);
}

/** A self-contained optical scene. Only show() and captured pixels cross the calibration boundary. */
export function createCalibrationScene() {
  const width = 480, height = 360, rig = RIGS.B;
  const projector: ProjectorDef = { id: "sim", pos: [0.12, 1.8, 0.35], target: [0, TABLE_Y, 0], fovY: 55, aspect: 4 / 3 };
  const camera = cameraBasis(rig, width, height);
  // Precompute the light arriving at each camera pixel; these values never leave the simulator.
  const base = new Uint8ClampedArray(width * height), px = new Float32Array(width * height), py = new Float32Array(width * height);
  px.fill(-1); py.fill(-1);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, dx = x - width / 2, dy = y - height / 2;
    const d = [0, 1, 2].map(k => camera.f[k] * camera.fl + camera.r[k] * dx - camera.u[k] * dy);
    const t = (TABLE_Y - rig.pos[1]) / d[1];
    if (t <= 0) { base[i] = 12; continue; }
    const wx = rig.pos[0] + d[0] * t, wz = rig.pos[2] + d[2] * t;
    const table = Math.abs(wx) < 0.65 && Math.abs(wz) < 0.45;
    const board = Math.abs(wx) < 4 * SQUARE && Math.abs(wz) < 4 * SQUARE;
    base[i] = board ? ((Math.floor((wx + 4 * SQUARE) / SQUARE) + Math.floor((wz + 4 * SQUARE) / SQUARE)) % 2 ? 65 : 105) : table ? 38 : 12;
    if (!table) continue;
    const q = projectToProjector(projector, [wx, TABLE_Y, wz]);
    if (q && Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1) { px[i] = (q.x + 1) * SIM_PROJECTOR_SIZE.w / 2; py[i] = (1 - q.y) * SIM_PROJECTOR_SIZE.h / 2; }
  }
  let pattern: SimPattern = { kind: "black" };
  return {
    show(command: SimPattern) { pattern = command; },
    async grab(): Promise<GrayFrame> {
      const data = new Uint8ClampedArray(base);
      for (let i = 0; i < data.length; i++) {
        if (px[i] < 0) continue;
        const lit = pattern.kind === "white"
          || (pattern.kind === "dot" && Math.hypot(px[i] - pattern.x, py[i] - pattern.y) < 12)
          || (pattern.kind === "circle" && Math.hypot(px[i] - pattern.x, py[i] - pattern.y) <= pattern.r)
          || (pattern.kind === "triangle" && inTriangle(px[i], py[i], pattern.x, pattern.y, pattern.size, pattern.angle ?? 0))
          || (pattern.kind === "square" && Math.abs(px[i]-pattern.x) <= pattern.size/2 && Math.abs(py[i]-pattern.y) <= pattern.size/2);
        if (lit) data[i] += 90;
      }
      return { width, height, data, t: Date.now(), source: "virtual calibration camera" };
    },
  };
}

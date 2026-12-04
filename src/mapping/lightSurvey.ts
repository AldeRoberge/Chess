import type { GrayFrame } from "../vision/types";
import type { CalibCmd } from "../ui/channel";

export interface LightReading { name: string; meanChange: number; changedPercent: number; clippedPercent: number }
/** Relative camera luminance response; it is not calibrated surface reflectance. */
export function measureLight(dark: GrayFrame, lit: GrayFrame, name: string): LightReading {
  if (dark.width !== lit.width || dark.height !== lit.height) throw new Error("Camera resolution changed during the light survey");
  let sum = 0, changed = 0, clipped = 0;
  for (let i = 0; i < lit.data.length; i++) { const d = Math.max(0, lit.data[i] - dark.data[i]); sum += d; if (d > 20) changed++; if (lit.data[i] >= 250) clipped++; }
  const n = lit.data.length || 1;
  return { name, meanChange: sum / n, changedPercent: 100 * changed / n, clippedPercent: 100 * clipped / n };
}
/** Capture one settled frame per commanded pattern, using pixels from the camera only. */
export async function runLightSurvey(io: { show(cmd: CalibCmd): void; grab(): Promise<GrayFrame> }, report: (reading: LightReading, index: number, total: number) => void): Promise<LightReading[]> {
  io.show({ kind: "black" }); const dark = await io.grab();
  const steps: { name: string; cmd: CalibCmd }[] = [
    { name: "Red squares", cmd: { kind: "pairs", color: "red" } },
    { name: "Green squares", cmd: { kind: "pairs", color: "green" } },
    { name: "Blue squares", cmd: { kind: "pairs", color: "blue" } },
    { name: "White field", cmd: { kind: "white" } },
    { name: "Black return", cmd: { kind: "black" } },
  ];
  const readings: LightReading[] = [];
  for (const [index, step] of steps.entries()) { io.show(step.cmd); const f = await io.grab(); const r = measureLight(dark, f, step.name); readings.push(r); report(r, index + 1, steps.length); }
  return readings;
}

import { describe, expect, it } from "vitest";
import { measureLight, runLightSurvey } from "./lightSurvey";
import type { GrayFrame } from "../vision/types";
const frame = (...values: number[]): GrayFrame => ({ width: values.length, height: 1, data: new Uint8ClampedArray(values), t: 1 });
describe("projector light survey", () => {
  it("reports relative camera response, changed pixels and clipping", () => {
    const reading = measureLight(frame(10, 20, 30, 40), frame(10, 50, 255, 45), "test");
    expect(reading.meanChange).toBe(65); expect(reading.changedPercent).toBe(50); expect(reading.clippedPercent).toBe(25);
    expect(() => measureLight(frame(1), frame(1, 2), "test")).toThrow("resolution changed");
  });
  it("captures black, paired RGB, white and a black return in order", async () => {
    const shown: string[] = [], reports: string[] = []; let state = "";
    const readings = await runLightSurvey({ show: cmd => { state = cmd.kind === "pairs" ? cmd.color : cmd.kind; shown.push(state); }, grab: async () => frame(state === "black" ? 10 : 100) }, r => reports.push(r.name));
    expect(shown).toEqual(["black", "red", "green", "blue", "white", "black"]);
    expect(reports).toEqual(["Red squares", "Green squares", "Blue squares", "White field", "Black return"]);
    expect(readings[0].meanChange).toBe(90); expect(readings[4].meanChange).toBe(0);
  });
});

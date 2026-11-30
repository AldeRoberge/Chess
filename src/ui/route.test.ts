import { describe, expect, it } from "vitest";
import { formatRoute, parseRoute } from "./route";

const steps = ["briefing", "cameras", "board"];
describe("routes", () => {
  it("round-trips pages and settings steps", () => {
    for (const h of ["#/table", "#/world", "#/log", "#/settings/board"]) expect(formatRoute(parseRoute(h, steps))).toBe(h);
  });
  it("falls back safely, and old setup links still open settings", () => {
    expect(parseRoute("", steps)).toEqual({ page: "table" });
    expect(parseRoute("#/nope", steps)).toEqual({ page: "table" });
    expect(parseRoute("#/settings/zzz", steps)).toEqual({ page: "settings", step: "briefing" });
    expect(parseRoute("#/SETTINGS/Cameras", steps)).toEqual({ page: "settings", step: "cameras" });
    expect(parseRoute("#/setup/board", steps)).toEqual({ page: "settings", step: "board" });
    expect(formatRoute(parseRoute("#/setup/board", steps))).toBe("#/settings/board");
  });
});

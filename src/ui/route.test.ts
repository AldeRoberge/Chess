import { describe, expect, it } from "vitest";
import { docTitle, formatRoute, parseRoute, routeTitle } from "./route";

const steps = ["briefing", "cameras", "board"];
describe("routes", () => {
  it("titles each page as App · Page, and the start page as the app name alone", () => {
    expect(routeTitle({ page: "table" })).toBe("Chess XP");
    expect(routeTitle({ page: "world" })).toBe("Chess XP · World");
    expect(routeTitle({ page: "perf" })).toBe("Chess XP · Performance");
    expect(routeTitle({ page: "settings", step: "board" })).toBe("Chess XP · Settings");
    expect(docTitle("Projector 1 Output")).toBe("Chess XP · Projector 1 Output");
  });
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

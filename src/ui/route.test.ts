import { describe, expect, it } from "vitest";
import { formatRoute, parseDialog, parseRoute } from "./route";
import { suggestNext } from "./nextSteps";
import { bindDialogUrl, dialogOpened } from "./dialogUrl";

const steps = ["briefing", "cameras", "board"];
describe("routes", () => {
  it("round-trips pages and setup steps", () => {
    for (const h of ["#/table", "#/world", "#/log", "#/setup/board"]) expect(formatRoute(parseRoute(h, steps))).toBe(h);
  });
  it("ignores the ?dialog query when reading the page", () => {
    expect(parseRoute("#/log?dialog=backups", steps)).toEqual({ page: "log" });
    expect(parseRoute("#/setup/cameras?dialog=ai", steps)).toEqual({ page: "setup", step: "cameras" });
  });
  it("reads the open popup from the hash, and only known names", () => {
    expect(parseDialog("#/table?dialog=backups")).toBe("backups");
    expect(parseDialog("#/table?dialog=workflow&x=1")).toBe("workflow");
    expect(parseDialog("#/table?dialog=ai")).toBe("ai");
    expect(parseDialog("#/table?dialog=nope")).toBeNull();
    expect(parseDialog("#/table")).toBeNull();
  });
  it("a popup reports its close once, and a replaced popup does not clear the newer one", () => {
    const written: (string | null)[] = [];
    bindDialogUrl((d) => written.push(d));
    const closeA = dialogOpened("backups");
    const closeB = dialogOpened("workflow"); // replaces A without closing it
    closeA(); // a late close of the replaced popup changes nothing
    closeB(); closeB(); // closing twice reports once
    expect(written).toEqual(["backups", "workflow", null]);
  });
  it("falls back safely", () => {
    expect(parseRoute("", steps)).toEqual({ page: "table" });
    expect(parseRoute("#/nope", steps)).toEqual({ page: "table" });
    expect(parseRoute("#/setup/zzz", steps)).toEqual({ page: "setup", step: "briefing" });
    expect(parseRoute("#/SETUP/Cameras", steps)).toEqual({ page: "setup", step: "cameras" });
  });
});
describe("suggestNext", () => {
  const base = { route: { page: "table" } as const, setupDone: true, soundOn: true, boardFidelity: 1, cameras: 1 };
  it("sends unfinished setups to the wizard first", () => {
    expect(suggestNext({ ...base, setupDone: false })[0].to).toEqual({ page: "setup", step: "briefing" });
  });
  it("suggests calibration when the board is poorly read", () => {
    expect(suggestNext({ ...base, boardFidelity: 0.3 })[0].id).toBe("calibrate");
  });
  it("never repeats, respects the cap, and skips sound once on", () => {
    const ids = suggestNext({ ...base, soundOn: false }, 4).map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length); expect(ids).toContain("sound");
    expect(suggestNext(base).map((x) => x.id)).not.toContain("sound");
    expect(suggestNext(base, 2)).toHaveLength(2);
  });
});

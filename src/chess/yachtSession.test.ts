import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClockEstimate } from "../clock/types";
import type { TrackResult } from "./tracker";
import { setYachtBaseUrl } from "./yachtClient";
import { observeTrackResult, outcomeOf } from "./yachtSession";

/** A clock estimate where each side has the given time left and certainty. */
const clockAt = (white: [number, number], black: [number, number]): ClockEstimate => {
  const side = ([ms, conf]: [number, number]) => ({ ms, sigmaMs: 0, conf, src: "read" as const });
  return {
    t: 0, white: side(white), black: side(black), running: null, flagged: null, lastRead: null,
    control: { baseMs: 300000, incMs: 0, delayMs: 0, mode: "none" },
  };
};
const tracked = (history: string[]) => ({ history, over: false }) as unknown as TrackResult;

describe("outcomeOf", () => {
  it("reports checkmate with the winner", () => {
    // Fool's mate: Black wins.
    expect(outcomeOf(["f3", "e5", "g4", "Qh4"])).toEqual({ result: "0-1", termination: "checkmate" });
  });

  it("reports an unfinished game as null", () => {
    expect(outcomeOf(["e4", "e5"])).toBeNull();
  });

  it("returns null for a history it cannot replay", () => {
    expect(outcomeOf(["e5"])).toBeNull();
  });
});

describe("observeTrackResult clocks", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setYachtBaseUrl(null);
  });

  it("sends each move with the clock of the side that made it, and keeps it through a takeback", async () => {
    setYachtBaseUrl("https://yacht.test");
    const bodies: { events: { kind?: string; event: { kind: string; move?: Record<string, unknown> } }[] }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response("{}", { status: 200 });
    }));
    // Start from nothing so an earlier test's session is dropped.
    await observeTrackResult(tracked([]), null, null);

    await observeTrackResult(tracked(["e4"]), null, clockAt([297000, 0.9], [300000, 0.5]));
    await observeTrackResult(tracked(["e4", "e5"]), null, clockAt([297000, 0.9], [295000, 0.4]));
    // A takeback removes ply 2; the replayed reply gets the clock of the moment it was made.
    await observeTrackResult(tracked(["e4"]), null, clockAt([296000, 0.9], [295000, 0.4]));
    await observeTrackResult(tracked(["e4", "c5"]), null, clockAt([296000, 0.9], [280000, 0.7]));

    const moves = bodies.flatMap((b) => b.events.filter((e) => e.event.kind === "move").map((e) => e.event.move!));
    expect(moves.map((m) => [m.ply, m.clockMs, m.clockConfidence])).toEqual([
      [1, 297000, 0.9],
      [2, 295000, 0.4],
      [2, 280000, 0.7],
    ]);
    expect(bodies.flatMap((b) => b.events.map((e) => e.event.kind))).toContain("takeback");
  });
});

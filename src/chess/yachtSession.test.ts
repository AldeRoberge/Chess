import { describe, expect, it } from "vitest";
import { outcomeOf } from "./yachtSession";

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

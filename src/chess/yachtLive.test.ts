import { describe, expect, it, vi } from "vitest";
import { createYachtLiveSync, type YachtLiveHeader } from "./yachtLive";

const header: YachtLiveHeader = {
  white: { username: "human", rating: null },
  black: { username: "bot", rating: 1500 },
  timeControl: { raw: "300+3", initialSec: 300, incrementSec: 3 },
  startedAt: "2026-01-01T10:00:00.000Z",
};

function fakeFetch(status = 200) {
  const bodies: { events: { seq: number; event: { kind: string } }[] }[] = [];
  const fn = vi.fn(async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return new Response("{}", { status });
  });
  return { fn: fn as unknown as typeof fetch, bodies, mock: fn };
}

describe("yacht live sync", () => {
  it("sends start then moves with sequential seqs and UCI", async () => {
    const f = fakeFetch();
    const sync = createYachtLiveSync({ baseUrl: "https://y", gameId: "chess-1", header, fetchImpl: f.fn });
    await sync.update(["e4", "e5"]);
    const events = f.bodies[0]!.events;
    expect(events.map(e => e.seq)).toEqual([1, 2, 3]);
    expect(events.map(e => e.event.kind)).toEqual(["start", "move", "move"]);
    const first = (events[1]!.event as unknown as { move: { uci: string; san: string; ply: number } }).move;
    expect(first).toMatchObject({ ply: 1, san: "e4", uci: "e2e4" });
    expect(sync.pending).toBe(0);
  });

  it("sends only the new moves on the next update", async () => {
    const f = fakeFetch();
    const sync = createYachtLiveSync({ baseUrl: "https://y", gameId: "chess-1", header, fetchImpl: f.fn });
    await sync.update(["e4"]);
    await sync.update(["e4", "e5", "Nf3"]);
    expect(f.bodies[1]!.events.map(e => e.seq)).toEqual([3, 4]);
  });

  it("sends a takeback when moves are removed", async () => {
    const f = fakeFetch();
    const sync = createYachtLiveSync({ baseUrl: "https://y", gameId: "chess-1", header, fetchImpl: f.fn });
    await sync.update(["e4", "e5"]);
    await sync.update(["e4", "d5"]);
    const kinds = f.bodies[1]!.events.map(e => e.event.kind);
    expect(kinds).toEqual(["takeback", "move"]);
  });

  it("keeps events queued when the network fails and resends them", async () => {
    let fail = true;
    const seen: number[][] = [];
    const flaky = vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { events: { seq: number }[] };
      seen.push(body.events.map(e => e.seq));
      if (fail) throw new Error("offline");
      return new Response("{}", { status: 200 });
    });
    const sync = createYachtLiveSync({ baseUrl: "https://y", gameId: "chess-1", header, fetchImpl: flaky as unknown as typeof fetch });
    await sync.update(["e4"]);
    expect(sync.pending).toBe(2);
    fail = false;
    await sync.update(["e4"]);
    expect(seen[1]).toEqual([1, 2]);
    expect(sync.pending).toBe(0);
  });

  it("sends each move's clock and confidence, and null for moves without one", async () => {
    const f = fakeFetch();
    const sync = createYachtLiveSync({ baseUrl: "https://y", gameId: "chess-1", header, fetchImpl: f.fn });
    await sync.update(["e4", "e5"], [{ ms: 297400.6, conf: 0.87 }, null]);
    const [, first, second] = f.bodies[0]!.events as unknown as { event: { move: Record<string, unknown> } }[];
    expect(first!.event.move).toMatchObject({ ply: 1, clockMs: 297401, clockConfidence: 0.87 });
    expect(second!.event.move).toMatchObject({ ply: 2, clockMs: null, clockConfidence: null });
  });

  it("finish sends the end event with the result", async () => {
    const f = fakeFetch();
    const sync = createYachtLiveSync({ baseUrl: "https://y", gameId: "chess-1", header, fetchImpl: f.fn });
    await sync.finish("1-0", "resignation");
    const kinds = f.bodies[0]!.events.map(e => e.event.kind);
    expect(kinds).toEqual(["start", "end"]);
  });
});

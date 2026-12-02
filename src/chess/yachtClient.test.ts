import { describe, expect, it, vi } from "vitest";
import { analyzeViaYacht, depthForMovetime, getYachtBaseUrl, normaliseBaseUrl, setYachtBaseUrl } from "./yachtClient";

const reply = {
  fen: "8/8/8/8/8/8/8/K6k w - - 0 1", engine: "Stockfish", turn: "w", terminal: null,
  score: { unit: "centipawns", white: 30, bound: "exact" }, depth: 14, best_move: { uci: "a1a2", san: "Ka2" },
  principal_variation: [], elapsed_ms: 12,
};

describe("yacht client", () => {
  it("posts the FEN and depth and returns the analysis", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(reply), { status: 200 }));
    const out = await analyzeViaYacht(reply.fen, { baseUrl: "https://yacht.example", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(out.score).toEqual(reply.score);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://yacht.example/api/engine/analyse");
    expect(JSON.parse(String(init.body))).toEqual({ fen: reply.fen, depth: 14 });
  });

  it("throws on HTTP errors and on malformed replies", async () => {
    const bad = vi.fn(async () => new Response("no", { status: 503 }));
    await expect(analyzeViaYacht(reply.fen, { baseUrl: "https://y", fetchImpl: bad as unknown as typeof fetch })).rejects.toThrow(/503/);
    const junk = vi.fn(async () => new Response(JSON.stringify({ nope: true }), { status: 200 }));
    await expect(analyzeViaYacht(reply.fen, { baseUrl: "https://y", fetchImpl: junk as unknown as typeof fetch })).rejects.toThrow(/unexpected/);
  });

  it("accepts https and loopback http only", () => {
    expect(normaliseBaseUrl("https://yacht.example/path")).toBe("https://yacht.example");
    expect(normaliseBaseUrl("http://localhost:3000")).toBe("http://localhost:3000");
    expect(() => normaliseBaseUrl("http://yacht.example")).toThrow(/https/);
  });

  it("stores the configured base URL and clears it on null", () => {
    setYachtBaseUrl("https://yacht.example/");
    expect(getYachtBaseUrl()).toBe("https://yacht.example");
    setYachtBaseUrl(null);
    expect(getYachtBaseUrl()).toBeNull();
  });

  it("maps movetime to a fixed depth", () => {
    expect(depthForMovetime(300)).toBe(10);
    expect(depthForMovetime(1000)).toBe(14);
    expect(depthForMovetime(4000)).toBe(18);
  });
});

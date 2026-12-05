import { Chess } from "chess.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as engine from "../chess/analysis";
import { Graph } from "../core/graph";
import { createRegistry } from "./index";

function workflow() {
  const registry = createRegistry();
  const position = new Chess();
  let over = false;
  registry.register({
    type: "test.position", title: "Position", category: "Game", inputs: [],
    outputs: [{ id: "game", type: "game" }],
    process: () => ({ game: { fen: position.fen(), status: "synced", over } }),
  });
  const graph = new Graph(registry);
  const tracker = graph.addNode("test.position");
  const node = graph.addNode("game.analysis");
  const wire = graph.connect({ node: tracker.id, port: "game" }, { node: node.id, port: "game" })!;
  return { graph, node, position, wire, finish: () => { over = true; }, result: () => graph.outputs.get(node.id)?.analysis };
}

afterEach(() => vi.restoreAllMocks());

describe("Stockfish Analysis node", () => {
  it("searches once per position, discards stale results and cancels on disconnect or removal", async () => {
    const searches: ((result: engine.PositionAnalysis) => void)[] = [];
    const analyze = vi.spyOn(engine, "analyzePosition").mockImplementation(() => new Promise(resolve => searches.push(resolve)));
    const { graph, node, position, wire, result } = workflow();
    graph.tick(0);
    graph.tick(70);
    expect(searches).toHaveLength(1);

    position.move("e4");
    graph.tick(140);
    expect(analyze.mock.calls[0][1]?.signal?.aborted).toBe(true);
    const reply: engine.PositionAnalysis = {
      fen: position.fen(), engine: "Stockfish", turn: "b", terminal: null, depth: 12,
      score: { unit: "centipawns", white: 25, bound: "exact" }, best_move: { san: "e5", uci: "e7e5" },
      principal_variation: [], elapsed_ms: 100,
    };
    searches[0]({ ...reply, fen: new Chess().fen() });
    await analyze.mock.results[0].value;
    graph.tick(210);
    expect(result()).toBeNull();
    searches[1](reply);
    await vi.waitFor(() => {
      graph.tick(280);
      expect(result()).toEqual(reply);
    });

    node.params.rerun = true;
    graph.tick(350);
    graph.tick(420);
    expect(searches).toHaveLength(3);
    graph.disconnect(wire.id);
    graph.tick(490);
    expect(result()).toBeNull();
    expect(analyze.mock.calls[2][1]?.signal?.aborted).toBe(true);
    graph.connect(wire.from, wire.to);
    graph.tick(560);
    graph.removeNode(node.id);
    expect(analyze.mock.calls[3][1]?.signal?.aborted).toBe(true);
  });

  it("reports a tracked checkmate without requesting an engine move", async () => {
    const analyze = vi.spyOn(engine, "analyzePosition");
    const { graph, position, finish, result } = workflow();
    for (const move of ["f3", "e5", "g4", "Qh4#"]) position.move(move);
    finish();
    graph.tick(0);
    await Promise.resolve();
    graph.tick(70);
    expect(result()).toMatchObject({ terminal: "Black won by checkmate", best_move: null });
    expect(analyze).not.toHaveBeenCalled();
  });
});

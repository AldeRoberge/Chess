import { Chess } from "chess.js";
import { analyzePosition, terminalPosition, type PositionAnalysis } from "../chess/analysis";
import type { TrackResult } from "../chess/tracker";
import type { NodeSpec } from "../core/types";
import { calibrationRuntime } from "../vision/calibration";
import { drawRows } from "./shared";

interface AnalysisState {
  key: string;
  pending: AbortController | null;
  result: PositionAnalysis | null;
  error: string;
}

async function analyze(game: TrackResult, movetime: number, signal: AbortSignal): Promise<PositionAnalysis> {
  if (!game.over) return analyzePosition(game.fen, { movetime_ms: movetime, signal });
  // The tracker knows the move history, which a FEN alone cannot encode.
  const position = new Chess(game.fen);
  return {
    fen: position.fen(), turn: position.turn(), engine: "rules",
    terminal: terminalPosition(position) ?? "Draw by threefold repetition",
    score: null, depth: null, best_move: null, principal_variation: [], elapsed_ms: 0,
  };
}

export const stockfishAnalysis: NodeSpec<AnalysisState> = {
  type: "game.analysis",
  title: "Stockfish Analysis",
  category: "Game",
  desc: "Connect the Move Tracker to evaluate each position and see the best move and suggested line.",
  inputs: [{ id: "game", type: "game" }],
  outputs: [{ id: "analysis", type: "analysis" }],
  params: [
    { id: "movetime", kind: "number", label: "Search time (ms)", min: 100, max: 5000, step: 100, value: 1000 },
    { id: "rerun", kind: "bool", label: "Analyze again", value: false, action: true },
  ],
  init: () => ({ key: "", pending: null, result: null, error: "" }),
  process({ game: input }, { state, params }) {
    const game = input as TrackResult | null | undefined;
    const ready = game?.fen && game.status !== "pending" && !calibrationRuntime.active;
    const movetime = Math.min(5000, Math.max(100, Math.round(Number(params.movetime) || 1000)));
    const key = ready ? `${game.fen}|${game.over}|${movetime}` : "";
    if (key === state.key && !params.rerun) return { analysis: state.result };
    params.rerun = false;

    state.pending?.abort();
    state.pending = null;
    state.key = key;
    state.result = null;
    state.error = "";
    if (key && game) {
      const controller = new AbortController();
      state.pending = controller;
      void analyze(game, movetime, controller.signal).then((result) => {
        if (controller.signal.aborted) return;
        state.pending = null;
        state.result = result;
      }, (error: unknown) => {
        if (controller.signal.aborted) return;
        state.pending = null;
        state.error = error instanceof Error ? error.message : String(error);
      });
    }
    return { analysis: null };
  },
  dispose(state) { state.pending?.abort(); },
  previewSize: [240, 68],
  preview(ctx, w, h, state) {
    const result = state.result;
    if (!result || result.terminal) {
      drawRows(ctx, 0, 0, w, h, [["Status", result?.terminal ?? (state.error ? "Analysis unavailable" : state.pending ? "Analyzing…" : "Waiting for a tracked position")]]);
      return;
    }
    const score = result.score;
    const bound = score?.bound === "lower" ? "≥ " : score?.bound === "upper" ? "≤ " : "";
    const evaluation = !score ? "—" : score.unit === "mate"
      ? `${bound}${score.white < 0 ? "Black" : "White"} mates in ${Math.abs(score.white)}`
      : `${bound}${score.white > 0 ? "+" : ""}${(score.white / 100).toFixed(2)}`;
    drawRows(ctx, 0, 0, w, h, [
      ["Eval (White)", evaluation], ["Best move", result.best_move?.san ?? "—"],
      ["Depth", String(result.depth ?? "—")], ["Line", result.principal_variation.map(({ san }) => san).join(" ") || "—"],
    ]);
  },
  hover(_point, _w, _h, state) {
    if (state.error) return { title: "Analysis unavailable", body: state.error };
    const line = state.result?.principal_variation.map(({ san }) => san).join(" ");
    return line ? { title: "Suggested line", body: line } : null;
  },
};

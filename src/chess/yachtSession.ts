import { Chess } from "chess.js";
import { getYachtBaseUrl, setYachtBaseUrl } from "./yachtClient";
import { createYachtLiveSync, type YachtLiveSync } from "./yachtLive";
import type { TrackResult } from "./tracker";

/**
 * Connects the Move Tracker to YACHT's live endpoint (ADR 0003). Each tracked game gets its own
 * id. Every tracker update diffs the move history into YACHT. When the game ends, a finish event
 * is sent with the result. Nothing runs unless a YACHT URL is configured via `VITE_YACHT_URL`.
 */

interface Session {
  sync: YachtLiveSync;
  finished: boolean;
}

let session: Session | null = null;
let urlChecked = false;

/** Reads `VITE_YACHT_URL` once. A bad URL is ignored, so a typo never stops tracking. */
function configuredUrl(): string | null {
  if (!urlChecked) {
    urlChecked = true;
    const raw = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_YACHT_URL;
    if (raw) {
      try { setYachtBaseUrl(raw); } catch { /* ignored: tracking must keep working */ }
    }
  }
  return getYachtBaseUrl();
}

/** A new game id: unique per tracked game, stable across updates of that game. */
function newGameId(): string {
  return `chess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** The result and termination of a finished game, from the tracked history. Null when unknown. */
export function outcomeOf(history: readonly string[]): { result: "1-0" | "0-1" | "1/2-1/2"; termination: string } | null {
  const game = new Chess();
  try {
    for (const san of history) game.move(san);
  } catch {
    return null;
  }
  if (game.isCheckmate()) return { result: game.turn() === "w" ? "0-1" : "1-0", termination: "checkmate" };
  if (game.isStalemate()) return { result: "1/2-1/2", termination: "stalemate" };
  if (game.isInsufficientMaterial()) return { result: "1/2-1/2", termination: "insufficient-material" };
  if (game.isThreefoldRepetition()) return { result: "1/2-1/2", termination: "repetition" };
  if (game.isDrawByFiftyMoves()) return { result: "1/2-1/2", termination: "fifty-move" };
  return null;
}

/**
 * Feeds one tracker result to YACHT. Errors are swallowed: analysis must never break tracking.
 * Returns a promise so tests can await the send; the app ignores it.
 */
export function observeTrackResult(res: TrackResult, botColor: "w" | "b" | null): Promise<void> {
  const url = configuredUrl();
  if (!url) return Promise.resolve();
  if (res.history.length === 0) {
    session = null;
    return Promise.resolve();
  }
  if (!session) {
    session = {
      sync: createYachtLiveSync({
        baseUrl: url,
        gameId: newGameId(),
        header: {
          white: { username: botColor === "w" ? "bot" : "human", rating: null },
          black: { username: botColor === "b" ? "bot" : "human", rating: null },
          timeControl: { raw: "untimed", initialSec: null, incrementSec: null },
          startedAt: new Date().toISOString(),
        },
      }),
      finished: false,
    };
  }
  const current = session;
  const update = current.sync.update(res.history).catch(() => undefined);
  if (!res.over || current.finished) return update;
  current.finished = true;
  const outcome = outcomeOf(res.history);
  if (!outcome) return update;
  return update.then(() => current.sync.finish(outcome.result, outcome.termination)).catch(() => undefined);
}

import { Chess } from "chess.js";
import { getYachtBaseUrl, setYachtBaseUrl } from "./yachtClient";
import { createYachtLiveSync, type MoveClock, type YachtLiveSync } from "./yachtLive";
import type { TrackResult } from "./tracker";
import type { ClockEstimate, Side } from "../clock/types";

/**
 * Connects the Move Tracker to YACHT's live endpoint (ADR 0003). Each tracked game gets its own
 * id. Every tracker update diffs the move history into YACHT. When the game ends, a finish event
 * is sent with the result. Nothing runs unless a YACHT URL is configured via `VITE_YACHT_URL`.
 */

/** One move as the session first saw it, with the clock of the side that made it. */
interface SeenMove {
  san: string;
  clock: MoveClock | null;
}

interface Session {
  sync: YachtLiveSync;
  finished: boolean;
  /** The moves in order. A move keeps its clock from the moment it was first seen. */
  moves: SeenMove[];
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

/** The clock of the side that made `ply`, as it stood right after the move. Null without a clock. */
export function moverClock(clock: ClockEstimate | null, ply: number): MoveClock | null {
  if (!clock) return null;
  const side: Side = ply % 2 === 1 ? "w" : "b";
  const c = side === "w" ? clock.white : clock.black;
  return { ms: c.ms, conf: c.conf };
}

/**
 * Brings the session's move list up to date with the history. Moves that were removed (a takeback)
 * are dropped. A move seen for the first time gets the mover's clock; when several moves arrive at
 * once, only the newest one has a clock, because the older ones were not seen at their time.
 * Returns the clock of each move in the history.
 */
function recordMoves(session: Session, history: readonly string[], clock: ClockEstimate | null): (MoveClock | null)[] {
  let keep = 0;
  while (keep < session.moves.length && keep < history.length && session.moves[keep]!.san === history[keep]) keep += 1;
  session.moves.length = keep;
  for (let i = keep; i < history.length; i += 1) {
    const newest = i === history.length - 1;
    session.moves.push({ san: history[i]!, clock: newest ? moverClock(clock, i + 1) : null });
  }
  return session.moves.map((m) => m.clock);
}

/**
 * Feeds one tracker result to YACHT. `clock` is the clock estimate at this tick, or null when the
 * game has no clock. Errors are swallowed: analysis must never break tracking.
 * Returns a promise so tests can await the send; the app ignores it.
 */
export function observeTrackResult(res: TrackResult, botColor: "w" | "b" | null, clock: ClockEstimate | null = null): Promise<void> {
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
      moves: [],
    };
  }
  const current = session;
  const update = current.sync.update(res.history, recordMoves(current, res.history, clock)).catch(() => undefined);
  if (!res.over || current.finished) return update;
  current.finished = true;
  const outcome = outcomeOf(res.history);
  if (!outcome) return update;
  return update.then(() => current.sync.finish(outcome.result, outcome.termination)).catch(() => undefined);
}

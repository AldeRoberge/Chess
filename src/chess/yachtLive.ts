import { Chess } from "chess.js";

/**
 * Streams one tracked game to YACHT's live ingestion endpoint (ADR 0002). Each call to `update`
 * diffs the move history against what YACHT has, and sends a `takeback` when moves were removed,
 * then `move` events in order. Events carry a per-game `seq`, so a retry cannot double-count.
 * Network failures never throw into the tracker: unsent events wait and go out on the next update.
 */

/** Header fields YACHT needs to create the game. Times are ISO 8601. */
export interface YachtLiveHeader {
  white: { username: string; rating: number | null };
  black: { username: string; rating: number | null };
  timeControl: { raw: string; initialSec: number | null; incrementSec: number | null };
  startedAt: string;
  initialFen?: string | null;
}

/** Options for one live game. `gameId` must be stable for the game (for example a UUID). */
export interface YachtLiveOptions {
  baseUrl: string;
  gameId: string;
  header: YachtLiveHeader;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

/** The clock of the side that made a move: time left in ms, and how sure the tracker is of it (0..1). */
export interface MoveClock {
  ms: number;
  conf: number;
}

/** Handle returned by `createYachtLiveSync`. */
export interface YachtLiveSync {
  /**
   * Diffs the given SAN history against what YACHT has and queues the difference. `clocks[i]` is the
   * clock after ply i+1 (null or missing when there is none). Only moves YACHT does not have yet use it.
   * Resolves when sent.
   */
  update(history: readonly string[], clocks?: readonly (MoveClock | null)[]): Promise<void>;
  /** Queues the end of the game and sends everything pending. */
  finish(result: "1-0" | "0-1" | "1/2-1/2", termination: string): Promise<void>;
  /** Events queued but not yet accepted by YACHT. */
  readonly pending: number;
}

interface Envelope {
  seq: number;
  at: string;
  event: Record<string, unknown>;
}

/** Creates a sync for one game. Nothing is sent until the first `update` or `finish`. */
export function createYachtLiveSync(opts: YachtLiveOptions): YachtLiveSync {
  const doFetch = opts.fetchImpl ?? fetch;
  const now = opts.now ?? (() => new Date());
  const url = `${opts.baseUrl}/api/live/games/${encodeURIComponent(opts.gameId)}/events`;
  let seq = 0;
  let started = false;
  let sent: string[] = [];
  let queue: Envelope[] = [];
  let chain: Promise<void> = Promise.resolve();

  const enqueue = (event: Record<string, unknown>) => {
    seq += 1;
    queue.push({ seq, at: now().toISOString(), event });
  };

  const startIfNeeded = () => {
    if (started) return;
    started = true;
    enqueue({ kind: "start", header: { id: opts.gameId, ...opts.header, timeClass: "unknown", rated: false, variant: "standard" } });
  };

  /** Sends the queue in one batch. On failure the events stay queued for the next attempt. */
  const flush = async (): Promise<void> => {
    if (queue.length === 0) return;
    const batch = queue;
    try {
      const response = await doFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events: batch }) });
      if (response.ok || response.status === 409) queue = queue.slice(batch.length);
    } catch {
      // Offline or refused: keep the events queued. The next update retries them.
    }
  };

  const serial = (task: () => Promise<void>) => {
    chain = chain.then(task, task);
    return chain;
  };

  return {
    update: (history, clocks = []) => serial(async () => {
      if (!started && history.length === 0) return;
      startIfNeeded();
      const keep = commonPrefix(sent, history);
      if (keep < sent.length) enqueue({ kind: "takeback", toPly: keep });
      const replay = new Chess(opts.header.initialFen ?? undefined);
      history.forEach((san, index) => {
        if (index < keep) { replay.move(san); return; }
        const move = replay.move(san);
        const clock = clocks[index] ?? null;
        enqueue({
          kind: "move",
          move: {
            ply: index + 1, san: move.san, uci: move.lan, fenAfter: replay.fen(),
            clockMs: clock ? Math.round(Math.max(0, clock.ms)) : null,
            clockConfidence: clock ? Math.min(1, Math.max(0, clock.conf)) : null,
            fidelity: 1, input: "board", timestamp: now().toISOString(),
          },
        });
      });
      sent = history.slice();
      await flush();
    }),
    finish: (result, termination) => serial(async () => {
      startIfNeeded();
      enqueue({ kind: "end", result, termination, endedAt: now().toISOString() });
      await flush();
    }),
    get pending() {
      return queue.length;
    },
  };
}

/** Length of the shared prefix of two SAN lists. */
function commonPrefix(a: readonly string[], b: readonly string[]): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  return i;
}

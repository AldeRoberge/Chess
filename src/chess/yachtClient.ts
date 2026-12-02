/**
 * Client for YACHT's engine analysis endpoint (`POST /api/engine/analyse`). When a YACHT base URL is
 * configured, `analyzePosition` uses this instead of the local Stockfish worker. The response has the
 * same shape as the local analysis, so callers do not change.
 */

/** The analysis shape returned by both the local worker and YACHT. Scores are White's perspective. */
export interface PositionAnalysis {
  fen: string;
  engine: "Stockfish" | "rules";
  turn: "w" | "b";
  terminal: string | null;
  score: { unit: "centipawns" | "mate"; white: number; bound: "exact" | "lower" | "upper" } | null;
  depth: number | null;
  best_move: { uci: string; san: string } | null;
  principal_variation: { uci: string; san: string }[];
  elapsed_ms: number;
}

let configuredBaseUrl: string | null = null;

/**
 * Sets the YACHT base URL (for example `http://localhost:3000`). Pass null to use the local worker.
 * Only https and loopback http are accepted, so analysis requests never travel in clear text.
 */
export function setYachtBaseUrl(url: string | null): void {
  configuredBaseUrl = url ? normaliseBaseUrl(url) : null;
}

/** The configured YACHT base URL, or null when analysis runs locally. */
export function getYachtBaseUrl(): string | null {
  return configuredBaseUrl;
}

/** Validates and normalises a base URL. Throws for non-https URLs that are not loopback. */
export function normaliseBaseUrl(url: string): string {
  const parsed = new URL(url);
  const loopback = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopback)) {
    throw new Error("YACHT URL must use https, or http on localhost.");
  }
  return parsed.origin;
}

/**
 * YACHT limits engine searches to a depth or node budget, not wall-clock time, so the local
 * movetime is mapped to a fixed depth. Depths are approximate.
 */
export function depthForMovetime(movetimeMs: number): number {
  if (movetimeMs <= 500) return 10;
  if (movetimeMs <= 1500) return 14;
  return 18;
}

/** Options for one YACHT analysis request. */
export interface YachtAnalysisOptions {
  baseUrl: string;
  depth?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** Asks YACHT to analyse one position. Throws on HTTP errors or a malformed reply. */
export async function analyzeViaYacht(fen: string, options: YachtAnalysisOptions): Promise<PositionAnalysis> {
  const doFetch = options.fetchImpl ?? fetch;
  const response = await doFetch(`${options.baseUrl}/api/engine/analyse`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ fen, depth: options.depth ?? 14 }),
    signal: options.signal,
  });
  if (!response.ok) throw new Error(`YACHT analysis failed (HTTP ${response.status}).`);
  const body: unknown = await response.json();
  if (!isPositionAnalysis(body)) throw new Error("YACHT returned an unexpected analysis reply.");
  return body;
}

/** Minimal structural check: enough to stop a malformed reply from reaching the UI. */
function isPositionAnalysis(value: unknown): value is PositionAnalysis {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.fen === "string" && (v.engine === "Stockfish" || v.engine === "rules") && Array.isArray(v.principal_variation);
}

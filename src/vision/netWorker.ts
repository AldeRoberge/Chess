/// <reference lib="webworker" />
import { BoardCache, BoardCnn, type BoardCnnJson } from "./boardCnn";
import weights from "./boardCnn.weights.json";
import { loadMaskedBoardCnn } from "./viewModel";

type ReadReq = { id: number; key: string; img: Float32Array; perspective?: true; centres?: Float32Array };
export type NetReq = ReadReq | { id: 0; key: string; forget: true };
export interface NetRes { id: number; probs: Float32Array; ran: boolean; ms: number; /** All 13 class probabilities per square (square-major) when the model reads piece types, else null. */ types: Float32Array | null }
export type WorkerReply = NetRes | { id: number; error: string };

/** Neural board reading off the main thread. Each reader keeps its own cache here, so a still board costs nothing. */
const caches = new Map<string, BoardCache>();
let net: BoardCnn | null = null;

/** One request in, one answer out (null for a forget). Exported so tests can drive it without a Worker. */
export function handle(req: NetReq): NetRes | null {
  if ("forget" in req) { caches.delete(req.key); return null; }
  net ??= new BoardCnn(weights as unknown as BoardCnnJson);
  let cache = caches.get(req.key);
  if (!cache) caches.set(req.key, (cache = new BoardCache(net)));
  const t0 = performance.now(), probs = cache.classify(req.img).slice();
  return { id: req.id, probs, ran: cache.ran, ms: performance.now() - t0, types: net.classes === 13 ? cache.types.slice() : null };
}

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  const ctx = self as unknown as { onmessage: ((e: MessageEvent<NetReq>) => void) | null; postMessage(m: WorkerReply, t: Transferable[]): void };
  const send = (r: NetRes) => ctx.postMessage(r, r.types ? [r.probs.buffer, r.types.buffer] : [r.probs.buffer]);
  ctx.onmessage = async ({ data }) => {
    try {
      if (!("forget" in data) && data.perspective) {
        const model = await loadMaskedBoardCnn();
        const types = model.classes === 13 ? new Float32Array(64 * 13) : null;
        const start = performance.now();
        const probs = model.classify(data.img, undefined, types ?? undefined, data.centres);
        send({ id: data.id, probs, types, ran: true, ms: performance.now() - start });
      } else {
        const result = handle(data);
        if (result) send(result);
      }
    } catch (error) {
      ctx.postMessage({ id: data.id, error: String(error) }, []);
    }
  };
}

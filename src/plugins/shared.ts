import { boardTheme } from "../ui/boardThemes";
import { pieceImage } from "../ui/pieceSets";
import { FRAME_H, FRAME_W, RIGS, rigCorners } from "../sim/rigs";
import type { BoardBelief, GrayFrame, Pt } from "../vision/types";

export const CAM_PRESETS: Record<string, Pt[]> = Object.fromEntries(Object.entries(RIGS).map(([k, r]) => [k, rigCorners(r)]));

export const parseCorners = (s: string): Pt[] | null => {
  const pts = s.split(";").map((p) => p.split(",").map(Number));
  return pts.length === 4 && pts.every((p) => p.length === 2 && p.every(Number.isFinite)) ? pts.map(([x, y]) => ({ x, y })) : null;
};
export const fmtCorners = (c: Pt[]) => c.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(";");

/**
 * Saved corners are in the 480×360 picture the reader samples.
 * A larger camera frame uses those same numbers, scaled up to its own pixels.
 * A frame that is not larger is left alone: its corners are already in its own pixels (tests, the old 480 path).
 */
export function frameScale(w: number, h: number): { sx: number; sy: number } {
  return w > FRAME_W && h > FRAME_H ? { sx: w / FRAME_W, sy: h / FRAME_H } : { sx: 1, sy: 1 };
}

/**
 * A block-averaged luminance sample of a frame (about 1200 blocks, each ~12×12 px at 480×360).
 * Averaging blocks first is what makes the probe usable on a real camera: single-pixel differences are
 * dominated by sensor noise, so a move looks smaller than a noisy still. A block mean shrinks that noise
 * about tenfold while a piece still changes a whole block. The block size scales with the picture, so a
 * 1280×960 grab gives the same grid.
 */
export function frameProbe(f: GrayFrame): number[] {
  const k = Math.max(1, Math.round(Math.sqrt(f.data.length / 1200))), out: number[] = [];
  for (let by = 0; by < f.height; by += k) {
    const yb = Math.min(f.height, by + k);
    for (let bx = 0; bx < f.width; bx += k) {
      const xb = Math.min(f.width, bx + k);
      let s = 0, n = 0;
      for (let y = by; y < yb; y++) { const row = y * f.width; for (let x = bx; x < xb; x++) { s += f.data[row + x]; n++; } }
      out.push(n ? s / n : 0);
    }
  }
  return out;
}
/** How much of the picture changed: the percentage of probe blocks that moved by more than a noise margin. */
export const PROBE_CHANGED_PCT = 0.5;
export function probeChange(prev: number[] | null, next: number[]): number {
  if (!prev) return 0; // the first frame has no history to restart
  if (prev.length !== next.length) return Infinity; // a new capture size: never mix the two
  let changed = 0;
  for (let i = 0; i < next.length; i++) if (Math.abs(next[i] - prev[i]) > 10) changed++;
  return (changed / next.length) * 100;
}

/** Plain grey copy of a frame, built once per frame object and shared by every preview that shows it (camera + reader previews, 15x/s). */
const frameCache = new WeakMap<GrayFrame, HTMLCanvasElement>();
let scratch: ImageData | null = null;
function frameCanvas(f: GrayFrame): HTMLCanvasElement {
  let c = frameCache.get(f);
  if (c) return c;
  if (!scratch || scratch.width !== f.width || scratch.height !== f.height) scratch = new ImageData(f.width, f.height);
  if (f.rgba && f.rgba.length === f.width * f.height * 4) scratch.data.set(f.rgba);
  else {
    const d = new Uint32Array(scratch.data.buffer); // one 32-bit write per pixel (little-endian ABGR)
    for (let i = 0; i < f.data.length; i++) { const v = f.data[i]; d[i] = 0xff000000 | (v << 16) | (v << 8) | v; } // R = G = B: neutral grey
  }
  c = document.createElement("canvas"); c.width = f.width; c.height = f.height;
  c.getContext("2d")!.putImageData(scratch, 0, 0);
  frameCache.set(f, c);
  return c;
}

/** Where a fw×fh image lands inside a w×h box: uniform scale `s`, centred (letterboxed), so it never stretches. */
interface FitRect { x: number; y: number; s: number }
export function fitRect(fw: number, fh: number, w: number, h: number): FitRect {
  const s = Math.min(w / fw, h / fh);
  return { x: (w - fw * s) / 2, y: (h - fh * s) / 2, s };
}

/** Draws the frame uniformly scaled and centred in the box; returns the placed rect so overlays can map onto it. */
export function drawFrame(ctx: CanvasRenderingContext2D, w: number, h: number, f: GrayFrame | null | undefined, off = "offline"): FitRect | null {
  ctx.fillStyle = "#07090d"; ctx.fillRect(0, 0, w, h);
  if (!f) { ctx.fillStyle = "#566"; ctx.font = "12px system-ui"; ctx.fillText(off, 8, h / 2); return null; }
  const r = fitRect(f.width, f.height, w, h);
  ctx.drawImage(frameCanvas(f), r.x, r.y, f.width * r.s, f.height * r.s);
  return r;
}

const GLYPH: Record<string, string> = { p: "♟", n: "♞", b: "♝", r: "♜", q: "♛", k: "♚" };
export function fenPieces(fen: string | undefined): (string | null)[] {
  const out: (string | null)[] = [];
  for (const ch of (fen ?? "").split(" ")[0]) { if (ch === "/") continue; if (ch >= "1" && ch <= "8") for (let k = 0; k < +ch; k++) out.push(null); else out.push(ch); }
  return out.length === 64 ? out : [];
}

const START_BOARD = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const START_PIECES = fenPieces(START_BOARD);
/** Red → amber → green for a 0..1 confidence. */
export const confColor = (c: number, a = 1) => `hsla(${Math.round(Math.max(0, Math.min(1, c)) * 125)},85%,55%,${a})`;

/**
 * Does the reading look like a game that has just begun (both back ranks and pawn rows full, right colours, middle empty)?
 * Used when no tracked position exists yet, so the pieces can be assumed to stand where they start.
 */
export function looksLikeStart(b: { occ?: ArrayLike<number> | null; white?: ArrayLike<number> | null } | null | undefined, loose = false): boolean {
  if (!b?.occ || !b.white) return false;
  let ok = 0;
  for (let i = 0; i < 64; i++) {
    const pc = START_PIECES[i], seen = b.occ[i] > 0.5;
    if (!pc) ok += seen ? 0 : 1;
    else if (seen) {
      const w = b.white[i];
      // Loose mode: a piece whose colour the camera cannot decide yet still belongs on its start square.
      // The tracker treats such a square as either colour until a move settles it.
      if (loose && w > 0.35 && w < 0.65) ok++;
      else if ((w > 0.5) === (pc === pc.toUpperCase())) ok++;
    }
  }
  return ok >= 56; // at most 8 of 64 squares disagree
}

/**
 * The start position seen either way round. A camera whose corners are marked 180° round can present
 * it with white on top; accept that reading too, so auto-learn settles instead of re-calibrating for
 * ever. `loose` also accepts pieces whose colour is still undecided.
 */
export function looksLikeStartEither(b: { occ?: ArrayLike<number> | null; white?: ArrayLike<number> | null } | null | undefined, loose = false): boolean {
  if (!b?.occ || !b.white) return false;
  if (looksLikeStart(b, loose)) return true;
  const occ = Array.from(b.occ).reverse(), white = Array.from(b.white).reverse();
  return looksLikeStart({ occ, white }, loose);
}

/** Per-square read-out used by drawBoard (exported so tests and tooltips can share the numbers). */
interface SquareRead { piece: string | null; seen: boolean; score: number; prior: boolean }
export function readSquares(b: { occ: ArrayLike<number>; white: ArrayLike<number>; conf?: ArrayLike<number> } | null | undefined, fen?: string, live = false, presence = false): { reads: SquareRead[]; start: boolean } {
  let pcs = presence ? [] : fenPieces(fen);
  const fenBoard = (fen ?? "").split(" ")[0];
  // A just-started game: the tracked position is still the start position, or nothing is tracked yet and the cameras see one.
  // A stale start FEN does not keep the assumption once the cameras have left that position, and an empty board with no reading is not assumed.
  const start = !presence && ((fenBoard === START_BOARD && (!b || looksLikeStart(b))) || (pcs.length === 0 && looksLikeStart(b)));
  if (!pcs.length && start) pcs = START_PIECES;
  const reads: SquareRead[] = [];
  for (let i = 0; i < 64; i++) {
    let piece = pcs[i] ?? null;
    if (!b) { reads.push({ piece, seen: !!piece, score: 1, prior: false }); continue; }
    const conf = b.conf?.[i] ?? 1, occ = b.occ[i], seen = occ > 0.5;
    // The camera view follows the pieces. A pawn that has stepped off its home square is gone from
    // that square, even while the recorded game is still the start position.
    if (live && piece && !seen) piece = null;
    const white = b.white[i];
    // how likely is it that the square really holds what we show (this piece, this colour, or nothing)?
    let agree = piece ? occ : 1 - occ;
    if (piece && seen) agree = Math.min(agree, piece === piece.toUpperCase() ? white : 1 - white);
    if (!piece && seen) agree = Math.min(occ, 0.5 + Math.abs(white - 0.5)); // `agree` began as P(empty), which is the opposite of what a seen piece needs // unidentified piece: only occupancy/colour certainty
    // `conf` is a margin (|2p-1|, so 70% sure of "empty" is only 0.4). For an empty square that reads as empty, P(empty) is the honest number;
    // the margin would paint a square that is probably just empty as doubtful.
    let score = !piece && !seen ? Math.max(agree, 0) : Math.min(conf, Math.max(agree, 0));
    // the start position is a strong prior: a square that agrees with it needs far less evidence.
    // A square we just cleared (the piece has left) does not get that boost.
    const prior = start && agree > 0.5 && piece === (pcs[i] ?? null);
    if (prior) score = piece ? 1 - (1 - score) * 0.3 : 1; // an empty middle square of the start position that reads empty is simply empty: never tinted
    reads.push({ piece, seen, score: Math.max(0, Math.min(1, score)), prior });
  }
  return { reads, start };
}

interface SqAnim { score: number; piece: string | null; white: boolean; pa: number; ga: number; da: number; fa: number }
const anims = new WeakMap<CanvasRenderingContext2D, { t: number; sq: SqAnim[] }>();
const smoothstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Opacity for a guess of this confidence: below ~10% it is nearly invisible, above ~65% it is solid. */
const lowConfAlpha = (score: number) => 0.06 + 0.94 * smoothstep(0.1, 0.65, score);

/**
 * Board preview: themed squares; on each, the piece (from `fen`, or the start position when a game has just begun) with a
 * confidence ring around it and the square's 0..100 confidence in the corner. Pieces seen but not identified show as "?".
 * Pieces expected but not seen are ghosted with a dashed red ring.
 */
export function drawBoard(ctx: CanvasRenderingContext2D, w: number, h: number, b: { occ: ArrayLike<number>; white: ArrayLike<number>; conf?: ArrayLike<number> } | null | undefined, opts: { diff?: number[]; lifted?: string; fen?: string; live?: boolean; presence?: boolean } = {}) {
  const th = boardTheme();
  ctx.fillStyle = th.surround; ctx.fillRect(0, 0, w, h);
  const s = Math.min(w, h) / 8;
  const ox = (w - s * 8) / 2;
  const { reads, start } = readSquares(b, opts.fen, opts.live, opts.presence);
  const labels = !!b && s >= 20;
  // per-square animation state lives with the canvas: everything eases toward its target instead of popping
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  let st = anims.get(ctx); const fresh = !st;
  if (!st) { st = { t: now, sq: Array.from({ length: 64 }, () => ({ score: 1, piece: null, white: false, pa: 0, ga: 0, da: 0, fa: 0 })) }; anims.set(ctx, st); }
  const k = fresh ? 1 : 1 - Math.exp(-Math.min(0.25, Math.max(0, (now - st.t) / 1000)) / 0.14); st.t = now;
  const ease = (v: number, to: number) => v + (to - v) * k;
  for (let i = 0; i < 64; i++) {
    const x = ox + (i % 8) * s, y = Math.floor(i / 8) * s, cx = x + s / 2, cy = y + s / 2;
    ctx.fillStyle = ((i % 8) + Math.floor(i / 8)) % 2 ? th.dark : th.light;
    ctx.fillRect(x, y, s, s);
    const r = reads[i], pc = r.piece, an = st.sq[i];
    const shown = !!pc && (r.seen || !b), ghost = !!pc && !shown, disc = !pc && r.seen;
    if (pc) an.piece = pc;
    if (disc && b) an.white = b.white[i] > 0.5;
    an.score = ease(an.score, r.score);
    an.fa = ease(an.fa, 0);
    an.pa = ease(an.pa, shown ? 1 : 0); an.ga = ease(an.ga, ghost ? 1 : 0); an.da = ease(an.da, disc ? 1 : 0);
    if (!pc && an.pa < 0.02 && an.ga < 0.02) an.piece = null;
    const vis = b ? lowConfAlpha(an.score) : 1; // a very doubtful guess fades almost away
    if (b) { ctx.fillStyle = confColor(an.score, 0.1 + 0.18 * (1 - an.score)); ctx.fillRect(x, y, s, s); } // low-confidence squares glow red
    const pcs = an.piece;
    if (pcs && (an.pa > 0.01 || an.ga > 0.01)) {
      const white = pcs === pcs.toUpperCase(), ps = s * 0.78;
      ctx.globalAlpha = Math.min(1, an.pa * (0.35 + 0.65 * an.score) * vis + an.ga * 0.22 * Math.max(vis, 0.4));
      const img = pieceImage((white ? "w" : "b") + pcs.toLowerCase());
      if (img) ctx.drawImage(img, cx - ps / 2, cy - ps / 2, ps, ps);
      else {
        ctx.font = `${s * 0.7}px "Segoe UI Symbol", serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = white ? "#fdfdfd" : "#262421"; ctx.strokeStyle = white ? "#3b3a37" : "#0d0d0d"; ctx.lineWidth = white ? 1.4 : 0.8;
        const g = GLYPH[pcs.toLowerCase()]; ctx.strokeText(g, cx, cy + s * 0.04); ctx.fillText(g, cx, cy + s * 0.04);
      }
      ctx.globalAlpha = 1;
    }
    if (an.fa > 0.02 && b) { // faint ghost: unsure there is anything here, so only a hint of a disc, no ring, no "?"
      ctx.globalAlpha = Math.min(0.4, an.fa * 0.8);
      ctx.fillStyle = an.white ? "#fdfdfd" : "#262421"; ctx.strokeStyle = an.white ? "#3b3a37" : "#0d0d0d";
      ctx.beginPath(); ctx.arc(cx, cy, s * 0.26, 0, 7); ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (an.da > 0.01 && b) {
      ctx.globalAlpha = an.da * (0.35 + 0.65 * an.score) * vis;
      ctx.fillStyle = an.white ? "#fdfdfd" : "#262421"; ctx.strokeStyle = an.white ? "#3b3a37" : "#0d0d0d";
      ctx.beginPath(); ctx.arc(cx, cy, s * 0.26, 0, 7); ctx.fill(); ctx.stroke();
      if (s >= 14 && !opts.presence) { ctx.fillStyle = an.white ? "#262421" : "#fdfdfd"; ctx.font = `600 ${s * 0.3}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("?", cx, cy + s * 0.02); }
      ctx.globalAlpha = 1;
    }
    // confidence ring: a dim full circle, with a coloured arc sweeping clockwise from the top in proportion to the score
    const ringA = Math.max(an.pa, an.ga, an.da);
    if (b && ringA > 0.01) {
      const rad = s * 0.43; ctx.lineWidth = Math.max(1.5, s * 0.07); ctx.lineCap = "round";
      ctx.globalAlpha = ringA * Math.max(vis, 0.15);
      ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
      if (an.ga > 0.01) { ctx.globalAlpha = an.ga; ctx.setLineDash([s * 0.12, s * 0.1]); ctx.strokeStyle = "rgba(255,90,110,.9)"; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
      if (an.pa > 0.01 || an.da > 0.01) { ctx.globalAlpha = Math.max(an.pa, an.da) * Math.max(vis, 0.15); ctx.strokeStyle = confColor(an.score); ctx.beginPath(); ctx.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, an.score)); ctx.stroke(); }
      ctx.globalAlpha = 1; ctx.lineCap = "butt";
    }
    if (labels) { // the number itself, 0..100, in the corner (empty squares dimmer)
      const empty = ringA < 0.5, txt = String(Math.round(an.score * 100));
      ctx.font = `600 ${Math.max(8, s * 0.2)}px "IBM Plex Mono",ui-monospace,monospace`; ctx.textAlign = "right"; ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillText(txt, x + s - 2 + 1, y + s - 3 + 1);
      ctx.globalAlpha = empty ? 0.6 : 1; ctx.fillStyle = confColor(an.score); ctx.fillText(txt, x + s - 2, y + s - 3); ctx.globalAlpha = 1;
    } else if (b && ringA < 0.5 && an.score < 0.5) { ctx.fillStyle = "rgba(255,170,60,.45)"; ctx.fillRect(x + s * 0.35, y + s * 0.35, s * 0.3, s * 0.3); }
  }
  ctx.strokeStyle = "#ff5a6e"; ctx.lineWidth = 2;
  for (const i of opts.diff ?? []) ctx.strokeRect(ox + (i % 8) * s + 1, Math.floor(i / 8) * s + 1, s - 2, s - 2);
  if (b && start) { ctx.font = `600 ${Math.max(9, s * 0.24)}px system-ui,sans-serif`; ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(ox, 0, Math.min(s * 4.2, w), Math.max(11, s * 0.34)); ctx.fillStyle = "#9be7c4"; ctx.fillText("start position assumed", ox + 3, 1); }
  ctx.lineWidth = 1;
}

/** What one camera's reader says about a square: nothing, a white piece or a black piece, and how sure it is of that. */
interface TileRead { piece: string | null; occupied: boolean; white: boolean; conf: number }
/**
 * The raw reading of one camera (no start-position boost, no fusion): occupancy and colour per square.
 * The reader cannot tell piece types apart, so the type comes from the tracked game (or the start position) and only when its colour agrees.
 */
export function readerTiles(o: { occ: ArrayLike<number>; white: ArrayLike<number> }, fen?: string, presence = false): TileRead[] {
  const known = presence ? [] : fenPieces(fen), tracked = presence ? [] : known.length ? known : looksLikeStart(o) ? START_PIECES : [];
  return Array.from({ length: 64 }, (_, i) => {
    const occ = o.occ[i], w = o.white[i], occupied = occ > 0.5, white = w > 0.5;
    const t = tracked[i] ?? null, piece = occupied && t && (t === t.toUpperCase()) === white ? t : null;
    return { piece, occupied, white, conf: occupied ? Math.min(occ, white ? w : 1 - w) : 1 - occ };
  });
}

/** Board of tiles for one camera's reading: the piece it thinks is on each square (or none) and its confidence in %. */
export function drawReaderBoard(ctx: CanvasRenderingContext2D, w: number, h: number, o: { occ: ArrayLike<number>; white: ArrayLike<number> } | null | undefined, fen?: string, presence = false) {
  const th = boardTheme();
  ctx.fillStyle = th.surround; ctx.fillRect(0, 0, w, h);
  const s = Math.min(w, h) / 8, ox = (w - s * 8) / 2, oy = (h - s * 8) / 2;
  const tiles = o ? readerTiles(o, fen, presence) : null;
  for (let i = 0; i < 64; i++) {
    const x = ox + (i % 8) * s, y = oy + Math.floor(i / 8) * s, cx = x + s / 2, cy = y + s * 0.44;
    ctx.fillStyle = ((i % 8) + Math.floor(i / 8)) % 2 ? th.dark : th.light; ctx.fillRect(x, y, s, s);
    const t = tiles?.[i];
    if (!t) continue;
    if (t.occupied) {
      const ps = s * 0.66;
      const img = t.piece ? pieceImage((t.white ? "w" : "b") + t.piece.toLowerCase()) : null;
      ctx.globalAlpha = 0.35 + 0.65 * t.conf;
      if (img) ctx.drawImage(img, cx - ps / 2, cy - ps / 2, ps, ps);
      else {
        ctx.fillStyle = t.white ? "#fdfdfd" : "#262421"; ctx.strokeStyle = t.white ? "#3b3a37" : "#0d0d0d"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(cx, cy, s * 0.22, 0, 7); ctx.fill(); ctx.stroke();
        if (!presence) { ctx.fillStyle = t.white ? "#262421" : "#fdfdfd"; ctx.font = `600 ${s * 0.3}px system-ui,sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("?", cx, cy + s * 0.02); }
      }
      ctx.globalAlpha = 1;
    }
    const txt = String(Math.round(t.conf * 100)) + "%";
    ctx.font = `600 ${Math.max(6, s * 0.22)}px "IBM Plex Mono",ui-monospace,monospace`; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillText(txt, cx + 0.7, y + s - 1.3 + 0.7);
    ctx.fillStyle = confColor(t.conf); ctx.fillText(txt, cx, y + s - 1.3);
  }
  if (!o) { ctx.fillStyle = "#566"; ctx.font = "12px system-ui"; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText("no reading yet", 8, h / 2); }
}

export type { BoardBelief };

export type DetailRow = [label: string, value: string, color?: string];
/** Compact one-line text for any value (used by the detail panels). */
export function brief(v: unknown, max = 120): string {
  if (v == null) return "—";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (ArrayBuffer.isView(v)) return `${(v as any).constructor.name}[${(v as any).length}]`;
  if (Array.isArray(v)) return v.length ? `[${v.length}] ${brief(v[v.length - 1], max)}` : "[0]";
  try { const s = JSON.stringify(v, (_k, x) => (ArrayBuffer.isView(x) ? `${(x as any).constructor.name}[${(x as any).length}]` : x)); return s.length > max ? s.slice(0, max) + "…" : s; } catch { return String(v); }
}
export const objRows = (o: Record<string, unknown> | null | undefined): DetailRow[] => Object.entries(o ?? {}).map(([k, v]) => [k, brief(v)]);

/** Label / value rows filling a rectangle; rows that do not fit are dropped, long values are cut. */
export function drawRows(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rows: DetailRow[]) {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.font = `500 12px "Chakra Petch",system-ui,sans-serif`; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  const lh = 15, fit = Math.max(0, Math.floor((h - 6) / lh)), lab = Math.min(110, w * 0.38);
  rows.slice(0, fit).forEach(([l, v, c], i) => {
    const yy = y + 4 + 11 + i * lh;
    ctx.fillStyle = "#6f7f9f"; ctx.fillText(l, x + 6, yy);
    ctx.fillStyle = c ?? "#d5def2";
    let t = v; while (t.length > 1 && ctx.measureText(t).width > w - lab - 12) t = t.slice(0, -2);
    ctx.fillText(t === v ? t : t + "…", x + 6 + lab, yy);
  });
  ctx.restore();
}

/**
 * Preview that grows into more information instead of just zooming: at about its default size the visual fills the
 * canvas; once the node is expanded the visual keeps a sensible size and the extra space lists live details.
 */
export function detailLayout(w: number, h: number, base: [number, number]): { vw: number; vh: number; side: boolean } | null {
  const [bw, bh] = base, aspect = bw / bh;
  if (Math.min(w / bw, h / bh) <= 1.5) return null;
  const side = w / h >= aspect * 1.3;
  const vw = side ? Math.min(w - 170, h * aspect) : w, vh = side ? h : Math.min(h - 90, w / aspect);
  return vw < 80 || vh < 60 ? null : { vw, vh, side };
}

export function withDetail(ctx: CanvasRenderingContext2D, w: number, h: number, base: [number, number], paint: (w: number, h: number) => void, rows: () => DetailRow[]) {
  const L = detailLayout(w, h, base);
  if (!L) return paint(w, h);
  const { vw, vh, side } = L;
  ctx.fillStyle = "#07090d"; ctx.fillRect(0, 0, w, h);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, vw, vh); ctx.clip(); paint(vw, vh); ctx.restore();
  if (side) drawRows(ctx, vw, 0, w - vw, h, rows()); else drawRows(ctx, 0, vh, w, h - vh, rows());
}

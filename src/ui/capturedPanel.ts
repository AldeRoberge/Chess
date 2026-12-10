import { pieceColors, pieceImage, pieceSet, pieceSrc } from "./pieceSets";

type Side = "w" | "b";
const NAMES: Record<string, string> = { q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
const ORDER = Object.keys(NAMES);
const sideName = (s: Side) => (s === "w" ? "White" : "Black");

/** Piece types each side has taken, strongest first. Read from the moves, not the board, so a promoted pawn never counts as taken. */
export function capturesBySide(moves: readonly { color: Side; captured?: string }[]): Record<Side, string[]> {
  const out: Record<Side, string[]> = { w: [], b: [] };
  for (const m of moves) if (m.captured) out[m.color].push(m.captured);
  for (const list of [out.w, out.b]) list.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return out;
}

/** The pieces each side has captured, one row per side, in the same order as the players around the board. */
export class CapturedPanel {
  root = document.createElement("section");
  private taken: Record<Side, string[]> = { w: [], b: [] };
  private top: Side = "b";
  private key = "";

  constructor() {
    this.root.className = "cc-captured"; this.root.setAttribute("aria-label", "Captured pieces");
    this.paint();
  }

  set(taken: Record<Side, string[]>, top: Side) { this.taken = taken; this.top = top; this.paint(); }

  /** Cheap enough for every frame: rebuilds only when the captures, the piece style or a still-loading image changed. */
  paint() {
    const sides: Side[] = this.top === "w" ? ["w", "b"] : ["b", "w"];
    const lists = sides.map((side) => ({ side, codes: this.taken[side].map((t) => (side === "w" ? "b" : "w") + t) }));
    const { white, black } = pieceColors();
    const key = [pieceSet().id, white, black, ...lists.map((l) => l.side + l.codes.map((c) => c + (pieceImage(c) ? "+" : "")).join())].join("|");
    if (key === this.key) return;
    this.key = key;
    this.root.replaceChildren(...lists.map(({ side, codes }) => this.row(side, codes)));
  }

  private row(side: Side, codes: string[]) {
    const row = document.createElement("div"), name = document.createElement("span"), grid = document.createElement("div");
    row.className = "cc-captured-row"; row.dataset.side = side;
    name.textContent = `${sideName(side)} took`;
    grid.className = "cc-captured-grid";
    if (codes.length) {
      const counts = ORDER.map((t) => ({ t, n: codes.filter((c) => c[1] === t).length })).filter((x) => x.n);
      grid.setAttribute("role", "img");
      grid.setAttribute("aria-label", `${sideName(side)} captured ${counts.map(({ t, n }) => `${n} ${NAMES[t]}${n > 1 ? "s" : ""}`).join(", ")}`);
      grid.append(...codes.map((code) => { const img = document.createElement("img"); img.alt = ""; img.draggable = false; img.dataset.piece = code; img.src = pieceSrc(code); return img; }));
    } else grid.textContent = "Nothing yet";
    row.append(name, grid);
    return row;
  }
}

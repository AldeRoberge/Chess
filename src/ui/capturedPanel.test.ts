import { Chess } from "chess.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bus } from "../core/bus";
import { virtualTable } from "../sim/virtualTable";
import { capturesBySide } from "./capturedPanel";
import { TablePanel } from "./panels";
import { setPieceSet } from "./pieceSets";
import { resetViewSettings, setDisplay } from "./viewSettings";

const played = (...moves: string[]) => { const g = new Chess(); for (const m of moves) g.move(m); return capturesBySide(g.history({ verbose: true })); };

describe("capturesBySide", () => {
  it("credits the side that captured, strongest piece first", () => {
    expect(played("e4", "d5", "exd5", "Qxd5", "Nc3", "Qe5+", "Be2", "Qxc3", "bxc3")).toEqual({ w: ["q", "p"], b: ["n", "p"] });
  });
  it("counts an en passant capture, and not the pawn a promotion uses up", () => {
    expect(played("e4", "a6", "e5", "d5", "exd6")).toEqual({ w: ["p"], b: [] });
    expect(played("a4", "b5", "axb5", "a6", "bxa6", "Nc6", "a7", "Rb8", "a8=Q")).toEqual({ w: ["p", "p"], b: [] });
  });
});

describe("captured pieces in the Game tab", () => {
  let now = 0, p: TablePanel;
  const frame = () => p.frame((now += 1000));
  const pieces = (side: "w" | "b") => [...p.root.querySelectorAll<HTMLElement>(`[data-side="${side}"] img`)].map((i) => i.dataset.piece);
  const play = (...moves: string[]) => { for (const m of moves) virtualTable.game.move(m); frame(); };
  beforeEach(() => { localStorage.clear(); resetViewSettings(); setPieceSet("chessnut"); virtualTable.reset(); Object.assign(bus, { game: null, director: null, board: null, botColor: null, clock: null }); p = new TablePanel(); frame(); });
  afterEach(() => { resetViewSettings(); setPieceSet("chessnut"); virtualTable.reset(); });

  it("follows captures, takebacks and a new game", () => {
    expect([pieces("w"), pieces("b")]).toEqual([[], []]);
    play("e4", "d5", "exd5"); expect([pieces("w"), pieces("b")]).toEqual([["bp"], []]);
    play("Qxd5"); expect([pieces("w"), pieces("b")]).toEqual([["bp"], ["wp"]]);
    virtualTable.game.undo(); frame(); expect(pieces("b")).toEqual([]);
    virtualTable.reset(); frame(); expect(pieces("w")).toEqual([]);
  });
  it("shows the captures of the move being looked at", () => {
    play("e4", "d5", "exd5", "Qxd5");
    p.root.querySelector<HTMLElement>('[aria-label^="Move 2, White"]')!.click();
    expect([pieces("w"), pieces("b")]).toEqual([["bp"], []]);
    p.root.querySelector<HTMLElement>('[aria-label="Follow the live game"]')!.click();
    expect(pieces("b")).toEqual(["wp"]);
  });
  it("lists the sides in board order and uses the chosen piece set", () => {
    const order = () => [...p.root.querySelectorAll<HTMLElement>("[data-side]")].map((r) => r.dataset.side);
    play("e4", "d5", "exd5"); expect(order()).toEqual(["b", "w"]);
    setDisplay({ flip: true }); frame(); expect(order()).toEqual(["w", "b"]);
    setPieceSet("fantasy"); frame();
    expect(p.root.querySelector('[data-side="w"] img')!.getAttribute("src")).toMatch(/pieces\/fantasy\/bp\.svg$/);
  });
});

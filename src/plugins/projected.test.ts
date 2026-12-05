import { beforeEach, describe, expect, it, vi } from "vitest";
import { Graph } from "../core/graph";
import { bus } from "../core/bus";
import { createRegistry } from ".";
import { node } from "../test/helpers";
import { virtualTable } from "../sim/virtualTable";
import { cameraMatrix, project } from "../vision/triangulate";
import { TABLE_Y, boardToWorld } from "../world/coords";
import { drawPieceOverlay } from "../world/pieceOverlay";
import { drawTableOverlay, PROJECTED_OVERLAY_MARGIN } from "../world/overlay";
import { Chess } from "chess.js";
import { PositionTracker } from "../chess/tracker";
import { triangulateHand } from "./projected";
import { WORKFLOWS } from "../workflows";

beforeEach(() => { bus.pieceView = null; bus.playersView = null; bus.pieceHighlight = null; bus.game = null; bus.events.length = 0; virtualTable.reset(); virtualTable.piecesVisible = true; });

describe("projection.elo", () => {
  it("draws the live bot strength and clears it for human play", () => {
    const elo = node("projection.elo");
    elo.run({ director: { mode: "engine", phase: "game", elo: 1550 } });
    expect(bus.projectorElo).toBe(1550);
    const ctx = document.createElement("canvas").getContext("2d")!;
    const text = vi.spyOn(ctx, "fillText");
    drawTableOverlay(ctx, 48, 3, { game: null, director: null, hint: null, elo: bus.projectorElo }, 0);
    expect(text.mock.calls.some(([label]) => label.includes("1550 Elo"))).toBe(true);
    elo.run({ director: { mode: "human", phase: "game", elo: 1550 } });
    expect(bus.projectorElo).toBeNull();
  });
});

describe("projection.trackerPreview", () => {
  it("projects the wired position beyond the h-file and clears it when disconnected or removed", () => {
    const preview = node("projection.trackerPreview");
    const game = { ...new PositionTracker().snapshot(), status: "illegal", diff: [36], fidelity: 0.8 };
    preview.run({ game });
    expect(bus.trackerPreview).toMatchObject({ fen: game.fen, diff: [36], status: "illegal" });

    const ctx = document.createElement("canvas").getContext("2d")!;
    const translate = vi.spyOn(ctx, "translate");
    const scale = vi.spyOn(ctx, "scale");
    const text = vi.spyOn(ctx, "fillText");
    drawTableOverlay(ctx, 48, PROJECTED_OVERLAY_MARGIN, { game: null, director: null, hint: null, trackerPreview: bus.trackerPreview }, 0);
    expect(translate.mock.calls[1][0]).toBeCloseTo(8.45 * 48);
    expect(translate.mock.calls[1][1]).toBeCloseTo(-1.6 * 48);
    expect(scale.mock.calls[0][0] * 90).toBeCloseTo(8 * 48);
    expect(scale.mock.calls[0][1] * 90).toBeCloseTo(8 * 48);
    expect(text).toHaveBeenCalledWith("illegal · 80%", 5, 116, 90);

    preview.run({});
    expect(bus.trackerPreview).toBeNull();
    preview.run({ game });
    preview.dispose();
    expect(bus.trackerPreview).toBeNull();
  });
});

describe("tracking.touch", () => {
  it("has a gap between touching and letting go, and passes a mouse's own `down` through", () => {
    const n = node("tracking.touch", { usePinch: false });
    const z = (v: number) => n.run({ pointers: [{ id: "a", x: 1, y: 1, z: v }] })!.pointers[0].down;
    expect([z(0.05), z(0.01), z(0.02), z(0.04), z(0.02)]).toEqual([false, true, true, false, false]);
    expect(n.run({ pointers: [{ id: "m", x: 1, y: 1, down: true }] })!.pointers[0].down).toBe(true);
    expect(n.run({ pointers: [{ id: "m", x: 1, y: 1 }] })!.pointers[0].down).toBe(false);
  });
  it("pinch grabs when enabled and merges a second source", () => {
    const n = node("tracking.touch");
    const out = n.run({ pointers: [{ id: "a", x: 1, y: 1, z: 0.2, pinch: 0.01 }], pointers2: [{ id: "b", x: 2, y: 2, z: 0.2, pinch: 0.1 }] })!.pointers;
    expect(out.map((p: any) => p.down)).toEqual([true, false]);
    expect(n.run({ pointers: [{ id: "a", x: 1, y: 1, pinch: 0.03 }] })!.pointers[0].down).toBe(true); // still closed enough to hold
    expect(n.run({ pointers: [{ id: "a", x: 1, y: 1, pinch: 0.05 }] })!.pointers[0].down).toBe(false);
  });
});

describe("triangulateHand", () => {
  const A = cameraMatrix([-1, 1.6, 1], [0, TABLE_Y, 0], 50, 480, 360), B = cameraMatrix([1, 1.6, 1], [0, TABLE_Y, 0], 50, 480, 360);
  const tip = (P: any, w: [number, number, number], t = 0) => ({ index: project(P, w), thumb: project(P, [w[0] + 0.03, w[1], w[2]]), t });
  it("finds the fingertip on the board, its height and the pinch from two cameras", () => {
    const [x, , z] = boardToWorld(2.5, 5.5), w: [number, number, number] = [x, TABLE_Y + 0.02, z];
    const p = triangulateHand([A, B, null], [tip(A, w), tip(B, w), null], 0)!;
    expect(p.x).toBeCloseTo(2.5, 1); expect(p.y).toBeCloseTo(5.5, 1); expect(p.z).toBeCloseTo(0.02, 2); expect(p.pinch).toBeCloseTo(0.03, 2);
  });
  it("needs two fresh views", () => {
    const w: [number, number, number] = [0, TABLE_Y, 0];
    expect(triangulateHand([A, B, null], [tip(A, w), null, null], 0)).toBeNull();
    expect(triangulateHand([A, B, null], [tip(A, w), tip(B, w, 0), null], 2000)).toBeNull();
  });
});

describe("tracking.hands", () => {
  it("is off by default and costs nothing", () => {
    const n = node("tracking.hands");
    expect(n.run({})).toEqual({ pointers: [] });
    expect(n.h.fidelity).toBeNull();
  });
});

describe("game.virtual + game.dragDrop", () => {
  const touch = (x: number, y: number, down: boolean) => [{ id: "m", x, y, down }];
  it("a finger drag plays the move, the engine reply is applied after its delay, and the position stands in between", () => {
    const v = node("game.virtual", { engineDelayMs: 500 }), d = node("game.dragDrop", { graceMs: 100 });
    let g = v.run({}, 0)!.game;
    expect(g).toMatchObject({ status: "synced", ply: 0 });
    d.run({ game: g, pointers: touch(4.5, 6.5, true) }, 10);                       // touch e2
    d.run({ game: g, pointers: touch(4.5, 4.5, true) }, 20);                       // slide to e4
    d.run({ game: g, pointers: [] }, 30);                                          // lift
    const drop = d.run({ game: g, pointers: [] }, 200)!;
    expect(drop.events[0].type).toBe("piece-drop");
    const out = v.run({ drops: drop.events }, 210)!;
    expect(out.game).toMatchObject({ status: "moved", ply: 1, turn: "b" });
    expect(out.events.map((e: any) => e.type)).toEqual(["move"]);
    expect(v.run({}, 220)!.game).toMatchObject({ status: "synced", ply: 1 });
    const engine = [{ type: "engine-move", t: 230, data: { uci: "e7e5", from: "e7", to: "e5", san: "e5" } }];
    expect(v.run({ engine }, 230)!.game.ply).toBe(1);                              // still waiting
    expect(v.run({}, 800)!.game).toMatchObject({ ply: 2, turn: "w", status: "moved" });
    expect(bus.game!.ply).toBe(2);
  });
  it("ignores illegal drops and unrelated events, and resets on a restart", () => {
    const v = node("game.virtual");
    v.run({ drops: [{ type: "piece-drop", t: 0, data: { from: "e2", to: "e5" } }, { type: "move", t: 0, data: {} }] }, 0);
    expect(v.run({}, 10)!.game.ply).toBe(0);
    v.run({ drops: [{ type: "piece-drop", t: 0, data: { from: "e2", to: "e4" } }] }, 20);
    expect(v.run({ control: [{ type: "scenario-start", t: 30 }] }, 30)!.game.ply).toBe(0);
    v.run({ drops: [{ type: "piece-drop", t: 0, data: { from: "e2", to: "e4" } }] }, 40);
    v.params.resync = true; expect(v.run({}, 50)!.game.ply).toBe(0); expect(v.params.resync).toBe(false);
    v.run({}, 60); expect(v.paint(140, 40).canvas).toBeTruthy();
  });
  it("only lets pieces be moved while the game is on", () => {
    const d = node("game.dragDrop"), g = node("game.virtual").run({}, 0)!.game;
    d.run({ game: g, pointers: touch(4.5, 6.5, true), director: { phase: "menu" } }, 0);
    expect(d.run({ game: g, pointers: touch(4.5, 6.5, true), director: { phase: "menu" } }, 10)!.drag).toBeNull();
    expect(d.run({ game: g, pointers: touch(4.5, 6.5, true), director: { phase: "game" } }, 20)!.drag).toMatchObject({ from: "e2" });
    expect(d.paint(140, 40).canvas).toBeTruthy();
    d.run({}, 30); d.paint(140, 40);
  });
});

describe("projection.pieces", () => {
  it("publishes what to paint, hides the physical pieces while it runs, and gives them back when removed", () => {
    const n = node("projection.pieces");
    const fen = new Chess().fen();
    n.run({ game: { fen }, drag: null });
    expect(bus.pieceView).toMatchObject({ fen, drag: null, legalDots: true });
    expect(virtualTable.piecesVisible).toBe(false);
    expect(virtualTable.scene3d().pieces).toHaveLength(0);
    n.run({});
    expect(bus.pieceView).toBeNull(); expect(virtualTable.piecesVisible).toBe(true); expect(virtualTable.scene3d().pieces).toHaveLength(32);
    n.run({ game: { fen } }); n.dispose();
    expect(bus.pieceView).toBeNull(); expect(virtualTable.piecesVisible).toBe(true);
  });
});

describe("drawPieceOverlay", () => {
  const view = (drag: any, o: any = {}) => ({ fen: new Chess().fen(), drag, legalDots: true, shadow: true, scale: 0.85, rotate: false, ...o });
  it("paints the position, the held piece and its legal squares onto a canvas", () => {
    const c = document.createElement("canvas"); c.width = c.height = 14 * 48; const ctx = c.getContext("2d")!;
    drawPieceOverlay(ctx, 48, view(null), 0);
    drawPieceOverlay(ctx, 48, view({ from: "e2", piece: "p", color: "w", x: 4.5, y: 4.2, legal: ["e3", "e4"], hover: "e4" }, { rotate: true }), 1, 180);
    drawPieceOverlay(ctx, 48, view({ from: "b1", piece: "n", color: "w", x: 2.5, y: 5.5, legal: ["a3", "c3"], hover: "a3" }, { legalDots: false, shadow: false }), 2);
    drawPieceOverlay(ctx, 48, { ...view(null), fen: "garbage" }, 3); // a bad position paints nothing instead of throwing
    drawTableOverlay(ctx, 48, 3, { game: null, director: { seat: { id: "s", x: 4, y: 10, angle: 180 } } as any, hint: null, pieces: view(null, { rotate: true }) }, 0);
  });
});

describe("the piece-less demo workflow", () => {
  it("projects the starting position, lets a drag play e4, and the engine-less run stays error-free", () => {
    const w = WORKFLOWS.find((x) => x.id === "pieceless")!, g = new Graph(createRegistry());
    g.load(w.graph);
    for (let i = 0; i < 6; i++) g.tick(i * 100);
    expect(bus.game?.fen).toBe(new Chess().fen());
    expect(bus.pieceView).not.toBeNull();
    expect([...g.stats.values()].filter((s) => s.error)).toEqual([]);
    g.nodes.forEach((n) => n.type === "projection.pieces" && createRegistry().get(n.type)!.dispose?.(null));
  });
});

describe("the piece-less demo, played with a mouse-as-finger", () => {
  it("grabs e2, carries it to e4 over several ticks, plays it, and refuses an illegal drop", async () => {
    const w = WORKFLOWS.find((x) => x.id === "pieceless")!, g = new Graph(createRegistry());
    g.load(w.graph);
    let t = 0; const step = (n = 1) => { for (let i = 0; i < n; i++) g.tick((t += 100)); };
    step(40);                                                  // seat, intro, and the director opens the game
    expect(bus.director?.phase).toBe("game");
    const finger = (x: number, y: number, down: boolean) => { virtualTable.pointer = { x, y }; virtualTable.pointerDown = down; };
    finger(4.5, 6.5, false); step(2);
    finger(4.5, 6.5, true); step(2);
    expect(bus.pieceView?.drag).toMatchObject({ from: "e2" });
    finger(4.5, 5.5, true); step(2); finger(4.5, 4.5, true); step(2);
    expect(bus.pieceView?.drag?.hover).toBe("e4");
    finger(4.5, 4.5, false); step(5);
    expect(bus.pieceView?.drag).toBeNull();
    expect(bus.game?.history[0]).toBe("e4");
    // black's turn now: white pieces cannot be picked up, and an illegal drop leaves the position alone
    const ply = bus.game!.ply;
    finger(3.5, 6.5, true); step(3); expect(bus.pieceView?.drag).toBeNull();
    finger(3.5, 6.5, false); step(3);
    expect(bus.game!.ply).toBeGreaterThanOrEqual(ply);
    expect([...g.stats.values()].filter((s) => s.error)).toEqual([]);
    g.nodes.forEach((n) => n.type === "projection.pieces" && createRegistry().get(n.type)!.dispose?.(null));
    virtualTable.pointer = null; virtualTable.pointerDown = false;
  });
});

describe("organising the piece-less demo", () => {
  it("puts the projection in the output section and nothing in 'Other'", async () => {
    const { organize } = await import("../core/groups");
    const g = JSON.parse(JSON.stringify(WORKFLOWS.find((x) => x.id === "pieceless")!.graph));
    organize(g);
    expect(g.groups.map((s: any) => s.title)).toEqual(["Demo & input", "Game & experience", "Output: sound & narration"]);
  });
});

describe("projection.players", () => {
  it("publishes white and black player names, tracks the active turn, and clears when off or disposed", () => {
    const n = node("projection.players", { white: "Alice", black: "Bob", position: "edge", scale: 1.2 });
    n.run({ game: { turn: "b", over: false } });
    expect(bus.playersView).toEqual({ white: "Alice", black: "Bob", position: "edge", turn: "b", scale: 1.2 });

    n.params.highlightTurn = false;
    n.run({ game: { turn: "b", over: false } });
    expect(bus.playersView?.turn).toBeNull();

    n.params.highlightTurn = true;
    n.run({ game: { turn: "w", over: true } });
    expect(bus.playersView?.turn).toBeNull();

    n.params.position = "margin";
    n.run({});
    expect(bus.playersView).toEqual({ white: "Alice", black: "Bob", position: "margin", turn: null, scale: 1.2 });
    expect(n.paint(140, 48).canvas).toBeTruthy();

    n.params.position = "off";
    n.run({});
    expect(bus.playersView).toBeNull();

    n.params.position = "edge";
    n.params.white = "  ";
    n.params.black = "";
    n.run({});
    expect(bus.playersView).toBeNull();

    n.params.white = "Alice";
    n.run({});
    expect(bus.playersView).not.toBeNull();
    n.dispose();
    expect(bus.playersView).toBeNull();
  });

  it("draws both player names on the table overlay, rotating Black's side unless flipped", () => {
    const c = document.createElement("canvas");
    c.width = c.height = 14 * 48;
    const ctx = c.getContext("2d")!;
    const text = vi.spyOn(ctx, "fillText");
    const rotate = vi.spyOn(ctx, "rotate");

    drawTableOverlay(ctx, 48, 3, { game: null, director: null, hint: null, players: { white: "Alice", black: "Bob", position: "edge", turn: "w", scale: 1 } }, 0);
    expect(text).toHaveBeenCalledWith("Alice", expect.any(Number), 0, expect.any(Number));
    expect(text).toHaveBeenCalledWith("Bob", expect.any(Number), 0, expect.any(Number));
    expect(rotate).toHaveBeenCalledWith(Math.PI);

    text.mockClear(); rotate.mockClear();
    drawTableOverlay(ctx, 48, 3, { game: null, director: null, hint: null, flip: true, players: { white: "Alice", black: "", position: "margin", turn: null, scale: 1 } }, 0);
    expect(text).toHaveBeenCalledTimes(1);
    expect(text).toHaveBeenCalledWith("Alice", expect.any(Number), 0, expect.any(Number));
    expect(rotate).not.toHaveBeenCalled();
  });

  it.each(["edge", "margin"] as const)("keeps both %s labels outside the board at maximum scale", (position) => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    const translate = vi.spyOn(ctx, "translate");
    const px = 48, halfLabelHeight = px * 0.28 * 2.5 * 1.65 / 2;
    for (const flip of [false, true]) {
      translate.mockClear();
      drawTableOverlay(ctx, px, 3, { game: null, director: null, hint: null, flip, players: { white: "White", black: "Black", position, scale: 2.5 } }, 0);
      const labelY = translate.mock.calls.filter(([x]) => x === 4 * px).map(([, y]) => y);
      expect(labelY).toHaveLength(2);
      expect(labelY[flip ? 0 : 1] + halfLabelHeight).toBeLessThan(0);
      expect(labelY[flip ? 1 : 0] - halfLabelHeight).toBeGreaterThan(8 * px);
    }
  });
});

describe("projection.pieceHighlight", () => {
  it("publishes world 3D coordinates, Staunton shape and height estimation to bus.pieceHighlight", () => {
    const n = node("projection.pieceHighlight", { square: "d1", pieceType: "auto", color: "#39dfff", heightMm: 85 });
    const fen = new Chess().fen();
    n.run({ game: { fen, last: { to: "e4" } } });
    expect(bus.pieceHighlight).toMatchObject({
      square: "d1",
      pieceType: "q",
      pieceColor: "w",
      color: "#39dfff",
      outline: true,
      fill: true,
    });
    expect(bus.pieceHighlight?.heightM).toBeCloseTo(0.085, 5);
    expect(bus.pieceHighlight?.worldPos).toEqual(boardToWorld(3.5, 7.5));

    n.params.enabled = false;
    n.run({});
    expect(bus.pieceHighlight).toBeNull();

    n.params.enabled = true;
    n.run({});
    expect(bus.pieceHighlight).not.toBeNull();
    n.dispose();
    expect(bus.pieceHighlight).toBeNull();
  });
});

import { Chess } from "chess.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bus } from "../core/bus";
import { Graph } from "../core/graph";
import { createRegistry } from "../plugins";
import { applyH, invertH, solveHomography } from "../vision/homography";
import { virtualTable } from "../sim/virtualTable";
import { initialSceneState } from "../scene/types";
import { defaultMapping, loadMapping } from "../mapping/store";
import { tick } from "../test/helpers";

const view = vi.hoisted(() => ({ made: [] as any[] }));
vi.mock("../world/view", () => ({ WorldView: class { showFrusta = true; showProjection = true; cfg: any; renders = 0; mappings: any[] = []; constructor(public canvas: any, cfg: any) { this.cfg = cfg; view.made.push(this); } setMapping(c: any) { this.mappings.push(c); } render() { this.renders++; } } }));
const gltf = vi.hoisted(() => ({ scene: null as any, fail: false }));
vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({ GLTFLoader: class { async parseAsync() { if (gltf.fail) throw new Error("bad glb"); return { scene: gltf.scene }; } } }));

import { closeContextMenu } from "./contextMenu";
import { LogPanel, TablePanel, WorldPanel } from "./panels";
import { resetViewSettings, setDisplay, viewSettings } from "./viewSettings";
import { pieceSet, setPieceSet } from "./pieceSets";
import { boardTheme, setBoardTheme } from "./boardThemes";

class FakeChannel { static all: FakeChannel[] = []; sent: any[] = []; onmessage: ((e: { data: any }) => void) | null = null; constructor(public name: string) { FakeChannel.all.push(this); } postMessage(m: any) { this.sent.push(m); } }

beforeEach(() => {
  vi.stubGlobal("BroadcastChannel", FakeChannel); FakeChannel.all = []; view.made.length = 0; localStorage.clear();
  resetViewSettings(); setPieceSet("chessnut");
  virtualTable.reset(); virtualTable.seated = false; virtualTable.pointer = null;
  Object.assign(bus, { game: null, director: null, board: null, engineHint: null, scene: null, lines: [], events: [], cameras: [], botColor: null, clock: null });
});
afterEach(() => { closeContextMenu(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("TablePanel", () => {
  const rect = (cv: HTMLCanvasElement) => vi.spyOn(cv, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 616, height: 616, right: 616, bottom: 616, x: 0, y: 0, toJSON() {} });
  const at = (cv: HTMLCanvasElement, type: string, file: number, rank: number) => cv.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: (file + 3) * 44, clientY: (rank + 3) * 44 }));
  const click = (cv: HTMLCanvasElement, col: number, row: number) => at(cv, "click", col + 0.5, row + 0.5);
  const menuRow = (label: string) => [...document.querySelectorAll<HTMLElement>(".cm-row")].find((r) => r.querySelector(".cm-label")?.textContent === label);
  const openMenu = (p: TablePanel, ...path: string[]) => {
    closeContextMenu();
    [...p.root.querySelectorAll("button")].find((b) => b.textContent === "Options")!.click();
    for (const label of path) menuRow(label)!.click();
  };

  it("has sit/stand and reset controls and a help line", () => {
    const p = new TablePanel(), seat = vi.fn(); p.seatCb = seat;
    openMenu(p, "Table");
    const sit = menuRow("Sit down")!;
    sit.click(); expect(virtualTable.seated).toBe(true); expect(seat).toHaveBeenCalledWith(true); sit.click(); expect(seat).toHaveBeenLastCalledWith(false);
    virtualTable.game.move("e4"); menuRow("Reset table")!.click(); expect(virtualTable.game.fen()).toBe(new Chess().fen());
    new TablePanel().seatCb(true); // default callback is a no-op
  });
  it("splits into a board column (seats + board) and a side column, so the wide simple view can size the board to the height", () => {
    const p = new TablePanel(), [board, side] = [...p.root.children];
    expect(board.className).toBe("cc-board"); expect(side.className).toBe("cc-side");
    expect([...board.children].map((c) => c.className)).toEqual(["cc-seat", "cc-cv", "cc-seat"]); expect(board.children[1].firstElementChild!.tagName).toBe("CANVAS");
    expect(side.querySelector(".moves")).not.toBeNull(); expect(side.querySelector(".cc-actions")).not.toBeNull();
  });
  it("plays a move by clicking the piece, then a legal square; clicking elsewhere cancels; empty or off-board clicks are ignored", () => {
    const p = new TablePanel(), cv = p.root.querySelector("canvas")!; rect(cv);
    click(cv, 4, 6); click(cv, 4, 4); expect(virtualTable.busy).toBe(true);
    virtualTable.reset();
    click(cv, 4, 4); // empty square, nothing selected
    click(cv, 4, 6); click(cv, 4, 3); expect(virtualTable.busy).toBe(false); // illegal destination cancels
    click(cv, 4, 6); click(cv, 4, 5); expect(virtualTable.busy).toBe(true);
    virtualTable.reset(); at(cv, "click", -1, 3); at(cv, "click", 3, 9); at(cv, "click", 9, 3); at(cv, "click", 3, -1); expect(virtualTable.busy).toBe(false);
  });
  it("lets a click move open the game while the director is idle, but not during the intro or menu", () => {
    const p = new TablePanel(), cv = p.root.querySelector("canvas")!; rect(cv);
    const prev = bus.director;
    bus.director = { phase: "menu", menu: [], progress: {}, events: [], seat: null } as any;
    click(cv, 4, 6); click(cv, 4, 4); expect(virtualTable.busy).toBe(false);
    bus.director = { phase: "idle", menu: [], progress: {}, events: [], seat: null } as any;
    click(cv, 4, 6); click(cv, 4, 4); expect(virtualTable.busy).toBe(true);
    virtualTable.reset(); bus.director = prev;
  });
  it("tracks the mouse as the player's pointer over the table, margins included, and drops it on leave", () => {
    const p = new TablePanel(), cv = p.root.querySelector("canvas")!; rect(cv);
    at(cv, "mousemove", 4, 9); expect(virtualTable.pointer!.x).toBeCloseTo(4); expect(virtualTable.pointer!.y).toBeCloseTo(9);
    cv.dispatchEvent(new MouseEvent("mouseleave")); expect(virtualTable.pointer).toBeNull();
  });
  it("draws pieces, selection, the carried piece's hand and the overlay, and narrates state in the info line", () => {
    const p = new TablePanel(), cv = p.root.querySelector("canvas")!, ctx = cv.getContext("2d")!, text = vi.spyOn(ctx, "fillText"); rect(cv);
    p.frame(0); expect(text).toHaveBeenCalledTimes(48); expect(p.root.querySelector(".muted")!.textContent).toBe("No camera connected");
    click(cv, 4, 6); virtualTable.carried = 52; virtualTable.hand = { x: 4.5, y: 5 }; text.mockClear(); p.frame(16); expect(text).toHaveBeenCalledTimes(48); // 47 on the board + the carried piece, now drawn in the hand
    bus.director = { phase: "game", mode: "engine", elo: 1500, menu: [], progress: {}, events: [], seat: null } as any; bus.game = { status: "synced", history: ["e4", "e5"], last: null, lifted: undefined, diff: [] } as any;
    p.frame(32); expect(p.root.querySelector(".muted")!.textContent).toBe("Board matches the game");
    bus.director = { ...bus.director, mode: "human" } as any; p.frame(48); bus.game = { ...bus.game, status: "illegal" } as any; p.frame(64); expect(p.root.querySelector(".muted")!.textContent).toBe("Board doesn't match the cameras");
  });
  it("says when the real board is ready, and shows the first move the cameras accept", () => {
    const p = new TablePanel();
    p.frame(0);
    expect(p.root.querySelector(".play-status strong")!.textContent).toBe("Getting ready");
    bus.cameras = [{ id: "A", online: true, quality: 1, reliability: 1 }];
    bus.board = { settled: true, handOver: false, cams: 1, fidelity: 1, occ: new Float32Array(64), white: new Float32Array(64) } as any;
    bus.game = { status: "synced", ply: 0, turn: "w", over: false, history: [], last: null, lifted: undefined, diff: [] } as any;
    p.frame(1000);
    const box = p.root.querySelector(".play-status")!;
    expect(box.getAttribute("role")).toBe("status");
    expect(box.getAttribute("data-tone")).toBe("ready");
    expect(box.querySelector("strong")!.textContent).toBe("Ready");
    bus.game = { status: "moved", ply: 1, turn: "b", over: false, history: ["e4"], last: null, lifted: undefined, diff: [] } as any;
    p.frame(2000);
    expect(virtualTable.game.history()).toEqual(["e4"]);
    expect(p.root.querySelector(".moves")!.textContent).toContain("e4");
    expect(box.querySelector("strong")!.textContent).toBe("Move seen");
  });
  it("copies the PGN and FEN, even when the clipboard is missing, and lists every move", () => {
    const p = new TablePanel();
    virtualTable.game.move("e4"); virtualTable.game.move("e5"); p.frame(0);
    const sheet = p.root.querySelector(".moves")!;
    expect(sheet.textContent).toContain("e4"); expect(sheet.textContent).toContain("e5"); expect(sheet.textContent).toContain("Live");
    expect(sheet.getAttribute("aria-live")).toBe("polite");
    const write = vi.fn(async () => {}); Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true });
    const share = (label: string) => { openMenu(p, "Share"); menuRow(label)!.click(); };
    share("Copy PGN"); share("Copy FEN");
    expect(write).toHaveBeenCalledWith(expect.stringContaining("e4"));
    expect(write).toHaveBeenCalledWith(expect.stringContaining("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR"));
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    share("Copy PGN");
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => { throw new Error("denied"); }) }, configurable: true });
    virtualTable.reset(); p.frame(16);
    share("Copy PGN");
  });
  it("flips the board so Black sits at the bottom, and plays from the flipped squares", () => {
    const p = new TablePanel(), cv = p.root.querySelector("canvas")!; rect(cv);
    const flip = [...p.root.querySelectorAll("button")].find((b) => b.textContent === "Flip Board")!;
    flip.click(); expect(viewSettings().display.flip).toBe(true); expect(flip.classList.contains("on")).toBe(true);
    at(cv, "mousemove", 1, 1); expect(virtualTable.pointer!.x).toBeCloseTo(7); expect(virtualTable.pointer!.y).toBeCloseTo(7);
    click(cv, 3, 1); p.frame(0); // selected e2, legal dots remapped
    click(cv, 3, 3); expect(virtualTable.busy).toBe(true); // visual top is White's e-file from Black's side: e2-e4
    virtualTable.reset();
    at(cv, "mousedown", 3.5, 1.5); at(cv, "mouseup", 3.5, 3.5); expect(virtualTable.busy).toBe(true);
    virtualTable.reset(); virtualTable.hand = { x: 4, y: 6 }; virtualTable.carried = 52; bus.botColor = "w"; p.frame(16);
    cv.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    setDisplay({ flip: false }); bus.botColor = null; virtualTable.carried = null; virtualTable.hand = null;
  });
  it("picks a piece set and a colour-blind board look, and announces the winner", () => {
    const p = new TablePanel();
    const pick = (group: string, label: string) => { openMenu(p, "Board", group); menuRow(label)!.click(); };
    pick("Board look", "○  Blue-orange"); expect(boardTheme().id).toBe("cb");
    pick("Board look", "○  High contrast"); expect(boardTheme().id).toBe("hc");
    pick("Piece set", "○  Fantasy"); expect(pieceSet().id).toBe("fantasy");
    virtualTable.game.load("4k3/4Q3/4K3/8/8/8/8/8 b - - 0 1"); p.frame(0);
    expect(p.root.querySelector<HTMLElement>(".over-banner")!.hidden).toBe(false);
    expect(p.root.querySelector(".over-msg")!.textContent).toBe("White wins");
    virtualTable.game.load("4K3/4q3/4k3/8/8/8/8/8 w - - 0 1"); p.frame(8);
    expect(p.root.querySelector(".over-msg")!.textContent).toBe("Black wins");
    virtualTable.game.load("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"); p.frame(16);
    expect(p.root.querySelector(".over-msg")!.textContent).toBe("Draw");
    [...p.root.querySelectorAll("button")].find((b) => b.textContent === "Rematch")!.click(); expect(p.root.querySelector<HTMLElement>(".over-banner")!.hidden).toBe(true);
    setBoardTheme("green"); setPieceSet("chessnut");
  });
  it("takes back a ply, resigns, agrees a draw, and the scoresheet jumps to a past position", () => {
    const p = new TablePanel();
    const btn = (label: string) => [...p.root.querySelectorAll("button")].find((b) => b.textContent === label)!;
    virtualTable.game.move("e4"); virtualTable.game.move("e5"); p.frame(0);
    expect(p.root.querySelector(".moves")!.textContent).toContain("e4");
    expect(p.root.querySelector(".moves")!.textContent).toContain("e5");
    expect(p.root.querySelector(".moves")!.textContent).toContain("Live");
    [...p.root.querySelectorAll<HTMLButtonElement>(".moves button")].find((b) => b.textContent === "e4")!.click();
    p.frame(8); expect([...p.root.querySelectorAll(".moves button")].find((b) => b.textContent === "e4")!.getAttribute("aria-current")).toBe("true");
    [...p.root.querySelectorAll<HTMLButtonElement>(".moves button")].find((b) => b.textContent === "e5")!.click();
    p.frame(16); expect([...p.root.querySelectorAll(".moves button")].find((b) => b.textContent === "e5")!.getAttribute("aria-current")).toBe("true");
    p.root.querySelector<HTMLButtonElement>('[aria-label="Follow the live game"]')!.click();
    expect(p.root.querySelector('[aria-label="Follow the live game"]')!.getAttribute("aria-pressed")).toBe("true");
    btn("Takeback").click(); expect(virtualTable.game.history()).toEqual(["e4"]);
    btn("Resign").click(); expect(virtualTable.ended).toBeNull(); btn("Resign?").click(); expect(virtualTable.ended).toEqual({ kind: "resign", color: "b" }); // the first press only asks
    expect(p.root.querySelector(".over-msg")!.textContent).toBe("White wins");
    btn("Takeback").click(); expect(virtualTable.ended).toBeNull(); expect(p.root.querySelector<HTMLElement>(".over-banner")!.hidden).toBe(true);
    btn("Offer draw").click(); expect(virtualTable.ended).toEqual({ kind: "draw" }); expect(p.root.querySelector(".over-msg")!.textContent).toBe("Draw");
    btn("Resign").click(); btn("Resign?").click(); expect(virtualTable.ended).toEqual({ kind: "draw" }); // already over
  });
  it("snaps a dragged piece onto a legal square and names cameras on the info line", () => {
    const p = new TablePanel(), cv = p.root.querySelector("canvas")!; rect(cv);
    at(cv, "mousedown", 4.5, 6.5); at(cv, "mousemove", 4.2, 4.2); p.frame(0);
    expect(virtualTable.pointer!.x).toBeCloseTo(4.5); expect(virtualTable.pointer!.y).toBeCloseTo(4.5);
    at(cv, "mousemove", 0.4, 0.4);
    expect(virtualTable.pointer!.x).toBeCloseTo(0.4); expect(virtualTable.pointer!.y).toBeCloseTo(0.4);
    cv.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 0, clientY: 0 }));
    bus.cameras = [{ id: "A", online: false, quality: 0, reliability: 0 }, { id: "B", online: true, quality: 0.8, reliability: 0.9 }];
    p.frame(0); expect(p.root.querySelector(".muted")!.textContent).toBe("Board matches the game"); bus.cameras = [{ id: "A", online: false, quality: 0, reliability: 0 }]; p.frame(16); expect(p.root.querySelector(".muted")!.textContent).toBe("Camera offline");
  });
  it("downloads the PGN, rematches from the banner, toggles hints and legal dots, and announces legal squares", () => {
    const p = new TablePanel(), cv = p.root.querySelector("canvas")!; rect(cv);
    const btn = (label: string) => [...p.root.querySelectorAll("button")].find((b) => b.textContent === label)!;
    virtualTable.game.move("e4");
    const url = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:pgn");
    const saveClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    openMenu(p, "Share"); menuRow("Download PGN")!.click();
    expect(url).toHaveBeenCalled(); expect(saveClick).toHaveBeenCalled();
    expect((saveClick.mock.instances[0] as HTMLAnchorElement).download).toBe("chess-xp.pgn");
    url.mockRestore(); saveClick.mockRestore();
    virtualTable.game.load("4k3/4Q3/4K3/8/8/8/8/8 b - - 0 1"); p.frame(0);
    expect(p.root.querySelector(".over-msg")!.textContent).toBe("White wins");
    btn("Rematch").click();
    expect(virtualTable.game.fen()).toBe(new Chess().fen()); expect(virtualTable.ended).toBeNull();
    expect(p.root.querySelector<HTMLElement>(".over-banner")!.hidden).toBe(true);
    openMenu(p, "Board");
    const hints = menuRow("Hints")!, dots = menuRow("Legal dots")!;
    expect(hints.classList.contains("on")).toBe(true); expect(dots.classList.contains("on")).toBe(true);
    hints.click(); expect(viewSettings().display.hints).toBe(false); expect(hints.classList.contains("on")).toBe(false); expect(hints.getAttribute("aria-checked")).toBe("false");
    dots.click(); expect(viewSettings().display.legalMoves).toBe(false); expect(dots.classList.contains("on")).toBe(false);
    hints.click(); dots.click();
    click(cv, 4, 6);
    expect(cv.getAttribute("aria-label")).toContain("e2 selected"); expect(cv.getAttribute("aria-label")).toContain("e4");
    click(cv, 4, 6); expect(cv.getAttribute("aria-label")).not.toContain("selected");
    click(cv, 2, 7); expect(cv.getAttribute("aria-label")).toContain("c1 selected"); expect(cv.getAttribute("aria-label")).not.toContain("Legal squares");
    click(cv, 2, 7);
    virtualTable.game.move("e4"); virtualTable.game.move("e5"); p.frame(32); click(cv, 6, 7);
    expect(cv.getAttribute("aria-label")).toContain("g1 selected");
    [...p.root.querySelectorAll<HTMLButtonElement>(".moves button")].find((b) => b.textContent === "e4")!.click();
    expect(cv.getAttribute("aria-label")).not.toContain("selected");
    p.root.querySelector<HTMLButtonElement>('[aria-label="Follow the live game"]')!.click();
    expect(cv.getAttribute("aria-label")).toContain("g1 selected");
  });
  it("puts the clocks on the game bar when a clock is publishing", () => {
    const p = new TablePanel();
    bus.clock = { t: 0, white: { ms: 300000, sigmaMs: 0, conf: 1, src: "model" }, black: { ms: 59000, sigmaMs: 0, conf: 1, src: "model" }, running: "w", control: { baseMs: 300000, incMs: 0, delayMs: 0, mode: "fischer" }, flagged: null, lastRead: null };
    p.frame(0);
    const clocks = [...p.root.querySelectorAll<HTMLElement>(".cc-clock")];
    expect(clocks.map((c) => c.textContent)).toEqual(["0:59", "5:00"]);
    expect(clocks[1].classList.contains("run")).toBe(true);
  });
  it("shows the latest narration under the board, and [ ] steps through the scoresheet", () => {
    const p = new TablePanel(), cv = p.root.querySelector("canvas")!;
    expect(p.root.querySelector<HTMLElement>(".table-caption")!.hidden).toBe(true);
    bus.lines = [{ speaker: "A", name: "Jean", text: "Bonjour", t: 1, priority: 1 }]; p.frame(0);
    expect(p.root.querySelector(".table-caption")!.textContent).toBe("Jean: Bonjour");
    virtualTable.game.move("e4"); virtualTable.game.move("e5"); p.frame(8);
    cv.dispatchEvent(new KeyboardEvent("keydown", { key: "[", bubbles: true }));
    expect([...p.root.querySelectorAll(".moves button")].find((b) => b.textContent === "e4")!.getAttribute("aria-current")).toBe("true");
    const moves = p.root.querySelector(".moves")!;
    moves.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(p.root.querySelector('[aria-label="Follow the live game"]')!.getAttribute("aria-pressed")).toBe("true");
    cv.dispatchEvent(new KeyboardEvent("keydown", { key: "[", bubbles: true }));
    cv.dispatchEvent(new KeyboardEvent("keydown", { key: "[", bubbles: true }));
    expect([...p.root.querySelectorAll(".moves button")].find((b) => b.textContent === "e4")!.getAttribute("aria-current")).toBe("true");
    cv.dispatchEvent(new KeyboardEvent("keydown", { key: "]", bubbles: true }));
    expect(p.root.querySelector('[aria-label="Follow the live game"]')!.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("LogPanel", () => {
  it("shows camera health chips, narration (newest first, colour by voice) and events; re-renders only on change", () => {
    const p = new LogPanel(); p.frame(); expect(p.root.querySelector(".chips")!.textContent).toBe("no camera online");
    bus.cameras = [{ id: "A", online: true, quality: 0.9, reliability: 0.8 }];
    bus.lines = [{ speaker: "A", name: "Jean", text: "Bonjour", t: 0, priority: 1 }, { speaker: "B", name: "Margot", text: "Salut", t: 1, priority: 1 }];
    bus.events = [{ type: "move", t: 0, data: { san: "e4" } }, { type: "seat", t: 0 }];
    p.frame(); expect(p.root.querySelector(".chips")!.textContent).toContain("cam A · quality 90% · trust 80%");
    const lns = [...p.root.querySelectorAll(".ln")]; expect(lns.map((l) => l.className)).toEqual(["ln B", "ln A"]); expect(p.root.querySelectorAll(".evt")).toHaveLength(2); expect(p.root.querySelector(".evt")!.textContent).toContain("seat");
    const html = p.root.querySelector(".lines")!.innerHTML; p.frame(); expect(p.root.querySelector(".lines")!.innerHTML).toBe(html);
    bus.lines.push({ speaker: "A", name: "Jean", text: "Encore", t: 2, priority: 1 }); p.frame(); expect(p.root.querySelectorAll(".ln")).toHaveLength(3);
  });
});

describe("WorldPanel", () => {
  it("builds no 3D view until it is first used", () => {
    const { g } = graphWith(true); const p = new WorldPanel(g);
    expect(view.made).toHaveLength(0);
    void p.view; void p.view;
    expect(view.made).toHaveLength(1);
  });
  const graphWith = (online = true) => { const g = new Graph(createRegistry()); const cam = g.addNode("source.webcam", 0, 0, { online }); return { g, cam }; };
  const make = (online = true) => { const { g, cam } = graphWith(online); const p = new WorldPanel(g); void p.view; return { p, g, cam, v: view.made[0], ch: FakeChannel.all[0], status: () => (p as any).status.textContent as string }; };
  const btn = (p: WorldPanel, text: string, nth = 0) => [...p.root.querySelectorAll<HTMLElement>("button, .btn")].filter((b) => b.textContent!.startsWith(text))[nth];

  it("temporarily sends white to the table projector for board detection", () => {
    const { p, ch, v } = make();
    const head = v.cfg.projectors.findIndex((projector: { id: string }) => projector.id === "table");
    expect(head).toBeGreaterThanOrEqual(0);
    btn(p, "Blackout").click();
    const restore = p.illuminateBoardDetection();
    expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "white", head } });
    restore();
    expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "black", head } });
  });

  it("builds the 3D view from the saved mapping and lists a rig row per projector", () => {
    const { p, v } = make(); expect(v.cfg.projectors).toHaveLength(3); expect(p.root.querySelectorAll(".rig-row")).toHaveLength(3); expect(p.root.querySelector(".rig-row b")!.textContent).toBe("wall-L");
    p.frame(123); expect(v.renders).toBe(1);
  });
  it("toggles frusta and projected content on the view, and can restore the default room", () => {
    const { p, v } = make(); const [frusta, content] = p.root.querySelectorAll<HTMLInputElement>(".world-options input");
    frusta.checked = false; frusta.dispatchEvent(new Event("change")); expect(v.showFrusta).toBe(false);
    content.checked = false; content.dispatchEvent(new Event("change")); expect(v.showProjection).toBe(false); expect(v.mappings.length).toBe(1);
    btn(p, "Default room").click(); expect(v.mappings.length).toBe(2); expect(loadMapping().surfaces).toHaveLength(6); expect(FakeChannel.all[0].sent.at(-1)).toEqual({ type: "mapping" });
  });
  it("blackouts every projector, and can send a test pattern to one head", () => {
    const { p, ch } = make();
    btn(p, "Blackout").click(); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "black" } });
    btn(p, "All live").click(); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "end" } });
    const exact = (t: string, n = 0) => [...p.root.querySelectorAll("button")].filter((b) => b.textContent === t)[n];
    exact("White").click(); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "white", head: 0 } });
    exact("Grid", 1).click(); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "grid", head: 1 } });
    exact("Black").click(); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "black", head: 0 } });
    exact("Live").click(); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "end", head: 0 } });
  });
  it("opens an output window per projector and relays messages through the channel", () => {
    const open = vi.spyOn(window, "open").mockReturnValue({ closed: false } as any); const { p, ch } = make();
    btn(p, "Open output", 1).click(); expect(open).toHaveBeenCalledWith("?output=1", "cx-out-1", expect.stringContaining("popup")); p.post({ type: "state" }); expect(ch.sent.at(-1)).toEqual({ type: "state" });
    ch.onmessage!({ data: { type: "size", index: 1, w: 1280, h: 720 } }); ch.onmessage!({ data: { type: "other" } }); expect((p as any).projSize.get(1)).toEqual({ w: 1280, h: 720 });
  });
  it("shows the output prerequisite above the room preview", async () => {
    const { p, status } = make(); btn(p, "Auto-calibrate").click(); await tick(); expect(status()).toContain("Open the output window");
    expect(p.root.querySelector('[role="status"]')?.nextElementSibling).toBe(p.root.querySelector(".world-cv"));
    vi.spyOn(window, "open").mockReturnValue({ closed: true } as any); btn(p, "Open output").click(); btn(p, "Auto-calibrate").click(); await tick(); expect(status()).toContain("Open the output window"); // closed window
  });
  it("opens calibration with an offline webcam and lets the user turn it online", () => {
    const { p, cam, ch } = make(false);
    ch.onmessage!({ data: { type: "size", index: 0, w: 1920, h: 1080 } });
    btn(p, "Auto-calibrate").click();
    expect(cam.params.online).toBe(false);
    btn(p, "Turn online").click();
    expect(cam.params.online).toBe(true);
    btn(p, "Close").click();
  });
  it("recognizes an already-open output window over BroadcastChannel after a rebuild", async () => {
    const { p, ch } = make();
    expect(ch.sent[0]).toEqual({ type: "ping" });
    ch.onmessage!({ data: { type: "size", index: 0, w: 1920, h: 1080 } });
    btn(p, "Auto-calibrate").click(); await tick();
    expect(p.root.querySelector(".projector-calibration")).toBeTruthy();
    btn(p, "Close").click();
    ch.onmessage!({ data: { type: "closed", index: 0 } });
    btn(p, "Auto-calibrate").click(); await tick();
    expect((p as any).status.textContent).toContain("Open the output window");
  });
  it("re-sends the latest scene state and active pattern when an output window reloads and announces size", () => {
    const { p, ch } = make();
    p.post({ type: "state", scene: { id: "cavern" }, overlay: { hint: null }, fx: [{ kind: "move" }] });
    btn(p, "Blackout").click();
    ch.sent.length = 0;
    ch.onmessage!({ data: { type: "size", index: 0, w: 1920, h: 1080 } });
    expect(ch.sent).toEqual([
      { type: "state", scene: { id: "cavern" }, overlay: { hint: null }, fx: undefined },
      { type: "calib", cmd: { kind: "black" } },
    ]);
  });
  it("runs the 12-dot calibration sequence and stores a verified homography fit", async () => {
    vi.useFakeTimers(); vi.spyOn(window, "open").mockReturnValue({ closed: false } as any);
    const { p, g, ch, status } = make(); btn(p, "Open output").click();
    const cam = g.addNode("source.webcam", 0, 0, { online: true });
    ch.onmessage!({ data: { type: "size", index: 0, w: 1920, h: 1080 } });
    const truth = solveHomography([{ x: 0, y: 0 }, { x: 1920, y: 0 }, { x: 1920, y: 1080 }, { x: 0, y: 1080 }], [{ x: 80, y: 60 }, { x: 560, y: 50 }, { x: 540, y: 400 }, { x: 100, y: 420 }]), inv = invertH(truth);
    const mk = (f: (x: number, y: number) => number) => { const d = new Uint8ClampedArray(640 * 480); for (let y = 0; y < 480; y++) for (let x = 0; x < 640; x++) d[y * 640 + x] = f(x, y); return { width: 640, height: 480, data: d, t: performance.now() }; };
    // Provide an initial live camera frame with signal contrast before starting calibration.
    g.outputs.set(cam.id, { frame: mk((x) => (x & 1) ? 40 : 10) });
    const tracker = setInterval(() => {
      const cmd = ch.sent.filter(m => m.type === "calib").at(-1)?.cmd; if (!cmd) return;
      g.outputs.set(cam.id, {
        frame: cmd.kind === "dot"
          ? mk((x, y) => { const q = applyH(inv, x, y); return Math.hypot(q.x - cmd.x, q.y - cmd.y) <= (cmd.r ?? 24) ? 230 : 4; })
          : mk(() => 4),
      });
    }, 250);
    btn(p, "Auto-calibrate").click(); expect(p.root.querySelector('[aria-label="Live camera preview"]')).toBeTruthy();
    expect(p.root.querySelector<HTMLSelectElement>('[aria-label="Calibration camera"]')?.value).toBe(cam.id);
    btn(p, "Start calibration").click();
    await vi.advanceTimersByTimeAsync(3400 * 35);
    expect(status()).toMatch(/Calibrated \(Dots\): 12\/12/); expect(loadMapping().calibration["wall-L"].camToProj).toHaveLength(9);
    expect(loadMapping().calibration["wall-L"].projSize).toEqual({ w: 1920, h: 1080 });
    expect(ch.sent.filter(m => m.type === "calib" && m.cmd.kind === "dot").length).toBeGreaterThanOrEqual(12);
    const log = p.root.querySelector(".projector-calibration pre")?.textContent;
    expect(log).toMatch(/Output #\d+: sending dot/);
    expect(log).toMatch(/Capture #\d+ \(white\): Stable frame.*fresh=/);
    expect(log).toContain("Board detector: source=");
    expect(log).toContain("Calibrated (Dots): 12/12");
    clearInterval(tracker); btn(p, "Close").click();
  });
  it("imports an OBJ room scan, recentres it on the floor, and maps its planes", async () => {
    const { p, v, status } = make(); const lines: string[] = []; const N = 20, id = (i: number, j: number) => i * N + j + 1;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) lines.push(`v ${5 + i * 0.2} ${2 + 0} ${3 + j * 0.2}`);
    for (let i = 0; i < N - 1; i++) for (let j = 0; j < N - 1; j++) lines.push(`f ${id(i, j)} ${id(i + 1, j)} ${id(i, j + 1)}`, `f ${id(i + 1, j)} ${id(i + 1, j + 1)} ${id(i, j + 1)}`);
    const file = Object.assign(new File([lines.join("\n")], "room.obj"), { arrayBuffer: async () => new TextEncoder().encode(lines.join("\n")).buffer });
    const input = p.root.querySelector<HTMLInputElement>("input[type=file]")!; Object.defineProperty(input, "files", { value: [file], configurable: true }); input.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(status()).toContain("Scan mapped"));
    expect(status()).toContain("floor"); expect(v.mappings.at(-1).surfaces[0].center[1]).toBeCloseTo(0, 2); expect(loadMapping().surfaces.length).toBe(1);
  });
  it("imports a GLB scan (any glTF), and says so when it finds no planes", async () => {
    const THREE = await import("three"); const { p, status } = make();
    const mesh = (pts: number[]) => { const m = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3))); const grp = new THREE.Group(); grp.add(m); return grp; };
    const wall: number[] = []; for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) wall.push(i * 0.2, j * 0.15, 0);
    const send = async (name: string) => { const file = Object.assign(new File(["x"], name), { arrayBuffer: async () => new ArrayBuffer(8) }); const input = p.root.querySelector<HTMLInputElement>("input[type=file]")!; Object.defineProperty(input, "files", { value: [file], configurable: true }); input.dispatchEvent(new Event("change")); };
    gltf.scene = mesh(wall); await send("room.glb"); await vi.waitFor(() => expect(status()).toContain("wall"));
    gltf.scene = mesh([0, 0, 0, 1, 1, 1, 2, 0, 5]); await send("tiny.gltf"); await vi.waitFor(() => expect(status()).toContain("No planar surfaces"));
    gltf.scene = new THREE.Group(); await send("empty.glb");
  });
  it("ignores a file input event with no file", () => { const { p, status } = make(); const before = status(); const input = p.root.querySelector<HTMLInputElement>("input[type=file]")!; Object.defineProperty(input, "files", { value: [], configurable: true }); input.dispatchEvent(new Event("change")); expect(status()).toBe(before); });
  it("uses a saved mapping when there is one", () => { const m = defaultMapping(); m.projectors = m.projectors.slice(0, 1); localStorage.setItem("cx.mapping.v1", JSON.stringify(m)); const { p } = make(); expect(p.root.querySelectorAll(".rig-row")).toHaveLength(1); });
  it("exposes the scene for completeness", () => { expect(initialSceneState().scene).toBe("cavern"); });
  it("provides shortcuts to outline board (O), highlight board (H), and show detected table grid (G)", () => {
    const { p, ch, status } = make();
    const fire = (key: string) => p.root.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    expect(bus.outline).toBe(false);
    fire("o"); expect(bus.outline).toBe(true);
    fire("o"); expect(bus.outline).toBe(false);

    fire("h"); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "white", head: 2 } });
    fire("h"); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "end" } });

    fire("g"); expect(status()).toContain("No detected table grid yet");

    const id = p.cfg.projectors[2].id;
    p.cfg.calibration[id] = { camToProj: [1, 0, 0, 0, 1, 0, 0, 0, 1], boardToProj: [10, 0, 100, 0, 10, 100, 0, 0, 1], rms: 0.5, projSize: { w: 1920, h: 1080 } };
    fire("h"); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "boardhighlight", boardToProj: [10, 0, 100, 0, 10, 100, 0, 0, 1], projW: 1920, projH: 1080, head: 2 } });
    fire("g"); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "boardgrid", boardToProj: [10, 0, 100, 0, 10, 100, 0, 0, 1], projW: 1920, projH: 1080, head: 2 } });
    fire("g"); expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "end" } });
  });
  it("shows Highlight board and Outline board in the table projector row", () => {
    const { p, ch } = make();
    const tableRow = [...p.root.querySelectorAll(".rig-row")].find((r) => r.querySelector("b")?.textContent === "table")!;
    expect(tableRow).toBeTruthy();
    const rowBtn = (label: string) => [...tableRow.querySelectorAll("button")].find((b) => b.textContent === label)!;
    const hb = rowBtn("Highlight board");
    const ob = rowBtn("Outline board");
    expect(hb).toBeTruthy();
    expect(ob).toBeTruthy();

    hb.click();
    expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "white", head: 2 } });
    expect(hb.classList.contains("on")).toBe(true);
    hb.click();
    expect(ch.sent.at(-1)).toEqual({ type: "calib", cmd: { kind: "end", head: 2 } });
    expect(hb.classList.contains("on")).toBe(false);

    expect(bus.outline).toBe(false);
    ob.click();
    expect(bus.outline).toBe(true);
    expect(ob.classList.contains("on")).toBe(true);
    ob.click();
    expect(bus.outline).toBe(false);
    expect(ob.classList.contains("on")).toBe(false);
  });
});

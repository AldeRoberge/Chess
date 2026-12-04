import { estimateCalibrationPoses } from "../mapping/poseEstimate";
import { Chess } from "chess.js";
import type { Graph } from "../core/graph";
import { bus } from "../core/bus";
import { extractSurfaces } from "../mapping/planes";
import { runCalibration } from "../mapping/calibrator";
import { runCircleCalibration, type CircleCalibPattern } from "../mapping/circleCalibration";
import { createSpatialTransform, projectorCoverageInCamera, validateAlignmentMm } from "../mapping/spatialMapping";
import { grabSettledFrame } from "../mapping/settledCapture";
import { loadMapping, saveMapping, defaultMapping, type MappingConfig } from "../mapping/store";
import { virtualTable } from "../sim/virtualTable";
import { FRAME_H, FRAME_W } from "../sim/rigs";
import { createCalibrationScene, SIM_PROJECTOR_SIZE } from "../sim/calibrationScene";
import { ProjectorDisplays } from "./projectorDisplays";
import { ProjectorCalibrationView } from "./projectorCalibrationView";
import { AutoAligner } from "./autoAlign";
import { applyH } from "../vision/homography";
import { boardProjection } from "../mapping/boardProjection";
import { boardSeedForCamera } from "../mapping/boardSeed";
import { SQUARE } from "../world/coords";
import { sqIndex, sqName } from "../vision/types";
import { WorldView } from "../world/view";
import { drawTableOverlay } from "../world/overlay";
import { openContextMenu, registerContextMenu, type CtxItem } from "./contextMenu";
import { radioMenu, viewMenu } from "./menus/viewMenu";
import { dueFrame, pixelRatio, setDisplay, viewSettings } from "./viewSettings";
import { PIECE_SETS, pieceImage, pieceSet, setPieceSet } from "./pieceSets";
import { BOARD_THEMES, boardTheme, setBoardTheme } from "./boardThemes";
import { openChannel, type CalibCmd, type InMsg } from "./channel";
import { drawBotAvatar, drawGrabHand } from "./botAvatar";
import { botKnightSvg } from "./botIcon";
import { withIcon } from "./icons";
import type { Tip, TipRow } from "./tooltip";
import { fenPieces, looksLikeStart } from "../plugins/shared";
import { playStatus } from "./playStatus";
import { requestNewGame } from "../chess/savedGame";
import { isLightSquare, pct, pieceLabel, tone } from "../plugins/hover";
import { fmtClock } from "../clock/types";
import { positionAt } from "../remote/protocol";

const o2 = (n: string) => sqIndex(n);
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const copyText = (s: string) => { void navigator.clipboard?.writeText(s).catch(() => {}); };
const downloadText = (name: string, s: string) => {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([s], { type: "text/plain;charset=utf-8" })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const flipped = () => viewSettings().display.flip;
/** Longest the Game board canvas may go without a repaint, so time-based overlay animations keep moving while the position is idle. One display frame at 60 Hz: 33 ms here capped the board's animations at 30 fps. */
const BOARD_HEARTBEAT_MS = 16;
const visSq = (sq: number) => (flipped() ? 63 - sq : sq);
const tableXY = (q: { x: number; y: number }) => (flipped() ? { x: 8 - q.x, y: 8 - q.y } : q);
const GLYPH: Record<string, string> = { wp: "♙", wn: "♘", wb: "♗", wr: "♖", wq: "♕", wk: "♔", bp: "♟", bn: "♞", bb: "♝", br: "♜", bq: "♛", bk: "♚" };

/** The virtual table: play moves with the mouse (a simulated hand carries the piece past the cameras), hover menu buttons to test dwell selection. */
const PROMO = { q: "Queen", r: "Rook", b: "Bishop", n: "Knight" } as const;
const START_N: Record<string, number> = { q: 1, r: 2, b: 2, n: 2, p: 8 };
/** One player row: avatar, name, captured pieces, clock. Chess.com puts one of these above the board and one below. */
const playerRow = () => {
  const row = el("div", "cc-seat");
  const who = el("div", "cc-who");
  who.append(el("b", "cc-name"), el("span", "cc-cap"));
  const clock = el("div", "cc-clock"); clock.hidden = true;
  row.append(el("div", "cc-avatar"), who, clock);
  return row;
};

export class TablePanel {
  root = el("div", "panel table");
  private cv = el("canvas"); private info = el("div", "muted");
  private promo = el("div", "promo");
  private topSeat = playerRow(); private botSeat = playerRow();
  private moves = el("div", "moves");
  private px = 44; private margin = 3; private sel: number | null = null;
  /** A piece being dragged with the mouse (square index), and whether it was already selected when grabbed. */
  private drag: { from: number; was: boolean } | null = null; private suppressClick = false;
  /** Square (0 = a8) under the mouse, or null; the margin ring counts as off the board. */
  private over: number | null = null; private overMargin: { x: number; y: number } | null = null;
  /** Keyboard cursor (0 = a8). Arrows move it; Enter selects or moves. */
  private cursor = 52;
  private pending: { from: string; to: string; choices: ("q" | "r" | "b" | "n")[] } | null = null;
  private flipBtn = withIcon(el("button", "cc-icon", "Flip"), "flip");
  private banner = el("div", "over-banner");
  private playBox = el("div", "play-status");
  private playTitle = el("strong", "", "Getting ready");
  private playDetail = el("span", "", "Waiting for the cameras to see the board.");
  private playKey = "";
  private gameKey = "";
  private caption = el("p", "table-caption");
  private capKey = "";
  /** null follows the live game; a number is the ply being looked at on the scoresheet. */
  private viewPly: number | null = null;

  constructor() {
    this.cv.width = this.cv.height = (8 + this.margin * 2) * this.px;
    this.cv.className = "table-cv"; this.cv.dataset.tipLive = "1"; this.cv.tabIndex = 0;
    this.cv.setAttribute("role", "application");
    this.cv.setAttribute("aria-label", "Chessboard. Arrow keys move the cursor. Enter or Space selects and moves. q, r, b or n chooses a promotion. Flip turns the board so Black plays from the bottom.");
    this.flipBtn.type = "button"; this.flipBtn.dataset.tip = "Flip board"; this.flipBtn.dataset.tipBody = "Turn the board around so Black plays from the bottom.";
    this.flipBtn.onclick = () => { setDisplay({ flip: !flipped() }); this.paintFlip(); this.paintGame(); };
    this.paintFlip();
    const takeback = withIcon(el("button", "cc-icon", "Takeback"), "undo"); takeback.type = "button";
    takeback.dataset.tip = "Takeback"; takeback.dataset.tipBody = "Undo the last move, or cancel a resignation.";
    takeback.onclick = () => { if (virtualTable.takeback()) { this.viewPly = null; this.sel = null; this.pending = null; this.paintPromo(); this.paintGame(); this.paintBoardAria(); } };
    const more = withIcon(el("button", "cc-icon", "More"), "gear"); more.type = "button"; more.setAttribute("aria-haspopup", "menu");
    more.dataset.tip = "More"; more.dataset.tipBody = "Sit at the table, reset, board look, hints, and copying the game.";
    more.onclick = () => { const r = more.getBoundingClientRect(); openContextMenu(r.left, r.bottom + 4, this.moreMenu()); };
    const resignBtn = withIcon(el("button", "resign", "Resign"), "flag"); resignBtn.type = "button";
    resignBtn.dataset.tip = "Resign"; resignBtn.dataset.tipBody = "Give up. The side to move loses.";
    resignBtn.onclick = () => { if (virtualTable.resign(virtualTable.game.turn())) this.paintGame(); };
    const drawBtn = withIcon(el("button", "", "Draw"), "people"); drawBtn.type = "button";
    drawBtn.dataset.tip = "Draw"; drawBtn.dataset.tipBody = "End the game as a draw both sides agreed.";
    drawBtn.onclick = () => { if (virtualTable.agreeDraw()) this.paintGame(); };
    const newBtn = withIcon(el("button", "new-game", "New game"), "refresh"); newBtn.type = "button";
    newBtn.dataset.tip = "New game"; newBtn.dataset.tipBody = "Drop the game in progress and start again from the starting position. Set the pieces up on the real board too.";
    newBtn.onclick = () => this.startFresh();
    const actions = el("div", "cc-actions");
    actions.append(this.flipBtn, takeback, more, el("span", "cc-gap"), newBtn, resignBtn, drawBtn);
    this.moves.tabIndex = 0;
    this.moves.setAttribute("aria-label", "Move list. Left and right arrows step through the game.");
    this.moves.setAttribute("aria-live", "polite");
    this.moves.onkeydown = (e) => {
      if (e.key === "ArrowLeft") { e.preventDefault(); this.stepPly(-1); }
      else if (e.key === "ArrowRight") { e.preventDefault(); this.stepPly(1); }
    };
    this.promo.hidden = true;
    this.banner.hidden = true; this.banner.setAttribute("role", "status");
    this.playBox.dataset.tone = "wait"; this.playBox.setAttribute("role", "status"); this.playBox.append(this.playTitle, this.playDetail);
    this.caption.hidden = true; this.caption.setAttribute("aria-live", "polite");
    // Two columns: the board with its player rows, and the status, actions and moves. In a narrow dock both are display:contents (one stacked column); in the wide simple view they sit side by side and the board is sized to the height (style.css).
    const boardCol = el("div", "cc-board"), sideCol = el("div", "cc-side");
    const cvFrame = el("div", "cc-cv"); cvFrame.append(this.cv); // on phones this frame crops the empty table margin so the squares are big enough to tap (style.css)
    boardCol.append(this.topSeat, cvFrame, this.botSeat);
    sideCol.append(this.caption, this.playBox, actions, this.banner, this.promo, this.moves, this.info);
    this.root.append(boardCol, sideCol);
    this.info.textContent = "Click a piece, then a square. Hover a menu button to test dwell selection. Arrow keys and Enter play too. [ and ] step through the moves.";
    const pos = (e: MouseEvent) => { const r = this.cv.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * (8 + 2 * this.margin) - this.margin, y: ((e.clientY - r.top) / r.height) * (8 + 2 * this.margin) - this.margin }; };
    this.cv.onmousemove = (e) => {
      let q = tableXY(pos(e));
      const c = Math.floor(q.x), r = Math.floor(q.y); this.over = c >= 0 && c < 8 && r >= 0 && r < 8 ? r * 8 + c : null; this.overMargin = this.over === null ? q : null;
      if (this.drag && this.over !== null && this.over !== this.drag.from) {
        const from = sqName(this.drag.from), to = sqName(this.over);
        if (virtualTable.game.moves({ verbose: true }).some((m) => m.from === from && m.to === to)) q = { x: (this.over % 8) + 0.5, y: Math.floor(this.over / 8) + 0.5 };
      }
      virtualTable.pointer = q;
      if (virtualTable.hoverHand && !virtualTable.busy) { virtualTable.hand = { ...virtualTable.pointer }; virtualTable.carried = null; virtualTable.setHoverHand(); }
    };
    this.cv.onmousedown = (e) => {
      this.suppressClick = false;
      if (this.takeover()) { this.suppressClick = true; return; } // two bots are playing: the click asks to take control instead of moving a piece
      virtualTable.pointerDown = true;
      const p = tableXY(pos(e)), c = Math.floor(p.x), r = Math.floor(p.y), pc = c >= 0 && c < 8 && r >= 0 && r < 8 ? virtualTable.game.board()[r][c] : null;
      if (pc && !virtualTable.busy && pc.color === virtualTable.game.turn() && this.sideOk(pc.color)) { this.drag = { from: r * 8 + c, was: this.sel === r * 8 + c }; this.sel = r * 8 + c; this.paintBoardAria(); } // grab: drag it to a square, or release to keep it selected
    };
    this.cv.onmouseup = (e) => {
      virtualTable.pointerDown = false;
      const d = this.drag; this.drag = null;
      if (!d) return;
      const p = tableXY(pos(e)), c = Math.floor(p.x), r = Math.floor(p.y), to = c >= 0 && c < 8 && r >= 0 && r < 8 ? r * 8 + c : null;
      this.suppressClick = true; // the mouseup handled it; the click that follows must not act again
      if (to === null) { this.sel = null; return; }
      if (to === d.from) { this.sel = d.was ? null : to; return; } // released where it started: a plain click toggles the selection
      this.tryMove(d.from, to);
    };
    this.cv.onmouseleave = () => { virtualTable.pointer = null; virtualTable.pointerDown = false; this.drag = null; this.over = null; this.overMargin = null; if (virtualTable.hoverHand && !virtualTable.busy) virtualTable.hand = null; };
    this.cv.onclick = (e) => {
      if (this.suppressClick) { this.suppressClick = false; return; }
      const p = tableXY(pos(e)); const c = Math.floor(p.x), r = Math.floor(p.y);
      if (c < 0 || c > 7 || r < 0 || r > 7) return;
      this.act(r * 8 + c);
    };
    this.cv.onkeydown = (e) => {
      if (this.pending && "qrbn".includes(e.key) && this.pending.choices.includes(e.key as "q")) {
        e.preventDefault(); this.commit(this.pending.from + this.pending.to + e.key); return;
      }
      const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      let d = step[e.key];
      if (d) {
        e.preventDefault();
        if (flipped()) d = [-d[0], -d[1]];
        const c = Math.min(7, Math.max(0, (this.cursor % 8) + d[0])), r = Math.min(7, Math.max(0, Math.floor(this.cursor / 8) + d[1]));
        this.cursor = r * 8 + c; this.over = this.cursor; return;
      }
      if (e.key === "[" || e.key === "]") { e.preventDefault(); this.stepPly(e.key === "[" ? -1 : 1); return; }
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      if (this.takeover()) return;
      this.act(this.cursor);
    };
  }

  /** A move is allowed once the director (if any) has opened the game, and never for the colour Stockfish is playing. */
  private sideOk(color: "w" | "b") {
    if (virtualTable.over || this.viewPly !== null) return false;
    const d = bus.director;
    if (d && d.phase !== "game") return false;
    return bus.botColor !== color;
  }

  private act(i: number) {
    const r = Math.floor(i / 8), c = i % 8, pc = virtualTable.game.board()[r][c];
    if (this.sel === null) { if (pc && !virtualTable.busy && pc.color === virtualTable.game.turn() && this.sideOk(pc.color)) this.sel = i; this.paintBoardAria(); return; }
    if (this.sel === i) { this.sel = null; this.paintBoardAria(); return; }
    this.tryMove(this.sel, i);
  }

  private tryMove(fromSq: number, toSq: number) {
    const from = sqName(fromSq), to = sqName(toSq);
    const ms = virtualTable.game.moves({ verbose: true }).filter((x) => x.from === from && x.to === to);
    if (!ms.length || !this.sideOk(virtualTable.game.turn())) { this.sel = null; this.pending = null; this.paintPromo(); this.paintBoardAria(); return; }
    const choices = [...new Set(ms.map((m) => m.promotion).filter((p): p is "q" | "r" | "b" | "n" => !!p))];
    if (choices.length > 1) { this.pending = { from, to, choices }; this.sel = null; this.paintPromo(); this.paintBoardAria(); return; }
    this.commit(from + to + (choices[0] ?? ""));
  }

  private commit(uci: string) {
    virtualTable.play(uci, performance.now());
    this.sel = null; this.pending = null; this.viewPly = null; this.paintPromo(); this.paintBoardAria();
  }

  private paintPromo() {
    this.promo.replaceChildren();
    const p = this.pending; this.promo.hidden = !p; if (!p) return;
    this.promo.append(el("span", "", "Promote to"));
    for (const ch of p.choices) {
      const b = withIcon(el("button", "", `${PROMO[ch]} (${ch})`), ({ q: "queen", r: "rook", b: "bishop", n: "knight" } as Record<string, string>)[ch]); b.type = "button";
      b.onclick = () => this.commit(p.from + p.to + ch);
      this.promo.append(b);
    }
  }

  /** Table, board and sharing controls. The bar keeps only the moves you make during a game. */
  private moreMenu(): CtxItem[] {
    return [
      { kind: "submenu", label: "Table", icon: "table", items: () => [
        { kind: "toggle", label: "Sit down", icon: "people", hint: "Seats or removes the virtual player, so the cameras and tracking see a person at the table.", get: () => virtualTable.seated, set: (v) => { virtualTable.seated = v; this.seatCb(v); } },
        { kind: "toggle", label: "Hover hand", icon: "hand", hint: "Hold a simulated hand over the board under your mouse, to test what the cameras do when squares are covered.", get: () => virtualTable.hoverHand, set: (v) => { virtualTable.hoverHand = v; if (!v && !virtualTable.busy) virtualTable.hand = null; } },
        { kind: "action", label: "Reset table", icon: "refresh", hint: "Puts every piece back on its starting square.", run: () => this.startFresh() },
      ] },
      { kind: "submenu", label: "Board", icon: "board", items: () => [
        { kind: "toggle", label: "Hints", icon: "spark", hint: "Show or hide the engine's suggested move on the board.", get: () => viewSettings().display.hints, set: (v) => setDisplay({ hints: v }) },
        { kind: "toggle", label: "Legal dots", icon: "board", hint: "Show or hide dots on the squares a selected piece can move to.", get: () => viewSettings().display.legalMoves, set: (v) => setDisplay({ legalMoves: v }) },
        radioMenu("Board look", BOARD_THEMES.map((t) => ({ value: t.id, label: t.name })), () => boardTheme().id, setBoardTheme),
        radioMenu("Piece set", PIECE_SETS.map((s) => ({ value: s.id, label: s.name })), () => pieceSet().id, setPieceSet),
      ] },
      { kind: "submenu", label: "Share", icon: "export", items: () => [
        { kind: "action", label: "Copy PGN", icon: "copy", hint: "Copy the game in PGN, the usual way to save or share a chess game.", run: () => copyText(virtualTable.game.pgn()) },
        { kind: "action", label: "Copy FEN", icon: "copy", hint: "Copy the current position as FEN, so you can paste it into an analysis board.", run: () => copyText(virtualTable.game.fen()) },
        { kind: "action", label: "Download PGN", icon: "export", hint: "Save the game as a PGN file, so it does not vanish when you leave.", run: () => downloadText("chess-xp.pgn", virtualTable.game.pgn()) },
      ] },
    ];
  }

  /** A move the cameras accepted that the on-screen board has not caught up with yet. */
  private adoptTracked() {
    const g = bus.game;
    if (!g || virtualTable.busy || this.viewPly !== null) return;
    if (g.status !== "synced" && g.status !== "moved") return;
    if (g.history.length <= virtualTable.game.history().length) return;
    const next = new Chess();
    for (const m of g.history) { try { if (!next.move(m)) return; } catch { return; } }
    virtualTable.game = next;
  }

  private paintPlay() {
    const b = bus.board, g = bus.game;
    const n = playStatus({
      cameras: bus.cameras.length,
      board: b ? { settled: b.settled, handOver: b.handOver, cams: b.cams } : null,
      startPosition: looksLikeStart(b),
      game: g ? { status: g.status, ply: g.ply, turn: g.turn, over: g.over, history: g.history, lifted: g.lifted } : null,
      phase: bus.director?.phase ?? null,
      botColor: bus.botColor,
      hint: bus.engineHint,
    });
    const key = n.tone + n.title + n.detail;
    if (key === this.playKey) return;
    this.playKey = key;
    this.playBox.dataset.tone = n.tone;
    this.playTitle.textContent = n.title;
    this.playDetail.textContent = n.detail;
  }

  /** Newest narration line under the board, so a loud room still has the words. */
  private paintCaption() {
    const line = bus.lines.at(-1);
    const key = line ? `${line.t}|${line.name}|${line.text}` : "";
    if (key === this.capKey) return;
    this.capKey = key;
    if (!line) { this.caption.hidden = true; this.caption.textContent = ""; return; }
    this.caption.hidden = false;
    this.caption.textContent = `${line.name}: ${line.text}`;
  }

  /** Step one ply on the scoresheet. dir -1 is back, +1 is forward onto live. */
  private stepPly(dir: -1 | 1) {
    const n = virtualTable.game.history().length;
    if (!n) return;
    const at = this.viewPly ?? n;
    this.viewPly = dir < 0 ? Math.max(1, at - 1) : at + 1 >= n ? null : at + 1;
    this.paintGame(); this.paintBoardAria();
  }

  /** Name, captured pieces and clock for the side sitting at one end of the board. */
  private paintSide(row: HTMLElement, color: "w" | "b", captured: string) {
    const g = virtualTable.game, end = virtualTable.ended, over = !!end || g.isGameOver();
    const toMove = !over && this.viewPly === null && g.turn() === color;
    const bot = bus.botColor === color;
    row.dataset.color = color;
    row.classList.toggle("to-move", toMove);
    const avatar = row.querySelector<HTMLElement>(".cc-avatar")!;
    if (bot) { if (avatar.dataset.bot !== "1") { avatar.dataset.bot = "1"; avatar.innerHTML = botKnightSvg(true, 42); avatar.setAttribute("role", "img"); avatar.setAttribute("aria-label", "Stockfish"); } }
    else if (avatar.dataset.bot === "1" || avatar.textContent !== (color === "w" ? "W" : "B")) { delete avatar.dataset.bot; avatar.removeAttribute("role"); avatar.removeAttribute("aria-label"); avatar.textContent = color === "w" ? "W" : "B"; }
    row.querySelector(".cc-name")!.textContent = bot ? (bus.director?.elo ? `Stockfish ${bus.director.elo}` : "Stockfish") : (color === "w" ? "White" : "Black");
    row.querySelector(".cc-cap")!.textContent = captured || (toMove ? "to move" : "");
    const clock = row.querySelector<HTMLElement>(".cc-clock")!, c = bus.clock;
    if (!c) { clock.hidden = true; return; }
    const ms = color === "w" ? c.white.ms : c.black.ms;
    clock.hidden = false; clock.textContent = fmtClock(ms);
    const running = !over && this.viewPly === null && (c.running === color || (c.running == null && toMove));
    clock.classList.toggle("run", running); clock.classList.toggle("low", running && ms < 20_000);
  }

  /** Players above and below the board, the move list, and the result when the game is over. */
  private paintGame() {
    const g = virtualTable.game, hist = g.history(), end = virtualTable.ended;
    const missing = (color: "w" | "b") => {
      const have: Record<string, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 };
      for (const row of g.board()) for (const p of row) if (p && p.color === color && p.type !== "k") have[p.type]++;
      const glyph = color === "w" ? { q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" } : { q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
      let s = "";
      for (const t of ["q", "r", "b", "n", "p"] as const) for (let i = 0; i < START_N[t] - (have[t] ?? 0); i++) s += glyph[t];
      return s;
    };
    const turn = end?.kind === "resign" ? (end.color === "w" ? "Black wins" : "White wins") : end?.kind === "draw" || g.isDraw() ? "Draw" : g.isCheckmate() ? (g.turn() === "w" ? "Black wins" : "White wins") : `${g.turn() === "w" ? "White" : "Black"} to move`;
    const clk = bus.clock ? `${fmtClock(bus.clock.white.ms)}|${fmtClock(bus.clock.black.ms)}|${bus.clock.running}` : "";
    const taken = `${missing("w")}|${missing("b")}`;
    const top: "w" | "b" = flipped() ? "w" : "b";
    const key = `${turn}|${clk}|${hist.join(" ")}|${taken}|${this.viewPly ?? "live"}|${end?.kind ?? ""}|${top}|${bus.botColor ?? ""}|${bus.director?.elo ?? ""}`;
    if (key === this.gameKey) return;
    this.gameKey = key;
    this.boardSig = null; // the board canvas shows the position too, so it repaints with the move list
    this.paintSide(this.topSeat, top, missing(top === "w" ? "b" : "w"));
    this.paintSide(this.botSeat, top === "w" ? "b" : "w", missing(top === "w" ? "w" : "b"));
    const head = el("div", "cc-moves-head"); head.append(el("span", "", "Moves"));
    if (hist.length) {
      const live = withIcon(el("button", this.viewPly === null ? "on" : "", "Live"), "live"); live.type = "button";
      live.setAttribute("aria-label", "Follow the live game"); live.setAttribute("aria-pressed", String(this.viewPly === null));
      live.onclick = () => { this.viewPly = null; this.paintGame(); this.paintBoardAria(); };
      head.append(live);
    }
    const table = el("table", "cc-sheet"), body = el("tbody");
    for (let i = 0; i < hist.length; i += 2) {
      const tr = el("tr"); tr.append(el("th", "", String(i / 2 + 1)));
      const cell = (san: string, ply: number, side: "White" | "Black") => {
        const td = el("td"), b = withIcon(el("button", "", san), "pawn", 12); b.type = "button";
        b.setAttribute("aria-label", `Move ${i / 2 + 1}, ${side} ${san}: show this position`);
        if (this.viewPly === ply) { b.classList.add("on"); b.setAttribute("aria-current", "true"); }
        b.onclick = () => { this.viewPly = ply; this.paintGame(); this.paintBoardAria(); };
        td.append(b); return td;
      };
      tr.append(cell(hist[i], i + 1, "White"));
      tr.append(hist[i + 1] ? cell(hist[i + 1], i + 2, "Black") : el("td"));
      body.append(tr);
    }
    table.append(body);
    this.moves.replaceChildren(head, hist.length ? table : el("p", "cc-empty", "No moves yet"));
    if (!virtualTable.over) { this.banner.hidden = true; this.banner.replaceChildren(); return; }
    this.banner.hidden = false;
    const msg = el("span", "over-msg", turn);
    const rematch = withIcon(el("button", "", "Rematch"), "undo"); rematch.type = "button";
    rematch.onclick = () => this.startFresh();
    this.banner.replaceChildren(msg, rematch);
  }
  /** Puts every piece back, clears a resignation or an agreed draw, and drops the stored game so a restart does not bring it back. */
  private startFresh() {
    requestNewGame();
    this.pending = null; this.viewPly = null; this.sel = null; this.drag = null;
    this.paintPromo(); this.banner.hidden = true; this.banner.replaceChildren(); virtualTable.reset(); this.paintGame(); this.paintBoardAria();
  }
  private paintFlip() {
    const on = flipped();
    this.flipBtn.classList.toggle("on", on);
    this.flipBtn.setAttribute("aria-pressed", on ? "true" : "false");
  }
  private paintBoardAria() {
    const base = "Chessboard. Arrow keys move the cursor. Enter or Space selects and moves. q, r, b or n chooses a promotion. Flip turns the board so Black plays from the bottom.";
    if (this.sel === null || this.viewPly !== null) { this.cv.setAttribute("aria-label", base); return; }
    const from = sqName(this.sel);
    const dest = virtualTable.game.moves({ verbose: true }).filter((m) => m.from === from).map((m) => m.to);
    this.cv.setAttribute("aria-label", dest.length ? `${base} ${from} selected. Legal squares: ${dest.join(", ")}.` : `${base} ${from} selected.`);
  }
  seatCb: (seated: boolean) => void = () => {};
  /** Called on every press on the table; return true when it was used up (e.g. to offer taking over from the AI players), so no piece is grabbed. */
  takeover: () => boolean = () => false;

  /** Hover card for the virtual table: what is on the square, what the cameras and tracker think, and what every colour on it means. */
  tips = (e: Element): Tip | null => {
    if (e !== this.cv) return null;
    const g = bus.game, d = bus.director, b = bus.board;
    if (this.over === null) {
      const m = this.overMargin, btn = d?.phase === "menu" && m ? d.menu.find((x) => Math.hypot(x.x - (m.x + 0), x.y - m.y) <= x.r) : null;
      if (btn) return { title: btn.label, tag: "menu button", color: "#8caaff", body: "A projected button. Hold a hand over it until the ring fills to select it.", rows: [{ label: "Dwell progress", value: pct(d!.progress[btn.id] ?? 0), bar: d!.progress[btn.id] ?? 0 }] };
      return { title: "Table edge", tag: "virtual table", color: "#8caaff", body: "Outside the board. Menu buttons and the simulated arms appear here.", rows: [{ label: "Phase", value: d?.phase ?? "idle" }, ...(virtualTable.hand ? [{ label: "Hand", value: virtualTable.carried !== null ? "carrying a piece" : "over the table" }] : [])] };
    }
    const sq = this.over, name = sqName(sq), r = Math.floor(sq / 8), c = sq % 8;
    const real = virtualTable.game.board()[r][c], realCh = real ? (real.color === "w" ? real.type.toUpperCase() : real.type) : null;
    const tracked = fenPieces(g?.fen)[sq] ?? null;
    const rows: TipRow[] = [{ label: "On the table", value: pieceLabel(realCh) }];
    if (g) rows.push({ label: "Tracker thinks", value: pieceLabel(tracked), tone: (tracked ?? null) === realCh ? "ok" : "bad" });
    if (b) {
      const occ = b.occ[sq], seen = occ > 0.5, white = b.white[sq];
      rows.push({ label: "Cameras see", value: seen ? `a ${white > 0.5 ? "white" : "black"} piece` : "empty", bar: b.conf[sq], tone: tone(b.conf[sq]) });
    } else rows.push({ label: "Cameras see", value: "no reading yet", tone: "warn" });
    // Every colour on this square, with its reason.
    const why: string[] = [];
    const mark = (label: string, value: string, t?: TipRow["tone"]) => rows.push({ label, value, tone: t });
    if (this.sel === sq) { mark("Yellow", "your selected piece", "warn"); why.push("Yellow: the piece you clicked; click a highlighted square to move it."); }
    if (g?.lifted === name) { mark("Amber", "piece picked up", "warn"); why.push("Amber: the tracker saw this piece leave its square."); }
    if (g?.last && o2(g.last.from) === sq) { mark("Blue", "last move started here", "ok"); why.push("Blue: the last move the tracker confirmed."); }
    if (g?.last && o2(g.last.to) === sq) { mark("Blue", "last move ended here", "ok"); }
    if (g?.status === "illegal" && g.diff.includes(sq)) { mark("Red outline", "cameras ≠ expected", "bad"); why.push(`Red outline: the cameras disagree with the position the tracker expects here, so it flags the position illegal (${g.diff.length} squares disagree). Usually the cameras are not calibrated or are not seeing the board yet.`); }
    if (bus.engineHint && (bus.engineHint.from === name || bus.engineHint.to === name)) { mark("Green", bus.engineHint.from === name ? "engine move: pick up here" : "engine move: put down here", "ok"); why.push("Green: Stockfish's move. Play it on the board for the engine."); }
    if (this.sel !== null && viewSettings().display.legalMoves && virtualTable.game.moves({ verbose: true }).some((m) => m.from === sqName(this.sel!) && m.to === name)) { mark("Dot", "legal move for the selected piece"); }
    if (g) rows.push({ label: "Tracker status", value: g.status, tone: g.status === "illegal" ? "bad" : g.status === "synced" ? "ok" : "warn" });
    return {
      title: name, tag: `${isLightSquare(sq) ? "light" : "dark"} square · virtual table`, color: "#ffe45c",
      body: why.length ? why.join(" ") : real ? `A ${pieceLabel(realCh)} stands here. No overlay colours on this square.` : "Empty square. No overlay colours on this square.",
      rows, hint: this.sel === null ? "Click a piece to select it" : "Click a square to move there",
    };
  };

  /** Top-down view of both arms: sleeve, forearm, palm and fingers, higher parts drawn on top. */
  private drawArms(c: CanvasRenderingContext2D, px: number) {
    const caps = virtualTable.arms().flatMap((a) => a.capsules).sort((a, b) => a.a[1] + a.b[1] - (b.a[1] + b.b[1]));
    c.lineCap = "round";
    const to = (p: [number, number, number]) => { const q = tableXY({ x: p[0] / SQUARE + 4, y: p[2] / SQUARE + 4 }); return [q.x * px, q.y * px]; };
    for (const k of caps) {
      const [x0, y0] = to(k.a), [x1, y1] = to(k.b);
      c.strokeStyle = k.tone < 150 ? "rgba(58,74,99,.82)" : "rgba(226,170,138,.9)"; c.lineWidth = (2 * k.r * px) / SQUARE;
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    }
    c.lineCap = "butt";
  }

  private lastFrame = -1e9;
  /** What the board canvas was last drawn from. null forces a repaint (the moves or the position changed). */
  private boardSig: unknown[] | null = null;
  private boardAt = -1e9;
  frame(now: number) {
    const vs = viewSettings(), disp = vs.display;
    if (!dueFrame(now, this.lastFrame, vs.render.fps)) return;
    this.lastFrame = now;
    this.adoptTracked();
    this.paintFlip(); this.paintPlay(); this.paintCaption(); this.paintGame(); this.paintBoardAria();
    // The canvas repaints only when something it shows has changed. Time-based animations (dwell rings, the bot's pulse) still refresh every BOARD_HEARTBEAT_MS.
    const sig: unknown[] = [bus.game, bus.director, bus.board, bus.engineHint, bus.insight, bus.clockView, bus.pieceView, bus.outline, bus.reconcile, bus.botColor, virtualTable.game, virtualTable.hand, virtualTable.carried, virtualTable.pointer, virtualTable.busy, this.sel, this.cursor, this.over, this.drag, this.viewPly, this.pending, this.px, this.margin, disp, vs.render.scale, boardTheme(), flipped()];
    const prev = this.boardSig;
    if (prev && prev.length === sig.length && sig.every((v, i) => v === prev[i]) && now - this.boardAt < BOARD_HEARTBEAT_MS) { this.paintInfo(); return; }
    this.boardSig = sig; this.boardAt = now;
    const c = this.cv.getContext("2d")!, px = this.px, m = this.margin, th = boardTheme();
    const k = pixelRatio(vs.render.scale), side = Math.round((8 + m * 2) * px * k); // backing resolution only: CSS keeps the canvas at 100% width
    if (this.cv.width !== side) this.cv.width = this.cv.height = side;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.fillStyle = th.surround; c.fillRect(0, 0, (8 + m * 2) * px, (8 + m * 2) * px);
    c.save(); c.translate(m * px, m * px);
    const live = this.viewPly === null;
    const b = live ? virtualTable.game.board() : new Chess(positionAt(virtualTable.game.history(), this.viewPly!).fen).board();
    for (let i = 0; i < 64; i++) { c.fillStyle = ((i % 8) + Math.floor(i / 8)) % 2 ? th.dark : th.light; c.fillRect((i % 8) * px, Math.floor(i / 8) * px, px, px); }
    if (live && this.sel !== null) { const v = visSq(this.sel); c.fillStyle = th.hi; c.fillRect((v % 8) * px, Math.floor(v / 8) * px, px, px); }
    if (this.cursor !== null) { const v = visSq(this.cursor); c.strokeStyle = "rgba(255,228,92,.95)"; c.lineWidth = 2; c.strokeRect((v % 8) * px + 2, Math.floor(v / 8) * px + 2, px - 4, px - 4); }
    c.restore();
    const ov = { game: bus.game, director: bus.director, hint: bus.engineHint, insight: bus.insight, clock: bus.clockView, pieces: bus.pieceView, outline: bus.outline, reconcile: bus.reconcile, lastMove: disp.lastMove, hints: disp.hints, flip: disp.flip };
    drawTableOverlay(c, px, m, ov, now / 1000, false, "under"); // square tints sit under the pieces
    c.save(); c.translate(m * px, m * px);
    c.font = `700 ${px * 0.28}px Arial, sans-serif`; c.textBaseline = "top"; c.textAlign = "left"; c.lineWidth = Math.max(2, px * 0.06); c.strokeStyle = "rgba(0,0,0,.75)"; c.fillStyle = "#f7f4ee";
    for (let k = 0; k < (disp.coords ? 8 : 0); k++) {
      const rank = flipped() ? k + 1 : 8 - k, file = flipped() ? "hgfedcba"[k] : "abcdefgh"[k];
      c.textAlign = "left"; c.strokeText(String(rank), 0.08 * px, k * px + 0.06 * px); c.fillText(String(rank), 0.08 * px, k * px + 0.06 * px);
      c.textAlign = "right"; c.textBaseline = "bottom"; c.strokeText(file, (k + 1) * px - 0.08 * px, 8 * px - 0.04 * px); c.fillText(file, (k + 1) * px - 0.08 * px, 8 * px - 0.04 * px); c.textBaseline = "top";
    }
    if (live && this.sel !== null && disp.legalMoves) {
      const from = sqName(this.sel);
      for (const mv of virtualTable.game.moves({ verbose: true }).filter((x) => x.from === from)) {
        const i = visSq((8 - Number(mv.to[1])) * 8 + (mv.to.charCodeAt(0) - 97)), cx = ((i % 8) + 0.5) * px, cy = (Math.floor(i / 8) + 0.5) * px;
        c.fillStyle = "rgba(12,16,24,.62)"; c.beginPath();
        if (mv.captured || mv.flags.includes("e")) { c.arc(cx, cy, px * 0.46, 0, 7); c.arc(cx, cy, px * 0.34, 0, 7, true); } else c.arc(cx, cy, px * 0.22, 0, 7);
        c.fill();
      }
    }
    if (live && this.drag && this.over !== null && this.over !== this.drag.from) {
      const from = sqName(this.drag.from), to = sqName(this.over);
      if (virtualTable.game.moves({ verbose: true }).some((mv) => mv.from === from && mv.to === to)) {
        const v = visSq(this.over); c.fillStyle = "rgba(116,240,179,.38)"; c.fillRect((v % 8) * px, Math.floor(v / 8) * px, px, px);
      }
    }
    c.font = `${px * 0.82}px "Segoe UI Symbol", serif`; c.textAlign = "center"; c.textBaseline = "middle";
    b.forEach((row, r) => row.forEach((p, col) => {
      if (!p || (live && (virtualTable.carried === r * 8 + col || this.drag?.from === r * 8 + col)) || bus.pieceView) return; // projected pieces come with the overlay
      const v = visSq(r * 8 + col), x = (v % 8) * px, y = Math.floor(v / 8) * px;
      const img = pieceImage(p.color + p.type);
      if (img) { c.drawImage(img, x, y, px, px); return; }
      const g = GLYPH["b" + p.type]; c.fillStyle = p.color === "w" ? "#fdfdfd" : "#262421"; c.strokeStyle = p.color === "w" ? "#3b3a37" : "#0d0d0d"; c.lineWidth = p.color === "w" ? 2.2 : 1.2; c.strokeText(g, x + 0.5 * px, y + 0.55 * px); c.fillText(g, x + 0.5 * px, y + 0.55 * px);
    }));
    if (bus.botColor) {
      const look = virtualTable.hand, side = flipped() ? (bus.botColor === "b" ? "w" : "b") : bus.botColor;
      drawBotAvatar(c, px, side, virtualTable.busy || !!bus.engineHint, look ? tableXY(look) : null, now / 1000, bus.director?.elo);
    }
    this.drawArms(c, px);
    const lifted = (sq: number | null, x: number, y: number, hand: "me" | "bot") => { // a piece in a hand, raised and shadowed
      const p = sq === null ? null : b[Math.floor(sq / 8)][sq % 8]; if (!p) return;
      c.fillStyle = "rgba(0,0,0,.25)"; c.beginPath(); c.ellipse(x * px + 4, y * px + px * 0.4, px * 0.32, px * 0.14, 0, 0, 7); c.fill();
      const img = pieceImage(p.color + p.type), s = px * 1.12;
      if (img) c.drawImage(img, x * px - s / 2, y * px - s / 2 - 6, s, s);
      else { c.font = `${px * 0.9}px "Segoe UI Symbol", serif`; c.fillStyle = p.color === "w" ? "#fdfdfd" : "#262421"; c.fillText(GLYPH["b" + p.type], x * px, y * px - 4); }
      drawGrabHand(c, x * px, y * px - px * 0.3, px, hand === "bot" ? bus.botColor === "b" : false);
    };
    if (live && virtualTable.carried !== null && virtualTable.hand) { const h = tableXY(virtualTable.hand); lifted(virtualTable.carried, h.x, h.y, "bot"); }
    if (live && this.drag && virtualTable.pointer) { const h = tableXY(virtualTable.pointer); lifted(this.drag.from, h.x, h.y, "me"); }
    if (this.over !== null) { const v = visSq(this.over); c.strokeStyle = "rgba(255,255,255,.9)"; c.lineWidth = 2; c.strokeRect((v % 8) * px + 1, Math.floor(v / 8) * px + 1, px - 2, px - 2); }
    c.restore();
    drawTableOverlay(c, px, m, ov, now / 1000, false, "over");
    this.paintInfo();
  }
  /** The one-line status under the board (phase, tracker, cameras). */
  private paintInfo() {
    const g = bus.game, d = bus.director;
    const cams = bus.cameras.map((c) => `Camera ${c.id} is ${c.online ? "online" : "offline"}`).join(", ");
    this.info.textContent = `${d?.phase ?? "idle"}${d?.mode ? ` · ${d.mode === "engine" ? `Stockfish ${d.elo}` : "2 players"}` : ""} · tracker: ${g?.status ?? "—"}${g?.history.length ? ` · ${g.history.slice(-6).join(" ")}` : ""}${cams ? ` · ${cams}` : ""}`;
  }
}

/** 3D simulation + projection mapping: scan import, projector rig, auto-calibration, output windows. */
export class WorldPanel {
  root = el("div", "panel world");
  /** Built on first use: until the 3D tab is opened there is no WebGL context at all. */
  private _view: WorldView | null = null;
  get view(): WorldView {
    if (!this._view) { const v = this._view = new WorldView(this.cv, this.cfg); v.showFrusta = viewSettings().display.frusta; if (this.showProjection) { v.showProjection = true; v.setMapping(this.cfg); } }
    return this._view;
  }
  cfg: MappingConfig = loadMapping();
  private cv = el("canvas", "world-cv");
  private status = el("div", "muted");
  private projSize = new Map<number, { w: number; h: number }>();
  private liveOutputs = new Set<number>();
  private ch = openChannel();
  private wins = new Map<number, Window | null>();
  private displays = new ProjectorDisplays(() => this.cfg.projectors.map(p => p.id));

  constructor(private graph: Graph) {
    const bar = el("div", "bar");
    const frusta = this.toggle("Projector frusta", viewSettings().display.frusta, (v) => { setDisplay({ frusta: v }); if (this._view) this._view.showFrusta = v; });
    const proj = this.toggle("Projected content", false, (v) => { this.showProjection = v; if (this._view) { this._view.showProjection = v; this._view.setMapping(this.cfg); } });
    const extras = this.toggle("Room and people", false, (v) => this.view.setExtras(v));
    const setOutline = (v: boolean) => { bus.outline = v; const inp = outline.querySelector("input"); if (inp) inp.checked = v; this.status.textContent = v ? "Board outline enabled." : "Board outline hidden."; };
    const outline = this.toggle("Outline board", bus.outline, setOutline);
    outline.dataset.tipKeys = "O"; outline.dataset.tipBody = "Draws a glowing frame around the board in the 3D view and live projector output.";
    let highlightOn = false, gridOn = false;
    const syncModeButtons = () => { highlightBoard.classList.toggle("on", highlightOn); tableGrid.classList.toggle("on", gridOn); };
    const highlightBoard = withIcon(el("button", "", "Highlight board"), "sun");
    highlightBoard.dataset.tip = "Highlight board"; highlightBoard.dataset.tipKeys = "H";
    highlightBoard.dataset.tipBody = "Illuminates the detected board in white (or the table projector if uncalibrated).";
    highlightBoard.onclick = () => {
      highlightOn = !highlightOn; if (highlightOn) gridOn = false; syncModeButtons();
      if (!highlightOn) { this.calib({ kind: "end" }); this.status.textContent = "Returned projectors to live scene."; return; }
      let sent = 0;
      this.cfg.projectors.forEach((p, i) => {
        const cal = this.cfg.calibration[p.id];
        if (cal?.boardToProj?.length === 9) {
          const ps = cal.projSize ?? this.projSize.get(i) ?? { w: 1280, h: 720 };
          this.calib({ kind: "boardhighlight", boardToProj: cal.boardToProj, projW: ps.w, projH: ps.h, head: i });
          sent++;
        }
      });
      if (!sent) {
        const tableIdx = this.cfg.projectors.findIndex(p => p.id === "table");
        this.calib(tableIdx >= 0 ? { kind: "white", head: tableIdx } : { kind: "white" });
        this.status.textContent = "Highlighting board (white light; run Auto-calibrate to mask strictly to the board).";
      } else this.status.textContent = `Highlighting detected board on ${sent} projector${sent > 1 ? "s" : ""}.`;
    };
    const tableGrid = withIcon(el("button", "", "Detected table (grid)"), "grid");
    tableGrid.dataset.tip = "Show detected table (grid)"; tableGrid.dataset.tipKeys = "G";
    tableGrid.dataset.tipBody = "Projects the detected 8x8 board/table grid onto calibrated projectors.";
    tableGrid.onclick = () => {
      gridOn = !gridOn; if (gridOn) highlightOn = false;
      if (!gridOn) { syncModeButtons(); this.calib({ kind: "end" }); this.status.textContent = "Returned projectors to live scene."; return; }
      let sent = 0;
      this.cfg.projectors.forEach((p, i) => {
        const cal = this.cfg.calibration[p.id];
        if (cal?.boardToProj?.length === 9) {
          const ps = cal.projSize ?? this.projSize.get(i) ?? { w: 1280, h: 720 };
          this.calib({ kind: "boardgrid", boardToProj: cal.boardToProj, projW: ps.w, projH: ps.h, head: i });
          sent++;
        }
      });
      if (!sent) {
        gridOn = false; syncModeButtons();
        this.status.textContent = "No detected table grid yet. Run Auto-calibrate and apply board corners first.";
      } else {
        syncModeButtons();
        this.status.textContent = `Showing detected table grid on ${sent} projector${sent > 1 ? "s" : ""}.`;
      }
    };
    const scan = withIcon(el("label", "btn", "Import room scan (.glb/.obj)"), "open"); scan.dataset.tip = "Import room scan"; scan.dataset.tipBody = "Loads a 3D scan of the room, finds the flat surfaces (table, walls, floor) and maps the projectors onto them."; scan.dataset.tipTag = "file .glb · .obj"; const file = el("input"); file.type = "file"; file.accept = ".glb,.gltf,.obj"; file.hidden = true; scan.append(file);
    file.onchange = () => file.files?.[0] && void this.importScan(file.files[0]);
    const reset = withIcon(el("button", "", "Default room"), "room"); reset.dataset.tip = "Default room"; reset.dataset.tipBody = "Forgets the imported scan and projector poses and goes back to the built-in room."; reset.dataset.tipTag = "resets mapping"; reset.onclick = () => { this.cfg = defaultMapping(); this.apply(); };
    const blackout = withIcon(el("button", "", "Blackout"), "pause"); blackout.dataset.tip = "Blackout"; blackout.dataset.tipBody = "Puts every projector on black so the room can go dark without closing the windows."; blackout.onclick = () => { highlightOn = false; gridOn = false; syncModeButtons(); this.calib({ kind: "black" }); };
    const allLive = withIcon(el("button", "", "All live"), "live"); allLive.dataset.tip = "All live"; allLive.dataset.tipBody = "Clears test patterns and shows the scene on every projector."; allLive.onclick = () => { highlightOn = false; gridOn = false; syncModeButtons(); this.calib({ kind: "end" }); };
    const simulate = withIcon(el("button", "", "Simulate calibration"), "target");
    simulate.dataset.tip = "Run projector calibration on a simulated table and camera";
    simulate.onclick = () => void this.simulateCalibration(simulate);
    const displays = withIcon(el("button", "", "Identify projector displays"), "projector");
    displays.onclick = () => void this.displays.discover();
    bar.append(frusta, proj, extras, outline, highlightBoard, tableGrid, scan, reset, blackout, allLive, simulate, displays);
    const rig = el("div", "rig");
    this.root.append(bar, this.displays.root, rig, this.cv, this.status);
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input,select,textarea,[contenteditable]")) return;
      if (document.querySelector(".projector-calibration, dialog[open], .halo-backdrop, .bk")) return;
      if (!((t instanceof Node && this.root.contains(t))) && (!this.root.isConnected || this.root.hidden || this.root.closest("[hidden],[inert]"))) return;
      const k = e.key.toLowerCase();
      if (k === "o") { e.preventDefault(); setOutline(!bus.outline); }
      else if (k === "h") { e.preventDefault(); highlightBoard.click(); }
      else if (k === "g") { e.preventDefault(); tableGrid.click(); }
    };
    window.addEventListener("keydown", onKey);
    this.root.addEventListener("keydown", (e) => { if (!this.root.isConnected) onKey(e); });
    registerContextMenu(this.cv, () => viewMenu([
      { kind: "action", label: "Reset camera", run: () => this.view.resetCamera() },
      { kind: "action", label: "Default room", run: () => { this.cfg = defaultMapping(); this.apply(); } },
    ], { world: true }));
    this.renderRig(rig);
    this.status.textContent = "Auto-calibrate needs the output window open and a webcam online.";
    this.ch.onmessage = (e: MessageEvent<InMsg>) => {
      if (e.data.type === "size") { this.projSize.set(e.data.index, { w: e.data.w, h: e.data.h }); this.liveOutputs.add(e.data.index); }
      else if (e.data.type === "closed") this.liveOutputs.delete(e.data.index);
    };
    this.ch.postMessage({ type: "ping" });
  }

  private toggle(label: string, on: boolean, cb: (v: boolean) => void) {
    const l = el("label", "chk"); l.dataset.tip = label;
    l.dataset.tipBody = { "Projector frusta": "Draws the cone of light each projector throws, so you can see what it covers.", "Projected content": "Shows the overlay (move hints, clock, menu) as it lands on the table, as the projector would draw it." }[label] ?? ""; const c = el("input"); c.type = "checkbox"; c.checked = on; c.onchange = () => cb(c.checked); l.append(c, document.createTextNode(label)); return l;
  }

  private showProjection = false;
  private apply() { saveMapping(this.cfg); this._view?.setMapping(this.cfg); this.ch.postMessage({ type: "mapping" }); }
  private calib(cmd: CalibCmd) { this.ch.postMessage({ type: "calib", cmd }); }

  private renderRig(rig: HTMLElement) {
    rig.replaceChildren();
    this.cfg.projectors.forEach((p, i) => {
      const row = el("div", "rig-row"); row.append(el("b", "", p.id));
      const open = withIcon(el("button", "", "Open output"), "popout"); open.dataset.tip = `Open output for ${p.id}`; open.dataset.tipBody = "Opens the picture this projector shows in its own window. Drag it onto the projector and double-click for fullscreen."; open.onclick = () => { this.wins.set(i, window.open(`?output=${i}`, `cx-out-${i}`, this.displays.features(p.id))); };
      const cal = withIcon(el("button", "", this.cfg.calibration[p.id] ? `Re-calibrate (${this.cfg.calibration[p.id].rms.toFixed(1)}px)` : "Auto-calibrate"), "target"); cal.dataset.tip = `Calibrate ${p.id}`; cal.dataset.tipBody = "Projects dots and watches them with the webcam to learn where the projector lands on the table. Needs the output window open and a webcam Online."; cal.dataset.tipRows = this.cfg.calibration[p.id] ? `Last error:${this.cfg.calibration[p.id].rms.toFixed(1)} px` : "Calibrated:no"; cal.onclick = () => void this.calibrate(i);
      const pat = (cmd: CalibCmd, label: string, ic: string) => {
        const b = withIcon(el("button", "", label), ic); b.dataset.tip = `${label} on ${p.id}`;
        b.dataset.tipBody = cmd.kind === "end" ? "Show the live scene on this projector." : `Fill this projector with a ${cmd.kind} test pattern, for aiming and blackout.`;
        b.onclick = () => this.calib(cmd); return b;
      };
      row.append(open, cal, pat({ kind: "white", head: i }, "White", "sun"), pat({ kind: "grid", head: i }, "Grid", "grid"), pat({ kind: "black", head: i }, "Black", "contrast"), pat({ kind: "end", head: i }, "Live", "live")); rig.append(row);
    });
  }

  private async simulateCalibration(button: HTMLButtonElement) {
    button.disabled = true;
    const scene = createCalibrationScene();
    let preview = this.root.querySelector<HTMLCanvasElement>(".calibration-sim-preview");
    if (!preview) {
      preview = el("canvas", "calibration-sim-preview");
      preview.width = 480; preview.height = 360;
      preview.setAttribute("aria-label", "Simulated calibration camera");
      this.root.append(preview);
    }
    const canvas = preview;
    const io = {
      show: scene.show,
      grab: async () => {
        const frame = await scene.grab(), ctx = canvas.getContext("2d");
        if (ctx) {
          const image = ctx.createImageData(frame.width, frame.height);
          for (let i = 0; i < frame.data.length; i++) {
            image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = frame.data[i];
            image.data[i * 4 + 3] = 255;
          }
          ctx.putImageData(image, 0, 0);
        }
        await new Promise<void>(resolve => setTimeout(resolve, 30));
        return frame;
      },
    };
    try {
      this.status.textContent = "Simulating projector calibration…";
      const out = await runCalibration(io, SIM_PROJECTOR_SIZE, p => { this.status.textContent = `Simulating projector calibration… ${Math.round(p * 100)}%`; });
      this.status.textContent = out.result
        ? `Simulation: ${out.hits} dots detected, RMS ${out.result.rmsError.toFixed(2)} projector pixels${out.footprint ? ", lit footprint detected" : ""}. Simulated results are not saved to the real projector.`
        : `Simulation failed: detected ${out.hits} dots (need 6).`;
    } catch (error) {
      this.status.textContent = `Simulation failed: ${error instanceof Error ? error.message : String(error)}`;
    } finally { button.disabled = false; }
  }

  private async calibrate(i: number) {
    const p = this.cfg.projectors[i];
    const win = this.wins.get(i);
    if (win?.closed) this.liveOutputs.delete(i);
    if ((!win || win.closed) && !this.liveOutputs.has(i)) {
      this.ch.postMessage({ type: "ping", head: i });
      this.status.textContent = `Open the output window for ${p.id} first, drag it to the projector and double-click for fullscreen.`;
      return;
    }
    const camId = [...this.graph.nodes.values()].find((n) => n.type === "source.webcam" && n.params.online)?.id;
    if (!camId) { this.status.textContent = "Set a Webcam node Online (the camera that sees the projection) before calibrating."; return; }
    if (this.root.querySelector(".projector-calibration")) return;
    const view = new ProjectorCalibrationView(p.id, () => this.graph.outputs.get(camId)?.frame ?? null);
    view.projectorFov.value = String(p.fovY);
    this.root.append(view.root);
    let closed = false;
    const projSize = this.projSize.get(i) ?? { w: 1280, h: 720 };
    const show = (cmd: CalibCmd) => {
      const full = cmd.kind === "square" || cmd.kind === "circle" || cmd.kind === "triangle" || cmd.kind === "boardgrid" || cmd.kind === "cell"
        ? { ...cmd, projW: cmd.projW ?? projSize.w, projH: cmd.projH ?? projSize.h, head: i }
        : { ...cmd, head: i };
      view.showPattern(full);
      this.ch.postMessage({ type: "calib", cmd: full });
    };
    view.lines.onclick = () => { show({ kind: "lines" }); view.setStatus("Showing the sampled projector region. These lines are not yet aligned to a measured table or board."); };
    view.illuminate.onclick = () => { show({ kind: "white" }); view.setStatus("White light is on. Mark the four board corners in the camera view in order a8, h8, h1, a1."); };
    view.applyBoard.onclick = () => {
      const input = view.getPoseInputs(), calibration = this.cfg.calibration[p.id], frame = this.graph.outputs.get(camId)?.frame;
      if (!calibration || !Number.isFinite(calibration.rms) || calibration.rms > 5) { view.setStatus("Run a successful camera-to-projector calibration first."); return; }
      if (!frame || input.corners.length !== 4 || input.width !== frame.width || input.height !== frame.height) { view.setStatus("Mark all four board corners in the live camera view first, in order a8, h8, h1, a1."); return; }
      try {
        const ps = calibration.projSize ?? projSize;
        const h = boardProjection(input.corners, calibration.camToProj), points = input.corners.map(c => applyH(calibration.camToProj, c.x, c.y));
        calibration.boardToProj = h; calibration.board = { cameraCorners: input.corners, projectorCorners: points, width: frame.width, height: frame.height, confidence: 1 };
        this.apply(); view.showBoard(frame, input.corners); show({ kind: "boardgrid", boardToProj: h, projW: ps.w, projH: ps.h });
        view.setStatus("Board corners applied. Check that the cyan projected grid matches the physical board; select Live to return to content.");
      } catch (error) { view.setStatus(`Could not use those board corners: ${error instanceof Error ? error.message : String(error)}`); }
    };
    view.grid.onclick = () => { show({ kind: "grid" }); view.setStatus("Focus grid displayed. Adjust the projector lens while watching the camera preview."); };
    view.close.onclick = () => { closed = true; show({ kind: "end" }); view.dispose(); };
    const previous = this.cfg.calibration[p.id];
    if (previous && (!Number.isFinite(previous.rms) || previous.rms > 5)) view.setStatus(`Previous result is unreliable (RMS ${previous.rms.toFixed(1)} px). Focus the grid and run calibration again.`);
    view.start.onclick = async () => {
      view.start.disabled = true; view.grid.disabled = true; view.lines.disabled = true; view.illuminate.disabled = true; view.applyBoard.disabled = true; view.clearDetails();
      const io = {
        show: (cmd: CircleCalibPattern) => show(cmd),
        grab: () => grabSettledFrame(() => this.graph.outputs.get(camId)?.frame ?? null, () => closed, 700, 6000, 2),
      };
      this.status.textContent = `Calibrating ${p.id}…`;
      view.setStatus("Capturing reference frames; allowing the projector and camera to settle after each pattern…");
      try {
        show({ kind: "white" });
        view.setStatus("Illuminating the board and waiting for camera exposure to settle…");
        let boardFrame = await io.grab();
        const boardSeed = boardSeedForCamera(this.graph, camId, boardFrame);
        let alignFrame = boardFrame, alignSeed = boardSeed;
        if (boardFrame.width > FRAME_W || boardFrame.height > FRAME_H) {
          const s = Math.min(FRAME_W / boardFrame.width, FRAME_H / boardFrame.height);
          const aw = Math.max(1, Math.round(boardFrame.width * s)), ah = Math.max(1, Math.round(boardFrame.height * s));
          const data = new Uint8ClampedArray(aw * ah);
          for (let y = 0; y < ah; y++) {
            const sy = Math.min(boardFrame.height - 1, Math.floor((y + 0.5) * boardFrame.height / ah));
            for (let x = 0; x < aw; x++) {
              const sx = Math.min(boardFrame.width - 1, Math.floor((x + 0.5) * boardFrame.width / aw));
              data[y * aw + x] = boardFrame.data[sy * boardFrame.width + sx];
            }
          }
          alignFrame = { width: aw, height: ah, data, t: boardFrame.t, source: boardFrame.source };
          alignSeed = boardSeed ? boardSeed.map(pt => ({ x: pt.x * aw / boardFrame.width, y: pt.y * ah / boardFrame.height })) : null;
        }
        const board = new AutoAligner(alignFrame, alignSeed, 0, undefined, [], true);
        // Board finding is helpful, but must not hold the projector scan hostage.
        const searchDeadline = performance.now() + 2500;
        while (!board.done && !closed && performance.now() < searchDeadline) {
          board.step(20); view.setStatus(`Finding chessboard: ${board.label}`);
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
        if (closed) return;
        const boardFound = board.phase === "done" && board.corners.length === 4 && board.confidence >= 0.45;
        const boardCorners = boardFound
          ? board.corners.map(pt => ({ x: pt.x * boardFrame.width / alignFrame.width, y: pt.y * boardFrame.height / alignFrame.height }))
          : (boardSeed ?? []);
        if (boardCorners.length === 4) {
          view.showBoard(boardFrame, boardCorners);
          view.addDetail(boardFound ? `Chessboard fit: ${Math.round(board.confidence * 100)}% confidence. Verify the grid and orientation.` : "Using the connected board reader's corners. Verify the grid and orientation.");
        } else view.addDetail("Board not found quickly. Mark its corners in the camera preview to map the board.");
        view.addDetail("Measuring center circle, 4 smaller circles, and 3 verification triangles…");
        const out = await runCircleCalibration(io, projSize, (step) => {
          view.showDifference(step.dark, step.lit, step.detection?.center ?? null);
          const kind = step.stage === "center" ? "Center circle" : step.stage === "circle" ? "Small circle" : "Triangle";
          const info = step.detection
            ? `found at (${Math.round(step.detection.center.x)}, ${Math.round(step.detection.center.y)}), r≈${step.detection.radius.toFixed(1)}px`
            : "not detected";
          const message = `${kind} (${step.index}/${step.total}): ${info}`;
          view.addDetail(message); view.setStatus(message); this.status.textContent = message;
        });
        if (closed) return;
        if (!out || !Number.isFinite(out.rms) || !Number.isFinite(out.validationRms) || out.rms > 15 || out.validationRms > 20) {
          this.status.textContent = out
            ? `Calibration rejected: circle fit ${out.rms.toFixed(2)}px, triangle check ${out.validationRms.toFixed(2)}px. Existing calibration retained.`
            : "Calibration could not locate enough projected circles/triangles. Check camera coverage and exposure; existing calibration retained.";
        } else {
          view.addDetail(`Circle fit ${out.rms.toFixed(2)}px RMS (${out.circles} circles); triangle check ${out.validationRms.toFixed(2)}px RMS (${out.triangles} triangles).`);
          view.addDetail(`Accepted ${out.accepted}/${out.accepted + out.rejected} correspondences in ${(out.durationMs / 1000).toFixed(2)}s · confidence ${Math.round(out.confidence * 100)}%.`);
          view.setCoverage(projectorCoverageInCamera(out.camToProj, projSize.w, projSize.h));
          const input = view.getPoseInputs();
          const manual = input.corners.length === 4 && input.width === boardFrame.width && input.height === boardFrame.height;
          const corners = manual ? input.corners : boardCorners;
          const projectedCorners = corners.map(c => applyH(out.camToProj, c.x, c.y));
          let boardToProj: number[] | undefined;
          try { if (corners.length === 4) boardToProj = boardProjection(corners, out.camToProj); } catch { /* invalid board quadrilateral */ }
          const boardMapping = boardToProj && projectedCorners.every(c => Number.isFinite(c.x) && Number.isFinite(c.y))
            ? { cameraCorners: corners.map(c => ({ ...c })), projectorCorners: projectedCorners, width: boardFrame.width, height: boardFrame.height, confidence: manual ? 1 : board.confidence } : undefined;
          if (manual && boardMapping) { view.showBoard(boardFrame, corners); view.addDetail("Using the four manually marked board corners for projected placement."); }
          if (corners.length === 4) {
            try {
              const spatial = createSpatialTransform(corners, out.camToProj);
              const err = validateAlignmentMm(spatial, out.validationPairs, 2.0);
              if (err.count > 0) view.addDetail(`Board alignment error: mean ${err.meanMm.toFixed(2)}mm, RMS ${err.rmsMm.toFixed(2)}mm, max ${err.maxMm.toFixed(2)}mm.`);
            } catch { /* degenerate board transform */ }
          }
          if (boardToProj) {
            const b2p = boardToProj;
            view.setCellPickHandler(sq => {
              show({ kind: "cell", boardToProj: b2p, sq, color: "#00ffaa" });
              view.setStatus(`Highlighting square ${sqName(sq)} on the physical board.`);
            });
          }
          let poses: ReturnType<typeof estimateCalibrationPoses> | undefined;
          let poseStatus: string;
          try { poses = estimateCalibrationPoses(corners, boardFrame.width, boardFrame.height, out.camToProj, input.cameraFov, input.projectorFov, projSize); poseStatus = "Estimated camera and projector positions are shown in 3D."; }
          catch (error) { poseStatus = `3D positions unavailable: ${error instanceof Error ? error.message : String(error)}`; }
          this.cfg.calibration[p.id] = { camToProj: out.camToProj, rms: out.rms, projSize, board: boardMapping, boardToProj, poses };
          if (poses) this.cfg.projectors[i] = { ...this.cfg.projectors[i], pos: poses.projector.pos, target: poses.projector.target, fovY: poses.projectorFov, aspect: projSize.w / projSize.h };
          this.apply(); if (poses) this.view.showCalibrationPositions(); this.renderRig(this.root.querySelector(".rig")!);
          this.status.textContent = `${p.id} calibrated: circle fit ${out.rms.toFixed(2)}px RMS; triangle check ${out.validationRms.toFixed(2)}px. ${boardMapping ? "Chessboard mapped; verify its orientation." : "Chessboard not found; projector mapping saved without board placement."} ${poseStatus}`;
        }
        view.setStatus(this.status.textContent);
      } catch (error) {
        if (!closed) { this.status.textContent = `Calibration failed: ${error instanceof Error ? error.message : String(error)}`; view.setStatus(this.status.textContent); }
      } finally {
        if (!closed) { show({ kind: "end" }); view.start.disabled = false; view.grid.disabled = false; view.lines.disabled = false; view.illuminate.disabled = false; view.applyBoard.disabled = false; }
      }
    };
  }

  private async importScan(f: File) {
    this.status.textContent = "Reading scan…";
    const THREE = await import("three");
    const buf = await f.arrayBuffer();
    const verts: number[] = [];
    const collect = (root: any) => root.traverse((o: any) => {
      if (!o.isMesh) return;
      o.updateWorldMatrix(true, false);
      const pos = o.geometry.attributes.position, v = new THREE.Vector3();
      const step = Math.max(1, Math.floor(pos.count / 40000));
      for (let k = 0; k < pos.count; k += step) { v.fromBufferAttribute(pos, k).applyMatrix4(o.matrixWorld); verts.push(v.x, v.y, v.z); }
    });
    if (/\.obj$/i.test(f.name)) { const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js"); collect(new OBJLoader().parse(new TextDecoder().decode(buf))); }
    else { const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js"); const g = await new GLTFLoader().parseAsync(buf, ""); collect(g.scene); }
    // recentre on the scan's floor so the table can sit at the origin
    let minY = Infinity, sx = 0, sz = 0;
    for (let k = 0; k < verts.length; k += 3) { minY = Math.min(minY, verts[k + 1]); sx += verts[k]; sz += verts[k + 2]; }
    const n = verts.length / 3;
    for (let k = 0; k < verts.length; k += 3) { verts[k] -= sx / n; verts[k + 1] -= minY; verts[k + 2] -= sz / n; }
    const surfaces = extractSurfaces(new Float32Array(verts), { tol: 0.04, minInliers: Math.max(150, n / 80), maxPlanes: 10 });
    if (!surfaces.length) { this.status.textContent = "No planar surfaces found in that scan."; return; }
    this.cfg.surfaces = surfaces; this.apply();
    this.status.textContent = `Scan mapped: ${surfaces.map((s) => s.kind).join(", ")}. Move the table by editing projector poses (saved in localStorage cx.mapping.v1).`;
  }

  frame(now: number) { this.view.render(now); }
  post(m: any) { this.ch.postMessage(m); }
}

export class LogPanel {
  root = el("div", "panel log");
  private chips = el("div", "chips"); private lines = el("div", "lines"); private ev = el("div", "events");
  private n = 0;
  constructor() { this.root.append(this.chips, el("h4", "", "Narration"), this.lines, el("h4", "", "Events"), this.ev); }
  /** Hover cards for camera chips, narration lines and events: the full record behind each short row. */
  tips = (e: Element): Tip | null => {
    if (!(e instanceof HTMLElement) || !this.root.contains(e)) return null;
    if (e.dataset.cam) {
      const c = bus.cameras.find((x) => x.id === e.dataset.cam);
      return c ? { title: `Camera ${c.id}`, tag: c.online ? "online" : "offline", color: "#35e0b4", body: "Image quality is how clean this camera's picture is; trust is how often it agreed with the other cameras, and it scales its vote in Fusion.",
        rows: [{ label: "Picture quality", value: pct(c.quality), bar: c.quality, tone: tone(c.quality) }, { label: "Trust", value: pct(c.reliability), bar: c.reliability, tone: tone(c.reliability) }] } : null;
    }
    if (e.classList.contains("ln")) {
      const l = bus.lines.find((x) => String(x.t) === e.dataset.t && x.speaker === e.dataset.who);
      return l ? { title: l.name, tag: l.speaker === "C" ? "AI opponent" : `voice ${l.speaker}`, color: l.speaker === "A" ? "#7fd4ff" : l.speaker === "B" ? "#ffb86b" : "#b6f37a", body: l.text, rows: [{ label: "Priority", value: `${l.priority} / 3`, bar: l.priority / 3 }, { label: "Said at", value: `${Math.round(l.t / 1000)} s` }] } : null;
    }
    if (e.classList.contains("evt")) {
      const v = bus.events.find((x) => String(x.t) === e.dataset.t && x.type === e.dataset.type);
      return v ? { title: v.type, tag: "event", color: "#ff5a6e", body: "Something worth reacting to; the narrator and scene cues listen for these.",
        rows: [{ label: "At", value: `${Math.round(v.t / 1000)} s` }, ...Object.entries((v.data ?? {}) as Record<string, unknown>).slice(0, 10).map(([k, x]) => ({ label: k, value: typeof x === "object" ? JSON.stringify(x).slice(0, 40) : String(x) }))] } : null;
    }
    return null;
  };
  frame() {
    this.chips.innerHTML = bus.cameras.map((c) => `<span class="chip ok" data-cam="${c.id}">cam ${c.id} · quality ${Math.round(c.quality * 100)}% · trust ${Math.round(c.reliability * 100)}%</span>`).join("") || `<span class="chip">no camera online</span>`;
    const sig = bus.lines.length + bus.events.length;
    if (sig === this.n) return; this.n = sig;
    this.lines.innerHTML = bus.lines.slice(-12).reverse().map((l) => `<div class="ln ${l.speaker}" data-t="${l.t}" data-who="${l.speaker}"><b>${l.name}</b> ${l.text}</div>`).join("");
    this.ev.innerHTML = bus.events.slice(-14).reverse().map((e) => `<div class="evt" data-t="${e.t}" data-type="${e.type}"><b>${e.type}</b> ${e.data ? JSON.stringify(e.data).slice(0, 90) : ""}</div>`).join("");
  }
}

import type { GrayFrame, Pt } from "../vision/types";
import type { CalibCmd } from "./channel";
import { squareToQuad } from "./quadMap";
import { drawProjectedBoardGrid } from "../mapping/drawBoardGrid";

/** Monitoring panel for a single projector calibration; it never acquires a camera itself. */
export class ProjectorCalibrationView {
  readonly root = document.createElement("section");
  readonly start = document.createElement("button");
  readonly close = document.createElement("button");
  readonly grid = document.createElement("button");
  readonly lines = document.createElement("button");
  readonly illuminate = document.createElement("button");
  readonly applyBoard = document.createElement("button");
  private status = document.createElement("p");
  private pattern = document.createElement("canvas");
  private camera = document.createElement("canvas");
  readonly cameraFov = document.createElement("input");
  readonly projectorFov = document.createElement("input");
  private boardCorners: Pt[] = [];
  private coverageQuad: Pt[] | null = null;
  private onCellPick: ((sq: number) => void) | null = null;
  private keyed = document.createElement("canvas");
  private geometry = document.createElement("canvas");
  private details = document.createElement("ol");
  private lastFrame: GrayFrame | null = null;
  private timer: ReturnType<typeof setInterval>;
  constructor(projector: string, private readFrame: () => GrayFrame | null) {
    this.root.className = "projector-calibration"; this.root.setAttribute("role", "dialog"); this.root.setAttribute("aria-label", `Calibrate ${projector}`);
    const title = document.createElement("h2"); title.textContent = `Calibrate projector: ${projector}`;
    const help = document.createElement("p"); help.textContent = "Aim the camera at the projected area. Show the focus grid and adjust the projector lens until the squares are sharp; then start calibration. The scan focuses on the middle of the projection; each pattern waits for the projector to settle and a fresh camera frame. Keep the camera and projector still.";
    const previews = document.createElement("div"); previews.className = "projector-calibration-previews";
    this.pattern.width = 640; this.pattern.height = 360; this.pattern.setAttribute("aria-label", "Projector pattern preview");
    this.camera.width = 640; this.camera.height = 480; this.camera.setAttribute("aria-label", "Live camera preview");
    this.keyed.width = 640; this.keyed.height = 480; this.keyed.setAttribute("aria-label", "Keyed camera difference");
    this.geometry.width = 640; this.geometry.height = 480; this.geometry.setAttribute("aria-label", "Fitted projection grid in camera coordinates");
    for (const [label, canvas] of [["Projector pattern (commanded)", this.pattern], ["Camera input (live)", this.camera], ["Detected light (difference from black)", this.keyed], ["Detected chessboard grid in camera view", this.geometry]] as const) {
      const pane = document.createElement("div"), caption = document.createElement("strong"); caption.textContent = label; pane.append(caption, canvas); previews.append(pane);
    }
    const poseHelp = document.createElement("p"); poseHelp.textContent = "For estimated 3D positions, click the board corners in the live camera image in order: a8, h8, h1, a1. Enter the vertical fields of view in degrees. The projected squares must fall on the board plane. Click again after four corners to start over.";
    const lenses = document.createElement("div"); lenses.className = "projector-calibration-lenses";
    for (const [label, input, value] of [["Camera vertical FOV (degrees)", this.cameraFov, "60"], ["Projector vertical FOV (degrees)", this.projectorFov, "40"]] as const) {
      const l = document.createElement("label"); l.textContent = label + " "; input.type = "number"; input.min = "10"; input.max = "170"; input.value = value; l.append(input); lenses.append(l);
    }
    this.camera.style.cursor = "crosshair";
    this.camera.addEventListener("click", (event) => {
      const rect = this.camera.getBoundingClientRect(); if (!this.lastFrame || !rect.width || !rect.height) return;
      const scale = Math.min(rect.width / this.camera.width, rect.height / this.camera.height);
      const x = (event.clientX - rect.left - (rect.width - this.camera.width * scale) / 2) / scale;
      const y = (event.clientY - rect.top - (rect.height - this.camera.height * scale) / 2) / scale;
      if (x < 0 || y < 0 || x > this.camera.width || y > this.camera.height) return;
      if (this.boardCorners.length === 4) this.boardCorners = [];
      this.boardCorners.push({ x, y });
      this.setStatus(`Board corners marked: ${this.boardCorners.length}/4.`);
    });
    this.geometry.style.cursor = "pointer";
    this.geometry.addEventListener("click", (event) => {
      if (!this.onCellPick || this.boardCorners.length !== 4) return;
      const rect = this.geometry.getBoundingClientRect(); if (!rect.width || !rect.height) return;
      const scale = Math.min(rect.width / this.geometry.width, rect.height / this.geometry.height);
      const x = (event.clientX - rect.left - (rect.width - this.geometry.width * scale) / 2) / scale;
      const y = (event.clientY - rect.top - (rect.height - this.geometry.height * scale) / 2) / scale;
      const at = squareToQuad(this.boardCorners);
      // Find closest square center in [0..63]
      let bestSq = -1, bestD = Infinity;
      for (let sq = 0; sq < 64; sq++) {
        const p = at(((sq % 8) + 0.5) / 8, (Math.floor(sq / 8) + 0.5) / 8);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestD) { bestD = d; bestSq = sq; }
      }
      if (bestSq >= 0) this.onCellPick(bestSq);
    });
    this.status.setAttribute("role", "status"); this.status.textContent = "Ready. Check the camera view and focus the grid before starting.";
    this.start.textContent = "Start calibration"; this.grid.textContent = "Show focus grid"; this.lines.textContent = "Show mapping lines"; this.illuminate.textContent = "Illuminate board"; this.applyBoard.textContent = "Apply marked board corners"; this.close.textContent = "Close";
    const actions = document.createElement("div"); actions.className = "projector-calibration-actions"; actions.append(this.grid, this.lines, this.illuminate, this.applyBoard, this.start, this.close);
    const note = document.createElement("p"); note.className = "muted"; note.textContent = "The fitted grid shows the detected chessboard in camera pixels. Check its alignment and board orientation before use.";
    this.details.className = "projector-calibration-details"; this.details.setAttribute("aria-label", "Calibration measurements");
    this.root.append(title, help, poseHelp, lenses, previews, this.status, actions, note, this.details);
    this.showPattern({ kind: "black" }); this.refreshCamera();
    this.timer = setInterval(() => this.refreshCamera(), 250);
  }
  getPoseInputs() { return { corners: this.boardCorners.slice(), width: this.camera.width, height: this.camera.height, cameraFov: Number(this.cameraFov.value), projectorFov: Number(this.projectorFov.value) }; }
  setStatus(text: string) { this.status.textContent = text; }
  clearDetails() { this.details.replaceChildren(); }
  addDetail(text: string) { const item = document.createElement("li"); item.textContent = text; this.details.append(item); }
  showPattern(cmd: CalibCmd) {
    const ctx = this.pattern.getContext("2d"); if (!ctx) return;
    const w = this.pattern.width, h = this.pattern.height;
    ctx.fillStyle = cmd.kind === "white" ? "#fff" : "#000"; ctx.fillRect(0, 0, w, h);
    if (cmd.kind === "boardgrid") drawProjectedBoardGrid(ctx, w, h, cmd.boardToProj);
    if (cmd.kind === "cell") {
      const pw = cmd.projW ?? 1280, ph = cmd.projH ?? 720, col = cmd.sq % 8, row = Math.floor(cmd.sq / 8);
      const pts = [[col, row], [col + 1, row], [col + 1, row + 1], [col, row + 1]].map(([u, v]) => {
        const a = cmd.boardToProj, d = a[6] * u + a[7] * v + a[8];
        return { x: ((a[0] * u + a[1] * v + a[2]) / d) * w / pw, y: ((a[3] * u + a[4] * v + a[5]) / d) * h / ph };
      });
      if (pts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) {
        ctx.fillStyle = cmd.color ?? "#00ffaa"; ctx.beginPath();
        pts.forEach((p, idx) => idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
        ctx.closePath(); ctx.fill();
      }
    }
    if (cmd.kind === "lines") {
      ctx.strokeStyle = "#00ffff"; ctx.lineWidth = 2;
      for (let n = 0; n <= 4; n++) { const v = 0.25 + n * 0.125;
        ctx.beginPath(); ctx.moveTo(v * w, 0.25 * h); ctx.lineTo(v * w, 0.75 * h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0.25 * w, v * h); ctx.lineTo(0.75 * w, v * h); ctx.stroke(); }
    }
    if (cmd.kind === "pairs") {
      ctx.fillStyle = { red: "#ff0000", green: "#00ff00", blue: "#0000ff" }[cmd.color];
      const side = Math.min(w, h) * 0.12;
      for (const x of [0.4, 0.6]) ctx.fillRect(x * w - side / 2, h / 2 - side / 2, side, side);
    }
    if (cmd.kind === "grid") for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { ctx.fillStyle = (x + y) % 2 ? "#fff" : "#111"; ctx.fillRect(x * w / 8, y * h / 8, w / 8, h / 8); }
    if (cmd.kind === "square") { const pw = cmd.projW ?? 1280, ph = cmd.projH ?? 720; ctx.fillStyle = "#fff"; ctx.fillRect((cmd.x-cmd.size/2)*w/pw, (cmd.y-cmd.size/2)*h/ph, cmd.size*w/pw, cmd.size*h/ph); }
    if (cmd.kind === "circle") { const pw = cmd.projW ?? 1280, ph = cmd.projH ?? 720; ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(cmd.x * w / pw, cmd.y * h / ph, cmd.r * w / pw, cmd.r * h / ph, 0, 0, 2 * Math.PI); ctx.fill(); }
    if (cmd.kind === "triangle") {
      const pw = cmd.projW ?? 1280, ph = cmd.projH ?? 720, cx = cmd.x * w / pw, cy = cmd.y * h / ph, rx = cmd.size * w / pw, ry = cmd.size * h / ph, a0 = (cmd.angle ?? 0) - Math.PI / 2;
      ctx.fillStyle = "#fff"; ctx.beginPath();
      for (let k = 0; k < 3; k++) { const a = a0 + k * 2 * Math.PI / 3; const px = cx + rx * Math.cos(a), py = cy + ry * Math.sin(a); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
      ctx.closePath(); ctx.fill();
    }
    if (cmd.kind === "dot") { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(cmd.x * w / 1280, cmd.y * h / 720, Math.max(3, w / 120), 0, 2 * Math.PI); ctx.fill(); }
  }
  showDifference(dark: GrayFrame, lit: GrayFrame, detected: Pt | null) {
    if (dark.width !== lit.width || dark.height !== lit.height) return;
    this.keyed.width = lit.width; this.keyed.height = lit.height;
    const ctx = this.keyed.getContext("2d"); if (!ctx) return;
    const image = ctx.createImageData(lit.width, lit.height);
    for (let i = 0; i < lit.data.length; i++) {
      const delta = Math.max(0, lit.data[i] - dark.data[i]);
      image.data[4*i] = delta > 14 ? 255 : delta * 6;
      image.data[4*i+1] = delta > 14 ? 180 : delta * 6;
      image.data[4*i+2] = delta > 14 ? 0 : delta * 6;
      image.data[4*i+3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    if (detected) { ctx.strokeStyle = "#00ffff"; ctx.lineWidth = Math.max(2, lit.width / 300); ctx.beginPath(); ctx.arc(detected.x, detected.y, Math.max(8, lit.width / 50), 0, 2 * Math.PI); ctx.stroke(); }
  }
  setCoverage(quad: Pt[] | null) { this.coverageQuad = quad; }
  setCellPickHandler(cb: ((sq: number) => void) | null) { this.onCellPick = cb; }
  showBoard(frame: GrayFrame, corners: Pt[]) {
    if (corners.length !== 4) return;
    this.boardCorners = corners.map(c => ({ ...c }));
    this.geometry.width = frame.width; this.geometry.height = frame.height;
    const ctx = this.geometry.getContext("2d"); if (!ctx) return;
    const image = ctx.createImageData(frame.width, frame.height);
    if (frame.rgba && frame.rgba.length === frame.width * frame.height * 4) image.data.set(frame.rgba);
    else for (let i = 0; i < frame.data.length; i++) { image.data[4*i] = image.data[4*i+1] = image.data[4*i+2] = frame.data[i]; image.data[4*i+3] = 255; }
    ctx.putImageData(image, 0, 0); ctx.strokeStyle = "#00eaff"; ctx.lineWidth = Math.max(2, frame.width / 500);
    const at = squareToQuad(corners);
    for (let n = 0; n <= 8; n++) for (let axis = 0; axis < 2; axis++) {
      const v = n / 8, a = at(axis ? 0 : v, axis ? v : 0), b = at(axis ? 1 : v, axis ? v : 1);
      if ([a.x, a.y, b.x, b.y].every(Number.isFinite)) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    }
  }
  private refreshCamera() {
    const frame = this.readFrame(); if (!frame || frame === this.lastFrame) return;
    if (this.lastFrame && (frame.width !== this.lastFrame.width || frame.height !== this.lastFrame.height)) this.boardCorners = [];
    this.lastFrame = frame; this.camera.width = frame.width; this.camera.height = frame.height;
    const ctx = this.camera.getContext("2d"); if (!ctx) return;
    const img = ctx.createImageData(frame.width, frame.height);
    if (frame.rgba && frame.rgba.length === frame.width * frame.height * 4) img.data.set(frame.rgba);
    else for (let i = 0; i < frame.data.length; i++) { img.data[4*i] = img.data[4*i+1] = img.data[4*i+2] = frame.data[i]; img.data[4*i+3] = 255; }
    ctx.putImageData(img, 0, 0);
    if (this.coverageQuad?.length === 4) {
      ctx.strokeStyle = "#ffb347"; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.beginPath();
      this.coverageQuad.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.fillStyle = "#00ffff"; ctx.font = "bold 18px sans-serif";
    this.boardCorners.forEach((p, i) => { ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, 2 * Math.PI); ctx.fill(); ctx.fillText(["a8", "h8", "h1", "a1"][i], p.x + 7, p.y - 7); });
  }
  dispose() { clearInterval(this.timer); this.root.remove(); }
}

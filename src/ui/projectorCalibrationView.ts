import type { GrayFrame, Pt } from "../vision/types";
import type { CalibCmd } from "./channel";
import { squareToQuad } from "./quadMap";
import { quadValid } from "./quadRules";
import { drawProjectedBoardGrid, drawProjectedBoardOverlay } from "../mapping/drawBoardGrid";
import { checkCameraSignal } from "../vision/chessboardDetector";
import { detectArucoMarkers } from "../vision/aruco";
import { WorldPreview, type WorldPreviewState } from "./worldPreview";

export interface CameraOption {
  id: string;
  label: string;
  online: boolean;
  kind?: "webcam" | "virtual";
  deviceId?: string;
}

export interface CameraFixControl {
  getCameras: () => CameraOption[];
  getSelectedId: () => string;
  selectCamera: (id: string) => void;
  bringOnline?: (id: string) => void;
  scanDevices?: () => Promise<Array<{ deviceId: string; label: string }>>;
  assignDevice?: (deviceId: string, label?: string) => void;
}

/** Monitoring panel for a single projector calibration; it never acquires a camera itself. */
export class ProjectorCalibrationView {
  readonly root = document.createElement("section");
  readonly start = document.createElement("button");
  readonly close = document.createElement("button");
  readonly grid = document.createElement("button");
  readonly lines = document.createElement("button");
  readonly illuminate = document.createElement("button");
  readonly outline = document.createElement("button");
  readonly detectBoard = document.createElement("button");
  readonly applyBoard = document.createElement("button");
  private status = document.createElement("p");
  private pattern = document.createElement("canvas");
  private camera = document.createElement("canvas");
  readonly cameraFov = document.createElement("input");
  readonly projectorFov = document.createElement("input");
  private boardCorners: Pt[] = [];
  private boardImage: ImageData | null = null;
  private cornerDrag: { pointerId: number; index: number; offset: Pt } | null = null;
  private suppressCellPick = false;
  private coverageQuad: Pt[] | null = null;
  private onCellPick: ((sq: number) => void) | null = null;
  private keyed = document.createElement("canvas");
  private geometry = document.createElement("canvas");
  private worldCanvas = document.createElement("canvas");
  private worldPreview: WorldPreview;
  private onInputsChanged: (() => void) | null = null;
  private details = document.createElement("ol");
  private logBox = document.createElement("details");
  private logPre = document.createElement("pre");
  private logCopyBtn = document.createElement("button");
  private logT0 = 0;
  private camBar = document.createElement("div");
  private camStatus = document.createElement("span");
  private camSelect = document.createElement("select");
  private camOnlineBtn = document.createElement("button");
  private camScanBtn = document.createElement("button");
  private deviceSelect = document.createElement("select");
  private scannedDevices: Array<{ deviceId: string; label: string }> = [];
  private lastFrame: GrayFrame | null = null;
  private timer: ReturnType<typeof setInterval>;

  constructor(projector: string, private readFrame: () => GrayFrame | null, private cameraFix?: CameraFixControl) {
    this.root.className = "projector-calibration"; this.root.setAttribute("role", "dialog"); this.root.setAttribute("aria-label", `Calibrate ${projector}`);
    const head = document.createElement("div"); head.className = "projector-calibration-head";
    const title = document.createElement("h2"); title.textContent = `Calibrate ${projector}`;
    const lenses = document.createElement("div"); lenses.className = "projector-calibration-lenses";
    for (const [label, input, value] of [["Cam FOV°", this.cameraFov, "60"], ["Proj FOV°", this.projectorFov, "40"]] as const) {
      const l = document.createElement("label"); l.textContent = label + " "; input.type = "number"; input.min = "10"; input.max = "170"; input.value = value;
      input.addEventListener("input", () => this.onInputsChanged?.());
      l.append(input); lenses.append(l);
    }
    head.append(title, lenses);

    this.buildCameraBar();

    const previews = document.createElement("div"); previews.className = "projector-calibration-previews";
    this.pattern.width = 640; this.pattern.height = 360;
    this.camera.width = 640; this.camera.height = 480; this.camera.setAttribute("aria-label", "Live camera preview");
    this.keyed.width = 640; this.keyed.height = 480;
    this.geometry.width = 640; this.geometry.height = 480; this.geometry.setAttribute("aria-label", "Calibration result and board grid");
    this.worldCanvas.width = 640; this.worldCanvas.height = 480; this.worldCanvas.setAttribute("aria-label", "3D world space preview");
    this.worldPreview = new WorldPreview(this.worldCanvas);
    for (const [label, canvas] of [
      ["Camera (auto-detects board)", this.camera],
      ["Calibration / Board Grid", this.geometry],
      ["3D World Space (Table / Projector / Camera)", this.worldCanvas],
    ] as const) {
      const pane = document.createElement("div"), caption = document.createElement("strong"); caption.textContent = label; pane.append(caption, canvas); previews.append(pane);
      if (canvas === this.geometry) {
        const hint = document.createElement("small");
        hint.textContent = "Drag the board corners, then select Apply corners.";
        pane.append(hint);
      }
    }

    this.camera.style.cursor = "default";
    this.geometry.style.cursor = "pointer";
    this.geometry.style.touchAction = "none";
    this.geometry.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      this.suppressCellPick = false;
      if (this.applyBoard.disabled) return;
      const position = this.geometryPointer(event);
      if (!position) return;
      const { point, scale } = position;
      const index = this.boardCorners.findIndex((p) => Math.hypot(p.x - point.x, p.y - point.y) * scale <= 14);
      if (index < 0) return;
      const corner = this.boardCorners[index];
      this.cornerDrag = { pointerId: event.pointerId, index, offset: { x: corner.x - point.x, y: corner.y - point.y } };
      this.suppressCellPick = true;
      this.geometry.setPointerCapture(event.pointerId);
      this.geometry.style.cursor = "grabbing";
    });
    this.geometry.addEventListener("pointermove", (event) => {
      const position = this.geometryPointer(event);
      if (!position) return;
      const { point, scale } = position;
      const drag = this.cornerDrag;
      if (!drag) {
        const overCorner = this.boardCorners.some((p) => Math.hypot(p.x - point.x, p.y - point.y) * scale <= 14);
        this.geometry.style.cursor = overCorner && !this.applyBoard.disabled ? "grab" : "pointer";
        return;
      }
      if (drag.pointerId !== event.pointerId || this.applyBoard.disabled) return;
      const corner = {
        x: Math.max(0, Math.min(this.geometry.width - 1, point.x + drag.offset.x)),
        y: Math.max(0, Math.min(this.geometry.height - 1, point.y + drag.offset.y)),
      };
      const corners = this.boardCorners.slice();
      corners[drag.index] = corner;
      if (!quadValid(corners)) return;
      this.boardCorners = corners;
      this.drawBoard();
      this.onInputsChanged?.();
      this.setStatus("Corners adjusted. Select Apply corners to save.");
    });
    this.geometry.addEventListener("lostpointercapture", (event) => {
      if (event.pointerId === this.cornerDrag?.pointerId) this.cornerDrag = null;
      this.geometry.style.cursor = "pointer";
    });
    this.geometry.addEventListener("click", (event) => {
      if (this.suppressCellPick || !this.onCellPick || this.boardCorners.length !== 4) return;
      const position = this.geometryPointer(event);
      if (!position) return;
      const { x, y } = position.point;
      const at = squareToQuad(this.boardCorners);
      let bestSq = -1, bestD = Infinity;
      for (let sq = 0; sq < 64; sq++) {
        const p = at(((sq % 8) + 0.5) / 8, (Math.floor(sq / 8) + 0.5) / 8);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestD) { bestD = d; bestSq = sq; }
      }
      if (bestSq >= 0) this.onCellPick(bestSq);
    });

    this.status.className = "projector-calibration-status";
    this.status.setAttribute("role", "status"); this.status.textContent = "Ready.";
    this.start.textContent = "Start calibration"; this.grid.textContent = "Show grid"; this.lines.textContent = "Lines"; this.illuminate.textContent = "Illuminate board"; this.outline.textContent = "Outline board"; this.detectBoard.textContent = "Detect board"; this.applyBoard.textContent = "Apply corners"; this.close.textContent = "Close";
    for (const toggle of [this.grid, this.illuminate, this.outline]) toggle.setAttribute("aria-pressed", "false");
    const actions = document.createElement("div"); actions.className = "projector-calibration-actions"; actions.append(this.grid, this.illuminate, this.outline, this.detectBoard, this.applyBoard, this.start, this.close);

    this.logBox.open = true;
    this.logBox.style.cssText = "margin-top:8px;border:1px solid #2b3a4f;border-radius:6px;padding:6px 8px;background:#0a111d;color:#cde0f5;";
    const logSummary = document.createElement("summary");
    logSummary.style.cssText = "cursor:pointer;font:600 12px/1.4 sans-serif;display:flex;align-items:center;gap:8px;";
    logSummary.textContent = "Calibration debug log";
    this.logCopyBtn.type = "button";
    this.logCopyBtn.textContent = "Copy log";
    this.logCopyBtn.style.cssText = "margin-left:auto;font-size:11px;padding:2px 8px;";
    this.logCopyBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      void navigator.clipboard?.writeText(this.logPre.textContent ?? "");
      this.logCopyBtn.textContent = "Copied";
      setTimeout(() => { this.logCopyBtn.textContent = "Copy log"; }, 1200);
    };
    logSummary.append(this.logCopyBtn);
    this.logPre.style.cssText = "margin:6px 0 0;max-height:190px;overflow:auto;font:11px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;word-break:break-word;";
    this.logBox.append(logSummary, this.logPre);

    this.root.append(head, this.camBar, previews, this.status, actions, this.logBox);
    this.showPattern({ kind: "black" }); this.refreshCamera(); this.refreshCamBar();
    this.timer = setInterval(() => { this.refreshCamera(); this.refreshCamBar(); }, 250);
  }

  private geometryPointer(event: MouseEvent) {
    const rect = this.geometry.getBoundingClientRect();
    const { clientLeft, clientTop, clientWidth, clientHeight, width, height } = this.geometry;
    const scale = Math.min(clientWidth / width, clientHeight / height);
    if (!scale) return null;
    return {
      scale,
      point: {
        x: (event.clientX - rect.left - clientLeft - (clientWidth - width * scale) / 2) / scale,
        y: (event.clientY - rect.top - clientTop - (clientHeight - height * scale) / 2) / scale,
      },
    };
  }

  private buildCameraBar() {
    this.camBar.className = "projector-calibration-cam";
    this.camStatus.className = "projector-calibration-cam-status";
    this.camSelect.setAttribute("aria-label", "Calibration camera");
    this.camSelect.onchange = () => {
      if (!this.cameraFix || !this.camSelect.value) return;
      this.cameraFix.selectCamera(this.camSelect.value);
      this.lastFrame = null;
      this.refreshCamBar();
    };
    this.camOnlineBtn.type = "button";
    this.camOnlineBtn.textContent = "Reconnect";
    this.camOnlineBtn.onclick = () => {
      if (!this.cameraFix) return;
      const id = this.camSelect.value || this.cameraFix.getSelectedId();
      if (id) (this.cameraFix.bringOnline ?? this.cameraFix.selectCamera)(id);
      this.lastFrame = null;
      this.refreshCamBar();
    };
    this.camScanBtn.type = "button";
    this.camScanBtn.textContent = "Scan webcams";
    this.camScanBtn.onclick = async () => {
      if (!this.cameraFix?.scanDevices) return;
      this.camScanBtn.disabled = true;
      this.camScanBtn.textContent = "Scanning…";
      try {
        this.scannedDevices = await this.cameraFix.scanDevices();
        this.populateDeviceSelect();
        if (!this.scannedDevices.length) {
          this.camStatus.textContent = "No webcam found by browser — close other apps or replug USB, then Scan again.";
        } else if (!this.lastFrame && this.scannedDevices.length === 1 && this.cameraFix.assignDevice) {
          const d = this.scannedDevices[0];
          this.cameraFix.assignDevice(d.deviceId, d.label);
          this.deviceSelect.value = d.deviceId;
          this.lastFrame = null;
        }
      } catch {
        this.camStatus.textContent = "Could not scan webcams — check browser camera permission.";
      } finally {
        this.camScanBtn.disabled = false;
        this.camScanBtn.textContent = "Scan webcams";
        this.refreshCamBar();
      }
    };
    this.deviceSelect.setAttribute("aria-label", "Webcam device");
    this.deviceSelect.hidden = true;
    this.deviceSelect.onchange = () => {
      if (!this.cameraFix?.assignDevice || !this.deviceSelect.value) return;
      const label = this.scannedDevices.find((d) => d.deviceId === this.deviceSelect.value)?.label;
      this.cameraFix.assignDevice(this.deviceSelect.value, label);
      this.lastFrame = null;
      this.refreshCamBar();
    };
    this.camBar.append(this.camStatus, this.camSelect, this.camOnlineBtn, this.camScanBtn, this.deviceSelect);
  }

  private populateDeviceSelect() {
    this.deviceSelect.replaceChildren();
    if (!this.scannedDevices.length) { this.deviceSelect.hidden = true; return; }
    const placeholder = document.createElement("option");
    placeholder.value = ""; placeholder.textContent = "Pick webcam device…";
    this.deviceSelect.append(placeholder);
    for (const d of this.scannedDevices) {
      const opt = document.createElement("option");
      opt.value = d.deviceId; opt.textContent = d.label || d.deviceId;
      this.deviceSelect.append(opt);
    }
    this.deviceSelect.hidden = false;
  }

  private refreshCamBar() {
    if (!this.cameraFix) {
      this.camBar.hidden = !!this.lastFrame;
      this.camSelect.hidden = true;
      this.camOnlineBtn.hidden = true;
      this.camScanBtn.hidden = true;
      this.deviceSelect.hidden = true;
      if (!this.lastFrame) {
        this.camBar.dataset.tone = "warn";
        this.camStatus.textContent = "No camera signal. Check that a camera is online.";
      }
      return;
    }
    this.camBar.hidden = false;
    const cams = this.cameraFix.getCameras();
    const selId = this.cameraFix.getSelectedId();
    const sel = cams.find((c) => c.id === selId) ?? cams[0];
    this.camSelect.hidden = cams.length === 0;
    if (cams.length) {
      const sig = cams.map((c) => `${c.id}:${c.label}:${c.online ? 1 : 0}`).join("|");
      if (this.camSelect.dataset.sig !== sig) {
        this.camSelect.dataset.sig = sig;
        this.camSelect.replaceChildren();
        for (const c of cams) {
          const opt = document.createElement("option");
          opt.value = c.id;
          opt.textContent = `${c.label || c.id}${c.online ? "" : " (offline)"}`;
          this.camSelect.append(opt);
        }
      }
      if (sel) this.camSelect.value = sel.id;
    }
    this.camScanBtn.hidden = !this.cameraFix.scanDevices;
    const missing = !this.lastFrame;
    this.camOnlineBtn.hidden = !sel || (sel.online && !missing);
    this.camOnlineBtn.textContent = sel && !sel.online ? "Turn online" : "Reconnect";
    const selName = sel?.label || sel?.id || "webcam";
    if (!missing) {
      const sig = this.lastFrame ? checkCameraSignal(this.lastFrame) : null;
      if (sig && !sig.ok) {
        this.camBar.dataset.tone = "warn";
        this.camStatus.textContent = sig.error ?? "Camera feed has no signal.";
      } else {
        this.camBar.dataset.tone = "ok";
        this.camStatus.textContent = sel ? `${selName} · live` : "Camera live";
      }
    } else {
      this.camBar.dataset.tone = "warn";
      if (!cams.length) this.camStatus.textContent = "Webcam missing — click Scan webcams to add one.";
      else if (sel && !sel.online) this.camStatus.textContent = `${selName} is offline — turn online or scan webcams.`;
      else this.camStatus.textContent = `No signal from ${selName} — reconnect or scan webcams.`;
    }
  }

  getPoseInputs() { return { corners: this.boardCorners.slice(), width: this.boardImage?.width ?? this.camera.width, height: this.boardImage?.height ?? this.camera.height, cameraFov: Number(this.cameraFov.value), projectorFov: Number(this.projectorFov.value) }; }
  clearBoardCorners() {
    this.boardCorners = [];
    this.cornerDrag = null;
    if (this.boardImage) this.drawBoard();
    this.boardImage = null;
  }
  setStatus(text: string) { this.status.textContent = text; }
  clearDetails() {
    this.details.replaceChildren();
    this.logPre.textContent = "";
    this.logT0 = performance.now();
  }
  addDetail(text: string) {
    const item = document.createElement("li"); item.textContent = text; this.details.append(item);
    const dt = ((performance.now() - (this.logT0 || performance.now())) / 1000).toFixed(2).padStart(6, " ");
    this.logPre.textContent += `[+${dt}s] ${text}\n`;
    this.logPre.scrollTop = this.logPre.scrollHeight;
  }
  showPattern(cmd: CalibCmd) {
    const ctx = this.pattern.getContext("2d"); if (!ctx) return;
    const w = this.pattern.width, h = this.pattern.height;
    ctx.fillStyle = cmd.kind === "white" ? "#fff" : "#000"; ctx.fillRect(0, 0, w, h);
    if (cmd.kind === "boardgrid") drawProjectedBoardGrid(ctx, w, h, cmd.boardToProj);
    if (cmd.kind === "boardoverlay") drawProjectedBoardOverlay(ctx, w, h, { boardToProj: cmd.boardToProj, illuminate: cmd.illuminate, grid: cmd.grid, outline: cmd.outline, projSize: { w: cmd.projW ?? 1280, h: cmd.projH ?? 720 } });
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
    if (cmd.kind === "colorsquares") {
      const pw = cmd.projW ?? 1280, ph = cmd.projH ?? 720;
      const hex: Record<string, string> = { red: "#ff0000", green: "#00ff00", blue: "#0000ff", yellow: "#ffff00", cyan: "#00ffff", magenta: "#ff00ff" };
      for (const sq of cmd.squares) {
        ctx.fillStyle = hex[sq.color] ?? "#fff";
        ctx.fillRect((sq.x - sq.size / 2) * w / pw, (sq.y - sq.size / 2) * h / ph, sq.size * w / pw, sq.size * h / ph);
      }
    }
    if (cmd.kind === "dot") { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(cmd.x * w / 1280, cmd.y * h / 720, Math.max(3, w / 120), 0, 2 * Math.PI); ctx.fill(); }
  }
  showDifference(dark: GrayFrame, lit: GrayFrame, detected: Pt | null) {
    if (dark.width !== lit.width || dark.height !== lit.height) return;
    this.geometry.width = lit.width; this.geometry.height = lit.height;
    const ctx = this.geometry.getContext("2d"); if (!ctx) return;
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
  setWorldState(state: WorldPreviewState) { this.worldPreview.setState(state); }
  getWorldState(): WorldPreviewState { return this.worldPreview.getState(); }
  setInputsChangedHandler(cb: (() => void) | null) { this.onInputsChanged = cb; }
  showBoard(frame: GrayFrame, corners: Pt[]) {
    if (corners.length !== 4) return;
    this.boardCorners = corners.map(c => ({ ...c }));
    this.geometry.width = frame.width; this.geometry.height = frame.height;
    const ctx = this.geometry.getContext("2d"); if (!ctx) return;
    const image = ctx.createImageData(frame.width, frame.height);
    if (frame.rgba && frame.rgba.length === frame.width * frame.height * 4) image.data.set(frame.rgba);
    else for (let i = 0; i < frame.data.length; i++) { image.data[4*i] = image.data[4*i+1] = image.data[4*i+2] = frame.data[i]; image.data[4*i+3] = 255; }
    this.boardImage = image;
    this.drawBoard();
  }
  private drawBoard() {
    const ctx = this.geometry.getContext("2d");
    if (!ctx || !this.boardImage) return;
    ctx.putImageData(this.boardImage, 0, 0);
    if (this.boardCorners.length !== 4) return;
    ctx.strokeStyle = "#00eaff";
    ctx.lineWidth = Math.max(2, this.geometry.width / 500);
    const at = squareToQuad(this.boardCorners);
    for (let n = 0; n <= 8; n++) for (let axis = 0; axis < 2; axis++) {
      const v = n / 8, a = at(axis ? 0 : v, axis ? v : 0), b = at(axis ? 1 : v, axis ? v : 1);
      if ([a.x, a.y, b.x, b.y].every(Number.isFinite)) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    }
    const radius = Math.max(6, this.geometry.width / 85);
    ctx.font = `bold ${radius * 2}px sans-serif`;
    ctx.textBaseline = "middle";
    this.boardCorners.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, 2 * Math.PI);
      ctx.fillStyle = "#00eaff";
      ctx.fill();
      ctx.strokeStyle = "#081018";
      ctx.stroke();
      const label = ["a8", "h8", "h1", "a1"][i];
      ctx.textAlign = p.x < this.geometry.width / 2 ? "left" : "right";
      const x = p.x + (ctx.textAlign === "left" ? 2 : -2) * radius;
      ctx.strokeText(label, x, p.y);
      ctx.fillText(label, x, p.y);
    });
  }
  private drawNoCameraPlaceholder() {
    const ctx = this.camera.getContext("2d"); if (!ctx) return;
    ctx.fillStyle = "#0b1116";
    ctx.fillRect(0, 0, this.camera.width, this.camera.height);
    ctx.fillStyle = "#8aa0ad";
    ctx.font = "bold 20px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("No webcam signal", this.camera.width / 2, this.camera.height / 2);
  }
  private refreshCamera() {
    const frame = this.readFrame();
    if (!frame) {
      if (!this.lastFrame) this.drawNoCameraPlaceholder();
      return;
    }
    if (frame === this.lastFrame) return;
    if (this.boardImage && (frame.width !== this.boardImage.width || frame.height !== this.boardImage.height)) {
      this.clearBoardCorners();
      this.onInputsChanged?.();
    }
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
    const aruco = detectArucoMarkers(frame);
    if (aruco.length) {
      ctx.strokeStyle = "#39ff14"; ctx.fillStyle = "#39ff14"; ctx.lineWidth = 2; ctx.font = "bold 14px sans-serif";
      const names = ["a8", "h8", "h1", "a1"];
      for (const m of aruco) {
        ctx.beginPath();
        m.corners.forEach((pt, idx) => idx ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y));
        ctx.closePath(); ctx.stroke();
        ctx.fillText(`ID ${m.id}${names[m.id] ? ` (${names[m.id]})` : ""}`, m.center.x + 6, m.center.y - 6);
      }
    }
  }
  dispose() { clearInterval(this.timer); this.worldPreview.dispose(); this.root.remove(); }
}

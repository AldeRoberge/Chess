import { loadMapping } from "./mapping/store";
import { docTitle } from "./ui/route";
import { initialSceneState } from "./scene/types";
import type { InMsg, OutMsg } from "./ui/channel";
import { openChannel } from "./ui/channel";
import { FxEngine } from "./fx/engine";
import { ProjectorOutput } from "./world/output";
import { drawProjectedBoardGrid, drawProjectedBoardHighlight, drawProjectedBoardOverlay } from "./mapping/drawBoardGrid";
import { applyH } from "./vision/homography";
import { ARUCO_4X4_50 } from "./vision/aruco";
import { SQUARE_COLOR_HEX, type SquareColor } from "./mapping/colorSquareCalibration";

const PERSISTENT_CALIB = new Set(["black", "white", "grid", "lines", "pairs", "boardgrid", "boardhighlight", "boardoverlay"]);
const readSession = <T>(key: string): T | null => {
  try { const raw = sessionStorage.getItem(key); return raw ? JSON.parse(raw) as T : null; } catch { return null; }
};
const writeSession = (key: string, val: unknown) => {
  try { if (val == null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, JSON.stringify(val)); } catch { /* storage unavailable */ }
};

/** Runs in the projector window: ?output=<projector index>. Fullscreen on dblclick. */
export function startOutputPage(index: number) {
  document.body.className = "output";
  document.title = docTitle(`Projector ${index + 1} Output`);
  document.body.innerHTML = `<canvas id="o"></canvas><canvas id="u"></canvas><canvas id="c"></canvas><div class="hint">Projector ${index + 1} Output <button type="button" id="fullscreen-output">Enter fullscreen</button> <button type="button" id="close-output">Close</button></div>`;
  const canvas = document.getElementById("o") as HTMLCanvasElement, uncal = document.getElementById("u") as HTMLCanvasElement, calib = document.getElementById("c") as HTMLCanvasElement;
  const stateKey = `cx.output.state.v1.${index}`, calibKey = `cx.output.calib.v1.${index}`;
  const savedState = readSession<{ scene?: ReturnType<typeof initialSceneState>; overlay?: any }>(stateKey);
  let cfg = loadMapping();
  let out = new ProjectorOutput(canvas, cfg, Math.min(index, cfg.projectors.length - 1), 1);
  let scene = savedState?.scene ?? initialSceneState();
  const fx = new FxEngine(); // this window paints its own copy of the table effects
  let overlay: any = savedState?.overlay ?? { game: null, director: null, hint: null };
  let renderOverlay: any = { ...overlay, fx }; // rebuilt when the overlay changes, not every frame
  let calibCmd: any = readSession(calibKey);
  let calibShown: boolean | null = null;
  let uncalShown: boolean | null = null;
  let uncalDirty = true;
  const isCalibrated = () => {
    const id = cfg.projectors[Math.min(index, cfg.projectors.length - 1)]?.id;
    const cal = id ? cfg.calibration[id] : undefined;
    return Boolean(cal && Array.isArray(cal.camToProj) && cal.camToProj.length === 9 && Number.isFinite(cal.rms));
  };
  const drawUncalibrated = () => {
    const uctx = uncal.getContext("2d");
    if (!uctx) return;
    const w = uncal.width, h = uncal.height;
    uctx.fillStyle = "#0b2e6f";
    uctx.fillRect(0, 0, w, h);
    const step = Math.max(40, Math.round(Math.min(w, h) / 12));
    uctx.strokeStyle = "rgba(120, 195, 255, 0.35)";
    uctx.lineWidth = Math.max(1, Math.round(w / 960));
    for (let x = 0; x <= w; x += step) { uctx.beginPath(); uctx.moveTo(x, 0); uctx.lineTo(x, h); uctx.stroke(); }
    for (let y = 0; y <= h; y += step) { uctx.beginPath(); uctx.moveTo(0, y); uctx.lineTo(w, y); uctx.stroke(); }
    uctx.strokeStyle = "#4da3ff";
    uctx.lineWidth = Math.max(3, Math.round(w / 320));
    uctx.strokeRect(2, 2, w - 4, h - 4);
    const smallSize = Math.max(12, Math.round(Math.min(w, h) / 40));
    const fontSize = Math.max(24, Math.round(Math.min(w, h) / 11));
    uctx.textAlign = "center";
    uctx.textBaseline = "middle";
    uctx.font = `600 ${smallSize}px sans-serif`;
    uctx.fillStyle = "rgba(255, 140, 140, 0.78)";
    const stepX = Math.max(140, Math.round(w / 4));
    const stepY = Math.max(80, Math.round(h / 5));
    for (let y = stepY / 2; y < h; y += stepY) {
      for (let x = stepX / 2; x < w; x += stepX) {
        if (Math.abs(x - w / 2) < w * 0.28 && Math.abs(y - h / 2) < fontSize * 1.1) continue;
        uctx.fillText("please calibrate", x, y);
      }
    }
    uctx.font = `bold ${fontSize}px sans-serif`;
    uctx.fillStyle = "#ff2b2b";
    uctx.fillText("REQUIRE CALIBRATION", w / 2, h / 2);
    uncalDirty = false;
  };
  let lastSavedStateAt = 0;
  const saveStateNow = () => { lastSavedStateAt = performance.now(); writeSession(stateKey, { scene, overlay }); };
  const ch = openChannel();
  ch.onmessage = (e: MessageEvent<OutMsg>) => {
    const m = e.data;
    if (m.type === "state") {
      scene = m.scene; overlay = m.overlay; renderOverlay = { ...overlay, fx };
      for (const c of m.fx ?? []) fx.spawn(c, performance.now());
      if (performance.now() - lastSavedStateAt > 1000) saveStateNow();
    }
    else if (m.type === "calib") {
      if (m.cmd.head != null && m.cmd.head !== index) return;
      if (m.cmd.kind === "close") {
        void document.exitFullscreen?.().catch(() => {});
        ch.postMessage({ type: "closed", index } satisfies InMsg);
        window.close();
        return;
      }
      calibCmd = m.cmd.kind === "end" ? null : m.cmd;
      writeSession(calibKey, calibCmd && PERSISTENT_CALIB.has(calibCmd.kind) ? calibCmd : null);
    }
    else if (m.type === "mapping") { cfg = loadMapping(); out.rebuild(cfg, Math.min(index, cfg.projectors.length - 1)); uncalDirty = true; }
    else if (m.type === "ping" && (m.head == null || m.head === index)) {
      ch.postMessage({ type: "size", index, w: window.innerWidth, h: window.innerHeight } satisfies InMsg);
    }
    else if (m.type === "reload") {
      saveStateNow();
      const reload = () => location.reload();
      if (typeof fetch === "function") void fetch(location.href, { cache: "reload" }).catch(() => {}).finally(reload);
      else reload();
    }
  };
  const size = () => {
    const w = window.innerWidth, h = window.innerHeight;
    out.resize(w, h); uncal.width = w; uncal.height = h; calib.width = w; calib.height = h;
    uncalDirty = true;
    ch.postMessage({ type: "size", index, w, h } satisfies InMsg);
  };
  window.addEventListener("resize", size); size();
  window.addEventListener("pagehide", () => { saveStateNow(); ch.postMessage({ type: "closed", index } satisfies InMsg); });
  const fullscreen = async (silent = false) => {
    try {
      const getDetails = (window as Window & { getScreenDetails?: () => Promise<{ screens: Array<{ isPrimary?: boolean }> }> }).getScreenDetails;
      let screen: { isPrimary?: boolean } | undefined;
      if (getDetails) {
        try {
          const details = await getDetails.call(window);
          screen = details.screens.find((s) => !s.isPrimary);
        } catch { /* permission not granted */ }
      }
      const req = (document.documentElement as HTMLElement & { requestFullscreen?: (opts?: { screen?: unknown }) => Promise<void> }).requestFullscreen;
      if (!req) return;
      const p = screen ? req.call(document.documentElement, { screen }) : req.call(document.documentElement);
      if (p && typeof p.catch === "function") {
        await p.catch(() => {
          if (!silent) {
            const hint = document.querySelector(".hint");
            if (hint) hint.append(" Fullscreen was blocked; try again from this window.");
          }
        });
      }
    } catch { /* ignore */ }
  };
  document.getElementById("fullscreen-output")!.addEventListener("click", () => void fullscreen(false));
  document.getElementById("close-output")!.addEventListener("click", () => {
    void document.exitFullscreen?.().catch(() => {});
    ch.postMessage({ type: "closed", index } satisfies InMsg);
    window.close();
  });
  document.addEventListener("dblclick", () => void fullscreen(false));
  void fullscreen(true);
  const loop = (t: number) => {
    if (calibCmd) {
      if (uncalShown !== false) { uncal.style.display = "none"; uncalShown = false; }
      if (calibShown !== true) { calib.style.display = "block"; calibShown = true; }
      const c = calib.getContext("2d")!, w = calib.width, h = calib.height;
      const savedSize = cfg.calibration[cfg.projectors[Math.min(index, cfg.projectors.length - 1)]?.id]?.projSize;
      const pw = calibCmd.projW ?? savedSize?.w ?? 1280, ph = calibCmd.projH ?? savedSize?.h ?? 720;
      if (calibCmd.kind === "grid") {
        const n = 8, cw = w / n, ch = h / n;
        for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) { c.fillStyle = (r + col) % 2 ? "#fff" : "#111"; c.fillRect(col * cw, r * ch, cw + 1, ch + 1); }
      } else if (calibCmd.kind === "boardgrid") {
        drawProjectedBoardGrid(c, w, h, calibCmd.boardToProj, { w: pw, h: ph });
      } else if (calibCmd.kind === "boardhighlight") {
        drawProjectedBoardHighlight(c, w, h, calibCmd.boardToProj, { w: pw, h: ph });
      } else if (calibCmd.kind === "boardoverlay") {
        drawProjectedBoardOverlay(c, w, h, { boardToProj: calibCmd.boardToProj, illuminate: calibCmd.illuminate, grid: calibCmd.grid, outline: calibCmd.outline, projSize: { w: pw, h: ph } });
      } else if (calibCmd.kind === "cell") {
        c.fillStyle = "#000"; c.fillRect(0, 0, w, h);
        const col = calibCmd.sq % 8, row = Math.floor(calibCmd.sq / 8);
        const corners = [[col, row], [col + 1, row], [col + 1, row + 1], [col, row + 1]].map(([u, v]) => applyH(calibCmd.boardToProj, u, v));
        if (corners.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))) {
          c.fillStyle = calibCmd.color ?? "#00ffaa";
          c.beginPath();
          corners.forEach((p, idx) => { const x = p.x * w / pw, y = p.y * h / ph; idx ? c.lineTo(x, y) : c.moveTo(x, y); });
          c.closePath(); c.fill();
        }
      } else if (calibCmd.kind === "lines") {
        c.fillStyle = "#000"; c.fillRect(0, 0, w, h); c.strokeStyle = "#00ffff"; c.lineWidth = Math.max(2, w / 640);
        for (let n = 0; n <= 4; n++) {
          const v = 0.25 + n * 0.125;
          c.beginPath(); c.moveTo(v * w, 0.25 * h); c.lineTo(v * w, 0.75 * h); c.stroke();
          c.beginPath(); c.moveTo(0.25 * w, v * h); c.lineTo(0.75 * w, v * h); c.stroke();
        }
      } else if (calibCmd.kind === "pairs") {
        c.fillStyle = "#000"; c.fillRect(0, 0, w, h);
        c.fillStyle = { red: "#ff0000", green: "#00ff00", blue: "#0000ff" }[calibCmd.color as "red" | "green" | "blue"];
        const side = Math.min(w, h) * 0.12;
        for (const x of [0.4, 0.6]) c.fillRect(x * w - side / 2, h / 2 - side / 2, side, side);
      } else {
        c.fillStyle = calibCmd.kind === "white" ? "#fff" : "#000"; c.fillRect(0, 0, w, h);
        if (calibCmd.kind === "square") { c.fillStyle = "#fff"; c.fillRect((calibCmd.x - calibCmd.size / 2) * w / pw, (calibCmd.y - calibCmd.size / 2) * h / ph, calibCmd.size * w / pw, calibCmd.size * h / ph); }
        if (calibCmd.kind === "circle") { c.fillStyle = "#fff"; c.beginPath(); c.ellipse(calibCmd.x * w / pw, calibCmd.y * h / ph, calibCmd.r * w / pw, calibCmd.r * h / ph, 0, 0, 2 * Math.PI); c.fill(); }
        if (calibCmd.kind === "triangle") {
          const cx = calibCmd.x * w / pw, cy = calibCmd.y * h / ph, rx = calibCmd.size * w / pw, ry = calibCmd.size * h / ph, a0 = (calibCmd.angle ?? 0) - Math.PI / 2;
          c.fillStyle = "#fff"; c.beginPath();
          for (let k = 0; k < 3; k++) { const a = a0 + k * 2 * Math.PI / 3; const px = cx + rx * Math.cos(a), py = cy + ry * Math.sin(a); k ? c.lineTo(px, py) : c.moveTo(px, py); }
          c.closePath(); c.fill();
        }
        if (calibCmd.kind === "dot") {
          c.fillStyle = "#fff"; c.beginPath();
          if (calibCmd.r != null) c.ellipse(calibCmd.x * (w / pw), calibCmd.y * (h / ph), calibCmd.r * (w / pw), calibCmd.r * (h / ph), 0, 0, 2 * Math.PI);
          else c.arc(calibCmd.x * (w / pw), calibCmd.y * (h / ph), Math.max(6, w / 120), 0, 7);
          c.fill();
        }
        if (calibCmd.kind === "colorsquares") {
          const sx = w / pw, sy = h / ph;
          for (const sq of calibCmd.squares as { color: SquareColor; x: number; y: number; size: number }[]) {
            c.fillStyle = SQUARE_COLOR_HEX[sq.color] ?? "#fff";
            const sw = sq.size * sx, sh = sq.size * sy;
            c.fillRect(sq.x * sx - sw / 2, sq.y * sy - sh / 2, sw, sh);
          }
        }
        if (calibCmd.kind === "aruco") {
          for (const m of calibCmd.markers as { id: number; x: number; y: number; size: number }[]) {
            const bits = ARUCO_4X4_50[m.id];
            if (bits == null) continue;
            const sx = w / pw, sy = h / ph;
            const mw = m.size * sx, mh = m.size * sy;
            const mx = m.x * sx - mw / 2, my = m.y * sy - mh / 2;
            const padX = mw * 0.25, padY = mh * 0.25;
            c.fillStyle = "#fff";
            c.fillRect(mx - padX, my - padY, mw + 2 * padX, mh + 2 * padY);
            c.fillStyle = "#000";
            c.fillRect(mx, my, mw, mh);
            const cw = mw / 6, ch = mh / 6;
            c.fillStyle = "#fff";
            for (let r = 0; r < 4; r++) {
              for (let col = 0; col < 4; col++) {
                if ((bits >> (15 - (r * 4 + col))) & 1) {
                  c.fillRect(mx + (col + 1) * cw, my + (r + 1) * ch, cw + 0.5, ch + 0.5);
                }
              }
            }
          }
        }
      }
    } else {
      if (calibShown !== false) { calib.style.display = "none"; calibShown = false; }
      const showUncal = !isCalibrated();
      if (uncalShown !== showUncal) { uncal.style.display = showUncal ? "block" : "none"; uncalShown = showUncal; if (showUncal) uncalDirty = true; }
      if (showUncal && uncalDirty) drawUncalibrated();
      out.render(scene, renderOverlay, t);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

import { loadMapping } from "./mapping/store";
import { initialSceneState } from "./scene/types";
import type { InMsg, OutMsg } from "./ui/channel";
import { openChannel } from "./ui/channel";
import { FxEngine } from "./fx/engine";
import { ProjectorOutput } from "./world/output";
import { drawProjectedBoardGrid, drawProjectedBoardHighlight } from "./mapping/drawBoardGrid";
import { applyH } from "./vision/homography";

/** Runs in the projector window: ?output=<projector index>. Fullscreen on dblclick. */
export function startOutputPage(index: number) {
  document.body.className = "output";
  document.title = `Projector ${index + 1} Output`;
  document.body.innerHTML = `<canvas id="o"></canvas><canvas id="c"></canvas><div class="hint">Projector ${index + 1} Output <button type="button" id="fullscreen-output">Enter fullscreen</button></div>`;
  const canvas = document.getElementById("o") as HTMLCanvasElement, calib = document.getElementById("c") as HTMLCanvasElement;
  let cfg = loadMapping();
  let out = new ProjectorOutput(canvas, cfg, Math.min(index, cfg.projectors.length - 1), 1);
  let scene = initialSceneState();
  const fx = new FxEngine(); // this window paints its own copy of the table effects
  let overlay: any = { game: null, director: null, hint: null };
  let renderOverlay: any = { ...overlay, fx }; // rebuilt when the overlay changes, not every frame
  let calibCmd: any = null;
  let calibShown: boolean | null = null;
  const ch = openChannel();
  ch.onmessage = (e: MessageEvent<OutMsg>) => {
    const m = e.data;
    if (m.type === "state") { scene = m.scene; overlay = m.overlay; renderOverlay = { ...overlay, fx }; for (const c of m.fx ?? []) fx.spawn(c, performance.now()); }
    else if (m.type === "calib") {
      if (m.cmd.head != null && m.cmd.head !== index) return;
      calibCmd = m.cmd.kind === "end" ? null : m.cmd;
    }
    else if (m.type === "mapping") { cfg = loadMapping(); out.rebuild(cfg, Math.min(index, cfg.projectors.length - 1)); }
    else if (m.type === "ping" && (m.head == null || m.head === index)) {
      ch.postMessage({ type: "size", index, w: window.innerWidth, h: window.innerHeight } satisfies InMsg);
    }
  };
  const size = () => {
    const w = window.innerWidth, h = window.innerHeight;
    out.resize(w, h); calib.width = w; calib.height = h;
    ch.postMessage({ type: "size", index, w, h } satisfies InMsg);
  };
  window.addEventListener("resize", size); size();
  window.addEventListener("pagehide", () => ch.postMessage({ type: "closed", index } satisfies InMsg));
  const fullscreen = () => {
    const request = document.documentElement.requestFullscreen?.();
    if (request && typeof request.catch === "function") void request.catch(() => { const hint = document.querySelector(".hint"); if (hint) hint.append(" Fullscreen was blocked; try again from this window."); });
  };
  document.getElementById("fullscreen-output")!.addEventListener("click", fullscreen);
  document.addEventListener("dblclick", fullscreen);
  const loop = (t: number) => {
    if (calibCmd) {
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
        if (calibCmd.kind === "dot") { c.fillStyle = "#fff"; c.beginPath(); c.arc(calibCmd.x * (w / pw), calibCmd.y * (h / ph), Math.max(6, w / 120), 0, 7); c.fill(); }
      }
    } else { if (calibShown !== false) { calib.style.display = "none"; calibShown = false; } out.render(scene, renderOverlay, t); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

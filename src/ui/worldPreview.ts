import type { PoseEstimate } from "../mapping/store";
import { SQUARE, TABLE_Y, boardToWorld } from "../world/coords";

export interface WorldPreviewState {
  camera?: PoseEstimate | null;
  projector?: PoseEstimate | null;
  cameraFov?: number;
  projectorFov?: number;
  cameraAspect?: number;
  projAspect?: number;
  cameraLabel?: string;
  projectorLabel?: string;
  status?: string;
}

type Vec3 = [number, number, number];
type ProjPt = { x: number; y: number; z: number };

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => {
  const l = norm(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
};

const validPose = (p?: PoseEstimate | null): p is PoseEstimate =>
  !!p && [...p.pos, ...p.target].every(Number.isFinite);

/** Lightweight interactive 3D world-space preview (table, board, camera, projector) on a 2D canvas. */
export class WorldPreview {
  private state: WorldPreviewState = {};
  private yaw = 0.62;
  private pitch = 0.46;
  private distance = 2.6;
  private target: Vec3 = [0, TABLE_Y + 0.12, 0];
  private userOrbited = false;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.canvas.style.cursor = "grab";
    this.canvas.addEventListener("pointerdown", this.onDown);
    this.canvas.addEventListener("pointermove", this.onMove);
    this.canvas.addEventListener("pointerup", this.onUp);
    this.canvas.addEventListener("pointercancel", this.onUp);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.canvas.addEventListener("dblclick", this.onDblClick);
    this.render();
  }

  private onDown = (e: PointerEvent) => {
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.canvas.style.cursor = "grabbing";
    this.canvas.setPointerCapture?.(e.pointerId);
  };

  private onMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.yaw -= dx * 0.01;
    this.pitch = Math.max(0.08, Math.min(1.45, this.pitch + dy * 0.01));
    this.userOrbited = true;
    this.render();
  };

  private onUp = (e: PointerEvent) => {
    if (!this.dragging) return;
    this.dragging = false;
    this.canvas.style.cursor = "grab";
    this.canvas.releasePointerCapture?.(e.pointerId);
  };

  private onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey) return; // a plain wheel scrolls the page; Ctrl+wheel (or a pinch) zooms
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.1 : 0.9;
    this.distance = Math.max(1.0, Math.min(8.0, this.distance * factor));
    this.userOrbited = true;
    this.render();
  };

  private onDblClick = () => {
    this.userOrbited = false;
    this.yaw = 0.62;
    this.pitch = 0.46;
    this.fitToScene();
    this.render();
  };

  setState(next: WorldPreviewState) {
    this.state = { ...next };
    if (!this.userOrbited) this.fitToScene();
    this.render();
  }

  getState(): WorldPreviewState {
    return { ...this.state };
  }

  private fitToScene() {
    const pts: Vec3[] = [
      [-0.65, TABLE_Y, -0.45],
      [0.65, TABLE_Y, 0.45],
      [0, TABLE_Y, 0],
    ];
    if (validPose(this.state.camera)) pts.push(this.state.camera.pos);
    if (validPose(this.state.projector)) pts.push(this.state.projector.pos);

    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) {
      for (let k = 0; k < 3; k++) {
        if (p[k] < min[k]) min[k] = p[k];
        if (p[k] > max[k]) max[k] = p[k];
      }
    }
    this.target = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const span = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    this.distance = Math.max(2.1, Math.min(6.5, span * 1.35));
  }

  render() {
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const w = this.canvas.width || 640;
    const h = this.canvas.height || 480;

    // Background
    ctx.fillStyle = "#070c12";
    ctx.fillRect(0, 0, w, h);

    // Camera basis
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const camPos: Vec3 = [
      this.target[0] + this.distance * cp * sy,
      this.target[1] + this.distance * sp,
      this.target[2] + this.distance * cp * cy,
    ];
    const forward = unit(sub(this.target, camPos));
    const right = unit(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const focal = (h / 2) / Math.tan((48 * Math.PI) / 360);

    const project = (p: Vec3): ProjPt | null => {
      const rel = sub(p, camPos);
      const cz = dot(rel, forward);
      if (cz <= 0.08) return null;
      const cx = dot(rel, right);
      const cyVal = dot(rel, up);
      return { x: w / 2 + (cx / cz) * focal, y: h / 2 - (cyVal / cz) * focal, z: cz };
    };

    const drawLine3 = (a: Vec3, b: Vec3, color: string, width = 1, dash: number[] = []) => {
      const pa = project(a), pb = project(b);
      if (!pa || !pb) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (dash.length) ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
      ctx.restore();
    };

    type Poly = { pts: ProjPt[]; z: number; fill: string; stroke?: string; lineWidth?: number };
    const polys: Poly[] = [];
    const pushPoly = (worldPts: Vec3[], fill: string, stroke?: string, lineWidth = 1) => {
      const pts: ProjPt[] = [];
      let zSum = 0;
      for (const wp of worldPts) {
        const pp = project(wp);
        if (!pp) return;
        pts.push(pp);
        zSum += pp.z;
      }
      polys.push({ pts, z: zSum / pts.length, fill, stroke, lineWidth });
    };

    // 1. Floor grid (y = 0)
    for (let g = -1.5; g <= 1.501; g += 0.5) {
      const major = Math.abs(g) < 0.01;
      const col = major ? "rgba(100,140,180,0.28)" : "rgba(70,95,125,0.16)";
      drawLine3([g, 0, -1.5], [g, 0, 1.5], col, 1);
      drawLine3([-1.5, 0, g], [1.5, 0, g], col, 1);
    }

    // 2. Table legs
    for (const [lx, lz] of [[-0.6, -0.4], [0.6, -0.4], [-0.6, 0.4], [0.6, 0.4]]) {
      drawLine3([lx, 0, lz], [lx, TABLE_Y, lz], "#6b4c35", 3);
    }

    // 3. Table top (1.3m x 0.9m at y = TABLE_Y)
    pushPoly(
      [[-0.65, TABLE_Y, -0.45], [0.65, TABLE_Y, -0.45], [0.65, TABLE_Y, 0.45], [-0.65, TABLE_Y, 0.45]],
      "#3a281c",
      "#8c6548",
      1.5,
    );

    // 4. Chessboard squares (8x8)
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const dark = (r + c) % 2 === 1;
        pushPoly(
          [
            boardToWorld(c, r),
            boardToWorld(c + 1, r),
            boardToWorld(c + 1, r + 1),
            boardToWorld(c, r + 1),
          ],
          dark ? "#4e3a2b" : "#cfc2ae",
          "rgba(0,0,0,0.15)",
          0.5,
        );
      }
    }

    // Flush depth-sorted surface polygons
    polys.sort((a, b) => b.z - a.z);
    for (const poly of polys) {
      ctx.fillStyle = poly.fill;
      ctx.beginPath();
      poly.pts.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      if (poly.stroke) {
        ctx.strokeStyle = poly.stroke;
        ctx.lineWidth = poly.lineWidth ?? 1;
        ctx.stroke();
      }
    }

    // Board border & corner labels
    const halfB = SQUARE * 4;
    const bCorners: [string, Vec3][] = [
      ["a8", [-halfB, TABLE_Y, -halfB]],
      ["h8", [halfB, TABLE_Y, -halfB]],
      ["h1", [halfB, TABLE_Y, halfB]],
      ["a1", [-halfB, TABLE_Y, halfB]],
    ];
    for (let i = 0; i < 4; i++) {
      drawLine3(bCorners[i][1], bCorners[(i + 1) % 4][1], "#00e5ff", 1.5);
    }
    ctx.font = "600 10px sans-serif";
    ctx.fillStyle = "#9beeff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const [name, wp] of bCorners) {
      const pp = project(wp);
      if (pp) ctx.fillText(name, pp.x, pp.y - 8);
    }

    // 5. Camera & Projector frusta
    const drawDevice = (
      pose: PoseEstimate,
      fovY: number,
      aspect: number,
      color: string,
      fillTint: string,
      label: string,
    ) => {
      const pos = pose.pos;
      const tgt = pose.target;
      const fwd = unit(sub(tgt, pos));
      const refUp: Vec3 = Math.abs(fwd[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0];
      const rgt = unit(cross(fwd, refUp));
      const u = cross(rgt, fwd);
      const tanY = Math.tan((fovY * Math.PI) / 360);
      const tanX = tanY * aspect;

      const corners: Vec3[] = [];
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const dir = unit(add(fwd, add(scale(rgt, sx * tanX), scale(u, sy * tanY))));
        let t = 0.55;
        if (dir[1] < -0.04 && pos[1] > TABLE_Y) {
          t = Math.min(4.0, Math.max(0.2, (TABLE_Y - pos[1]) / dir[1]));
        }
        corners.push(add(pos, scale(dir, t)));
      }

      // Frustum footprint on table / end plane
      const pCorners = corners.map(project);
      if (pCorners.every((c): c is ProjPt => c !== null)) {
        ctx.fillStyle = fillTint;
        ctx.beginPath();
        pCorners.forEach((p, idx) => (idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
      }
      for (let i = 0; i < 4; i++) {
        drawLine3(pos, corners[i], color, 1.2, [4, 3]);
        drawLine3(corners[i], corners[(i + 1) % 4], color, 1.2);
      }

      // Sightline to board center or target
      const aimT = fwd[1] < -0.04 && pos[1] > TABLE_Y ? (TABLE_Y - pos[1]) / fwd[1] : 0.7;
      const aimPt = add(pos, scale(fwd, Math.min(4.0, Math.max(0.2, aimT))));
      drawLine3(pos, aimPt, color, 1.8);

      // Device marker sphere + label
      const pPos = project(pos);
      if (pPos) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(pPos.x, pPos.y, 6, 0, 2 * Math.PI);
        ctx.fill();
        ctx.strokeStyle = "#061018";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const heightAboveTable = (pos[1] - TABLE_Y).toFixed(2);
        const tag = `${label} (${heightAboveTable}m up)`;
        ctx.font = "bold 11px sans-serif";
        const tw = ctx.measureText(tag).width + 8;
        ctx.fillStyle = "rgba(6, 12, 18, 0.82)";
        ctx.fillRect(pPos.x - tw / 2, pPos.y - 23, tw, 15);
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(tag, pPos.x, pPos.y - 15.5);
      }
    };

    const camOk = validPose(this.state.camera);
    const projOk = validPose(this.state.projector);

    if (camOk) {
      drawDevice(
        this.state.camera!,
        this.state.cameraFov ?? 60,
        this.state.cameraAspect ?? 4 / 3,
        "#39dfff",
        "rgba(57, 223, 255, 0.10)",
        this.state.cameraLabel ?? "Camera",
      );
    }
    if (projOk) {
      drawDevice(
        this.state.projector!,
        this.state.projectorFov ?? 40,
        this.state.projAspect ?? 16 / 9,
        "#ffb34d",
        "rgba(255, 179, 77, 0.12)",
        this.state.projectorLabel ?? "Projector",
      );
    }

    // HUD legend
    ctx.font = "11px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "rgba(6, 12, 18, 0.72)";
    ctx.fillRect(8, 8, camOk || projOk ? 186 : 230, 36);

    ctx.fillStyle = camOk ? "#39dfff" : "#6c8294";
    ctx.fillText(`● ${this.state.cameraLabel ?? "Camera"}: ${camOk ? "placed" : "detecting…"}`, 14, 12);
    ctx.fillStyle = projOk ? "#ffb34d" : "#6c8294";
    ctx.fillText(`● ${this.state.projectorLabel ?? "Projector"}: ${projOk ? "placed" : "detecting…"}`, 14, 27);

    if (this.state.status) {
      ctx.fillStyle = "#b8cde0";
      ctx.textAlign = "right";
      ctx.fillText(this.state.status, w - 10, 12);
    }

    ctx.fillStyle = "rgba(180, 200, 220, 0.65)";
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.font = "10px sans-serif";
    ctx.fillText("Drag to orbit · Scroll to zoom · Double-click to reset", w - 8, h - 6);
  }

  dispose() {
    this.canvas.removeEventListener("pointerdown", this.onDown);
    this.canvas.removeEventListener("pointermove", this.onMove);
    this.canvas.removeEventListener("pointerup", this.onUp);
    this.canvas.removeEventListener("pointercancel", this.onUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("dblclick", this.onDblClick);
  }
}

import type { GrayFrame, Pt } from "../vision/types";
import { applyH, solveHomography } from "../vision/homography";
import { fitHomography } from "./autocal";

export interface SquarePattern { kind: "square"; x: number; y: number; size: number }
export interface SquareObservation { projector: Pt[]; camera: Pt[] }
export interface SquareScanResult { camToProj: number[]; projToCam: number[]; rms: number; validationRms: number; squares: number }

const cross = (a: Pt, b: Pt, c: Pt) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const area = (p: Pt[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i+1)%p.length]; return s + a.x*b.y-b.x*a.y; }, 0)) / 2;
function hull(points: Pt[]): Pt[] {
  points.sort((a,b) => a.x-b.x || a.y-b.y);
  const lower: Pt[] = [], upper: Pt[] = [];
  for (const p of points) { while (lower.length > 1 && cross(lower[lower.length-2], lower[lower.length-1], p) <= 0) lower.pop(); lower.push(p); }
  for (const p of points.slice().reverse()) { while (upper.length > 1 && cross(upper[upper.length-2], upper[upper.length-1], p) <= 0) upper.pop(); upper.push(p); }
  lower.pop(); upper.pop(); return lower.concat(upper);
}

function fitLine(points: Pt[]): { nx: number; ny: number; d: number } | null {
  if (points.length < 2) return null;
  let mx = 0, my = 0;
  for (const p of points) { mx += p.x; my += p.y; }
  mx /= points.length; my /= points.length;
  let cxx = 0, cyy = 0, cxy = 0;
  for (const p of points) { const dx = p.x - mx, dy = p.y - my; cxx += dx * dx; cyy += dy * dy; cxy += dx * dy; }
  // Smallest eigenvector of 2x2 covariance gives the line normal (nx, ny).
  const tr = cxx + cyy, det = cxx * cyy - cxy * cxy;
  const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const lam = tr / 2 - disc;
  let nx = cxy, ny = lam - cxx;
  if (Math.hypot(nx, ny) < 1e-9) { nx = lam - cyy; ny = cxy; }
  const len = Math.hypot(nx, ny);
  if (len < 1e-9) return null;
  nx /= len; ny /= len;
  return { nx, ny, d: nx * mx + ny * my };
}

function refineQuad(quad: Pt[], boundary: Pt[]): Pt[] {
  const lines: ({ nx: number; ny: number; d: number } | null)[] = [];
  for (let k = 0; k < 4; k++) {
    const a = quad[k], b = quad[(k + 1) % 4];
    const ex = b.x - a.x, ey = b.y - a.y, len = Math.hypot(ex, ey);
    if (len < 1e-3) { lines.push(null); continue; }
    const ux = ex / len, uy = ey / len, nx = -uy, ny = ux;
    const tol = Math.max(3, len * 0.06);
    const pts = boundary.filter(p => {
      const px = p.x - a.x, py = p.y - a.y;
      const along = px * ux + py * uy, perp = Math.abs(px * nx + py * ny);
      return perp <= tol && along >= len * 0.05 && along <= len * 0.95;
    });
    lines.push(fitLine(pts));
  }
  return quad.map((orig, k) => {
    const l1 = lines[(k + 3) % 4], l2 = lines[k];
    if (!l1 || !l2) return orig;
    const det = l1.nx * l2.ny - l2.nx * l1.ny;
    if (Math.abs(det) < 1e-4) return orig;
    const x = (l1.d * l2.ny - l2.d * l1.ny) / det;
    const y = (l1.nx * l2.d - l2.nx * l1.d) / det;
    const edgeLen = Math.hypot(quad[(k + 1) % 4].x - orig.x, quad[(k + 1) % 4].y - orig.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.hypot(x - orig.x, y - orig.y) > Math.max(10, edgeLen * 0.25)) return orig;
    return { x, y };
  });
}

/** Find a complete projected quadrilateral from keyed camera pixels; reject clipped/fragmentary regions. */
export function detectProjectedSquare(dark: GrayFrame, lit: GrayFrame): Pt[] | null {
  if (dark.width !== lit.width || dark.height !== lit.height) return null;
  const w = lit.width, h = lit.height, n = w*h, hist = new Uint32Array(511);
  for (let i = 0; i < n; i++) hist[lit.data[i]-dark.data[i]+255]++;
  let total = 0, offset = 0;
  for (let i = 0; i < hist.length; i++) { total += hist[i]; if (total > n/2) { offset = i-255; break; } }
  total = 0; let p98 = 0;
  for (let i = 0; i < hist.length; i++) { total += hist[i]; if (total >= n * 0.98) { p98 = (i - 255) - offset; break; } }
  const thr = Math.max(8, Math.min(12, p98 * 0.12));
  const raw = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (lit.data[i]-dark.data[i]-offset > thr) raw[i] = 1;
  // 3x3 morphological closing (dilate then erode) to bridge dark-square gaps and piece shadows
  const dilated = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let hit = 0;
    for (let dy = -1; dy <= 1 && !hit; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= 0 && xx < w && raw[yy * w + xx]) { hit = 1; break; } }
    }
    dilated[y * w + x] = hit;
  }
  const mask = new Uint8Array(n), closed = new Uint8Array(n), queue = new Int32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let all = 1;
    for (let dy = -1; dy <= 1 && all; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= 0 && xx < w && !dilated[yy * w + xx]) { all = 0; break; } }
    }
    mask[y * w + x] = closed[y * w + x] = all;
  }
  let best: Pt[] | null = null, bestCount = 0;
  for (let start = 0; start < n; start++) {
    if (!mask[start]) continue;
    let head = 0, tail = 0, clipped = false; const boundary: Pt[] = [];
    queue[tail++] = start; mask[start] = 0;
    while (head < tail) {
      const i = queue[head++], x = i % w, y = Math.floor(i / w);
      if (x <= 1 || y <= 1 || x >= w-2 || y >= h-2) clipped = true;
      if (x === 0 || y === 0 || x === w-1 || y === h-1 || !closed[i-1] || !closed[i+1] || !closed[i-w] || !closed[i+w]) boundary.push({x,y});
      const add = (j: number) => { if (mask[j]) { mask[j] = 0; queue[tail++] = j; } };
      if (x>0) add(i-1); if (x+1<w) add(i+1); if (y>0) add(i-w); if (y+1<h) add(i+w);
    }
    if (clipped || tail < 30 || tail < bestCount || tail > n*0.7 || boundary.length < 4) continue;
    let points = hull(boundary); if (points.length < 4) continue;
    if (points.length > 28) points = Array.from({length:28}, (_,i) => points[Math.floor(i*points.length/28)]);
    let quad: Pt[] | null = null, maxArea = 0;
    for (let a=0; a<points.length-3; a++) for (let b=a+1; b<points.length-2; b++) for (let c=b+1; c<points.length-1; c++) for (let d=c+1; d<points.length; d++) {
      const q = [points[a],points[b],points[c],points[d]], ar = area(q); if (ar>maxArea) { maxArea=ar; quad=q; }
    }
    if (!quad || maxArea < 30 || tail/maxArea < 0.4 || tail/maxArea > 1.35) continue;
    best = refineQuad(quad, boundary); bestCount = tail;
  }
  return best;
}
const variants = (p: Pt[]): Pt[][] => Array.from({length:8}, (_,i) => Array.from({length:4}, (_,j) => p[(i<4 ? i+j : i-4-j+8)%4]));
const rms = (errors: number[]) => Math.sqrt(errors.reduce((s,e)=>s+e*e,0)/errors.length);
function errors(h: number[], camera: Pt[], projector: Pt[]): number[] { return camera.map((p,i)=>{ const q=applyH(h,p.x,p.y); return Math.hypot(q.x-projector[i].x,q.y-projector[i].y); }); }

/** Fit two concentric squares; an offset third square resolves orientation and validates the fit. */
export function fitSquareObservations(a: SquareObservation, b: SquareObservation, check: SquareObservation): SquareScanResult | null {
  let best: SquareScanResult | null = null;
  for (const first of variants(a.camera)) {
    let initial: number[]; try { initial = solveHomography(first, a.projector); } catch { continue; }
    for (const second of variants(b.camera)) {
      const fitErrors = errors(initial, second, b.projector); if (!fitErrors.every(Number.isFinite) || rms(fitErrors)>65) continue;
      let H: number[], inverse: number[];
      try { H=fitHomography([...first,...second],[...a.projector,...b.projector]); inverse=fitHomography([...a.projector,...b.projector],[...first,...second]); } catch { continue; }
      const fit = rms([...errors(H,first,a.projector),...errors(H,second,b.projector)]);
      let validation = Infinity;
      for (const test of variants(check.camera)) { const e=errors(H,test,check.projector); if (e.every(Number.isFinite)) validation=Math.min(validation,rms(e)); }
      if (Number.isFinite(fit) && (!best || validation < best.validationRms)) best={camToProj:H,projToCam:inverse,rms:fit,validationRms:validation,squares:2};
    }
  }
  return best;
}

export async function runSquareCalibration(io: { show(cmd: { kind:"black" } | SquarePattern): void; grab(): Promise<GrayFrame | null> }, size: {w:number;h:number}, progress: (step:number,total:number,observation:SquareObservation|null, dark:GrayFrame, lit:GrayFrame)=>void = ()=>{}): Promise<SquareScanResult | null> {
  const side = Math.min(size.w,size.h), specs = [
    {x:size.w*.5,y:size.h*.5,size:side*.32}, {x:size.w*.42,y:size.h*.48,size:side*.30},
    {x:size.w*.58,y:size.h*.52,size:side*.32},
  ];
  const observations: (SquareObservation | null)[] = [];
  for (let i=0;i<specs.length;i++) {
    io.show({kind:"black"}); const dark=await io.grab(); if (!dark) return null;
    const s=specs[i]; io.show({kind:"square",...s}); const lit=await io.grab(); if (!lit) return null;
    const cam=detectProjectedSquare(dark,lit), r=s.size/2;
    const projector=[{x:s.x-r,y:s.y-r},{x:s.x+r,y:s.y-r},{x:s.x+r,y:s.y+r},{x:s.x-r,y:s.y+r}];
    const obs=cam ? {projector,camera:cam} : null; observations.push(obs); progress(i+1,specs.length,obs,dark,lit);
  }
  io.show({kind:"black"});
  if (!observations.every(Boolean)) return null;
  return fitSquareObservations(observations[0]!, observations[1]!, observations[2]!);
}

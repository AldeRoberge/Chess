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

/** Find a complete projected quadrilateral from keyed camera pixels; reject clipped/fragmentary regions. */
export function detectProjectedSquare(dark: GrayFrame, lit: GrayFrame): Pt[] | null {
  if (dark.width !== lit.width || dark.height !== lit.height) return null;
  const w = lit.width, h = lit.height, n = w*h, hist = new Uint32Array(511);
  for (let i = 0; i < n; i++) hist[lit.data[i]-dark.data[i]+255]++;
  let total = 0, offset = 0; for (let i = 0; i < hist.length; i++) { total += hist[i]; if (total > n/2) { offset = i-255; break; } }
  const mask = new Uint8Array(n), queue = new Int32Array(n);
  for (let i = 0; i < n; i++) if (lit.data[i]-dark.data[i]-offset > 20) mask[i] = 1;
  let best: Pt[] | null = null, bestCount = 0;
  for (let start = 0; start < n; start++) {
    if (!mask[start]) continue;
    let head = 0, tail = 0, clipped = false; const boundary: Pt[] = [];
    queue[tail++] = start; mask[start] = 0;
    while (head < tail) {
      const i = queue[head++], x = i % w, y = Math.floor(i / w);
      if (x <= 1 || y <= 1 || x >= w-2 || y >= h-2) clipped = true;
      if (x === 0 || y === 0 || x === w-1 || y === h-1 || lit.data[i-1]-dark.data[i-1]-offset <= 20 || lit.data[i+1]-dark.data[i+1]-offset <= 20 || lit.data[i-w]-dark.data[i-w]-offset <= 20 || lit.data[i+w]-dark.data[i+w]-offset <= 20) boundary.push({x,y});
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
    best = quad; bestCount = tail;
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
      const fitErrors = errors(initial, second, b.projector); if (!fitErrors.every(Number.isFinite) || rms(fitErrors)>25) continue;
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
    {x:size.w*.5,y:size.h*.5,size:side*.22}, {x:size.w*.5,y:size.h*.5,size:side*.34},
    {x:size.w*.56,y:size.h*.46,size:side*.38},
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

import { describe, expect, it } from "vitest";
import { applyH, invertH, solveHomography } from "../vision/homography";
import { createCalibrationScene, SIM_PROJECTOR_SIZE } from "../sim/calibrationScene";
import { detectProjectedSquare, runSquareCalibration } from "./squareCalibration";

describe("growing square calibration", () => {
  it("fits and independently checks a real ray-cast virtual camera image", async () => {
    const scene = createCalibrationScene();
    const steps: boolean[] = [];
    const result = await runSquareCalibration(scene, SIM_PROJECTOR_SIZE, (_,__,observation) => steps.push(!!observation));
    expect(steps).toEqual([true,true,true]); expect(result).not.toBeNull();
    expect(result!.rms).toBeLessThan(5); expect(result!.validationRms).toBeLessThan(6);
  });
  it("recovers a perspective mapping from camera pixels and rejects a clipped shape", () => {
    const w=240,h=180, dark={width:w,height:h,data:new Uint8ClampedArray(w*h).fill(20),t:0};
    const quad=[{x:40,y:30},{x:190,y:45},{x:180,y:150},{x:55,y:140}];
    const H=solveHomography([{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}],quad), inv=invertH(H);
    const lit={...dark,data:new Uint8ClampedArray(dark.data)};
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){const q=applyH(inv,x,y);if(q.x>=0&&q.x<=1&&q.y>=0&&q.y<=1)lit.data[y*w+x]=200;}
    const found=detectProjectedSquare(dark,lit); expect(found).not.toBeNull();
    for(const p of found!) expect(Math.min(...quad.map(q=>Math.hypot(q.x-p.x,q.y-p.y)))).toBeLessThan(5);
    const clipped={...dark,data:new Uint8ClampedArray(dark.data)};for(let y=20;y<100;y++)for(let x=0;x<100;x++)clipped.data[y*w+x]=200;
    expect(detectProjectedSquare(dark,clipped)).toBeNull();
  });
  it("detects a projected square over a checkerboard background under mild auto-exposure shift", () => {
    const w = 240, h = 180;
    const bg = (x: number, y: number) => ((Math.floor(x / 15) + Math.floor(y / 15)) % 2 ? 35 : 95);
    const darkData = new Uint8ClampedArray(w * h), litData = new Uint8ClampedArray(w * h);
    const quad = [{ x: 50, y: 35 }, { x: 190, y: 40 }, { x: 185, y: 145 }, { x: 55, y: 140 }];
    const inv = invertH(solveHomography([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], quad));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const b = bg(x, y);
      darkData[y * w + x] = b;
      const q = applyH(inv, x, y);
      const inside = q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1;
      // Mild auto-exposure drop (-6) outside, and dark squares lift modestly (+16) while light squares lift more (+85)
      const delta = inside ? (b < 50 ? 16 : 85) : -6;
      litData[y * w + x] = Math.max(0, Math.min(255, b + delta));
    }
    const found = detectProjectedSquare({ width: w, height: h, data: darkData, t: 0 }, { width: w, height: h, data: litData, t: 1 });
    expect(found).not.toBeNull();
    for (const p of found!) expect(Math.min(...quad.map(q => Math.hypot(q.x - p.x, q.y - p.y)))).toBeLessThan(4);
  });
});

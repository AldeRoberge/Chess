import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openQuadEditor, squareToQuad, turnQuad } from "./quadEditor";
import { fmtCorners, parseCorners } from "../plugins/shared";
import { boardTilt, quadUpright, quadValid } from "./quadRules";
import { RIGS, rigCorners } from "../sim/rigs";
import { VirtualTable } from "../sim/virtualTable";
import { shoot } from "../test/helpers";
import type { GrayFrame } from "../vision/types";

describe("squareToQuad", () => {
  it("maps the unit square corners onto the quad, including a perspective one and a degenerate one", () => {
    const m = squareToQuad([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]);
    expect(m(0, 0)).toEqual({ x: 0, y: 0 }); expect(m(1, 1)).toEqual({ x: 10, y: 10 }); expect(m(0.5, 0.5)).toEqual({ x: 5, y: 5 });
    const p = squareToQuad([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 8, y: 10 }, { x: 2, y: 10 }]);
    expect(p(1, 1).x).toBeCloseTo(8); expect(p(0, 1).x).toBeCloseTo(2);
    const d = squareToQuad([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }]);
    expect(Number.isFinite(d(0.5, 0.5).x)).toBe(true);
  });
});

describe("turnQuad", () => {
  it("turns a quad about a point without changing its shape", () => {
    const q = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], c = { x: 5, y: 5 };
    const r = turnQuad(q, c, Math.PI / 2); // a quarter turn clockwise
    expect(r[0].x).toBeCloseTo(10); expect(r[0].y).toBeCloseTo(0); expect(r[1].x).toBeCloseTo(10); expect(r[1].y).toBeCloseTo(10);
    const back = turnQuad(r, c, -Math.PI / 2); back.forEach((p, i) => { expect(p.x).toBeCloseTo(q[i].x); expect(p.y).toBeCloseTo(q[i].y); });
    const wide = turnQuad(q, c, Math.PI / 2, 2, 1); // scaled axes: lengths in canvas pixels are kept
    expect(Math.hypot((wide[1].x - wide[0].x) * 2, wide[1].y - wide[0].y)).toBeCloseTo(20);
  });
});

describe("openQuadEditor", () => {
  let raf: FrameRequestCallback[] = [];
  beforeEach(() => {
    raf = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { raf.push(cb); return raf.length; });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });
  afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ""; });

  const frame: GrayFrame = { width: 100, height: 50, data: new Uint8Array(100 * 50) } as unknown as GrayFrame;
  const open = (over: Partial<Parameters<typeof openQuadEditor>[0]> = {}) => {
    const changes: string[] = []; let done = 0;
    openQuadEditor({ title: "Corners", value: "", names: ["A", "B", "C", "D"], grid: 8, frame: () => frame, change: (v: string) => changes.push(v), done: () => done++, ...over } as never);
    const cv = document.querySelector("canvas")!;
    cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: 720, height: 360, right: 720, bottom: 360, x: 0, y: 0, toJSON() {} });
    cv.setPointerCapture = vi.fn();
    return { changes, done: () => done, cv };
  };
  const ptr = (type: string, x: number, y: number) => { const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }); (e as unknown as { pointerId: number }).pointerId = 1; return e; };
  const key = (k: string, shiftKey = false) => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true }));

  it("builds a modal, paints a frame (running the animation loop) and drags the nearest handle", () => {
    const { changes, cv } = open();
    expect(document.querySelector(".qe-head")!.textContent).toBe("Corners");
    raf.shift()!(0); expect(raf.length).toBe(1);
    cv.dispatchEvent(ptr("pointerdown", 0, 0)); expect(changes.length).toBe(1);
    cv.dispatchEvent(ptr("pointermove", 720, 360)); cv.dispatchEvent(ptr("pointermove", 9999, -50));
    cv.dispatchEvent(ptr("pointerup", 0, 0)); cv.dispatchEvent(ptr("pointermove", 10, 10));
    expect(changes.length).toBe(3);
  });

  it("Auto detect fills the corners from a board in the picture, and says so when it finds none", () => {
    const w = 320, h = 240, data = new Uint8ClampedArray(w * h).fill(120);
    for (let y = 0; y < 160; y++) for (let x = 0; x < 160; x++) data[(40 + y) * w + 80 + x] = (Math.floor(x / 20) + Math.floor(y / 20)) % 2 ? 235 : 20;
    const board = { width: w, height: h, data, t: 0 } as GrayFrame;
    const a = open({ frame: () => board }), btn = [...document.querySelectorAll<HTMLButtonElement>(".qe-btn")].find((b) => b.textContent === "Auto detect")!;
    btn.click(); expect(a.changes.length).toBe(1); expect(a.changes[0].split(";").length).toBe(4);
    document.body.innerHTML = "";
    const b = open({ frame: () => ({ width: 320, height: 240, data: new Uint8ClampedArray(320 * 240).fill(90), t: 0 }) as GrayFrame });
    const bb = [...document.querySelectorAll<HTMLButtonElement>(".qe-btn")].find((x) => x.textContent === "Auto detect")!;
    bb.click(); expect(b.changes.length).toBe(0); expect(bb.textContent).toBe("No board found");
    document.body.innerHTML = "";
    open({ frame: () => null }); const nb = [...document.querySelectorAll<HTMLButtonElement>(".qe-btn")].find((x) => x.textContent === "Auto detect")!;
    nb.click(); expect(nb.textContent).toBe("No camera frame");
  });

  it("lights the projector while waiting for board detection and restores it on stop or close", () => {
    const restore = vi.fn();
    const illuminateBoardDetection = vi.fn(() => restore);
    open({ names: ["a8", "h8", "h1", "a1"], illuminateBoardDetection });
    const auto = [...document.querySelectorAll<HTMLButtonElement>(".qe-btn")].find((b) => b.textContent === "Auto detect")!;
    auto.click();
    expect(illuminateBoardDetection).toHaveBeenCalledTimes(1);
    expect(auto.textContent).toBe("Stop");
    auto.click();
    expect(restore).toHaveBeenCalledTimes(1);
    auto.click();
    key("Escape");
    expect(restore).toHaveBeenCalledTimes(2);
  });

  it("falls back to a 320x240 canvas without a frame and skips the grid when grid <= 1", () => {
    const { cv } = open({ frame: () => null, grid: 1 });
    expect(cv.height).toBe(540); raf.shift()!(0);
  });

  it("nudges with arrow keys, selects with 1-4, ignores other keys and Done keeps the value", () => {
    const { changes, done } = open({ value: "10,10;90,10;90,40;10,40" });
    key("ArrowLeft"); key("ArrowRight", true); key("ArrowUp"); key("ArrowDown", true); expect(changes.length).toBe(4);
    key("3"); key("x"); key("ArrowRight"); expect(changes.length).toBe(5);
    key("Enter"); expect(done()).toBe(1); expect(document.querySelector(".qe-back")).toBeNull(); expect(changes.length).toBe(5);
    key("Escape"); expect(done()).toBe(1);
    raf.forEach((cb) => cb(0));
  });

  it("closes only once even if a detached button is clicked again", () => {
    const o = open(); const ok = document.querySelector(".qe-btn.primary") as HTMLElement, cancel = document.querySelector(".qe-btn:nth-child(3)") as HTMLElement;
    ok.click(); cancel.click(); expect(o.done()).toBe(1);
  });
  it("Escape, Cancel and a backdrop click restore the starting value; Done button keeps; Reset reverts the corners", () => {
    let o = open({ value: "10,10;90,10;90,40;10,40" });
    key("Escape"); expect(o.changes.at(-1)).toBe("10,10;90,10;90,40;10,40"); expect(o.done()).toBe(1);
    o = open(); (document.querySelector(".qe-btn:nth-child(3)") as HTMLElement).click(); expect(o.done()).toBe(1);
    o = open(); const back = document.querySelector(".qe-back")!; back.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); expect(o.done()).toBe(1);
    o = open({ value: "10,10;90,10;90,40;10,40" }); key("ArrowLeft");
    (document.querySelector(".qe-btn:nth-child(2)") as HTMLElement).click(); expect(o.changes.at(-1)).toBe("10,10;90,10;90,40;10,40");
    (document.querySelector(".qe-btn.primary") as HTMLElement).click(); expect(o.done()).toBe(1);
    o = open(); document.querySelector(".qe")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })); expect(o.done()).toBe(0);
    (document.querySelector(".qe-btn:nth-child(2)") as HTMLElement).click(); expect(o.changes.length).toBe(1);
  });
  it("Negative grid toggles between inverted and green lines", () => {
    open(); const b = [...document.querySelectorAll<HTMLElement>(".qe-btn")].find((x) => x.textContent!.startsWith("Negative grid"))!;
    expect(b.textContent).toBe("Negative grid: on"); b.click(); expect(b.textContent).toBe("Negative grid: off"); b.click(); expect(b.textContent).toBe("Negative grid: on");
  });
  it("shows how well the grid fits: orange fill while off, a readable message, hidden for a plain box, and a note without a picture", () => {
    open(); raf.splice(0).forEach((f) => f(0));
    const fill = document.querySelector<HTMLElement>(".qe-meter-bar i")!, text = document.querySelector(".qe-meter span")!;
    expect(fill.style.background).toMatch(/hsl|rgb/); expect(text.textContent).toMatch(/Can't see|Not lined|closer|Nicely/); expect(document.querySelector<HTMLElement>(".qe-meter")!.hidden).toBe(false);
    document.body.innerHTML = ""; open({ frame: () => null }); raf.splice(0).forEach((f) => f(0)); expect(document.querySelector(".qe-meter span")!.textContent).toMatch(/No camera picture/);
    document.body.innerHTML = ""; open({ grid: 1 }); raf.splice(0).forEach((f) => f(0)); expect(document.querySelector<HTMLElement>(".qe-meter")!.hidden).toBe(true);
  });

  it("turns the whole grid with the round handle at the bottom middle, and Shift snaps to 15 degrees", () => {
    const { changes, cv } = open();
    // default corners sit at 180,72 / 540,72 / 540,288 / 180,288 on the canvas; the handle sits at the bottom middle of the 720 x 360 canvas
    cv.dispatchEvent(ptr("pointerdown", 360, 360 - 18 - 12));
    cv.dispatchEvent(ptr("pointermove", 220, 180)); // from straight down to straight left: a quarter turn clockwise
    const q = parseCorners(changes[changes.length - 1])!;
    expect(q[0].x).toBeCloseTo(65, 0); expect(q[0].y).toBeCloseTo(0, 0);
    cv.dispatchEvent(ptr("pointerup", 220, 180));
    cv.dispatchEvent(ptr("pointermove", 400, 100)); // no drag now: nothing changes
    expect(parseCorners(changes[changes.length - 1])![0].x).toBeCloseTo(q[0].x, 3);
  });

  it("turns the board in 3D when the picture backs up the grid's perspective, so the far edge keeps its foreshortening", () => {
    const pic = shoot(new VirtualTable(), "A"), c = rigCorners(RIGS.A);
    const { changes, cv } = open({ frame: () => pic, value: fmtCorners(c) } as never);
    const W = 720, H = Math.round((W * pic.height) / pic.width), k = W / pic.width;
    cv.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H, right: W, bottom: H, x: 0, y: 0, toJSON() {} });
    const hx = W / 2, hy = H - 18 - 12; // the rotate handle, bottom middle
    cv.dispatchEvent(ptr("pointerdown", hx, hy));
    const side = quadSideRatio(c);
    // drag the handle a quarter of the way round, in the board's own plane
    const m = squareToQuad(c), to = m(1.4, 0.5); // straight out to the right of the board's middle: a quarter turn clockwise from "up"
    cv.dispatchEvent(ptr("pointermove", to.x * k, to.y * k));
    const q = parseCorners(changes[changes.length - 1])!;
    expect(quadSideRatio(q)).not.toBeCloseTo(side, 2); // a flat turn would keep the shape; a 3D turn re-projects it
    const centre = squareToQuad(q)(0.5, 0.5), c0 = squareToQuad(c)(0.5, 0.5);
    expect(Math.abs(centre.x - c0.x)).toBeLessThan(3); expect(Math.abs(centre.y - c0.y)).toBeLessThan(3); // about the board's middle (the grid may have snapped a pixel or two onto the picture's edges first)
  });
  it("a corner dragged across the box turns it instead of criss-crossing, and the board never goes upside down", () => {
    const names = ["a8", "h8", "h1", "a1"], { changes, cv } = open({ names } as never);
    // h8 is at 540,72 on the canvas; drag it over to the far bottom-left
    cv.dispatchEvent(ptr("pointerdown", 540, 72));
    cv.dispatchEvent(ptr("pointermove", 200, 280));
    cv.dispatchEvent(ptr("pointermove", 190, 300));
    cv.dispatchEvent(ptr("pointerup", 190, 300));
    const q = parseCorners(changes[changes.length - 1])!;
    expect(quadValid(q)).toBe(true); expect(quadUpright(q, true)).toBe(true);
    // and the round handle, pulled straight down (a half turn), stops short of upside down
    key("Escape"); // close the first editor so the next one is the only canvas
    const { changes: c2, cv: cv2 } = open({ names } as never);
    cv2.dispatchEvent(ptr("pointerdown", 360, 32));
    cv2.dispatchEvent(ptr("pointermove", 500, 180)); cv2.dispatchEvent(ptr("pointermove", 360, 330)); cv2.dispatchEvent(ptr("pointermove", 220, 200));
    const r = parseCorners(c2[c2.length - 1])!;
    expect(quadValid(r)).toBe(true); expect(Math.abs(boardTilt(r))).toBeLessThanOrEqual(111) // the corners are rounded when written out;
  });
  it("the centre guess and the OCR are optional switches, off until turned on, and remembered", () => {
    localStorage.removeItem("cx.align.opts");
    open();
    const find = (t: string) => [...document.querySelectorAll<HTMLElement>(".qe-btn")].find((b) => b.textContent!.startsWith(t))!;
    expect(find("Centre guess").textContent).toBe("Centre guess: off"); expect(find("Read letters").textContent).toBe("Read letters (OCR): off");
    find("Read letters").click(); expect(find("Read letters").textContent).toBe("Read letters (OCR): on"); expect(JSON.parse(localStorage.getItem("cx.align.opts")!)).toEqual({ centre: false, ocr: true });
    find("Centre guess").click(); expect(JSON.parse(localStorage.getItem("cx.align.opts")!)).toEqual({ centre: true, ocr: true });
    find("Read letters").click(); find("Centre guess").click(); expect(JSON.parse(localStorage.getItem("cx.align.opts")!)).toEqual({ centre: false, ocr: false });
  });
});

/** Top edge over bottom edge: how much the far side is foreshortened. */
const quadSideRatio = (q: { x: number; y: number }[]) => Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) / Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y);

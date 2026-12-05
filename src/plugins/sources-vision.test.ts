import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRegistry } from "./index";
import { VirtualTable, virtualTable } from "../sim/virtualTable";
import { bus } from "../core/bus";
import { RIGS, rigCorners } from "../sim/rigs";
import { checkerFrame, flatFrame, node, shoot, tick } from "../test/helpers";
import { CAM_PRESETS, drawBoard, drawFrame, fmtCorners, frameProbe, looksLikeStart, looksLikeStartEither, parseCorners, probeChange, PROBE_CHANGED_PCT, readSquares } from "./shared";
import { resample } from "../vision/enhance";
import { sqIndex } from "../vision/types";

describe("resample", () => {
  it("returns the same frame when the size already matches, and area-averages otherwise", () => {
    const same = flatFrame(7, 4, 2);
    expect(resample(same, 4, 2)).toBe(same);
    const data = Uint8ClampedArray.from([0, 10, 0, 10, 100, 110, 100, 110]);
    const out = resample({ width: 4, height: 2, data, t: 7 }, 2, 1);
    expect(out.width).toBe(2); expect(out.height).toBe(1); expect(out.t).toBe(7);
    expect(out.data[0]).toBe(55); expect(out.data[1]).toBe(55);
  });
});

describe("shared painters and parsers", () => {
  it("presets come from the three camera rigs", () => { expect(Object.keys(CAM_PRESETS)).toEqual(["A", "B", "C"]); expect(CAM_PRESETS.A).toEqual(rigCorners(RIGS.A)); });
  it("parses and formats corner lists, rejecting malformed ones", () => {
    expect(parseCorners("1,2;3,4;5,6;7,8")).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 }, { x: 7, y: 8 }]);
    for (const bad of ["", "1,2;3,4;5,6", "1,2;3,4;5,6;7", "a,b;c,d;e,f;g,h", "1,2,3;4,5;6,7;8,9"]) expect(parseCorners(bad)).toBeNull();
    expect(fmtCorners([{ x: 1.4, y: 2.6 }, { x: 3, y: 4 }, { x: 5, y: 6 }, { x: 7, y: 8 }])).toBe("1,3;3,4;5,6;7,8");
  });
  it("drawFrame paints an offline notice, or the image", () => {
    const c = document.createElement("canvas").getContext("2d")!; const text = vi.spyOn(c, "fillText"), put = vi.spyOn(c, "drawImage");
    drawFrame(c, 100, 80, null, "no signal"); expect(text).toHaveBeenCalledWith("no signal", expect.any(Number), expect.any(Number));
    drawFrame(c, 100, 80, undefined); expect(text).toHaveBeenLastCalledWith("offline", expect.any(Number), expect.any(Number));
    drawFrame(c, 100, 80, flatFrame(120, 8, 6)); expect(put).toHaveBeenCalled();
  });
  it("drawBoard paints the 64 squares, pieces by colour, doubt markers, and diff outlines", () => {
    const c = document.createElement("canvas").getContext("2d")!, arc = vi.spyOn(c, "arc"), stroke = vi.spyOn(c, "strokeRect");
    const occ = new Float32Array(64), white = new Float32Array(64), conf = new Float32Array(64).fill(1);
    occ[0] = 1; white[0] = 1; occ[1] = 1; white[1] = 0; conf[10] = 0.1;
    drawBoard(c, 160, 160, { occ, white, conf }, { diff: [3, 4] });
    expect(arc).toHaveBeenCalled(); expect(stroke).toHaveBeenCalledTimes(2);
    drawBoard(c, 160, 160, null); drawBoard(c, 160, 160, { occ, white }); // no belief; no confidences
  });
});

describe("per-square confidence and the start prior", () => {
  const startBelief = (conf = 0.6) => {
    const occ = new Float32Array(64), white = new Float32Array(64), c = new Float32Array(64).fill(conf);
    for (let i = 0; i < 64; i++) { const r = Math.floor(i / 8); occ[i] = r < 2 || r > 5 ? 1 : 0; white[i] = r > 5 ? 1 : 0; }
    return { occ, white, conf: c };
  };
  it("recognises a fresh game and names the pieces without a tracked fen", () => {
    const b = startBelief(); expect(looksLikeStart(b)).toBe(true);
    const { reads, start } = readSquares(b, undefined); expect(start).toBe(true);
    expect(reads[0].piece).toBe("r"); expect(reads[60].piece).toBe("K"); expect(reads[27].piece).toBeNull();
    expect(reads[0].prior).toBe(true); expect(reads[0].score).toBeGreaterThan(0.6); // boosted above the raw 0.6
  });
  it("does not assume the start position once pieces have moved", () => {
    const b = startBelief(); for (let i = 8; i < 16; i++) b.occ[i] = 0; for (let i = 24; i < 32; i++) b.occ[i] = 1; // all black pawns advanced
    expect(looksLikeStart(b)).toBe(false);
    expect(readSquares(b, undefined).reads[0].prior).toBe(false);
  });
  it("accepts the start position seen 180° round, and pieces whose colour is still undecided", () => {
    const b = startBelief();
    const turned = { occ: Array.from(b.occ).reverse(), white: Array.from(b.white).reverse() };
    expect(looksLikeStart(turned)).toBe(false); // white pieces are on the top rows
    expect(looksLikeStartEither(turned)).toBe(true);
    const unsure = startBelief();
    for (let i = 55; i < 64; i++) unsure.white[i] = 0.5; // nine white pieces the glare left colourless
    expect(looksLikeStart(unsure)).toBe(false);
    expect(looksLikeStart(unsure, true)).toBe(true);
  });
  it("measures picture change from block averages, and never mixes capture sizes", () => {
    const a = flatFrame(10, 4, 2), b = flatFrame(10, 4, 2), c = flatFrame(30, 4, 2);
    const pa = frameProbe(a);
    expect(probeChange(null, pa)).toBe(0); // the first frame has no history to restart
    expect(probeChange(pa, frameProbe(b))).toBe(0); // a still picture
    expect(probeChange(pa, frameProbe(c))).toBe(100); // every block changed
    expect(probeChange(pa, frameProbe(flatFrame(10, 8, 4)))).toBe(Infinity); // a new capture size
  });
  it("sees a moved piece through sensor noise, but not the noise alone", () => {
    const base = flatFrame(100, 480, 360);
    const noise = { ...base, data: new Uint8ClampedArray(base.data) };
    for (let i = 0; i < noise.data.length; i++) noise.data[i] = 100 + ((i * 37) % 9) - 4; // ±4 luma of sensor noise
    expect(probeChange(frameProbe(base), frameProbe(noise))).toBeLessThan(PROBE_CHANGED_PCT);
    const moved = { ...base, data: new Uint8ClampedArray(base.data) };
    for (let y = 100; y < 140; y++) for (let x = 200; x < 240; x++) moved.data[y * 480 + x] = 200; // one piece-sized patch
    expect(probeChange(frameProbe(base), frameProbe(moved))).toBeGreaterThan(PROBE_CHANGED_PCT);
  });
  it("scores a missing expected piece low", () => {
    const b = startBelief(1); b.occ[0] = 0; const { reads } = readSquares(b, "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    expect(reads[0].piece).toBe("r"); expect(reads[0].seen).toBe(false); expect(reads[0].score).toBeLessThan(0.1);
  });
  it("drops a moved piece from its old square on the live camera view", () => {
    const b = startBelief(1);
    const e2 = 52, e4 = 36; // a8 is 0, so e2 is rank 2 and e4 is rank 4
    b.occ[e2] = 0; b.occ[e4] = 1; b.white[e4] = 1;
    const { reads, start } = readSquares(b, "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", true);
    expect(start).toBe(true);
    expect(reads[e2].piece).toBeNull(); expect(reads[e2].seen).toBe(false); expect(reads[e2].prior).toBe(false);
    expect(reads[e4].seen).toBe(true); expect(reads[e4].piece).toBeNull();
    expect(reads[60].piece).toBe("K");
    expect(readSquares(b, "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1").reads[e2].piece).toBe("P");
  });
});

describe("source.synthetic (3D virtual camera)", () => {
  beforeEach(() => virtualTable.reset());
  it("stays dark when offline", () => {
    const n = node("source.synthetic", { online: false });
    expect(n.run()).toEqual({ frame: null }); expect(n.h.fidelity).toBeNull();
  });
  it("renders the virtual table from its rig, honouring the frame-rate cap", () => {
    const n = node("source.synthetic", { cam: "B", fps: 5, noise: 0 });
    const a = n.run({ world: virtualTable }, 1000)!.frame; n.h.fidelity = undefined; const same = n.run({ world: virtualTable }, 1050)!.frame;
    expect(n.h.fidelity).toBe(1); // a reused frame still reports fidelity, so the node label doesn't flicker between renders
    const b = n.run({ world: virtualTable }, 1300)!.frame;
    expect(a.width).toBe(480); expect(same).toBe(a); expect(b).not.toBe(a); expect(n.h.fidelity).toBe(1);
  });
  it("re-casts rays only when the scene changed, re-noising otherwise", () => {
    const n = node("source.synthetic", { fps: 20 }); n.run({ world: virtualTable }, 0);
    const lum1 = (n.state as any).lum; n.run({ world: virtualTable }, 100); expect((n.state as any).lum).toBe(lum1);
    virtualTable.hand = { x: 3, y: 3 }; n.run({ world: virtualTable }, 200); expect((n.state as any).lum).not.toBe(lum1);
  });
  it("paints its preview", () => { const n = node("source.synthetic"); n.run({ world: virtualTable }, 0); const c = n.paint(); expect(c).toBeTruthy(); });
});

describe("source.webcam", () => {
  const rgba = (r: number, g: number, b: number) => { const d = new Uint8ClampedArray(480 * 360 * 4); for (let i = 0; i < d.length; i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; } return d; };
  let tracks: { stop: ReturnType<typeof vi.fn>; onended: null | (() => void) }[];
  const spies: { mockRestore(): void }[] = [];
  const cleanup = () => { while (spies.length) spies.pop()!.mockRestore(); Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true }); };
  const setup = (opts: { devices?: any[]; fail?: boolean } = {}) => {
    tracks = [{ stop: vi.fn(), onended: null }];
    const stream = { getTracks: () => tracks, getVideoTracks: () => tracks };
    const gum = vi.fn(async (_c: any) => { if (opts.fail) throw new Error("denied"); return stream; });
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: gum, enumerateDevices: async () => opts.devices ?? [] }, configurable: true });
    let px: Uint8ClampedArray<ArrayBufferLike> = rgba(10, 200, 30);
    let vw = 480, vh = 360;
    const prevW = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, "videoWidth");
    const prevH = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, "videoHeight");
    Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => vw });
    Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => vh });
    spies.push({ mockRestore: () => { if (prevW) Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", prevW); if (prevH) Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", prevH); } });
    spies.push(vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined));
    spies.push(vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({ imageSmoothingEnabled: true, drawImage() {}, getImageData: (_x: number, _y: number, w?: number, h?: number) => {
      if (w && h && w * h * 4 !== px.length) {
        const d = new Uint8ClampedArray(w * h * 4), r = px[0], g = px[1], b = px[2];
        for (let i = 0; i < d.length; i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; }
        return { data: d };
      }
      return { data: px };
    }, fillRect() {}, fillText() {}, createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} })) as any));
    return { gum, set: (d: Uint8ClampedArray) => { px = d; }, size: (w: number, h: number) => { vw = w; vh = h; } };
  };
  afterEach(cleanup);

  it("shows Loading with a spinner and the actual pending startup operation", async () => {
    const { gum } = setup();
    let release!: (devices: MediaDeviceInfo[]) => void;
    navigator.mediaDevices.enumerateDevices = vi.fn(() => new Promise<MediaDeviceInfo[]>(resolve => { release = resolve; }));
    const n = node("source.webcam");
    n.run({}, 0);
    const ctx = { fillRect: vi.fn(), fillText: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), stroke: vi.fn() } as any;
    n.spec.preview!(ctx, 240, 240, n.state, {});
    expect(ctx.fillText.mock.calls.map((c: any[]) => c[0])).toContain("Loading");
    expect(ctx.arc).toHaveBeenCalled();
    expect((n.state as any).status).toBe("Enumerating video devices");
    expect(gum).not.toHaveBeenCalled();
    release([]); await tick();
    expect((n.state as any).status).toBe("Waiting for first frame");
    n.run({}, 1000);
    expect((n.state as any).status).toBe("Captured frame 1");
    expect((n.state as any).debug).toContain("480×360");
    expect((n.state as any).debug).toContain("luma");
    n.dispose();
  });

  it("does nothing when offline and releases a running stream when switched off", async () => {
    setup(); const n = node("source.webcam", { fps: 30 });
    n.run({}, 0); await tick(); n.run({}, 100);
    expect(n.h.fidelity).toBe(1); n.params.online = false;
    expect(n.run({}, 200)).toEqual({ frame: null }); expect(tracks[0].stop).toHaveBeenCalled(); expect(n.h.fidelity).toBeNull();
    n.params.online = false; expect(n.run({}, 300)).toEqual({ frame: null }); // already stopped
  });
  it("opens the default camera, grabs luma frames at the capped rate", async () => {
    const { gum } = setup(); const n = node("source.webcam", { fps: 10 });
    expect(n.run({}, 0)!.frame).toBeNull(); expect(n.h.fidelity).toBe(0);
    await tick(); const f = n.run({}, 1000)!.frame;
    expect(gum).toHaveBeenCalledTimes(1); expect(f.width).toBe(480); expect(f.data[0]).toBe(Math.round(10 * 0.299 + 200 * 0.587 + 30 * 0.114));
    expect(n.run({}, 1050)!.frame).toBe(f); expect(n.run({}, 1200)!.frame).not.toBe(f);
  });
  it.each([["red", 10], ["green", 200], ["blue", 30]])("extracts the %s channel (IR cameras)", async (channel, v) => {
    setup(); const n = node("source.webcam", { channel, fps: 30 }); n.run({}, 0); await tick();
    expect(n.run({}, 1000)!.frame.data[5]).toBe(v);
  });
  // the fake camera always shows rgb(10, 200, 30): red 10, green 200, luma 124 (rounded)
  it("simulates a bad camera: fake IR, black and white, over/under exposure", async () => {
    setup();
    const grab = async (params: Record<string, unknown>) => { const n = node("source.webcam", { fps: 30, ...params }); n.run({}, 0); await tick(); return n.run({}, 1000)!.frame.data[0]; };
    expect(await grab({ ir: true, channel: "green" })).toBe(10); // IR reads the red plane, whatever the channel says
    expect(await grab({ bw: true, channel: "green" })).toBe(124); // black and white is brightness, whatever the channel says
    expect(await grab({ channel: "red", over: true, overAmount: 100 })).toBe(40); // gain 4
    expect(await grab({ channel: "green", under: true, underAmount: 100 })).toBe(20); // gain 0.1
    expect(await grab({ channel: "green", under: true, underAmount: 100, over: false })).toBe(20);
    expect(await grab({ channel: "green", over: true, overAmount: 100, under: false })).toBe(255); // clipped to white
  });
  it("drops frames and freezes the picture, both at random rates set by their sliders", async () => {
    setup(); const n = node("source.webcam", { fps: 30, drop: true, dropPct: 100 });
    const rnd = vi.spyOn(Math, "random").mockReturnValue(0); spies.push({ mockRestore: () => rnd.mockRestore() });
    n.run({}, 0); await tick();
    expect(n.run({}, 1000)!.frame).toBeNull(); // every frame dropped: nothing ever arrives
    n.params.dropPct = 50; rnd.mockReturnValue(0.99); // 99 is above the 50% drop rate: the next frame gets through
    const a = n.run({}, 1100)!.frame; expect(a).toBeTruthy();
    n.params.drop = false; n.params.freeze = true; n.params.freezePct = 100; n.params.freezeMs = 1000; rnd.mockReturnValue(0);
    expect(n.run({}, 1200)!.frame).toBe(a); // freeze starts: the same picture
    expect(n.run({}, 1900)!.frame).toBe(a); // still frozen, 700 ms later
    rnd.mockReturnValue(0.99); n.params.freeze = false;
    expect(n.run({}, 2300)!.frame).not.toBe(a); // freeze over: a new picture
  });
  it("selects a device by exact id or label substring; empty means default; unknown is an error, never another camera", async () => {
    const devices = [{ kind: "videoinput", deviceId: "id-1", label: "Logitech C920" }, { kind: "audioinput", deviceId: "m", label: "Mic" }];
    { const { gum } = setup({ devices }); const n = node("source.webcam", { device: "nothing" }); n.run({}, 0); await tick(); expect(gum).not.toHaveBeenCalled(); expect((n.state as any).err).toContain("not found"); cleanup(); }
    for (const [want, exact] of [["id-1", "id-1"], ["c920", "id-1"], ["", undefined]] as const) {
      const { gum } = setup({ devices }); const n = node("source.webcam", { device: want }); n.run({}, 0); await tick();
      expect(gum.mock.calls[0][0].video.deviceId?.exact).toBe(exact); cleanup(); // one spy layer per iteration
    }
  });
  it("reports errors on the preview, and tolerates a missing camera API", async () => {
    setup({ fail: true }); const n = node("source.webcam"); n.run({}, 0); await tick(); n.run({}, 100);
    expect((n.state as any).err).toContain("denied"); n.paint();
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    const m = node("source.webcam"); expect(m.run({}, 0)).toEqual({ frame: null }); m.paint();
  });
  it("goes offline by itself when the camera is unplugged, and releases on dispose", async () => {
    setup(); const n = node("source.webcam", { fps: 30 }); n.run({}, 0); await tick(); n.run({}, 1000);
    tracks[0].onended!(); expect((n.state as any).stream).toBeNull();
    const m = node("source.webcam"); m.run({}, 0); await tick(); m.dispose(); expect(tracks[0].stop).toHaveBeenCalled();
    expect(() => node("source.webcam").dispose()).not.toThrow();
  });
  it("paints the live image once it has a frame", async () => { setup(); const n = node("source.webcam", { fps: 30 }); n.run({}, 0); await tick(); n.run({}, 1000); n.paint(); });
  it("requests 1280×920 by default and keeps every pixel when the camera provides it", async () => {
    const { gum, size } = setup();
    size(1280, 920);
    const n = node("source.webcam", { fps: 30, sharpen: 0 });
    n.run({}, 0); await tick();
    expect(gum).toHaveBeenCalledWith({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 920 } } });
    expect(n.run({}, 1000)!.frame).toMatchObject({ width: 1280, height: 920 });
  });
  it("keeps a 1280×960 camera picture instead of averaging it down to 480×360", async () => {
    const { size } = setup(); size(1280, 960);
    const n = node("source.webcam", { fps: 30, resolution: "1280x960" });
    n.run({}, 0); await tick();
    const f = n.run({}, 1000)!.frame;
    expect(f.width).toBe(1280); expect(f.height).toBe(960);
    expect(f.data[0]).toBe(Math.round(10 * 0.299 + 200 * 0.587 + 30 * 0.114));
  });
  it("shrinks a camera that is larger than the chosen capture size, without stretching it", async () => {
    const { size } = setup(); size(1920, 1080);
    const n = node("source.webcam", { fps: 30, resolution: "1280x960" });
    n.run({}, 0); await tick();
    const f = n.run({}, 1000)!.frame;
    expect(f.width).toBe(1280); expect(f.height).toBe(720);
  });
});

describe("vision.boardReader", () => {
  const cal = () => bus.calibration; // read fresh: the reader sets it
  const table = new VirtualTable();
  it("emits nothing without a frame", () => {
    const n = node("vision.boardReader"); expect(n.run({})).toEqual({ obs: null }); expect(n.h.fidelity).toBeNull(); n.paint();
  });
  it("auto-learns the start position on the first frame, then reads pieces with trust applied; one read per camera frame", () => {
    const n = node("vision.boardReader", { cam: "A", corners: fmtCorners(rigCorners(RIGS.A)), weight: 1.5 });
    const f = shoot(table, "A", 100);
    const o = n.run({ frame: f })!.obs; expect(o.weight).toBe(1.5); expect(o.occ[0]).toBeGreaterThan(0.9); expect(o.occ[27]).toBeLessThan(0.1); expect(n.h.fidelity).toBeGreaterThan(0.9);
    expect(n.run({ frame: f })!.obs).toBe(o); // same frame time: cached
    expect(n.run({ frame: shoot(table, "A", 200, 6, 2) })!.obs).not.toBe(o);
  });
  it("restarts the frame average as soon as the incoming picture changes, so a move is not smeared", () => {
    bus.game = null;
    const n = node("vision.boardReader", { cam: "A", corners: fmtCorners(rigCorners(RIGS.A)), average: 4 });
    const still = shoot(table, "A", 100, 6, 1);
    n.run({ frame: still });
    n.run({ frame: { ...still, t: 110 } }); // same pixels, new frame: the average keeps growing
    expect((n.state as any).cleaner.recent.length).toBe(2);
    const moved = new VirtualTable(); moved.play("e4", 0); moved.tick(0); moved.tick(500); moved.tick(900);
    n.run({ frame: shoot(moved, "A", 200, 6, 2) });
    expect((n.state as any).cleaner.recent.length).toBe(1); // the still frames are dropped, not averaged into the move
  });
  it("reads a move as soon as the moved picture arrives, without waiting for the average", () => {
    bus.game = null;
    const n = node("vision.boardReader", { cam: "A", corners: fmtCorners(rigCorners(RIGS.A)), average: 4 });
    for (let i = 0; i < 4; i++) n.run({ frame: shoot(table, "A", 100 + i * 10, 6, 1) }); // fill the average on the start
    expect(n.run({ frame: shoot(table, "A", 140, 6, 1) })!.obs.occ[sqIndex("e2")]).toBeGreaterThan(0.5);
    const moved = new VirtualTable(); moved.play("e4", 0); moved.tick(0); moved.tick(1600); moved.tick(2000); // the hand has put the pawn down and left
    const o = n.run({ frame: shoot(moved, "A", 200, 6, 2) })!.obs;
    expect(o.occ[sqIndex("e4")]).toBeGreaterThan(0.5); // the moved pawn is seen at once
    expect(o.occ[sqIndex("e2")]).toBeLessThan(0.5); // and its old square is empty
  });
  it("honours manual 'learn' (and clears it), a disabled auto-learn, a threshold change, and corner edits (ignoring garbage)", () => {
    const n = node("vision.boardReader", { corners: fmtCorners(rigCorners(RIGS.A)), autoCal: false });
    expect(n.run({ frame: shoot(table, "A", 1) })!.obs.occ[0]).toBe(0.5); // never calibrated
    n.params.learn = true; n.run({ frame: shoot(table, "A", 2, 6, 2) }); expect(n.params.learn).toBe(false);
    expect(n.run({ frame: shoot(table, "A", 3, 6, 3) })!.obs.occ[0]).toBeGreaterThan(0.9);
    n.params.threshold = 0.4; n.params.corners = "bogus"; n.run({ frame: shoot(table, "A", 4, 6, 4) });
    expect((n.state as any).sampler.cfg.threshold).toBe(0.4); expect((n.state as any).sampler.cfg.corners).toHaveLength(4);
    n.params.corners = fmtCorners(rigCorners(RIGS.B)); n.run({ frame: shoot(table, "B", 5, 6, 5) });
  });
  it("does not lock in a dark warm-up frame: it learns the start position from the first usable picture", () => {
    bus.game = null;
    const n = node("vision.boardReader", { cam: "A", corners: fmtCorners(rigCorners(RIGS.A)) });
    n.run({ frame: flatFrame(0, undefined, undefined, 50) }); // the webcam is still opening: a black frame
    expect((n.state as any).sampler.calibrated).toBe(false);
    const o = n.run({ frame: shoot(table, "A", 100) })!.obs;
    expect(looksLikeStart(o)).toBe(true); expect((n.state as any).autoDone).toBe(true);
  });
  it("learns again when the corners are marked after a bad first read, so the start position is found", () => {
    bus.game = null;
    const wrong = rigCorners(RIGS.A).map((p) => ({ x: p.x * 0.6 + 20, y: p.y * 0.6 + 30 })); // corners not marked on the board yet
    const n = node("vision.boardReader", { cam: "A", corners: fmtCorners(wrong) });
    for (let i = 0; i < 3; i++) n.run({ frame: shoot(table, "A", 100 + i * 1100, 6, i + 1) });
    n.params.corners = fmtCorners(rigCorners(RIGS.A)); // marked in Setup
    const o = n.run({ frame: shoot(table, "A", 3500, 6, 9) })!.obs;
    expect(looksLikeStart(o)).toBe(true);
  });
  it("learns the empty squares after a reload into a game under way, so the camera does not read 50% everywhere", () => {
    const n = node("vision.boardReader", { cam: "A", corners: fmtCorners(rigCorners(RIGS.A)) });
    bus.game = { ply: 1 } as any;
    n.run({ frame: flatFrame(0, undefined, undefined, 50) }); n.run({ frame: shoot(table, "A", 2000) });
    expect((n.state as any).sampler.calibrated).toBe(true);
    bus.game = null;
  });
  it("paints the preview with corner outline and hand markers", () => {
    const n = node("vision.boardReader", { corners: fmtCorners(rigCorners(RIGS.A)) });
    n.run({ frame: shoot(table, "A", 1) }); n.paint();
    const t = new VirtualTable(); t.play("e4", 0); t.tick(0); t.tick(500); t.tick(900);
    n.run({ frame: shoot(t, "A", 2, 6, 2) }); n.paint();
  });
  it("finds the board by itself when the corners stay off, shows Calibration in progress, then clears it", () => {
    const right = [{ x: 110, y: 40 }, { x: 390, y: 55 }, { x: 410, y: 330 }, { x: 90, y: 315 }];
    const off = right.map((p, i) => ({ x: p.x + [14, -12, 10, -16][i], y: p.y + [-10, 12, 15, -9][i] }));
    const pic = checkerFrame(right), at = (t: number) => ({ ...pic, t });
    const n = node("vision.boardReader", { cam: "A", corners: fmtCorners(off) });
    bus.calibration = null; bus.game = null;
    let t = 0, seen = false;
    for (; t < 20000 && !cal(); t += 250) n.run({ frame: at(t) }, t);
    expect(cal()).toMatchObject({ cam: "A", phase: "suggested" });
    expect(n.params.corners).toBe(fmtCorners(off));
    for (let i = 0; i < 20; i++, t += 500) n.run({ frame: at(t) }, t);
    expect(cal()?.phase).toBe("suggested");
    expect((n.state as any).aligner).toBeNull();
    bus.calibrationAccept = true; n.run({ frame: at(t) }, t);
    for (let i = 0; i < 6000 && cal()?.phase === "running"; i++, t += 66) { n.run({ frame: at(t) }, t); seen ||= (cal()?.progress ?? 0) > 0; }
    expect(seen).toBe(true);
    expect(cal()?.phase).toBe("done");
    const got = parseCorners(String(n.params.corners))!;
    expect(Math.max(...got.map((p, i) => Math.hypot(p.x - right[i].x, p.y - right[i].y)))).toBeLessThan(5);
    n.run({ frame: at(t + 9000) }, t + 9000);
    expect(cal()).toBeNull(); // the result went away by itself
  });
  it("leaves the corners alone when the search finds nothing better", () => {
    const off = rigCorners(RIGS.A).map((p) => ({ x: p.x + 40, y: p.y + 30 })), start = fmtCorners(off);
    const n = node("vision.boardReader", { cam: "A", corners: start });
    bus.calibration = null; bus.game = null;
    let t = 0;
    for (; t < 20000 && !cal(); t += 250) n.run({ frame: flatFrame(110, 480, 360, t) }, t);
    bus.calibrationAccept = true; n.run({ frame: flatFrame(110, 480, 360, t) }, t);
    for (let i = 0; i < 6000 && cal()?.phase === "running"; i++, t += 66) n.run({ frame: flatFrame(110, 480, 360, t) }, t);
    expect(cal()?.phase).toBe("failed");
    expect(n.params.corners).toBe(start);
  });
  it("stops when dismissed, and does nothing with auto-calibrate off", () => {
    const off = rigCorners(RIGS.A).map((p) => ({ x: p.x + 40, y: p.y + 30 }));
    const n = node("vision.boardReader", { cam: "A", corners: fmtCorners(off) });
    bus.calibration = null; bus.game = null;
    let t = 0;
    for (; t < 20000 && !cal(); t += 250) n.run({ frame: shoot(table, "A", t) }, t);
    expect(cal()?.phase).toBe("suggested");
    bus.calibrationDismiss = true; n.run({ frame: shoot(table, "A", t) }, t);
    expect(cal()).toBeNull(); expect(bus.calibrationDismiss).toBe(false);
    for (let i = 0; i < 60; i++, t += 1000) n.run({ frame: shoot(table, "A", t) }, t);
    expect(cal()).toBeNull();
    const m = node("vision.boardReader", { cam: "B", corners: fmtCorners(off), autoFind: false });
    for (let i = 0; i < 40; i++) m.run({ frame: shoot(table, "A", i * 1000) }, i * 1000);
    expect(cal()).toBeNull();
    n.run({}, t); // camera unplugged
  });
});

describe("vision.fuse + vision.stabilize", () => {
  const obs = (cam: string, t: number) => { const table = new VirtualTable(); const n = node("vision.boardReader", { cam, corners: fmtCorners(rigCorners(RIGS[cam])) }); return n.run({ frame: shoot(table, cam, t) })!.obs; };
  it("fuses connected cameras, publishes their health on the bus, and ignores empty ports", () => {
    const f = node("vision.fuse");
    expect(f.run({})!.board.cams).toBe(0); expect(bus.cameras).toEqual([]);
    const out = f.run({ o1: obs("A", 1000), o2: obs("B", 1000), o3: null }, 1000)!.board;
    expect(out.cams).toBe(2); expect(bus.cameras.map((c) => c.id)).toEqual(["A", "B"]); expect(f.h.fidelity).toBe(out.fidelity); f.paint();
  });
  it("reports a default trust for a camera that has only ever been occluded", () => {
    const f = node("vision.fuse"); f.run({ o1: { ...obs("A", 1000), motion: 0.9 } }, 1000);
    expect(bus.cameras[0].reliability).toBe(0.8);
  });
  it("uses the graph clock when an observation carries no timestamp, and drops cameras that stop updating", () => {
    const f = node("vision.fuse", { staleMs: 300 });
    const o = { ...obs("A", 0), t: 0 };
    expect(f.run({ o1: o }, 5000)!.board.cams).toBe(1);
    expect(f.run({ o1: { ...o, t: 1 } }, 5000)!.board.cams).toBe(0); // 4999 ms old
  });
  it("stabilizes with the node's parameters, ignores a missing board, and shows hand / settled lamps", () => {
    const s = node("vision.stabilize", { memory: 0.5, hysteresis: 2, settleMs: 200, holdOnHand: false });
    expect(s.run({})).toEqual({ board: null }); s.paint();
    const f = node("vision.fuse"); let out: any;
    for (let t = 0; t < 1500; t += 100) out = s.run({ board: f.run({ o1: obs("A", t), o2: obs("B", t) }, t)!.board }, t)!.board;
    expect(out.settled).toBe(true); expect(bus.board).toBe(out); s.paint();
    const c = (s.state as any).stab.cfg; expect(c).toMatchObject({ decay: 0.5, on: 2, off: -2, settleMs: 200, holdOnHand: false });
    const hand = { ...out, handOver: true, settled: false }; (s.state as any).out = hand; s.paint(); (s.state as any).out = { ...out, settled: false, handOver: false }; s.paint();
  });
});

it("registers every source and vision node type once", () => {
  const types = createRegistry().all().map((s) => s.type);
  expect(new Set(types).size).toBe(types.length);
  expect(types).toEqual(expect.arrayContaining(["source.webcam", "source.synthetic", "vision.boardReader", "vision.fuse", "vision.stabilize"]));
});

describe("pieces seen without a known type (presence view)", () => {
  it("score as sure as the camera is, not as unsure as it is of 'empty'", () => {
    const occ = new Float32Array(64).fill(0.02), white = new Float32Array(64).fill(0.5), conf = new Float32Array(64).fill(0.96);
    for (const i of [0, 63]) { occ[i] = 0.98; white[i] = i ? 0.97 : 0.03; }
    const { reads } = readSquares({ occ, white, conf }, undefined, false, true);
    expect(reads[0]).toMatchObject({ piece: null, seen: true }); expect(reads[0].score).toBeGreaterThan(0.9); expect(reads[63].score).toBeGreaterThan(0.9); expect(reads[30].score).toBeGreaterThan(0.9);
  });
});

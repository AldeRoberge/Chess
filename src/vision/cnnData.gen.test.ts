import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, it } from "vitest";
import { Chess } from "chess.js";
import { VirtualTable } from "../sim/virtualTable";
import { applySensor, renderLuminance } from "../sim/render3d";
import { FRAME_H, FRAME_W, rigCorners, type CameraRig } from "../sim/rigs";
import { TABLE_Y } from "../world/coords";
import { parseCorners } from "../plugins/shared";
import { extractBoard, BOARD_SIDE } from "./boardImage";
import { extractView, VIEW_SIDE } from "./boardView";
import { CROP, extractCrops } from "./squareCrops";
import { rng } from "./synthetic";
import type { GrayFrame } from "./types";

/**
 * Training data for the square CNN (see ml/README.md):
 *   CNN_GEN=1 CNN_N=2400 CNN_SEED=1 CNN_OUT=ml/data/train npx vitest run src/vision/cnnData.gen.test.ts
 * Writes <out>.x (uint8 crops, value * 127.5) and <out>.y (0 empty, 1 white, 2 black). Skipped in the normal run.
 */
// CNN_BOARD=1 cuts the whole board into one flattened image per sample (boardImage.ts) instead of 64 square crops
// CNN_VIEW=1 cuts the masked, un-straightened board view instead (boardView.ts), also with piece-type labels
const VIEW = !!process.env.CNN_VIEW, BOARD = !!process.env.CNN_BOARD && !VIEW, JIT = Number(process.env.CNN_JIT ?? 1), cut = VIEW ? extractView : BOARD ? extractBoard : extractCrops, UNIT = VIEW ? VIEW_SIDE * VIEW_SIDE : BOARD ? BOARD_SIDE * BOARD_SIDE : 64 * CROP * CROP, PRE = VIEW ? "ml/data/view-" : BOARD ? "ml/data/board-" : "ml/data/";
const label3 = (g: Chess) => g.board().flat().map((p) => (!p ? 0 : p.color === "w" ? 1 : 2));
// whole-board samples carry the piece type too: 0 empty, 1-6 white p n b r q k, 7-12 black p n b r q k (colour = 1 + (class > 6))
const label13 = (g: Chess) => g.board().flat().map((p) => (!p ? 0 : (p.color === "w" ? 1 : 7) + "pnbrqk".indexOf(p.type)));
const label = BOARD || VIEW ? label13 : label3;

const viewCentres = (count: number) => VIEW ? new Float32Array(count * 128) : undefined;
const saveCentres = (out: string, centres?: Float32Array) => {
  if (centres) writeFileSync(`${out}.xy`, new Uint8Array(centres.buffer));
};
const extractSample = (frame: GrayFrame, corners: Parameters<typeof extractView>[1], centres?: Float32Array, index = 0) =>
  centres ? extractView(frame, corners, undefined, centres.subarray(index * 128, (index + 1) * 128)) : cut(frame, corners);

function randomGame(rand: () => number): Chess {
  const g = new Chess();
  const plies = Math.floor(rand() ** 1.3 * 130);
  for (let i = 0; i < plies && !g.isGameOver(); i++) { const m = g.moves(); g.move(m[Math.floor(rand() * m.length)]); }
  // sometimes thin the board further, so lone pieces and odd layouts are seen too
  if (rand() < 0.25) for (const row of g.board()) for (const p of row) if (p && p.type !== "k" && rand() < 0.3) g.remove(p.square);
  return g;
}

function randomRig(rand: () => number, i: number): CameraRig {
  const az = rand() * Math.PI * 2, rad = 0.45 + rand() * 0.55, h = 1.25 + rand() * 0.6;
  return { id: `r${i}`, pos: [Math.sin(az) * rad, h, Math.cos(az) * rad], target: [(rand() - 0.5) * 0.05, TABLE_Y, (rand() - 0.5) * 0.05], fovY: 40 + rand() * 8 };
}

describe.skipIf(!process.env.CNN_GEN)("square CNN training data", () => {
  it.skipIf(!process.env.CNN_GLTF)("imports labeled glTF renders", () => {
    const dir = process.env.CNN_GLTF!;
    const files = readdirSync(dir).filter(n => n.endsWith(".json")).sort();
    if (!files.length) throw new Error(`No labeled renders in ${dir}`);
    const out = process.env.CNN_OUT ?? `${PRE}gltf-train`;
    const hash = createHash("sha256").update(`gltf-crops-v3:${BOARD}:${VIEW}:${UNIT}`);
    for (const path of ["src/vision/cnnData.gen.test.ts", "src/vision/boardImage.ts", "src/vision/boardView.ts", "src/vision/squareCrops.ts", "src/vision/homography.ts"]) hash.update(readFileSync(path));
    for (const file of files) {
      const gray = statSync(`${dir}/${file.replace(/\.json$/, ".gray")}`);
      hash.update(file).update(readFileSync(`${dir}/${file}`)).update(`${gray.size}:${gray.mtimeMs}`);
    }
    const fingerprint = hash.digest("hex"), manifest = `${out}.manifest.json`;
    const expectedX = files.length * UNIT, expectedY = files.length * 64;
    if (existsSync(manifest) && existsSync(`${out}.x`) && existsSync(`${out}.y`) &&
        JSON.parse(readFileSync(manifest, "utf8")).fingerprint === fingerprint &&
        statSync(`${out}.x`).size === expectedX && statSync(`${out}.y`).size === expectedY &&
        (!VIEW || (existsSync(`${out}.xy`) && statSync(`${out}.xy`).size === files.length * 128 * 4))) {
      console.info(`Reusing ${files.length} cached glTF crops from ${out}.x/.y`);
      return;
    }
    const xs = new Uint8Array(files.length * UNIT), ys = new Uint8Array(files.length * 64);
    const centres = viewCentres(files.length);
    files.forEach((file, at) => {
      const meta = JSON.parse(readFileSync(`${dir}/${file}`, "utf8"));
      const data = new Uint8ClampedArray(readFileSync(`${dir}/${file.replace(/\.json$/, ".gray")}`));
      if (data.length !== meta.width * meta.height || meta.corners?.length !== 4) throw new Error(`Invalid render ${file}`);
      const game = new Chess(meta.fen);
      const crops = extractSample({ width: meta.width, height: meta.height, data, t: at }, meta.corners, centres, at);
      for (let i = 0; i < crops.length; i++) xs[at * UNIT + i] = Math.min(255, Math.round(crops[i] * 127.5));
      ys.set(label(game), at * 64);
    });
    mkdirSync("ml/data", { recursive: true });
    writeFileSync(`${out}.x`, xs); writeFileSync(`${out}.y`, ys);
    saveCentres(out, centres);
    writeFileSync(manifest, JSON.stringify({ fingerprint, frames: files.length, board: BOARD, bytesX: xs.length, bytesY: ys.length }));
    console.info(`Imported ${files.length} textured glTF renders into ${out}.x/.y`);
  });
  it("renders positions and cuts them into square crops", () => {
    const N = Number(process.env.CNN_N ?? 600), rand = rng(Number(process.env.CNN_SEED ?? 1) * 7919 + 13), out = process.env.CNN_OUT ?? `${PRE}train`;
    const xs = new Uint8Array(N * 2 * UNIT), ys = new Uint8Array(N * 2 * 64);
    const centres = viewCentres(N * 2);
    const table = new VirtualTable();
    const gauss = () => (rand() + rand() + rand() - 1.5) * 2;
    for (let n = 0; n < N; n++) {
      const g = randomGame(rand);
      table.game = g;
      // board and piece tones vary a lot between real sets: pale "white" pieces can be barely brighter than a light square
      const light = 100 + rand() * 80, dark = Math.max(35, light - 15 - rand() * 70), w = rand() < 0.5 ? 130 + rand() * 115 : light + 5 + rand() * 60, b = 10 + rand() * 90;
      const rig = randomRig(rand, n), o = { width: FRAME_W, height: FRAME_H, rig, shadows: rand() < 0.7, tones: { light, dark, w, b } };
      const lum = renderLuminance(table.scene3d(), o);
      const truth = label(g);
      for (let k = 0; k < 2; k++) {
        const frame: GrayFrame = applySensor(lum, { ...o, noise: 3 + rand() * 24, gain: 0.5 + rand() * 0.9, gradient: rand() * 0.4, seed: n * 3 + k + 1 });
        // the user drags the corners by hand, so they are never exact
        const corners = rigCorners(rig).map((p) => ({ x: p.x + gauss() * 1.4 * JIT, y: p.y + gauss() * 1.4 * JIT }));
        const at = n * 2 + k, crops = extractSample(frame, corners, centres, at);
        for (let i = 0; i < crops.length; i++) xs[at * UNIT + i] = Math.min(255, Math.round(crops[i] * 127.5));
        ys.set(truth, at * 64);
      }
    }
    mkdirSync("ml/data", { recursive: true });
    writeFileSync(`${out}.x`, xs);
    writeFileSync(`${out}.y`, ys);
    saveCentres(out, centres);
  }, 3_600_000);

  it("augments the real camera frames into extra training crops", () => {
    // Every labelled frame the running app saved to ml/real (see collect.ts) plus the committed fixture. CNN_HOLDOUT=1 keeps
    // every 5th saved frame out of training and writes it to real.x/.y, so the score the trainer prints is on pictures it never saw.
    const V = Number(process.env.CNN_REAL ?? 100), rand = rng(99), gauss = () => (rand() + rand() + rand() - 1.5) * 2;
    type Real = { data: Uint8Array; width: number; height: number; corners: { x: number; y: number }[]; truth: number[] };
    const frames: Real[] = [{ data: readFileSync("src/vision/fixtures/real-start-B.gray"), width: 480, height: 360, corners: parseCorners("304,55;397,216;147,292;112,93")!, truth: label(new Chess()) }];
    const saved: Real[] = [];
    if (existsSync("ml/real")) for (const f of readdirSync("ml/real").filter((n) => n.endsWith(".json")).sort()) {
      const m = JSON.parse(readFileSync(`ml/real/${f}`, "utf8")), g = new Chess();
      g.load(`${m.fen} w - - 0 1`, { skipValidation: true });
      saved.push({ data: readFileSync(`ml/real/${f.replace(".json", ".gray")}`), width: m.width, height: m.height, corners: m.corners, truth: label(g) });
    }
    const hold = process.env.CNN_HOLDOUT ? saved.filter((_, i) => i % 5 === 4) : [];
    frames.push(...saved.filter((r) => !hold.includes(r)));
    const per = Math.max(6, Math.round((V * 3) / Math.max(1, frames.length))); // the fixture and a few frames get many variants, a big collection fewer each
    const xs = new Uint8Array(frames.length * per * UNIT), ys = new Uint8Array(frames.length * per * 64);
    const centres = viewCentres(frames.length * per);
    frames.forEach((r, fi) => {
      for (let m = 0; m < per; m++) {
        const noise = rand() * 18, gain = 0.6 + rand() * 0.8, grad = rand() * 0.3, d = new Uint8ClampedArray(r.data.length), draw = rng(fi * 1000 + m + 5);
        for (let i = 0; i < d.length; i++) d[i] = r.data[i] * gain * (1 - grad * ((i % r.width) / r.width)) + (draw() + draw() + draw() - 1.5) * 2 * noise;
        const at = fi * per + m;
        const crops = extractSample({ width: r.width, height: r.height, data: d, t: 0 }, r.corners.map((p) => ({ x: p.x + gauss() * 1.6, y: p.y + gauss() * 1.6 })), centres, at);
        for (let i = 0; i < crops.length; i++) xs[at * UNIT + i] = Math.min(255, Math.round(crops[i] * 127.5));
        ys.set(r.truth, at * 64);
      }
    });
    mkdirSync("ml/data", { recursive: true });
    writeFileSync(`${PRE}realaug.x`, xs);
    writeFileSync(`${PRE}realaug.y`, ys);
    saveCentres(`${PRE}realaug`, centres);
    if (hold.length) {
      const hx = new Uint8Array(hold.length * UNIT), hy = new Uint8Array(hold.length * 64);
      const holdCentres = viewCentres(hold.length);
      hold.forEach((r, i) => {
        const c = extractSample({ width: r.width, height: r.height, data: new Uint8ClampedArray(r.data), t: 0 }, r.corners, holdCentres, i);
        for (let k = 0; k < c.length; k++) hx[i * UNIT + k] = Math.min(255, Math.round(c[k] * 127.5));
        hy.set(r.truth, i * 64);
      });
      writeFileSync(`${PRE}real.x`, hx);
      writeFileSync(`${PRE}real.y`, hy);
      saveCentres(`${PRE}real`, holdCentres);
    }
    console.info(`real frames: ${frames.length} for training, ${hold.length} held out`);
  });

  it.skipIf(!!process.env.CNN_HOLDOUT)("cuts the real camera frame of the start position into crops", () => {
    const frame: GrayFrame = { width: 480, height: 360, data: new Uint8ClampedArray(readFileSync("src/vision/fixtures/real-start-B.gray")), t: 0 };
    const centres = viewCentres(1);
    const crops = extractSample(frame, parseCorners("304,55;397,216;147,292;112,93")!, centres);
    const xs = new Uint8Array(crops.length);
    for (let i = 0; i < crops.length; i++) xs[i] = Math.min(255, Math.round(crops[i] * 127.5));
    mkdirSync("ml/data", { recursive: true });
    writeFileSync(`${PRE}real.x`, xs);
    writeFileSync(`${PRE}real.y`, Uint8Array.from(label(new Chess())));
    saveCentres(`${PRE}real`, centres);
  });
});

import { describe, expect, it } from "vitest";
import { Graph } from "../core/graph";
import { createRegistry } from "../plugins";
import { boardSeedForCamera } from "./boardSeed";

describe("board corners for projector calibration", () => {
  it("uses only a connected camera's flatten node and scales its corners to the frame", () => {
    const g = new Graph(createRegistry()), cam = g.addNode("source.webcam"), clean = g.addNode("vision.clean"), flat = g.addNode("vision.flatten", 0, 0, { corners: "10,20;30,20;30,40;10,40" });
    const other = g.addNode("source.webcam");
    g.connect({ node: cam.id, port: "frame" }, { node: clean.id, port: "frame" });
    g.connect({ node: clean.id, port: "frame" }, { node: flat.id, port: "frame" });
    const frame = { width: 960, height: 720, data: new Uint8ClampedArray(960 * 720), t: 0 };
    expect(boardSeedForCamera(g, cam.id, frame)).toEqual([{ x: 20, y: 40 }, { x: 60, y: 40 }, { x: 60, y: 80 }, { x: 20, y: 80 }]);
    expect(boardSeedForCamera(g, other.id, frame)).toBeNull();
  });
});

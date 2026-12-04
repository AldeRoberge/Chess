import { describe, expect, it } from "vitest";
import {
  ARUCO_4X4_50,
  arucoMarkerSvg,
  boardCornersFromAruco,
  correspondencesFromProjectedAruco,
  detectArucoMarkers,
  projectedArucoGrid,
} from "./aruco";
import type { GrayFrame } from "./types";

function paintMarker(
  frame: GrayFrame,
  id: number,
  ox: number,
  oy: number,
  size: number,
) {
  const { width: w, data } = frame;
  const bits = ARUCO_4X4_50[id];
  const cell = size / 6;
  for (let y = oy; y < oy + size; y++) {
    for (let x = ox; x < ox + size; x++) {
      const r = Math.min(5, Math.floor((y - oy) / cell));
      const c = Math.min(5, Math.floor((x - ox) / cell));
      let white = false;
      if (r >= 1 && r <= 4 && c >= 1 && c <= 4) {
        const bit = (bits >> (15 - ((r - 1) * 4 + (c - 1)))) & 1;
        white = bit === 1;
      }
      data[y * w + x] = white ? 235 : 20;
    }
  }
}

describe("aruco", () => {
  it("detects DICT_4X4_50 markers 0..3 and derives [a8, h8, h1, a1] board corners", () => {
    const w = 480, h = 360;
    const frame: GrayFrame = { width: w, height: h, data: new Uint8ClampedArray(w * h).fill(210), t: 0 };
    paintMarker(frame, 0, 40, 30, 60);
    paintMarker(frame, 1, 360, 30, 60);
    paintMarker(frame, 2, 360, 250, 60);
    paintMarker(frame, 3, 40, 250, 60);

    const markers = detectArucoMarkers(frame);
    expect(markers.map((m) => m.id).sort()).toEqual([0, 1, 2, 3]);

    const corners = boardCornersFromAruco(markers);
    expect(corners).not.toBeNull();
    // Inner corners of each 60x60 marker toward board center
    expect(corners![0].x).toBeCloseTo(100, -1);
    expect(corners![0].y).toBeCloseTo(90, -1);
    expect(corners![2].x).toBeCloseTo(360, -1);
    expect(corners![2].y).toBeCloseTo(250, -1);
  });

  it("generates valid SVG for marker IDs", () => {
    const svg = arucoMarkerSvg(0, 120, "ID 0 — a8");
    expect(svg).toContain("<svg");
    expect(svg).toContain("ID 0 — a8");
  });

  it("builds 16 corner correspondences from 4 projected ArUco markers", () => {
    const w = 480, h = 360;
    const frame: GrayFrame = { width: w, height: h, data: new Uint8ClampedArray(w * h).fill(210), t: 0 };
    paintMarker(frame, 0, 40, 30, 60);
    paintMarker(frame, 1, 360, 30, 60);
    paintMarker(frame, 2, 360, 250, 60);
    paintMarker(frame, 3, 40, 250, 60);
    const detected = detectArucoMarkers(frame);
    const specs = projectedArucoGrid(1280, 720);
    const pairs = correspondencesFromProjectedAruco(detected, specs);
    expect(pairs).toHaveLength(16);
  });
});

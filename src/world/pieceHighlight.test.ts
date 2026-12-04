import { describe, expect, it, vi } from "vitest";
import { Chess } from "chess.js";
import { projectorCamera } from "./blend";
import { SQUARE, TABLE_Y, boardToWorld } from "./coords";
import {
  canonicalPieceHeight,
  drawBoardPieceHighlight,
  drawPreviewPieceHighlight,
  drawProjectedPieceHighlight,
  projectStauntonSilhouette,
  resolvePieceHighlight,
} from "./pieceHighlight";

describe("pieceHighlight", () => {
  it("resolves world 3D coordinates and auto height estimation from Staunton profile", () => {
    const fen = new Chess().fen();
    const king = resolvePieceHighlight({
      enabled: true,
      square: "e1",
      pieceType: "auto",
      color: "#00ffaa",
      outline: true,
      fill: true,
      outlineWidth: 3,
      opacity: 0.7,
      pieceScale: 0.8,
      heightScale: 1.0,
      heightMm: 0,
      yawDeg: 0,
      pulse: 0,
      fen,
    })!;
    expect(king).not.toBeNull();
    expect(king.pieceType).toBe("k");
    expect(king.pieceColor).toBe("w");
    expect(king.worldPos).toEqual(boardToWorld(4.5, 7.5));
    expect(king.worldPos[1]).toBe(TABLE_Y);
    expect(king.xzScale).toBeCloseTo(SQUARE * 0.8, 6);
    expect(king.heightM).toBeCloseTo(canonicalPieceHeight("k") * SQUARE * 0.8, 6);

    const pawn = resolvePieceHighlight({
      enabled: true,
      square: "e2",
      pieceType: "auto",
      color: "#00ffaa",
      outline: true,
      fill: true,
      outlineWidth: 3,
      opacity: 0.7,
      pieceScale: 0.8,
      heightScale: 1.0,
      heightMm: 0,
      yawDeg: 0,
      pulse: 0,
      fen,
    })!;
    expect(pawn.pieceType).toBe("p");
    expect(king.heightM).toBeGreaterThan(pawn.heightM);
  });

  it("supports explicit height estimation in mm and special square keywords (last, lifted)", () => {
    const fen = new Chess().fen();
    const custom = resolvePieceHighlight({
      enabled: true,
      square: "last",
      pieceType: "q",
      color: "#ff4d6d",
      outline: true,
      fill: true,
      outlineWidth: 4,
      opacity: 0.8,
      pieceScale: 0.8,
      heightScale: 1.0,
      heightMm: 95,
      yawDeg: 0,
      pulse: 0,
      fen,
      lastTo: "d4",
    })!;
    expect(custom.square).toBe("d4");
    expect(custom.pieceType).toBe("q");
    expect(custom.heightM).toBeCloseTo(0.095, 5);
    expect(custom.yScale).toBeCloseTo(0.095 / canonicalPieceHeight("q"), 5);

    expect(
      resolvePieceHighlight({
        enabled: false,
        square: "e4",
        pieceType: "k",
        color: "#00ffaa",
        outline: true,
        fill: true,
        outlineWidth: 3,
        opacity: 0.7,
        pieceScale: 0.8,
        heightScale: 1,
        heightMm: 0,
        yawDeg: 0,
        pulse: 0,
      }),
    ).toBeNull();
  });

  it("projects Staunton silhouette using 3D world coordinates & height so angled projectors shift the crown above the base", () => {
    const cam = projectorCamera({
      id: "angled",
      pos: [0, 1.55, 1.1],
      target: [0, TABLE_Y, 0],
      fovY: 45,
      aspect: 16 / 9,
    });
    const hlShort = resolvePieceHighlight({
      enabled: true,
      square: "e4",
      pieceType: "k",
      color: "#00ffaa",
      outline: true,
      fill: true,
      outlineWidth: 3,
      opacity: 0.7,
      pieceScale: 0.8,
      heightScale: 1.0,
      heightMm: 40,
      yawDeg: 0,
      pulse: 0,
    })!;
    const hlTall = { ...hlShort, heightM: 0.12, yScale: 0.12 / canonicalPieceHeight("k") };

    const silShort = projectStauntonSilhouette(hlShort, cam, 1280, 720)!;
    const silTall = projectStauntonSilhouette(hlTall, cam, 1280, 720)!;
    expect(silShort).not.toBeNull();
    expect(silShort.body.length).toBeGreaterThan(10);
    expect(silShort.baseRing.length).toBe(24);
    expect(silShort.extras.length).toBe(2); // king cross bars

    // Taller piece crown projects higher on screen (smaller y in 2D canvas coordinates)
    const minYShort = Math.min(...silShort.body.map((p) => p.y));
    const minYTall = Math.min(...silTall.body.map((p) => p.y));
    expect(minYTall).toBeLessThan(minYShort);
  });

  it("projects knight horse head and rook merlons, and draws to 2D projector, board, and preview canvases", () => {
    const cam = projectorCamera({
      id: "table",
      pos: [0, 2.2, 0.8],
      target: [0, TABLE_Y, 0],
      fovY: 40,
      aspect: 16 / 9,
    });
    for (const pieceType of ["n", "r", "b", "q", "p"] as const) {
      const hl = resolvePieceHighlight({
        enabled: true,
        square: "c3",
        pieceType,
        color: "#39dfff",
        outline: true,
        fill: true,
        outlineWidth: 3,
        opacity: 0.75,
        pieceScale: 0.8,
        heightScale: 1,
        heightMm: 0,
        yawDeg: 15,
        pulse: 1,
      })!;
      const sil = projectStauntonSilhouette(hl, cam, 1280, 720)!;
      expect(sil).not.toBeNull();
      if (pieceType === "n") expect(sil.extras.length).toBe(1);
      if (pieceType === "r") expect(sil.extras.length).toBe(2);
    }

    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext("2d")!;
    const fill = vi.spyOn(ctx, "fill");
    const stroke = vi.spyOn(ctx, "stroke");

    const hl = resolvePieceHighlight({
      enabled: true,
      square: "e4",
      pieceType: "n",
      color: "#ffd36b",
      outline: true,
      fill: true,
      outlineWidth: 3,
      opacity: 0.8,
      pieceScale: 0.8,
      heightScale: 1,
      heightMm: 0,
      yawDeg: 0,
      pulse: 0,
    })!;

    expect(drawProjectedPieceHighlight(ctx, 1280, 720, hl, cam, 0)).toBe(true);
    expect(fill).toHaveBeenCalled();
    expect(stroke).toHaveBeenCalled();

    drawBoardPieceHighlight(ctx, 48, hl, 0, false);
    drawPreviewPieceHighlight(ctx, 168, 64, hl);
    drawPreviewPieceHighlight(ctx, 168, 64, null);
  });
});

import type { TrackResult } from "../chess/tracker";
import type { DirectorOut } from "../experience/director";
import type { SceneState } from "../scene/types";
import type { FxCall } from "../fx/types";
import type { ClockOverlay } from "../world/clockOverlay";
import type { PieceOverlay } from "../world/pieceOverlay";
import type { PieceHighlight } from "../world/pieceHighlight";
import type { TrackerPreview } from "../world/trackerPreview";

/** What an output window should show instead of the scene. `head` is that projector's index; omit it to address every head. */
export type CalibCmd =
  | { kind: "black"; head?: number }
  | { kind: "white"; head?: number }
  | { kind: "grid"; head?: number }
  | { kind: "lines"; head?: number }
  | { kind: "boardgrid"; boardToProj: number[]; projW?: number; projH?: number; head?: number }
  | { kind: "cell"; boardToProj: number[]; sq: number; color?: string; projW?: number; projH?: number; head?: number }
  | { kind: "boardhighlight"; boardToProj: number[]; projW?: number; projH?: number; head?: number }
  | { kind: "boardoverlay"; boardToProj?: number[]; illuminate?: boolean; grid?: boolean; outline?: boolean; projW?: number; projH?: number; head?: number }
  | { kind: "pairs"; color: "red" | "green" | "blue"; head?: number }
  | { kind: "dot"; x: number; y: number; r?: number; projW?: number; projH?: number; head?: number }
  | { kind: "aruco"; markers: { id: number; x: number; y: number; size: number }[]; projW?: number; projH?: number; head?: number }
  | { kind: "colorsquares"; squares: { color: "red" | "green" | "blue" | "yellow" | "cyan" | "magenta"; x: number; y: number; size: number }[]; projW?: number; projH?: number; head?: number }
  | { kind: "circle"; x: number; y: number; r: number; projW?: number; projH?: number; head?: number }
  | { kind: "triangle"; x: number; y: number; size: number; angle?: number; projW?: number; projH?: number; head?: number }
  | { kind: "square"; x: number; y: number; size: number; projW?: number; projH?: number; head?: number }
  | { kind: "close"; head?: number }
  | { kind: "end"; head?: number };

export type OutMsg =
  | { type: "state"; scene: SceneState; overlay: { game: Pick<TrackResult, "last" | "lifted" | "diff" | "status"> | null; director: DirectorOut | null; hint: { from: string; to: string } | null; clock?: ClockOverlay | null; pieces?: PieceOverlay | null; pieceHighlight?: PieceHighlight | null; trackerPreview?: TrackerPreview | null }; fx?: FxCall[] }
  | { type: "calib"; cmd: CalibCmd }
  | { type: "mapping" }
  | { type: "ping"; head?: number }
  | { type: "reload" };
export type InMsg =
  | { type: "size"; index: number; w: number; h: number }
  | { type: "closed"; index: number };

export const openChannel = () => new BroadcastChannel("chess-experience");

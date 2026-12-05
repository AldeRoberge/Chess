import type { GraphJSON, NodeInstance } from "../core/types";

export const PROJECTION_GROUP_ID = "modular-projection";

/** Extend the default camera workflows while preserving existing edits and wires. */
export function withDefaultProjection(graph: GraphJSON): GraphJSON {
  const tracker = graph.nodes.find((n) => n.type === "game.tracker");
  const directorWire = graph.edges.find((e) => e.to.node === tracker?.id && e.to.port === "director" && e.from.port === "director");
  const session = graph.nodes.find((n) => n.id === directorWire?.from.node);
  const modular = graph.groups?.some((g) => g.id === "gb") || graph.nodes.some((n) => n.type === "vision.neuralBoard");
  if (!tracker || !session || !["game.session", "experience.director"].includes(session.type) || !modular) return graph;
  const projectionGroup = graph.groups?.find((g) => g.id === PROJECTION_GROUP_ID);

  const nodes = [...graph.nodes], edges = [...graph.edges], groups = [...(graph.groups ?? [])];
  const ids = new Set([...nodes, ...edges, ...groups].map((item) => item.id));
  const id = (base: string) => {
    let candidate = base;
    for (let i = 2; ids.has(candidate); i++) candidate = `${base}-${i}`;
    ids.add(candidate);
    return candidate;
  };
  const x = projectionGroup ? projectionGroup.x + projectionGroup.w : tracker.x;
  const y = projectionGroup ? projectionGroup.y + 64 : Math.max(...nodes.map((n) => n.y + (n.h ?? 540)), ...groups.map((g) => g.y + g.h)) + 90;
  const add = (type: string, col: number, params: NodeInstance["params"] = {}) => {
    const n = { id: id(type), type, x: x + col * 322, y, w: 300, params };
    nodes.push(n);
    return n;
  };
  const wire = (from: NodeInstance, output: string, to: NodeInstance, input: string) =>
    edges.push({ id: id(`to-${to.id}`), from: { node: from.id, port: output }, to: { node: to.id, port: input } });
  const has = (type: string) => nodes.some((n) => n.type === type);
  if (projectionGroup) {
    if (has("projection.trackerPreview")) return graph;
    wire(tracker, "game", add("projection.trackerPreview", 0), "game");
    return { ...graph, nodes, edges, groups: groups.map((g) => g === projectionGroup ? { ...g, w: g.w + 324 } : g) };
  }
  if (!has("projection.players")) wire(tracker, "game", add("projection.players", 0), "game");
  if (!has("projection.pieceHighlight")) wire(tracker, "game", add("projection.pieceHighlight", 1, { square: "last" }), "game");
  if (!has("projection.timer") && !has("clock.overlay")) {
    let clock = nodes.find((n) => n.type === "clock.reader");
    if (!clock) {
      clock = add("clock.reader", 2, { kind: "manual" });
      wire(tracker, "game", clock, "game");
    }
    wire(clock, "clock", add("projection.timer", 3, { showCert: false }), "clock");
  }
  if (!has("projection.elo")) wire(session, "director", add("projection.elo", 4), "director");
  if (!has("projection.trackerPreview")) wire(tracker, "game", add("projection.trackerPreview", 5), "game");
  if (nodes.length === graph.nodes.length) return graph;
  groups.push({ id: PROJECTION_GROUP_ID, title: "Projector overlays", color: "#5aa9ff", x: x - 24, y: y - 64, w: 1960, h: 650 });
  return { ...graph, nodes, edges, groups };
}


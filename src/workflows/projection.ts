import type { GraphJSON, NodeInstance } from "../core/types";

export const PROJECTION_GROUP_ID = "modular-projection";

/** Add board lighting and the default camera overlays while preserving existing edits and wires. */
export function withDefaultProjection(graph: GraphJSON): GraphJSON {
  const tracker = graph.nodes.find((n) => n.type === "game.tracker") ?? graph.nodes.find((n) => n.type === "game.virtual");
  const directorWire = graph.edges.find((e) => e.to.node === tracker?.id && e.to.port === "director" && e.from.port === "director");
  const session = graph.nodes.find((n) => n.id === directorWire?.from.node);
  const modular = graph.groups?.some((g) => g.id === "gb") || graph.nodes.some((n) => n.type === "vision.neuralBoard");
  if (!tracker) return graph;
  const defaultOverlays = modular && session && ["game.session", "experience.director"].includes(session.type);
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
  let col = 0;
  if (defaultOverlays && !projectionGroup) {
    if (!has("projection.players")) wire(tracker, "game", add("projection.players", col++), "game");
    if (!has("projection.pieceHighlight")) wire(tracker, "game", add("projection.pieceHighlight", col++, { square: "last" }), "game");
    if (!has("projection.timer") && !has("clock.overlay")) {
      let clock = nodes.find((n) => n.type === "clock.reader");
      if (!clock) {
        clock = add("clock.reader", col++, { kind: "manual" });
        wire(tracker, "game", clock, "game");
      }
      wire(clock, "clock", add("projection.timer", col++, { showCert: false }), "clock");
    }
    if (!has("projection.elo")) wire(session, "director", add("projection.elo", col++), "director");
  }
  if (defaultOverlays && !has("projection.trackerPreview")) wire(tracker, "game", add("projection.trackerPreview", col++), "game");
  for (const type of ["projection.boardOutline", "projection.boardLight"]) {
    const node = nodes.find((n) => n.type === type) ?? add(type, col++);
    if (!edges.some((e) => e.to.node === node.id && e.to.port === "game")) wire(tracker, "game", node, "game");
  }
  if (edges.length === graph.edges.length) return graph;
  if (col && projectionGroup) {
    groups[groups.indexOf(projectionGroup)] = { ...projectionGroup, w: projectionGroup.w + col * 322 };
  } else if (col) {
    groups.push({ id: PROJECTION_GROUP_ID, title: "Projector overlays", color: "#5aa9ff", x: x - 24, y: y - 64, w: col * 322 + 26, h: 650 });
  }
  return { ...graph, nodes, edges, groups };
}


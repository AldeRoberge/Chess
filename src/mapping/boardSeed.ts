import type { Graph } from "../core/graph";
import type { GrayFrame, Pt } from "../vision/types";
import { frameScale, parseCorners } from "../plugins/shared";

/** Retrieve board corners only from a flatten node downstream of the selected camera. */
export function boardSeedForCamera(graph: Graph, cameraId: string, frame: GrayFrame): Pt[] | null {
  const visited = new Set([cameraId]), queue = [cameraId];
  while (queue.length) {
    const id = queue.shift()!;
    for (const edge of graph.edges) {
      if (edge.from.node !== id || visited.has(edge.to.node)) continue;
      visited.add(edge.to.node); queue.push(edge.to.node);
      const node = graph.nodes.get(edge.to.node);
      if (node?.type !== "vision.flatten") continue;
      const corners = parseCorners(String(node.params.corners));
      if (!corners) continue;
      const scale = frameScale(frame.width, frame.height);
      return corners.map(p => ({ x: p.x * scale.sx, y: p.y * scale.sy }));
    }
  }
  return null;
}

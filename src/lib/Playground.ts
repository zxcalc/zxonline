import { Coord, EdgeData, NodeData, ZXNodeType } from "./Data";
import Graph from "./Graph";
import { distToSegment, SPIDER_DIAMETER } from "./geometry";
import { nearestOnWire, wireCurve, wireLanes, wireTangents } from "./WireShape";

export type Stamp = { type: ZXNodeType.Z | ZXNodeType.X | ZXNodeType.Hadamard } | { phase: [number, number] };
export type Placement = {
  graph: Graph;
  node: number;
  addition?: { from: number; amount: number };
};

const distance = (a: Coord, b: Coord) => Math.hypot(a.x - b.x, a.y - b.y);
const dot = (g: Graph, type: ZXNodeType, at: Coord) =>
  g.addNodeWithData(new NodeData().setType(type).setId(g.freshNodeId).setCoord(at));
const join = (g: Graph, a: number, b: number, points: Coord[] = []) =>
  g.addEdgeWithData(new EdgeData().setId(g.freshEdgeId).setSource(a).setTarget(b).setPoints(points));

// Sample by travelled distance. A pause, a slow stylus and a fast mouse
// should all leave the same number of bends on the same stroke.
function resample(path: Coord[], step: number) {
  const out = [path[0]];
  let remaining = step;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], length = distance(a, b);
    if (!length) continue;
    while (remaining < length) {
      out.push(a.shift((b.x-a.x)*remaining/length, (b.y-a.y)*remaining/length));
      remaining += step;
    }
    remaining -= length;
  }
  out.push(path[path.length-1]);
  return out.map((p,i) => {
    if (i === 0 || i === out.length-1) return p;
    const a = out[i-1], b = out[i+1];
    return new Coord((a.x+2*p.x+b.x)/4, (a.y+2*p.y+b.y)/4);
  });
}

// Keep intentional changes of direction, in drawing order. Discard small
// deviations from a straight line before looking for finer details. The
// resulting points are ordinary pins, so they can be pulled or shaken out.
export function penBends(path: Coord[], scale: number): Coord[] {
  if (path.length < 3) return [];
  const length = path.slice(1).reduce((sum,p,i) => sum + distance(p,path[i]),0);
  const sample = resample(path, Math.max(4/scale, length/320));
  const coarse = Math.max(7, Math.min(14, length*scale*.043)) / scale;
  const pins: Coord[] = [];
  function trace(start: number, end: number, tolerance: number) {
    let peak = -1, error = tolerance;
    for (let k=start+2; k<=end-2; k++) {
      const d = distToSegment(sample[k],sample[start],sample[end]);
      if (d > error) { peak = k; error = d; }
    }
    if (peak < 0) return;
    trace(start,peak,coarse*.68);
    pins.push(sample[peak]);
    trace(peak,end,coarse*.68);
  }
  trace(0,sample.length-1,coarse);
  return pins;
}

// A pen stroke is one edit, including both of its endpoints. An existing
// loose end continues the old wire, so a boundary always has just one leg.
export function drawWire(g: Graph, path: Coord[], scale: number, source?: number, target?: number): Graph {
  if (path.length < 2 || !path.some(p => distance(p,path[0])*scale >= 9)) return g;
  const a = source === undefined ? undefined : g.node(source);
  const b = target === undefined ? undefined : g.node(target);
  if (a?.type === ZXNodeType.Hadamard || b?.type === ZXNodeType.Hadamard) return g;
  if (a && a === b && (a.type === ZXNodeType.Boundary ||
    !path.some(p => distance(p,a.coord) > Math.max(.75,26/scale)))) return g;
  if (a?.type === ZXNodeType.Boundary && b?.type === ZXNodeType.Boundary && g.edgesBetween(a.id,b.id).length) return g;
  let result = g;
  const bends = penBends(path,scale);
  // Orient each old wire from its far end towards the new stroke.
  function end(n: NodeData | undefined, at: Coord, next: Coord) {
    if (!n) {
      const id = result.freshNodeId;
      result = dot(result, ZXNodeType.Boundary, at);
      return { id, points: [] };
    }
    if (n.type !== ZXNodeType.Boundary || g.degree(n.id) !== 1) return { id:n.id, points:[] };
    const edge = g.incidentEdges(n.id)[0], id = g.otherEnd(edge,n.id);
    const points = [...edge.points];
    if (edge.source === n.id) points.reverse();
    const before = points[points.length-1] ?? g.node(id)!.coord;
    if (distToSegment(n.coord,before,next)*scale > 8) points.push(n.coord);
    result = result.removeNodes([n.id]);
    return { id, points };
  }
  const last = path[path.length-1];
  const from = end(a, path[0], bends[0] ?? b?.coord ?? last);
  const to = end(b, last, bends[bends.length-1] ?? a?.coord ?? path[0]);
  return join(result,from.id,to.id,[...from.points,...bends,...to.points.reverse()]);
}

export function setSpiderPhase(g: Graph, node: number, phase: [number,number]): Graph {
  if (!g.isSpider(node)) return g;
  return g.updateNodeData(node,n => n.setPhase(0).addPhase(phase));
}

// Resolve a drag on the unmodified diagram. Both preview and commit use
// the same function, so moving away or cancelling leaves no partial edit.
export function placeStamp(g: Graph, stamp: Stamp, at: Coord, scale: number, touch = false, looseBox = at): Placement | undefined {
  const near = (px: number) => px / scale;
  const radius = Math.max(SPIDER_DIAMETER/2, near(touch ? 23 : 15));
  const closest = g.nodes.sort((a,b) => distance(a.coord,at)-distance(b.coord,at))[0];
  if ("phase" in stamp) {
    if (!closest || !g.isSpider(closest.id) || distance(closest.coord,at) > radius + near(6)) return;
    // A dragged wedge is added once, exactly like fusing a matching
    // spider. Every hover preview starts from the unmodified graph.
    const turn = stamp.phase[0] / (2*stamp.phase[1]);
    const amount = turn - Math.floor(turn);
    return {
      graph: amount ? g.updateNodeData(closest.id,n=>n.addPhase(stamp.phase)) : g,
      node: closest.id,
      addition: amount ? { from: closest.turns, amount } : undefined,
    };
  }
  const type = stamp.type;
  if (closest && closest.type === ZXNodeType.Boundary && distance(closest.coord,at) < radius && type !== ZXNodeType.Hadamard) {
    return {graph:g.updateNodeData(closest.id,n=>n.setType(type)),node:closest.id};
  }
  if (closest && distance(closest.coord,at) < (type === ZXNodeType.Hadamard ? .47 : SPIDER_DIAMETER)) return;
  let best = near(touch ? 19 : 12), wire: number | undefined;
  const lanes = wireLanes(g), tangents = wireTangents(g);
  for (const e of g.edges) {
    const curve = wireCurve(e,g.node(e.source)!,g.node(e.target)!,lanes.get(e.id),tangents);
    const d = distance(nearestOnWire(curve,at).point,at);
    if (d < best) { best=d; wire=e.id; }
  }
  const node = g.freshNodeId;
  if (wire !== undefined) {
    const pin = g.edge(wire)!.points.filter(p=>distance(p,at)<near(touch?22:15))
      .sort((a,b)=>distance(a,at)-distance(b,at))[0];
    const graph = g.insertNodeIntoEdge(wire,new NodeData().setType(type),pin ?? at);
    return { graph, node };
  }
  if (type === ZXNodeType.Hadamard && !looseBox.equals(at)) {
    if (g.nodes.some(n => distance(n.coord,looseBox) < .47)) return;
    at = looseBox;
  }
  let graph = dot(g,type,at);
  if (type === ZXNodeType.Hadamard) {
    // A box dragged onto blank paper brings its own short piece of wire.
    // Either end can be extended with the pen.
    const span = Math.max(.63, Math.min(1, near(48)));
    for (const dx of [-span,span]) {
      const id = graph.freshNodeId;
      graph = dot(graph,ZXNodeType.Boundary,at.shift(dx,0));
      graph = join(graph,node,id);
    }
  }
  return {graph,node};
}

import { Coord, EdgeData, NodeData, ZXNodeType } from "./Data";
import Graph from "./Graph";
import { distToSegment, SPIDER_DIAMETER } from "./geometry";
import { nearestOnWire, wireCurve, wireLanes, wirePolyline, wireTangents } from "./WireShape";
import { wireSpans } from "../../website/wire-geometry.js";

export type Stamp = { type: ZXNodeType.Z | ZXNodeType.X | ZXNodeType.Hadamard } | { phase: [number, number] };
export type Placement = {
  graph: Graph;
  node: number;
  addition?: { from: number; amount: number };
};

const distance = (a: Coord, b: Coord) => Math.hypot(a.x - b.x, a.y - b.y);
const dot = (g: Graph, type: ZXNodeType, at: Coord) =>
  g.addNodeWithData(new NodeData().setType(type).setId(g.freshNodeId).setCoord(at));
function join(g: Graph, a: number, b: number, points: Coord[] = []) {
  let wire = new EdgeData().setId(g.freshEdgeId).setSource(a).setTarget(b).setPoints(points);
  const source = g.node(a)!, target = g.node(b)!;
  if (points.length && source.type !== ZXNodeType.Hadamard && target.type !== ZXNodeType.Hadamard &&
      !(a === b && points.length === 1)) {
    // Let a drawn arc leave a loose end at its own angle. Controls are
    // not pins, and releasing the pins restores normal circuit routing.
    const path = [source.coord];
    for (const [,p,q,r] of penSpans([source.coord,...points,target.coord])) {
      path.push(new Coord(...p),new Coord(...q),new Coord(...r));
    }
    wire = wire.setGuide({path});
  }
  return g.addEdgeWithData(wire);
}

function penSpans(points: Coord[]) {
  const xy = points.map((p): [number,number] => [p.x,p.y]);
  const end = points.length - 1;
  if (end < 3 || distance(points[0],points[end]) > .25*distance(points[0],points[1])) return wireSpans(xy);
  // Continue the tangent through the start of a round loop.
  const dx = (points[1].x-points[end-1].x)/2, dy = (points[1].y-points[end-1].y)/2;
  return wireSpans(xy, {derivative: [dx,dy]}, {derivative: [-dx,-dy]});
}

// Sample by travelled distance. A pause, a slow stylus and a fast mouse
// should all leave the same number of bends on the same stroke.
function resample(path: Coord[], length: number, steps: number) {
  const out = [path[0]];
  let travelled = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], span = distance(a,b);
    if (!span) continue;
    while (out.length < steps && length*out.length/steps <= travelled+span) {
      const f = (length*out.length/steps - travelled) / span;
      out.push(a.shift((b.x-a.x)*f, (b.y-a.y)*f));
    }
    travelled += span;
  }
  out.push(path[path.length-1]);
  return out.map((p,i) => {
    if (i === 0 || i === out.length-1) return p;
    const a = out[i-1], b = out[i+1];
    return new Coord((a.x+2*p.x+b.x)/4, (a.y+2*p.y+b.y)/4);
  });
}

// One broad sweep should need one pin. Fit the same smooth spans we draw,
// adding a pin only at a turn the current curve actually misses. Compare
// each part of the stroke in order, even when it loops back over itself.
export function penBends(path: Coord[], scale: number): Coord[] {
  if (path.length < 3) return [];
  const length = path.slice(1).reduce((sum,p,i) => sum + distance(p,path[i]),0);
  const tolerance = Math.max(9, Math.min(18, length*scale*.045)) / scale;
  const steps = Math.min(180, Math.max(1, Math.ceil(length / (.72*tolerance))));
  const sample = resample(path, length, steps);
  const pins = [0, sample.length-1];
  for (;;) {
    const spans = penSpans(pins.map(i => sample[i]));
    let peak = -1, insert = 0, error = tolerance;
    for (let i=0; i<spans.length; i++) {
      const start = pins[i], end = pins[i+1];
      if (end-start < 4) continue;
      // Measure the first bend against the chord, without the automatic
      // easing at the ends of a diagonal wire.
      const curve = pins.length === 2 ? [sample[start], sample[end]]
        : wirePolyline(spans[i].map(([x,y]) => new Coord(x,y)), 10);
      for (let k=start+2; k<=end-2; k++) {
        let d = Infinity;
        for (let j=1; j<curve.length && d>error; j++) {
          d = Math.min(d, distToSegment(sample[k], curve[j-1], curve[j]));
        }
        if (d > error) { peak=k; insert=i+1; error=d; }
      }
    }
    if (peak < 0) return pins.slice(1,-1).map(i => sample[i]);
    pins.splice(insert,0,peak);
  }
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

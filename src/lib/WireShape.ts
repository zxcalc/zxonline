// The drawn shape of a wire, in graph coordinates.
//
// One place computes it, so that what is drawn (Edge.tsx) and what a gesture
// hits (cutting across wires in GraphEditor.tsx) always agree.
//
// Every wire is drawn by the same rule (see wireCurve).

import { Coord, EdgeData, NodeData, ZXNodeType } from "./Data";
import type Graph from "./Graph";
import { closestPointOnSegment, SPIDER_DIAMETER } from "./geometry";

import { boundaryDirection, boxDirection, wireSpans } from "../../website/wire-geometry.js";

const xy = (p: Coord): [number, number] => [p.x, p.y];

// A chain of cubic Béziers: [P0, C1, C2, P1, C1, C2, P2, ...].
export type WireCurve = Coord[];

// Size the exercise from its visible ink. In particular, the extrema of
// a pair of arcing wires can lie well outside the box of their endpoints.
export function drawingBounds(graph: Graph): [number, number, number, number] {
  const lanes = wireLanes(graph), tangents = wireTangents(graph);
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
  const include = ({ x,y }: Coord, r: number) => {
    left = Math.min(left, x-r);
    bottom = Math.min(bottom, y-r);
    right = Math.max(right, x+r);
    top = Math.max(top, y+r);
  };
  for (const n of graph.nodes) {
    include(n.coord, n.type === ZXNodeType.Boundary ? 0 : graph.isSpider(n.id) ? SPIDER_DIAMETER*.55 : .25);
  }
  for (const e of graph.edges) {
    const curve = wireCurve(e,graph.node(e.source)!,graph.node(e.target)!,lanes.get(e.id),tangents);
    wirePolyline(curve,16).forEach(p=>include(p,.03));
  }
  return [left,bottom,right,top];
}

// Which side of the straight line each wire bows to, for wires that share both
// ends and have no routing points: 0 for a wire on its own, otherwise
// ..., -1, 0, 1, ... or ..., -0.5, 0.5, ...
export function wireLanes(graph: Graph): Map<number, number> {
  const groups = new Map<string, EdgeData[]>();
  for (const e of graph.edges) {
    if (e.points.length > 0 || e.isSelfLoop) continue;
    const key = e.source < e.target ? `${e.source}:${e.target}` : `${e.target}:${e.source}`;
    const group = groups.get(key);
    if (group) group.push(e);
    else groups.set(key, [e]);
  }
  const lanes = new Map<number, number>();
  for (const group of groups.values()) {
    group.forEach((e, i) => {
      const lane = i - (group.length - 1) / 2;
      // measure the lane from the lower-numbered end, whichever way the wire was drawn
      lanes.set(e.id, e.source < e.target ? lane : -lane);
    });
  }
  return lanes;
}

// Keep the legs of each spider together. When m wires meet n others, shifting
// the first group by n/2 lanes and the second by -m/2 gives exactly the final
// evenly spaced bundle, without any wires exchanging places on the way.
export function fusionLanes(
  from: Graph, pair: { survivor: number; absorbed: number; approach?: Coord }, spread: number
): Map<number, number> {
  const lanes = wireLanes(from);
  const { survivor, absorbed } = pair;
  const branches = (node: number) => {
    const groups = new Map<number, EdgeData[]>();
    for (const e of from.incidentEdges(node)) {
      if (!lanes.has(e.id)) continue; // pinned legs keep their own route
      const id = e.source === node ? e.target : e.source;
      const group = groups.get(id) ?? [];
      group.push(e);
      groups.set(id, group);
    }
    return groups;
  };
  const shift = (edges: EdgeData[], node: number, offset: number) => {
    for (const e of edges) {
      lanes.set(e.id, lanes.get(e.id)! + (e.source === node ? offset : -offset));
    }
  };
  const a = from.node(survivor)!.coord, b = pair.approach ?? from.node(absorbed)!.coord;
  const incoming = branches(absorbed);
  for (const [id, fixed] of branches(survivor)) {
    const moving = incoming.get(id);
    if (!moving) continue;
    // The direction of approach decides which side opens up.
    const c = from.node(id)!.coord;
    const cross = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y);
    const step = (cross < 0 ? -0.5 : 0.5) * spread;
    shift(fixed, survivor, -step * moving.length);
    shift(moving, absorbed, step * fixed.length);
  }
  return lanes;
}

// A box points along its wire. A spider replacing a pin also has one
// tangent shared by the two halves, until it acquires a third leg.
export interface Through {
  direction: Coord; // unit vector for a box, full derivative for a bend
  forward: number; // id of the wire that leaves along `direction`
  loop?: boolean;
}

export function wireTangents(graph: Graph): Map<number, Through> {
  const out = new Map<number, Through>();
  for (const n of graph.nodes) {
    if (n.type !== ZXNodeType.Hadamard && !n.wireBend) continue;
    const wires = graph.edges.filter(e => e.source === n.id || e.target === n.id);
    if (wires.length !== 2 || wires.some(e => e.isSelfLoop)) continue;
    // where each wire comes from: its nearest bend, or the node at its far end
    const lead = (e: EdgeData): Coord =>
      e.source === n.id
        ? (e.points[0] ?? graph.node(e.target)!.coord)
        : (e.points[e.points.length - 1] ?? graph.node(e.source)!.coord);
    const a = lead(wires[0]), b = lead(wires[1]);
    if (n.wireBend) {
      // Exactly the interior derivative in wireSpans. Recompute from the
      // nearest neighbours so the arc follows later drags and pin moves.
      const direction = new Coord((b.x - a.x) / 2, (b.y - a.y) / 2);
      const loop = wires.every(e => !e.points.length) && graph.otherEnd(wires[0], n.id) === graph.otherEnd(wires[1], n.id);
      out.set(n.id, { direction, forward: wires[1].id, loop });
      continue;
    }
    const direction = boxDirection(xy(n.coord), xy(a), xy(b));
    if (direction) out.set(n.id, { direction: new Coord(...direction), forward: wires[1].id });
  }
  return out;
}

// The way a wire is made to leave a node, if the node has a say in it.
function leaving(node: NodeData, edgeId: number, tangents?: Map<number, Through>): Coord | undefined {
  const through = tangents?.get(node.id);
  if (through === undefined) return undefined;
  const d = through.direction;
  return through.forward === edgeId ? d : new Coord(-d.x, -d.y);
}

// A spline from a node to a lone bend and back would retrace itself.
// Turn the usual loop to put its halfway point at the bend.
function loopThrough(a: Coord, tip: Coord): WireCurve {
  const dx = tip.x - a.x, dy = tip.y - a.y;
  const width = 1.1 / 1.5;
  const shoulder = (side: number) => a.shift((dx + side * dy * width) * 4 / 3, (dy - side * dx * width) * 4 / 3);
  const curve = splitSpan([a, shoulder(1), shoulder(-1), a], 0);
  curve[3] = tip;
  return curve;
}

// One rule draws every wire. The wire is a smooth curve from its source,
// through its bends if it has any, to its target. How it leaves each end
// depends only on what is there:
//   a box        along the box (the wire runs straight through it)
//   a boundary   level, into the diagram
//   a spider     ease into the next spider or follow the nearest bend
// Aligned spiders keep their straight runs. Wires that share both ends
// get a bend each to hold them apart.
export function wireCurve(
  data: EdgeData,
  source: NodeData,
  target: NodeData,
  lane: number = 0,
  tangents?: Map<number, Through>
): WireCurve {
  const guide = data.guide?.path;
  const natural = () => automaticCurve(data,source,target,lane,tangents);
  if (!guide || guide.length !== 3*data.points.length + 4) return natural();

  // Keep the author's exact outline at rest. Move each handle with its
  // endpoint and ease back to the ordinary spline as the shape changes.
  // A translation of the whole wire leaves its shape untouched.
  const anchors = [source.coord, ...data.points, target.coord];
  const shifts = anchors.map((p,i) => p.shift(-guide[3*i].x,-guide[3*i].y));
  const change = Math.max(...shifts.map(s => Math.hypot(s.x-shifts[0].x,s.y-shifts[0].y)));
  // When fusion turns a single lead into a parallel pair, make room for
  // the incoming wire as the pair opens. Already drawn pairs have their
  // own two arches. Short leads must relax before their ends coincide.
  const a = guide[0], b = guide[guide.length-1];
  const range = Math.min(1.6, .9*Math.hypot(b.x-a.x,b.y-a.y)) || 1.6;
  const u = Math.max(change/range, data.guide?.parallel ? 0 : 2*Math.abs(lane));
  if (u >= 1) return natural();
  const moved = guide.map((p,i) => {
    const d = shifts[Math.round(i/3)];
    return i % 3 === 0 ? anchors[i/3] : p.shift(d.x,d.y);
  });
  if (!u) return moved;
  const rest = natural();
  const from = rest.length === 7 && moved.length === 4 ? splitSpan(moved,0) : moved;
  if (from.length !== rest.length) return rest;
  const t = u*u*(3-2*u);
  return from.map((p,i) => p.shift(t*(rest[i].x-p.x),t*(rest[i].y-p.y)));
}

function automaticCurve(
  data: EdgeData,
  source: NodeData,
  target: NodeData,
  lane: number = 0,
  tangents?: Map<number, Through>
): WireCurve {
  const a = source.coord;
  const b = target.coord;

  if (data.isSelfLoop && data.points.length <= 1) {
    if (!data.points.length) return [a, a.shift(1.1, 1.5), a.shift(-1.1, 1.5), a];
    return loopThrough(a, data.points[0]);
  }
  for (const node of [source, target]) {
    const through = tangents?.get(node.id);
    if (!through?.loop) continue;
    const loop = loopThrough(node === source ? b : a, node.coord);
    const forward = through.forward === data.id;
    const half = forward ? loop.slice(3) : loop.slice(0, 4);
    return forward === (node === source) ? half : half.reverse();
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);

  let bends = data.points;
  if (bends.length === 0) {
    // two nodes in the same place (one is being dropped on the other): nothing to draw
    if (len < 0.05) return [a, a, b, b];
    if (lane !== 0) {
      const bow = lane * Math.min(1.1, len * 0.55) * 0.75;
      bends = [new Coord(a.x + dx / 2 + (-dy / len) * bow, a.y + dy / 2 + (dx / len) * bow)];
    }
  }
  const pts = [a, ...bends, b];
  const direction = (node: NodeData, next: Coord) => {
    const through = leaving(node, data.id, tangents);
    if (through) return node.wireBend ? { derivative: xy(through) } : xy(through);
    if (node.type !== ZXNodeType.Boundary ||
        Math.hypot(next.x - node.coord.x, next.y - node.coord.y) < .05) return;
    return boundaryDirection(xy(node.coord), xy(next));
  };
  const curve = [a];
  const spans = wireSpans(pts.map(xy), direction(source, pts[1]), direction(target, pts[pts.length - 2]));
  spans.forEach(([, p, q], i) => curve.push(new Coord(...p), new Coord(...q), pts[i + 1]));
  return curve;
}

// When nodes move, the bends of their wires go with them: each wire keeps its
// shape, turned and stretched to fit between its ends where they are now.
export function carryBends(before: Graph, after: Graph): Graph {
  let g = after;
  for (const e of before.edges) {
    if (e.points.length === 0 || !after.hasEdge(e.id)) continue;
    const a0 = before.node(e.source)!.coord;
    const b0 = before.node(e.target)!.coord;
    const a1 = after.node(e.source)?.coord;
    const b1 = after.node(e.target)?.coord;
    if (a1 === undefined || b1 === undefined) continue;
    if (a0.equals(a1) && b0.equals(b1)) continue;
    if (e.isSelfLoop) {
      g = g.updateEdgeData(e.id, d => d.setPoints(e.points.map(p => p.shift(a1.x - a0.x, a1.y - a0.y))));
      continue;
    }
    const ux = b0.x - a0.x;
    const uy = b0.y - a0.y;
    const l2 = ux * ux + uy * uy;
    if (l2 < 1e-6) continue;
    const vx = b1.x - a1.x;
    const vy = b1.y - a1.y;
    // (v / u) as complex numbers: the turn and stretch from the old span to the new
    const rx = (vx * ux + vy * uy) / l2;
    const ry = (vy * ux - vx * uy) / l2;
    g = g.updateEdgeData(e.id, d =>
      d.setPoints(
        e.points.map(p => {
          const px = p.x - a0.x;
          const py = p.y - a0.y;
          return new Coord(a1.x + px * rx - py * ry, a1.y + px * ry + py * rx);
        })
      )
    );
  }
  return g;
}

function bezierPoint(p0: Coord, p1: Coord, p2: Coord, p3: Coord, t: number): Coord {
  const m = 1 - t;
  return new Coord(
    m * m * m * p0.x + 3 * m * m * t * p1.x + 3 * m * t * t * p2.x + t * t * t * p3.x,
    m * m * m * p0.y + 3 * m * m * t * p1.y + 3 * m * t * t * p2.y + t * t * t * p3.y
  );
}

// The curve as a run of short straight pieces, for hit-testing.
export function wirePolyline(curve: WireCurve, steps: number = 14): Coord[] {
  const out: Coord[] = [curve[0]];
  for (let i = 0; i + 3 < curve.length; i += 3) {
    for (let s = 1; s <= steps; s++) {
      out.push(bezierPoint(curve[i], curve[i + 1], curve[i + 2], curve[i + 3], s / steps));
    }
  }
  return out;
}

// The point a given fraction of the way along the curve (by parameter, not arc length).
export function wirePointAt(curve: WireCurve, t: number): Coord {
  const spans = (curve.length - 1) / 3;
  const u = Math.max(0, Math.min(0.999999, t)) * spans;
  const i = Math.floor(u) * 3;
  return bezierPoint(curve[i], curve[i + 1], curve[i + 2], curve[i + 3], u - Math.floor(u));
}

export function curveForEdge(g: Graph, id: number): WireCurve {
  const edge = g.edge(id)!;
  return wireCurve(edge, g.node(edge.source)!, g.node(edge.target)!, wireLanes(g).get(id), wireTangents(g));
}

// A bend belongs between the two pins on the span that was actually grabbed.
// A straight-line approximation between pins can pick the wrong span on a loop.
export function nearestSpan(curve: WireCurve, at: Coord): number {
  return nearestOnWire(curve, at).span;
}

// Use the same curve for inserting a spider and grabbing a bend. A chord
// between the endpoints loses the distinction between parallel wires.
export function nearestOnWire(curve: WireCurve, at: Coord): { span: number; point: Coord; t: number } {
  const steps = 14;
  const samples = wirePolyline(curve, steps);
  let best = 0;
  let point = samples[0];
  let distance = Infinity;
  for (let i = 0; i < samples.length - 1; i++) {
    const q = closestPointOnSegment(at, samples[i], samples[i + 1]);
    const d = Math.hypot(at.x - q.x, at.y - q.y);
    if (d < distance) {
      distance = d;
      best = i;
      point = q;
    }
  }
  const a = samples[best], b = samples[best+1];
  const ratio = Math.hypot(point.x-a.x,point.y-a.y) / (Math.hypot(b.x-a.x,b.y-a.y) || 1);
  return { span: Math.floor(best/steps), point, t: (best%steps + ratio)/steps };
}

// De Casteljau subdivision keeps the exact curve on both sides of a new
// spider. The midpoint also matches up the spans when releasing a pin.
export function splitSpan(curve: WireCurve, span: number, t = .5): WireCurve {
  const mix = (a: Coord, b: Coord) => new Coord((1-t)*a.x+t*b.x, (1-t)*a.y+t*b.y);
  const i = span * 3;
  const [a, b, c, d] = curve.slice(i, i + 4);
  const ab = mix(a, b), bc = mix(b, c), cd = mix(c, d);
  const left = mix(ab, bc), right = mix(bc, cd);
  return [...curve.slice(0, i + 1), ab, left, mix(left, right), right, cd, ...curve.slice(i + 3)];
}

// Where segment p–q crosses segment r–s, if it does.
export function segmentCrossing(p: Coord, q: Coord, r: Coord, s: Coord): Coord | undefined {
  const d1x = q.x - p.x;
  const d1y = q.y - p.y;
  const d2x = s.x - r.x;
  const d2y = s.y - r.y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-12) return undefined;
  const t = ((r.x - p.x) * d2y - (r.y - p.y) * d2x) / denom;
  const u = ((r.x - p.x) * d1y - (r.y - p.y) * d1x) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return undefined;
  return new Coord(p.x + t * d1x, p.y + t * d1y);
}

// Do two opposite strands make a visible X inside the four corners?
// Sample pinned curves just as we do for hit testing. At a sample or a pin
// the intersection can be the end of a segment, so check the four rays
// in cyclic order. A strand touching the other and turning back isn't an X.
export function crossInside(graph: Graph, first: EdgeData, second: EdgeData): boolean {
  // Free diagonals and authored arches also curve without any pins.
  const [a, b] = [first, second].map(edge => wirePolyline(curveForEdge(graph,edge.id),24));
  const corners = [a[0], a[a.length-1], b[0], b[b.length-1]];
  for (let i = 0; i + 1 < a.length; i++) for (let j = 0; j + 1 < b.length; j++) {
    const p = segmentCrossing(a[i], a[i+1], b[j], b[j+1]);
    if (!p) continue;
    const distance = (q: Coord) => Math.hypot(q.x-p.x, q.y-p.y);
    if (corners.some(c => distance(c) <= SPIDER_DIAMETER / 2)) continue;
    const angle = (q: Coord) => Math.atan2(q.y-p.y, q.x-p.x);
    // A detour outside the square can cross another wire. The centre
    // is inside the hull only if the corners surround it on all sides.
    const around = corners.map(angle).sort((u,v) => u-v);
    if (around.some((x,k) => (around[k+1] ?? around[0]+2*Math.PI) - x >= Math.PI)) continue;
    const rays = (line: Coord[], k: number, strand: number) => [-1,1].map(dir => {
      let index = dir < 0 ? k : k+1;
      while (distance(line[index]) < 1e-8) index += dir;
      return { angle: angle(line[index]), strand };
    });
    const order = [...rays(a,i,0), ...rays(b,j,1)].sort((u,v) => u.angle-v.angle);
    if (order.every((r,k) => r.strand !== order[(k+1)%4].strand &&
          (order[k+1]?.angle ?? order[0].angle+2*Math.PI) - r.angle > 1e-7)) return true;
  }
  return false;
}

// Where a drawn stroke first crosses a wire, if it does.
export function strokeCrossing(stroke: Coord[], wire: Coord[]): Coord | undefined {
  for (let i = 0; i + 1 < stroke.length; i++) {
    for (let j = 0; j + 1 < wire.length; j++) {
      const c = segmentCrossing(stroke[i], stroke[i + 1], wire[j], wire[j + 1]);
      if (c !== undefined) return c;
    }
  }
  return undefined;
}

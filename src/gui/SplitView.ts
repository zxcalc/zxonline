import { Coord, EdgeData } from "../lib/Data";
import Graph from "../lib/Graph";
import { Split, splitGraph } from "../lib/Rewrites";
import SceneCoords from "../lib/SceneCoords";
import { WireCurve, wireLanes } from "../lib/WireShape";

// A local drawing centred on the spider. Size the targets in pixels even
// when the rest of the exercise has been shrunk to fit a phone.
export const splitScene = new SceneCoords().setLeft(0).setUp(0).setZoom(-1);
const unit = splitScene.scale;
const dist = (a: Coord, b: Coord) => Math.hypot(a.x - b.x, a.y - b.y);

// Lean the end by the spider towards its partner. The two halves sit
// opposite each other about the origin. Move the controls on either side
// of the first bend together, keeping the curve smooth and its grip fixed.
export function swayWire(curve: WireCurve, atSource: boolean, radius: number, beat: number): WireCurve {
  if (curve.length < 10) return curve;
  const at = (i: number) => atSource ? i : curve.length - 1 - i;
  const body = curve[at(0)], bend = curve[at(3)];
  const reach = dist(body, bend);
  if (!reach) return curve;
  const nx = (body.y-bend.y)/reach, ny = (bend.x-body.x)/reach;
  const toward = -(nx*body.x + ny*body.y);
  // A wire pointing straight out can still rock gently from side to side.
  const wave = .26 - .74*Math.cos(beat);
  const arc = Math.min(radius*.24, reach*.22) * wave * (toward < 0 ? -1 : 1);
  const result = curve.slice();
  for (let i=1; i<=4; ++i) {
    const offset = i === 1 ? arc : arc*.7;
    result[at(i)] = curve[at(i)].shift(nx*offset,ny*offset);
  }
  return result;
}

export function splitView(g: Graph, s: Split, width: number, height: number) {
  const c = g.node(s.node)!.coord;
  const radius = Math.max(22, Math.min(38, width * 0.082, height * 0.106)) / unit;
  const gap = Math.max(radius * 1.35, Math.min(radius * 1.68, height / (2 * unit) - radius - 0.2));
  const a = new Coord(-gap * s.normal.x, -gap * s.normal.y);
  const b = new Coord(-a.x, -a.y);

  // Keep the surrounding diagram in its original directions, making space
  // for the pair and a ring of handles. The handles stay put as wires move.
  const reach = (extent: number, maximum: number) =>
    Math.min(maximum * radius, Math.max((extent / 2 - 57) / unit, extent * 0.31 / unit));
  const rx = reach(width, 5), ry = reach(height, 4);
  const angle = (p: Coord) => Math.atan2(p.y - c.y, p.x - c.x);
  const project = (p: Coord, neighbour = false) => {
    const d = dist(p, c), t = angle(p);
    const extra = 0.65 + (d - 1.8) * 0.5;
    const radial = (reach: number, extent: number) =>
      Math.max(reach + 0.54, Math.min(reach + extra, neighbour ? (extent / 2 - 19) / unit : Infinity));
    return new Coord(radial(rx, width) * Math.cos(t), radial(ry, height) * Math.sin(t));
  };
  const lanes = wireLanes(g);
  const handles = new Map<number, Coord>();
  const neighbours = new Set<number>();
  for (const e of g.incidentEdges(s.node)) {
    if (e.isSelfLoop) continue;
    neighbours.add(g.otherEnd(e, s.node));
    const out = e.source === s.node;
    const pin = out ? e.points[0] : e.points[e.points.length - 1];
    const end = pin ?? g.node(g.otherEnd(e, s.node))!.coord;
    const lane = (out ? 1 : -1) * (lanes.get(e.id) ?? 0);
    const p = project(end, true);
    const origin = (end.x - c.x) * s.normal.x + (end.y - c.y) * s.normal.y > 0 ? b : a;
    const direction = Math.atan2((p.y + origin.y * 0.4) / ry, (p.x + origin.x * 0.4) / rx)
      + lane * Math.min(0.65, 0.98 / Math.min(rx, ry));
    // Find the closest free spot, including for parallel and pinned wires.
    let best = -Infinity, handle = a;
    for (let k = 0; k < 72; k++) {
      const t = direction + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 36;
      const q = new Coord(rx * Math.cos(t), ry * Math.sin(t));
      const clearance = Math.min(44 / unit, dist(q, a) - radius + 0.4, dist(q, b) - radius + 0.4,
        ...Array.from(handles.values(), p => dist(p, q)));
      if (clearance > best) {
        best = clearance;
        handle = q;
      }
      if (clearance >= 44 / unit) break;
    }
    handles.set(e.id, handle);
  }

  // Only the preview passes through these handles. A wire switched to the
  // far half bends around its sibling instead of disappearing under it.
  const route = (e: EdgeData) => {
    const points = e.points.map(p => project(p));
    const h = handles.get(e.id);
    if (h) {
      const fresh = s.moving.includes(e.id);
      const half = fresh ? b : a;
      const n = s.normal;
      const x = h.x * n.x + h.y * n.y, y = h.y * n.x - h.x * n.y;
      const across = (fresh ? -x : x) / gap;
      const lift = Math.max(0, 1.8 * radius - Math.abs(y) * 0.65) * Math.max(0, Math.min(1, across));
      const side = y >= 0 ? lift : -lift;
      const via = new Coord((h.x + half.x) / 2 - n.y * side, (h.y + half.y) / 2 + n.x * side);
      if (e.source === (fresh ? g.freshNodeId : s.node)) points.unshift(via, h);
      else points.push(h, via);
    }
    return e.setPoints(points);
  };
  const graph = splitGraph(g, s, gap)
    .mapNodeData(n => n.setCoord(n.id === s.node ? a : n.id === g.freshNodeId ? b : project(n.coord, neighbours.has(n.id))))
    .mapEdgeData(route);
  return { graph, handles, radius, a, b };
}

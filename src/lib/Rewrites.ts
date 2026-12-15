// The rules a learner can use, and what each gesture means.
//
// Graph.ts holds the rewrites themselves as pure graph operations. This module
// sits between them and the editor: given a gesture (drop one node on another,
// double-click, cut across the diagram, circle some spiders) and the rules that
// are switched on, it says which rewrite that is, and how the change should be
// shown (what slides where, what poofs, what falls away).
//
// A lesson switches rules on and off by name. Each name covers a rule in both
// directions: "fusion" also allows splitting a spider, "hopf" also allows
// adding the two wires back, and so on.

import { Coord, EdgeData, NodeData, ZXNodeType } from "./Data";
import type { Jelly } from "../../website/spider-ink.js";
import { fusionTurns, popPose, spring, throughPose } from "../../website/spider-motion.js";
import Graph from "./Graph";
import { distToSegment, SPIDER_DIAMETER } from "./geometry";
import {
  splitSpan, carryBends, curveForEdge, fusionLanes, nearestSpan, WireCurve, segmentCrossing,
  strokeCrossing, wireCurve, wireLanes, wirePointAt, wirePolyline, wireTangents,
} from "./WireShape";

export type RuleName =
  | "yank"
  | "fusion"
  | "identity"
  | "hadamard"
  | "colour"
  | "hopf"
  | "copy"
  | "bialgebra"
  | "pi";

export const ALL_RULES: RuleName[] = [
  "yank",
  "fusion",
  "identity",
  "hadamard",
  "colour",
  "hopf",
  "copy",
  "bialgebra",
  "pi",
];

export type Rules = ReadonlySet<RuleName>;

interface BoxFlight {
  box: NodeData;
  path: WireCurve; // from the spider to the resting box or the one it meets
  cancel: boolean;
}

interface Passage {
  kind: "copy" | "bialgebra" | "pi";
  pair: [number, number];
  axis: Coord; // measured before dragging, even when released at exact overlap
  groups: [number[], number[]]; // one group per colour, in the order of the pair
  reverse: boolean;
}

// Nodes that disappear travel to their sinks. New nodes arrive from their sources.
export interface Motion {
  from: Graph;
  to: Graph;
  fusion?: { survivor: number; absorbed: number; approach?: Coord };
  split?: { survivor: number; absorbed: number };
  passage?: Passage;
  push?: { incoming: number; spider: number; flights: BoxFlight[]; joins: Map<number, { from: WireCurve; to: WireCurve }> };
  pop?: { square: Graph; dragged?: number; keep: [number, number]; curves: Map<number, { from: WireCurve; to: WireCurve }> };
  sinks: Map<number, Coord>;
  sources: Map<number, Coord>;
  poofs: Coord[]; // little clouds where something vanishes
  falling: number[]; // wires of `from` that are cut and drop away
  cutAt?: Coord;
  recolour: number[]; // nodes that change colour
  straighten: number[]; // whole wires that are pulled straight
  release?: { edge: number; from: WireCurve; to: WireCurve };
  growing: number[]; // new wires that run out from one spider to the other and then spread apart
  duration: number; // ms
}

export interface Move {
  rule: RuleName;
  graph: Graph;
  motion: Motion;
}

function motion(from: Graph, to: Graph, extra: Partial<Motion> = {}): Motion {
  const sinks = new Map<number, Coord>(extra.sinks ?? []);
  const sources = new Map<number, Coord>(extra.sources ?? []);
  // by default things shrink away, or grow, on the spot
  for (const n of from.nodes) if (!to.hasNode(n.id) && !sinks.has(n.id)) sinks.set(n.id, n.coord);
  for (const n of to.nodes) if (!from.hasNode(n.id) && !sources.has(n.id)) sources.set(n.id, n.coord);
  return {
    from,
    to,
    fusion: extra.fusion,
    split: extra.split,
    passage: extra.passage,
    push: extra.push,
    pop: extra.pop,
    sinks,
    sources,
    poofs: extra.poofs ?? [],
    falling: extra.falling ?? [],
    cutAt: extra.cutAt,
    recolour: extra.recolour ?? [],
    straighten: extra.straighten ?? [],
    release: extra.release,
    growing: extra.growing ?? [],
    duration: extra.duration ?? 420,
  };
}

// A new dot should never hide another dot or look joined to an unrelated
// wire. Keep the rule's placement when it fits. Otherwise search outwards
// from that spot, moving only the pieces the rewrite just introduced.
function makeRoom(from: Graph, to: Graph, split?: Motion["split"]): Graph {
  const ids = added(from, to);
  if (split) ids.unshift(split.survivor);
  if (!ids.length) return to;
  const radius = (n: NodeData) => n.type === ZXNodeType.Hadamard ? 0.21 : n.type === ZXNodeType.Boundary ? 0.1 : 0.32;
  const fixed = to.nodes.filter(n => !ids.includes(n.id));
  // Only the stationary wires are obstacles. New legs move with their
  // spiders, and mustn't push a square out of shape as it opens or closes.
  const lanes = wireLanes(to), tangents = wireTangents(to);
  const lines = to.edges.filter(e => !ids.includes(e.source) && !ids.includes(e.target))
    .map(e => wirePolyline(wireCurve(e, to.node(e.source)!, to.node(e.target)!, lanes.get(e.id), tangents), 7));
  for (const id of ids) {
    const node = to.node(id)!;
    // A pin is already a deliberate placement. Keep it exactly under the dot.
    if (!split && node.wireBend) continue;
    const r = radius(node);
    const origin = split && to.degree(id) === 1 ? from.node(split.survivor)!.coord : undefined;
    const clearance = origin ? 0.94 : r + 0.12;
    const clear = (at: Coord) =>
      fixed.every(n => Math.hypot(at.x - n.coord.x, at.y - n.coord.y) >= r + radius(n) + 0.16) &&
      lines.every(line => line.every((p, i) => !i || distToSegment(at, line[i - 1], p) >= clearance));
    let at = node.coord;
    if (!clear(at)) {
      // A new state can extend its own leg beyond a nearby crossing.
      const axis = origin ? Math.atan2(at.y - origin.y, at.x - origin.x) : 0;
      search: for (const sweep of origin ? [2, 8] : [8]) {
        for (let step = 1; step <= 12; step++) {
          for (let k = 0; k <= 2 * sweep; k++) {
            const a = axis + Math.ceil(k / 2) * (k % 2 ? 1 : -1) * Math.PI / 8;
            const p = at.shift(0.16 * step * Math.cos(a), 0.16 * step * Math.sin(a));
            if (clear(p)) {
              at = p;
              break search;
            }
          }
        }
      }
      to = to.updateNodeData(id, n => n.setCoord(at));
    }
    fixed.push(to.node(id)!);
  }
  return to;
}

function move(rule: RuleName, from: Graph, to: Graph, extra: Partial<Motion> = {}): Move | undefined {
  if (to === from || to.equals(from)) return undefined;
  // A pop needs the final positions earlier, to choose its animation anchors.
  if (rule !== "bialgebra") to = makeRoom(from, to, extra.split);
  return { rule, graph: to, motion: motion(from, to, extra) };
}

const mid = (a: Coord, b: Coord): Coord => new Coord((a.x + b.x) / 2, (a.y + b.y) / 2);

function centroid(g: Graph, ids: number[]): Coord {
  let x = 0;
  let y = 0;
  for (const id of ids) {
    x += g.node(id)!.coord.x;
    y += g.node(id)!.coord.y;
  }
  return new Coord(x / ids.length, y / ids.length);
}

function mapTo(ids: number[], c: Coord): Map<number, Coord> {
  return new Map(ids.map(id => [id, c] as [number, Coord]));
}

function added(from: Graph, to: Graph): number[] {
  return to.nodeIds.filter(id => !from.hasNode(id));
}

// What follows a rewrite without the learner doing anything:
//   two boxes that the rewrite has brought next to each other cancel (two that
//   the learner put on a wire on purpose are left alone);
//   and in lessons, the bend left by a removed identity settles by itself.
// These are the moves for that, in order, following on from move `m`.
export function tidyAfter(m: Move, rules: Rules, settle: boolean): Move[] {
  const out: Move[] = [];
  const start = m.motion.from;
  let g = m.graph;
  if (rules.has("hadamard") && m.rule !== "hadamard") {
    for (let again = true; again; ) {
      again = false;
      for (const e of g.edges) {
        const a = g.node(e.source);
        const b = g.node(e.target);
        if (a?.type !== ZXNodeType.Hadamard || b?.type !== ZXNodeType.Hadamard || a.id === b.id) continue;
        const wereNeighbours =
          start.hasNode(a.id) && start.hasNode(b.id) && start.edgesBetween(a.id, b.id).length > 0;
        if (wereNeighbours) continue;
        const cancel = cancelHadamardsMove(g, a.id, b.id);
        if (cancel === undefined) continue;
        out.push(cancel);
        g = cancel.graph;
        again = true;
        break;
      }
    }
  }
  // removeIdentity joins the two paths with the old spider's coordinate
  // between them. Release only that temporary bend, preserving any pins on
  // either side even if the new wire has a different ID.
  const removed = m.rule === "identity" ? m.motion.poofs[0] : undefined;
  if (removed && start.nodes.some(n => n.wireBend && n.coord === removed)) return out;
  if (settle && removed) {
    for (const e of g.edges) {
      const index = e.points.indexOf(removed);
      if (index < 0) continue;
      const rest = g.updateEdgeData(e.id, edge => edge.removePoint(index));
      out.push(releaseMove(g, { edge: e.id, index, rest }));
      break;
    }
  }
  return out;
}

// Decide once, on pointer down, what is being lifted off the page. The
// resting diagram still contains every pin except the one in our hand.
export interface WireGrab {
  edge: number;
  index: number;
  rest: Graph;
  guide?: EdgeData["guide"];
}

export function grabWire(g: Graph, edge: number, from: Coord, radius: number): WireGrab {
  const points = g.edge(edge)!.points;
  let pin = -1;
  points.forEach((p, i) => {
    const distance = Math.hypot(p.x - from.x, p.y - from.y);
    if (distance < radius) {
      pin = i;
      radius = distance;
    }
  });
  if (pin >= 0) return { edge, index: pin, rest: g.updateEdgeData(edge, e => e.removePoint(pin)), guide: g.edge(edge)!.guide };
  const index = points.length ? nearestSpan(curveForEdge(g, edge), from) : 0;
  return { edge, index, rest: g };
}

export function tugged({ edge, index, rest, guide }: WireGrab, at: Coord): Graph {
  return rest.updateEdgeData(edge, e => {
    const held = e.setPoints([...e.points.slice(0, index), at, ...e.points.slice(index)]);
    return guide ? held.setGuide(guide) : held;
  });
}

// Interpolate the visible curves, keeping every other pin fixed throughout.
// When the last pin leaves a parallel wire, its normal bow already has two spans.
export function releaseMove(held: Graph, { edge, index, rest }: WireGrab): Move {
  const from = curveForEdge(held, edge);
  const relaxed = curveForEdge(rest, edge);
  const to = from.length === relaxed.length ? relaxed : splitSpan(relaxed, index);
  return {
    rule: "yank",
    graph: rest,
    motion: motion(held, rest, { release: { edge, from, to }, duration: 240 }),
  };
}

// ---------- one function per rule and direction ----------

export function fuseMove(g: Graph, survivor: number, absorbed: number): Move | undefined {
  const s = g.node(survivor);
  if (s === undefined) return undefined;
  return move("fusion", g, g.fuseSpiderInto(survivor, absorbed), {
    fusion: { survivor, absorbed },
    sinks: mapTo([absorbed], s.coord),
    duration: 620,
  });
}

// Splitting a spider in two (spider fusion backwards). The learner decides how:
// which wires go to the new spider, and how many quarter turns of the phase.
// Whatever they choose, the two phases add up to the one there was.
export interface Split {
  node: number;
  moving: number[]; // wires that go to the new spider
  quarters: number; // phase of the new spider, in quarter turns
  normal: Coord; // unit vector from the old spider towards the new one
}

export function splitNewNode(g: Graph): number {
  return g.freshNodeId;
}

const SPLIT_GAP = 0.8;

// Choose an axis that keeps both spiders clear of the surrounding legs.
export function startSplit(g: Graph, node: number): Split {
  const c = g.node(node)!.coord;
  const legs = g.incidentEdges(node).filter(e => !e.isSelfLoop).map(e => {
    const pin = e.source === node ? e.points[0] : e.points[e.points.length - 1];
    const p = pin ?? g.node(g.otherEnd(e, node))!.coord;
    return { id: e.id, x: p.x - c.x, y: p.y - c.y };
  });
  let axis = new Coord(1, 0);
  const neighbours = g.nodes.filter(n => n.id !== node);
  let best = -Infinity;
  for (const angle of [0, -30, 30, -45, 45, -60, 60, 90]) {
    const x = Math.cos(angle * Math.PI / 180), y = Math.sin(angle * Math.PI / 180);
    const clearance = Math.min(0.8, ...neighbours.map(({ coord: p }) => Math.min(
      Math.hypot(p.x - c.x - x * SPLIT_GAP, p.y - c.y - y * SPLIT_GAP),
      Math.hypot(p.x - c.x + x * SPLIT_GAP, p.y - c.y + y * SPLIT_GAP)
    )));
    const room = Math.min(0.45, ...legs.map(p => Math.abs(x * p.y - y * p.x) / (Math.hypot(p.x, p.y) || 1)));
    const score = clearance + room - Math.abs(angle) / 900;
    if (score > best) {
      axis = new Coord(x, y);
      best = score;
    }
  }
  const moving = legs.filter(p => axis.x * p.x + axis.y * p.y > 0).map(p => p.id);
  return { node, normal: axis, moving, quarters: 0 };
}

// The diagram with the split made, the two halves `gap` either side of where the spider was.
export function splitGraph(g: Graph, s: Split, gap: number): Graph {
  const n = g.node(s.node);
  if (n === undefined) return g;
  const fresh = g.freshNodeId;
  const to = g.unfuseSpider(s.node, s.moving, n.coord.shift(s.normal.x * gap, s.normal.y * gap));
  if (to === g) return g;
  return to
    .updateNodeData(fresh, d => d.setPhase(s.quarters * 90))
    .updateNodeData(s.node, d =>
      d.addPhase([-s.quarters, 2]).setCoord(n.coord.shift(-s.normal.x * gap, -s.normal.y * gap))
    );
}

export function splitMove(g: Graph, s: Split, gap: number = SPLIT_GAP): Move | undefined {
  const n = g.node(s.node);
  if (n === undefined) return undefined;
  return move("fusion", g, splitGraph(g, s, gap), {
    split: { survivor: s.node, absorbed: g.freshNodeId }, duration: 560,
  });
}

export function unfuseMove(g: Graph, nodeId: number, edgeIds: number[], at: Coord): Move | undefined {
  const n = g.node(nodeId);
  if (n === undefined) return undefined;
  const to = g.unfuseSpider(nodeId, edgeIds, at);
  return move("fusion", g, to, { split: { survivor: nodeId, absorbed: g.freshNodeId }, duration: 560 });
}

export function removeIdentityMove(g: Graph, nodeId: number): Move | undefined {
  const n = g.node(nodeId);
  if (n === undefined) return undefined;
  return move("identity", g, g.removeIdentity(nodeId), { poofs: [n.coord], duration: 620 });
}

export function insertIdentityMove(g: Graph, edgeId: number, type: ZXNodeType, at: Coord): Move | undefined {
  return move("identity", g, g.insertIdentity(edgeId, type, at), { duration: 300 });
}

export function cancelHadamardsMove(g: Graph, h1: number, h2: number): Move | undefined {
  const a = g.node(h1);
  const b = g.node(h2);
  if (a === undefined || b === undefined) return undefined;
  const m = mid(a.coord, b.coord);
  return move("hadamard", g, g.cancelHadamards(h1, h2), {
    sinks: mapTo([h1, h2], m),
    poofs: [m],
    duration: 620,
  });
}

export function insertHadamardPairMove(g: Graph, edgeId: number, at: Coord): Move | undefined {
  const to = g.insertHadamardPair(edgeId, at);
  return move("hadamard", g, to, { sources: mapTo(added(g, to), at) });
}

export function colourChangeMove(g: Graph, nodeId: number): Move | undefined {
  const n = g.node(nodeId);
  if (n === undefined) return undefined;
  const to = g.colourChange(nodeId);
  const gone = g.nodeIds.filter(id => !to.hasNode(id));
  return move("colour", g, to, {
    sinks: mapTo(gone, n.coord),
    sources: mapTo(added(g, to), n.coord),
    recolour: [nodeId],
    duration: 520,
  });
}

// Follow each leg away from the spider, whichever way the wire was drawn.
function outgoing(g: Graph, edge: EdgeData, node: number): WireCurve {
  const path = curveForEdge(g, edge.id);
  return edge.source === node ? path : path.reverse();
}

function matchedCurves(from: WireCurve, to: WireCurve) {
  // Subdivide the last span to preserve any earlier pins.
  while (to.length < from.length) to = splitSpan(to, (to.length - 4) / 3);
  while (from.length < to.length) from = splitSpan(from, (from.length - 4) / 3);
  return { from, to };
}

// A push has exactly the same mathematical result as a double tap. Trace
// surviving copies on their new wires, and collisions on the old ones.
function pushBoxMove(g: Graph, incoming: number, spider: number): Move | undefined {
  const change = colourChangeMove(g, spider);
  if (!change || change.graph.hasNode(incoming)) return change;
  const { graph: to, motion } = change;
  const flights: BoxFlight[] = [];
  const joins = new Map<number, { from: WireCurve; to: WireCurve }>();
  for (const id of motion.sources.keys()) {
    const wire = to.edgesBetween(spider, id)[0];
    flights.push({ box: to.node(id)!, path: outgoing(to, wire, spider), cancel: false });
  }
  for (const id of motion.sinks.keys()) {
    if (id === incoming) continue;
    const wire = g.edgesBetween(spider, id)[0];
    const path = outgoing(g, wire, spider);
    flights.push({ box: g.node(id)!, path, cancel: true });
    // The joined wire retains one of its old edge IDs. Let it relax
    // through the collision site only after the two boxes disappear.
    const far = g.incidentEdges(id).find(e => e.id !== wire.id)!;
    const joined = to.edge(wire.id) ?? to.edge(far.id);
    if (joined && to.otherEnd(joined, spider) === g.otherEnd(far, id)) {
      const through = [...path, ...outgoing(g, far, id).slice(1)];
      joins.set(joined.id, matchedCurves(through, outgoing(to, joined, spider)));
    }
  }
  return { ...change, motion: { ...motion, push: { incoming, spider, flights, joins }, duration: 760 } };
}

export function hopfMove(g: Graph, a: number, b: number, cutAt?: Coord): Move | undefined {
  const pair = g.edgesBetween(a, b).slice(0, 2).map(e => e.id);
  return move("hopf", g, g.hopf(a, b), { falling: pair, cutAt, duration: 760 });
}

export function addHopfPairMove(g: Graph, a: number, b: number): Move | undefined {
  const to = g.addHopfPair(a, b);
  return move("hopf", g, to, { growing: to.edges.filter(e => !g.hasEdge(e.id)).map(e => e.id), duration: 700 });
}

// Identify each outgoing spider by colour rather than by its order in the
// graph. The reverse gesture gathers exactly these groups back to a pair.
function passage(kind: Passage["kind"], pair: Graph, a: number, b: number, fan: Graph, reverse = false): Passage {
  const first = pair.node(a)!, second = pair.node(b)!;
  const dx = second.coord.x - first.coord.x, dy = second.coord.y - first.coord.y;
  const len = Math.hypot(dx, dy);
  const axis = len ? new Coord(dx / len, dy / len) : new Coord(1, 0);
  const ids = added(pair, fan);
  if (kind === "pi") ids.push(b); // the receiving spider survives a half-turn push
  const across = (id: number) => {
    const p = fan.node(id)!.coord;
    return p.y * axis.x - p.x * axis.y;
  };
  ids.sort((s, t) => across(s) - across(t));
  const group = (type: ZXNodeType) => ids.filter(id => fan.node(id)!.type === type);
  return { kind, pair: [a, b], axis, groups: [group(first.type), group(second.type)], reverse };
}

export function copyMove(g: Graph, stateId: number): Move | undefined {
  if (!g.isBasisState(stateId)) return undefined;
  const spiderId = g.neighbours(stateId)[0];
  const spider = g.node(spiderId);
  if (spider === undefined) return undefined;
  const m = move("copy", g, g.copyState(stateId), { duration: 680 });
  if (m) m.motion.passage = passage("copy", g, stateId, spiderId, m.graph);
  return m;
}

export function uncopyMove(g: Graph, stateIds: number[]): Move | undefined {
  if (stateIds.length < 2 || !stateIds.every(id => g.hasNode(id))) return undefined;
  // gather them just beyond the middle of where their wires come from
  const far = centroid(g, stateIds.map(id => g.neighbours(id)[0] ?? id));
  const here = centroid(g, stateIds);
  const at = new Coord(here.x + (far.x - here.x) * 0.25, here.y + (far.y - here.y) * 0.25);
  const m = move("copy", g, g.uncopyStates(stateIds, at), { duration: 680 });
  if (m) {
    const [fork, state] = added(g, m.graph);
    m.motion.passage = passage("copy", m.graph, state, fork, g, true);
  }
  return m;
}

export function bialgebraMove(g: Graph, a: number, b: number): Move | undefined {
  const na = g.node(a);
  const nb = g.node(b);
  if (na === undefined || nb === undefined) return undefined;
  const to = makeRoom(g, g.bialgebra(a, b));
  return move("bialgebra", g, to, {
    passage: passage("bialgebra", g, a, b, to),
    duration: 770,
  });
}

export function bialgebraReverseMove(g: Graph, nodeIds: number[], dragged?: number): Move | undefined {
  const reduction = g.bialgebraReduction(nodeIds);
  if (!reduction) return undefined;
  const { sides, keep } = reduction;
  const to = makeRoom(g, reduction.graph);
  const result = to.nodes.filter(n => !g.hasNode(n.id));
  // Both gestures use the same original geometry. Only a plain four-cycle
  // pops. A crossed drawing and larger bialgebras gather by colour.
  if (!keep) {
    const [a, b] = result;
    return move("bialgebra", g, to, {
      passage: passage("bialgebra", to, a.id, b.id, g, true), duration: 730,
    });
  }
  const sinks = new Map<number, Coord>();
  for (const side of sides) {
    const target = result.find(n => n.type !== g.node(side[0])!.type)!;
    for (const id of side) sinks.set(id, target.coord);
  }

  // On a checkerboard the two upper corners stay put. Trace each lower
  // wire up its side and across the top, then relax it into its final
  // shape. The end of the wire stays on a spider throughout the pop.
  const curves = new Map<number, { from: WireCurve; to: WireCurve }>();
  const along = (a: number, b: number) => {
    const e = g.edgesBetween(a, b)[0];
    return outgoing(g, e, a);
  };
  const link = g.edgesBetween(keep[0], keep[1])[0];
  const join = to.edgesBetween(result[0].id, result[1].id)[0];
  const bridge = curveForEdge(to, join.id);
  if (!bridge[0].equals(sinks.get(link.source)!)) bridge.reverse();
  const match = (id: number, from: WireCurve, end: WireCurve) => {
    curves.set(id, matchedCurves(from, end));
  };
  match(link.id, curveForEdge(g, link.id), bridge);
  for (const [i, side] of sides.entries()) {
    const via = keep[1 - i], target = keep[i];
    for (const id of side) {
      const e = g.incidentEdges(id).find(e => !sinks.has(g.otherEnd(e, id)))!;
      const path = curveForEdge(g, e.id), end = curveForEdge(to, e.id);
      if (e.source === id) {
        path.reverse();
        end.reverse();
      }
      if (id !== target) path.push(...along(id, via).slice(1), ...along(via, target).slice(1));
      match(e.id, path, end);
    }
  }
  return move("bialgebra", g, to, { sinks, pop: { square: g, dragged, keep, curves }, duration: dragged === undefined ? 740 : 900 });
}

export function pushPiMove(g: Graph, piId: number, spiderId: number): Move | undefined {
  const spider = g.node(spiderId);
  if (spider === undefined) return undefined;
  const m = move("pi", g, g.pushPi(piId, spiderId), { duration: 680 });
  if (m) m.motion.passage = passage("pi", g, piId, spiderId, m.graph);
  return m;
}

export function yankMove(g: Graph, edgeId: number): Move | undefined {
  return move("yank", g, g.straightenEdge(edgeId), { straighten: [edgeId], duration: 380 });
}

// ---------- gestures ----------

const isH = (n: NodeData | undefined) => n?.type === ZXNodeType.Hadamard;
const isSpider = (n: NodeData | undefined) =>
  n !== undefined && (n.type === ZXNodeType.Z || n.type === ZXNodeType.X);

// ---------- one gesture for each kind of thing you can do ----------
//
//   push two things together    drag one onto its neighbour
//                               fusion, box cancelling, copy, pi push, square popping (making the square)
//   pop a square                drag one green corner onto the other, or red onto red
//   change a thing where it is  double-tap it
//                               a spider: colour change, identity removal
//                               a wire: put an identity or two boxes on it
//   push a box through          drag a box into a spider, or a spider into a box: colour change
//   cut                         draw a line
//                               across doubled wires: leg chop (as many as the line crosses)
//                               through a Z and an X spider: undo a leg chop
//   split                       shake a spider and distribute its wires
//   gather                      draw a loop around them
//                               square popping, copy backwards
//   tug a wire                  yanking
//
// Where a gesture could mean more
// than one allowed rule, every one of them is offered (`Choice`), and the
// learner picks; where it can only mean one, that one just happens.

export const RULE_LABELS: { [rule in RuleName]: string } = {
  yank: "Yanking",
  fusion: "Spider fusion",
  identity: "Identity",
  hadamard: "Box cancelling",
  colour: "Colour change",
  hopf: "Leg chop",
  copy: "Copy",
  bialgebra: "Square popping",
  pi: "Half-turn push",
};

export interface Choice {
  rule: RuleName;
  label: string;
  kind?: "Z" | "X" | "HH"; // a little picture, where the words alone would not tell two apart
  move: Move;
}

function choice(m: Move | undefined, kind?: "Z" | "X" | "HH"): Choice[] {
  return m === undefined ? [] : [{ rule: m.rule, label: RULE_LABELS[m.rule], kind, move: m }];
}

// Two same-colour corners identify a whole square by their shared neighbours.
// Each corner has one outside leg, so at most one candidate on each side
// can be extraneous. A genuinely ambiguous pair is left for the lasso.
function squareFromPair(g: Graph, a: number, b: number): number[] | undefined {
  const size = g.degree(a) - 1;
  if (size < 2 || g.degree(b) !== size + 1 || g.node(a)!.phase || g.node(b)!.phase) return;

  function sides(opposite: number[], count: number) {
    const first = opposite[0], colour = g.node(first)!.type;
    const common = g.neighbours(first).filter(id =>
      g.isSpider(id) && g.node(id)!.type !== colour && !g.node(id)!.phase &&
      opposite.every(other => g.edgesBetween(id, other).length === 1)
    );
    if (common.length === count) return [common];
    if (common.length === count + 1) return common.map(skip => common.filter(id => id !== skip));
    return [];
  }

  let match: number[] | undefined;
  for (const far of sides([a, b], size)) {
    const width = g.degree(far[0]) - 1;
    if (width < 2 || !far.every(id => g.degree(id) === width + 1)) continue;
    for (const near of sides(far, width)) {
      const square = [...near, ...far];
      if (!near.includes(a) || !near.includes(b) || !g.squareSides(square)) continue;
      if (match) return;
      match = square;
    }
  }
  return match;
}

// Direct neighbours act on one another. The only non-neighbour drop is
// a same-colour pair in a complete square, in any drawing orientation.
export function dropChoices(g: Graph, dragged: number, target: number, rules: Rules): Choice[] {
  if (dragged === target) return [];
  const d = g.node(dragged);
  const t = g.node(target);
  if (d === undefined || t === undefined) return [];
  const joined = g.edgesBetween(dragged, target).length > 0;
  if (isSpider(d) && isSpider(t) && d.type === t.type) {
    if (joined) return rules.has("fusion") ? choice(fuseMove(g, target, dragged)) : [];
    const square = rules.has("bialgebra") && squareFromPair(g, dragged, target);
    return square ? choice(bialgebraReverseMove(g, square, dragged)) : [];
  }
  if (!joined) return [];
  if (isH(d) && isH(t)) {
    return rules.has("hadamard") ? choice(cancelHadamardsMove(g, dragged, target)) : [];
  }
  // pushing a box into a spider, or a spider into a box, changes the spider's colour
  if (isH(d) && isSpider(t)) return rules.has("colour") ? choice(pushBoxMove(g, dragged, target)) : [];
  if (isSpider(d) && isH(t)) return rules.has("colour") ? choice(colourChangeMove(g, dragged)) : [];
  if (!isSpider(d) || !isSpider(t)) return [];

  const out: Choice[] = [];
  if (rules.has("copy")) {
    if (g.isBasisState(dragged)) out.push(...choice(copyMove(g, dragged)));
    else if (g.isBasisState(target)) out.push(...choice(copyMove(g, target)));
  }
  if (rules.has("pi")) {
    if (g.canPushPi(dragged, target)) out.push(...choice(pushPiMove(g, dragged, target)));
    else if (g.canPushPi(target, dragged)) out.push(...choice(pushPiMove(g, target, dragged)));
  }
  // square popping needs a proper spider on each side: with a bare leg it would be copy
  if (
    rules.has("bialgebra") &&
    g.canBialgebra(dragged, target) &&
    g.degree(dragged) >= 2 &&
    g.degree(target) >= 2
  ) {
    out.push(...choice(bialgebraMove(g, dragged, target)));
  }
  return out;
}

export function dropMove(g: Graph, dragged: number, target: number, rules: Rules): Move | undefined {
  return dropChoices(g, dragged, target, rules)[0]?.move;
}

// The nodes that `dragged` could usefully be dropped on.
export function dropTargets(g: Graph, dragged: number, rules: Rules): number[] {
  return g.nodeIds.filter(n => dropChoices(g, dragged, n, rules).length > 0);
}

// Double-tapping a spider changes it where it is: its colour, or, if it is an
// identity, away altogether.
export function tapChoices(g: Graph, nodeId: number, rules: Rules): Choice[] {
  const out: Choice[] = [];
  if (rules.has("colour") && g.isSpider(nodeId)) out.push(...choice(colourChangeMove(g, nodeId)));
  if (rules.has("identity")) out.push(...choice(removeIdentityMove(g, nodeId)));
  return out;
}

export function doubleClickMove(g: Graph, nodeId: number, rules: Rules): Move | undefined {
  return tapChoices(g, nodeId, rules)[0]?.move;
}

// Something that can be put on a wire by double-tapping it.
export type WireChoice = Choice;

export type CutResult = { kind: "move"; move: Move } | undefined;

// Double-tapping a wire: what can be put on it there.
export function wireChoices(g: Graph, edgeId: number, at: Coord, rules: Rules): Choice[] {
  const out: Choice[] = [];
  if (rules.has("identity")) {
    out.push(...choice(insertIdentityMove(g, edgeId, ZXNodeType.Z, at), "Z"));
    out.push(...choice(insertIdentityMove(g, edgeId, ZXNodeType.X, at), "X"));
  }
  if (rules.has("hadamard")) out.push(...choice(insertHadamardPairMove(g, edgeId, at), "HH"));
  return out;
}

function near(stroke: Coord[], c: Coord, radius: number): boolean {
  for (let i = 0; i + 1 < stroke.length; i++) {
    const a = stroke[i];
    const b = stroke[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    let t = l2 === 0 ? 0 : ((c.x - a.x) * dx + (c.y - a.y) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    if (Math.hypot(c.x - (a.x + t * dx), c.y - (a.y + t * dy)) <= radius) return true;
  }
  return false;
}

// A stroke drawn across the diagram.
//   through a Z and an X spider     two new wires between them
//   across two wires joining a Z and an X spider     Hopf: both wires go
export function cutMove(g: Graph, stroke: Coord[], rules: Rules): CutResult {
  if (stroke.length < 2) return undefined;
  const first = stroke[0];
  const last = stroke[stroke.length - 1];
  if (!rules.has("hopf") || Math.hypot(last.x - first.x, last.y - first.y) < 0.2) return undefined;
  const hit = g.nodes.filter(n => isSpider(n) && near(stroke, n.coord, 0.24));

  if (hit.length === 2 && hit[0].type !== hit[1].type) {
    const m = addHopfPairMove(g, hit[0].id, hit[1].id);
    return m ? { kind: "move", move: m } : undefined;
  }
  if (hit.length > 0) return undefined;

  // which wires does the stroke cross?
  const lanes = wireLanes(g);
  const tangents = wireTangents(g);
  const crossed: { edge: EdgeData; at: Coord }[] = [];
  for (const e of g.edges) {
    const poly = wirePolyline(wireCurve(e, g.node(e.source)!, g.node(e.target)!, lanes.get(e.id) ?? 0, tangents));
    const at = strokeCrossing(stroke, poly);
    if (at !== undefined) crossed.push({ edge: e, at });
  }
  if (crossed.length === 0) return undefined;

  // Leg chop: every pair of wires the line crosses between the same Z and X
  // spider is chopped, however many such pairs the line runs through.
  const groups = new Map<string, { edge: EdgeData; at: Coord }[]>();
  for (const c of crossed) {
    const { source, target } = c.edge;
    const key = source < target ? `${source}:${target}` : `${target}:${source}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(c);
  }
  const chopped: { edge: EdgeData; at: Coord }[] = [];
  for (const group of groups.values()) {
    const { source, target } = group[0].edge;
    if (group.length < 2 || g.hopf(source, target) === g) continue;
    chopped.push(...group.slice(0, group.length - (group.length % 2)));
  }
  if (chopped.length > 0) {
    const m = move("hopf", g, g.removeEdges(chopped.map(c => c.edge.id)), {
      falling: chopped.map(c => c.edge.id),
      cutAt: new Coord(
        chopped.reduce((sum, c) => sum + c.at.x, 0) / chopped.length,
        chopped.reduce((sum, c) => sum + c.at.y, 0) / chopped.length
      ),
      duration: 760,
    });
    if (m) return { kind: "move", move: m };
  }

  // a line across a single wire does nothing
  return undefined;
}

// A loop drawn around some nodes gathers them into one.
//   a square of Z and X spiders       pop it (bialgebra, right to left)
//   several identical basis states    gather them into one (copy, right to left)
export function lassoChoices(g: Graph, nodeIds: number[], rules: Rules): Choice[] {
  const ids = nodeIds.filter(id => g.node(id)?.type !== ZXNodeType.Boundary);
  if (ids.length === 0) return [];
  const out: Choice[] = [];
  if (rules.has("bialgebra")) out.push(...choice(bialgebraReverseMove(g, ids)));
  if (rules.has("copy")) out.push(...choice(uncopyMove(g, ids)));
  if (out.length > 0 || !rules.has("bialgebra") || ids.length > 9) return out;

  // A loop drawn a little too wide: if just one square lies inside it, that is
  // the one that was meant. (Two or more, and there is no telling which.)
  const squares: number[][] = [];
  const pick = (from: number, chosen: number[]) => {
    if (chosen.length >= 3 && g.squareSides(chosen) !== undefined) squares.push(chosen);
    for (let i = from; i < ids.length; i++) pick(i + 1, [...chosen, ids[i]]);
  };
  pick(0, []);
  // a square inside a bigger square is the same square
  const biggest = squares.filter(a => !squares.some(b => b.length > a.length && a.every(id => b.includes(id))));
  if (biggest.length === 1) out.push(...choice(bialgebraReverseMove(g, biggest[0])));
  return out;
}

export function lassoMove(g: Graph, nodeIds: number[], rules: Rules): Move | undefined {
  return lassoChoices(g, nodeIds, rules)[0]?.move;
}

// Is the stroke a closed loop (a lasso) and not a cut? A loop drawn by hand
// rarely ends exactly where it began: it counts if its ends come near each
// other, or if it crosses over itself.
export function isLoop(stroke: Coord[]): boolean {
  if (stroke.length < 8) return false;
  let length = 0;
  for (let i = 0; i + 1 < stroke.length; i++) {
    length += Math.hypot(stroke[i + 1].x - stroke[i].x, stroke[i + 1].y - stroke[i].y);
  }
  if (length < 1.5) return false;
  const a = stroke[0];
  const b = stroke[stroke.length - 1];
  if (Math.hypot(b.x - a.x, b.y - a.y) < Math.max(0.7, length * 0.3)) return true;
  // thinned out, so that the check stays quick however many points there are
  const step = Math.max(1, Math.floor(stroke.length / 60));
  const pts = stroke.filter((_, i) => i % step === 0);
  for (let i = 0; i + 1 < pts.length; i++) {
    for (let j = i + 2; j + 1 < pts.length; j++) {
      if (segmentCrossing(pts[i], pts[i + 1], pts[j], pts[j + 1]) !== undefined) return true;
    }
  }
  return false;
}

export function insideLoop(stroke: Coord[], c: Coord): boolean {
  let inside = false;
  for (let i = 0, j = stroke.length - 1; i < stroke.length; j = i++) {
    const a = stroke[i];
    const b = stroke[j];
    if (a.y > c.y !== b.y > c.y && c.x < ((b.x - a.x) * (c.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

// ---------- showing a move ----------

export interface NodeLook {
  scale: number;
  jelly?: Jelly;
  phaseOpacity?: number;
  // During fusion the old phases disappear before their sum is shown.
  turns?: number;
  // while a spider changes colour: the other colour, drawn on top at this opacity
  other?: ZXNodeType;
  otherOpacity?: number;
}

export interface Frame {
  graph: Graph;
  front?: number;
  bridges?: [number, number][];
  boxes?: { data: NodeData; angle: number; scale: number }[];
  curves?: Map<number, WireCurve>;
  fusion?: Motion["fusion"];
  lanes?: Map<number, number>;
  releasedWire?: { edge: number; curve: WireCurve };
  // new wires part-grown: how far along they have run (0 to 1), and how far they have spread apart (0 to 1)
  edgeGrow: Map<number, { length: number; spread: number }>;
  nodes: Map<number, NodeLook>;
  edgeOpacity: Map<number, number>;
  poofs: { at: Coord; t: number }[];
  falling: { edge: EdgeData; source: NodeData; target: NodeData; lane: number; t: number }[];
}

const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (10 - 15 * t + 6 * t * t));
const lerp = (a: Coord, b: Coord, u: number): Coord =>
  new Coord(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u);

// Both dots and their legs stay present until they describe the final drawing.
// The neck fills, the two bodies pool together, then the ink settles to one dot.
function fusionFrame(m: Motion, t: number): Frame {
  const { survivor, absorbed } = m.fusion!;
  const result = m.to.node(survivor)!;
  const anchor = result.coord;
  // The bodies can merge under the pointer. Leave the receiving wedge at
  // its original angle until release, even when the centres coincide.
  const a = m.from.node(survivor)!.coord, b = m.from.node(absorbed)!.coord;
  const overlap = ease(1 - Math.hypot(a.x - b.x, a.y - b.y) / SPIDER_DIAMETER);
  // On a split, grow the second lobe while the centres are still together.
  // Otherwise a leg can appear to run out to an invisible spider.
  const opening = 1 - t;
  const ink = m.split ? 1 - ease((opening - .04) / .46) : t + (1 - t) * .8 * overlap;
  const join = m.split ? 1 - spring((opening - .14) / .86) : ease((t - .04) / .65);
  const swell = ease(ink / 0.48) - ease((ink - 0.48) / 0.52);
  const oldInk = 1 - ease((ink - 0.02) / 0.25);
  const original = m.from.node(survivor)!.turns;
  const sum = result.turns;
  const incoming = m.from.node(absorbed)!.turns;
  const start = .24 * (1 - overlap);
  const turns = m.split
    ? (ink >= .78 ? sum : (original + incoming * ease((ink - .4) / .38)) % 1)
    : fusionTurns(original, incoming, sum, (t - start) / (.96 - start));
  const approach = m.fusion!.approach ?? b;
  const angle = Math.atan2(a.y - approach.y, approach.x - a.x);
  const distance = (1 - join) * Math.hypot(a.x - b.x, a.y - b.y) / SPIDER_DIAMETER;
  // At first contact the preview is exactly the two undistorted dots.
  // Ease into the bridge on the way in and unwind it on a cancelled drop.
  const neck = (m.split ? ease((1.5 - distance) / .65) : ease((1 - distance) / .42)) * ease(distance / .65);
  const recoil = m.split
    ? .65 * Math.sin((opening - .31) * Math.PI * 4.5) * ease((opening - .32) / .25) * ease(t / .31)
    : Math.sin(t * Math.PI * 3.5) * (1 - t) ** 2 * overlap;
  const stretch = 1 + .10 * neck - .14 * swell - .19 * recoil;
  const nodes = new Map<number, NodeLook>();
  nodes.set(survivor, {
    scale: 1 + 0.16 * swell,
    jelly: { angle, stretch, tip: .28 * neck },
    turns,
    phaseOpacity: 1,
  });
  nodes.set(absorbed, {
    scale: (1 + 0.05 * swell) * (1 - ease((ink - 0.35) / 0.4)),
    jelly: { angle: angle + Math.PI, stretch, tip: .28 * neck },
    phaseOpacity: oldInk,
  });

  let graph = m.from;
  for (const id of [survivor, absorbed]) {
    graph = graph.updateNodeData(id, n => n.setCoord(lerp(n.coord, anchor, join)));
  }
  const edgeOpacity = new Map<number, number>();
  for (const e of m.from.edges) {
    const end = m.to.edge(e.id);
    if (!end) edgeOpacity.set(e.id, 1 - ease(ink / 0.34));
    // Dragging a node carried its pins along. Bring them home with the node.
    if (!e.points.length || e === end) continue;
    graph = graph.updateEdgeData(e.id, d => d.setPoints(e.points.map((p, i) => lerp(p, end?.points[i] ?? anchor, join))));
  }
  return {
    graph, nodes, edgeOpacity,
    fusion: m.fusion, front: survivor,
    lanes: fusionLanes(m.from, m.fusion!, overlap + (1 - overlap) * ease(t / 0.94)),
    edgeGrow: new Map(), poofs: [], falling: [],
  };
}

// Keep the actual outside edges attached to the moving centres. At contact
// every new interior wire has zero length, then opens with its endpoints.
function passageFrame(m: Motion, t: number): Frame {
  const { kind, pair: [a, b], axis, groups, reverse } = m.passage!;
  const pair = reverse ? m.to : m.from;
  const fan = reverse ? m.from : m.to;
  const xy = (p: Coord): [number, number] => [p.x, p.y];
  const pose = throughPose(xy(pair.node(a)!.coord), xy(pair.node(b)!.coord), xy(axis),
    SPIDER_DIAMETER / 2, kind, t, reverse);
  const nodes = new Map<number, NodeLook>();
  const bridges: [number, number][] = [];
  const centres = new Map<number, Coord>();
  const sides = pose.crossed ? groups : [[a], [b]];
  for (const [side, ids] of sides.entries()) {
    for (const [i, id] of ids.entries()) {
      const end = pose.crossed ? xy(fan.node(id)!.coord) : undefined;
      const { at, scale, jelly } = pose.body(side, end);
      centres.set(id, new Coord(...at));
      nodes.set(id, { scale, jelly: { ...jelly, angle: -jelly.angle } });
      if (i > 0) bridges.push([ids[i - 1], id]);
    }
  }
  const base = pose.crossed ? fan : pair;
  let graph = base.mapNodeData(n => centres.has(n.id) ? n.setCoord(centres.get(n.id)!) : n);
  // A drag may have carried pins away from their original positions. Ease
  // them back, and draw a pinned connector into the meeting point too.
  const relax = ease(t);
  for (const edge of graph.edges) {
    if (!edge.points.length) continue;
    const before = m.from.edge(edge.id), after = m.to.edge(edge.id);
    if (before && after && before.points.length === after.points.length) {
      if (before.points !== after.points)
        graph = graph.updateEdgeData(edge.id, e => e.setPoints(before.points.map((p, i) => lerp(p, after.points[i], relax))));
    } else if (centres.has(edge.source) && centres.has(edge.target)) {
      const fraction = pose.crossed ? 1 - Math.min(1, pose.spread) : pose.closing;
      graph = graph.updateEdgeData(edge.id, e => e.setPoints(e.points.map(p => lerp(p, new Coord(...pose.junction), fraction))));
    }
  }
  // As the two rows open, bow the outside strands and keep the crossing
  // strands straight. These bends relax fully without leaving any pins.
  let lanes: Map<number, number> | undefined;
  if (kind === "bialgebra" && pose.crossed && groups.every(ids => ids.length === 2)) {
    lanes = wireLanes(graph);
    const bow = .22 * Math.sin(Math.PI * Math.min(1, pose.spread));
    for (const [i, id] of groups[0].entries()) {
      const [e] = graph.edgesBetween(id, groups[1][i]);
      if (lanes.has(e.id)) lanes.set(e.id, (e.source === id ? -1 : 1) * (i ? bow : -bow));
    }
  }
  return {
    graph, nodes, bridges, lanes, front: pose.crossed ? groups[0][0] : a,
    edgeOpacity: new Map(), edgeGrow: new Map(), poofs: [], falling: [],
  };
}

function squareFrame(m: Motion, t: number): Frame {
  const { square, dragged, keep, curves } = m.pop!;
  // The corner is under the pointer at release. Let its legs pull it back
  // into the outline before the bottom edge pops, with no cut or detached
  // wires. A loop starts with the square already in place.
  const pose = popPose(t, dragged !== undefined && m.from !== square);
  if (dragged !== undefined && pose.home < 1) {
    const held = m.from.node(dragged)!.coord, home = square.node(dragged)!.coord;
    const at = lerp(held, home, pose.home);
    const graph = t === 0 ? m.from : carryBends(square, square.updateNodeData(dragged, n => n.setCoord(at)));
    const jelly = { angle: Math.atan2(home.y-held.y, held.x-home.x), stretch: pose.stretch, tip: pose.tip };
    return {
      graph, nodes: new Map([[dragged, { scale: 1, jelly }]]), front: dragged,
      edgeOpacity: new Map(), edgeGrow: new Map(), poofs: [], falling: [],
    };
  }
  const { vanish, route, soften } = pose;
  const nodes = new Map<number, NodeLook>(), paths = new Map<number, WireCurve>();
  const edgeOpacity = new Map<number, number>();
  const poofs = [];
  let graph = square;
  for (const id of m.sinks.keys()) {
    const n = square.node(id)!;
    if (keep.includes(id)) {
      const other = n.type === ZXNodeType.Z ? ZXNodeType.X : ZXNodeType.Z;
      nodes.set(id, { scale: 1, other, otherOpacity: pose.flip });
      const end = m.sinks.get(id)!;
      if (!n.coord.equals(end)) graph = graph.updateNodeData(id, d => d.setCoord(lerp(n.coord, end, route)));
    } else {
      nodes.set(id, { scale: 1 - vanish });
      poofs.push({ at: n.coord, t: pose.puff });
    }
  }
  for (const e of square.edges) {
    const path = curves.get(e.id);
    if (!path) {
      if (!m.to.hasEdge(e.id)) edgeOpacity.set(e.id, 1 - vanish);
      continue;
    }
    const curve = path.from.map((p, i) => lerp(p, path.to[i], route));
    // Once the corner dots disappear, let the two spans through each
    // former corner share a tangent. Pins and endpoints stay put.
    for (let i = 3; i < curve.length - 1; i += 3) {
      const centre = mid(curve[i - 1], curve[i + 1]);
      const dx = (curve[i].x - centre.x) * soften, dy = (curve[i].y - centre.y) * soften;
      curve[i - 1] = curve[i - 1].shift(dx, dy);
      curve[i + 1] = curve[i + 1].shift(dx, dy);
    }
    paths.set(e.id, curve);
  }
  return { graph, curves: paths, nodes, edgeOpacity, edgeGrow: new Map(), poofs, falling: [] };
}

function pushFrame(m: Motion, t: number): Frame {
  const { incoming, spider, flights, joins } = m.push!;
  const nodes = new Map<number, NodeLook>();
  const centre = m.to.node(spider)!;
  const contact = ease(t / 0.18);
  const pulse = 1 + 0.15 * (contact - ease((t - 0.18) / 0.22));
  const frame: Frame = { graph: m.to, nodes, edgeOpacity: new Map(), edgeGrow: new Map(), poofs: [], falling: [] };
  if (contact < 1) {
    frame.front = incoming;
    nodes.set(incoming, { scale: 1 - contact });
    nodes.set(spider, { scale: pulse, other: centre.type, otherOpacity: contact });
    frame.graph = m.from.updateNodeData(incoming, n => n.setCoord(lerp(n.coord, centre.coord, contact)));
    return frame;
  }

  nodes.set(spider, { scale: pulse });
  const u = Math.min(1, (t - 0.18) / 0.48);
  const travel = 1 - (1 - u) ** 2;
  const vanish = ease((t - 0.61) / 0.12);
  frame.boxes = [];
  frame.curves = new Map();
  for (const { box, path, cancel } of flights) {
    if (cancel) {
      if (t > 0.61) frame.poofs.push({ at: box.coord, t: (t - 0.61) / 0.39 });
      if (vanish === 1) continue;
      const p = path[path.length - 2];
      frame.boxes.push({ data: box, angle: Math.atan2(box.coord.y - p.y, box.coord.x - p.x), scale: 1 - vanish });
    } else {
      if (u === 1) continue;
      nodes.set(box.id, { scale: 0 });
    }
    const at = wirePointAt(path, travel);
    const a = wirePointAt(path, travel - 0.01), b = wirePointAt(path, travel + 0.01);
    const scale = ease(u / 0.24) * (cancel ? 1 - vanish : 1);
    frame.boxes.push({ data: box.setCoord(at), angle: Math.atan2(b.y - a.y, b.x - a.x), scale });
  }
  const relax = ease((t - 0.66) / 0.33);
  for (const [id, path] of joins) {
    frame.curves.set(id, path.from.map((p, i) => lerp(p, path.to[i], relax)));
  }
  return frame;
}

// The picture a fraction t of the way through a move.
export function frameAt(m: Motion, t: number): Frame {
  if (t >= 1) {
    // the end is exactly the result, with nothing left over
    return { graph: m.to, nodes: new Map(), edgeOpacity: new Map(), edgeGrow: new Map(), poofs: [], falling: [] };
  }
  if (m.pop) return squareFrame(m, t);
  if (m.passage) return passageFrame(m, t);
  if (m.push) return pushFrame(m, t);
  if (m.split) {
    // Run the same ink and phase motion backwards. Separate parallel
    // wires from their common bundle back into their own final lanes.
    const frame = fusionFrame({ ...m, from: m.to, to: m.from, fusion: m.split }, 1 - t);
    const lanes = wireLanes(m.to);
    for (const [id, end] of lanes) {
      const start = frame.lanes!.get(id) ?? end;
      lanes.set(id, start + (end - start) * ease(t));
    }
    return { ...frame, lanes };
  }
  if (m.fusion) return fusionFrame(m, t);
  if (m.release) {
    const { edge, from, to } = m.release;
    const u = ease(t);
    const releasedWire = { edge, curve: from.map((p, i) => lerp(p, to[i], u)) };
    return { graph: m.to, releasedWire, nodes: new Map(), edgeOpacity: new Map(), edgeGrow: new Map(), poofs: [], falling: [] };
  }
  const edgeGrow = new Map<number, { length: number; spread: number }>();
  // first the wires run across together as one, then they part
  for (const id of m.growing) {
    edgeGrow.set(id, { length: ease(Math.min(1, t / 0.5)), spread: ease(Math.max(0, (t - 0.4) / 0.6)) });
  }
  const nodes = new Map<number, NodeLook>();
  const edgeOpacity = new Map<number, number>();
  const moving = Array.from(m.sinks.entries()).some(([id, c]) => !m.from.node(id)!.coord.equals(c));
  const hasOut = m.sinks.size > 0 || m.straighten.length > 0;
  const hasIn = m.sources.size > 0;
  // things leave, then things arrive
  const split = hasOut && hasIn ? 0.45 : hasOut ? 1 : 0;

  let graph: Graph;
  if (t < split) {
    const u = ease(t / split);
    graph = m.from.mapNodeData(d => {
      const sink = m.sinks.get(d.id);
      if (sink === undefined) return d;
      const still = d.coord.equals(sink);
      nodes.set(d.id, { scale: still ? 1 - u : 1 - 0.35 * u });
      return still ? d : d.setCoord(lerp(d.coord, sink, u));
    });
    // a wire comes to rest along the shape it would have with nothing holding it
    const restLanes = m.straighten.length > 0 ? wireLanes(m.to) : undefined;
    const restTangents = m.straighten.length > 0 ? wireTangents(m.to) : undefined;
    for (const id of m.straighten) {
      const e = m.from.edge(id);
      if (e === undefined) continue;
      const rest = wireCurve(
        e.setPoints([]),
        m.from.node(e.source)!,
        m.from.node(e.target)!,
        restLanes?.get(id) ?? 0,
        restTangents
      );
      const n = e.points.length;
      graph = graph.updateEdgeData(id, d =>
        d.setPoints(e.points.map((p, i) => lerp(p, wirePointAt(rest, (i + 1) / (n + 1)), u)))
      );
    }
    // a poof hides the node at once
    if (m.poofs.length > 0 && !moving) {
      for (const id of m.sinks.keys()) nodes.set(id, { scale: Math.max(0, 1 - t / 0.12) });
    }
  } else {
    const u = split >= 1 ? 1 : ease((t - split) / (1 - split));
    graph = m.to.mapNodeData(d => {
      const source = m.sources.get(d.id);
      if (source === undefined) return d;
      const still = d.coord.equals(source);
      nodes.set(d.id, { scale: still ? u : 0.35 + 0.65 * u });
      return still ? d : d.setCoord(lerp(source, d.coord, u));
    });
    for (const e of m.to.edges) {
      if (edgeGrow.has(e.id)) continue;
      if (!m.from.hasEdge(e.id) && !m.sources.has(e.source) && !m.sources.has(e.target)) {
        edgeOpacity.set(e.id, u);
      }
    }
  }

  for (const id of m.recolour) {
    const before = m.from.node(id);
    const after = m.to.node(id);
    const shown = graph.node(id);
    if (before === undefined || after === undefined || shown === undefined) continue;
    const mix = ease(t);
    const look = nodes.get(id) ?? { scale: 1 };
    if (shown.type === before.type) nodes.set(id, { ...look, other: after.type, otherOpacity: mix });
    else nodes.set(id, { ...look, other: before.type, otherOpacity: 1 - mix });
  }

  const lanes = m.falling.length > 0 ? wireLanes(m.from) : new Map<number, number>();
  const falling = m.falling
    .map(id => m.from.edge(id))
    .filter((e): e is EdgeData => e !== undefined)
    .map(e => ({
      edge: e,
      source: m.from.node(e.source)!,
      target: m.from.node(e.target)!,
      lane: lanes.get(e.id) ?? 0,
      t,
    }));

  return {
    graph,
    nodes,
    edgeGrow,
    edgeOpacity,
    poofs: m.poofs.map(at => ({ at, t })),
    falling,
  };
}

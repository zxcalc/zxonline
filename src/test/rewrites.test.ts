// Every rewrite must leave the meaning of the diagram unchanged.
//
// These tests work out the linear map a small diagram stands for, by summing
// over a bit on every wire, and check that each rule gives the same map before
// and after, up to a scalar factor. They also check the exercises in the course.

import { assert } from "chai";
import { readFileSync } from "node:fs";
import { Coord, EdgeData, NodeData, ZXNodeType } from "../lib/Data";
import Graph from "../lib/Graph";
import { graphsMatch, isSpecSolved, lessonFromJSON, lessonHint, LessonJSON } from "../lib/Lessons";
import * as R from "../lib/Rewrites";
import { parseTurns, turnsLabel } from "../lib/Turns";
import { drawWire, penBends, placeStamp } from "../lib/Playground";
import { carryBends, curveForEdge, drawingBounds, fusionLanes, nearestOnWire, wireCurve, wireLanes, wirePointAt } from "../lib/WireShape";
import { splitScene, splitView, swayWire } from "../gui/SplitView";
import { createShakeDetector } from "../lib/shakeDetector";
import SceneCoords from "../lib/SceneCoords";

describe("Fitting a changing board", () => {
  it("keeps an off-centre diagram centred and hit testing exact at fractional zoom", () => {
    const centre = new Coord(-2.45, 1.15), point = new Coord(.7, -1.6);
    for (const scale of [32, 48.36, 63.92, 68.71]) {
      const view = SceneCoords.fitted(1078, 407, centre, scale);
      const p = view.coordToScreen(centre);
      assert.closeTo(p.x, 539, 1e-8);
      assert.closeTo(p.y, 203.5, 1e-8);
      assert.closeTo(view.screenWidth, 1078, 1e-8);
      assert.closeTo(view.screenHeight, 407, 1e-8);
      const hit = view.coordFromScreen(view.coordToScreen(point));
      assert.closeTo(hit.x, point.x, 1e-8);
      assert.closeTo(hit.y, point.y, 1e-8);
    }
  });
});

describe("Shaking a spider", () => {
  function detects(points: number[][], contact = Infinity) {
    const gesture = createShakeDetector();
    return points.some(([x,y,t],i) => gesture.sample(x, y, t ?? i*35, x >= contact ? "drop" : "spider"));
  }

  it("recognises a short shake on any axis, even if one swing brushes another spider", () => {
    for (const angle of [0, .4, Math.PI/2, 2.6, -1.2]) {
      for (const steps of [1, 4, 16]) {
        const path = Array.from({length:3*steps+1},(_,i) => {
          const d = 11*(1-Math.abs((i % (2*steps))/steps-1));
          return [d*Math.cos(angle), d*Math.sin(angle), 190*i/steps];
        });
        assert.isTrue(detects(path));
      }
    }
    assert.isTrue(detects([[0,0],[20,1],[-15,-2],[19,2]],16));
    assert.isTrue(detects([[0,0],[12,13],[-10,-9],[11,12]],10));
  });

  it("favours steering over splitting during corrections on the way to and over a target", () => {
    for (const path of [
      [[0,0],[115,1],[95,0],[145,1]],
      [[0,0],[28,0],[15,0],[27,0],[54,0]],
      [[0,0],[82,12],[59,27],[84,34]],
      [[0,0],[54,0],[34,1],[55,0],[35,2],[54,0]],
      [[0,0],[15,22],[38,25],[22,27],[37,23]],
    ]) assert.isFalse(detects(path,25));
    // Same short oscillation, with and without an offer to drop.
    const correction = [[0,0],[22,0],[1,0],[21,0]];
    assert.isTrue(detects(correction));
    assert.isFalse(detects(correction,19));
  });

  it("lets a student pause and shake in a new place", () => {
    assert.isTrue(detects([[0,0,0],[120,0,80],[139,0,580],[105,0,690],[123,0,850]],110));
  });
});

describe("Wiggling a wire", () => {
  it("picks up two small reversals, including slow, finely sampled diagonal strokes", () => {
    for (const steps of [1, 3, 12]) {
      const detector = createShakeDetector();
      assert.isFalse(detector.sample(0, 0, 0));
      let detected = 0;
      for (let i = 1; i <= 3 * steps; i++) {
        const px = 12 * (1 - Math.abs(i % (2 * steps) / steps - 1));
        if (detector.sample(px, -px, i * 195 / steps)) detected++;
      }
      assert.equal(detected, 1);
    }
  });

  it("ignores a single tug, fingertip jitter, a pause, and a circle", () => {
    for (const path of [
      [[0, 0], [30, 0], [3, 0], [6, 1], [0, 2], [5, 0]],
      [[0, 0], [30, 0], [0, 0], [30, 0, 800]],
      Array.from({ length: 33 }, (_, i) => [32 * Math.cos(i * Math.PI / 16), 32 * Math.sin(i * Math.PI / 16)]),
    ]) {
      const detector = createShakeDetector();
      path.forEach(([x, y, t], i) => assert.isFalse(detector.sample(x, y, t ?? i * 20)));
    }
  });
});

type C = [number, number];
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];

// The tensor of a diagram: one complex number for each setting of the boundary wires.
function meaning(g: Graph): C[] {
  const edges = g.edges;
  const boundaries = g.nodes.filter(n => n.type === ZXNodeType.Boundary).map(n => n.id).sort((a, b) => a - b);
  const out: C[] = Array.from({ length: 1 << boundaries.length }, () => [0, 0] as C);
  assert.isAtMost(edges.length, 20, "diagram too large to evaluate");
  for (let bits = 0; bits < 1 << edges.length; bits++) {
    let amp: C = [1, 0];
    let index = 0;
    let dead = false;
    for (const n of g.nodes) {
      const mine: number[] = [];
      edges.forEach((e, i) => {
        if (e.source === n.id) mine.push((bits >> i) & 1);
        if (e.target === n.id) mine.push((bits >> i) & 1);
      });
      const phase = n.phase ? (Math.PI * n.phase[0]) / n.phase[1] : 0;
      if (n.type === ZXNodeType.Boundary) {
        if (mine.length !== 1) throw new Error("a boundary needs exactly one wire");
        index |= mine[0] << boundaries.indexOf(n.id);
      } else if (n.type === ZXNodeType.Z) {
        if (mine.every(b => b === 0)) continue;
        if (mine.every(b => b === 1)) amp = mul(amp, [Math.cos(phase), Math.sin(phase)]);
        else { dead = true; break; }
      } else if (n.type === ZXNodeType.X) {
        const sign = mine.reduce((s, b) => s + b, 0) % 2 === 0 ? 1 : -1;
        const k = Math.pow(2, -mine.length / 2);
        amp = mul(amp, [k * (1 + sign * Math.cos(phase)), k * sign * Math.sin(phase)]);
      } else {
        if (mine.length !== 2) throw new Error("a Hadamard needs exactly two wires");
        amp = mul(amp, [(mine[0] & mine[1] ? -1 : 1) / Math.SQRT2, 0]);
      }
    }
    if (dead) continue;
    out[index] = [out[index][0] + amp[0], out[index][1] + amp[1]];
  }
  return out;
}

// Equal up to a non-zero scalar?
function sameMeaning(a: Graph, b: Graph): boolean {
  const u = meaning(a);
  const v = meaning(b);
  if (u.length !== v.length) return false;
  let uu = 0, vv = 0;
  let uv: C = [0, 0];
  for (let i = 0; i < u.length; i++) {
    uu += u[i][0] ** 2 + u[i][1] ** 2;
    vv += v[i][0] ** 2 + v[i][1] ** 2;
    const p = mul([u[i][0], -u[i][1]], v[i]);
    uv = [uv[0] + p[0], uv[1] + p[1]];
  }
  if (uu < 1e-12 || vv < 1e-12) return uu < 1e-12 && vv < 1e-12;
  return Math.abs(uv[0] ** 2 + uv[1] ** 2 - uu * vv) < 1e-9 * uu * vv;
}

// ---------- building small diagrams ----------
function build(spec: { [name: string]: [string, number?] }, wires: [string, string][]): [Graph, { [name: string]: number }] {
  let g = new Graph();
  const ids: { [name: string]: number } = {};
  Object.keys(spec).forEach((name, i) => {
    const [t, deg] = spec[name];
    const type = t === "Z" ? ZXNodeType.Z : t === "X" ? ZXNodeType.X : t === "H" ? ZXNodeType.Hadamard : ZXNodeType.Boundary;
    ids[name] = i;
    let d = new NodeData().setId(i).setType(type).setCoord(new Coord(i * 1.5, (i % 3) - 1));
    if (deg) d = d.setPhase(deg);
    g = g.addNodeWithData(d);
  });
  wires.forEach(([a, b], i) => {
    g = g.addEdgeWithData(new EdgeData().setId(i).setSource(ids[a]).setTarget(ids[b]));
  });
  return [g, ids];
}

function check(before: Graph, m: R.Move | undefined, rule: R.RuleName) {
  assert.isDefined(m, "the rule should apply");
  assert.equal(m!.rule, rule);
  assert.isTrue(sameMeaning(before, m!.graph), "the rule changed the meaning of the diagram");
  // the picture at the start, in the middle and at the end can all be drawn
  for (const t of [0, 0.2, 0.5, 0.8, 1]) R.frameAt(m!.motion, t);
  assert.isTrue(R.frameAt(m!.motion, 1).graph.equals(m!.graph));
}

const all: R.Rules = new Set(R.ALL_RULES);
const only = (...r: R.RuleName[]): R.Rules => new Set(r);

describe("Turns", () => {
  it("accepts fractions and decimals and wraps at a whole turn", () => {
    const spider = new NodeData().setType(ZXNodeType.Z);
    for (const [text, label] of [
      ["", "0"], ["1", "0"], ["1/8", "1/8"], [" .25 ", "1/4"], ["3 / 6", "1/2"],
      ["−1/4", "3/4"], ["-0.75", "1/4"], ["450°", "1/4"], ["5/4", "1/4"],
    ]) {
      const parsed = parseTurns(text);
      assert.isDefined(parsed, text);
      const n = spider.addPhase(parsed);
      assert.equal(turnsLabel(n.phase), label);
      assert.deepEqual(spider.addPhase(parseTurns(label)).phase, n.phase);
    }
    for (const bad of ["1/0", "2//3", "1e-2", "NaN", "Infinity", "-", ".", "2x", "1.2.3"])
      assert.isUndefined(parseTurns(bad));
  });

  it("does not round an exact fraction through a split followed by fusion", () => {
    const [start, n] = build({ a: ["Z"], i: ["B"], o: ["B"] }, [["i", "a"], ["a", "o"]]);
    const g = start.updateNodeData(n.a, d => d.addPhase(parseTurns("1/7")));
    for (const quarters of [0, 1, 2, 3]) {
      const move = R.splitMove(g, { ...R.startSplit(g, n.a), quarters })!;
      check(g, move, "fusion");
      assert.equal(move.graph.node(g.freshNodeId)!.turns, quarters / 4);
      const joined = R.dropMove(move.graph, g.freshNodeId, n.a, all)!;
      assert.deepEqual(joined.graph.node(n.a)!.phase, [2, 7]);
    }
  });

  it("wraps complementary decimal turns without leaving a stray wedge", () => {
    const spider = new NodeData().setType(ZXNodeType.Z);
    const phase = spider.addPhase(parseTurns(".123456789123"));
    assert.isUndefined(phase.addPhase(parseTurns(".876543210877")).phase);
    assert.deepEqual(phase.addPhase(parseTurns(".126543210877")).phase, [1,2]);
  });
});

describe("Playground pen and palette", () => {
  it("stacks dropped wedges exactly and never counts repeated hover samples twice", () => {
    for (const type of [ZXNodeType.Z, ZXNodeType.X] as const) {
      const at = new Coord(0,0);
      const { graph, node } = placeStamp(new Graph(),{type},at,65)!;
      const add = (g:Graph, value:string) => placeStamp(g,{phase:parseTurns(value)!},at,65)!;
      const eighth = add(graph,"1/8").graph;
      for (let i = 0; i < 8; i++) {
        const preview = add(eighth,"2/9");
        assert.equal(preview.graph.node(node)!.turns,25/72);
        assert.equal(preview.addition!.from,1/8);
        assert.equal(preview.addition!.amount,2/9);
      }
      assert.equal(eighth.node(node)!.turns,1/8);
      assert.equal(add(eighth,"7/8").graph.node(node)!.turns,0);
      assert.equal(add(eighth,"-1/4").graph.node(node)!.turns,7/8);
      assert.strictEqual(add(eighth,"0").graph,eighth);
    }
  });

  it("ignores hand wobble and keeps the four lobes of a deliberate wave", () => {
    for (const scale of [35, 65, 108]) for (const steps of [24, 120, 430]) {
      const stroke = (y: (t:number) => number) => Array.from({length:steps+1},(_,i) =>
        new Coord(300*i/steps/scale, y(i/steps)/scale));
      assert.isEmpty(penBends(stroke(t => 3*Math.sin(t*90)),scale));
      const arc = penBends(stroke(t => 45*Math.sin(Math.PI*t)),scale);
      assert.lengthOf(arc,1);
      assert.isAbove(Math.max(...arc.map(p => p.y*scale)),40);
      const wave = penBends(stroke(t => 37*Math.sin(4*Math.PI*t)),scale);
      assert.lengthOf(wave,4);
      for (let k=0;k<4;k++) {
        assert.isTrue(wave.some(p => Math.floor(p.x*scale/75) === k && (-1)**k*p.y*scale > 31));
      }
    }
  });

  it("recognises a broad arch and a long wave despite fine, uneven pen marks", () => {
    const stroke = (cycles: number) => Array.from({length:201}, (_,i) => {
      const t = i/200;
      return new Coord(730*t, 60*Math.sin(Math.PI*cycles*t)+3*Math.sin(t*83)+6*Math.sin(t*142));
    });
    for (const cycles of [1,2,4]) {
      const path = stroke(cycles);
      for (const points of [path, [...path].reverse()]) {
        const pins = penBends(points,1);
        assert.lengthOf(pins,cycles);
        assert.isTrue(pins.every(p => Math.abs(p.y) > 46));
      }
    }
  });

  it("keeps a deliberate loop and its crossing in drawing order", () => {
    const path = Array.from({length:181}, (_,i) => {
      const a = i/180 * Math.PI*2;
      return new Coord((330*i/180+130*Math.sin(a))/64,95*Math.cos(a)/64);
    });
    const drawn = drawWire(new Graph(),path,64);
    const bends = drawn.edges[0].points;
    assert.isAtMost(bends.length,6);
    assert.isTrue(bends.some((p,i) => i && p.x < bends[i-1].x));
    assert.isBelow(Math.min(...bends.map(p=>p.y))*64,-83);
  });

  it("continues two loose ends in stroke order without leaving internal boundaries", () => {
    const p = [new Coord(0,0),new Coord(2,0),new Coord(2,2),new Coord(4,2)];
    const a = drawWire(new Graph(),p.slice(0,2),60);
    assert.strictEqual(drawWire(a,[p[0],p[0].shift(.1,0)],60),a);
    assert.strictEqual(drawWire(a,p.slice(0,2),60,0,1),a);
    const b = drawWire(a,[p[3],p[2]],60);
    const joined = drawWire(b,[p[1],p[2]],60,1,3);
    assert.deepEqual(joined.nodes.map(n => n.coord),[p[0],p[3]]);
    assert.deepEqual(joined.edges[0].points,[p[1],p[2]]);
    assert.isTrue(joined.nodes.every(n => n.type === ZXNodeType.Boundary && joined.degree(n.id) === 1));
    const first = placeStamp(joined,{type:ZXNodeType.X},p[0],60)!;
    assert.equal(first.graph.node(first.node)!.type,ZXNodeType.X);
    assert.lengthOf(first.graph.nodes,2);
    const loop = drawWire(first.graph,[p[0],p[1],p[2],p[0]],60,first.node,first.node);
    assert.isTrue(loop.edges.some(e => e.isSelfLoop && e.points.length >= 2));
    assert.equal(loop.degree(first.node),3);
  });

  it("a box gets two ends on empty paper and keeps its two legs when drawing", () => {
    const at = new Coord(3,1);
    const {node, graph} = placeStamp(new Graph(),{type:ZXNodeType.Hadamard},at,60)!;
    assert.equal(graph.degree(node),2);
    assert.lengthOf(graph.nodes,3);
    assert.isUndefined(placeStamp(graph,{phase:[1,2]},at,60));
    assert.strictEqual(drawWire(graph,[at,at.shift(0,3)],60,node),graph);
    const tip = graph.nodes.find(n => n.type === ZXNodeType.Boundary)!;
    const extended = drawWire(graph,[tip.coord,tip.coord.shift(0,2)],60,tip.id);
    assert.equal(extended.degree(node),2);
    assert.lengthOf(extended.nodes,3);
  });

  it("drops a spider or box on the nearest pin and keeps every cubic control", () => {
    const pin = new Coord(2,2);
    const wire = drawWire(new Graph(),[new Coord(0,0),new Coord(5,0)],60)
      .updateEdgeData(0,e => e.setPoints([pin]));
    for (const type of [ZXNodeType.Z,ZXNodeType.X,ZXNodeType.Hadamard] as const) {
      const {node,graph} = placeStamp(wire,{type},pin.shift(.12,0),60,false,new Coord(3,0))!;
      assert.deepEqual(graph.node(node)!.coord,pin);
      const [a,b] = graph.edges;
      assert.isEmpty([...a.points,...b.points]);
      assert.deepEqual([...curveForEdge(graph,a.id),...curveForEdge(graph,b.id).slice(1)],curveForEdge(wire,0));
    }
  });
});

describe("Passing through and popping by colour", () => {
  function fork() {
    const [start, n] = build(
      { i: ["B"], j: ["B"], o: ["B"], p: ["B"], a: ["Z"], b: ["X"] },
      [["i", "a"], ["a", "j"], ["b", "a"], ["b", "o"], ["p", "b"]]
    );
    const layout = [[-1, 3], [1, 3], [-1, -3], [1, -3], [0, 1], [0, -1]];
    return [start.mapNodeData(d => d.setCoord(new Coord(...layout[d.id] as [number, number]))), n] as const;
  }

  it("shows two compressed colours, exchanges sides, then opens all four links", () => {
    const [g, n] = fork();
    for (const [a,b] of [[n.a,n.b], [n.b,n.a]]) {
      const m = R.dropMove(g, a, b, only("bialgebra"))!;
      const from = g.updateNodeData(a, d => d.setCoord(g.node(b)!.coord));
      const motion = { ...m.motion, from };
      const frame = (t: number) => R.frameAt(motion, t);
      const { groups: [first, second] } = motion.passage!;
      assert.lengthOf(first, 2);
      assert.lengthOf(second, 2);
      const held = frame(0), switched = frame(.32), opening = frame(.58);
      const y = (f: R.Frame, id: number) => f.graph.node(id)!.coord.y;
      assert.isBelow(held.nodes.get(a)!.jelly!.stretch, 1);
      assert.isAbove(Math.abs(y(held, a) - y(held, b)), .3);
      assert.isBelow((y(held,a)-y(held,b))*(y(switched,first[0])-y(switched,second[0])), 0);
      for (const side of [first, second]) {
        const [u,v] = side;
        assert.deepEqual(switched.graph.node(u)!.coord, switched.graph.node(v)!.coord, "still together after crossing");
        assert.notDeepEqual(opening.graph.node(u)!.coord, opening.graph.node(v)!.coord);
        assert.isAbove(opening.nodes.get(u)!.jelly!.tip!, .15);
      }
      for (const i of first) for (const j of second) assert.lengthOf(opening.graph.edgesBetween(i,j), 1);
      assert.isAbove(Math.abs(frame(.77).graph.node(first[0])!.coord.x), Math.abs(m.graph.node(first[0])!.coord.x));
      for (let i = 0; i <= 100; i++) {
        const f = frame(i/100);
        assert.isEmpty(f.poofs);
        for (const id of [n.i,n.j,n.o,n.p]) {
          assert.deepEqual(f.graph.node(id)!.coord, g.node(id)!.coord);
          const [edge] = g.incidentEdges(id);
          assert.equal(f.graph.incidentEdges(id)[0].id, edge.id);
          const curve = curveForEdge(f.graph, edge.id);
          assert.isTrue(curve.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
          assert.deepEqual(curve[0], f.graph.node(f.graph.edge(edge.id)!.source)!.coord);
          assert.deepEqual(curve.at(-1), f.graph.node(f.graph.edge(edge.id)!.target)!.coord);
        }
      }
    }
  });

  it("gathers either row in either direction, leaving the pin and outside legs intact", () => {
    const [start, n] = fork();
    const pin = new Coord(-.9, 2.3);
    const g = start.updateEdgeData(0, e => e.setPoints([pin]));
    const square = R.bialgebraMove(g, n.a, n.b)!.graph;
    const ids = square.nodeIds.filter(id => square.isSpider(id));
    for (const side of square.squareSides(ids)!) {
      for (const [a,b] of [side, [...side].reverse()]) {
        assert.include(R.dropTargets(square, a, all), b);
        assert.notInclude(R.dropTargets(square, a, only("fusion")), b);
        const m = R.dropMove(square, a, b, all)!;
        check(square, m, "bialgebra");
        assert.isTrue(m.motion.passage!.reverse);
        assert.isTrue(graphsMatch(m.graph, g));
        assert.deepEqual(m.graph.edge(0)!.points, [pin]);
        const from = square.updateNodeData(a, d => d.setCoord(square.node(b)!.coord));
        const frame = R.frameAt({ ...m.motion, from }, 0);
        for (const id of ids) {
          const p = frame.graph.node(id)!.coord, q = from.node(id)!.coord;
          assert.closeTo(Math.hypot(p.x-q.x,p.y-q.y), 0, 1e-10, "no snap back on release");
        }
      }
    }
  });

  it("opens towards the wire forks, bowing only the two outer links as they stretch", () => {
    const [g, n] = fork();
    const move = R.dropMove(g, n.a, n.b, all)!;
    const [top, bottom] = move.motion.passage!.groups;
    for (const [left, right] of [top,bottom]) {
      const width = Math.abs(move.graph.node(right)!.coord.x - move.graph.node(left)!.coord.x);
      assert.isAbove(width, 1);
      assert.isBelow(width, 2);
    }
    const held = g.updateNodeData(n.a, d => d.setCoord(g.node(n.b)!.coord));
    const midway = R.frameAt({ ...move.motion, from:held }, .57);
    for (const i of [0,1]) for (const j of [0,1]) {
      const [link] = midway.graph.edgesBetween(top[i],bottom[j]);
      const lane = midway.lanes!.get(link.id)!;
      if (i === j) assert.isAbove(Math.abs(lane), .1);
      else assert.equal(lane, 0);
      assert.isEmpty(move.graph.edge(link.id)!.points);
    }
  });

  // The same graph drawn two ways. No change of node IDs, colours or wires.
  function fourCorners() {
    const [g,n] = fork();
    const four = R.bialgebraMove(g,n.a,n.b)!.graph;
    const ids = four.nodeIds.filter(id => four.isSpider(id));
    const [[a,d],[b,c]] = four.squareSides(ids)!;
    const layout = (upperLeft: Coord, upperRight: Coord, lowerLeft: Coord, lowerRight: Coord) =>
      four.updateNodeData(a,n=>n.setCoord(upperLeft)).updateNodeData(b,n=>n.setCoord(upperRight))
        .updateNodeData(c,n=>n.setCoord(lowerLeft)).updateNodeData(d,n=>n.setCoord(lowerRight));
    const left = new Coord(-1.6,1.4), right = new Coord(1.6,1.4);
    const lowerLeft = new Coord(-1.6,-1.4), lowerRight = new Coord(1.6,-1.4);
    return { a,b,c,d,ids, square:layout(left,right,lowerLeft,lowerRight),
      crossed:layout(left,lowerRight,lowerLeft,right) };
  }

  it("pops a perimeter and gathers a crossed square even when tilted or turned over", () => {
    const {a,b,c,d,ids,square,crossed}=fourCorners();
    for (const [drawing,pop] of [[square,true],[crossed,false]] as const) {
      for (const angle of [0,.31,Math.PI/2,Math.PI,4.87]) {
        const g = drawing.mapNodeData(n => {
          const {x,y} = n.coord, u=Math.cos(angle), v=Math.sin(angle);
          return n.setCoord(new Coord(3+x*u+y*v,1+x*v-y*u));
        });
        const expected = R.lassoMove(g,[...ids].reverse(),all)!;
        assert.equal(!!expected.motion.pop,pop);
        assert.equal(!!expected.motion.passage,!pop);
        for (const [from,to] of [[a,d],[d,a],[b,c],[c,b]]) {
          const m=R.dropMove(g,from,to,all)!;
          check(g,m,"bialgebra");
          assert.equal(!!m.motion.pop,pop);
          assert.equal(!!m.motion.passage,!pop);
          assert.deepEqual(m.graph,expected.graph);
        }
      }
    }
  });

  it("uses the inside strands and their pins, ignoring outside crossings and tangencies", () => {
    const {a,b,c,d,ids,square,crossed}=fourCorners();
    const bend = (g: Graph, i: number, j: number, points: Coord[]) =>
      g.updateEdgeData(g.edgesBetween(i,j)[0].id, e=>e.setPoints(e.source===i ? points : [...points].reverse()));
    const pop = (g:Graph) => !!R.lassoMove(g,ids,all)!.motion.pop;
    const full = (dy:number) => bend(bend(square,a,b,[new Coord(0,-dy)]),c,d,[new Coord(0,dy)]);
    assert.isTrue(pop(square));
    const arch = (g: Graph, u: number, v: number, y: number) =>
      g.updateEdgeData(g.edgesBetween(u,v)[0].id, e => {
        const p = g.node(e.source)!.coord, q = g.node(e.target)!.coord;
        return e.setGuide({ path: [p,new Coord(p.x/2,y),new Coord(q.x/2,y),q] });
      });
    assert.isFalse(pop(arch(arch(square,a,b,-1),c,d,1)), "the two authored arches cross without any pins");
    assert.isTrue(pop(full(0)), "two wires touching at a pin");
    assert.isFalse(pop(full(.55)), "bent wires cross despite the perimeter layout");
    assert.isFalse(pop(bend(crossed,a,b,[new Coord(0,0)])), "the X is on a pin");
    assert.isTrue(pop(bend(crossed,a,b,[new Coord(-3,2),new Coord(-3,-3),new Coord(2,-3)])),
      "the diagonal runs around the other side of the drawing");
    const outside = square.incidentEdges(a).find(e=>!ids.includes(square.otherEnd(e,a)))!;
    assert.isTrue(pop(square.updateEdgeData(outside.id,e=>e.setPoints([new Coord(0,0),new Coord(2,-2)]))));
    assert.isTrue(pop(square.updateNodeData(b,n=>n.setCoord(new Coord(5,1.4)))),
      "the midpoints of a skewed square need not coincide");
    assert.isFalse(pop(crossed.mapNodeData(n=>n.setCoord(new Coord(n.coord.x,n.coord.y*.35)))),
      "a small gap between rows does not turn a crossing into a pop");
    const hidden = square.updateNodeData(c,n=>n.setCoord(new Coord(-1.6,1)))
      .updateNodeData(d,n=>n.setCoord(new Coord(-.6,3.4)));
    assert.isTrue(pop(hidden), "a crossing hidden underneath the upper left spider");
  });

  it("pops the bottom of a narrow square and eases the upper pair apart", () => {
    const {a,b,c,d,ids,square} = fourCorners();
    const narrow = square.mapNodeData(n => ids.includes(n.id)
      ? n.setCoord(new Coord(n.coord.x * .32, n.coord.y)) : n);
    for (const move of [R.dropMove(narrow,d,a,all)!, R.dropMove(narrow,b,c,all)!, R.lassoMove(narrow,ids,all)!]) {
      assert.sameMembers(move.motion.pop!.keep, [a,b]);
      const frame = R.frameAt(move.motion,.5);
      assert.sameMembers(frame.poofs.map(p => p.at), [narrow.node(c)!.coord,narrow.node(d)!.coord]);
      const [left,right] = move.graph.nodes.filter(n => !narrow.hasNode(n.id)).map(n => n.coord);
      assert.equal(left.y, narrow.node(a)!.coord.y);
      assert.equal(right.y, narrow.node(b)!.coord.y);
      assert.isAtLeast(Math.abs(right.x-left.x), 1.35);
    }
  });

  it("keeps the pre-drag decision and follows the released corner back into a pop", () => {
    const {a,b,c,d,ids,square}=fourCorners();
    for (const [from,to] of [[a,d],[d,a],[b,c],[c,b]]) {
      const edge = square.incidentEdges(from).find(e=>!ids.includes(square.otherEnd(e,from)))!;
      const original = square.updateEdgeData(edge.id,e=>e.setPoints([new Coord(-.5,1.9)]));
      const m = R.dropMove(original,from,to,all)!;
      const held = carryBends(original, original.updateNodeData(from,n=>n.setCoord(original.node(to)!.coord)));
      const motion = {...m.motion,from:held};
      assert.strictEqual(R.frameAt(motion,0).graph,held);
      const recoil=R.frameAt(motion,.09);
      assert.isAbove(recoil.nodes.get(from)!.jelly!.stretch,1);
      assert.isBelow(Math.abs(recoil.graph.node(from)!.coord.x),.01);
      const pop=R.frameAt(motion,.5);
      assert.lengthOf(pop.poofs,2);
      assert.sameMembers(pop.poofs.map(p=>p.at),[original.node(c)!.coord,original.node(d)!.coord]);
      for(const top of [a,b]) {
        assert.deepEqual(pop.graph.node(top)!.coord,original.node(top)!.coord);
        assert.equal(pop.nodes.get(top)!.otherOpacity,1);
      }
      assert.deepEqual(m.graph.edge(edge.id)!.points,original.edge(edge.id)!.points);
      assert.deepEqual(m.graph,R.lassoMove(original,ids,all)!.graph);
    }
  });

  it("rejects a missing, doubled, phased, disabled or ambiguous square", () => {
    const [g, n] = fork();
    const square = R.bialgebraMove(g, n.a, n.b)!.graph;
    const [left, right] = square.squareSides(square.nodeIds.filter(id => square.isSpider(id)))!;
    const [a,b] = left;
    const [link] = square.edgesBetween(a,right[0]);
    for (const bad of [
      square.removeEdges([link.id]),
      square.addEdgeWithData(link.setId(square.freshEdgeId)),
      ...[...left,...right].map(id => square.updateNodeData(id, d => d.setPhase(90))),
    ]) assert.isEmpty(R.dropChoices(bad, a, b, all));
    assert.isEmpty(R.dropChoices(square, a, b, only("fusion","copy")));
    const [ambiguous, k] = build(
      { a:["X"], b:["X"], c:["X"], d:["Z"], e:["Z"], f:["Z"] },
      ["a","b","c"].flatMap(x => ["d","e","f"].map(z => [x,z] as [string,string]))
    );
    assert.isEmpty(R.dropChoices(ambiguous, k.a, k.b, all));
    assert.isDefined(R.lassoMove(ambiguous, [k.a,k.b,k.d,k.e], all));
  });

  it("copies a half turn in either drag direction and keeps the receiving spider in a half-turn push", () => {
    for (const push of [false, true]) {
      const [g, n] = build(
        { i:["B"], j:["B"], a:["X",180], b:["Z",90], ...(push ? { k:["B"] as [string] } : {}) },
        [["i","b"],["b","j"],["a","b"],...(push ? [["a","k"] as [string,string]] : [])]
      );
      for (const [a,b] of [[n.a,n.b], [n.b,n.a]]) {
        const m = R.dropMove(g, a, b, only(push ? "pi" : "copy"))!;
        check(g, m, push ? "pi" : "copy");
        const from = g.updateNodeData(a, d => d.setCoord(g.node(b)!.coord));
        const f = R.frameAt({ ...m.motion, from }, .61);
        const copies = f.graph.nodes.filter(d => d.type === ZXNodeType.X);
        assert.lengthOf(copies, 2);
        assert.isTrue(copies.every(d => d.turns === .5));
        assert.equal(f.graph.node(n.b)?.turns, push ? .75 : undefined);
        assert.notDeepEqual(copies[0].coord, copies[1].coord);
      }
    }
  });
});

describe("Rewrites keep the meaning of the diagram", () => {
  it("fusion adds phases, and splitting undoes it", () => {
    const [g, n] = build(
      { i: ["B"], j: ["B"], o: ["B"], a: ["Z", 90], b: ["Z", 180] },
      [["i", "a"], ["j", "a"], ["a", "b"], ["a", "b"], ["b", "o"]]
    );
    const m = R.dropMove(g, n.a, n.b, all);
    check(g, m, "fusion");
    assert.equal(m!.graph.node(n.b)!.phaseLabel, "270°");
    assert.equal(m!.graph.numEdges, 3);

    const back = R.unfuseMove(m!.graph, n.b, [m!.graph.incidentEdges(n.b)[0].id], new Coord(0, 2));
    check(m!.graph, back, "fusion");
    assert.equal(back!.graph.numNodes, m!.graph.numNodes + 1);
  });

  it("spiders of different colours do not fuse", () => {
    const [g, n] = build({ i: ["B"], o: ["B"], a: ["Z", 90], b: ["X", 90] }, [["i", "a"], ["a", "b"], ["b", "o"]]);
    assert.isUndefined(R.dropMove(g, n.a, n.b, only("fusion")));
  });

  it("identity removal and insertion, in both colours", () => {
    const [g, n] = build({ i: ["B"], o: ["B"], a: ["X"], b: ["Z", 90] }, [["i", "a"], ["a", "b"], ["b", "o"]]);
    const m = R.doubleClickMove(g, n.a, only("identity"));
    check(g, m, "identity");
    assert.isUndefined(R.doubleClickMove(g, n.b, only("identity")), "a spider with a phase is not an identity");
    for (const type of [ZXNodeType.Z, ZXNodeType.X]) {
      check(g, R.insertIdentityMove(g, 0, type, new Coord(0.5, 0)), "identity");
    }
  });

  it("two Hadamards cancel, and can be put back", () => {
    const [g, n] = build({ i: ["B"], o: ["B"], h: ["H"], k: ["H"], a: ["Z", 90] }, [["i", "h"], ["h", "k"], ["k", "a"], ["a", "o"]]);
    const m = R.dropMove(g, n.h, n.k, all);
    check(g, m, "hadamard");
    assert.equal(m!.graph.numNodes, 3);
    const back = R.insertHadamardPairMove(m!.graph, m!.graph.edges[0].id, new Coord(1, 0));
    check(m!.graph, back, "hadamard");
    assert.equal(back!.graph.nodes.filter(d => d.type === ZXNodeType.Hadamard).length, 2);
  });

  it("colour change, with and without Hadamards already there", () => {
    const [g, n] = build(
      { i: ["B"], j: ["B"], o: ["B"], h: ["H"], a: ["Z", 90] },
      [["i", "h"], ["h", "a"], ["j", "a"], ["a", "o"]]
    );
    const m = R.doubleClickMove(g, n.a, only("colour"));
    check(g, m, "colour");
    assert.equal(m!.graph.node(n.a)!.type, ZXNodeType.X);
    assert.equal(m!.graph.node(n.a)!.phaseLabel, "90°");
    assert.equal(m!.graph.nodes.filter(d => d.type === ZXNodeType.Hadamard).length, 2);
    // pushing the box into the spider, or the spider into the box, does the same thing
    for (const push of [R.dropMove(g, n.h, n.a, all), R.dropMove(g, n.a, n.h, all)]) {
      check(g, push, "colour");
      assert.isTrue(graphsMatch(push!.graph, m!.graph));
    }
    // and doing it twice comes back
    const again = R.doubleClickMove(m!.graph, n.a, only("colour"));
    check(m!.graph, again, "colour");
    assert.isTrue(graphsMatch(again!.graph, g));
  });

  it("only a dragged H launches copies and cancels at the waiting box on the other leg", () => {
    const [initial, n] = build(
      { i: ["B"], h: ["H"], a: ["Z", 90], b: ["H"], j: ["B"], k: ["B"] },
      [["i", "h"], ["h", "a"], ["b", "a"], ["b", "j"], ["a", "k"]]
    );
    const g = initial.updateEdgeData(2, e => e.setPoints([new Coord(3, -1)]));
    const tap = R.doubleClickMove(g, n.a, all)!;
    const push = R.dropMove(g, n.h, n.a, all)!;
    check(g, push, "colour");
    assert.deepEqual(push.graph, tap.graph);
    assert.isUndefined(tap.motion.push);
    assert.isUndefined(R.dropMove(g, n.a, n.h, all)!.motion.push);
    const flights = push.motion.push!.flights;
    assert.lengthOf(flights, 2);
    assert.equal(flights.filter(f => f.cancel).length, 1);
    assert.equal(R.frameAt(push.motion, 0).front, n.h);
    const launch = R.frameAt(push.motion, 0.18);
    assert.equal(launch.graph.node(n.a)!.type, ZXNodeType.X);
    assert.isFalse(launch.graph.hasNode(n.h));
    const middle = R.frameAt(push.motion, 0.42);
    const waiting = g.node(n.b)!.coord;
    assert.lengthOf(middle.boxes!, 3);
    assert.isTrue(middle.boxes!.some(b => b.data.coord.equals(waiting)));
    for (const flight of flights) {
      assert.isTrue(flight.path[0].equals(g.node(n.a)!.coord));
      const onWire = wirePointAt(flight.path, 0.75);
      assert.isTrue(middle.boxes!.some(b => Math.hypot(b.data.coord.x - onWire.x, b.data.coord.y - onWire.y) < 1e-6));
    }
    assert.isEmpty(middle.poofs);
    const after = R.frameAt(push.motion, 0.8);
    assert.deepEqual(after.poofs.map(p => p.at), [waiting]);
    assert.isEmpty(after.boxes);
    assert.deepEqual(after.graph.edgesBetween(n.a, n.j)[0].points, [new Coord(3, -1)]);
    assert.lengthOf(after.graph.nodes.filter(d => d.type === ZXNodeType.Hadamard), 1);
    assert.isEmpty(R.tidyAfter(push, all, true));
  });

  it("sends each copy to its own lane on parallel wires", () => {
    const [g, n] = build(
      { i: ["B"], h: ["H"], a: ["X"], b: ["Z"], o: ["B"] },
      [["i", "h"], ["h", "a"], ["a", "b"], ["b", "a"], ["b", "o"]]
    );
    const move = R.dropMove(g, n.h, n.a, all)!;
    check(g, move, "colour");
    const [one, two] = R.frameAt(move.motion, 0.4).boxes!;
    assert.isFalse(one.data.coord.equals(two.data.coord));
    for (const { box, path } of move.motion.push!.flights) {
      assert.isTrue(path[path.length - 1].equals(move.graph.node(box.id)!.coord));
    }
  });

  it("Hopf removes two wires, and they can be put back", () => {
    const [g, n] = build(
      { i: ["B"], o: ["B"], a: ["Z", 90], b: ["X", 180] },
      [["i", "a"], ["a", "b"], ["a", "b"], ["a", "b"], ["b", "o"]]
    );
    const m = R.hopfMove(g, n.a, n.b);
    check(g, m, "hopf");
    assert.equal(m!.graph.edgesBetween(n.a, n.b).length, 1);
    check(m!.graph, R.addHopfPairMove(m!.graph, n.a, n.b), "hopf");
    const [same, k] = build({ i: ["B"], o: ["B"], a: ["Z"], b: ["Z"] }, [["i", "a"], ["a", "b"], ["a", "b"], ["b", "o"]]);
    assert.isUndefined(R.hopfMove(same, k.a, k.b), "Hopf needs two colours");
  });

  it("copy, for both basis states and both colours, and gathering them again", () => {
    for (const phase of [0, 180]) {
      for (const [s, c] of [["X", "Z"], ["Z", "X"]]) {
        const [g, n] = build(
          { o: ["B"], p: ["B"], q: ["B"], s: [s, phase], a: [c, 90] },
          [["s", "a"], ["a", "o"], ["a", "p"], ["a", "q"]]
        );
        const m = R.dropMove(g, n.s, n.a, only("copy"));
        check(g, m, "copy");
        assert.equal(m!.graph.numNodes, 6);
        assert.equal(m!.graph.numEdges, 3);
        const states = m!.graph.nodes.filter(d => d.type !== ZXNodeType.Boundary).map(d => d.id);
        const back = R.lassoMove(m!.graph, states, only("copy"));
        check(m!.graph, back, "copy");
        assert.equal(back!.graph.numNodes, 5);
      }
    }
  });

  it("a state with another phase is not copied", () => {
    const [g, n] = build({ o: ["B"], p: ["B"], s: ["X", 90], a: ["Z"] }, [["s", "a"], ["a", "o"], ["a", "p"]]);
    assert.isUndefined(R.dropMove(g, n.s, n.a, only("copy")));
  });

  it("bialgebra makes the square, and popping it undoes that", () => {
    const [g, n] = build(
      { i: ["B"], j: ["B"], o: ["B"], p: ["B"], a: ["Z"], b: ["X"] },
      [["i", "a"], ["j", "a"], ["a", "b"], ["b", "o"], ["b", "p"]]
    );
    const m = R.dropMove(g, n.a, n.b, only("bialgebra"));
    check(g, m, "bialgebra");
    assert.equal(m!.graph.numNodes, 8);
    assert.equal(m!.graph.numEdges, 8);
    const square = m!.graph.nodes.filter(d => d.type !== ZXNodeType.Boundary).map(d => d.id);
    const back = R.lassoMove(m!.graph, square, only("bialgebra"));
    check(m!.graph, back, "bialgebra");
    assert.isTrue(graphsMatch(back!.graph, g));
    for (const id of [n.a, n.b]) {
      const original = g.node(id)!;
      const restored = back!.graph.nodes.find(d => d.type === original.type)!;
      assert.closeTo(restored.coord.x, original.coord.x, 1e-6);
      assert.closeTo(restored.coord.y, original.coord.y, 1e-6);
    }
  });

  it("bialgebra with three wires on one side", () => {
    const [g, n] = build(
      { i: ["B"], j: ["B"], k: ["B"], o: ["B"], p: ["B"], a: ["X"], b: ["Z"] },
      [["i", "a"], ["j", "a"], ["k", "a"], ["a", "b"], ["b", "o"], ["b", "p"]]
    );
    const m = R.dropMove(g, n.b, n.a, only("bialgebra"));
    check(g, m, "bialgebra");
    assert.equal(m!.graph.numEdges, 5 + 6);
  });

  it("bialgebra does not apply to spiders with phases or two wires between them", () => {
    const [g, n] = build({ i: ["B"], o: ["B"], a: ["Z", 90], b: ["X"] }, [["i", "a"], ["a", "b"], ["b", "o"]]);
    assert.isUndefined(R.dropMove(g, n.a, n.b, only("bialgebra")));
    const [h, k] = build({ i: ["B"], o: ["B"], a: ["Z"], b: ["X"] }, [["i", "a"], ["a", "b"], ["a", "b"], ["b", "o"]]);
    assert.isUndefined(R.dropMove(h, k.a, k.b, only("bialgebra")));
  });

  it("a π spider pushes through and flips the phase", () => {
    const [g, n] = build(
      { i: ["B"], o: ["B"], p: ["B"], x: ["X", 180], a: ["Z", 90] },
      [["i", "x"], ["x", "a"], ["a", "o"], ["a", "p"]]
    );
    const m = R.dropMove(g, n.x, n.a, only("pi"));
    check(g, m, "pi");
    assert.equal(m!.graph.node(n.a)!.phaseLabel, "270°");
    assert.equal(m!.graph.nodes.filter(d => d.type === ZXNodeType.X).length, 2);
  });

  it("yanking only changes the shape of a wire", () => {
    let [g] = build({ i: ["B"], o: ["B"] }, [["i", "o"]]);
    g = g.updateEdgeData(0, e => e.setPoints([new Coord(0.5, 1), new Coord(1, -1)]));
    const m = R.yankMove(g, 0);
    check(g, m, "yank");
    assert.equal(m!.graph.edge(0)!.points.length, 0);
  });

  it("a rule that is switched off cannot be used", () => {
    const [g, n] = build({ i: ["B"], o: ["B"], a: ["Z"], b: ["Z"] }, [["i", "a"], ["a", "b"], ["b", "o"]]);
    assert.isUndefined(R.dropMove(g, n.a, n.b, only("hopf", "copy")));
    assert.isUndefined(R.doubleClickMove(g, n.a, only("fusion")));
    assert.isDefined(R.dropMove(g, n.a, n.b, only("fusion")));
  });
});

describe("Spider fusion in motion", () => {
  const [original, n] = build(
    { a: ["Z", 90], b: ["Z", 180], c: ["X"] },
    [["a", "b"], ["c", "a"], ["b", "c"]]
  );
  const g = original.updateNodeData(n.a, d => d.setCoord(new Coord(0, 2)))
    .updateNodeData(n.b, d => d.setCoord(new Coord(0, 0)))
    .updateNodeData(n.c, d => d.setCoord(new Coord(3, 0)));
  const move = R.fuseMove(g, n.b, n.a)!;
  // The displayed positions when the two dots just touch.
  const contact = g.updateNodeData(n.a, d => d.setCoord(new Coord(0, 0.31)))
    .updateNodeData(n.b, d => d.setCoord(new Coord(0, -0.31)));
  const motion = { ...move.motion, from: contact };

  it("grows two lobes before releasing the waist, then settles after the split", () => {
    const source = move.graph;
    const split = R.splitMove(source, { ...R.startSplit(source, n.b), quarters: 1 })!;
    const fresh = source.freshNodeId;
    const distance = (f: R.Frame) => {
      const a = f.graph.node(n.b)!.coord, b = f.graph.node(fresh)!.coord;
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const frame = (t: number) => R.frameAt(split.motion, t);
    assert.equal(distance(frame(0)), 0);
    assert.equal(frame(0).nodes.get(fresh)!.scale, 0);
    assert.isAbove(frame(.34).nodes.get(fresh)!.scale, .95);
    assert.isAbove(frame(.34).nodes.get(n.b)!.jelly!.tip!, .1);
    assert.isBelow(distance(frame(.34)), .62);
    assert.isAbove(distance(frame(.69)), distance(frame(1)));
    assert.closeTo(distance(frame(.999)), distance(frame(1)), .001);
    assert.equal(frame(1).graph.node(fresh)!.turns, .25);
    assert.equal(frame(1).graph.node(n.b)!.turns, .5);
  });

  it("the legs open on their own sides and are already in place at the last frame", () => {
    let previous: number[] | undefined;
    for (let i = 0; i <= 100; i++) {
      const frame = R.frameAt(motion, i / 100);
      const lanes = frame.lanes ?? wireLanes(frame.graph);
      const heights = [1, 2].map(id => {
        const edge = frame.graph.edge(id)!;
        const curve = wireCurve(edge, frame.graph.node(edge.source)!, frame.graph.node(edge.target)!, lanes.get(id));
        return wirePointAt(curve, 0.5).y;
      });
      if (i < 100) assert.isAbove(heights[0], heights[1], "legs crossed while fusing");
      // The two final paths are interchangeable, including in reverse orientation.
      heights.sort((a,b) => a-b);
      if (previous) heights.forEach((y,j) => assert.closeTo(y, previous![j], 0.025, "wire jumped"));
      previous = heights;
    }
    assert.closeTo(previous![1] - previous![0], 0.825, 1e-8);
  });

  it("a third leg opens on the outside while the original pair stays together", () => {
    const extra = new EdgeData().setId(3).setSource(n.c).setTarget(n.b);
    const triple = R.fuseMove(g.addEdgeWithData(extra), n.b, n.a)!;
    const from = g.addEdgeWithData(extra).updateNodeData(n.a, d => d.setCoord(new Coord(0, 0.2)));
    const anim = { ...triple.motion, from };
    for (const t of [0, 0.2, 0.5, 0.8, 0.999]) {
      const lanes = R.frameAt(anim, t).lanes!;
      // All measured outwards from the merging pair, reversing legs 1 and 3.
      const positions = [lanes.get(2)!, -lanes.get(3)!, -lanes.get(1)!];
      assert.closeTo(positions[1] - positions[0], 1, 1e-8);
      assert.isAbove(positions[2], positions[1]);
      if (t > 0.99) positions.forEach((lane, i) => assert.closeTo(lane, i - 1, 1e-8));
    }
  });

  it("holds the receiving phase through complete overlap without flipping lanes", () => {
    const fusion = { ...move.motion.fusion!, approach: new Coord(0, 0.6) };
    for (const y of [0.01, 0, -0.01]) {
      const from = g.updateNodeData(n.a, d => d.setCoord(new Coord(0, y)));
      const held = R.frameAt({ ...move.motion, from, fusion }, 0);
      assert.isTrue(held.graph.equals(from));
      assert.equal(held.front, n.b);
      assert.equal(held.nodes.get(n.b)!.turns, 0.5);
      assert.equal(held.nodes.get(n.b)!.phaseOpacity, 1);
      assert.equal(held.nodes.get(n.a)!.scale, 0);
      assert.equal(held.edgeOpacity.get(0), 0);
      assert.closeTo(held.lanes!.get(1)!, fusionLanes(g, fusion, 1).get(1)!, 0.001);
    }
  });

  it("adds to the receiving wedge without fading it out and settles at the sum", () => {
    const start = R.frameAt(motion, 0), middle = R.frameAt(motion, 0.4), end = R.frameAt(motion, 0.99);
    assert.isTrue(start.graph.equals(contact));
    assert.equal(start.nodes.get(n.b)!.turns, 0.5);
    assert.isAbove(middle.nodes.get(n.b)!.scale, 1);
    assert.equal(middle.nodes.get(n.a)!.phaseOpacity, 0);
    assert.equal(middle.nodes.get(n.b)!.phaseOpacity, 1);
    assert.isAbove(middle.nodes.get(n.b)!.turns!, .5);
    assert.isAbove(R.frameAt(motion,.64).nodes.get(n.b)!.turns!, .75);
    for (const id of [n.a, n.b]) assert.deepEqual(end.graph.node(id)!.coord, move.graph.node(n.b)!.coord);
    assert.equal(end.nodes.get(n.b)!.turns, 0.75);
    assert.equal(end.nodes.get(n.b)!.phaseOpacity, 1);
    assert.closeTo(end.nodes.get(n.b)!.scale, 1, 0.001);
    assert.equal(end.edgeOpacity.get(0), 0);
    assert.isTrue(R.frameAt(motion, 1).graph.equals(move.graph));
  });

  it("starts the spring at the destination for either drag direction, even after full overlap", () => {
    const source = g.updateNodeData(n.a, d => d.setPhase(0).addPhase([15,16]))
      .updateNodeData(n.b, d => d.setPhase(0).addPhase([1,4]));
    for (const [dragged,target] of [[n.a,n.b],[n.b,n.a]]) {
      const move = R.dropMove(source,dragged,target,only("fusion"))!;
      const held = source.updateNodeData(dragged, d => d.setCoord(source.node(target)!.coord));
      const at = (t: number) => R.frameAt({...move.motion,from:held}, t).nodes.get(target)!.turns!;
      assert.equal(at(0),source.node(target)!.turns);
      assert.isAbove(at(.25),at(0));
      assert.isBelow(at(.25),19/32);
      assert.isAbove(at(.54),19/32);
      assert.isBelow(at(.79),19/32);
      assert.equal(at(.99),19/32);
      assert.equal(move.graph.node(target)!.turns,19/32);
    }
  });

  it("sweeps forwards across a whole turn once, including when the answer is blank", () => {
    for(const degrees of [90,110,175]) {
      const source=g.updateNodeData(n.a,d=>d.setPhase(degrees)).updateNodeData(n.b,d=>d.setPhase(270));
      const move=R.dropMove(source,n.a,n.b,only("fusion"))!;
      const held=source.updateNodeData(n.a,d=>d.setCoord(source.node(n.b)!.coord));
      const at=(t: number)=>R.frameAt({...move.motion,from:held},t).nodes.get(n.b)!.turns!;
      const samples=Array.from({length:100},(_,i)=>at(i/100));
      assert.equal(samples[0],.75);
      assert.equal(samples.filter((v,i)=>i && Math.abs(v-samples[i-1])>.5).length,1);
      assert.equal(samples[99],(degrees-90)/360);
    }
  });

  it("a pinned leg comes to rest without losing its bend or triggering a second rewrite", () => {
    const pin = new Coord(1, 2);
    const pinned = g.updateEdgeData(1, e => e.setPoints([pin]));
    const m = R.fuseMove(pinned, n.b, n.a)!;
    const from = contact.updateEdgeData(1, e => e.setPoints([new Coord(1, 1)]));
    const anim = { ...m.motion, from };
    assert.isAbove(R.frameAt(anim, 0.35).graph.edge(1)!.points[0].y, 1);
    assert.deepEqual(R.frameAt(anim, 0.99).graph.edge(1)!.points, [pin]);
    assert.isEmpty(R.tidyAfter({ ...m, motion: anim }, only("fusion"), true));
  });
});

describe("Pinning and releasing a wire", () => {
  const [straight] = build({ i: ["B"], o: ["B"] }, [["i", "o"]]);
  const pins = [new Coord(0.3, 1), new Coord(0.7, -1), new Coord(1.2, 1)];
  const wire = straight.updateEdgeData(0, e => e.setPoints(pins));
  const end = new Coord(1.6, -1.4);

  it("a spider can replace any pin without changing a single Bézier control or leaving a duplicate bend", () => {
    for (const type of [ZXNodeType.Z, ZXNodeType.X]) for (const [i, pin] of pins.entries()) {
      const hit = R.grabWire(wire, 0, pin.shift(.07, -.02), .2);
      const m = R.insertIdentityMove(wire, 0, type, wire.edge(0)!.points[hit.index])!;
      check(wire, m, "identity");
      const id = wire.freshNodeId;
      const before = curveForEdge(wire, 0);
      for (const t of [0, .2, .5, 1]) {
        const g = R.frameAt(m.motion, t).graph;
        const [a, b] = g.incidentEdges(id);
        assert.deepEqual(g.node(id)!.coord, pin);
        assert.deepEqual(a.points, pins.slice(0, i));
        assert.deepEqual(b.points, pins.slice(i + 1));
        assert.deepEqual([...curveForEdge(g, a.id), ...curveForEdge(g, b.id).slice(1)], before);
      }
      const remove = R.removeIdentityMove(m.graph, id)!;
      assert.isEmpty(R.tidyAfter(remove, all, true), "return a deliberate pin when its spider is removed");
      assert.deepEqual(curveForEdge(remove.graph, remove.graph.edges[0].id), before);
    }
  });

  it("preserves a pair of pinned arcs, including a bend close to the opposite branch", () => {
    const [pair] = build({ x: ["X"], z: ["Z"] }, [["x", "z"], ["z", "x"]]);
    const lo = new Coord(.28, -1.8), hi = new Coord(1.33, 1.1);
    const g = pair.updateEdgeData(0, d => d.setPoints([lo])).updateEdgeData(1, d => d.setPoints([hi]));
    for (const e of g.edges) {
      const after = g.insertIdentity(e.id, ZXNodeType.Z, e.points[0]);
      const [a,b] = after.incidentEdges(g.freshNodeId);
      assert.deepEqual([...curveForEdge(after,a.id), ...curveForEdge(after,b.id).slice(1)], curveForEdge(g,e.id));
      assert.deepEqual(curveForEdge(after,1-e.id), curveForEdge(g,1-e.id));
      assert.isEmpty(a.points);
      assert.isEmpty(b.points);
    }
    const plain = g.insertIdentity(0, ZXNodeType.X, wirePointAt(curveForEdge(g,0), .22));
    assert.deepEqual(plain.edges.flatMap(e=>e.points), [hi,lo], "away from a pin, leave both in place");
  });

  it("keeps both sides of a loop when its pin is promoted", () => {
    const [loop] = build({ z: ["Z"] }, [["z","z"]]);
    const before = loop.updateEdgeData(0, d => d.setPoints([pins[0]]));
    const after = before.insertIdentity(0, ZXNodeType.X, pins[0]);
    const [a,b] = after.edges;
    assert.deepEqual([...curveForEdge(after,a.id), ...curveForEdge(after,b.id).slice(1)], curveForEdge(before,0));
  });

  it("releasing one pin leaves every other pin fixed throughout the motion", () => {
    pins.forEach((pin, i) => {
      const grab = R.grabWire(wire, 0, pin.shift(0.01, 0), 0.05);
      const held = R.tugged(grab, end);
      const release = R.releaseMove(held, grab);
      check(wire, release, "yank");
      assert.deepEqual(release.graph.edge(0)!.points, pins.filter((_, j) => i !== j));
      for (const t of [0, 0.25, 0.5, 0.99]) {
        const curve = R.frameAt(release.motion, t).releasedWire!.curve;
        pins.forEach((p, j) => {
          if (i !== j) assert.deepEqual(curve[(j + 1) * 3], p);
        });
      }
      assert.isEmpty(R.tidyAfter(release, only("fusion"), true), "a later lesson must keep the other pins");
    });
  });

  it("a hold moves the chosen pin, even across other spans", () => {
    const grab = R.grabWire(wire, 0, pins[1], 0.05);
    assert.deepEqual(R.tugged(grab, end).edge(0)!.points, [pins[0], end, pins[2]]);
    assert.deepEqual(wire.edge(0)!.points, pins);
  });

  it("a new pin belongs on the span that was picked up, and a quick pull leaves no new pin", () => {
    const curve = curveForEdge(wire, 0);
    for (let i = 0; i <= pins.length; i++) {
      const grab = R.grabWire(wire, 0, wirePointAt(curve, (i + 0.5) / (pins.length + 1)), 0.05);
      const held = R.tugged(grab, end);
      assert.deepEqual(held.edge(0)!.points, [...pins.slice(0, i), end, ...pins.slice(i)]);
      const release = R.releaseMove(held, grab);
      assert.strictEqual(release.graph, wire);
      check(wire, release, "yank");
    }
  });

  it("the last pin releases back onto the original straight wire, parallel bow or loop", () => {
    const [parallel] = build({ a: ["Z"], b: ["X"] }, [["a", "b"], ["a", "b"]]);
    const [loop] = build({ a: ["Z"] }, [["a", "a"]]);
    for (const g of [straight, parallel, loop]) {
      const curve = curveForEdge(g, 0);
      const held = R.tugged(R.grabWire(g, 0, wirePointAt(curve, 0.5), 0.05), end);
      const pulled = curveForEdge(held, 0);
      assert.deepEqual(pulled[3], end);
      if (g === loop) assert.notDeepEqual(wirePointAt(pulled, 0.25), wirePointAt(pulled, 0.75));
      const release = R.releaseMove(held, R.grabWire(held, 0, end, 0.05));
      check(g, release, "yank");
      const target = release.motion.release!.to;
      for (const t of [0, 0.25, 0.5, 0.75]) {
        const a = wirePointAt(target, t), b = wirePointAt(curve, t);
        assert.closeTo(a.x, b.x, 1e-9);
        assert.closeTo(a.y, b.y, 1e-9);
      }
    }
  });
});

describe("One gesture, several rules", () => {
  it("colour change puts a separate box on each parallel wire", () => {
    const [start, n] = build({ z: ["Z"], x: ["X"] }, [["z", "x"], ["x", "z"]]);
    const g = start.updateNodeData(n.z, d => d.setCoord(new Coord(-2, 0)))
      .updateNodeData(n.x, d => d.setCoord(new Coord(2, 0)));
    const change = R.colourChangeMove(g, n.z)!;
    check(g, change, "colour");
    const boxes = change.graph.nodes.filter(d => d.type === ZXNodeType.Hadamard);
    assert.equal(boxes.length, 2);
    const ys = boxes.map(d => d.coord.y);
    assert.isBelow(Math.min(...ys), -0.3);
    assert.isAbove(Math.max(...ys), 0.3);
  });

  it("removing an identity releases its bend but keeps the pins on either side", () => {
    const [start, n] = build({ i: ["B"], a: ["Z"], o: ["B"] }, [["a", "i"], ["o", "a"]]);
    const left = new Coord(0.6, -1.5), right = new Coord(2.4, 1.1);
    const g = start.updateEdgeData(0, e => e.setPoints([left])).updateEdgeData(1, e => e.setPoints([right]));
    const identity = R.removeIdentityMove(g, n.a)!;
    const [settle] = R.tidyAfter(identity, all, true);
    check(identity.graph, settle, "yank");
    assert.deepEqual(settle.graph.edges[0].points, [left, right]);
    const plain = R.removeIdentityMove(start, n.a)!;
    assert.isEmpty(R.tidyAfter(plain, all, true)[0].graph.edges[0].points);
  });

  it("double-tapping an identity spider offers colour change and removal when both are allowed", () => {
    const [g, n] = build({ i: ["B"], o: ["B"], a: ["Z"] }, [["i", "a"], ["a", "o"]]);
    assert.deepEqual(R.tapChoices(g, n.a, all).map(c => c.rule), ["colour", "identity"]);
    assert.deepEqual(R.tapChoices(g, n.a, only("identity")).map(c => c.rule), ["identity"]);
    assert.deepEqual(R.tapChoices(g, n.a, only("colour")).map(c => c.rule), ["colour"]);
    for (const c of R.tapChoices(g, n.a, all)) check(g, c.move, c.rule);
  });

  it("double-tapping any other spider only ever changes its colour", () => {
    const [g, n] = build({ i: ["B"], j: ["B"], o: ["B"], a: ["Z"] }, [["i", "a"], ["j", "a"], ["a", "o"]]);
    assert.deepEqual(R.tapChoices(g, n.a, all).map(c => c.rule), ["colour"]);
  });

  it("dragging a bare leg onto a spider is copy, never square popping in disguise", () => {
    const [g, n] = build({ o: ["B"], p: ["B"], s: ["X"], a: ["Z"] }, [["s", "a"], ["a", "o"], ["a", "p"]]);
    assert.deepEqual(R.dropChoices(g, n.s, n.a, all).map(c => c.rule), ["copy"]);
    assert.deepEqual(R.dropChoices(g, n.s, n.a, only("bialgebra")), []);
  });

  it("one line chops every doubled pair of wires it crosses", () => {
    const [initial, n] = build(
      { i: ["B"], o: ["B"], j: ["B"], p: ["B"], a: ["Z"], b: ["X"], c: ["X"], d: ["Z"] },
      [["i", "a"], ["a", "b"], ["a", "b"], ["b", "o"], ["j", "c"], ["c", "d"], ["c", "d"], ["c", "d"], ["d", "p"]]
    );
    let g = initial;
    const at = (name: string, x: number, y: number) => { g = g.updateNodeData(n[name], d => d.setCoord(new Coord(x, y))); };
    at("a", 0, 2); at("b", 4, 2); at("c", 0, -2); at("d", 4, -2);
    const r = R.cutMove(g, [new Coord(2, 4), new Coord(2, -4)], all);
    assert.equal(r?.kind, "move");
    if (r?.kind === "move") {
      check(g, r.move, "hopf");
      assert.equal(r.move.graph.edgesBetween(n.a, n.b).length, 0);
      assert.equal(r.move.graph.edgesBetween(n.c, n.d).length, 1, "three wires leave one");
      assert.equal(r.move.motion.falling.length, 4);
    }
  });
});

describe("Cutting and circling", () => {
  it("a cut across two wires between a Z and an X spider is Hopf", () => {
    const [initial, n] = build({ i: ["B"], o: ["B"], a: ["Z"], b: ["X"] }, [["i", "a"], ["a", "b"], ["a", "b"], ["b", "o"]]);
    const g = initial.updateNodeData(n.a, d => d.setCoord(new Coord(0, 0))).updateNodeData(n.b, d => d.setCoord(new Coord(4, 0)));
    const r = R.cutMove(g, [new Coord(2, 2), new Coord(2, -2)], all);
    assert.equal(r?.kind, "move");
    if (r?.kind === "move") {
      check(g, r.move, "hopf");
      assert.equal(r.move.graph.edgesBetween(n.a, n.b).length, 0);
    }
    assert.isUndefined(R.cutMove(g, [new Coord(2, 2), new Coord(2, -2)], only("fusion")));
  });

  it("a cut across one wire does nothing; double-tapping the wire offers what can go on it", () => {
    const [initial, n] = build({ i: ["B"], o: ["B"] }, [["i", "o"]]);
    const g = initial.updateNodeData(n.i, d => d.setCoord(new Coord(0, 0))).updateNodeData(n.o, d => d.setCoord(new Coord(4, 0)));
    assert.isUndefined(R.cutMove(g, [new Coord(2, 1), new Coord(2, -1)], all));
    const offered = R.wireChoices(g, 0, new Coord(2, 0), all);
    assert.deepEqual(offered.map(c => c.kind), ["Z", "X", "HH"]);
    for (const c of offered) check(g, c.move, c.rule);
    assert.deepEqual(R.wireChoices(g, 0, new Coord(2, 0), only("hadamard")).map(c => c.kind), ["HH"]);
  });

  it("the split preview keeps each parallel wire easy to reach and leaves pins alone", () => {
    const [initial, n] = build({ a: ["X", 45], b: ["Z"], c: ["Z"] },
      [["a", "b"], ["b", "a"], ["a", "b"], ["c", "a"], ["a", "a"]]);
    const pin = new Coord(0, 1.7);
    const g = initial.updateEdgeData(3, e => e.setPoints([pin]));
    const s = R.startSplit(g, n.a);
    const changed = { ...s, moving: [0, 3], quarters: 3 };
    for (const [w, h] of [[320, 150], [360, 300], [1000, 450]]) {
      const view = splitView(g, s, w, h);
      const after = splitView(g, changed, w, h);
      assert.equal(view.handles.size, 4, "self-loops stay attached");
      assert.deepEqual(after.handles, view.handles);
      const scale = splitScene.scale;
      const points = Array.from(view.handles.values());
      for (const [key, grip] of view.handles) {
        const curve = curveForEdge(view.graph, key);
        const source = view.graph.edge(key)!.source;
        const atSource = source === n.a || source === g.freshNodeId;
        const oriented = (path: Coord[]) => atSource ? path : [...path].reverse();
        const rest = oriented(curve);
        assert.deepEqual(rest[6], grip);
        for (const beat of [0, Math.PI]) {
          const pose = oriented(swayWire(curve, atSource, view.radius, beat));
          assert.deepEqual(pose[0], rest[0], "the wire stays on its spider");
          assert.deepEqual(pose.slice(5), rest.slice(5), "the grip, pins and far end stay still");
          assert.notDeepEqual(pose[1], rest[1], "the tip sways");
          assert.isAtMost(Math.hypot(pose[1].x-rest[1].x,pose[1].y-rest[1].y), view.radius*.25);
        }
      }
      for (const [i, p] of points.entries()) {
        assert.isAtMost(Math.abs(p.x) * scale + 20, w / 2);
        assert.isAtMost(Math.abs(p.y) * scale + 20, h / 2);
        for (const q of [view.a, view.b]) {
          assert.isAtLeast((Math.hypot(q.x - p.x, q.y - p.y) - view.radius) * scale, 20);
        }
        for (const q of points.slice(i+1)) assert.isAtLeast(Math.hypot(q.x - p.x, q.y - p.y) * scale, 40);
      }
    }
    const m = R.splitMove(g, changed)!;
    check(g, m, "fusion");
    assert.equal(m.graph.node(n.a)!.phasePiLabel, "3π/4");
    assert.equal(m.graph.node(g.freshNodeId)!.phasePiLabel, "3π/2");
    assert.deepEqual(m.graph.edges.map(e => e.points), [[], [], [], [pin], [], []]);
    assert.equal(m.graph.edge(3)!.target, g.freshNodeId);
    assert.equal(m.graph.edge(4)!.source, n.a);
    const start = R.frameAt(m.motion, 0);
    assert.isTrue(start.graph.node(g.freshNodeId)!.coord.equals(g.node(n.a)!.coord));
    assert.equal(start.nodes.get(g.freshNodeId)!.scale, 0);
  });

  it("ignores cuts through one spider and allows any wire and phase sharing from a tap", () => {
    const [initial, n] = build(
      { i: ["B"], j: ["B"], o: ["B"], p: ["B"], a: ["Z", 90] },
      [["i", "a"], ["j", "a"], ["a", "o"], ["a", "p"]]
    );
    let g = initial;
    const at = (name: string, x: number, y: number) => { g = g.updateNodeData(n[name], d => d.setCoord(new Coord(x, y))); };
    at("a", 0, 0); at("i", -2, 1); at("j", -2, -1); at("o", 2, 1); at("p", 2, -1);
    const r = R.cutMove(g, [new Coord(0.05, 1.5), new Coord(-0.05, -1.5)], all);
    assert.isUndefined(r);
    const split = R.startSplit(g, n.a);
    assert.equal(split.moving.length, 2);
    assert.equal(split.quarters, 0);
    const wires = g.incidentEdges(n.a).map(e => e.id);
    for (let quarters = 0; quarters < 4; quarters++) {
      for (let share = 0; share < 1 << wires.length; share++) {
        const moving = wires.filter((_, k) => (share >> k) & 1);
        const m = R.splitMove(g, { ...split, moving, quarters });
        check(g, m, "fusion");
        assert.equal(m!.graph.degree(R.splitNewNode(g)), moving.length + 1);
      }
    }
    assert.isUndefined(R.cutMove(g, [new Coord(0.05, 1.5), new Coord(-0.05, -1.5)], only("hopf")));
  });

  it("boxes brought together by a rewrite cancel by themselves; boxes put there on purpose stay", () => {
    const [g, n] = build(
      { i: ["B"], o: ["B"], h: ["H"], a: ["Z"], k: ["H"] },
      [["i", "h"], ["h", "a"], ["a", "k"], ["k", "o"]]
    );
    const gone = R.doubleClickMove(g, n.a, only("identity"))!;
    const after = R.tidyAfter(gone, all, true);
    assert.equal(after[0].rule, "hadamard");
    const end = after[after.length - 1].graph;
    assert.equal(end.nodes.filter(d => d.type === ZXNodeType.Hadamard).length, 0);
    assert.isTrue(sameMeaning(g, end));
    assert.isTrue(end.edges.every(e => e.points.length === 0), "and the wire settles straight");

    const [w] = build({ i: ["B"], o: ["B"] }, [["i", "o"]]);
    const put = R.wireChoices(w, 0, new Coord(1, 0), only("hadamard"))[0].move;
    assert.deepEqual(R.tidyAfter(put, all, true), []);
  });

  it("a cut through a Z and an X spider joins them with two wires", () => {
    const [initial, n] = build({ i: ["B"], o: ["B"], a: ["Z"], b: ["X"] }, [["i", "a"], ["b", "o"]]);
    const g = initial.updateNodeData(n.a, d => d.setCoord(new Coord(0, 0))).updateNodeData(n.b, d => d.setCoord(new Coord(2, 0)));
    const r = R.cutMove(g, [new Coord(-0.5, 0.05), new Coord(2.5, -0.05)], all);
    assert.equal(r?.kind, "move");
    if (r?.kind === "move") check(g, r.move, "hopf");
  });

  it("a loop drawn too wide still pops the one square inside it; with two squares inside it does nothing", () => {
    const root = new URL("../website/", import.meta.url);
    const bank = JSON.parse(readFileSync(new URL("course/graphs.json", root), "utf8"));
    const spec = lessonFromJSON("x", bank["PQS_BIALGEBRA_23"]);
    const g = spec.start;
    const everything = g.nodes.map(n => n.id);
    const m = R.lassoMove(g, everything, all);
    check(g, m, "bialgebra");
    // a ladder of three rungs holds two squares that share a side
    const [h, n] = build(
      { i: ["B"], j: ["B"], o: ["B"], p: ["B"], a: ["Z"], b: ["X"], c: ["Z"], d: ["X"], e: ["Z"], f: ["X"] },
      [["i", "a"], ["a", "b"], ["b", "c"], ["c", "o"], ["j", "d"], ["d", "e"], ["e", "f"], ["f", "p"], ["a", "d"], ["b", "e"], ["c", "f"]]
    );
    assert.isUndefined(R.lassoMove(h, [n.a, n.b, n.c, n.d, n.e, n.f], all));
    check(h, R.lassoMove(h, [n.a, n.b, n.d, n.e], all), "bialgebra");
  });

  it("tells a loop from a cut", () => {
    const loop: Coord[] = [];
    for (let i = 0; i <= 20; i++) loop.push(new Coord(Math.cos((i / 20) * 6.2), Math.sin((i / 20) * 6.2)));
    assert.isTrue(R.isLoop(loop));
    assert.isFalse(R.isLoop([new Coord(0, 0), new Coord(1, 0), new Coord(2, 0)]));
    assert.isTrue(R.insideLoop(loop, new Coord(0.1, 0.1)));
    assert.isFalse(R.insideLoop(loop, new Coord(3, 0)));
  });
});

describe("Course exercises", () => {
  const root = new URL("../website/", import.meta.url);
  const bank: { [id: string]: LessonJSON } = JSON.parse(readFileSync(new URL("course/graphs.json", root), "utf8"));

  it("every exercise loads, and its start and goal mean the same thing", () => {
    let count = 0;
    for (const id of Object.keys(bank)) {
      const spec = lessonFromJSON(id, bank[id]);
      assert.isAtLeast(spec.goals.length, 1, id);
      assert.isTrue(graphsMatch(spec.start, spec.start), id);
      for (const goal of spec.goals) {
        if (spec.start.numEdges <= 16 && goal.numEdges <= 16) {
          assert.isTrue(sameMeaning(spec.start, goal), `${id}: start and goal differ in meaning`);
        }
      }
      count++;
    }
    assert.isAtLeast(count, 40);
  });

  it("boundaries keep their ids from start to goal", () => {
    const spec = lessonFromJSON("E05", bank["E05"]);
    const ids = (g: Graph) => g.nodes.filter(n => n.type === ZXNodeType.Boundary).map(n => n.id).sort().join();
    assert.equal(ids(spec.start), ids(spec.goals[0]));
  });

  it("a yanking exercise is solved only once the wires are straight", () => {
    const spec = lessonFromJSON("E01", bank["E01"]);
    assert.isTrue(spec.straight);
    assert.isFalse(isSpecSolved(spec, spec.start));
    let g = spec.start;
    for (const e of g.edges) g = g.straightenEdge(e.id);
    assert.isTrue(isSpecSolved(spec, g));
  });

  it("matching notices a missing wire or a wrong phase", () => {
    const [g, n] = build({ i: ["B"], o: ["B"], a: ["Z", 90], b: ["X"] }, [["i", "a"], ["a", "b"], ["a", "b"], ["b", "o"]]);
    assert.isTrue(graphsMatch(g, g));
    assert.isFalse(graphsMatch(g, g.removeEdges([1])));
    assert.isFalse(graphsMatch(g, g.updateNodeData(n.a, d => d.setPhase(180))));
    assert.isFalse(graphsMatch(g, g.updateNodeData(n.b, d => d.setType(ZXNodeType.Z))));
  });
});

// ---------- can each exercise in the lessons be done with the rules it allows? ----------

// Every move that does not need a place to be chosen: the simplifying direction
// of each rule, plus bialgebra and the pi push.
function movesFrom(g: Graph, rules: R.Rules): R.Move[] {
  const out: (R.Move | undefined)[] = [];
  const spiders = g.nodes.filter(n => n.type === ZXNodeType.Z || n.type === ZXNodeType.X);
  for (const e of g.edges) {
    const a = g.node(e.source)!;
    const b = g.node(e.target)!;
    if (a.id === b.id) continue;
    if (rules.has("fusion") && a.type === b.type && g.isSpider(a.id)) out.push(R.fuseMove(g, a.id, b.id));
    if (rules.has("hadamard") && a.type === ZXNodeType.Hadamard && b.type === ZXNodeType.Hadamard) {
      out.push(R.cancelHadamardsMove(g, a.id, b.id));
    }
    if (rules.has("hopf")) out.push(R.hopfMove(g, a.id, b.id));
    if (rules.has("bialgebra") && g.numNodes <= 12 && g.degree(a.id) >= 2 && g.degree(b.id) >= 2) {
      out.push(R.bialgebraMove(g, a.id, b.id));
    }
    if (rules.has("pi")) out.push(R.pushPiMove(g, a.id, b.id), R.pushPiMove(g, b.id, a.id));
  }
  for (const n of spiders) {
    if (rules.has("identity")) out.push(R.removeIdentityMove(g, n.id));
    if (rules.has("colour")) out.push(R.colourChangeMove(g, n.id));
    if (rules.has("copy")) out.push(R.copyMove(g, n.id));
  }
  if (rules.has("bialgebra")) {
    const ids = spiders.map(n => n.id);
    const pick = (from: number, chosen: number[]) => {
      if (chosen.length >= 3) out.push(R.bialgebraReverseMove(g, chosen));
      if (chosen.length === 5) return;
      for (let i = from; i < ids.length; i++) pick(i + 1, [...chosen, ids[i]]);
    };
    pick(0, []);
  }
  return out.filter((m): m is R.Move => m !== undefined);
}

function shape(g: Graph): string {
  const name = (id: number) => {
    const n = g.node(id)!;
    return n.type === ZXNodeType.Boundary ? `b${id}` : `${n.type}${n.phase ? n.phase.join("/") : ""}`;
  };
  return g.nodes
    .map(n => `${name(n.id)}:${g.incidentEdges(n.id).map(e => name(g.otherEnd(e, n.id))).sort().join(",")}`)
    .sort()
    .join(";");
}

// Smallest diagrams first, so that a search does not drown in the diagrams
// that bialgebra grows.
function solvable(spec: ReturnType<typeof lessonFromJSON>, limit: number = 30000): number | undefined {
  const rules = new Set(spec.rules);
  const buckets = new Map<number, { g: Graph; depth: number }[]>();
  const push = (g: Graph, depth: number) => {
    const size = g.numNodes + g.numEdges;
    if (!buckets.has(size)) buckets.set(size, []);
    buckets.get(size)!.push({ g, depth });
  };
  const seen = new Set([shape(spec.start)]);
  const ceiling = spec.start.numNodes + 2;
  push(spec.start, 0);
  for (let visited = 0; visited < limit; visited++) {
    const sizes = Array.from(buckets.keys()).filter(k => buckets.get(k)!.length > 0);
    if (sizes.length === 0) return undefined;
    const { g, depth } = buckets.get(Math.min(...sizes))!.shift()!;
    if (isSpecSolved(spec, g)) return depth;
    for (const m of movesFrom(g, rules)) {
      if (m.graph.numNodes > ceiling) continue;
      const key = shape(m.graph);
      if (seen.has(key)) continue;
      seen.add(key);
      push(m.graph, depth + 1);
    }
  }
  return undefined;
}

describe("Lesson exercises", () => {
  const root = new URL("../website/", import.meta.url);
  const bank: { [id: string]: LessonJSON } = JSON.parse(readFileSync(new URL("course/graphs.json", root), "utf8"));
  const slides = readFileSync(new URL("slides.html", root), "utf8");
  const stages = Array.from(slides.matchAll(/data-zx-exercise data-lesson-id="([^"]+)"(?: data-rules="([^"]+)")?/g));
  let originals: { [id: string]: LessonJSON } = {};
  before(async () => {
    originals = (await import(new URL("original-exercises.js", root).href)).originalExercises;
  });
  const specFor = (id: string, rules?: string) => {
    const json = originals[id] ?? bank[id];
    assert.isDefined(json, id);
    return lessonFromJSON(id, rules ? { ...json, rules: rules.split(" ") } : json);
  };

  it("there are fifteen of them", () => assert.equal(stages.length, 15));

  it("opens every hand-drawn wire in the editor with exactly the handles from the illustration", () => {
    let count = 0;
    for (const [id, { start }] of Object.entries(originals)) {
      const g = specFor(id).start;
      for (const [key, path] of Object.entries(start.curves ?? {})) {
        const spans = (Array.isArray(path[0][0]) ? path : [path]) as C[][];
        const expected = [spans[0][0], ...spans.flatMap(span => span.slice(1))];
        const curve = curveForEdge(g, Number(key));
        const actual = curve.map(p => [Math.round(300+60*p.x), Math.round(200-60*p.y)]);
        assert.deepEqual(actual, expected, id + " wire " + key);
        assert.lengthOf(g.edge(Number(key))!.points, spans.length - 1);
        count++;
      }
    }
    assert.equal(count, 22);
  });

  it("frames the outside of each arch even when every spider lies on a single row", () => {
    const g = specFor("image-022").start;
    const [left, bottom, right, top] = drawingBounds(g);
    for (const e of g.edges) {
      const curve = curveForEdge(g, e.id);
      for (let k = 0; k <= 100; k++) {
        const p = wirePointAt(curve, k/100);
        assert.isTrue(left <= p.x && p.x <= right);
        assert.isTrue(bottom <= p.y && p.y <= top);
      }
    }
    assert.isAbove(top-bottom, 2.9);
  });

  it("fans out the steep crossed leads, eases diagonals and keeps rows and columns straight", () => {
    const [g, n] = build({a:["Z"], b:["X"], c:["B"]}, [["a","b"], ["a","c"]]);
    const at = (x: number, y: number) => g.updateNodeData(n.a, d=>d.setCoord(new Coord(0,0)))
      .updateNodeData(n.b, d=>d.setCoord(new Coord(x,y)))
      .updateNodeData(n.c, d=>d.setCoord(new Coord(x,y)));
    for (const x of [2,-2]) for (const y of [5,-5]) {
      const lead = curveForEdge(at(x,y),1);
      assert.isAbove(lead[1].x/x, .35);
      assert.isBelow(lead[1].y/y, .25);
      assert.isBelow(lead[1].x/x, lead[2].x/x);
    }
    const [a,p,q,b] = curveForEdge(at(2,2),0);
    assert.isAbove(p.x,p.y);
    assert.closeTo(p.x-a.x,b.x-q.x,1e-9);
    assert.closeTo(p.y-a.y,b.y-q.y,1e-9);
    assert.isTrue(curveForEdge(at(2,0),0).every(p=>p.y===0));
    assert.isTrue(curveForEdge(at(0,2),0).every(p=>p.x===0));
  });

  it("offers the learner's own square after a detour, and follows both halves of the final proof", () => {
    const spec = specFor("image-022", "bialgebra fusion identity copy");
    const rules = new Set(spec.rules);
    assert.isUndefined(lessonHint(spec, spec.start, [], false));
    for (const branch of [1,2]) for (const first of [4,5]) {
      const history = [spec.start];
      const at = new Coord(0,1);
      const inserted = R.insertIdentityMove(spec.start, branch, ZXNodeType.Z, at)!.graph;
      history.push(inserted);
      let g = R.insertIdentityMove(inserted, inserted.edgesBetween(4,3)[0].id, ZXNodeType.X, at)!.graph;
      const step = (pattern: RegExp) => {
        assert.isUndefined(lessonHint(spec,g,history,false), "early help stays out of the way");
        assert.match(lessonHint(spec,g,history,true)!.text,pattern);
        history.push(g);
      };
      step(/both wires/);
      g = g.updateNodeData(4,n => n.setCoord(n.coord.shift(.4,1)));
      step(/both wires/);
      const off = R.splitMove(g,{...R.startSplit(g,first),moving:[g.incidentEdges(first)[0].id]})!.graph;
      const help = lessonHint(spec,off,history,false)!;
      assert.equal(help.previous,g);
      assert.match(help.back!,/square/);
      assert.isUndefined(lessonHint(spec,spec.start,[...history,off],false));
      assert.isUndefined(lessonHint(spec,inserted,[...history,off,spec.start],false));
      g=R.splitMove(g,{...R.startSplit(g,first),moving:[]})!.graph;
      step(/third leg/);
      g=R.splitMove(g,{...R.startSplit(g,9-first),moving:[]})!.graph;
      step(/pop the square/);
      const undone = R.fuseMove(g,first,6)!.graph;
      assert.equal(lessonHint(spec,undone,history,false)!.previous,g);
      g=R.dropMove(g,first,first===4?3:2,rules)!.graph;
      step(/copy rule/);
      const wrong = R.bialgebraMove(g,8,9)!.graph;
      assert.equal(lessonHint(spec,wrong,history,false)!.previous,g);
      g=R.copyMove(g,6)!.graph;
      step(/copies/);
      const match = g.edges.find(e => g.isSpider(e.source) && g.node(e.source)!.type===g.node(e.target)!.type)!;
      g=R.fuseMove(g,match.source,match.target)!.graph;
      step(/last copy/);
      g=R.copyMove(g,7)!.graph;
      assert.isTrue(isSpecSolved(spec,g));
      assert.isUndefined(lessonHint(spec,g,history,true));
    }
  });

  it("suggests fusing after a second push and accepts either order without Copy", () => {
    const spec=specFor("image-021","bialgebra fusion hopf identity");
    const open = R.bialgebraMove(spec.start,3,4)!.graph;
    const doubled = R.bialgebraMove(open,6,8)!.graph;
    const hint = lessonHint(spec,doubled,[spec.start,open],false)!;
    assert.equal(hint.previous,open);
    assert.match(hint.text,/Fuse them/);
    for (const [a,b,c,d] of [[2,7,5,8],[5,8,2,7]]) {
      const one=R.fuseMove(open,b,a)!.graph;
      const two=R.fuseMove(one,d,c)!.graph;
      assert.match(lessonHint(spec,one,[open],true)!.text,/hanging/);
      assert.match(lessonHint(spec,two,[open,one],true)!.text,/double-click/);
      const triangle=R.removeIdentityMove(two,b)!.graph;
      assert.match(lessonHint(spec,triangle,[two],true)!.text,/same colour/);
      const pair=R.fuseMove(triangle,d,d===8?9:6)!.graph;
      assert.match(lessonHint(spec,pair,[triangle],true)!.text,/leg chop/);
    }
  });

  it("the four copied π states finish on four distinct output rows", () => {
    const spec = specFor("image-017", "copy fusion");
    let g = spec.start;
    for (const [a, b] of [[4, 5], [10, 6], [11, 7], [6, 8], [7, 9]]) {
      g = R.dropMove(g, a, b, new Set(spec.rules))!.graph;
    }
    assert.isTrue(isSpecSolved(spec, g));
    const states = g.nodes.filter(n => g.isSpider(n.id));
    assert.lengthOf(states, 4);
    for (const s of states) {
      assert.isTrue(s.isPi);
      assert.equal(s.coord.y, g.node(g.neighbours(s.id)[0])!.coord.y);
      for (const t of states) if (t !== s) assert.isAbove(Math.abs(t.coord.y - s.coord.y), 0.8);
    }
  });

  it("opens two distinct arcs in all six directions of fusion in the green triangle", () => {
    const g = specFor("image-006").start;
    for (const [a,b,c] of [[2,3,4],[3,4,2],[4,2,3]]) for (const [onto,from] of [[a,b],[b,a]]) {
      const move = R.fuseMove(g,onto,from)!;
      const mids = (t: number) => {
        const frame = R.frameAt(move.motion,t), current = frame.graph;
        const lanes = frame.lanes ?? wireLanes(current);
        return current.incidentEdges(c).filter(e=>[onto,from].includes(current.otherEnd(e,c))).map(e=>
          wirePointAt(wireCurve(e,current.node(e.source)!,current.node(e.target)!,lanes.get(e.id)),.5)
        ).sort((p,q)=>p.x-q.x);
      };
      const last = mids(.999), done = mids(1);
      assert.lengthOf(done,2);
      assert.isAbove(Math.hypot(done[0].x-done[1].x,done[0].y-done[1].y),.8);
      done.forEach((p,i)=>assert.isBelow(Math.hypot(p.x-last[i].x,p.y-last[i].y),.001));
    }
  });

  it("inserts a spider on the original arch and keeps every handle at an existing knot", () => {
    const g = specFor("image-022").start;
    const arch = curveForEdge(g,1);
    const cut = g.insertIdentity(1,ZXNodeType.Z,wirePointAt(arch,2/7));
    const [a,b] = cut.incidentEdges(g.freshNodeId);
    for (const [e,start,end] of [[a,0,2/7],[b,2/7,1]] as const) {
      assert.isEmpty(e.points);
      for (let k = 0; k < 20; k++) {
        const p = wirePointAt(curveForEdge(cut,e.id),k/20);
        const q = wirePointAt(arch,start+(end-start)*k/20);
        assert.closeTo(p.x,q.x,1e-9);
        assert.closeTo(p.y,q.y,1e-9);
      }
    }
    const pinned = specFor("image-003").start;
    for (const e of pinned.edges) for (const pin of e.points) {
      const before = curveForEdge(pinned,e.id);
      const placed = pinned.insertIdentity(e.id,ZXNodeType.X,pin);
      const [first,second] = placed.incidentEdges(pinned.freshNodeId);
      assert.deepEqual([...curveForEdge(placed,first.id),...curveForEdge(placed,second.id).slice(1)],before);
      const restored = placed.removeIdentity(pinned.freshNodeId);
      assert.deepEqual(curveForEdge(restored,first.id),before);
    }
  });

  it("either parallel wire can be used to prove Leg Chop without covering the other branch", () => {
    const spec = specFor("image-022", "bialgebra fusion identity copy");
    const rules = new Set(spec.rules);
    const clear = (g: Graph) => {
      const dots = g.nodes.filter(n => g.isSpider(n.id));
      for (const a of dots) for (const b of dots) {
        if (a.id < b.id) assert.isAtLeast(Math.hypot(a.coord.x - b.coord.x, a.coord.y - b.coord.y), 0.7);
      }
    };
    for (const wire of spec.start.edgesBetween(2, 3)) {
      let g = spec.start;
      const y = g.node(2)!.coord.y;
      const tap = wirePointAt(curveForEdge(g, wire.id), 0.34);
      g = R.insertIdentityMove(g, wire.id, ZXNodeType.Z, tap)!.graph;
      const first = g.node(4)!.coord;
      assert.equal(Math.sign(first.y - y), Math.sign(tap.y - y));
      assert.isAbove(Math.abs(first.y - y), 0.5);
      const next = g.edgesBetween(4, 3)[0].id;
      g = R.insertIdentityMove(g, next, ZXNodeType.X, wirePointAt(curveForEdge(g, next), 0.5))!.graph;
      for (const node of [4, 5]) {
        g = R.splitMove(g, { ...R.startSplit(g, node), moving: [] })!.graph;
        clear(g);
        // The opposite branch keeps its arch after insertion. Measure
        // distance to the visible wire, including where the arch returns.
        const dot = g.node(node + 2)!.coord;
        const other = g.edgesBetween(2,3)[0];
        const q = nearestOnWire(curveForEdge(g,other.id),dot).point;
        assert.isAbove(Math.hypot(dot.x-q.x,dot.y-q.y),.9);
      }
      g = R.lassoMove(g, [2, 3, 4, 5], rules)!.graph;
      clear(g);
      for (const [a, b] of [[6, 9], [11, 8], [7, 8]]) {
        g = R.dropMove(g, a, b, rules)!.graph;
        clear(g);
      }
      assert.isTrue(isSpecSolved(spec, g));
    }
  });

  it("each starting spider can split clear of its neighbours", () => {
    for (const [, id, rules] of stages) {
      const spec = specFor(id, rules);
      if (!spec.rules.includes("fusion")) continue;
      const g = spec.start;
      for (const node of g.nodeIds.filter(i => g.isSpider(i))) {
        const split = R.startSplit(g, node);
        const result = R.splitMove(g, split)!.graph;
        for (const half of [node, g.freshNodeId]) {
          const p = result.node(half)!.coord;
          for (const other of g.nodes) {
            if (other.id === node) continue;
            assert.isAtLeast(Math.hypot(p.x - other.coord.x, p.y - other.coord.y), 0.62, `${id} spider ${node}`);
          }
        }
      }
    }
  });

  // Exercises that allow every rule are searched with a few of them, which is enough.
  const plenty = "fusion hopf identity bialgebra";

  for (const [, id, rules] of stages) {
    if (id === "image-003" || id === "image-022" || id === "PQS_GADGET_SYMMETRY") continue;
    it(`${id} can be done with ${rules ?? "every rule"}`, function () {
      this.timeout(60000);
      const steps = solvable(specFor(id, rules ?? plenty));
      assert.isDefined(steps, `${id}: no way found from start to goal`);
    });
  }

  it("image-003 is done by straightening each wire", () => {
    const spec = specFor("image-003", "yank");
    let g = spec.start;
    assert.isFalse(isSpecSolved(spec, g));
    for (const e of spec.start.edges) g = R.yankMove(g, e.id)?.graph ?? g;
    assert.isTrue(isSpecSolved(spec, g));
  });

  it("each diagonal picks its own square in the ladder, in both directions", () => {
    const g = specFor("image-019").start;
    for (const ids of [[4, 5, 7, 8], [5, 6, 8, 9]]) {
      const expected = R.lassoMove(g, ids, all)!.graph;
      for (const side of g.squareSides(ids)!) {
        for (const [a, b] of [side, [...side].reverse()]) {
          const m = R.dropMove(g, a, b, all)!;
          assert.equal(m.rule, "bialgebra");
          assert.isDefined(m.motion.pop);
          assert.isUndefined(m.motion.passage);
          assert.deepEqual(m.graph, expected);
          assert.isUndefined(R.dropMove(g, a, b, only("fusion")));
        }
      }
    }
    assert.isUndefined(R.dropMove(g, 4, 6, all));
    assert.isUndefined(R.dropMove(g, 7, 9, all));
  });

  it("either colour identifies the full five-wire bialgebra", () => {
    const spec = specFor("PQS_BIALGEBRA_23");
    for (const [a, b] of [[5,6], [7,9], [7,8], [8,9]]) {
      const m = R.dropMove(spec.start, a, b, all)!;
      assert.equal(m.rule, "bialgebra");
      assert.isTrue(m.motion.passage!.reverse);
      assert.isTrue(isSpecSolved(spec, m.graph));
    }
  });

  it("either square in image-019 pops onto its top corners with the correct legs", () => {
    const g = specFor("image-019").start;
    const rules = only("bialgebra");
    // a b c    The two squares share the middle column.
    // d e f
    for (const [a, b, d, e] of [[4, 5, 7, 8], [5, 6, 8, 9]]) {
      const pop = R.lassoMove(g, [e, b, d, a], rules)!;
      check(g, pop, "bialgebra");
      const pair = pop.graph.nodes.filter(n => !g.hasNode(n.id));
      assert.equal(pair.length, 2);
      for (const [corner, opposite] of [[a, e], [b, d]]) {
        const at = g.node(corner)!.coord;
        const dot = pair.find(n => n.coord.equals(at))!;
        assert.notEqual(dot.type, g.node(corner)!.type);
        for (const old of [corner, opposite]) {
          const leg = g.incidentEdges(old).find(w => ![a,b,d,e].includes(g.otherEnd(w, old)))!;
          const outside = g.otherEnd(leg, old);
          assert.equal(pop.graph.otherEnd(pop.graph.edge(leg.id)!, outside), dot.id);
          for (const t of [0, 0.2, 0.45, 0.72, 0.99]) {
            const frame = R.frameAt(pop.motion, t);
            assert.isTrue(frame.graph.node(corner)!.coord.equals(at));
            assert.equal(frame.nodes.get(corner)!.scale, 1);
            const path = frame.curves!.get(leg.id)!;
            assert.isTrue(path[0].equals(g.node(outside)!.coord));
            assert.isTrue(path[path.length - 1].equals(at));
          }
        }
      }
      const tiny = g.mapNodeData(n => [a,b,d,e].includes(n.id) ? n.setCoord(new Coord(0, 0)) : n);
      const result = tiny.bialgebraReverse([a,b,d,e]);
      const [p, q] = pair.map(n => result.node(n.id)!.coord);
      assert.isAbove(Math.hypot(p.x - q.x, p.y - q.y), 1);
    }
  });

  it("the first fusion exercise finishes after four fusions in any order", () => {
    const stage = stages.find(([, id]) => id === "image-006")!;
    assert.equal(stage[2], "fusion");
    const spec = specFor(stage[1], stage[2]);
    const angles = spec.start.nodes.filter(n=>spec.start.isSpider(n.id)).map(n=>n.turns);
    assert.deepEqual(angles,[15/32,1/8,13/16,19/32,11/32,21/32]);
    assert.isTrue(angles.every(x=>!Number.isInteger(4*x)));
    assert.isTrue(spec.goals[0].nodes.every(n=>!n.phase));
    const rules = new Set(spec.rules);
    function tryFusions(g: Graph, count: number) {
      assert.equal(isSpecSolved(spec, g), count === 4);
      if (count === 4) return;
      let moves = 0;
      for (const id of g.nodeIds) {
        for (const target of R.dropTargets(g, id, rules)) {
          const move = R.dropMove(g, id, target, rules)!;
          assert.equal(move.rule, "fusion");
          tryFusions(move.graph, count + 1);
          moves++;
        }
      }
      assert.isAbove(moves, 0, "a sequence of spider fusions reached a dead end");
    }
    tryFusions(spec.start, 0);
  });

  // Hopf from square popping: put a spider on one wire, give it and its
  // neighbour a spare leg ending in a state, pop the square, copy, tidy up.
  it("image-022 can be done without the Hopf rule", () => {
    const spec = specFor("image-022", "bialgebra fusion identity copy");
    const rules = new Set(spec.rules);
    assert.isFalse(rules.has("hopf"));
    const at = new Coord(0, 2);
    let g = spec.start;
    const x = g.nodes.find(n => n.type === ZXNodeType.X)!.id;
    const z = g.nodes.find(n => n.type === ZXNodeType.Z)!.id;
    const wire = g.edgesBetween(x, z)[0];
    g = R.insertIdentityMove(g, wire.id, ZXNodeType.Z, at)!.graph;
    const q = g.nodes.find(n => n.type === ZXNodeType.Z && n.id !== z)!.id;
    const qz = g.edgesBetween(q, z)[0];
    g = R.insertIdentityMove(g, qz.id, ZXNodeType.X, at)!.graph;
    const p = g.nodes.find(n => n.type === ZXNodeType.X && n.id !== x)!.id;
    g = R.splitMove(g, { node: q, moving: [], quarters: 0, normal: new Coord(0, 1) })!.graph;
    g = R.splitMove(g, { node: p, moving: [], quarters: 0, normal: new Coord(0, 1) })!.graph;
    const states = g.nodes.filter(n => g.degree(n.id) === 1 && n.type !== ZXNodeType.Boundary).map(n => n.id);
    assert.equal(states.length, 2);
    const popped = R.lassoMove(g, [x, z, q, p], rules);
    assert.isDefined(popped, "the square should pop");
    assert.isTrue(sameMeaning(spec.start, popped!.graph));
    const steps = solvable({ ...spec, start: popped!.graph });
    assert.isDefined(steps, "copy, fusion and identity removal should finish it");
  });

  // A phase between two CNOTs becomes a phase gadget: fuse the controls, pull
  // the phase out on its own leg, split the control so the square has four
  // corners with one outside wire each, and pop it.
  it("PQS_GADGET_SYMMETRY can be done by pulling the phase out and popping the square", () => {
    const spec = specFor("PQS_GADGET_SYMMETRY");
    const rules = new Set(spec.rules);
    let g = spec.start;
    const phased = g.nodes.find(n => n.phase !== undefined)!.id;
    const [z1, z2] = g.nodes.filter(n => n.type === ZXNodeType.Z && n.phase === undefined).map(n => n.id);
    const xs = g.nodes.filter(n => n.type === ZXNodeType.X).map(n => n.id);
    g = R.dropMove(g, z2, z1, rules)!.graph; // fuse the two controls
    const control = g.hasNode(z1) ? z1 : z2;
    // Tap the new half once to put the whole phase out on its own leg.
    const pulled = R.splitMove(g, { node: phased, moving: [], quarters: 1, normal: new Coord(0, -1) })!;
    assert.isTrue(sameMeaning(g, pulled.graph));
    g = pulled.graph;
    assert.isUndefined(g.node(phased)!.phase);
    const toSquare = g.incidentEdges(control).filter(e => xs.includes(g.otherEnd(e, control))).map(e => e.id);
    g = R.unfuseMove(g, control, toSquare, new Coord(0, 0))!.graph;
    const corner = g.nodes.find(n => n.type === ZXNodeType.Z && n.id !== control && n.id !== phased && g.degree(n.id) === 3)!.id;
    const popped = R.lassoMove(g, [corner, phased, ...xs], rules);
    assert.isDefined(popped, "the square should pop");
    assert.isTrue(isSpecSolved(spec, popped!.graph));
  });
});

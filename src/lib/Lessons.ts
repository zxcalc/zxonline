import { Coord, EdgeData, NodeData, ZXNodeType } from "./Data";
import Graph from "./Graph";
import { ALL_RULES, RuleName } from "./Rewrites";
import { parseTurns } from "./Turns";

const SPIDER_FUSION_LESSON = "spider-fusion";
const IDENTITY_REMOVAL_LESSON = "identity-removal";
const YANKING_LESSON = "yanking";

function node(id: number, x: number, y: number, type: ZXNodeType, phase?: number): NodeData {
  let data = new NodeData().setId(id).setCoord(new Coord(x, y)).setType(type);
  if (phase !== undefined) {
    data = data.setPhase(phase);
  }
  return data;
}

function edge(id: number, source: number, target: number, bend?: number): EdgeData {
  let data = new EdgeData().setId(id).setSource(source).setTarget(target);
  if (bend !== undefined) {
    data = data.setBend(bend);
  }
  return data;
}

function bentEdge(id: number, source: number, target: number, points: [number, number][]): EdgeData {
  return new EdgeData()
    .setId(id)
    .setSource(source)
    .setTarget(target)
    .setPoints(points.map(([x, y]) => new Coord(x, y)));
}

export function initialGraphForLesson(lessonId?: string): Graph | undefined {
  if (lessonId === YANKING_LESSON) {
    let graph = new Graph();

    [
      node(0, -4.0, 2.0, ZXNodeType.Boundary),
      node(1, -4.0, -2.0, ZXNodeType.Boundary),
      node(2, -2.0, 2.0, ZXNodeType.Boundary),
      node(3, -2.0, -2.0, ZXNodeType.Boundary),
      node(4, 0.0, 2.0, ZXNodeType.Boundary),
      node(5, 0.0, -2.0, ZXNodeType.Boundary),
    ].forEach((data) => {
      graph = graph.addNodeWithData(data);
    });

    // Two wires, each bent with routing points the learner shakes out.
    graph = graph.addEdgeWithData(
      bentEdge(0, 0, 1, [[-2.0,1.2],[-1.6, 0.0],[-2.0,-1.2]]) // bow
    );
    graph = graph.addEdgeWithData(
      bentEdge(1, 2, 3, [[0.0, 0.0]])              // single bow
    );
    graph = graph.addEdgeWithData(
      bentEdge(2, 4, 5, [[-2.2, 0.0]])             // single bow
    );

    return graph;
  } else if (lessonId === SPIDER_FUSION_LESSON) {
    let graph = new Graph();
    [
      node(0, -5.2, 2.65, ZXNodeType.Boundary),
      node(1, -5.2, 0.55, ZXNodeType.Boundary),
      node(2, -3.55, 0.55, ZXNodeType.Z).addPhase([15, 16]),
      node(3, -2.45, 1.9, ZXNodeType.Z).addPhase([1, 4]),
      node(4, -1.45, 0.25, ZXNodeType.Z).addPhase([13, 8]),
      node(5, -3.55, -1.55, ZXNodeType.Z).addPhase([19, 16]),
      node(6, 0.05, 0.25, ZXNodeType.X).addPhase([11, 16]),
      node(7, 0.9, -0.9, ZXNodeType.X).addPhase([21, 16]),
    ].forEach((data) => {
      graph = graph.addNodeWithData(data);
    });

    [
      edge(0, 0, 3, 18),
      edge(1, 1, 2),
      edge(2, 2, 3),
      edge(3, 2, 4, 28),
      edge(4, 3, 4),
      edge(5, 3, 6, -32),
      edge(6, 4, 6),
      edge(7, 2, 5),
      edge(8, 5, 7, 38),
      edge(9, 6, 7, -58),
    ].forEach((data) => {
      graph = graph.addEdgeWithData(data);
    });

    return graph;
  } else if (lessonId === IDENTITY_REMOVAL_LESSON) {
    let graph = new Graph();

    // Currently: boundary — id(Z,180) — id(X,0) — id(Z,180) — boundary
    [
      node(0, -5.0, 1.0, ZXNodeType.Boundary),
      node(1, 3.0, 1.0, ZXNodeType.Boundary),
      node(2, -3.0, 1.0, ZXNodeType.Z, 180),  
      node(3, 1.0, 1.0, ZXNodeType.Z, 180),
      node(4, -1.0, 2.0, ZXNodeType.X, 0),   
    ].forEach((data) => {
      graph = graph.addNodeWithData(data);
    });

    [
      edge(0, 0, 2),
      edge(1, 2, 4),
      edge(2, 4, 3),
      edge(3, 3, 1),
    ].forEach((data) => {
      graph = graph.addEdgeWithData(data);
    });

    return graph;
  } 
}

export function isLessonSolved(lessonId: string | undefined, graph: Graph): boolean {

  if (lessonId === YANKING_LESSON) {
    // Solved when the wires are all straight (no routing points) and the
    // diagram is intact (didn't just delete everything).
    if (graph.numEdges !== 3 || graph.numNodes !== 6) return false;
    return graph.edges.every((e) => e.points.length === 0);
  } else if (lessonId === SPIDER_FUSION_LESSON) {
    const zNodes = graph.nodes.filter((data) => data.type === ZXNodeType.Z);
    const xNodes = graph.nodes.filter((data) => data.type === ZXNodeType.X);
    const boundaries = graph.nodes.filter((data) => data.type === ZXNodeType.Boundary);

    if (
      graph.numNodes !== 4 ||
      graph.numEdges !== 5 ||
      zNodes.length !== 1 ||
      xNodes.length !== 1 ||
      boundaries.length !== 2 ||
      zNodes[0].phase !== undefined ||
      xNodes[0].phase !== undefined
    ) {
      return false;
    }

    const zId = zNodes[0].id;
    const xId = xNodes[0].id;
    const boundaryIds = new Set(boundaries.map((data) => data.id));
    let boundaryToZ = 0;
    let zToX = 0;

    for (const data of graph.edges) {
      const connectsZAndX =
        (data.source === zId && data.target === xId) ||
        (data.source === xId && data.target === zId);
      const connectsBoundaryAndZ =
        (boundaryIds.has(data.source) && data.target === zId) ||
        (boundaryIds.has(data.target) && data.source === zId);

      if (connectsZAndX) {
        zToX += 1;
      } else if (connectsBoundaryAndZ) {
        boundaryToZ += 1;
      } else {
        return false;
      }
    }
    return boundaryToZ === 2 && zToX === 3;
  } else if (lessonId === IDENTITY_REMOVAL_LESSON) {
    const hasNoIdentities = graph.nodes.every((d) => !isIdentitySpider(graph, d));
    if (!hasNoIdentities) return false;

    const zNodes = graph.nodes.filter((d) => d.type === ZXNodeType.Z);
    const xNodes = graph.nodes.filter((d) => d.type === ZXNodeType.X);
    const boundaries = graph.nodes.filter((d) => d.type === ZXNodeType.Boundary);

    // Expected solved structure: boundary — — boundary
    if (
      graph.numNodes !== 2 ||
      graph.numEdges !== 1 ||
      zNodes.length !== 0 ||
      xNodes.length !== 0 ||
      boundaries.length !== 2
    ) {
      return false;
    }


    const boundaryIds = new Set(boundaries.map((b) => b.id));
    let boundaryToB = 0;

    for (const e of graph.edges) {
      const bb =
        (boundaryIds.has(e.source) && boundaryIds.has(e.target));
      if (bb) boundaryToB += 1;
      else return false;
    }

    return boundaryToB === 1;
  }

  return false;
}

function isIdentitySpider(graph: Graph, data: NodeData): boolean {
  const isSpider = data.type === ZXNodeType.Z || data.type === ZXNodeType.X;
  if (!isSpider || data.phase !== undefined) {
    return false;
  }
  let degree = 0;
  for (const e of graph.edges) {
    if (e.source === data.id) degree += 1;
    if (e.target === data.id) degree += 1;
  }
  return degree === 2;
}

// ---------------------------------------------------------------------------
// Exercises described as data.
//
// The three lessons above are written into the editor. An exercise can also be
// handed to the editor from outside: where it starts, the diagram to reach, and
// the rules the learner may use on the way. Adding an exercise is then a matter
// of writing it down in the course, not of changing the editor.
//
// The learner can only change the diagram with the rules that are switched on,
// so every diagram they reach has been derived legally. The exercise is solved
// when that diagram is the goal: the same spiders, phases and wires, with every
// boundary where it was.
// ---------------------------------------------------------------------------


interface Hint<T> {
  after: number;
  text: string;
  steps?: { back: string; text: string; examples: T[] }[];
}

export interface LessonSpec {
  id: string;
  hint?: Hint<Graph>;
  start: Graph;
  goals: Graph[]; // reaching any one of these solves it
  rules: RuleName[];
  // for yanking exercises: the wires must also be pulled straight
  straight: boolean;
}

// A diagram as the course writes it (website/course/graphs.json and
// website/original-exercises.js): named boundaries and nodes, positions in a
// 600 x 400 picture, phases in quarter turns.
type Cubic = [[number,number], [number,number], [number,number], [number,number]];

export interface DiagramJSON {
  boundaries: string[];
  nodes: { [name: string]: [string, number | string] };
  edges: [string, string][];
  positions: { [name: string]: [number, number] };
  routing?: { [edgeIndex: string]: [number, number][] };
  curves?: Record<string,Cubic | Cubic[]>;
  viewBox?: number[];
}

export interface LessonJSON {
  start: DiagramJSON;
  hint?: Hint<Pick<DiagramJSON, "boundaries" | "nodes" | "edges">>;
  goal?: DiagramJSON;
  goalAlternatives?: DiagramJSON[];
  editorStart?: DiagramJSON;
  rules?: string[];
}

const PICTURE_SCALE = 60; // picture units per graph unit

function graphFromJSON(d: Omit<DiagramJSON, "positions"> & Partial<Pick<DiagramJSON, "positions">>): Graph {
  const [, , w, h] = d.viewBox && d.viewBox.length === 4 ? d.viewBox : [0, 0, 600, 400];
  const coord = ([x, y]: [number, number]) =>
    new Coord((x - w / 2) / PICTURE_SCALE, (h / 2 - y) / PICTURE_SCALE);
  const position = (name: string) => d.positions ? coord(d.positions[name]) : new Coord(0, 0);
  const type = (t: string): ZXNodeType =>
    t === "Z" ? ZXNodeType.Z : t === "X" ? ZXNodeType.X : t === "H" ? ZXNodeType.Hadamard : ZXNodeType.Boundary;

  // Boundaries are numbered first and in their listed order, so a boundary has
  // the same id in the start and in the goal.
  const ids = new Map<string, number>();
  let graph = new Graph();
  for (const name of d.boundaries) {
    ids.set(name, ids.size);
    graph = graph.addNodeWithData(node(ids.get(name)!, 0, 0, ZXNodeType.Boundary).setCoord(position(name)));
  }
  for (const name of Object.keys(d.nodes)) {
    const [t, phase] = d.nodes[name];
    ids.set(name, ids.size);
    let data = new NodeData().setId(ids.get(name)!).setCoord(position(name)).setType(type(t));
    // The lesson can use fractional quarter turns. Rounding each one to a
    // whole degree before fusion would leave a sliver at a blank target.
    if (typeof phase === "number" && phase % 4 !== 0) data = data.addPhase(parseTurns(String(phase / 4)));
    graph = graph.addNodeWithData(data);
  }
  d.edges.forEach(([a, b], i) => {
    let data = new EdgeData().setId(i).setSource(ids.get(a)!).setTarget(ids.get(b)!);
    const route = d.routing?.[String(i)];
    if (route && route.length > 0) data = data.setPoints(route.map(coord));
    const path = d.curves?.[i];
    if (path?.length) {
      const spans = (typeof path[0][0] === "number" ? [path] : path) as Cubic[];
      const curve = [coord(spans[0][0]), ...spans.flatMap(span => span.slice(1).map(coord))];
      const parallel = d.edges.some(([u,v],j) => i!==j && ((a===u && b===v) || (a===v && b===u)));
      data = data.setGuide({ path: curve, parallel });
    }
    graph = graph.addEdgeWithData(data);
  });
  return graph;
}

export function lessonFromJSON(id: string, json: LessonJSON): LessonSpec {
  const start = graphFromJSON(json.editorStart ?? json.start);
  const goals = [json.goal, ...(json.goalAlternatives ?? [])]
    .filter((g): g is DiagramJSON => g !== undefined)
    .map(graphFromJSON);
  const known = new Set<string>(ALL_RULES);
  const rules = (json.rules ?? ALL_RULES).filter((r): r is RuleName => known.has(r));
  return {
    id,
    start,
    goals,
    rules,
    hint: json.hint && {
      ...json.hint,
      steps: json.hint.steps?.map(step => ({ ...step, examples: step.examples.map(graphFromJSON) })),
    },
    straight: goals.some(goal => graphsMatch(start, goal)),
  };
}

function phaseKey(d: NodeData): string {
  return d.phase === undefined ? "" : `${d.phase[0]}/${d.phase[1]}`;
}

// The same diagram? Boundaries must match by id; every other node may be
// matched to any node of the same kind and phase, as long as the wires agree
// (including how many wires join each pair).
export function graphsMatch(a: Graph, b: Graph): boolean {
  if (a.numNodes !== b.numNodes || a.numEdges !== b.numEdges) return false;
  const selfLoops = (g: Graph, id: number) => g.incidentEdges(id).filter(e => e.isSelfLoop).length;
  const map = new Map<number, number>();
  const used = new Set<number>();

  const free: NodeData[] = [];
  for (const n of a.nodes) {
    if (n.type !== ZXNodeType.Boundary) {
      free.push(n);
      continue;
    }
    const m = b.node(n.id);
    if (m === undefined || m.type !== ZXNodeType.Boundary) return false;
    map.set(n.id, n.id);
    used.add(n.id);
  }
  // most-connected first, so a wrong pairing is found out early
  free.sort((p, q) => a.degree(q.id) - a.degree(p.id));
  const candidates = b.nodes.filter(n => n.type !== ZXNodeType.Boundary);

  const consistent = (n: NodeData, c: NodeData): boolean => {
    if (selfLoops(a, n.id) !== selfLoops(b, c.id)) return false;
    for (const [from, to] of map) {
      if (a.edgesBetween(n.id, from).length !== b.edgesBetween(c.id, to).length) return false;
    }
    return true;
  };

  const assign = (i: number): boolean => {
    if (i === free.length) return true;
    const n = free[i];
    for (const c of candidates) {
      if (used.has(c.id) || c.type !== n.type || phaseKey(c) !== phaseKey(n)) continue;
      if (a.degree(n.id) !== b.degree(c.id) || !consistent(n, c)) continue;
      map.set(n.id, c.id);
      used.add(c.id);
      if (assign(i + 1)) return true;
      map.delete(n.id);
      used.delete(c.id);
    }
    return false;
  };

  // wires between boundaries have to agree as well
  const boundaries = Array.from(map.keys());
  for (let i = 0; i < boundaries.length; i++) {
    for (let j = i; j < boundaries.length; j++) {
      if (
        a.edgesBetween(boundaries[i], boundaries[j]).length !==
        b.edgesBetween(boundaries[i], boundaries[j]).length
      ) {
        return false;
      }
    }
  }
  return assign(0);
}

export function isSpecSolved(spec: LessonSpec, graph: Graph): boolean {
  if (spec.goals.length === 0) return false;
  if (!spec.goals.some(goal => graphsMatch(graph, goal))) return false;
  return !spec.straight || graph.edges.every(e => e.points.length === 0);
}

export interface LessonHint {
  text: string;
  back?: string;
  previous?: Graph;
}

// Compare the wiring, including which boundary is which. The student's
// orientation, pin positions, choice of parallel wire and node IDs can vary.
// Only committed diagrams on the current undo branch count as progress.
export function lessonHint(spec: LessonSpec, graph: Graph, history: Graph[], unlocked: boolean): LessonHint | undefined {
  if (!spec.hint || isSpecSolved(spec, graph)) return;
  const { text, steps = [] } = spec.hint;
  const stage = (g: Graph) => steps.findIndex(step => step.examples.some(sample => graphsMatch(g, sample)));
  const current = stage(graph);
  if (steps.length && graph !== spec.start) {
    for (let i = history.length - 1; i >= 0; i--) {
      const previous = history[i];
      if (previous === spec.start || isSpecSolved(spec, previous)) break;
      const last = stage(previous);
      if (last < 0) continue;
      if (last > current) return { text: steps[last].text, back: steps[last].back, previous };
      break;
    }
  }
  if (unlocked) return { text: steps[current]?.text ?? text };
}

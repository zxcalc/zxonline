import { NodeData, EdgeData, GraphData, mapEquals, Coord , ZXNodeType } from "./Data";
import { moveForward, moveBackward, moveToFront, moveToBack } from "./util";
import { distToSegment } from "./geometry";
import { crossInside, curveForEdge, nearestOnWire, splitSpan, wirePointAt } from "./WireShape";

class Graph {
  private _graphData: GraphData = new GraphData();
  private _nodeData: Map<number, NodeData>;
  private _edgeData: Map<number, EdgeData>;
  private maxNodeId: number;
  private maxEdgeId: number;

  constructor(graph?: Graph) {
    this._graphData = graph?._graphData ?? new GraphData();
    this._nodeData = graph !== undefined ? graph._nodeData : new Map();
    this._edgeData = graph !== undefined ? graph._edgeData : new Map();
    this.maxNodeId = graph?.maxNodeId ?? -1;
    this.maxEdgeId = graph?.maxEdgeId ?? -1;
  }

  public get graphData(): GraphData {
    return this._graphData;
  }

  public get nodes(): NodeData[] {
    return Array.from(this._nodeData.values());
  }

  public get edges(): EdgeData[] {
    return Array.from(this._edgeData.values());
  }

  public node(id: number): NodeData | undefined {
    return this._nodeData.get(id);
  }

  public edge(id: number): EdgeData | undefined {
    return this._edgeData.get(id);
  }

  public get nodeIds(): number[] {
    return Array.from(this._nodeData.keys());
  }


  public get edgeIds(): number[] {
    return Array.from(this._edgeData.keys());
  }

  public get numNodes(): number {
    return this._nodeData.size;
  }

  public get numEdges(): number {
    return this._edgeData.size;
  }

  public hasNode(id: number): boolean {
    return this._nodeData.has(id);
  }

  public hasEdge(id: number): boolean {
    return this._edgeData.has(id);
  }

  public hasPoints(id: number): boolean {
    const edge = this._edgeData.get(id);
    return edge !== undefined && edge.points.length > 0;
  }

  public setGraphData(d: GraphData): Graph {
    const g = new Graph(this);
    g._graphData = d;
    return g;
  }

  public addNodeWithData(d: NodeData): Graph {
    const g = new Graph(this);
    g._nodeData = new Map(this._nodeData);
    g._nodeData.set(d.id, d);
    if (d.id > g.maxNodeId) {
      g.maxNodeId = d.id;
    }
    return g;
  }

  public addEdgeWithData(d: EdgeData): Graph {
    const g = new Graph(this);
    g._edgeData = new Map(this._edgeData);
    g._edgeData.set(d.id, d);
    if (d.id > g.maxEdgeId) {
      g.maxEdgeId = d.id;
    }
    return g;
  }

  public updateNodeData(id: number, fn: (data: NodeData) => NodeData): Graph {
    const node = this._nodeData.get(id);
    if (node) {
      const g = new Graph(this);
      g._nodeData = new Map(this._nodeData);
      g._nodeData.set(id, fn(node));
      return g;
    } else {
      return this;
    }
  }

  public setNodeData(id: number, data: NodeData): Graph {
    const g = new Graph(this);
    g._nodeData = new Map(this._nodeData);
    g._nodeData.set(id, data);
    return g;
  }

  public mapNodeData(fn: (data: NodeData) => NodeData): Graph {
    const g = new Graph(this);
    g._nodeData = new Map(this._nodeData);
    const keys = Array.from(g._nodeData.keys());
    for (const key of keys) {
      g._nodeData.set(key, fn(g._nodeData.get(key)!));
    }
    return g;
  }

  public updateEdgeData(id: number, fn: (data: EdgeData) => EdgeData): Graph {
    const edge = this._edgeData.get(id);
    if (edge) {
      const g = new Graph(this);
      g._edgeData = new Map(this._edgeData);
      g._edgeData.set(id, fn(edge));
      return g;
    } else {
      return this;
    }
  }

  public setEdgeData(id: number, data: EdgeData): Graph {
    const g = new Graph(this);
    g._edgeData = new Map(this._edgeData);
    g._edgeData.set(id, data);
    return g;
  }

  public mapEdgeData(fn: (data: EdgeData) => EdgeData): Graph {
    const g = new Graph(this);
    g._edgeData = new Map(this._edgeData);
    const keys = Array.from(g._edgeData.keys());
    for (const key of keys) {
      g._edgeData.set(key, fn(g._edgeData.get(key)!));
    }
    return g;
  }

  public edgeSourceData(id: number): NodeData | undefined {
    const edge = this._edgeData.get(id);
    if (edge) {
      return this._nodeData.get(edge.source);
    } else {
      return undefined;
    }
  }

  public edgeTargetData(id: number): NodeData | undefined {
    const edge = this._edgeData.get(id);
    if (edge) {
      return this._nodeData.get(edge.target);
    } else {
      return undefined;
    }
  }

  public removeNodes(nodes: Iterable<number>): Graph {
    const g = new Graph(this);
    g._nodeData = new Map(this._nodeData);
    g._edgeData = new Map(this._edgeData);
    const nodeSet = new Set(nodes);
    for (const n of nodeSet) {
      g._nodeData.delete(n);
    }

    for (const ed of g._edgeData.values()) {
      if (nodeSet.has(ed.source) || nodeSet.has(ed.target)) {
        g._edgeData.delete(ed.id);
      }
    }

    return g;
  }

  // Yank: straighten an edge by removing all its routing points. Pure geometry —
  // connectivity is unchanged. Embodies "only a wire's endpoints matter".
  public straightenEdge(edgeId: number): Graph {
    const e = this._edgeData.get(edgeId);
    if (e === undefined || e.points.length === 0) return this;
    return this.updateEdgeData(edgeId, d => d.setPoints([]));
  }

  // True if coord c (graph space) lies within `threshold` of edge `edgeId`'s
  // polyline (source → routing points → target). Used by shake-to-straighten.
  public isCoordNearEdge(edgeId: number, c: Coord, threshold: number): boolean {
    const e = this._edgeData.get(edgeId);
    if (e === undefined) return false;
    const src = this._nodeData.get(e.source);
    const tgt = this._nodeData.get(e.target);
    if (src === undefined || tgt === undefined) return false;

    const chain = [src.coord, ...e.points, tgt.coord];
    for (let i = 0; i < chain.length - 1; i++) {
      if (distToSegment(c, chain[i], chain[i + 1]) <= threshold) {
        return true;
      }
    }
    return false;
  }
  // Identity removal: a degree-2 Z/X spider with no phase is the identity on a
  // wire. Remove it and merge its two incident edges into a single edge between
  // its two neighbours, preserving routing points (the removed spider's
  // position becomes a routing point, so the wire keeps its shape). No-op if the
  // node isn't a phaseless degree-2 spider. Inverse of splitEdge.
  public removeIdentity(nodeId: number): Graph {
    const node = this._nodeData.get(nodeId);
    if (node === undefined) return this;

    // must be a Z or X spider with no phase
    const isSpider = node.type === ZXNodeType.Z || node.type === ZXNodeType.X;
    if (!isSpider || node.phase !== undefined) return this;

    // collect the edges incident to this node
    const incident = this.edges.filter(
      e => e.source === nodeId || e.target === nodeId
    );

    // must be exactly degree 2 (two distinct edges; reject self-loops which
    // would appear as a single edge with source===target)
    if (incident.length !== 2) return this;
    const [e1, e2] = incident;
    if (e1.isSelfLoop || e2.isSelfLoop) return this;

    // identify the two neighbours (the ends that aren't this node)
    const neighbour1 = e1.source === nodeId ? e1.target : e1.source;
    const neighbour2 = e2.source === nodeId ? e2.target : e2.source;

    // Build the merged point list. We walk from neighbour1 -> removed node ->
    // neighbour2, orienting each edge's points so they run in that direction.
    // e1 contributes its points oriented neighbour1 -> node; then the removed
    // node's own coord (now a routing bend); then e2's points oriented
    // node -> neighbour2.
    const e1PointsForward = e1.source === neighbour1; // points already run n1 -> node
    const e2PointsForward = e2.source === nodeId; // points run node -> n2

    const e1Points = e1PointsForward ? e1.points : [...e1.points].reverse();
    const e2Points = e2PointsForward ? e2.points : [...e2.points].reverse();

    const mergedPoints = [...e1Points, node.coord, ...e2Points];

    // Create the merged edge, reusing e1's id, from neighbour1 to neighbour2.
    let mergedEdge = new EdgeData()
      .setId(e1.id)
      .setSource(neighbour1)
      .setTarget(neighbour2)
      .setPoints(mergedPoints);
    if (e1.guide && e2.guide) {
      const first = curveForEdge(this,e1.id), second = curveForEdge(this,e2.id);
      if (!e1PointsForward) first.reverse();
      if (!e2PointsForward) second.reverse();
      mergedEdge = mergedEdge.setGuide({ path: [...first, ...second.slice(1)] });
    }

    let g = new Graph(this);
    g = g.removeEdges([e1.id, e2.id]);
    g = g.removeNodes([nodeId]); // also clears any edges referencing it (none left)
    g = g.addEdgeWithData(mergedEdge);

    return g;
  }

  public removeEdges(edges: Iterable<number>): Graph {
    const g = new Graph(this);
    g._edgeData = new Map(this._edgeData);
    const remove = Array.from(edges);
    for (const e of remove) {
      g._edgeData.delete(e);
    }
    return g;
  }
  // Split edge by converting points to nodes.
  public splitEdge(edgeId: number): Graph {
    let g = new Graph(this);
    const edge = g._edgeData.get(edgeId);
    if (!edge || edge.points.length === 0) return this;

    const points = edge.points;
    let prevNodeId = edge.source;

    // remove original edge
    g = g.removeEdges([edgeId]);

    // create a new node and edge for each intermediate point
    for (let i = 0; i < points.length; i++) {
      const newNodeId = g.freshNodeId;
      const newNode = new NodeData()
        .setId(newNodeId)
        .setCoord(points[i])
        .setType(ZXNodeType.Z)
        .setPhase(0);
      g = g.addNodeWithData(newNode);

      const newEdgeId = g.freshEdgeId;
      const newEdge = new EdgeData()
        .setId(newEdgeId)
        .setSource(prevNodeId)
        .setTarget(newNodeId);
      g = g.addEdgeWithData(newEdge);

      prevNodeId = newNodeId;
    }

    // final edge from last new node to original target
    const finalEdge = new EdgeData()
      .setId(g.freshEdgeId)
      .setSource(prevNodeId)
      .setTarget(edge.target);
    g = g.addEdgeWithData(finalEdge);

    return g;
  }

  // Insert a node partway along an edge: the edge is replaced by two edges
  // meeting at the new node. The edge's routing points are divided between
  // them according to where the insertion falls along the wire, so the drawn
  // shape is preserved. The node is placed on the wire, not at the raw click.
  public insertNodeIntoEdge(edgeId: number, nodeData: NodeData, at: Coord): Graph {
    const e = this._edgeData.get(edgeId);
    if (e === undefined) return this;
    const src = this._nodeData.get(e.source);
    const tgt = this._nodeData.get(e.target);
    if (src === undefined || tgt === undefined) return this;

    const pin = e.points.findIndex(p => p.equals(at));
    const curve = curveForEdge(this, edgeId);
    const hit = pin < 0 ? nearestOnWire(curve, at) : { span: pin, point: e.points[pin], t: 1 };
    const bestSeg = Math.min(hit.span, e.points.length);
    let onWire = hit.point;
    // Split a drawn arch at the click or reuse its existing knot. Keep
    // both handles at the join, without manufacturing a permanent pin.
    const guide = e.guide && curve.length === e.guide.path.length && Graph.isSpiderType(nodeData.type)
      ? (pin < 0 ? splitSpan(curve, hit.span, hit.t) : curve) : undefined;
    const join = 3 * (bestSeg+1);
    if (guide) onWire = guide[join];
    // A short automatic parallel pair can collapse to a single straight
    // lead after insertion. Give the new spider room to clear that lead.
    else if (Graph.isSpiderType(nodeData.type) && !e.points.length && this.edgesBetween(e.source, e.target).length > 1) {
      const dx = tgt.coord.x - src.coord.x, dy = tgt.coord.y - src.coord.y;
      const length = Math.hypot(dx, dy) || 1;
      const nx = -dy / length, ny = dx / length;
      const offset = (onWire.x - src.coord.x) * nx + (onWire.y - src.coord.y) * ny;
      const lift = (Math.sign(offset) || 1) * Math.max(0, 0.9 - Math.abs(offset));
      onWire = onWire.shift(nx * lift, ny * lift);
    }

    // points before the insertion stay on the first edge, after on the second
    const beforePoints = e.points.slice(0, bestSeg);
    const afterPoints = e.points.slice(pin < 0 ? bestSeg : pin + 1);

    let g = this.removeEdges([edgeId]);

    const newNode = (pin < 0 ? nodeData : nodeData.atWireBend()).setId(g.freshNodeId).setCoord(onWire);
    g = g.addNodeWithData(newNode);

    g = g.addEdgeWithData(
      new EdgeData()
        .setId(g.freshEdgeId)
        .setSource(e.source)
        .setTarget(newNode.id)
        .setPoints(beforePoints)
        .setGuide(guide && { path: guide.slice(0,join+1) })
    );
    g = g.addEdgeWithData(
      new EdgeData()
        .setId(g.freshEdgeId)
        .setSource(newNode.id)
        .setTarget(e.target)
        .setPoints(afterPoints)
        .setGuide(guide && { path: guide.slice(join) })
    );

    return g;
  }

  // Number of edge-ends attached to this node. A self-loop counts twice.
  public degree(nodeId: number): number {
    let d = 0;
    for (const e of this._edgeData.values()) {
      if (e.source === nodeId) d += 1;
      if (e.target === nodeId) d += 1;
    }
    return d;
  }

  // ---------------------------------------------------------------------
  // ZX rewrites. Each one is a pure graph operation in the style of
  // fuseSpiderInto / removeIdentity above: it checks that the rule applies
  // and returns a new graph, or returns `this` unchanged if it does not.
  // Edges are treated symmetrically throughout (source/target never matter).
  // Scalars are ignored.
  // ---------------------------------------------------------------------

  private static isSpiderType(t: ZXNodeType): boolean {
    return t === ZXNodeType.Z || t === ZXNodeType.X;
  }

  public isSpider(nodeId: number): boolean {
    const n = this._nodeData.get(nodeId);
    return n !== undefined && Graph.isSpiderType(n.type);
  }

  // Edges with an end at this node.
  public incidentEdges(nodeId: number): EdgeData[] {
    return this.edges.filter(e => e.source === nodeId || e.target === nodeId);
  }

  // Edges joining a and b, in either direction.
  public edgesBetween(a: number, b: number): EdgeData[] {
    return this.edges.filter(
      e => (e.source === a && e.target === b) || (e.source === b && e.target === a)
    );
  }

  // The node at the other end of an edge.
  public otherEnd(e: EdgeData, nodeId: number): number {
    return e.source === nodeId ? e.target : e.source;
  }

  // Distinct neighbours of a node (a self-loop does not make a node its own neighbour).
  public neighbours(nodeId: number): number[] {
    const out = new Set<number>();
    for (const e of this.incidentEdges(nodeId)) {
      const o = this.otherEnd(e, nodeId);
      if (o !== nodeId) out.add(o);
    }
    return Array.from(out);
  }

  // Remove a degree-2 node of any type and join its two wires into one.
  // The joined wire keeps the routing points of both, but not the node's own
  // position, so it relaxes into a smooth curve.
  private dissolveNode(nodeId: number): Graph {
    const incident = this.incidentEdges(nodeId);
    if (incident.length !== 2) return this;
    const [e1, e2] = incident;
    if (e1.isSelfLoop || e2.isSelfLoop) return this;
    const n1 = this.otherEnd(e1, nodeId);
    const n2 = this.otherEnd(e2, nodeId);
    const p1 = e1.source === n1 ? e1.points : [...e1.points].reverse();
    const p2 = e2.source === nodeId ? e2.points : [...e2.points].reverse();
    const merged = new EdgeData()
      .setId(e1.id)
      .setSource(n1)
      .setTarget(n2)
      .setPoints([...p1, ...p2]);
    return this.removeNodes([nodeId]).addEdgeWithData(merged);
  }

  // Identity insertion, the inverse of removeIdentity: put a phaseless Z or X
  // spider on a wire.
  public insertIdentity(edgeId: number, type: ZXNodeType, at: Coord): Graph {
    if (!Graph.isSpiderType(type)) return this;
    return this.insertNodeIntoEdge(edgeId, new NodeData().setType(type), at);
  }

  // Spider splitting, the inverse of fuseSpiderInto: pull a new phaseless
  // spider of the same colour out of `nodeId`. The new spider takes the given
  // wires and is joined to the original by one new wire. The phase stays put.
  public unfuseSpider(nodeId: number, edgeIds: Iterable<number>, at: Coord): Graph {
    const node = this._nodeData.get(nodeId);
    if (node === undefined || !Graph.isSpiderType(node.type)) return this;
    const moving = new Set(edgeIds);
    for (const id of moving) {
      const e = this._edgeData.get(id);
      if (e === undefined || (e.source !== nodeId && e.target !== nodeId) || e.isSelfLoop) {
        return this;
      }
    }

    const newId = this.freshNodeId;
    let g = this.addNodeWithData(new NodeData().setId(newId).setType(node.type).setCoord(at));
    for (const id of moving) {
      g = g.updateEdgeData(id, e =>
        e.source === nodeId ? e.setSource(newId) : e.setTarget(newId)
      );
    }
    return g.addEdgeWithData(
      new EdgeData().setId(g.freshEdgeId).setSource(nodeId).setTarget(newId)
    );
  }

  // Two Hadamards next to each other on a wire cancel.
  public cancelHadamards(h1: number, h2: number): Graph {
    const a = this._nodeData.get(h1);
    const b = this._nodeData.get(h2);
    if (a === undefined || b === undefined || h1 === h2) return this;
    if (a.type !== ZXNodeType.Hadamard || b.type !== ZXNodeType.Hadamard) return this;
    if (this.degree(h1) !== 2 || this.degree(h2) !== 2) return this;
    if (this.edgesBetween(h1, h2).length !== 1) return this;
    return this.dissolveNode(h1).dissolveNode(h2);
  }

  // The inverse: a wire becomes two Hadamards in a row, either side of `at`.
  public insertHadamardPair(edgeId: number, at: Coord, gap: number = 0.55): Graph {
    const e = this._edgeData.get(edgeId);
    if (e === undefined) return this;
    const src = this._nodeData.get(e.source);
    const tgt = this._nodeData.get(e.target);
    if (src === undefined || tgt === undefined) return this;
    // direction of the wire where it is cut
    const before = e.points.length > 0 ? e.points[0] : tgt.coord;
    const dx = before.x - src.coord.x;
    const dy = before.y - src.coord.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = (dx / len) * gap * 0.5;
    const uy = (dy / len) * gap * 0.5;

    const firstId = this.freshNodeId;
    const g = this.insertNodeIntoEdge(
      edgeId,
      new NodeData().setType(ZXNodeType.Hadamard),
      at.shift(-ux, -uy)
    );
    if (g === this || !g.hasNode(firstId)) return this;
    // the second box goes on the half of the wire that runs on to the target
    const onward = g
      .incidentEdges(firstId)
      .find(x => g.otherEnd(x, firstId) === e.target && x.id !== edgeId) ??
      g.incidentEdges(firstId).find(x => g.otherEnd(x, firstId) === e.target);
    if (onward === undefined) return this;
    return g.insertNodeIntoEdge(
      onward.id,
      new NodeData().setType(ZXNodeType.Hadamard),
      at.shift(ux, uy)
    );
  }

  // Colour change: a spider changes colour and a Hadamard appears on each of
  // its wires. A wire that already has a Hadamard next to the spider loses it
  // instead (the two cancel). The phase is unchanged.
  public colourChange(nodeId: number, reach: number = 0.75): Graph {
    const node = this._nodeData.get(nodeId);
    if (node === undefined || !Graph.isSpiderType(node.type)) return this;
    const incident = this.incidentEdges(nodeId);
    if (incident.some(e => e.isSelfLoop)) return this;

    const flipped = node.type === ZXNodeType.Z ? ZXNodeType.X : ZXNodeType.Z;
    let g = this.setNodeData(
      nodeId,
      new NodeData().setId(node.id).setCoord(node.coord).setType(flipped).addPhase(node.phase)
    );

    for (const e of incident) {
      const otherId = this.otherEnd(e, nodeId);
      const other = this._nodeData.get(otherId)!;
      if (other.type === ZXNodeType.Hadamard && g.degree(otherId) === 2 && g.hasNode(otherId)) {
        g = g.dissolveNode(otherId);
      } else {
        const live = g.edge(e.id);
        if (live === undefined) continue;
        // sit the box on the wire a short way out from the spider
        const toward = e.source === nodeId
          ? (e.points[0] ?? other.coord)
          : (e.points[e.points.length - 1] ?? other.coord);
        const dx = toward.x - node.coord.x;
        const dy = toward.y - node.coord.y;
        const len = Math.hypot(dx, dy) || 1;
        // (half way along, unless the wire is long)
        const d = Math.min(Math.max(reach, len / 2), 1.6, len / 2);
        const fresh = g.freshNodeId;
        g = g.insertNodeIntoEdge(
          e.id,
          new NodeData().setType(ZXNodeType.Hadamard),
          node.coord.shift((dx / len) * d, (dy / len) * d)
        );
        // Each box belongs to its original lane, even after the previous
        // insertion has changed the number and spacing of parallel wires.
        if (!e.points.length && this.edgesBetween(nodeId, otherId).length > 1) {
          const at = wirePointAt(curveForEdge(this, e.id), 0.5);
          g = g.updateNodeData(fresh, box => box.setCoord(at));
        }
      }
    }
    return g;
  }

  // Hopf ("leg chop"): two wires between a Z and an X spider disappear.
  public hopf(a: number, b: number): Graph {
    const na = this._nodeData.get(a);
    const nb = this._nodeData.get(b);
    if (na === undefined || nb === undefined) return this;
    if (!Graph.isSpiderType(na.type) || !Graph.isSpiderType(nb.type) || na.type === nb.type) {
      return this;
    }
    const pair = this.edgesBetween(a, b);
    if (pair.length < 2) return this;
    return this.removeEdges([pair[0].id, pair[1].id]);
  }

  // The inverse: two new wires between a Z and an X spider.
  public addHopfPair(a: number, b: number): Graph {
    const na = this._nodeData.get(a);
    const nb = this._nodeData.get(b);
    if (na === undefined || nb === undefined) return this;
    if (!Graph.isSpiderType(na.type) || !Graph.isSpiderType(nb.type) || na.type === nb.type) {
      return this;
    }
    let g = this.addEdgeWithData(new EdgeData().setId(this.freshEdgeId).setSource(a).setTarget(b));
    g = g.addEdgeWithData(new EdgeData().setId(g.freshEdgeId).setSource(a).setTarget(b));
    return g;
  }

  // True if this is a one-legged spider with phase 0 or π: a basis state.
  public isBasisState(nodeId: number): boolean {
    const n = this._nodeData.get(nodeId);
    if (n === undefined || !Graph.isSpiderType(n.type)) return false;
    if (this.degree(nodeId) !== 1) return false;
    return n.phase === undefined || n.isPi;
  }

  // Copy: a basis state of one colour meeting a spider of the other colour is
  // copied onto every other wire of that spider, and the spider disappears.
  public copyState(stateId: number, reach: number = 0.9): Graph {
    if (!this.isBasisState(stateId)) return this;
    const state = this._nodeData.get(stateId)!;
    const [link] = this.incidentEdges(stateId);
    const spiderId = this.otherEnd(link, stateId);
    const spider = this._nodeData.get(spiderId)!;
    if (!Graph.isSpiderType(spider.type) || spider.type === state.type) return this;

    let g: Graph = this.removeNodes([stateId]);
    for (const e of this.incidentEdges(spiderId)) {
      if (e.id === link.id || e.isSelfLoop) continue;
      const otherId = this.otherEnd(e, spiderId);
      const toward = e.source === spiderId
        ? (e.points[0] ?? this._nodeData.get(otherId)!.coord)
        : (e.points[e.points.length - 1] ?? this._nodeData.get(otherId)!.coord);
      const dx = toward.x - spider.coord.x;
      const dy = toward.y - spider.coord.y;
      const len = Math.hypot(dx, dy) || 1;
      const d = Math.min(reach, len / 2);
      const copyId = g.freshNodeId;
      const other = this.node(otherId)!;
      const at = spider.coord.shift((dx / len) * d, (dy / len) * d);
      // At an open end, fan the copies out to their respective rows.
      // Clustering them near the old fork can hide their wedges.
      const toEnd = other.type === ZXNodeType.Boundary && !e.points.length && Math.abs(dx) > 1;
      g = g.addNodeWithData(
        new NodeData()
          .setId(copyId)
          .setType(state.type)
          .setCoord(toEnd ? new Coord(at.x, other.coord.y) : at)
          .addPhase(state.phase)
      );
      // the wire keeps its id and now ends at the copy
      g = g.addEdgeWithData(
        e.source === spiderId ? e.setSource(copyId) : e.setTarget(copyId)
      );
    }
    return g.removeNodes([spiderId]);
  }

  // The inverse: several identical basis states are gathered into one state
  // feeding a new phaseless spider of the other colour.
  public uncopyStates(stateIds: Iterable<number>, at: Coord): Graph {
    const ids = Array.from(new Set(stateIds));
    if (ids.length < 2 || !ids.every(id => this.isBasisState(id))) return this;
    const first = this._nodeData.get(ids[0])!;
    for (const id of ids) {
      const n = this._nodeData.get(id)!;
      if (n.type !== first.type || n.isPi !== first.isPi) return this;
      // two of the states joined to each other is a scalar, not a copy
      if (ids.includes(this.otherEnd(this.incidentEdges(id)[0], id))) return this;
    }
    const other = first.type === ZXNodeType.Z ? ZXNodeType.X : ZXNodeType.Z;

    const spiderId = this.freshNodeId;
    let g = this.addNodeWithData(new NodeData().setId(spiderId).setType(other).setCoord(at));
    let cx = 0;
    let cy = 0;
    for (const id of ids) {
      const [e] = this.incidentEdges(id);
      g = g.addEdgeWithData(e.source === id ? e.setSource(spiderId) : e.setTarget(spiderId));
      const far = this._nodeData.get(this.otherEnd(e, id))!.coord;
      cx += far.x - at.x;
      cy += far.y - at.y;
    }
    g = g.removeNodes(ids);
    // the single state sits on the side away from the wires
    const len = Math.hypot(cx, cy) || 1;
    const stateId = g.freshNodeId;
    g = g.addNodeWithData(
      new NodeData()
        .setId(stateId)
        .setType(first.type)
        .setCoord(at.shift((-cx / len) * 1.2, (-cy / len) * 1.2))
        .addPhase(first.phase)
    );
    return g.addEdgeWithData(
      new EdgeData().setId(g.freshEdgeId).setSource(stateId).setTarget(spiderId)
    );
  }

  // Can the bialgebra rule be applied to this connected pair?
  public canBialgebra(a: number, b: number): boolean {
    const na = this._nodeData.get(a);
    const nb = this._nodeData.get(b);
    if (na === undefined || nb === undefined) return false;
    if (!Graph.isSpiderType(na.type) || !Graph.isSpiderType(nb.type) || na.type === nb.type) {
      return false;
    }
    if (na.phase !== undefined || nb.phase !== undefined) return false;
    if (this.edgesBetween(a, b).length !== 1) return false;
    return !this.incidentEdges(a).some(e => e.isSelfLoop) &&
      !this.incidentEdges(b).some(e => e.isSelfLoop);
  }

  // Bialgebra ("square popping", run in the direction that makes the square):
  // a phaseless Z and X spider joined by one wire pass through each other.
  // Every other wire of `a` gets a spider of b's colour, every other wire of
  // `b` gets a spider of a's colour, and each new spider on one side is joined
  // to each new spider on the other.
  public bialgebra(a: number, b: number): Graph {
    if (!this.canBialgebra(a, b)) return this;
    const na = this._nodeData.get(a)!;
    const nb = this._nodeData.get(b)!;
    const link = this.edgesBetween(a, b)[0];
    const legsA = this.incidentEdges(a).filter(e => e.id !== link.id);
    const legsB = this.incidentEdges(b).filter(e => e.id !== link.id);

    // unit vector across the pair, and its normal, for laying out the new spiders
    const ax = nb.coord.x - na.coord.x;
    const ay = nb.coord.y - na.coord.y;
    const alen = Math.hypot(ax, ay) || 1;
    const nx = -ay / alen;
    const ny = ax || ay ? ax / alen : 1;

    // order each side's wires by where they lead, so the new spiders do not cross
    const lead = (e: EdgeData, from: number): Coord => {
      const o = this._nodeData.get(this.otherEnd(e, from))!;
      return e.source === from ? (e.points[0] ?? o.coord) : (e.points[e.points.length - 1] ?? o.coord);
    };
    const across = (c: Coord, origin: Coord) => (c.x - origin.x) * nx + (c.y - origin.y) * ny;
    legsA.sort((p, q) => across(lead(p, a), na.coord) - across(lead(q, a), na.coord));
    legsB.sort((p, q) => across(lead(p, b), nb.coord) - across(lead(q, b), nb.coord));

    let g = new Graph(this);
    const place = (legs: EdgeData[], from: number, origin: Coord, type: ZXNodeType): number[] => {
      const ids: number[] = [];
      // Open towards the actual leads. Widely forked legs need room for
      // the two diagonals, while parallel legs still need distinct handles.
      const intervals = legs.length - 1;
      const span = intervals > 0
        ? across(lead(legs[intervals], from), origin) - across(lead(legs[0], from), origin)
        : 0;
      const spread = intervals > 0 ? Math.max(.9, Math.min(.9 + .75 / intervals, .64 * span / intervals)) : 0;
      legs.forEach((e, i) => {
        const off = (i - (legs.length - 1) / 2) * spread;
        const id = g.freshNodeId;
        g = g.addNodeWithData(
          new NodeData().setId(id).setType(type).setCoord(origin.shift(nx * off, ny * off))
        );
        g = g.addEdgeWithData(e.source === from ? e.setSource(id) : e.setTarget(id));
        ids.push(id);
      });
      return ids;
    };
    const newA = place(legsA, a, na.coord, nb.type);
    const newB = place(legsB, b, nb.coord, na.type);
    for (const p of newA) {
      for (const q of newB) {
        g = g.addEdgeWithData(new EdgeData().setId(g.freshEdgeId).setSource(p).setTarget(q));
      }
    }
    return g.removeNodes([a, b]);
  }

  // Splits a set of nodes into the two sides of a "square": phaseless Z and X
  // spiders, each joined once to every spider of the other colour, with no
  // wires inside a colour, and with exactly one further wire each.
  public squareSides(nodeIds: Iterable<number>): [number[], number[]] | undefined {
    const ids = Array.from(new Set(nodeIds));
    const zs = ids.filter(id => this._nodeData.get(id)?.type === ZXNodeType.Z);
    const xs = ids.filter(id => this._nodeData.get(id)?.type === ZXNodeType.X);
    if (zs.length + xs.length !== ids.length || zs.length === 0 || xs.length === 0) return undefined;
    if (zs.length + xs.length < 3) return undefined; // a single wire is not a square
    for (const id of ids) {
      if (this._nodeData.get(id)!.phase !== undefined) return undefined;
    }
    for (const z of zs) {
      for (const x of xs) if (this.edgesBetween(z, x).length !== 1) return undefined;
      for (const z2 of zs) if (this.edgesBetween(z, z2).length !== 0) return undefined;
      if (this.degree(z) !== xs.length + 1) return undefined;
    }
    for (const x of xs) {
      for (const x2 of xs) if (this.edgesBetween(x, x2).length !== 0) return undefined;
      if (this.degree(x) !== zs.length + 1) return undefined;
    }
    return [zs, xs];
  }

  // Check the resting drawing, before a drag can introduce or remove an
  // intersection. Only opposite edges of this four-cycle count. Neither
  // the outside legs nor another square sharing a side can decide the move.
  private popCorners([zs, xs]: [number[], number[]]): [number, number] | undefined {
    if (zs.length !== 2 || xs.length !== 2) return;
    for (const j of [0,1]) {
      const [first] = this.edgesBetween(zs[0], xs[j]);
      const [opposite] = this.edgesBetween(zs[1], xs[1-j]);
      if (crossInside(this, first, opposite)) return;
    }
    // Keep the upper edge even on a tall, narrow square. We can make
    // room for its wire as the lower two legs swing into place.
    let keep: [number,number] | undefined;
    let width = -Infinity, height = -Infinity;
    // Break ties consistently even if a loop lists the corners backwards.
    for (const z of [...zs].sort((a,b) => a-b)) for (const x of [...xs].sort((a,b) => a-b)) {
      const a = this.node(z)!.coord, b = this.node(x)!.coord;
      const span = Math.abs(a.x-b.x);
      if (a.y+b.y > height || (a.y+b.y === height && span > width)) {
        keep = [z,x];
        width = span;
        height = a.y+b.y;
      }
    }
    return keep;
  }

  // Bialgebra the other way ("popping the square"): the square collapses to
  // one Z and one X spider joined by a single wire.
  public bialgebraReverse(nodeIds: Iterable<number>): Graph {
    return this.bialgebraReduction(nodeIds)?.graph ?? this;
  }

  // Determine the layout once for both the rewrite and its animation.
  public bialgebraReduction(nodeIds: Iterable<number>) {
    const sides = this.squareSides(nodeIds);
    if (!sides) return;
    const [zs, xs] = sides;
    const inside = new Set([...zs, ...xs]);
    const centre = (ids: number[]): Coord => {
      let x = 0;
      let y = 0;
      for (const id of ids) {
        x += this._nodeData.get(id)!.coord.x;
        y += this._nodeData.get(id)!.coord.y;
      }
      return new Coord(x / ids.length, y / ids.length);
    };

    // A crossed pair gathers by colour, an open square keeps one edge.
    const keep = this.popCorners(sides);
    let atZ = keep ? this.node(keep[1])!.coord : centre(xs);
    let atX = keep ? this.node(keep[0])!.coord : centre(zs);
    const distance = Math.hypot(atZ.x-atX.x, atZ.y-atX.y);
    const gap = 1.35; // room for two spiders and a visible, grabbable wire
    if (distance < gap) {
      const mid = new Coord((atZ.x + atX.x) / 2, (atZ.y + atX.y) / 2);
      const dx = distance ? (atZ.x - atX.x) / distance : 1;
      const dy = distance ? (atZ.y - atX.y) / distance : 0;
      atZ = mid.shift(dx * gap / 2, dy * gap / 2);
      atX = mid.shift(-dx * gap / 2, -dy * gap / 2);
    }

    // the outer wires of the X spiders gather on a new Z spider, and vice versa
    const newZ = this.freshNodeId;
    const newX = newZ + 1;
    let g = this.addNodeWithData(
      new NodeData().setId(newZ).setType(ZXNodeType.Z).setCoord(atZ)
    );
    g = g.addNodeWithData(new NodeData().setId(newX).setType(ZXNodeType.X).setCoord(atX));
    const gather = (ids: number[], onto: number) => {
      for (const id of ids) {
        for (const e of this.incidentEdges(id)) {
          if (inside.has(this.otherEnd(e, id))) continue;
          g = g.addEdgeWithData(e.source === id ? e.setSource(onto) : e.setTarget(onto));
        }
      }
    };
    gather(xs, newZ);
    gather(zs, newX);
    g = g.removeNodes(inside);
    const graph = g.addEdgeWithData(new EdgeData().setId(g.freshEdgeId).setSource(newZ).setTarget(newX));
    return { graph, sides, keep };
  }

  // Can this π spider be pushed through that spider?
  public canPushPi(piId: number, spiderId: number): boolean {
    const pi = this._nodeData.get(piId);
    const spider = this._nodeData.get(spiderId);
    if (pi === undefined || spider === undefined) return false;
    if (!Graph.isSpiderType(pi.type) || !Graph.isSpiderType(spider.type)) return false;
    if (pi.type === spider.type || !pi.isPi || this.degree(piId) !== 2) return false;
    if (this.edgesBetween(piId, spiderId).length !== 1) return false;
    return !this.incidentEdges(spiderId).some(e => e.isSelfLoop);
  }

  // π commutation: a π spider on one wire of a spider of the other colour
  // passes through it. It leaves that wire, appears on every other wire, and
  // the spider's phase changes sign.
  public pushPi(piId: number, spiderId: number, reach: number = 0.75): Graph {
    if (!this.canPushPi(piId, spiderId)) return this;
    const pi = this._nodeData.get(piId)!;
    const spider = this._nodeData.get(spiderId)!;
    const link = this.edgesBetween(piId, spiderId)[0];
    const others = this.incidentEdges(spiderId).filter(e => e.id !== link.id);

    let g = this.dissolveNode(piId).updateNodeData(spiderId, d => d.negatePhase());
    for (const e of others) {
      const otherId = this.otherEnd(e, spiderId);
      const toward = e.source === spiderId
        ? (e.points[0] ?? this._nodeData.get(otherId)!.coord)
        : (e.points[e.points.length - 1] ?? this._nodeData.get(otherId)!.coord);
      const dx = toward.x - spider.coord.x;
      const dy = toward.y - spider.coord.y;
      const len = Math.hypot(dx, dy) || 1;
      const d = Math.min(reach, len / 2);
      g = g.insertNodeIntoEdge(
        e.id,
        new NodeData().setType(pi.type).addPhase(pi.phase),
        spider.coord.shift((dx / len) * d, (dy / len) * d)
      );
    }
    return g;
  }

  // join two edges that connect
  // Returns undefined if the edges cannot be joined and always preserves the first edge ID
  private joinTwoEdges(edge1: number, edge2: number): Graph | undefined {
  const ed1 = this._edgeData.get(edge1);
  const ed2 = this._edgeData.get(edge2);

  if (ed1 === undefined || ed2 === undefined) return undefined;

  let newSource: number;
  let newTarget: number;
  let newPoints: Coord[];
  let sharedNode: number;

  const n1s = ed1.source, n1t = ed1.target;
  const n2s = ed2.source, n2t = ed2.target;

  if (n1t === n2s) {
    sharedNode = n1t;
    newSource = n1s;
    newTarget = n2t;
    const sharedCoord = this._nodeData.get(sharedNode)!.coord;
    newPoints = [...ed1.points, sharedCoord, ...ed2.points];
  } else if (n2t === n1s) {
    sharedNode = n1s;
    newSource = n2s;
    newTarget = n1t;
    const sharedCoord = this._nodeData.get(sharedNode)!.coord;
    newPoints = [...ed2.points, sharedCoord, ...ed1.points];
  } else if (n1t === n2t) {
    sharedNode = n1t;
    newSource = n1s;
    newTarget = n2s;
    const sharedCoord = this._nodeData.get(sharedNode)!.coord;
    newPoints = [...ed1.points, sharedCoord, ...[...ed2.points].reverse()];
  } else if (n1s === n2s) {
    sharedNode = n1s;
    newSource = n1t;
    newTarget = n2t;
    const sharedCoord = this._nodeData.get(sharedNode)!.coord;
    newPoints = [...[...ed1.points].reverse(), sharedCoord, ...ed2.points];
  } else {
    return undefined;
  }

  const mergedEdge = new EdgeData()
    .setId(ed1.id)
    .setSource(newSource)
    .setTarget(newTarget)
    .setPoints(newPoints);

  let graph = new Graph(this);
  graph = graph.removeEdges([edge2]);
  graph = graph.removeNodes([sharedNode]);
  graph = graph.setEdgeData(ed1.id, mergedEdge);

  return graph;
}


  // Fuse the absorbed spider into the survivor spider. The survivor keeps
  // its id and position; its phase gains the absorbed spider's phase. Wires
  // between the two are deleted (internal); the absorbed spider's other wires
  // re-point to the survivor. Caller should ensure both are same-colour spiders.
  public fuseSpiderInto(survivorId: number, absorbedId: number): Graph {
    if (survivorId === absorbedId) return this;

    const survivor = this._nodeData.get(survivorId);
    const absorbed = this._nodeData.get(absorbedId);
    if (survivor === undefined || absorbed === undefined) return this;

    const isSpider = (t: ZXNodeType) => t === ZXNodeType.Z || t === ZXNodeType.X;
    if (!isSpider(survivor.type) || survivor.type !== absorbed.type) {
      return this;
    }

    // Spider fusion requires a shared wire: the two spiders must be directly
    // connected by at least one edge. Same-colour but disconnected spiders
    // are distinct and must not fuse.
    let connected = false;
    for (const e of this._edgeData.values()) {
      if (
        (e.source === survivorId && e.target === absorbedId) ||
        (e.source === absorbedId && e.target === survivorId)
      ) {
        connected = true;
        break;
      }
    }
    if (!connected) return this;

    const g = new Graph(this);
    g._nodeData = new Map(this._nodeData);
    g._edgeData = new Map(this._edgeData);

    // 1. sum phases into the survivor
    g._nodeData.set(survivorId, survivor.addPhase(absorbed.phase));

    // 2. handle every edge touching the absorbed spider
    for (const e of this._edgeData.values()) {
      const touchesAbsorbed = e.source === absorbedId || e.target === absorbedId;
      if (!touchesAbsorbed) continue;

      // re-point BOTH ends if they reference the absorbed spider
      let re = e;
      if (re.source === absorbedId) re = re.setSource(survivorId);
      if (re.target === absorbedId) re = re.setTarget(survivorId);

      // any edge now running survivor -> survivor is internal: delete it
      // (this covers wires between the two spiders AND self-loops on the absorbed node)
      if (re.source === survivorId && re.target === survivorId) {
        g._edgeData.delete(e.id);
        continue;
      }

      g._edgeData.set(e.id, re);
    }

    // 3. remove the absorbed spider
    g._nodeData.delete(absorbedId);

    return g;
  }

// Join groups of edges by selected subgroupings - can convert back only to continuous grouping.
public joinEdges(edges: Iterable<number>): Graph {
  let graph = new Graph(this);
  let remaining = Array.from(edges);

  // LOCAL SIMPLIFICATION MODE: joins all contiguous subgroups independently
  // To revert to BAIL OUT MODE: replace this entire while block with the following:
  //
  // let otherEdges = remaining.slice(1);
  // const edge = remaining[0];
  // if (remaining.length === 0) return this;
  // while (otherEdges.length > 0) {
  //   const e = otherEdges.find(e => {
  //     const g = graph.joinTwoEdges(edge, e);
  //     if (g !== undefined) { graph = g; return true; }
  //     return false;
  //   });
  //   if (e !== undefined) { otherEdges = otherEdges.filter(q => q !== e); }
  //   else { return this; }
  // }
  // return graph;

  while (remaining.length > 0) {
    const edge = remaining[0];
    remaining = remaining.slice(1);

    let found = true;
    while (found) {
      found = false;
      remaining.find(e => {
        const g = graph.joinTwoEdges(edge, e);
        if (g !== undefined) {
          graph = g;
          remaining = remaining.filter(q => q !== e);
          found = true;
          return true;
        }
        return false;
      });
    }
  }

  return graph;
}

  public reorderElements(
    nodes: Set<number>,
    edges: Set<number>,
    direction: "forward" | "backward" | "front" | "back"
  ): Graph {
    const g = new Graph(this);
    switch (direction) {
      case "forward":
        g._nodeData = moveForward(g._nodeData, nodes);
        g._edgeData = moveForward(g._edgeData, edges);
        break;
      case "backward":
        g._nodeData = moveBackward(g._nodeData, nodes);
        g._edgeData = moveBackward(g._edgeData, edges);
        break;
      case "front":
        g._nodeData = moveToFront(g._nodeData, nodes);
        g._edgeData = moveToFront(g._edgeData, edges);
        break;
      case "back":
        g._nodeData = moveToBack(g._nodeData, nodes);
        g._edgeData = moveToBack(g._edgeData, edges);
        break;
    }
    return g;
  }

  public subgraphFromNodes(nodes: Iterable<number>): Graph {
    const nodeSet = new Set(nodes);
    const nodeComp = this.nodeIds.filter(key => !nodeSet.has(key));
    return this.removeNodes(nodeComp);
  }

  // insert the other graph, setting fresh IDs where necessary
  public insertGraph(other: Graph): Graph {
    let g = new Graph(this);
    const ntab: { [key: number]: number } = {};
    const etab: { [key: number]: number } = {};

    for (const [id, data] of other._nodeData) {
      ntab[id] = g._nodeData.has(id) ? g.freshNodeId : id;
      g = g.addNodeWithData(data.setId(ntab[id]));
    }

    for (const [id, data] of other._edgeData) {
      etab[id] = g._edgeData.has(id) ? g.freshEdgeId : id;
      const d = data.setId(etab[id]).setSource(ntab[data.source]).setTarget(ntab[data.target]);
      g = g.addEdgeWithData(d);
    }
    return g;
  }

  // shift all nodes by the given offsets
  public shiftGraph(dx: number, dy: number): Graph {
    return this.mapNodeData(d => d.setCoord(d.coord.shift(dx, dy)));
  }

  // merge nodes that are at identical positions within the given selection
  public mergeNodes(sel: Set<number>): Graph {
    let g = new Graph(this);
    const posMap: Map<string, number[]> = new Map();
    const mergeMap: Map<number, number> = new Map();

    for (const n of g.nodes) {
      const key = `${Math.round(n.coord.x * 40)},${Math.round(n.coord.y * 40)}`;
      if (!posMap.has(key)) {
        posMap.set(key, [n.id]);
      } else {
        posMap.get(key)!.push(n.id);
      }
    }

    const removeNodes = [];
    for (let ids of posMap.values()) {
      if (ids.length > 1) {
        ids.reverse();

        // the merge target is chosen to be the frontmost selected node, if any
        const target = ids.find(id => sel.has(id));
        ids = ids.filter(id => id !== target);
        if (target !== undefined) {
          for (const id of ids) {
            mergeMap.set(id, target);
          }
          removeNodes.push(...ids);
        }
      }
    }

    for (const e of g.edges) {
      if (mergeMap.has(e.source) || mergeMap.has(e.target)) {
        const newSource = mergeMap.get(e.source) ?? e.source;
        const newTarget = mergeMap.get(e.target) ?? e.target;
        const newEdge = e.setSource(newSource).setTarget(newTarget);
        const createsLoop = e.source !== e.target && newSource === newTarget;

        // only keep the edge if it doesn't already exist and it isn't creating a new self-loop
        if (!createsLoop && g.edges.find(ed => newEdge.hasSameData(ed)) === undefined) {
          g = g.setEdgeData(e.id, newEdge);
        } else {
          g = g.removeEdges([e.id]);
        }
      }
    }

    g = g.removeNodes(removeNodes);
    return g;
  }

  public reflectNodes(nodeIds: Set<number>, horizontal: boolean): Graph {
    if (nodeIds.size === 0) {
      return this;
    }

    // find the center coordinate
    let min = Infinity;
    let max = -Infinity;
    for (const n of this.nodes) {
      if (nodeIds.has(n.id)) {
        min = Math.min(min, horizontal ? n.coord.x : n.coord.y);
        max = Math.max(max, horizontal ? n.coord.x : n.coord.y);
      }
    }
    const center = (min + max) / 2;

    return this.mapNodeData(d =>
      nodeIds.has(d.id) ? d.reflect(center, horizontal) : d
    ).mapEdgeData(d =>
      nodeIds.has(d.source) && nodeIds.has(d.target) ? d.reflect(horizontal) : d
    );
  }

  public reverseEdges(edgeIds: Set<number>): Graph {
    return this.mapEdgeData(d => (edgeIds.has(d.id) ? d.reverse() : d));
  }

  public get freshNodeId(): number {
    return this.maxNodeId + 1;
  }

  public get freshEdgeId(): number {
    return this.maxEdgeId + 1;
  }

  /** This function inherits any identical data from the provided graph
   *
   * This helps reactive components recognise the same data via Object.is() after the graph
   * has been re-parsed.
   */
  public inheritDataFrom(other: Graph) {
    for (const [key, d] of other._nodeData.entries()) {
      if (this._nodeData.get(key)?.equals(d)) {
        this._nodeData.set(key, d);
      }
    }

    for (const [key, d] of other._edgeData.entries()) {
      if (this._edgeData.get(key)?.equals(d)) {
        this._edgeData.set(key, d);
      }
    }
  }

  public equals(other: Graph): boolean {
    return (
      mapEquals(this._nodeData, other._nodeData) &&
      mapEquals(this._edgeData, other._edgeData) &&
      this.maxNodeId === other.maxNodeId &&
      this.maxEdgeId === other.maxEdgeId
    );
  }

  // LaTeX visualisation
  public tikzWithPosition(
  node?: number,
  edge?: number
): [string, { line: number; column: number } | undefined] {
  let position: { line: number; column: number } | undefined = undefined;

  let result = "\\begin{tikzpicture}\n";
  result += "\t\\begin{pgfonlayer}{nodelayer}\n";
  for (const d of this.nodes) {
    if (d) {
      const dt = d.tikz();
      result += "\t\t\\node " + dt;

      if (node === d.id) {
        const lines = result.split("\n");
        position = { line: lines.length - 1, column: lines[lines.length - 1].length - 1 };
      }

      if (dt !== "") result += " ";
      result += `(${d.id}) at (${d.coord.x}, ${d.coord.y}) {${d.phaseLabel}};\n`;
    }
  }
  result += "\t\\end{pgfonlayer}\n";
  result += "\t\\begin{pgfonlayer}{edgelayer}\n";

  for (const d of this.edges) {
    const dt = d.tikz();
    const edgeNode = d.edgeNode !== undefined ? ` node${d.edgeNode.tikz()}` : "";

    result += `\t\t\\draw ${dt}`;

    if (edge === d.id) {
      const lines = result.split("\n");
      position = { line: lines.length - 1, column: lines[lines.length - 1].length - 1 };
    }

    if (dt !== "") result += " ";

    // if edge has intermediate points, chain them with 'to'
    result += `${d.sourceRef}`;
    for (const p of d.points) {
      result += ` to (${p.x}, ${p.y})`;
    }
    result += ` to${edgeNode} ${d.targetRef};\n`;
  }

  result += "\t\\end{pgfonlayer}\n";
  result += "\\end{tikzpicture}\n";
  return [result, position];
}

  public tikz(): string {
    return this.tikzWithPosition()[0];
  }
}

export default Graph;

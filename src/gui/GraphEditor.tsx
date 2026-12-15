import { useCallback, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState } from "preact/hooks";
import { TargetedMouseEvent, TargetedPointerEvent, TargetedWheelEvent } from "preact";

import Graph from "../lib/Graph";
import { drawGrid } from "../lib/grid";
import SceneCoords from "../lib/SceneCoords";
import Node, { FusionBridge } from "./Node";
import { blobPath } from "../../website/spider-ink.js";
import Edge from "./Edge";
import SplitEditor from "./SplitEditor";
import { Coord, EdgeData, ZXNodeType } from "../lib/Data";
import { drawWire, placeStamp, Placement } from "../lib/Playground";
import type { PaletteHandler } from "./StylePanel";
import penIcon from "../../images/fountain-pen.svg";
import { parseTikzPicture } from "../lib/TikzParser";
import ConfigContext from "./ConfigContext";
import { createShakeDetector } from "../lib/shakeDetector";
import { carryBends, drawingBounds, wireLanes, wireTangents } from "../lib/WireShape";
import {
  Rules,
  Move,
  tidyAfter,
  wireChoices,
  Split,
  splitMove,
  startSplit,
  Frame,
  Choice,
  tapChoices,
  dropChoices,
  lassoChoices,
  RuleName,
  frameAt,
  cutMove,
  isLoop,
  insideLoop,
  yankMove,
  WireGrab,
  grabWire,
  tugged,
  releaseMove,
  removeIdentityMove,
  colourChangeMove,
} from "../lib/Rewrites";
import { INK, SPIDER_DIAMETER, ZXNodeStyles } from "../lib/ZXStyles";
import { Poof, Pushpin } from "./Effects";

// The bare hand moves dots, bends wires and performs exactly the lesson
// gestures. Only the pen draws new wires.
export type GraphTool = "select" | "pen";

interface GraphEditorProps {
  tool: GraphTool;
  onToolChanged: (tool: GraphTool) => void;
  enabled: boolean;
  graph: Graph;
  saved: Graph;
  onGraphChange: (graph: Graph, commit: boolean, rule?: RuleName) => void;
  onAnimating: (playing: boolean) => void;
  restores: number;
  selectedNodes: Set<number>;
  selectedEdges: Set<number>;
  onSelectionChanged: (selectedNodes: Set<number>, selectedEdges: Set<number>) => void;
  palette?: { current?: PaletteHandler };
  // the rewrite rules that are switched on
  rules: Rules;
  // false in a lesson: the diagram can then only be changed by the rules
  // (moving spiders and bending wires is always allowed)
  freeEdit: boolean;
  // keep the whole lesson diagram in view, whatever the size of the frame
  fit?: boolean;
  onRuleApplied?: (rule: RuleName) => void;
}

const PIN_HOLD_MS = 320;
const PIN_SLOP_PX = 4;

interface DropPair {
  target: number;
  dragged: number;
  choices: Choice[];
}

interface WireDrag {
  grab: WireGrab;
  base: Graph;
  path: Coord[];
  held?: Graph;
  rest?: Coord;
  timer?: number;
  stuck?: boolean;
}

interface UIState {
  draggingNodes?: boolean;
  prevGraph?: Graph;
  mouseDownPos?: Coord;
  mouseMoved?: boolean;
  showSelectionRect?: boolean;
  selectionRect?: { x: number; y: number; width: number; height: number };
  edgeStartNode?: number;
  edgeEndNode?: number;
  highlightEdge?: number;
  drop?: DropPair;
  stroke?: Coord[]; // the cut being drawn, in screen coordinates
}

const uiStateReducer = (state: UIState, action: UIState | "reset"): UIState => {
  if (action === "reset") {
    return { selectionRect: state.selectionRect };
  } else {
    return { ...state, ...action };
  }
};

function coversViewport(coords: SceneCoords, fit?: boolean) {
  const viewport = document.getElementById("graph-editor-viewport")!;
  // A fitted SVG is only as large as its viewport. Use the original 80-unit
  // paper bounds for its zoom limit, independently of the current crop.
  return fit ? coords.scale * 80 >= Math.max(viewport.clientWidth, viewport.clientHeight)
    : coords.screenWidth >= viewport.clientWidth && coords.screenHeight >= viewport.clientHeight;
}

const GraphEditor = ({
  tool,
  onToolChanged: setTool,
  enabled,
  graph,
  saved,
  onGraphChange: updateGraph,
  onAnimating,
  restores,
  selectedNodes,
  selectedEdges,
  onSelectionChanged: updateSelection,
  palette,
  rules,
  freeEdit,
  fit,
  onRuleApplied,
}: GraphEditorProps) => {
  const config = useContext(ConfigContext);
  const [sceneCoords, setSceneCoords] = useState<SceneCoords>(new SceneCoords());
  const [uiState, updateUIState] = useReducer(uiStateReducer, {});
  const lastTap = useRef<{ target: string; time: number }>();

  // refs used to pass data from edge components to the graph editor
  const clickedEdge = useRef<number | undefined>(undefined);
  const clickedEdgePoint = useRef<[number, number] | undefined>(undefined);
  const pendingDrop = useRef<DropPair | undefined>(undefined);
  const shakeDetector = useRef(createShakeDetector());

  // a rewrite being shown: the frame to draw in place of the graph
  const [animationFrame, setFrame] = useState<Frame & { destination: Graph }>();
  const playing = useRef<boolean>(false);
  const animation = useRef(0);
  // the cut being drawn, in graph coordinates
  const strokeRef = useRef<Coord[] | undefined>(undefined);
  const tug = useRef<WireDrag | undefined>(undefined);
  const board = useRef<HTMLDivElement>(null);
  const pen = useRef<{ path: Coord[]; source?: number }>();
  const [drawing, setDrawing] = useState<Graph>();
  const [placement, setPlacement] = useState<Placement>();
  const [phasePlacement, setPhasePlacement] = useState<Placement>();
  const [pin, setPin] = useState<{ edge: number; index: number; dropped?: EdgeData } | undefined>();
  const dropTug = () => {
    window.clearTimeout(tug.current?.timer);
    tug.current = undefined;
    shakeDetector.current.reset();
    setPin(undefined);
  };
  const clearGesture = () => {
    lastTap.current = undefined;
    strokeRef.current = undefined;
    pen.current = undefined;
    setDrawing(undefined);
    setPlacement(undefined);
    pendingDrop.current = undefined;
    dropTug();
    clickedEdge.current = undefined;
    clickedEdgePoint.current = undefined;
    updateUIState("reset");
  };
  const cancelDrag = () => {
    const base = tug.current?.base ?? uiState.prevGraph;
    if (base) updateGraph(base, false);
    clearGesture();
  };
  useEffect(() => () => window.clearTimeout(tug.current?.timer), []);
  useEffect(() => {
    if (!pin?.dropped) return;
    const timer = window.setTimeout(() => setPin(undefined), 740);
    return () => window.clearTimeout(timer);
  }, [pin]);

  // more than one allowed rule fits the gesture just made: which one?
  type Option = Choice | { label: string; kind?: undefined; run: () => void };
  const [choice, setChoice] = useState<{ at: Coord; choices: Option[]; select?: number } | undefined>(undefined);
  const chooser = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = chooser.current, view = board.current;
    if (!menu || !view || !choice) return;
    const half = menu.offsetWidth / 2 + 4;
    const x = sceneCoords.coordToScreen(choice.at).x;
    menu.style.left = Math.max(view.scrollLeft + half, Math.min(x, view.scrollLeft + view.clientWidth - half)) + "px";
  }, [choice, sceneCoords]);

  const [draft, setDraft] = useState<{ split: Split; of: Graph }>();
  const split = draft?.of === graph ? draft.split : undefined;
  // Undo and Start again can happen during a gesture, menu or animation.
  // Discard anything that could subsequently commit the old diagram.
  useLayoutEffect(() => {
    if (restores) {
      playing.current = false;
      setFrame(undefined);
      setChoice(undefined);
      setDraft(undefined);
      setPhasePlacement(undefined);
      clearGesture();
    }
    return () => cancelAnimationFrame(animation.current);
  }, [restores]);
  const beginSplit = (before: Graph, node: number) => {
    // A shake only requests the preview. Use the original wire bends and
    // position, even if the last swing was over another spider.
    clearGesture();
    if (graph !== before) updateGraph(before, false);
    updateSelection(new Set(), new Set());
    setDraft({ split: startSplit(before, node), of: before });
  };

  const startShake = (event: PointerEvent) => {
    shakeDetector.current.reset();
    shakeDetector.current.sample(event.clientX, event.clientY, event.timeStamp);
  };
  const shaken = (event: PointerEvent, mode: "wire" | "spider" | "drop") => {
    const samples = event.getCoalescedEvents?.();
    return (samples?.length ? samples : [event]).some(point =>
      shakeDetector.current.sample(point.clientX, point.clientY, point.timeStamp, mode));
  };

  // On small screens a finger can cover a whole spider. Use the nearest
  // centre where targets overlap, and leave the wire outside it draggable.
  const nodeAt = (at: Coord, pointer: string) => {
    // Between nearby dots, keep the middle of the wire available for a
    // double tap. Hidden boundary points must not swallow a cut or a loop.
    const slop = pointer === "touch" ? (clickedEdge.current === undefined ? 22 : 13) : 14;
    let nearest: number | undefined;
    let distance = Infinity;
    for (const n of graph.nodes) {
      if (!freeEdit && n.type === ZXNodeType.Boundary) continue;
      const d = Math.hypot(n.coord.x - at.x, n.coord.y - at.y);
      const radius = n.type === ZXNodeType.Boundary ? 0.22 :
        Math.max(graph.isSpider(n.id) ? 0.34 : 0.22, slop / sceneCoords.scale);
      if (d < distance && d < radius) {
        distance = d;
        nearest = n.id;
      }
    }
    return nearest;
  };

  // Show a rewrite, then commit its result. Nothing else can be done while it runs.
  const play = (m: Move, select?: number, quiet: boolean = false) => {
    updateSelection(
      new Set(select !== undefined && m.graph.hasNode(select) ? [select] : []),
      new Set()
    );
    // Book exercises allow every rule, including Yanking. An identity
    // removal there should still let its wire relax like the earlier lessons.
    const after = tidyAfter(m, rules, !freeEdit);
    if (!quiet) onRuleApplied?.(m.rule);
    const result = after.length > 0 ? after[after.length - 1].graph : m.graph;
    const commitRule = () => updateGraph(result, true, quiet ? undefined : m.rule);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!config.getConfigBool("enableAnimations") || reduced) {
      commitRule();
      return;
    }
    playing.current = true;
    onAnimating(true);
    const motions = [m.motion, ...after.map(a => a.motion)];
    const run = (i: number) => {
      if (i >= motions.length) {
        playing.current = false;
        onAnimating(false);
        setFrame(undefined);
        commitRule();
        return;
      }
      const motion = motions[i];
      const started = performance.now();
      const tick = (now: number) => {
        const t = Math.max(0, Math.min(1, (now - started) / motion.duration));
        if (t < 1) {
          setFrame({ ...frameAt(motion, t), destination: result });
          animation.current = requestAnimationFrame(tick);
        } else {
          run(i + 1);
        }
      };
      setFrame({ ...frameAt(motion, 0), destination: result });
      animation.current = requestAnimationFrame(tick);
    };
    run(0);
  };

  // What a gesture leads to: the one rule it can mean is applied; if it could
  // mean several, they are offered at `at`.
  const act = (choices: Choice[], at: Coord, select?: number) => {
    if (choices.length === 1) play(choices[0].move, select);
    else if (choices.length > 1) setChoice({ at, choices, select });
  };

  // A square's two green (or two red) corners needn't share a wire. Test
  // proximity first and only ask about rewrites at the point of contact.
  const dropCandidate = (draggedId: number, centre: Coord, dropCoord: Coord): DropPair | undefined => {
    const before = uiState.prevGraph ?? graph;
    let best: DropPair | undefined;
    let bestDist = Infinity;
    const previous = pendingDrop.current;
    const start = before.node(draggedId)!.coord;
    for (const n of before.nodes) {
      const id = n.id;
      if (id === draggedId || n.type === ZXNodeType.Boundary) continue;
      const spiders = before.isSpider(id) && before.isSpider(draggedId);
      // A press near the rim is not contact. Measure the actual bodies
      // and hold a close tie for the current target to avoid flickering.
      const at = spiders ? centre : dropCoord;
      const dist = Math.hypot(n.coord.x - at.x, n.coord.y - at.y);
      const active = previous?.target === id && previous.dragged === draggedId;
      const score = dist - (active ? Math.min(.10, 4 / sceneCoords.scale) : 0);
      if (dist <= (spiders ? SPIDER_DIAMETER : 0.5) && score < bestDist) {
        if (spiders && !active && dist >= Math.hypot(n.coord.x-start.x,n.coord.y-start.y)) continue;
        if (active) {
          best = previous;
        } else {
          const choices = dropChoices(before, draggedId, id, rules);
          if (!choices.length) continue;
          // Keep the approach side even when the pointer crosses the centre.
          const pair = choices[0].move.motion.fusion;
          if (pair) pair.approach = dist > 0.05 ? centre : start;
          best = { target: id, dragged: draggedId, choices };
        }
        bestDist = score;
      }
    }
    return best;
  };

  useLayoutEffect(() => {
    // Grab focus initially and when the editor tab gains focus
    const editor = document.getElementById("graph-editor")!;
    editor.focus({preventScroll:true});
    const focusHandler = () => editor.focus({preventScroll:true});
    window.addEventListener("focus", focusHandler);
    if (fit) return () => window.removeEventListener("focus", focusHandler);

    // Center the viewport and preserve the current center point on resize
    const initCoords = new SceneCoords();
    const viewport = document.getElementById("graph-editor-viewport")!;
    let prevW = viewport.clientWidth;
    let prevH = viewport.clientHeight;
    viewport.scrollLeft = initCoords.originX - prevW / 2;
    viewport.scrollTop = initCoords.originY - prevH / 2;
    if (config.getConfigBool("showGrid")) drawGrid(
      editor,
      initCoords,
      config.getConfig("axisColor"),
      config.getConfig("majorGridColor"),
      config.getConfig("minorGridColor")
    );

    const resizeObserver = new ResizeObserver(() => {
      const w = viewport.clientWidth;
      const h = viewport.clientHeight;
      const centerX = viewport.scrollLeft + prevW / 2;
      const centerY = viewport.scrollTop + prevH / 2;
      viewport.scrollLeft = centerX - w / 2;
      viewport.scrollTop = centerY - h / 2;
      prevW = w;
      prevH = h;
    });

    resizeObserver.observe(viewport);
    return () => {
      window.removeEventListener("focus", focusHandler);
      resizeObserver.disconnect();
    };
  }, [fit]);

  // Keep the original centre throughout. Reserve room for a rewrite's
  // destination while the spiders are still moving, before they hit the edge.
  const fitBox = useRef<[number, number, number, number] | undefined>(undefined);
  const fitSource = freeEdit ? undefined : animationFrame?.destination ?? saved;
  const [rescaling, setRescaling] = useState(false);
  const currentFit = useRef<SceneCoords>();
  useLayoutEffect(() => {
    if (!fit) return;
    const bounds = fitSource?.numNodes ? drawingBounds(fitSource) : undefined;
    if (!fitBox.current && bounds) fitBox.current = bounds;
    const [x0, y0, x1, y1] = fitBox.current ?? [-5, -3.3, 5, 3.3];
    const middle = new Coord((x0 + x1) / 2, (y0 + y1) / 2);
    const [left, bottom, right, top] = bounds ?? [x0, y0, x1, y1];
    const width = Math.max(2*(middle.x-left), 2*(right-middle.x));
    const height = Math.max(2*(middle.y-bottom), 2*(top-middle.y));
    const viewport = board.current!;
    let w = 0, h = 0;
    let pending = 0;
    const apply = (animate: boolean) => {
      w = viewport.clientWidth;
      h = viewport.clientHeight;
      if (w === 0 || h === 0) return;
      // A fixed screen margin stays useful on a phone and leaves the
      // full width available to a long circuit on a short laptop display.
      const margin = Math.min(30, .055*w, .075*h);
      const fitScale = freeEdit
        ? Math.min(w/12.2, h/9.2, 92)
        : Math.min(100, (w-2*margin)/(x1-x0), (h-2*margin)/(y1-y0),
          (w-14)/width, (h-14)/height);
      const scale = Math.max(1, fitScale);
      const from = currentFit.current?.scale ?? scale;
      cancelAnimationFrame(pending);
      const draw = (value: number) => {
        const coords = SceneCoords.fitted(w, h, middle, value);
        currentFit.current = coords;
        setSceneCoords(current => current.equals(coords) ? current : coords);
      };
      if (!animate || Math.abs(scale - from) < .01 || !config.getConfigBool("enableAnimations") ||
          window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setRescaling(false);
        draw(scale);
        return;
      }
      setRescaling(true);
      const start = performance.now();
      const duration = playing.current ? 330 : 180;
      const tick = (now: number) => {
        const t = Math.max(0, Math.min(1, (now - start) / duration));
        draw(from + (scale - from) * t * t * (3 - 2*t));
        if (t < 1) pending = requestAnimationFrame(tick);
        else setRescaling(false);
      };
      pending = requestAnimationFrame(tick);
    };
    apply(true);
    // A window resize already supplies intermediate sizes. Follow them
    // directly, without starting a new easing animation for each one.
    const observer = new ResizeObserver(() => {
      if (w !== viewport.clientWidth || h !== viewport.clientHeight) apply(false);
    });
    observer.observe(viewport);
    return () => {
      cancelAnimationFrame(pending);
      observer.disconnect();
    };
  }, [fit, fitSource, freeEdit]);

  const mousePositionToCoord = (event: TargetedMouseEvent<SVGSVGElement>): Coord => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    return new Coord(x, y);
  };

  // The palette holds pointer capture. Map its client coordinates into
  // the scrolled drawing, so mouse, stylus and touch use one drop target.
  useLayoutEffect(() => {
    if (!palette) return;
    palette.current = (item, action, clientX, clientY, touch) => {
      const view = board.current;
      if (!view || playing.current || split || action === "cancel") {
        setPlacement(undefined);
        return false;
      }
      const bounds = view.getBoundingClientRect();
      const origin = view.querySelector("#graph-editor")!.getBoundingClientRect();
      const keyboard = action === "keyboard";
      const x = keyboard ? bounds.left + view.clientWidth / 2 : clientX;
      const y = keyboard ? bounds.top + view.clientHeight / 2 : clientY;
      const at = (px: number, py: number) => {
        if (px < bounds.left || py < bounds.top || px > bounds.left+view.clientWidth || py > bounds.top+view.clientHeight) return;
        // A box near the edge can still land exactly on its wire. Reserve
        // extra space for its loose ends only when dropped on blank paper.
        const inset = Math.min(24,sceneCoords.scale*.35);
        const cy = Math.min(bounds.top+view.clientHeight-inset,Math.max(bounds.top+inset,py));
        const position = (dx: number) => {
          const cx = Math.min(bounds.left+view.clientWidth-dx,Math.max(bounds.left+dx,px));
          return sceneCoords.coordFromScreen(new Coord(cx-origin.left,cy-origin.top));
        };
        const room = Math.min(view.clientWidth/3,Math.max(52,sceneCoords.scale*.66));
        return placeStamp(graph,item,position(inset),sceneCoords.scale,touch,position(room));
      };
      let preview = at(x,y);
      // Keyboard activation finds the next free spot around the centre.
      for (let k=1; keyboard && !preview && k<=48; k++) {
        const r = 52*Math.sqrt(k);
        preview = at(x+r*Math.cos(k*2.4),y+r*Math.sin(k*2.4));
      }
      setChoice(undefined);
      setPlacement(action === "preview" ? preview : undefined);
      setPhasePlacement(preview?.addition ? preview : undefined);
      if (!preview) return false;
      if (action !== "preview") {
        clearGesture();
        setTool("select");
        updateSelection(new Set([preview.node]),new Set());
        updateGraph(preview.graph,true);
        if (!keyboard) view.querySelector<SVGSVGElement>("#graph-editor")?.focus({preventScroll:true});
      }
      return true;
    };
    return () => { palette.current = undefined; };
  });

  const followPen = (event: TargetedPointerEvent<SVGSVGElement>, finish: boolean) => {
    if (!pen.current) return;
    const { path, source } = pen.current;
    const view = board.current!, origin = event.currentTarget.getBoundingClientRect();
    const sample = (e: PointerEvent) => {
      const x = Math.min(view.scrollLeft+view.clientWidth-5, Math.max(view.scrollLeft+5, e.clientX-origin.left));
      const y = Math.min(view.scrollTop+view.clientHeight-5, Math.max(view.scrollTop+5, e.clientY-origin.top));
      const at = sceneCoords.coordFromScreen(new Coord(x,y)), last = path[path.length-1];
      if (Math.hypot(last.x-at.x,last.y-at.y)*sceneCoords.scale >= 1.5) path.push(at);
      return at;
    };
    event.getCoalescedEvents?.().forEach(sample);
    const target = nodeAt(sample(event), event.pointerType);
    const next = drawWire(graph,path,sceneCoords.scale,source,target);
    if (finish) {
      clearGesture();
      if (next !== graph) updateGraph(next,true);
    } else {
      setDrawing(next);
      updateUIState({edgeEndNode:target});
    }
  };

  const updateSceneCoords = useCallback(
    (coords: SceneCoords, focalPoint: Coord | undefined = undefined) => {
      if (!sceneCoords.equals(coords)) {
        if (fit) {
          const view = board.current!;
          const w = view.clientWidth, h = view.clientHeight;
          const p = focalPoint ?? new Coord(w/2,h/2);
          const centre = sceneCoords.coordFromScreen(p).shift((w/2-p.x)/coords.scale, (p.y-h/2)/coords.scale);
          const next = SceneCoords.fitted(w,h,centre,coords.scale);
          currentFit.current = next;
          setSceneCoords(next);
          return;
        }
        setSceneCoords(coords);
        const editor = document.getElementById("graph-editor")!;
        if (config.getConfigBool("showGrid")) drawGrid(
          editor,
          coords,
          config.getConfig("axisColor"),
          config.getConfig("majorGridColor"),
          config.getConfig("minorGridColor")
        );

        const viewport = document.getElementById("graph-editor-viewport")!;
        const c0 =
          focalPoint ??
          new Coord(
            viewport.scrollLeft + viewport.clientWidth / 2,
            viewport.scrollTop + viewport.clientHeight / 2
          );
        const c1 = coords.coordToScreen(sceneCoords.coordFromScreen(c0));
        viewport.scrollLeft += c1.x - c0.x;
        viewport.scrollTop += c1.y - c0.y;
      }
    },
    [fit, sceneCoords, setSceneCoords]
  );

  const handlePointerDown = (event: TargetedPointerEvent<SVGSVGElement>) => {
    if (!event.isPrimary) return;
    if (!freeEdit && event.button !== 0) {
      clickedEdge.current = undefined;
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    setPin(undefined);
    setPhasePlacement(undefined);
    event.preventDefault();
    if (!enabled || playing.current) {
      clickedEdge.current = undefined;
      return;
    }

    // Focus the SVG element to enable keyboard events
    event.currentTarget.focus();

    // a click anywhere else puts away the choice of what to place on a wire
    if (choice !== undefined) {
      setChoice(undefined);
      clickedEdge.current = undefined;
      return;
    }

    const CTRL = window.navigator.platform.includes("Mac") ? "Meta" : "Control";
    const multiSelect = event.getModifierState(CTRL) || event.getModifierState("Shift");
    const p = mousePositionToCoord(event);
    const p1 = sceneCoords.coordFromScreen(p);
    const clickedNode = nodeAt(p1, event.pointerType);
    updateUIState({ mouseDownPos: p, draggingNodes: false });

    if (freeEdit && (tool === "pen" || event.button === 2)) {
      pen.current = {path:[p1],source:clickedNode};
      updateSelection(new Set(),new Set());
      updateUIState({edgeStartNode:clickedNode});
      return;
    }
    if (tool === "select") {
      if (clickedNode !== undefined) {
        // Select a node or start dragging the current selection.
        if (multiSelect) {
          if (selectedNodes.has(clickedNode)) {
            const sel = new Set(selectedNodes);
            sel.delete(clickedNode);
            updateSelection(sel, selectedEdges);
          } else {
            const sel = new Set(selectedNodes);
            sel.add(clickedNode);
            updateSelection(sel, selectedEdges);
          }
        } else {
          startShake(event);
          updateUIState({ prevGraph: graph, draggingNodes: true, mouseMoved: false });
          if (!selectedNodes.has(clickedNode)) {
            updateSelection(new Set([clickedNode]), new Set());
          }
        }
      } else if (clickedEdge.current !== undefined) {
        if (event.getModifierState(CTRL)) {
          if (!selectedEdges.has(clickedEdge.current)) {
            updateSelection(selectedNodes, new Set([...selectedEdges, clickedEdge.current]));
          } else {
            const sel = new Set(selectedEdges);
            sel.delete(clickedEdge.current);
            updateSelection(selectedNodes, sel);
          }
        } else if (event.getModifierState("Shift")) {
          // add/remove an edge from selection
          updateSelection(selectedNodes, new Set([...selectedEdges, clickedEdge.current]));
        } else {
          const edge = clickedEdge.current;
          updateSelection(new Set(), freeEdit ? new Set([edge]) : new Set());
          // Use a screen-sized target, even when the diagram is zoomed out.
          const radius = (event.pointerType === "touch" ? 22 : 15) / sceneCoords.scale;
          const grab = grabWire(graph, edge, p1, radius);
          clickedEdgePoint.current = grab.rest !== graph ? [edge, grab.index] : undefined;
          tug.current = { grab, base: graph, path: [p1] };
          startShake(event);
        }
      } else if (!freeEdit || !multiSelect) {
        // An empty-space stroke cuts or loops on either board. Hold
        // Shift for a rectangular selection in the Playground.
        updateSelection(new Set(), new Set());
        strokeRef.current = [p1];
        updateUIState({ stroke: [p] });
      } else {
        // start rubber band selection
        updateUIState({
          showSelectionRect: true,
          selectionRect: {
            x: p.x,
            y: p.y,
            width: 0,
            height: 0,
          },
        });
      }
    }
  };

  // What a finished stroke does: a loop gathers what is inside it, anything
  // else is a cut.
  // Returns whether the stroke did anything.
  const finishStroke = (stroke: Coord[], g: Graph = graph): boolean => {
    if (isLoop(stroke)) {
      const inside = g.nodes.filter(d => insideLoop(stroke, d.coord));
      if (inside.length === 0) return false;
      const at = new Coord(
        inside.reduce((sum, d) => sum + d.coord.x, 0) / inside.length,
        inside.reduce((sum, d) => sum + d.coord.y, 0) / inside.length
      );
      const choices = lassoChoices(g, inside.map(d => d.id), rules);
      act(choices, at);
      return choices.length > 0;
    }
    const result = cutMove(g, stroke, rules);
    if (result?.kind === "move") {
      play(result.move);
      return true;
    }
    return false;
  };

  // a stroke that meant nothing here shows red for a moment, so it is plain it was seen
  const [missed, setMissed] = useState<Coord[] | undefined>(undefined);
  const miss = (stroke: Coord[]) => {
    if (stroke.length < 4) return;
    setMissed(stroke);
    window.setTimeout(() => setMissed(undefined), 520);
  };

  const handlePointerMove = (event: TargetedPointerEvent<SVGSVGElement>) => {
    if (!event.isPrimary) return;
    event.preventDefault();
    if (!enabled || playing.current) {
      return;
    }
    if (pen.current) return followPen(event,false);
    // the cut being drawn
    if (strokeRef.current !== undefined) {
      const screenP = mousePositionToCoord(event);
      strokeRef.current.push(sceneCoords.coordFromScreen(screenP));
      updateUIState({ stroke: [...(uiState.stroke ?? []), screenP], mouseMoved: true });
      return;
    }

    if (tug.current) {
      const t = tug.current;
      const screen = mousePositionToCoord(event);
      // Pointer capture extends beyond the page. A pin must stay within reach.
      const view = board.current!;
      const at = sceneCoords.coordFromScreen(new Coord(
        Math.max(view.scrollLeft + 8, Math.min(screen.x, view.scrollLeft + view.clientWidth - 8)),
        Math.max(view.scrollTop + 8, Math.min(screen.y, view.scrollTop + view.clientHeight - 8))
      ));
      const start = t.path[0];
      if (!t.held && Math.hypot(at.x - start.x, at.y - start.y) * sceneCoords.scale <= PIN_SLOP_PX) return;
      t.path.push(at);
      t.held = tugged(t.grab, at);
      const { edge, index } = t.grab;
      if (!t.rest || Math.hypot(screen.x - t.rest.x, screen.y - t.rest.y) > PIN_SLOP_PX) {
        t.rest = screen;
        t.stuck = false;
        setPin(undefined);
        window.clearTimeout(t.timer);
        t.timer = window.setTimeout(() => {
          if (tug.current !== t) return;
          t.stuck = true;
          setPin({ edge, index });
        }, PIN_HOLD_MS);
      }
      // Only an intentional back-and-forth shake releases every pin on this wire.
      if (t.base.hasPoints(edge) && shaken(event, "wire")) {
        const m = yankMove(t.held, edge)!;
        dropTug();
        clickedEdge.current = undefined;
        clickedEdgePoint.current = undefined;
        updateUIState("reset");
        play(m, undefined, !rules.has("yank"));
        return;
      }
      updateGraph(t.held, false);
      return;
    }

    if (uiState.mouseDownPos === undefined || !enabled) {
      return;
    }
    const p = mousePositionToCoord(event);
    if (uiState.draggingNodes && !uiState.mouseMoved &&
        Math.hypot(p.x - uiState.mouseDownPos.x, p.y - uiState.mouseDownPos.y) < (event.pointerType === "touch" ? 6 : 3)) return;
    updateUIState({ mouseMoved: true });

    if (tool === "select") {
      if (uiState.showSelectionRect) {
        updateUIState({
          selectionRect: {
            x: Math.min(uiState.mouseDownPos.x, p.x),
            y: Math.min(uiState.mouseDownPos.y, p.y),
            width: Math.abs(uiState.mouseDownPos.x - p.x),
            height: Math.abs(uiState.mouseDownPos.y - p.y),
          },
        });
      } else if (uiState.draggingNodes && uiState.prevGraph !== undefined) {
        const c1 = sceneCoords.coordFromScreen(uiState.mouseDownPos);
        const c2 = sceneCoords.coordFromScreen(p);
        let dx = c2.x - c1.x, dy = c2.y - c1.y;
        if (!freeEdit && board.current) {
          const view = board.current;
          const inset = Math.max(12, sceneCoords.scale * 0.40);
          const min = sceneCoords.coordFromScreen(new Coord(view.scrollLeft + inset, view.scrollTop + view.clientHeight - inset));
          const max = sceneCoords.coordFromScreen(new Coord(view.scrollLeft + view.clientWidth - inset, view.scrollTop + inset));
          for (const id of selectedNodes) {
            const c = uiState.prevGraph.node(id)!.coord;
            dx = Math.max(min.x - c.x, Math.min(max.x - c.x, dx));
            dy = Math.max(min.y - c.y, Math.min(max.y - c.y, dy));
          }
        }
        // Keep continuous pointer coordinates on both sides of contact.
        if (selectedNodes.size === 1) {
          const [draggedId] = selectedNodes;
          const centre = uiState.prevGraph.node(draggedId)!.coord.shift(dx, dy);
          const drop = dropCandidate(draggedId, centre, c1.shift(dx, dy));
          // Include the offer to fuse or pass through before interpreting
          // backtracking over a target as a request to split.
          if (rules.has("fusion") && uiState.prevGraph.isSpider(draggedId) &&
              shaken(event, drop ? "drop" : "spider")) {
            beginSplit(uiState.prevGraph, draggedId);
            return;
          }
          pendingDrop.current = drop;
          updateUIState({ drop });
        }
        const dragged = uiState.prevGraph.mapNodeData(d =>
          selectedNodes.has(d.id) ? d.setCoord(d.coord.shift(dx, dy)) : d
        );
        updateGraph(carryBends(uiState.prevGraph, dragged), false);
      }
    }
  };

  const handlePointerUp = (event: TargetedPointerEvent<SVGSVGElement>) => {
    if (!event.isPrimary) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    event.preventDefault();
    if (!enabled) return;
    if (pen.current) return followPen(event,true);

    if (tug.current !== undefined && tug.current.held !== undefined && !playing.current) {
      // Let go where it was held still, the wire stays; let go on the move, it springs back.
      const { held, base, path, grab, stuck } = tug.current;
      const { edge, index } = grab;
      lastTap.current = undefined;
      dropTug();
      clickedEdge.current = undefined;
      clickedEdgePoint.current = undefined;
      updateUIState("reset");
      // a loop that happened to begin on a wire is still a loop, not a pull on the wire
      if (isLoop(path) && base.nodes.some(d => insideLoop(path, d.coord))) {
        updateGraph(base, false);
        updateSelection(new Set(), new Set());
        if (!finishStroke(path, base)) miss(path);
        return;
      }
      // A short cut through a pair can start on a neighbouring wire's
      // invisible hit area. Only a genuine chop may override an empty tug.
      if (!stuck && grab.rest === base && rules.has("hopf")) {
        const cut = cutMove(base, path, rules);
        if (cut?.kind === "move" && cut.move.motion.falling.length > 0) {
          updateGraph(base, false);
          play(cut.move);
          return;
        }
      }
      if (stuck) {
        setPin({ edge, index, dropped: held.edge(edge) });
        updateGraph(held, true);
      } else {
        // Releasing an unpinned span restores the very same graph (no undo step).
        play(releaseMove(held, grab), undefined, grab.rest === base || !rules.has("yank"));
      }
      return;
    }
    dropTug();
    if (playing.current) {
      // a rewrite began during this press; it will commit its own result
      clickedEdge.current = undefined;
      clickedEdgePoint.current = undefined;
      pendingDrop.current = undefined;
      strokeRef.current = undefined;
      updateUIState("reset");
      return;
    }

    if (uiState.mouseDownPos === undefined || !enabled) {
      return;
    }

    if (strokeRef.current !== undefined) {
      const stroke = strokeRef.current;
      lastTap.current = undefined;
      strokeRef.current = undefined;
      clickedEdge.current = undefined;
      clickedEdgePoint.current = undefined;
      updateUIState("reset");
      if (!finishStroke(stroke)) miss(stroke);
      return;
    }

    const p = mousePositionToCoord(event);
    const p1 = sceneCoords.coordFromScreen(p);
    const clickedNode = nodeAt(p1, event.pointerType);
    const target = clickedNode !== undefined ? `node-${clickedNode}` : `wire-${clickedEdge.current}`;
    const tap = tool === "select" && !uiState.mouseMoved && (clickedNode !== undefined || clickedEdge.current !== undefined);
    const doubleTap = tap && lastTap.current?.target === target && event.timeStamp - lastTap.current.time < 400;
    lastTap.current = tap && !doubleTap ? { target, time: event.timeStamp } : undefined;

    if (tool === "select") {
      if (doubleTap) {
        // double click
        const before = uiState.prevGraph ?? graph;
        const taps = clickedNode !== undefined ? tapChoices(before, clickedNode, rules) : [];
        if (clickedNode !== undefined && taps.length > 0) {
          // a spider changes where it is: its colour, or (an identity) away
          if (!before.equals(graph)) updateGraph(before, false);
          act(taps, before.node(clickedNode)!.coord, clickedNode);
        } else if (clickedNode !== undefined && freeEdit) {
          setTimeout(() => {
            const phaseField = document.getElementById("phase-field") as HTMLInputElement;
            phaseField?.focus();
            phaseField?.select();
          }, 10);
        } else if (clickedEdge.current !== undefined) {
          // a wire: what can go on it here? (when building, a bend can too)
          const edgeId = clickedEdge.current;
          // Reuse the pin picked on press, including the wider touch target.
          // The dot may be several pixels away from the release coordinate.
          const hit = clickedEdgePoint.current;
          const at = hit?.[0] === edgeId ? graph.edge(edgeId)!.points[hit[1]] : p1;
          const options: Option[] = wireChoices(graph, edgeId, at, rules);
          if (freeEdit) {
            options.push({
              label: "Bend",
              run: () => {
                const grip = grabWire(graph, edgeId, p1, 15 / sceneCoords.scale);
                const bent = tugged(grip, p1);
                setPin({ edge: edgeId, index: grip.index, dropped: bent.edge(edgeId) });
                updateGraph(bent, true);
              },
            });
          }
          if (options.length === 1) {
            const only = options[0];
            if ("run" in only) only.run();
            else play(only.move);
          } else if (options.length > 1) {
            setChoice({ at, choices: options });
          }
        }
      } else if (uiState.showSelectionRect) {
        const sel = new Set(selectedNodes);
        for (const d of graph.nodes) {
          const c = sceneCoords.coordToScreen(d.coord);
          // if c is in selectionRect
          if (
            c.x > uiState.selectionRect!.x &&
            c.x < uiState.selectionRect!.x + uiState.selectionRect!.width &&
            c.y > uiState.selectionRect!.y &&
            c.y < uiState.selectionRect!.y + uiState.selectionRect!.height
          ) {
            sel.add(d.id);
          }
        }

        updateSelection(sel, selectedEdges);
      } else if (uiState.draggingNodes) {
        if (!uiState.mouseMoved) {
          // if multiple nodes are selected and I've clicked one of them without dragging, select only that node
          if (clickedNode !== undefined) {
            updateSelection(new Set([clickedNode]), new Set());
          }
        } else if (pendingDrop.current !== undefined) {
          const { target, choices: drops } = pendingDrop.current;
          // The rewrite is worked out on the diagram as it was before the
          // drag, and shown from where the node was let go.
          const before = uiState.prevGraph ?? graph;
          if (drops.length === 1) {
            const m = drops[0].move;
            play({ ...m, motion: { ...m.motion, from: graph } }, target);
          } else if (drops.length > 1) {
            // put the spider back while the learner chooses
            updateGraph(before, false);
            act(drops, before.node(target)!.coord, target);
          }
        } else if (!uiState.prevGraph?.equals(graph)) {
          // An invalid drop must leave both spiders available to try again.
          const blocked = !freeEdit && graph.nodes.some(a => selectedNodes.has(a.id) &&
            graph.nodes.some(b => !selectedNodes.has(b.id) && b.type !== ZXNodeType.Boundary &&
              Math.hypot(a.coord.x - b.coord.x, a.coord.y - b.coord.y) < SPIDER_DIAMETER));
          if (blocked && uiState.prevGraph) updateGraph(uiState.prevGraph, false);
          else updateGraph(graph, true);
        }
      }
    }

    clickedEdge.current = undefined;
    clickedEdgePoint.current = undefined;
    pendingDrop.current = undefined;
    updateUIState("reset");
  };

  const handleCommand = async (command: string) => {
    let capture = true;

    // check if the graph editor has keyboard focus
    const editor = document.getElementById("graph-editor");
    if (document.activeElement !== editor) {
      return;
    }

    // // if an input field is focused, ignore commands
    // const activeElement = document.activeElement;
    // if (activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement) {
    //   return;
    // }

    const moveSelectedNodes = (dx: number, dy: number) => {
      if (selectedNodes.size !== 0) {
        const g = graph.mapNodeData(d =>
          selectedNodes.has(d.id) ? d.setCoord(d.coord.shift(dx, dy, 40)) : d
        );
        updateGraph(g, true);
      }
    };

    // In a lesson the diagram may only be changed by the rules, so the commands
    // that build or delete things are switched off.
    const allowedInLesson = [
      "zxonline.gui.removeIdentity",
      "zxonline.gui.colourChange",
      "zxonline.gui.zoomIn",
      "zxonline.gui.zoomOut",
      "zxonline.gui.centerViewport",
    ];
    if (playing.current || (!freeEdit && !allowedInLesson.includes(command))) {
      return false;
    }

    switch (command) {
      case "zxonline.gui.cut": {
        if (selectedNodes.size !== 0) {
          window.navigator.clipboard.writeText(graph.subgraphFromNodes(selectedNodes).tikz());
          const g = graph.removeNodes(selectedNodes);
          updateGraph(g, true);
          updateSelection(new Set(), new Set());
        }
        break;
      }
      case "zxonline.gui.copy": {
        if (selectedNodes.size !== 0) {
          window.navigator.clipboard.writeText(graph.subgraphFromNodes(selectedNodes).tikz());
        }
        break;
      }
      //// TEMP
      case "zxonline.gui.removeIdentity": {
        if (selectedNodes.size === 1) {
          const [n] = selectedNodes;
          const m = rules.has("identity") ? removeIdentityMove(graph, n) : undefined;
          if (m !== undefined) play(m);
        }
        break;
      }
      case "zxonline.gui.colourChange": {
        if (selectedNodes.size === 1) {
          const [n] = selectedNodes;
          const m = rules.has("colour") ? colourChangeMove(graph, n) : undefined;
          if (m !== undefined) play(m, n);
        }
        break;
      }
      case "zxonline.gui.paste": {
        const pastedData = await window.navigator.clipboard.readText();
        const parsed = parseTikzPicture(pastedData);
        if (parsed.result !== undefined) {
          let g = parsed.result;
          const nodes = g.nodeIds;
          if (nodes.length !== 0) {
            const n = nodes[0];
            while (graph.nodes.find(d => g.node(n)!.coord.equals(d.coord))) {
              g = g.shiftGraph(0.5, -0.5);
            }
          }

          const g1 = graph.insertGraph(g);
          const sel = new Set(g1.nodeIds);
          for (const n of graph.nodeIds) {
            sel.delete(n);
          }
          updateGraph(g1, true);
          updateSelection(sel, new Set());
        }
        break;
      }
      case "zxonline.gui.delete": {
        if (clickedEdgePoint.current !== undefined) {
          const [edgeId, pointIndex] = clickedEdgePoint.current;
          const g = (tug.current?.base ?? graph).updateEdgeData(edgeId, d => d.removePoint(pointIndex));
          dropTug();
          updateGraph(g, true);
          clickedEdgePoint.current = undefined;
        } else {
          const g = graph.removeNodes(selectedNodes).removeEdges(selectedEdges);
          updateGraph(g, true);
          updateSelection(new Set(), new Set());
        }
        break;
      }
      case "zxonline.gui.moveLeft": {
        moveSelectedNodes(-0.25, 0);
        break;
      }
      case "zxonline.gui.moveRight": {
        moveSelectedNodes(0.25, 0);
        break;
      }
      case "zxonline.gui.moveUp": {
        moveSelectedNodes(0, 0.25);
        break;
      }
      case "zxonline.gui.moveDown": {
        moveSelectedNodes(0, -0.25);
        break;
      }
      case "zxonline.gui.nudgeLeft": {
        moveSelectedNodes(-0.025, 0);
        break;
      }
      case "zxonline.gui.nudgeRight": {
        moveSelectedNodes(0.025, 0);
        break;
      }
      case "zxonline.gui.nudgeUp": {
        moveSelectedNodes(0, 0.025);
        break;
      }
      case "zxonline.gui.nudgeDown": {
        moveSelectedNodes(0, -0.025);
        break;
      }
      // Join Edges
      case "zxonline.gui.joinEdges": {
        if (selectedEdges.size > 1) {
          const g = graph.joinEdges(selectedEdges);
          if (!g.equals(graph)) {
            updateGraph(g, true);
          }
        }
        break;
      }
      // Split Edges
      case "zxonline.gui.splitEdges": {
        let g = graph;
        for (const e of selectedEdges) {
          g = g.splitEdge(e);
        }

        if (!g.equals(graph)) {
          updateGraph(g, true);
        }
        break;
      }
      case "zxonline.gui.mergeNodes": {
        if (selectedNodes.size > 0) {
          const g = graph.mergeNodes(selectedNodes);
          if (!g.equals(graph)) {
            updateGraph(g, true);
          }
        }
        break;
      }
      case "zxonline.gui.reflectNodesHorizontally": {
        updateGraph(graph.reflectNodes(selectedNodes, true), true);
        break;
      }
      case "zxonline.gui.reflectNodesVertically": {
        updateGraph(graph.reflectNodes(selectedNodes, false), true);
        break;
      }
      case "zxonline.gui.reverseEdges": {
        updateGraph(graph.reverseEdges(selectedEdges), true);
        break;
      }
      case "zxonline.gui.bringToFront": {
        const g = graph.reorderElements(selectedNodes, selectedEdges, "front");
        updateGraph(g, true);
        break;
      }
      case "zxonline.gui.sendToBack": {
        const g = graph.reorderElements(selectedNodes, selectedEdges, "back");
        updateGraph(g, true);
        break;
      }
      case "zxonline.gui.bringForward": {
        const g = graph.reorderElements(selectedNodes, selectedEdges, "forward");
        updateGraph(g, true);
        break;
      }
      case "zxonline.gui.sendBackward": {
        const g = graph.reorderElements(selectedNodes, selectedEdges, "backward");
        updateGraph(g, true);
        break;
      }
      case "zxonline.gui.selectAll": {
        updateSelection(new Set(graph.nodeIds), new Set());
        break;
      }
      case "zxonline.gui.deselectAll": {
        updateSelection(new Set(), new Set());
        break;
      }
      case "zxonline.gui.extendSelectionLeft": {
        if (selectedNodes.size !== 0) {
          const maxX = Array.from(selectedNodes)
            .map(n => graph.node(n)?.coord.x ?? 0)
            .reduce((a, b) => (a > b ? a : b));
          updateSelection(
            new Set(graph.nodes.filter(n => n.coord.x <= maxX).map(n => n.id)),
            selectedEdges
          );
        }
        break;
      }
      case "zxonline.gui.extendSelectionRight": {
        if (selectedNodes.size !== 0) {
          const minX = Array.from(selectedNodes)
            .map(n => graph.node(n)?.coord.x ?? 0)
            .reduce((a, b) => (a < b ? a : b));
          updateSelection(
            new Set(graph.nodes.filter(n => n.coord.x >= minX).map(n => n.id)),
            selectedEdges
          );
        }
        break;
      }
      case "zxonline.gui.extendSelectionUp": {
        if (selectedNodes.size !== 0) {
          const minY = Array.from(selectedNodes)
            .map(n => graph.node(n)?.coord.y ?? 0)
            .reduce((a, b) => (a < b ? a : b));
          updateSelection(
            new Set(graph.nodes.filter(n => n.coord.y >= minY).map(n => n.id)),
            selectedEdges
          );
        }
        break;
      }
      case "zxonline.gui.extendSelectionDown": {
        if (selectedNodes.size !== 0) {
          const maxY = Array.from(selectedNodes)
            .map(n => graph.node(n)?.coord.y ?? 0)
            .reduce((a, b) => (a > b ? a : b));
          updateSelection(
            new Set(graph.nodes.filter(n => n.coord.y <= maxY).map(n => n.id)),
            selectedEdges
          );
        }
        break;
      }
      case "zxonline.gui.selectTool": {
        setTool("select");
        break;
      }
      case "zxonline.gui.edgeTool": {
        setTool("pen");
        break;
      }
      case "zxonline.gui.zoomIn": {
        const coords = sceneCoords.zoomIn();
        if (coords.scale <= 1024) {
          updateSceneCoords(coords);
        }
        break;
      }
      case "zxonline.gui.zoomOut": {
        const coords = sceneCoords.zoomOut();
        if (coversViewport(coords, fit)) {
          updateSceneCoords(coords);
        }
        break;
      }
      case "zxonline.gui.centerViewport": {
        const viewport = document.getElementById("graph-editor-viewport")!;
        viewport.scrollLeft = sceneCoords.originX - viewport.clientWidth / 2;
        viewport.scrollTop = sceneCoords.originY - viewport.clientHeight / 2;
        break;
      }
      default: {
        capture = false;
        break;
      }
    }
    return capture;
  };

  const handleKeyDown = async (event: KeyboardEvent) => {
    if (!enabled) {
      return;
    }

    // ignore key events if focus is in an input field
    if (event.target instanceof HTMLElement && event.target.tagName === "INPUT") {
      return;
    }

    // handle Ctrl+A / Cmd+A for select all, in order to prevent text selection
    if (event.getModifierState(window.navigator.platform.includes("Mac") ? "Meta" : "Control")) {
      if (event.key === "a") {
        handleCommand("zxonline.gui.selectAll");
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    if (event.key === "Escape" && (pen.current || tug.current || uiState.draggingNodes || strokeRef.current)) {
      cancelDrag();
      return;
    }
    if (event.key === "Escape") {
      setChoice(undefined);
      setTool("select");
    }
    if (event.key.toLowerCase() === "p" && palette && !event.ctrlKey && !event.metaKey && !event.repeat && !pen.current) {
      event.preventDefault();
      setTool(tool === "pen" ? "select" : "pen");
    }
    if (event.key.toLowerCase() === "s" && !event.ctrlKey && !event.metaKey && !event.altKey &&
        !event.repeat && !uiState.mouseDownPos && !playing.current && !choice && !split &&
        tool === "select" && rules.has("fusion") && selectedNodes.size === 1) {
      const [node] = selectedNodes;
      if (graph.isSpider(node)) {
        event.preventDefault();
        beginSplit(graph, node);
      }
      return;
    }
    if (event.key === "i") {
      handleCommand("zxonline.gui.removeIdentity");
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    // c -> change the colour of the selected spider
    if (event.key === "c" && !event.metaKey && !event.ctrlKey) {
      handleCommand("zxonline.gui.colourChange");
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    // Delete / Backspace -> delete selection (or clicked edge point)
    if (event.key === "Delete" || event.key === "Backspace") {
      handleCommand("zxonline.gui.delete");
      event.preventDefault();
      event.stopPropagation();
      return;
    }
  };

  const handleScrollWheel = (event: TargetedWheelEvent<SVGSVGElement>) => {
    const CTRL = window.navigator.platform.includes("Mac") ? "Meta" : "Control";
    if (event.getModifierState(CTRL)) {
      event.preventDefault();
      let delta = event.deltaY * -0.01;
      if (delta > 1) {
        delta = 1;
      } else if (delta < -1) {
        delta = -1;
      }
      const coords = sceneCoords.setZoom(sceneCoords.zoom + delta);
      if (coversViewport(coords, fit)) {
        updateSceneCoords(coords, mousePositionToCoord(event));
      }
    }
  };

  // Show the squeeze while held, then launch from exactly that pose.
  const drop = uiState.drop;
  const preview = drop?.choices[0].move.motion;
  const frame = animationFrame ?? (preview?.fusion || preview?.passage || preview?.pop
    ? frameAt({ ...preview, from: graph }, 0) : undefined);
  const shown = frame?.graph ?? placement?.graph ?? drawing ?? graph;
  const fusion = frame?.fusion;
  // Paint the incoming box over the spider until it has sunk into the ink.
  const front = frame?.front ?? preview?.push?.incoming;
  const visibleNodes = shown.nodes;
  if (front !== undefined) visibleNodes.sort((a, b) => Number(a.id === front) - Number(b.id === front));
  const dragging = tug.current?.held ? tug.current.grab : undefined;
  const showPinsOn = frame ? frame.releasedWire?.edge : tug.current?.grab.edge ?? uiState.highlightEdge;
  const pinPoint = pin && (!pin.dropped || pin.dropped === shown.edge(pin.edge))
    ? shown.edge(pin.edge)?.points[pin.index] : undefined;
  const lanes = frame?.lanes ?? wireLanes(shown);
  const tangents = wireTangents(shown);
  const choiceAt = choice !== undefined ? sceneCoords.coordToScreen(choice.at) : undefined;
  // the choice sits above the place it is about, unless that would be off the top
  const choiceBelow =
    choiceAt !== undefined &&
    choiceAt.y - (document.getElementById("graph-editor-viewport")?.scrollTop ?? 0) < sceneCoords.scale * 0.55 + 48;

  return (
    <div
      id="graph-editor-viewport"
      aria-busy={!!animationFrame || rescaling}
      ref={board}
      class={fit ? "frame fitted" : "frame"}
      style={{
        height: "100%",
        maxHeight: "100%",
        minHeight: 0,
        overflowX: fit ? "hidden" : "scroll",
        overflowY: fit ? "hidden" : "scroll",
      }}
    >
      <svg
        id="graph-editor"
        viewBox={fit ? `0 0 ${sceneCoords.screenWidth} ${sceneCoords.screenHeight}` : undefined}
        style={{
          height: fit ? "100%" : `${sceneCoords.screenHeight}px`,
          width: fit ? "100%" : `${sceneCoords.screenWidth}px`,
          display: "block",
          backgroundColor: enabled ? "white" : "#eeeeee",
          outline: "none",
          touchAction: "none",
          cursor: dragging ? "grabbing" : tool === "pen" ? `url("${penIcon}") 3 27, crosshair` : "default",
        }}
        tabindex={0}
        aria-description={rules.has("fusion") ? "Shake a spider to split it, or select it and press S." : undefined}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={cancelDrag}
        onLostPointerCapture={event => {
          if (event.buttons) cancelDrag();
        }}
        onWheel={handleScrollWheel}
        onContextMenu={event => {
          // Prevent context menu when using smart tool with right-click
          event.preventDefault();
        }}
      >
        <g id="grid"></g>
        <g id="edgeLayer">
          {frame?.falling.map(f => (
            <Edge
              key={`falling-${f.edge.id}`}
              data={f.edge}
              sourceData={f.source}
              targetData={f.target}
              lane={f.lane}
              fall={f.t}
              sceneCoords={sceneCoords}
            />
          ))}
          {shown.edges.map(edgeData => (
            <Edge
              key={edgeData.id}
              data={edgeData}
              sourceData={shown.node(edgeData.source)!}
              targetData={shown.node(edgeData.target)!}
              lane={(lanes.get(edgeData.id) ?? 0) * (frame?.edgeGrow.get(edgeData.id)?.spread ?? 1)}
              tangents={tangents}
              grow={frame?.edgeGrow.get(edgeData.id)?.length}
              opacity={frame?.edgeOpacity.get(edgeData.id)}
              selected={freeEdit && selectedEdges.has(edgeData.id)}
              highlighted={
                freeEdit && (uiState.highlightEdge === edgeData.id || selectedEdges.has(edgeData.id))
              }
              draggable={tool === "select" && !dragging && !frame && !split}
              curveOverride={frame?.releasedWire?.edge === edgeData.id ? frame.releasedWire.curve : frame?.curves?.get(edgeData.id)}
              dots={tool === "select" && !split && showPinsOn === edgeData.id}
              loosePoint={dragging?.edge === edgeData.id && !pin ? dragging.index : undefined}
              onPointerDown={() => (clickedEdge.current = edgeData.id)}
              onMouseOver={() => updateUIState({ highlightEdge: edgeData.id })}
              onMouseOut={() => {
                if (uiState.highlightEdge === edgeData.id) {
                  updateUIState({ highlightEdge: undefined });
                }
              }}
              sceneCoords={sceneCoords}

            />
          ))}
        </g>
        {fusion && (
          <FusionBridge a={shown.node(fusion.survivor)!} b={shown.node(fusion.absorbed)!} looks={frame?.nodes} sceneCoords={sceneCoords} />
        )}
        {frame?.bridges?.map(([a, b]) => (
          <FusionBridge key={a} a={shown.node(a)!} b={shown.node(b)!} looks={frame.nodes} sceneCoords={sceneCoords} />
        ))}
        <g id="nodeLayer">
          {frame?.boxes?.map(({ data, angle, scale }, i) => (
            <Node key={`flight-${i}`} idPrefix={`flight-${i}-`} data={data} angle={angle}
              look={{ scale }} sceneCoords={sceneCoords} />
          ))}
          {visibleNodes.map(data => (
            <Node
              key={data.id}
              data={data}
              look={frame?.nodes.get(data.id)}
              addition={phasePlacement?.graph === shown && phasePlacement.node === data.id
                ? phasePlacement.addition : undefined}
              hideBoundary={!freeEdit}
              angle={(t => (t ? Math.atan2(t.direction.y, t.direction.x) : undefined))(tangents.get(data.id))}
              selected={!frame && !placement && selectedNodes.has(data.id)}
              highlight={placement?.node === data.id || uiState.edgeStartNode === data.id || uiState.edgeEndNode === data.id}
              fusing={!frame && (drop?.target === data.id || drop?.dragged === data.id)}
              sceneCoords={sceneCoords}
            />
          ))}
        </g>
        <g id="effectLayer" style={{ pointerEvents: "none" }}>
          {pinPoint && board.current && <Pushpin at={sceneCoords.coordToScreen(pinPoint)} dropped={!!pin?.dropped} view={board.current} />}
          {frame?.poofs.map((poof, i) => (
            <Poof
              key={i}
              at={sceneCoords.coordToScreen(poof.at)}
              t={poof.t}
              radius={sceneCoords.scale * 0.58}
            />
          ))}
          {missed !== undefined && (
            <polyline
              class="zx-missed"
              points={missed.map(c => sceneCoords.coordToScreen(c)).map(c => `${c.x},${c.y}`).join(" ")}
              fill="none"
              stroke="#e04f48"
              stroke-width={2}
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-dasharray="1 6"
            />
          )}
          {uiState.stroke !== undefined && uiState.stroke.length > 1 && (
            <polyline
              points={uiState.stroke.map(c => `${c.x},${c.y}`).join(" ")}
              fill="none"
              stroke={INK}
              stroke-width={2}
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-dasharray="1 6"
            />
          )}
        </g>
        <g id="selectionLayer">
          <rect
            x={uiState.selectionRect?.x ?? 0}
            y={uiState.selectionRect?.y ?? 0}
            width={uiState.selectionRect?.width ?? 0}
            height={uiState.selectionRect?.height ?? 0}
            fill="rgba(150, 150, 200, 0.2)"
            stroke="rgba(150, 150, 200, 1)"
            stroke-dasharray="5,2"
            style={{
              opacity: uiState.showSelectionRect ? 1 : 0,
              pointerEvents: "none",
              transition: config.getConfigBool("enableAnimations") ? "opacity 0.3s ease-out" : "none",
            }}
          />
        </g>
      </svg>
      {split && (
        <SplitEditor graph={graph} initial={split} hideBoundary={!freeEdit}
          onClose={() => setDraft(undefined)}
          onApply={result => {
            const m = splitMove(graph, result);
            if (m) play(m);
          }} />
      )}
      {choice !== undefined && choiceAt !== undefined && (
        <div
          ref={chooser}
          class={choiceBelow ? "zx-chooser below" : "zx-chooser"}
          style={{
            left: `${choiceAt.x}px`,
            top: `${choiceAt.y + (choiceBelow ? 1 : -1) * sceneCoords.scale * 0.55}px`,
          }}
        >
          {choice.choices.map((c, i) => (
            <button
              key={i}
              type="button"
              aria-label={c.kind === "Z" ? "Add a green spider" : c.kind === "X" ? "Add a red spider" :
                c.kind === "HH" ? "Add two colour change boxes" : c.label}
              onPointerDown={event => {
                event.stopPropagation();
                event.preventDefault();
                const select = choice.select;
                setChoice(undefined);
                if ("run" in c) c.run();
                else play(c.move, select);
              }}
            >
              {c.kind === "HH" && (
                <svg width="26" height="12" viewBox="0 0 26 12">
                  <rect x="1" y="1" width="10" height="10" rx="2" fill={ZXNodeStyles[ZXNodeType.Hadamard].fill} />
                  <rect x="15" y="1" width="10" height="10" rx="2" fill={ZXNodeStyles[ZXNodeType.Hadamard].fill} />
                </svg>
              )}
              {(c.kind === "Z" || c.kind === "X") && (
                <svg width="18" height="18" viewBox="-9 -9 18 18">
                  <path d={blobPath(8)} fill={ZXNodeStyles[c.kind === "Z" ? ZXNodeType.Z : ZXNodeType.X].fill} />
                </svg>
              )}
              {c.kind === undefined && c.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default GraphEditor;

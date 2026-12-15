import { TargetedPointerEvent } from "preact";
import { useContext, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { Coord, EdgeData } from "../lib/Data";
import Graph from "../lib/Graph";
import { Split } from "../lib/Rewrites";
import SceneCoords from "../lib/SceneCoords";
import { wireLanes, wireTangents } from "../lib/WireShape";
import { INK, ZXNodeStyles } from "../lib/ZXStyles";
import { blobPath, phaseInk, phaseName, phasePath } from "../../website/spider-ink.js";
import ConfigContext from "./ConfigContext";
import Edge from "./Edge";
import Node from "./Node";
import { splitScene as scene, splitView } from "./SplitView";

// Offer the action by the tapped spider, on the clearest side of it.
export function SplitButton({ graph, node, view, scene, onStart }: {
  graph: Graph; node: number; view: HTMLElement; scene: SceneCoords; onStart: () => void;
}) {
  const spider = graph.node(node)!;
  const c = scene.coordToScreen(spider.coord);
  const r = Math.max(21, scene.scale * 0.34);
  const clearance = (p: Coord) => Math.min(
    p.x - view.scrollLeft - 45, view.scrollLeft + view.clientWidth - p.x - 45,
    p.y - view.scrollTop - 22, view.scrollTop + view.clientHeight - p.y - 22,
    ...graph.nodes.filter(n => n.id !== node).map(n => {
      const q = scene.coordToScreen(n.coord);
      return Math.max(Math.abs(q.x - p.x) - 43, Math.abs(q.y - p.y) - 20) - r;
    })
  );
  const at = [c.shift(0, -r - 28), c.shift(0, r + 28),
    ...[-1, 1].flatMap(x => [-1, 1].map(y => c.shift(x * (r + 31), y * (r + 24)))),
    c.shift(r + 51, 0), c.shift(-r - 51, 0)]
    .map(p => new Coord(
      Math.max(view.scrollLeft + 45, Math.min(p.x, view.scrollLeft + view.clientWidth - 45)),
      Math.max(view.scrollTop + 22, Math.min(p.y, view.scrollTop + view.clientHeight - 22))
    ))
    .filter(p => Math.abs(p.x - c.x) >= r + 43 || Math.abs(p.y - c.y) >= r + 20)
    .sort((a, b) => Math.min(8, clearance(b)) - Math.min(8, clearance(a)))[0] ?? c;
  return (
    <button class="zx-split-start zx-text-button" style={{ left: at.x, top: at.y }} onClick={onStart}>
      <svg width="25" height="18" viewBox="0 0 25 18" aria-hidden="true" fill={ZXNodeStyles[spider.type].fill}>
        <path d="M5 11 L20 7" stroke={INK} stroke-width="1.8" />
        <path d={blobPath(5)} transform="translate(5 11)" />
        <path d={blobPath(5)} transform="translate(20 7) rotate(90)" />
      </svg>
      Split
    </button>
  );
}

type Grab = { edge: number; start: Coord; pointerId: number; at?: Coord };

function activate(event: KeyboardEvent, action: () => void) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    action();
  }
}

export default function SplitEditor({ graph, initial, hideBoundary, onClose, onApply }: {
  graph: Graph; initial: Split; hideBoundary: boolean; onClose: () => void; onApply: (result: Split) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const drawing = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [split, setSplit] = useState(initial);
  const [grab, setGrab] = useState<Grab>();
  const animate = useContext(ConfigContext).getConfigBool("enableAnimations");

  useLayoutEffect(() => {
    const panel = dialog.current!, svg = drawing.current!;
    panel.showModal();
    panel.focus({ preventScroll: true });
    const fit = () => setSize({ w: svg.clientWidth, h: svg.clientHeight });
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(svg);
    return () => {
      resize.disconnect();
      panel.close();
      document.getElementById("graph-editor")?.focus({ preventScroll: true });
    };
  }, []);

  const { w, h } = size;
  const view = useMemo(() => splitView(graph, split, w || 400, h || 300), [graph, split, w, h]);
  const { graph: shown, handles, radius } = view;
  const spider = graph.node(split.node)!;
  const fill = ZXNodeStyles[spider.type].fill;
  const halves = [split.node, graph.freshNodeId];
  const lanes = wireLanes(shown), tangents = wireTangents(shown);
  const giveQuarter = (i: number) => setSplit(s => ({ ...s, quarters: (s.quarters + (i ? 1 : 3)) % 4 }));
  const switchWire = (id: number) => setSplit(s => ({
    ...s, moving: s.moving.includes(id) ? s.moving.filter(e => e !== id) : [...s.moving, id],
  }));

  // Return the enlarged drawing to the original spider as it starts
  // separating on the page. The animation never gates the edit.
  const apply = () => {
    const panel = dialog.current!;
    const target = document.getElementById(`node-${split.node}`) as SVGGraphicsElement | null;
    const centre = target?.getScreenCTM();
    onApply(split);
    if (!animate || !centre || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onClose();
      return;
    }
    panel.inert = true;
    const box = drawing.current!.getBoundingClientRect();
    const x = centre.e - box.left - w / 2, y = centre.f - box.top - h / 2;
    const timing = { duration: 180, easing: "ease-in-out" };
    panel.querySelector(".zx-split-ink")!.animate(
      [{ transform: "none" }, { transform: `translate(${x}px, ${y}px) scale(0.26)` }], timing
    );
    const fade = panel.animate([{ opacity: 1 }, { opacity: 0 }], timing);
    fade.onfinish = fade.oncancel = onClose;
  };

  const point = (event: PointerEvent) => {
    const box = drawing.current!.getBoundingClientRect();
    return scene.coordFromScreen(new Coord(event.clientX - box.left - w / 2, event.clientY - box.top - h / 2));
  };
  const newHalf = (p: Coord) => p.x * split.normal.x + p.y * split.normal.y > 0;
  const take = (event: TargetedPointerEvent<SVGGElement>, edge: number) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    drawing.current!.setPointerCapture(event.pointerId);
    setGrab({ edge, pointerId: event.pointerId, start: point(event) });
  };
  const drag = (event: PointerEvent) => {
    if (!grab || event.pointerId !== grab.pointerId) return;
    const at = point(event);
    if (grab.at || Math.hypot(at.x - grab.start.x, at.y - grab.start.y) * scene.scale > 6)
      setGrab({ ...grab, at });
  };
  const release = (event: PointerEvent) => {
    if (!grab || event.pointerId !== grab.pointerId) return;
    const at = point(event);
    if (Math.abs(at.x) * scene.scale <= w / 2 && Math.abs(at.y) * scene.scale <= h / 2 &&
        (!grab.at || newHalf(at) !== split.moving.includes(grab.edge))) switchWire(grab.edge);
    setGrab(undefined);
  };

  const wire = (e: EdgeData) => {
    const held = grab?.edge === e.id ? grab.at : undefined;
    const end = (id: number) => {
      const n = shown.node(id)!;
      return held && halves.includes(id) ? n.setCoord(held) : n;
    };
    return <Edge data={held ? e.setPoints(e.source === split.node || e.source === graph.freshNodeId
        ? e.points.slice(2) : e.points.slice(0, -2)) : e}
      sourceData={end(e.source)} targetData={end(e.target)} sceneCoords={scene}
      lane={lanes.get(e.id)} tangents={tangents} />;
  };

  return (
    <dialog ref={dialog} aria-label="Split spider" class={animate ? "zx-split motion" : "zx-split"}
      onCancel={e => { e.preventDefault(); onClose(); }}
      onKeyDown={e => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}>
      <header>
        <button class="zx-text-button" onClick={() => onClose()}>Cancel</button>
        <span class="zx-split-total">Total phase
          <svg width="28" height="28" viewBox="-14 -14 28 28" role="img" aria-label={phaseName(spider.turns)}>
            <path d={blobPath(12)} fill={fill} />
            {spider.turns > 0 && <path d={phasePath(12, spider.turns)} fill={phaseInk} />}
          </svg>
        </span>
        <button class="zx-text-button zx-split-done" onClick={apply}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2 8L6 12L14 3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          Split
        </button>
      </header>
      <svg ref={drawing} class={grab ? "zx-split-picture grabbing" : "zx-split-picture"}
        onPointerMove={drag} onPointerUp={release} onPointerCancel={() => setGrab(undefined)}
        onLostPointerCapture={() => setGrab(undefined)}>
        <g transform={`translate(${w / 2} ${h / 2})`}>
          <g class="zx-split-ink">
            <g opacity="0.25" pointer-events="none">
              {shown.edges.filter(e => !handles.has(e.id) && !halves.every(id => e.source === id || e.target === id))
                .map(e => <g key={e.id}>{wire(e)}</g>)}
            </g>
            <line x1={scene.coordToScreen(view.a).x} y1={scene.coordToScreen(view.a).y}
              x2={scene.coordToScreen(view.b).x} y2={scene.coordToScreen(view.b).y} stroke={INK} stroke-width="3" />
            {Array.from(handles.keys(), id => (
              <g key={id} class="zx-split-wire" onPointerDown={e => take(e, id)}>{wire(shown.edge(id)!)}</g>
            ))}
            <g class="zx-split-context" pointer-events="none">
              {shown.nodes.filter(n => !halves.includes(n.id)).map(n => {
                const t = tangents.get(n.id);
                return <Node key={n.id} data={n} idPrefix="split-" hideBoundary={hideBoundary} sceneCoords={scene}
                  look={{ scale: 0.92 }}
                  angle={t && Math.atan2(t.direction.y, t.direction.x)} />;
              })}
            </g>
            {Array.from(handles, ([id, p], index) => {
              const at = scene.coordToScreen(p);
              return (
                <g key={id} class="zx-split-handle" data-wire={id}
                  transform={`translate(${at.x} ${at.y})`} role="button" tabindex={0}
                  aria-label={`Move wire ${index + 1} to the other spider`}
                  onPointerDown={e => take(e, id)} onKeyDown={e => activate(e, () => switchWire(id))}
                  onClick={e => { if (e.detail === 0) switchWire(id); }}
                  visibility={grab?.edge === id && grab.at ? "hidden" : "visible"}>
                  <circle r="22" fill="transparent" />
                  <circle r="9" fill="white" stroke={INK} stroke-width="2.5" />
                </g>
              );
            })}
            {halves.map((id, i) => {
              const n = shown.node(id)!;
              const at = scene.coordToScreen(n.coord);
              const r = radius * scene.scale;
              const active = grab?.at && newHalf(grab.at) === !!i;
              return (
                <g key={id} class={active ? "zx-split-half target" : "zx-split-half"}
                  role="button" tabindex={0} aria-label={`Phase, ${phaseName(n.turns)}. Give this spider a quarter turn from the other spider`}
                  onClick={() => giveQuarter(i)} onKeyDown={e => activate(e, () => giveQuarter(i))}>
                  <circle cx={at.x} cy={at.y} r={r + 6} fill={fill} />
                  <Node data={n} idPrefix="split-" sceneCoords={scene}
                    look={{ scale: radius / (0.2 * ZXNodeStyles[n.type].size) }} />
                </g>
              );
            })}
          </g>
        </g>
      </svg>
      <footer>
        {handles.size > 0 && <span>
          <svg width="32" height="20" viewBox="0 0 32 20" aria-hidden="true">
            <path d="M1 14Q16 11 31 5" fill="none" stroke={INK} stroke-width="2" stroke-linecap="round" />
            <circle cx="16" cy="10" r="5" fill="white" stroke={INK} stroke-width="2" />
          </svg>
          Tap a wire to switch spiders
        </span>}
        <span>
          <svg width="22" height="22" viewBox="-11 -11 22 22" aria-hidden="true">
            <path d={blobPath(9)} fill={fill} />
            <path d={phasePath(9, 0.25)} fill={phaseInk} />
          </svg>
          Tap a spider to give it a quarter turn
        </span>
      </footer>
    </dialog>
  );
}

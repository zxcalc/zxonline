import { ComponentProps, TargetedPointerEvent } from "preact";
import { useContext, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { Coord, EdgeData } from "../lib/Data";
import Graph from "../lib/Graph";
import { Split } from "../lib/Rewrites";
import { wireCurve, wireLanes, wireTangents } from "../lib/WireShape";
import { INK, ZXNodeStyles } from "../lib/ZXStyles";
import { blobPath, phaseInk, phaseName, phasePath } from "../../website/spider-ink.js";
import { spring } from "../../website/spider-motion.js";
import ConfigContext from "./ConfigContext";
import Edge from "./Edge";
import Node from "./Node";
import { splitScene as scene, splitView, swayWire } from "./SplitView";

type Grab = { edge: number; start: Coord; pointerId: number; at?: Coord };

// Animate only the movable wires. The ink and the hit area share one
// curve, even while the tip springs across to the other spider.
function SwingingWire({ atSource, radius, index, ...edge }: ComponentProps<typeof Edge> & {
  atSource: boolean; radius: number; index: number;
}) {
  const { data, sourceData, targetData, lane, tangents } = edge;
  const rest = useMemo(() => wireCurve(data,sourceData,targetData,lane,tangents),
    [data, sourceData, targetData, lane, tangents]);
  const [curve, setCurve] = useState(rest);
  const previous = useRef({ data, curve });
  useLayoutEffect(() => {
    let frame: number;
    const { data: old, curve: from } = previous.current;
    const start = performance.now();
    const switching = from.length === rest.length && (old.source !== data.source || old.target !== data.target);
    const draw = (now: number) => {
      const beat = (now - index * 85) * Math.PI * 2 / 1750;
      let next = swayWire(rest, atSource, radius, beat);
      if (switching && now-start < 285) {
        const t = spring((now-start)/285);
        next = next.map((p,i) => {
          const q = from[i];
          return q.shift((p.x-q.x)*t, (p.y-q.y)*t);
        });
      }
      previous.current = { data, curve: next };
      setCurve(next);
      frame = requestAnimationFrame(draw);
    };
    draw(start);
    return () => cancelAnimationFrame(frame);
  }, [rest, atSource, radius, index, data]);
  return <Edge {...edge} curveOverride={curve} />;
}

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
  const pressedOutside = useRef(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [split, setSplit] = useState(initial);
  const [grab, setGrab] = useState<Grab>();
  const motion = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);
  const [reduce, setReduce] = useState(motion.matches);
  const animate = useContext(ConfigContext).getConfigBool("enableAnimations") && !reduce;

  useLayoutEffect(() => {
    const panel = dialog.current!, svg = drawing.current!;
    panel.showModal();
    panel.focus({ preventScroll: true });
    const fit = () => setSize({ w: svg.clientWidth, h: svg.clientHeight });
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(svg);
    const syncMotion = () => setReduce(motion.matches);
    motion.addEventListener("change",syncMotion);
    // The course and Playground embed the canvas in a same-origin frame.
    // Mobile WebKit doesn't dispatch a click for taps on plain text.
    // Require a whole tap on the surrounding page, excluding scrolls
    // and the release of the shake that opened the dialog.
    const host = window.frameElement?.ownerDocument;
    let press: PointerEvent | undefined;
    const outsidePress = (e: PointerEvent) => {
      if (e.isPrimary && e.button === 0) press = e;
    };
    const outsideRelease = (e: PointerEvent) => {
      if (press?.pointerId !== e.pointerId) return;
      if (e.type === "pointerup" && Math.hypot(e.clientX-press.clientX,e.clientY-press.clientY) <= 10) onClose();
      press = undefined;
    };
    host?.addEventListener("pointerdown", outsidePress, true);
    host?.addEventListener("pointerup", outsideRelease, true);
    host?.addEventListener("pointercancel", outsideRelease, true);
    return () => {
      motion.removeEventListener("change",syncMotion);
      host?.removeEventListener("pointerdown", outsidePress, true);
      host?.removeEventListener("pointerup", outsideRelease, true);
      host?.removeEventListener("pointercancel", outsideRelease, true);
      resize.disconnect();
      panel.close();
      if (document.hasFocus()) document.getElementById("graph-editor")?.focus({ preventScroll: true });
    };
  }, []);

  const { w, h } = size;
  const view = useMemo(() => splitView(graph, split, w || 400, h || 300), [graph, split, w, h]);
  const { graph: shown, handles, radius } = view;
  const spider = graph.node(split.node)!;
  const fill = ZXNodeStyles[spider.type].fill;
  const halves = [split.node, graph.freshNodeId];
  const lanes = useMemo(() => wireLanes(shown), [shown]);
  const tangents = useMemo(() => wireTangents(shown), [shown]);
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
    if (!animate || !centre) {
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

  const wire = (e: EdgeData, index?: number) => {
    const held = grab?.edge === e.id ? grab.at : undefined;
    const end = (id: number) => {
      const n = shown.node(id)!;
      return held && halves.includes(id) ? n.setCoord(held) : n;
    };
    const atSource = halves.includes(e.source);
    const props = {
      data: held ? e.setPoints(atSource ? e.points.slice(2) : e.points.slice(0,-2)) : e,
      sourceData: end(e.source), targetData: end(e.target), sceneCoords: scene,
      lane: lanes.get(e.id), tangents,
    };
    return animate && index !== undefined && !held
      ? <SwingingWire {...props} atSource={atSource} radius={radius} index={index} />
      : <Edge {...props} />;
  };

  return (
    <dialog ref={dialog} aria-label="Split spider" class={animate ? "zx-split motion" : "zx-split"}
      onPointerDown={e => {
        // Capturing a wire can retarget its final click to the empty SVG.
        // Only dismiss for a new press that started on the background.
        if (e.isPrimary && e.button === 0)
          pressedOutside.current = !(e.target as Element).closest("button, [role=button], .zx-split-wire");
      }}
      onPointerCancel={() => { pressedOutside.current = false; }}
      onClick={e => {
        if (pressedOutside.current && e.detail > 0) onClose();
        pressedOutside.current = false;
      }}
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
            {Array.from(handles, ([id, p], index) => {
              const at = scene.coordToScreen(p);
              return (
                <g key={id} class="zx-split-wire" role="button" tabindex={0}
                  aria-label={`Move wire ${index + 1} to the other spider`}
                  onPointerDown={e => take(e, id)} onKeyDown={e => activate(e, () => switchWire(id))}
                  onClick={e => { if (e.detail === 0) switchWire(id); }}>
                  {wire(shown.edge(id)!, index)}
                  {/* Keep an easy touch target without putting a mark on the wire. */}
                  <circle class="zx-split-handle" data-wire={id} cx={at.x} cy={at.y} r="10"
                    fill="transparent" visibility={grab?.edge === id && grab.at ? "hidden" : "visible"} />
                </g>
              );
            })}
            <g class="zx-split-context" pointer-events="none">
              {shown.nodes.filter(n => !halves.includes(n.id)).map(n => {
                const t = tangents.get(n.id);
                return <Node key={n.id} data={n} idPrefix="split-" hideBoundary={hideBoundary} sceneCoords={scene}
                  look={{ scale: 0.92 }}
                  angle={t && Math.atan2(t.direction.y, t.direction.x)} />;
              })}
            </g>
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
            <path d="M5 14Q16 11 27 5" fill="none" stroke="#d9dada" stroke-width="9" stroke-linecap="round" />
            <path d="M5 14Q16 11 27 5" fill="none" stroke={INK} stroke-width="2" stroke-linecap="round" />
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

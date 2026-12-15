import { useContext, useLayoutEffect, useState } from "preact/hooks";
import { NodeData, ZXNodeType } from "../lib/Data";
import SceneCoords from "../lib/SceneCoords";
import { INK, ZXNodeStyles } from "../lib/ZXStyles";
import { blobPath, fusionPath, phaseInk, phaseName, phasePath } from "../../website/spider-ink.js";
import { fusionTurns } from "../../website/spider-motion.js";
import { NodeLook } from "../lib/Rewrites";
import ConfigContext from "./ConfigContext";

interface NodeProps {
  data: NodeData;
  idPrefix?: string;
  selected?: boolean;
  highlight?: boolean;
  fusing?: boolean;
  // set while a rewrite is being shown: the node may be part-grown or changing colour
  look?: NodeLook;
  addition?: { from: number; amount: number };
  // boundaries are drawn as a small dot when diagrams are being built, and not at all in a lesson
  hideBoundary?: boolean;
  // a box on a wire is turned to lie along it: the wire's direction there, in radians (y up)
  angle?: number;
  sceneCoords: SceneCoords;
}

// Each spider is turned by its own fixed amount, so no two dots look stamped.
const turn = (id: number): number => ((id * 137.5) % 360 + 360) % 360;

export function FusionBridge({ a, b, looks, sceneCoords }: {
  a: NodeData; b: NodeData; looks?: Map<number, NodeLook>; sceneCoords: SceneCoords;
}) {
  const p = sceneCoords.coordToScreen(a.coord), q = sceneCoords.coordToScreen(b.coord);
  const style = ZXNodeStyles[a.type];
  const r = sceneCoords.scale * 0.2 * style.size;
  const path = fusionPath([p.x, p.y], [q.x, q.y], r * (looks?.get(a.id)?.scale ?? 1), r * (looks?.get(b.id)?.scale ?? 1), 1);
  return path ? <path class="zx-fusion-bridge" fill={style.fill} d={path} style={{ pointerEvents: "none" }} /> : null;
}

// Repeated pointer moves over the same spider and the final drop all
// share one sweep. Only the drawing interpolates, never the stored turn.
function AddedTurn({ radius, from, amount, to }: {
  radius: number; from: number; amount: number; to: number;
}) {
  const [turns, setTurns] = useState(from);
  useLayoutEffect(() => {
    const start = performance.now();
    let frame: number;
    const draw = (now: number) => {
      const t = (now-start)/370;
      setTurns(fusionTurns(from,amount,to,t));
      if (t < 1) frame = requestAnimationFrame(draw);
    };
    draw(start);
    return () => cancelAnimationFrame(frame);
  }, [from,amount,to]);
  const path = phasePath(radius,turns);
  return path ? <path class="zx-phase" d={path} fill={phaseInk} pointer-events="none"/> : null;
}

const Node = ({ data, idPrefix = "", selected, highlight, fusing, look, addition, hideBoundary, angle, sceneCoords }: NodeProps) => {
  const config = useContext(ConfigContext);
  const coord = sceneCoords.coordToScreen(data.coord);
  const r = sceneCoords.scale * 0.2;
  const nodeStyle = ZXNodeStyles[data.type];
  const nodeR = r * nodeStyle.size;
  const scale = look?.scale ?? 1;
  const fade = config.getConfigBool("enableAnimations") ? "opacity 0.2s ease-out" : "none";

  const turns = look?.turns ?? data.turns;
  const stretch = look?.jelly?.stretch ?? 1;
  const wedge = phasePath(nodeR * Math.min(stretch, 1 / stretch), turns);
  const spider = data.type === ZXNodeType.Z || data.type === ZXNodeType.X;

  const shapeFor = (type: ZXNodeType, opacity: number = 1) => {
    const style = ZXNodeStyles[type];
    if (style.shape === "rectangle") {
      return (
        <rect
          x={-nodeR}
          y={-nodeR}
          width={2 * nodeR}
          height={2 * nodeR}
          rx={nodeR * 0.16}
          transform={`rotate(${(-(angle ?? 0) * 180) / Math.PI})`}
          fill={style.fill}
          opacity={opacity}
        />
      );
    }
    if (type === ZXNodeType.Boundary) {
      return <circle r={nodeR} fill={style.fill} opacity={hideBoundary ? 0 : opacity} />;
    }
    return (
      <path
        d={blobPath(nodeR, look?.jelly, turn(data.id))}
        transform={`rotate(${turn(data.id)})`}
        fill={style.fill}
        opacity={opacity}
      />
    );
  };

  const isBoundary = data.type === ZXNodeType.Boundary;
  const haloR = isBoundary ? r * 0.7 : nodeR + r * 0.45;

  return (
    <g id={`${idPrefix}node-${data.id}`} transform={`translate(${coord.x}, ${coord.y})`}
      role={spider ? "img" : undefined} data-turns={spider ? turns : undefined}
      aria-label={spider ? `${data.type === ZXNodeType.Z ? "Green" : "Red"} spider, ${phaseName(turns)}` : undefined}>
      {/* where something can be dropped, or is about to join */}
      <circle
        r={nodeR + r * 0.7}
        fill={isBoundary ? INK : nodeStyle.fill}
        style={{ pointerEvents: "none", opacity: fusing ? 0.25 : 0, transition: fade }}
      />
      {/* selection */}
      <circle
        r={haloR}
        fill="none"
        stroke={INK}
        stroke-width={1.6}
        stroke-dasharray="2 5"
        stroke-linecap="round"
        style={{ pointerEvents: "none", opacity: selected ? 0.8 : 0, transition: fade }}
      />
      <g transform={`scale(${scale})`}>
        {shapeFor(data.type)}
        {look?.other !== undefined && shapeFor(look.other, look.otherOpacity ?? 0)}
        {addition && config.getConfigBool("enableAnimations") && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? <AddedTurn radius={nodeR} from={addition.from} amount={addition.amount} to={turns} />
          : wedge && <path class="zx-phase" d={wedge} fill={phaseInk} opacity={look?.phaseOpacity ?? 1} pointer-events="none" />}
      </g>
      {/* a wire is being drawn from or to here */}
      {highlight && (
        <circle r={haloR} stroke={INK} fill="none" stroke-width={2.5} style={{ pointerEvents: "none" }} />
      )}
    </g>
  );
};

export default Node;

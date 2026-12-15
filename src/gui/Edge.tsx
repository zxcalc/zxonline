import { useContext } from "preact/hooks";
import { Coord, EdgeData, NodeData } from "../lib/Data";
import SceneCoords from "../lib/SceneCoords";
import { Through, WireCurve, wireCurve } from "../lib/WireShape";
import { INK } from "../lib/ZXStyles";
import ConfigContext from "./ConfigContext";

interface EdgeProps {
  data: EdgeData;
  sourceData: NodeData;
  targetData: NodeData;
  selected?: boolean;
  highlighted?: boolean;
  dots?: boolean;
  // During a pull this point is under the pointer and has not been pinned yet.
  loosePoint?: number;
  curveOverride?: WireCurve;
  draggable?: boolean;
  // which way the wire bows when it shares both ends with other wires (see wireLanes)
  lane?: number;
  // the boxes that sit on wires, and the direction of the wire through each (see wireTangents)
  tangents?: Map<number, Through>;
  opacity?: number;
  // set (0 to 1) while a new wire is running out from one end to the other
  grow?: number;
  // set (0 to 1) while the wire is being cut: its two halves drop away
  fall?: number;
  onPointerDown?: () => void;
  onMouseOver?: () => void;
  onMouseOut?: () => void;
  sceneCoords: SceneCoords;
}

const Edge = ({
  data,
  sourceData,
  targetData,
  selected,
  highlighted,
  dots,
  loosePoint,
  curveOverride,
  draggable,
  lane,
  tangents,
  opacity,
  grow,
  fall,
  onPointerDown,
  onMouseOver,
  onMouseOut,
  sceneCoords,
}: EdgeProps) => {
  const config = useContext(ConfigContext);
  const strokeWidth = sceneCoords.scale * 0.052;

  // The shape is worked out in one place (WireShape.ts) so that drawing and
  // cutting agree: a Catmull-Rom curve through the routing points, clipped at
  // the nodes, or an easy curve when the wire has no routing points.
  const curve = (curveOverride ?? wireCurve(data, sourceData, targetData, lane ?? 0, tangents)).map(c =>
    sceneCoords.coordToScreen(c)
  );
  let d = `M${curve[0].x},${curve[0].y}`;
  for (let i = 1; i + 2 < curve.length; i += 3) {
    d += ` C${curve[i].x},${curve[i].y} ${curve[i + 1].x},${curve[i + 1].y} ${curve[i + 2].x},${curve[i + 2].y}`;
  }

  if (fall !== undefined) {
    // Cut in the middle: each half stays hinged at its own spider, swings down and fades.
    const e = fall * fall;
    const start = curve[0];
    const end = curve[curve.length - 1];
    const swing = (anchor: Coord, other: Coord) => (other.x >= anchor.x ? 1 : -1) * 34 * e;
    const half = (anchor: Coord, other: Coord, dash: string) => (
      <path
        d={d}
        pathLength={1}
        stroke={INK}
        stroke-width={strokeWidth}
        stroke-linecap="round"
        stroke-dasharray={dash}
        fill="none"
        opacity={1 - fall}
        transform={`rotate(${swing(anchor, other)} ${anchor.x} ${anchor.y})`}
      />
    );
    return (
      <g style={{ pointerEvents: "none" }}>
        {half(start, end, "0.47 1")}
        {half(end, start, "0 0.53 0.47 1")}
      </g>
    );
  }

  return (
    <g onMouseOver={onMouseOver} onMouseOut={onMouseOut} opacity={opacity ?? 1}>
      <g onPointerDown={onPointerDown} style={{ cursor: draggable ? "grab" : undefined }}>
        {/* highlight halo (selection drives this via the highlighted prop); also widens the area that can be grabbed */}
        <path
          class="zx-wire-halo"
          d={d}
          stroke={INK}
          stroke-width={Math.max(strokeWidth * 8, 18)}
          stroke-linecap="round"
          fill="none"
          opacity={selected ? 0.14 : highlighted ? 0.07 : 0}
          style={{
            transition: config.getConfigBool("enableAnimations")
              ? "opacity 0.2s ease-out"
              : "none",
          }}
        />
        {/* the wire */}
        {grow === undefined ? (
          <path d={d} stroke={INK} stroke-width={strokeWidth} stroke-linecap="round" fill="none" />
        ) : (
          <path
            d={d}
            pathLength={1}
            stroke-dasharray={`${grow} 1`}
            stroke={INK}
            stroke-width={strokeWidth}
            stroke-linecap="round"
            fill="none"
            opacity={grow <= 0 ? 0 : 1}
          />
        )}
      </g>

      {dots && (
        <g class="zx-wire-dots" style={{ pointerEvents: "none" }}>
          {data.points.map((p, i) => {
            if (loosePoint === i) return null;
            const screenP = sceneCoords.coordToScreen(p);
            return (
              <circle key={i} cx={screenP.x} cy={screenP.y} r={4.5} fill={INK} stroke="#fff" stroke-width={1.3} />
            );
          })}
        </g>
      )}
    </g>
  );
};

export default Edge;

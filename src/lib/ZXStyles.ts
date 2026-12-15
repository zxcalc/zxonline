import { ZXNodeType } from "./Data";
import { SPIDER_SIZE } from "./geometry";
export { SPIDER_DIAMETER } from "./geometry";

export interface ZXNodeStyle {
  shape: "circle" | "rectangle";
  fill: string;
  stroke: string;
  strokeWidth: number;  // multiplier of sceneCoords.scale
  size: number;         // multiplier of base radius r
}

// The ink the wires, boundaries and outlines are drawn in.
export const INK = "#211f1e";

// The look of the lesson drawings: flat colour, no outlines, and spiders drawn
// as slightly uneven ink dots (see Node.tsx) at the size they have there.
export const ZXNodeStyles: Record<ZXNodeType, ZXNodeStyle> = {
  [ZXNodeType.Z]: {
    shape: "circle",
    fill: "#316f29",
    stroke: "none",
    strokeWidth: 0,
    size: SPIDER_SIZE,
  },
  [ZXNodeType.X]: {
    shape: "circle",
    fill: "#e04f48",
    stroke: "none",
    strokeWidth: 0,
    size: SPIDER_SIZE,
  },
  [ZXNodeType.Hadamard]: {
    shape: "rectangle",
    fill: "#f0cc4b",
    stroke: "none",
    strokeWidth: 0,
    size: 0.9,
  },
  [ZXNodeType.Boundary]: {
    shape: "circle",
    fill: INK,
    stroke: "none",
    strokeWidth: 0,
    size: 0.2,
  },
};

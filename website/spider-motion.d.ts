import type { Jelly } from "./spider-ink.js";
type Point = [number, number];
export function spring(t: number): number;
export function fusionTurns(base: number, added: number, result: number, t: number): number;
export function popPose(time: number, pulled: boolean): {
  home: number; stretch: number; tip: number; vanish: number;
  flip: number; puff: number; route: number; soften: number;
};
export function throughPose(
  a: Point, b: Point, axis: Point, radius: number, kind: "bialgebra" | "copy" | "pi", time: number, reverse?: boolean
): {
  crossed: boolean;
  closing: number;
  spread: number;
  junction: Point;
  body(side: number, end?: Point): { at: Point; scale: number; jelly: Jelly };
};

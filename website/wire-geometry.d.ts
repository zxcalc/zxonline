type Point = [number, number];
export function boxDirection(at: Point, from: Point, to: Point): Point | undefined;
type Lead = Point | { derivative: Point, steep?: number };
export function boundaryDirection(at: Point, next: Point): Lead | undefined;
export function wireSpans(points: Point[], start?: Lead, end?: Lead): [Point, Point, Point, Point][];

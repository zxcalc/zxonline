type Point = [number, number];
export function boxDirection(at: Point, from: Point, to: Point): Point | undefined;
export function boundaryDirection(at: Point, next: Point): Point | undefined;
type Lead = Point | { derivative: Point };
export function wireSpans(points: Point[], start?: Lead, end?: Lead): [Point, Point, Point, Point][];

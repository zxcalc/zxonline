import { Coord } from "./Data";

// A node of size 1 has radius .2 in graph coordinates. Rendering, drops
// and the test for a crossing hidden under a spider use the same scale.
export const SPIDER_SIZE = 1.55;
export const SPIDER_DIAMETER = .4 * SPIDER_SIZE;

// Shortest distance from point p to the line segment a–b.
export function distToSegment(p: Coord, a: Coord, b: Coord): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// The point on segment a–b closest to p.
export function closestPointOnSegment(p: Coord, a: Coord, b: Coord): Coord {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return a;
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return new Coord(a.x + t * dx, a.y + t * dy);
}

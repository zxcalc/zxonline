// Recognise a short zigzag in screen pixels, independent of canvas zoom
// and of how often the browser delivers pointer events.
export interface ShakeConfig {
  strokePx: number;
  reversals: number;
  windowMs: number;
}

export const DEFAULT_SHAKE_CONFIG: ShakeConfig = {
  strokePx: 10,
  reversals: 2,
  windowMs: 850,
};

export interface ShakeDetector {
  sample(x: number, y: number, t: number, mode?: "wire" | "spider" | "drop"): boolean;
  reset(): void;
}

type Sample = { x: number; y: number; t: number };

// Two turns can also mean "overshot the other spider, back up, try again".
// A shake retraces a local stroke. Project the pickup and the return onto
// the line between its two extremes, so diagonal shakes work too.
function rocksInPlace(pickup: Sample, a: Sample, b: Sample, x: number, y: number, touched: boolean) {
  const dx = a.x - b.x, dy = a.y - b.y;
  const length = Math.hypot(dx,dy);
  const along = ((pickup.x-b.x)*dx + (pickup.y-b.y)*dy) / length;
  const offset = Math.abs((pickup.x-b.x)*dy - (pickup.y-b.y)*dx) / length;
  const drift = Math.abs((x-b.x)*dy - (y-b.y)*dx) / length;
  if (Math.max(offset,drift) > Math.max(5, length*.32)) return false;
  if (Math.hypot(x-b.x,y-b.y) > 1.5*length + 4) return false;
  // When a drop was offered, prefer it unless the user swung to both
  // sides of the pickup. A neighbour on one side mustn't block that shake.
  const inset = touched ? .15*length : -Math.max(4, .18*length);
  return along >= inset && along <= length-inset;
}

export function createShakeDetector(config: ShakeConfig = DEFAULT_SHAKE_CONFIG): ShakeDetector {
  let tip: Sample | undefined;
  let pickup: Sample | undefined;
  let previousTurn: Sample | undefined;
  let touched = false;
  let axis: { x: number; y: number } | undefined;
  let start = 0;
  let turns = 0;

  function reset(): void {
    tip = pickup = previousTurn = axis = undefined;
    touched = false;
    turns = 0;
  }

  function sample(x: number, y: number, t: number, mode: "wire" | "spider" | "drop" = "wire"): boolean {
    if (!tip || !pickup) {
      pickup = tip = { x, y, t };
      return false;
    }

    if (t - tip.t > 350) {
      // Pausing establishes a new place to shake after moving a spider.
      pickup = tip;
      touched = false;
    }
    if (mode === "drop") touched = true;
    // Measure from the end of a stroke, so small samples add up and
    // jitter at the turning point never counts as a reversal.
    const dx = x - tip.x, dy = y - tip.y;
    const distance = Math.hypot(dx, dy);
    if (axis && (t - start > config.windowMs || t - tip.t > 350)) {
      axis = undefined;
      turns = 0;
    }
    if (axis) {
      const along = dx * axis.x + dy * axis.y;
      const across = Math.abs(dx * axis.y - dy * axis.x);
      if (along > 0 && along >= across) {
        tip = { x, y, t };
        return false;
      }
      if (Math.max(-along, across) < config.strokePx) return false;
      if (-along >= across) {
        if (++turns >= config.reversals) {
          if (mode === "wire" || !previousTurn || rocksInPlace(pickup, previousTurn, tip, x, y, touched)) {
            reset();
            return true;
          }
          // A drag can flow into a deliberate shake on open paper.
          if (!touched) pickup = previousTurn;
        }
        previousTurn = tip;
      } else {
        // Turning a corner (for instance to circle a group) starts over.
        turns = 0;
      }
    } else if (distance < config.strokePx) {
      return false;
    }

    if (!turns) start = t;
    axis = { x: dx / distance, y: dy / distance };
    tip = { x, y, t };
    return false;
  }

  return { sample, reset };
}

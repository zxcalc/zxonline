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
  sample(x: number, y: number, t: number): boolean;
  reset(): void;
}

export function createShakeDetector(config: ShakeConfig = DEFAULT_SHAKE_CONFIG): ShakeDetector {
  let tip: { x: number; y: number; t: number } | undefined;
  let axis: { x: number; y: number } | undefined;
  let start = 0;
  let turns = 0;

  function reset(): void {
    tip = axis = undefined;
    turns = 0;
  }

  function sample(x: number, y: number, t: number): boolean {
    if (!tip) {
      tip = { x, y, t };
      return false;
    }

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
          reset();
          return true;
        }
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

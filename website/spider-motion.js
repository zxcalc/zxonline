// Shared choreography, in the caller's coordinates (screen or graph units).
// The wire junction moves with each body. At the instant the two centres
// coincide we can replace the single connector by all the new connectors
// without a cut in the drawing.
const clamp = t => Math.min(1, Math.max(0, t));
const ease = t => { t = clamp(t); return t*t*(3-2*t); };
const mix = (a,b,t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t];
const along = ([x,y], [dx,dy], d) => [x+dx*d, y+dy*d];
const angle = (a,b) => Math.atan2(b[1]-a[1], b[0]-a[0]);

// A short overshoot followed by a smaller recoil. Both ends are at rest.
export const spring = t => t >= 1 ? 1 : 1.075*ease(t/.64) - .09*ease((t-.64)/.22) + .015*ease((t-.86)/.14);

// Keep the receiving wedge on screen, sweeping the incoming angle FORWARD.
// Work on the unwrapped turn until the last step. A rebound must never
// re-cross zero and show a whole disk for a nearly empty wedge.
export function fusionTurns(base, added, result, t) {
  if (t <= 0 || !added) return base;
  if (t >= 1) return result;
  const past = Math.min(.05, .2*added, .45*(1-result));
  const back = Math.min(.28*past, .5*result);
  const sweep = (added+past)*ease(t/.56)
    - (past+back)*ease((t-.56)/.26)
    + back*ease((t-.82)/.18);
  const angle = base+sweep;
  return angle-Math.floor(angle);
}

// The exception to passing through. After a diagonal pull the loose
// corner recoils, two corners pop and their legs swing to the survivors.
// A lasso leaves the original square in place, so it needs no recoil.
export function popPose(time, pulled) {
  const smooth = t => { t=clamp(t); return t*t*t*(10-15*t+6*t*t); };
  const release = pulled ? clamp(time/.18) : 1;
  const t = pulled ? clamp((time-.18)/.82) : time;
  const pull = Math.sin(Math.PI*release);
  return {
    home: smooth(release),
    stretch: 1+.29*pull,
    tip: .24*pull,
    vanish: smooth((t-.05)/.28),
    flip: smooth((t-.16)/.20),
    puff: (t-.08)/.55,
    route: smooth((t-.22)/.74),
    soften: smooth((t-.16)/.25)*(1-smooth((t-.73)/.23)),
  };
}

export function throughPose(a, b, axis, radius, kind, time, reverse = false) {
  const t = reverse ? 1-time : time;
  const gap = Math.hypot(b[0]-a[0], b[1]-a[1])/radius;
  const pressure = reverse ? 0 : ease((2-gap)/1.65);
  const hit = .16 + .19*ease((gap-2)/2);
  const junction = mix(a,b,kind === 'bialgebra' ? .5 : 1);
  const crossed = t >= hit;
  const u = crossed ? (t-hit)/(1-hit) : t/hit;
  const launch = 1-(1-clamp(u/.34))**2;
  const opening = (u-(kind === 'bialgebra' ? .23 : .11))/(kind === 'bialgebra' ? .77 : .89);
  const spread = reverse ? ease(opening) : spring(opening);
  const direction = Math.atan2(axis[1],axis[0]);

  // Keep both colours visible even if a finger covers the entire target.
  // On release they squeeze, pass one another, THEN separate into copies.
  function body(side, end) {
    const sign = side === 0 ? 1 : -1;
    const facing = direction + (side ? Math.PI : 0);
    if (!crossed) {
      const contact = along(junction,axis,-sign*radius*.64);
      const pressed = mix(side ? b : a,contact,pressure);
      const approach = reverse ? 1-spring(1-u) : u*u;
      const squeeze = pressure+(1-pressure)*ease(u);
      return {
        at: mix(pressed,junction,approach),
        jelly: {angle:facing, stretch:1-.24*squeeze, tip:.16*squeeze},
        scale: 1+.04*squeeze,
      };
    }
    // A half-turn passes through a spider which stays on its wire.
    const travel = kind === 'bialgebra' ? 1.38 : side ? 0 : .78;
    const nose = along(junction,axis,sign*radius*travel*launch);
    const at = mix(nose,end,spread);
    const peel = Math.sin(Math.PI*clamp(opening/.66));
    const rebound = Math.sin(2*Math.PI*clamp((opening-.42)/.58));
    const stretch = 1-.24*(1-launch) + .16*launch*(1-clamp(spread)) + .1*peel - .08*rebound;
    const turn = angle(end,nose) - facing;
    const aim = facing + Math.atan2(Math.sin(turn), Math.cos(turn))*ease(opening/.22);
    return {
      at,
      jelly: {angle: aim, stretch, tip:.16*(1-launch) + .42*peel},
      scale: 1+.04*(1-launch)-.12*peel+.035*rebound,
    };
  }
  return {body, crossed, spread: crossed ? spread : 0, junction, closing: ease(t/hit)};
}

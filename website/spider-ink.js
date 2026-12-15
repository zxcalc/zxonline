// The same ink shapes are used on the page and in the live editor.
// The slightly uneven ink dot of the lesson drawings. During a rewrite
// stretch along the line of travel and pull a soft tip back towards the
// junction. Work in the dot's own coordinates so the resting ink is unchanged.
const outline = [
  [-.96,-.04], [-.99,-.65], [-.4,-1.1], [.13,-1.03],
  [.81,-.99], [1.05,-.44], [.98,.2], [.91,.84],
  [.3,1.06], [-.19,1.01], [-.78,.96], [-1.04,.55], [-.96,-.04],
];
export function blobPath(r, jelly, rotation = 0) {
  const {angle = 0, stretch = 1, tip = 0} = jelly ?? {};
  const a = angle - rotation * Math.PI / 180;
  const u = Math.cos(a), v = Math.sin(a);
  const points = outline.map(([x,y]) => {
    const along = x*u + y*v, across = y*u - x*v;
    const pull = along*stretch + tip*Math.max(0,along)**2;
    const width = across*(1 - tip*along*.65)/stretch;
    return `${r*(u*pull-v*width)} ${r*(v*pull+u*width)}`;
  });
  return `M ${points[0]} C ${points.slice(1).join(' ')} Z`;
}

export const phaseInk = 'white';

// Turns are measured mathematically. SVG's y axis points down, so a positive
// turn sweeps up from three o'clock. Keep a rim of colour even at 7/8.
export function phasePath(radius, turns) {
  const t = turns - Math.floor(turns);
  if (!t || !Number.isFinite(t)) return '';
  const r = .78 * radius, angle = 2 * Math.PI * t;
  const x = r * Math.cos(angle), y = -r * Math.sin(angle);
  return `M 0 0 L ${r} 0 A ${r} ${r} 0 ${t > .5 ? 1 : 0} 0 ${Math.abs(x) < 1e-10 ? 0 : x} ${Math.abs(y) < 1e-10 ? 0 : y} Z`;
}

export function phaseName(turns) {
  const t = turns - Math.floor(turns);
  return ({0:'no turn', .125:'one eighth turn', .25:'a quarter turn', .375:'three eighths of a turn',
    .5:'a half turn', .625:'five eighths of a turn', .75:'three quarters of a turn',
    .875:'seven eighths of a turn'})[t] ?? `${Number(t.toFixed(6))} turns`;
}

// Join the facing arcs with two tangent Béziers. Work along the line between
// the centres, so the neck fills out smoothly at any angle of approach.
export function fusionPath([ax, ay], [bx, by], r, s, contact=1.12) {
  const dx = bx-ax, dy = by-ay, distance = Math.hypot(dx, dy);
  if (distance <= Math.abs(r-s) || distance >= contact*(r+s)) return '';
  const ux = dx/distance, uy = dy/distance;
  const point = (x,y) => `${ax + x*ux - y*uy} ${ay + x*uy + y*ux}`;
  const cos = 0.77*(distance/(r+s))**2, sin = Math.sqrt(1-cos*cos);
  const left = r*cos, right = distance-s*cos;
  const joined = Math.min(1, (contact-distance/(r+s))/.21);
  const height = joined*joined*(3-2*joined);
  const h = r*sin*height, k = s*sin*height;
  const reach = (right-left)*0.42, inset = Math.min(h, k, reach*cos/sin);
  return `M ${point(left,-h)} C ${point(left+reach,-h+inset)} ${point(right-reach,-k+inset)} ${point(right,-k)}
    L ${point(right,k)} C ${point(right-reach,k-inset)} ${point(left+reach,h-inset)} ${point(left,h)} Z`;
}

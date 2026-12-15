import { blobPath } from './spider-ink.js';
import { lessonPalette } from './lesson-diagrams.js';

// From front to back, the three pairs of feet stand at different depths.
// The two control points describe the bend at the body and at the knee.
const stance = [
  { foot: 15, ground: 212, hipX: 20, hipY: 36, kneeX: -1, kneeY: 25 },
  { foot: 39, ground: 205, hipX: 27, hipY: 17, kneeX:  3, kneeY: 29 },
  { foot: 63, ground: 194, hipX: 38, hipY: -2, kneeX:  3, kneeY: 30 },
];

export function celebrationPose(time) {
  const beat = time * 2 * Math.PI / 3.2;
  function dancer(home, side) {
    const t = beat + (side < 0 ? 0 : Math.PI * .72);
    const lift = (1 - Math.cos(2 * t)) / 2;
    const squash = 1 + .105 * Math.exp(-12 * lift) - .055 * Math.sin(2 * t);
    const sway = Math.sin(t - .08);
    const x = home + 6 * sway, y = 153 - 13 * lift;
    // The inside hand cheers for the box. The other follows the sway.
    const arms = [-1, 1].map(s => {
      const inside = s !== side;
      const wave = Math.sin(t - .5 + (inside ? 0 : 2.25) + .25 * side);
      const reach = inside ? 53 : 68;
      const hand = x + s * (reach - (inside ? 10 : 3) * wave) + 2 * sway;
      const height = y - (inside ? 49 : 32) - (inside ? 10 : 12) * wave;
      const elbow = `${x + s * 33} ${y - (inside ? 16 : 26)}`;
      const wrist = `${hand + s * (inside ? 2 : -10)} ${height + (inside ? 24 : 16)}`;
      return `M ${x} ${y} C ${elbow} ${wrist} ${hand} ${height}`;
    });
    // Shift weight onto one side and lift the opposite toes in sequence.
    const legs = [-3,-2,-1,1,2,3].map(n => {
      const s = Math.sign(n), pair = Math.abs(n) - 1;
      const leg = stance[pair];
      const step = Math.max(0, s * Math.cos(t - .37 * pair)) ** 4;
      const foot = home + s * (leg.foot + 4 * step);
      const ground = leg.ground - step * (2.5 + pair * 2);
      const flex = 3 * (1-lift) + 1.5*s*sway;
      const hip = `${x + s * leg.hipX} ${y + leg.hipY}`;
      const knee = `${foot + s * (flex + leg.kneeX)} ${ground - leg.kneeY}`;
      return `M ${x} ${y} C ${hip} ${knee} ${foot} ${ground}`;
    });
    return {
      x, y, wires:[...arms,...legs].join(' '),
      angle: 9 * Math.sin(t+.12) - side * 4, squash,
      blink: 1 - .9 * Math.max(0, Math.cos(.5 * t - side)) ** 260,
    };
  }
  const left = dancer(119,-1), right = dancer(441,1);
  const phase = 2*beat - .83, y = 142 + 20*Math.cos(phase) + 4*Math.cos(2*phase);
  const bend = 4 + 12*(y-126)/40;
  // Only the lower wire compresses. Start vertically at the base of the
  // box, bow out on landing and keep the other end planted.
  const bottom = y + 17, height = 211 - bottom;
  const at = fraction => bottom + height * fraction;
  const wire = `M 280 ${y} V ${bottom}
    C 280 ${at(.12)} ${280+bend} ${at(.10)} ${280+bend} ${at(.26)}
    C ${280+bend} ${at(.48)} ${280-bend} ${at(.52)} ${280-bend} ${at(.74)}
    C ${280-bend} ${at(.90)} 280 ${at(.88)} 280 211`;
  return {left,right,wire,box:`translate(280 ${y})`};
}

export function mountCelebration(host, preference) {
  const face = colour => `<g class="dancer">
    <path d="${blobPath(28)}" fill="${colour}"/>
    <g class="eyes" fill="white"><ellipse cx="-9" rx="3" ry="4"/><ellipse cx="9" rx="3" ry="4"/></g>
    <path d="M -10 5 C -7 15 7 15 10 5" fill="none" stroke="white" stroke-width="3.4" stroke-linecap="round"/>
  </g>`;
  host.innerHTML = `<svg viewBox="0 0 560 232" aria-hidden="true">
    <text x="280" y="46" text-anchor="middle" fill="currentColor">Congrats!!</text>
    <g stroke="${lessonPalette.wire}" stroke-width="3.25" stroke-linecap="round" fill="none">
      <path class="legs"/><path class="legs"/><path class="spring"/>
    </g>
    <g class="box">
      <path class="top-wire" d="M 0 -37 V 0" stroke="${lessonPalette.wire}" stroke-width="3.25" stroke-linecap="round"/>
      <rect x="-17" y="-17" width="34" height="34" fill="${lessonPalette.H}" rx="3"/>
      <g fill="${lessonPalette.wire}"><circle cx="-6" cy="-4" r="2"/><circle cx="6" cy="-4" r="2"/></g>
      <path d="M -6 3 Q 0 11 6 3" stroke="${lessonPalette.wire}" fill="none" stroke-linecap="round" stroke-width="2.3"/>
    </g>
    ${face(lessonPalette.Z)}${face(lessonPalette.X)}
  </svg>`;
  const dancers = host.querySelectorAll('.dancer'), legs = host.querySelectorAll('.legs');
  const eyes = host.querySelectorAll('.eyes');
  const wire = host.querySelector('.spring'), box = host.querySelector('.box');
  const draw = t => {
    const pose = celebrationPose(t);
    wire.setAttribute('d',pose.wire);
    box.setAttribute('transform',pose.box);
    [pose.left,pose.right].forEach(({x,y,angle,squash,blink,wires},i) => {
      legs[i].setAttribute('d',wires);
      dancers[i].setAttribute('transform',`translate(${x} ${y}) rotate(${angle}) scale(${squash} ${1/squash})`);
      eyes[i].setAttribute('transform',`translate(0 -7) scale(1 ${blink})`);
    });
  };
  let frame, visible=false;
  function dance(now) {
    draw(now / 1000);
    frame = requestAnimationFrame(dance);
  }
  function sync() {
    cancelAnimationFrame(frame);
    if (visible && host.classList.contains('is-earned') && !document.hidden && !preference.matches) {
      frame = requestAnimationFrame(dance);
    } else draw(.44);
  }
  new IntersectionObserver(entries => { visible=entries.at(-1).isIntersecting; sync(); }).observe(host);
  new MutationObserver(sync).observe(host,{attributes:true,attributeFilter:['class']});
  preference.addEventListener('change',sync);
  document.addEventListener('visibilitychange',sync);
  sync();
}

import { blobPath } from './spider-ink.js';
import { lessonPalette } from './lesson-diagrams.js';

// Keep the lower ends planted. On landing the legs bow out, the body
// squashes and the upper wires follow a beat later.
export function celebrationPose(time) {
  const beat = time * 2 * Math.PI / 3.2;
  function dancer(home, side) {
    const t = beat + (side < 0 ? 0 : Math.PI * .72);
    const lift = (1 - Math.cos(2 * t)) / 2;
    const squash = 1 + .105 * Math.exp(-12 * lift) - .055 * Math.sin(2 * t);
    const x = home + 8 * Math.sin(t), y = 153 - 17 * lift;
    const spread = 38 + 7 * Math.sin(t-.4);
    const upper = home + 9*Math.sin(t-.6);
    const arms = [-1,1].map(s => {
      const tip = upper + s*spread;
      const top = 79 + 8*s*Math.cos(t);
      return `M ${x} ${y} C ${x+26*s} ${y-27} ${tip} ${top+25} ${tip} ${top}`;
    });
    const legs = [-1,1].map(s => {
      const foot = home + s*38;
      const knee = foot + s*(6 - 14*lift);
      return `M ${x} ${y} C ${x+21*s} ${y+25} ${knee} 190 ${foot} 211`;
    });
    return {
      x, y, upper, wires:[...arms,...legs].join(' '),
      angle: 9 * Math.sin(t+.12) - side * 4, squash,
      blink: 1 - .9 * Math.max(0, Math.cos(.5 * t - side)) ** 260,
    };
  }
  const left = dancer(119,-1), right = dancer(441,1);
  const phase = 2*beat - .83, y = 142 + 20*Math.cos(phase) + 4*Math.cos(2*phase);
  const bend = 4 + 12*(y-126)/40;
  // Both ends of the wire are vertical at the upright box. It compresses
  // into a deeper S near the floor, then launches the box back up.
  const wire = `M 280 74 C 280 96 280 ${y-24} 280 ${y}
    C 280 ${y+23} ${280+bend} ${y+17} ${280+bend} ${y+(211-y)*.44}
    C ${280+bend} ${y+(211-y)*.62} ${280-bend} ${y+(211-y)*.53} ${280-bend} ${y+(211-y)*.73}
    Q ${280-bend} 200 280 211`;
  return {left,right,wire,box:`translate(280 ${y})`};
}

export function mountCelebration(host, preference) {
  // The same two outer wires and three dots as the many-legged spiders
  // in the lesson drawings. The upper set sways and the lower one stands.
  const dots = [-8,0,8].map(x => `<circle cx="${x}" r="2.1"/>`).join("");
  const moreWires = x => `<g fill="${lessonPalette.wire}">
    <g class="upper-wires">${dots}</g>
    <g transform="translate(${x} 203)">${dots}</g>
  </g>`;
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
    ${moreWires(119)}${moreWires(441)}
    <g class="box">
      <rect x="-17" y="-17" width="34" height="34" fill="${lessonPalette.H}" rx="3"/>
      <g fill="${lessonPalette.wire}"><circle cx="-6" cy="-4" r="2"/><circle cx="6" cy="-4" r="2"/></g>
      <path d="M -6 3 Q 0 11 6 3" stroke="${lessonPalette.wire}" fill="none" stroke-linecap="round" stroke-width="2.3"/>
    </g>
    ${face(lessonPalette.Z)}${face(lessonPalette.X)}
  </svg>`;
  const dancers = host.querySelectorAll('.dancer'), legs = host.querySelectorAll('.legs');
  const eyes = host.querySelectorAll('.eyes');
  const upperWires = host.querySelectorAll('.upper-wires');
  const wire = host.querySelector('.spring'), box = host.querySelector('.box');
  const draw = t => {
    const pose = celebrationPose(t);
    wire.setAttribute('d',pose.wire);
    box.setAttribute('transform',pose.box);
    [pose.left,pose.right].forEach(({x,y,upper,angle,squash,blink,wires},i) => {
      legs[i].setAttribute('d',wires);
      upperWires[i].setAttribute('transform',`translate(${upper} 89)`);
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

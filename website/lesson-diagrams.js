import { blobPath, fusionPath, phaseInk, phaseName, phasePath } from './spider-ink.js';
import { boundaryDirection, boxDirection, wireSpans } from './wire-geometry.js';
import { fusionTurns, spring } from './spider-motion.js';
import { createIntroRule } from './intro-diagram.js';
import { createAdditionalRules } from './lesson-rule-extensions.js';
import { originalExercises } from './original-exercises.js';

// Lesson artwork follows the original PDF drawings, not the editor's palette.
// Curved motion follows X Daily ZX/PRODUCTION-STANDARDS.md: fixed leads,
// quintic easing, De Casteljau subdivision, and exact endpoint branches.
export const lessonPalette = Object.freeze({ Z: '#316f29', X: '#e04f48', H: '#f0cc4b', wire: '#211f1e' });
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp = n => Math.max(0, Math.min(1, n));
const mix = (a, b, t) => a + (b-a)*t;
const point = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const smooth = t => { t=clamp(t); return t*t*t*(10-15*t+6*t*t); };
const shift = (a, delta) => [a[0]+delta[0], a[1]+delta[1]];
const delta = (a, b) => [a[0]-b[0], a[1]-b[1]];
const number = n => Number(n.toFixed(5));
const xy = p => p.map(number).join(' ');
let sequence = 0;

function split(curve, t) {
  const [a,b,c,d]=curve, ab=point(a,b,t), bc=point(b,c,t), cd=point(c,d,t);
  const abc=point(ab,bc,t), bcd=point(bc,cd,t), middle=point(abc,bcd,t);
  return [[a,ab,abc,middle],[middle,bcd,cd,d]];
}
const at = (curve,t) => split(curve,t)[0][3];
const segment = (curve,a,b) => a===1 ? [curve[3],curve[3],curve[3],curve[3]] : split(split(curve,a)[1],(b-a)/(1-a))[0];
const line = (a,b) => [a,point(a,b,1/3),point(a,b,2/3),b];
const pathData = curves => curves.map((c,i)=>`${i?'':'M '+xy(c[0])+' '}C ${xy(c[1])} ${xy(c[2])} ${xy(c[3])}`).join(' ');
function wire(curves, extra='') {
  return `<path d="${pathData(curves)}" fill="none" stroke="${lessonPalette.wire}" stroke-width="3.25" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
}
function spider(type,position,{radius:r=24,turns=0,scale=1,phaseOpacity=1,rotation=0,jelly}={}) {
  // The original lesson dots are slightly asymmetric ink shapes, without rims.
  const shape=type==='H' ? `<rect x="${-.58*r}" y="${-.58*r}" width="${1.16*r}" height="${1.16*r}" rx="3" fill="${lessonPalette.H}"/>` : `<path d="${blobPath(r,jelly)}" fill="${lessonPalette[type]}"/>`;
  const stretch=jelly?.stretch ?? 1;
  const path=phasePath(r*Math.min(stretch,1/stretch),turns);
  const wedge=path && type!=='H' ? `<path class="zx-phase" d="${path}" fill="${phaseInk}" data-turns="${turns-Math.floor(turns)}" aria-label="${phaseName(turns)}" opacity="${phaseOpacity}"/>` : '';
  return `<g transform="translate(${xy(position)}) scale(${number(scale)})${rotation?` rotate(${number(rotation)})`:""}">${shape}${wedge}</g>`;
}
function svg(body,{label='ZX diagram',description='',viewBox='0 0 600 340',className=''}={}) {
  const id=`lesson-figure-${++sequence}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" class="lesson-diagram ${escape(className)}" role="img" aria-labelledby="${id}-title ${id}-desc"><title id="${id}-title">${escape(label)}</title><desc id="${id}-desc">${escape(description)}</desc>${body}</svg>`;
}

// Keep the same wire in view from the first grab to the last recoil.
// The learner can see the pin holding the curve after the pointer lets go.
const yankTop=[300,38],yankBottom=[300,302];
const yankStart=[300,52],yankEnd=[300,288];
function yankFrame(t) {
  const ease=(a,b)=>smooth((t-a)/(b-a));
  const pull=ease(.12,.28);
  const shake=clamp((t-.67)/.15);
  const wiggle=36*Math.sin(4*Math.PI*shake)*Math.sin(Math.PI*shake);
  const bend=[300-112*pull+wiggle,170];
  const mid=point(bend,[300,170],spring((t-.82)/.18));
  let body=wire([line(yankTop,yankStart),...wireSpans([yankStart,mid,yankEnd],[0,1],[0,-1]),line(yankEnd,yankBottom)]);
  const landed=ease(.35,.39),pin=landed-ease(.56,.61);
  const dot=landed-ease(.67,.71);
  if(dot>0) body+=`<circle cx="${number(mid[0])}" cy="170" r="6" fill="${lessonPalette.wire}" stroke="white" stroke-width="1.6" opacity="${number(dot)}"/>`;
  if(pin>0) body+=`<g transform="translate(${xy(shift(mid,[12*(1-landed),-17*(1-landed)]))}) scale(1.25)" opacity="${number(pin)}">
    <image href="assets/pushpin.svg" x="-4" y="-36" width="40" height="40"/></g>`;
  const grip=ease(.07,.115)-ease(.42,.46)+ease(.62,.665)-ease(.82,.86);
  const visible=ease(0,.055)-ease(.465,.525)+ease(.565,.62)-ease(.85,.92);
  const away=1-ease(.01,.11)+ease(.425,.52)-ease(.57,.665)+ease(.82,.93);
  if(visible>0) body+=`<g class="wire-pointer" transform="translate(${xy(shift(bend,[64*away,43*away]))}) scale(${number(1-.16*grip)})" opacity="${number(visible)}">${gesturePointer}</g>`;
  return body;
}

const fusionJoin=[[235,115],[304,86],[288,231],[365,211]];
const fusionA=fusionJoin[0],fusionB=fusionJoin[3],fusionMeeting=at(fusionJoin,.5);
const fusionLegs=[
  {node:0,curve:[[138,40],[144,90],[182,104],fusionA]},
  {node:0,curve:[[241,35],[244,69],[236,84],fusionA]},
  {node:0,curve:[[110,298],[118,240],[147,163],fusionA]},
  {node:1,curve:[[483,42],[481,119],[425,192],fusionB]},
  {node:1,curve:[[299,303],[296,264],[327,231],fusionB]},
  {node:1,curve:[[488,299],[472,255],[416,224],fusionB]},
];
const inkDots = points => points.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2.4" fill="${lessonPalette.wire}"/>`).join('');
const fusionDots=inkDots([[178,60],[192,60],[206,60],[380,281],[394,281],[408,281]]);
function fusionFrame(t) {
  const u=smooth(t/.81),a=at(fusionJoin,u/2),b=at(fusionJoin,1-u/2);
  const positions=t===1?[fusionMeeting,fusionMeeting]:[a,b];
  const wires=fusionLegs.map(({node,curve})=>{
    const movement=delta(positions[node],node===0?fusionA:fusionB);
    const direction=delta(curve[1],curve[0]),length=Math.hypot(...direction);
    const lead=shift(curve[0],direction.map(d=>d/length*18));
    return wire([line(curve[0],lead),[lead,curve[1],shift(curve[2],movement),positions[node]]]);
  }).join('');
  const swell=smooth((t-.48)/.22)-smooth((t-.7)/.3);
  const radius=26+4*u+3.8*swell;
  // Keep the limiting tangent at contact. atan2(0,0) would rotate the
  // still-squashed body to horizontal for the last part of the bounce.
  const [dx,dy]=u<.999 ? delta(b,a) : delta(at(fusionJoin,.501),at(fusionJoin,.499));
  const angle=Math.atan2(dy,dx);
  const neck=smooth((t-.38)/.14)*(1-smooth((t-.53)/.16));
  const wobble=smooth((t-.62)/.38);
  const jelly={angle,stretch:1+.1*neck-.16*swell+.09*Math.sin(3*Math.PI*wobble)*(1-wobble),tip:.29*neck};
  const incoming=15/32, base=1/8;
  const sum=fusionTurns(base,incoming,base+incoming,(t-.535)/.445);
  if(u===1)return wires+spider('Z',fusionMeeting,{turns:sum,radius,jelly})+fusionDots;
  const joining=wire([segment(fusionJoin,u/2,1-u/2)]);
  const waist=fusionPath(a,b,radius,radius);
  const bridge=waist ? `<path class="zx-fusion-bridge" d="${waist}" fill="${lessonPalette.Z}"/>` : '';
  const phases=1-smooth((t-.36)/.17);
  const nodes=spider('Z',a,{turns:incoming,radius,jelly,phaseOpacity:phases})+
    spider('Z',b,{turns:sum,radius,jelly:{...jelly,angle:angle+Math.PI}});
  return wires+joining+bridge+nodes+fusionDots;
}

const identityWire=[[296,38],[289,125],[306,226],[302,302]];
const identityPosition=at(identityWire,.49);
// The original Dock effect breaks one tight cloud into four puffs, then
// scattered cloudlets. Redraw that silhouette in the lesson's existing ink.
function cloudlet(position,radius,rotation=0,opacity=1,curl=true) {
  const outline='M -18 3 C -27 0 -25 -12 -16 -14 C -16 -24 -3 -26 2 -18 C 9 -26 21 -19 18 -10 C 28 -5 26 8 17 10 C 20 21 5 25 0 17 C -7 26 -21 20 -18 10 C -25 11 -27 5 -18 3 Z';
  const inside=curl?'<path d="M -10 3 C -14 -4 -4 -10 0 -4 C 5 -12 15 -6 11 1" fill="none"/>':'';
  return `<g transform="translate(${xy(position)}) rotate(${number(rotation)}) scale(${number(radius/25)})" opacity="${number(opacity)}" fill="#ffffff" stroke="${lessonPalette.wire}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${outline}"/>${inside}</g>`;
}
function poof(position,t,{radius=37}={}) {
  if(t<=0||t>=1)return '';
  const burst=1-Math.pow(1-clamp(t/.48),3),breakup=smooth((t-.30)/.42);
  const visible=smooth(t/.035)*(1-smooth((t-.67)/.33));
  const directions=[[-.75,-.68],[.67,-.73],[-.70,.64],[.77,.66]];
  let clouds=directions.map((d,i)=>{
    const centre=shift(position,d.map(v=>v*radius*(.37+.86*burst)));
    const r=radius*([.73,.68,.77,.71][i]-.22*burst);
    return cloudlet(centre,r,[-18,11,24,-9][i],visible*(1-breakup));
  }).join('');
  // A short central puff makes the first frame one overlapping smoke cloud.
  clouds+=cloudlet(position,radius*.65,7,visible*(1-smooth(t/.25)));
  clouds+=directions.map((d,i)=>[0,1,2].map(j=>{
    const angle=Math.atan2(d[1],d[0])+(j-1)*.35;
    const spread=radius*(.76+1.04*burst+(j===1?.12:-.10));
    const centre=shift(position,[Math.cos(angle)*spread,Math.sin(angle)*spread]);
    const r=radius*(j===1?.26:.15)*(1-.65*smooth((t-.55)/.45));
    return cloudlet(centre,r,i*29+j*43,visible*breakup*(j===1?1:1-.45*t),false);
  }).join('')).join('');
  return `<g data-poof="cloudlets">${clouds}</g>`;
}
function identityFrame(t) {
  const ink=wire([identityWire]);
  if(t<.26)return ink+spider('Z',identityPosition,{radius:27});
  return ink+poof(identityPosition,(t-.26)/.34,{radius:41});
}

const hadamardWire=[[298,38],[305,119],[291,231],[304,302]];
function tangentAngle(curve,t){
  const u=1-t;
  const d=[0,1].map(i=>3*u*u*(curve[1][i]-curve[0][i])+6*u*t*(curve[2][i]-curve[1][i])+3*t*t*(curve[3][i]-curve[2][i]));
  return Math.atan2(d[1],d[0])*180/Math.PI-90;
}
function hadamardFrame(t) {
  const ink=wire([hadamardWire]);
  if(t===1)return ink;
  // Accelerate into face-to-face contact. A brief squash reads as an impact;
  // the two boxes then break apart, without ever shrinking into the wire.
  const travel=clamp(t/.42),approach=travel*travel*travel;
  const impact=clamp((t-.42)/.12),squash=Math.sin(Math.PI*impact);
  const recoil=.013*Math.sin(Math.PI*impact);
  const a=mix(.28,.45,approach)-recoil,b=mix(.72,.55,approach)+recoil;
  const box=(u,sign)=>`<g transform="translate(${xy(at(hadamardWire,u))}) rotate(${number(tangentAngle(hadamardWire,u)+sign*squash*3)}) scale(${number(1+squash*.18)} ${number(1-squash*.25)})">${spider('H',[0,0],{radius:24})}</g>`;
  let boxes=t<.51?box(a,-1)+box(b,1):'';
  if(t>=.51&&t<.82){
    const u=clamp((t-.51)/.31),spread=1-Math.pow(1-u,3),fade=1-smooth(u);
    const centre=at(hadamardWire,.5);
    boxes=Array.from({length:6},(_,i)=>{
      const angle=i*Math.PI/3+.3,dist=10+45*spread;
      const p=shift(centre,[Math.cos(angle)*dist,Math.sin(angle)*dist]);
      return `<rect x="-4" y="-4" width="8" height="8" rx="1.2" transform="translate(${xy(p)}) rotate(${number(i*31+spread*75)})" fill="${lessonPalette.H}" opacity="${number(fade)}"/>`;
    }).join('');
  }
  return ink+boxes+poof(at(hadamardWire,.5),(t-.50)/.29,{radius:27});
}

function hopfFrame(t) {
  const a=[225,170],b=[375,170];
  const upper=[a,[255,101],[345,101],b],lower=[a,[255,239],[345,239],b];
  const base=wire([line([80,170],a)])+wire([line(b,[520,170])]);
  let pair='',slash='';
  if(t<.43)pair=wire([upper])+wire([lower]);
  else if(t<1){
    const fall=smooth((t-.43)/.57),drop=110*fall,opacity=1-smooth((t-.56)/.44);
    // The cut pair falls as detached ink; spiders and their exterior legs stay put.
    pair=`<g opacity="${number(opacity)}" transform="translate(0 ${number(drop)})">${wire([segment(upper,.06,.94)])}${wire([segment(lower,.06,.94)])}</g>`;
  }
  if(t>.15&&t<.62){
    const slashT=smooth((t-.15)/.28),slashFade=1-smooth((t-.43)/.19);
    const curve=[[338,95],[318,142],[281,203],[263,248]];
    slash=wire([split(curve,slashT)[0]],`opacity="${number(slashFade)}"`);
  }
  return base+pair+slash+spider('Z',a,{radius:25})+spider('X',b,{radius:25});
}

const rules={
  yanking:{frame:yankFrame,title:'Yanking',description:'A pointer pulls the wire and holds it until a pin appears. A quick shake frees the bend and the wire springs straight.'},
  fusion:{frame:fusionFrame,viewBox:'78 14 444 312',title:'Spider fusion',description:'A green spider with almost half a turn joins one with an eighth of a turn. The smaller wedge springs forward to just over half a turn.'},
  identity:{frame:identityFrame,title:'Identity',description:'One zero-phase spider with exactly two legs vanishes in a small puff. Its resolved wire stays fixed.'},
  hadamard:{frame:hadamardFrame,title:'Colour-change cancellation',description:'Two adjacent colour-change boxes collide and dissipate. The wire stays fixed.'},
  hopf:{frame:hopfFrame,title:'Leg chop',description:'A slash cuts the two parallel wires, which fall and fade. Both spiders and their exterior wires stay fixed.'},
};
const aliases={'image-002':'yanking','image-004':'fusion','image-007':'identity','image-012':'hadamard','image-014':'hopf',E01:'yanking',E03:'fusion',E05:'identity',E07:'hadamard',E11:'hopf',yank:'yanking',HH:'hadamard'};
const gesturePointer = `<circle r="15" fill="#14ad84" fill-opacity=".16" stroke="#0f886e" stroke-width="1.5"/>
  <path d="M 2 2 L 6 26 L 12 19 L 19 30 L 24 27 L 17 16 L 26 15 Z" fill="${lessonPalette.wire}" stroke="white" stroke-width="2" stroke-linejoin="round"/>`;
const helpers={ wire,spider,poof,line,at,point,smooth,mix,shift,delta,split,segment,lessonPalette,gesturePointer,pathData,xy };
const intro = createIntroRule(helpers);
export function introDiagram() {
  return svg(intro.frame(1), {label:intro.title, description:intro.description, viewBox:intro.viewBox});
}
Object.assign(rules,createAdditionalRules(helpers));
Object.assign(aliases,{'image-005':'opposite','image-009':'decomposition','image-010':'colour','image-016':'copy','image-018':'square','image-020':'expansion'});
const ruleName = name => aliases[String(name).replace(/\.png$/,'')] || name;
export const availableRules=Object.freeze(Object.keys(rules));

/** One literal rule only. Progress zero/one returns the exact static endpoint. */
export function ruleDiagram(name,{progress=0,label=''}={}) {
  const rule=rules[ruleName(name)];
  if(!rule)throw new RangeError(`No approved lesson animation: ${name}`);
  return svg(rule.frame(clamp(progress)),{label:label||rule.title,description:rule.description,viewBox:rule.viewBox||'0 0 600 340'});
}

// The box sits in the wire. Its two leads share one tangent, even when
// the edges in the source diagram happen to point in opposite directions.
function graphDirections(g) {
  const boxes=new Map();
  for(const [id,[type]] of Object.entries(g.nodes)) {
    if(type!=='H')continue;
    const leads=[];
    g.edges.forEach(([a,b],i)=>{
      if(a===id)leads.push([i,g.routing?.[i]?.[0] ?? g.positions[b]]);
      else if(b===id)leads.push([i,g.routing?.[i]?.at(-1) ?? g.positions[a]]);
    });
    if(leads.length!==2)continue;
    const dir=boxDirection(g.positions[id],leads[0][1],leads[1][1]);
    if(dir)boxes.set(id,{dir,forward:leads[1][0]});
  }
  return (id,next,index)=>{
    const box=boxes.get(id);
    if(box)return box.forward===index ? box.dir : [-box.dir[0],-box.dir[1]];
    if(g.boundaries.includes(id))return boundaryDirection(g.positions[id],next);
  };
}
function graphCurves(g,index,direction) {
  const [a,b]=g.edges[index],p=g.positions[a],q=g.positions[b];
  const authored=g.curves?.[index];
  if(authored) return typeof authored[0]?.[0]==='number' ? [authored] : authored;
  const route=g.routing?.[index] || [];
  const group=g.edges.map((e,i)=>(e[0]===a&&e[1]===b)||(e[0]===b&&e[1]===a)?i:-1).filter(i=>i>=0);
  if(a===b)return [[p,[p[0]+70,p[1]-95],[p[0]-70,p[1]-95],p]];
  const rank=group.indexOf(index)-(group.length-1)/2;
  if(rank && !route.length) {
    const d=delta(q,p),length=Math.hypot(...d)||1,offset=[-d[1]/length*rank*70,d[0]/length*rank*70];
    return [[p,shift(point(p,q,1/3),offset),shift(point(p,q,2/3),offset),q]];
  }
  const pts=[p,...route,q];
  return wireSpans(pts,direction(a,pts[1],index),direction(b,pts.at(-2),index));
}
/** Static book exercise artwork. Boundary identity stays in graph data, never as visible labels. */
export function drawGraph(g,{label='ZX diagram'}={}) {
  const direction=graphDirections(g);
  const paths=g.edges.map((_,i)=>graphCurves(g,i,direction));
  const edges=paths.map(curves=>wire(curves)).join('');
  const nodes=Object.entries(g.nodes).map(([id,[type,phase]])=>{
    let rotation=0;
    if(type==='H'){
      const index=g.edges.findIndex(e=>e.includes(id));
      if(index>=0){
        const curves=paths[index],atStart=g.edges[index][0]===id;
        rotation=tangentAngle(atStart?curves[0]:curves.at(-1),atStart?0:1);
      }
    }
    return spider(type,g.positions[id],{radius:19,turns:(phase || 0)/4,rotation});
  }).join('');
  return svg(edges+nodes,{label,viewBox:Array.isArray(g.viewBox)?g.viewBox.join(' '):(g.viewBox||'0 0 600 400'),description:'ZX diagram. Wires join only at spiders; a crossing without a spider is not a junction.'});
}
export function diagram(pair,{which='start',label=''}={}) {
  return drawGraph(pair[['goal','after','target'].includes(which)?'goal':'start']||pair,{label:label||'ZX diagram'});
}


export const originalExerciseIds=Object.freeze(Object.keys(originalExercises));

/** Exercise artwork never interpolates from its start to its answer. */
export function exerciseDiagram(name,{variant='pair',label='Exercise diagram'}={}) {
  const key=String(name).replace(/\.png$/,'');
  const exercise=originalExercises[key];
  if(!exercise) throw new RangeError(`Unknown original exercise: ${name}`);
  if(variant==='start'||!exercise.goal) return drawGraph(exercise.start,{label});
  if(variant==='goal') return drawGraph(exercise.goal,{label:'Goal diagram'});
  return `<div class="lesson-art-pair">${drawGraph(exercise.start,{label})}<span aria-hidden="true">→</span>${drawGraph(exercise.goal,{label:'Goal diagram'})}</div>`;
}

function mountArtwork(container,{render,still,label,autoplay=true,interactive=true,preference,duration=1550,hold=650}) {
  const doc=container.ownerDocument,win=doc.defaultView;
  const media=preference ?? win.matchMedia('(prefers-reduced-motion: reduce)');
  const host=doc.createElement(interactive?'button':'div');
  host.className='lesson-rule';
  if(interactive){host.type='button';host.setAttribute('aria-label',label);}
  container.replaceChildren(host);
  const slide=container.closest('.deck .slide');
  let raf=0,restart=0,start=null,played=false,disposed=false,visible=false;
  const active=()=>!slide||slide.classList.contains('is-active');
  const draw=t=>{host.innerHTML=render(t);};
  const cancel=()=>{
    if(raf)win.cancelAnimationFrame(raf);
    if(restart)win.clearTimeout(restart);
    raf=restart=0;
    start=null;
  };
  const staticFrame=()=>{host.innerHTML=still();};
  const onScreen=()=>visible && active() && !doc.hidden && !disposed;
  function tick(now) {
    if(!onScreen()){cancel();played=false;return;}
    start??=now;
    const t=clamp((now-start-hold)/duration);
    if(t>0)draw(t);
    if(t<1)raf=win.requestAnimationFrame(tick);
    else {
      raf=0;
      start=null;
      // Hold the answer long enough to read it. Only Overview repeats.
      if(!interactive && autoplay)restart=win.setTimeout(()=>{
        restart=0;
        played=false;
        sync();
      },1250);
    }
  }
  function replay() {
    cancel();played=true;
    if(media.matches){staticFrame();return;}
    draw(0);raf=win.requestAnimationFrame(tick);
  }
  function sync(){
    if(!onScreen()){cancel();played=false;return;}
    if(autoplay&&!played&&!media.matches)replay();
  }
  function preferenceChanged(){
    cancel();
    if(media.matches)staticFrame();
    else {played=false;draw(0);sync();}
    win.dispatchEvent(new Event('resize'));
  }
  if(interactive)host.addEventListener('click',replay);
  media.addEventListener('change',preferenceChanged);
  const observer=new win.IntersectionObserver(entries=>{
    const last=entries[entries.length-1];
    visible=last.isIntersecting && last.intersectionRatio>=.2;
    sync();
  },{threshold:[0,.2]});observer.observe(container);
  const mutation=slide?new win.MutationObserver(sync):null;
  if(slide)mutation.observe(slide,{attributes:true,attributeFilter:['class']});
  doc.addEventListener('visibilitychange',sync);
  if(media.matches)staticFrame();else draw(0);
  return ()=>{disposed=true;cancel();observer.disconnect();mutation?.disconnect();host.removeEventListener('click',replay);media.removeEventListener('change',preferenceChanged);doc.removeEventListener('visibilitychange',sync);};
}

/** In Learn, click the artwork to replay. Overview figures retain their navigation. */
export function mountRule(container,name,{autoplay=true,interactive=true,preference}={}) {
  const key=ruleName(name),rule=rules[key];
  if(!rule)throw new RangeError(`No approved lesson animation: ${name}`);
  const render=t=>ruleDiagram(key,{progress:t});
  if(['yanking','square','expansion','copy'].includes(key)) return mountArtwork(container,{
    autoplay,interactive,preference,hold:480,duration:key==='yanking'?4500:key==='square'?2450:1900,
    label:`Replay ${rule.title.toLowerCase()}. ${rule.description}`,
    render:t=>render(t)+(interactive?'<span class="wire-replay">↻ Replay</span>':''),
    still:()=>`<div class="lesson-art-pair">${render(key==='yanking' ? .54 : 0)}<span aria-hidden="true">=</span>${render(1)}</div>`,
  });
  const still=()=>key==='intro'?render(1):key==='opposite'?render(0):`<div class="lesson-art-pair">${render(0)}<span aria-hidden="true">=</span>${render(1)}</div>`;
  return mountArtwork(container,{render,still,label:`Replay ${rule.title.toLowerCase()} animation`,autoplay,interactive,preference,
    duration:key==='fusion' ? 1920 : 1550});
}

/** Every exercise goal is static; the embedded editor owns the interactions. */
export function mountExercise(container,name,{variant='pair',label='Exercise diagram'}={}) {
  container.innerHTML=exerciseDiagram(name,{variant,label});
  return ()=>{};
}

import { fusionPath, phaseInk, phasePath } from './spider-ink.js';
import { popPose, throughPose } from './spider-motion.js';

// The remaining original lesson rules. Geometry uses the accepted lesson renderer;
// no palette, typography, controls, or puzzle-solution sequences are introduced here.
// Curved leg subdivision follows the Daily ZX motion sources and their fixed-lead
// convention. Image 010's missing colour flip is corrected in the mathematical endpoint.
export function createAdditionalRules(helpers) {
  const {wire,spider,poof,line,at,point,smooth,mix,shift,delta,split,segment,lessonPalette,gesturePointer,xy}=helpers;
  const centre=[300,170];
  const radius=25;
  const clamp=t=>Math.max(0,Math.min(1,t));
  const bent=(a,b,bend=0)=>{
    const d=delta(b,a),length=Math.hypot(...d)||1,offset=[-d[1]/length*bend,d[0]/length*bend];
    return [a,shift(point(a,b,1/3),offset),shift(point(a,b,2/3),offset),b];
  };
  function legParts(curve) {
    const direction=delta(curve[1],curve[0]),length=Math.hypot(...direction);
    const lead=shift(curve[0],direction.map(v=>v/length*18));
    return [line(curve[0],lead),[lead,curve[1],curve[2],curve[3]]];
  }
  function exterior(curve,end=curve[3],handle=shift(curve[2],delta(end,curve[3]))) {
    const [lead,tail]=legParts(curve);
    return wire([lead,[tail[0],tail[1],handle,end]]);
  }

  const ink=lessonPalette?.wire || '#211f1e';
  const palette=lessonPalette || {Z:'#316f29',X:'#e04f48',H:'#f0cc4b'};
  const easeOut=t=>1-Math.pow(1-clamp(t),3);
  const tangent=(c,t)=>{
    const u=1-t;
    return [0,1].map(i=>3*u*u*(c[1][i]-c[0][i])+6*u*t*(c[2][i]-c[1][i])+3*t*t*(c[3][i]-c[2][i]));
  };
  function boxOn(curve,t,radius=25) {
    const p=at(curve,t),v=tangent(curve,t),angle=Math.atan2(v[1],v[0])*180/Math.PI;
    return `<g transform="rotate(${angle} ${p[0]} ${p[1]})">${spider('H',p,{radius})}</g>`;
  }
  function dots(x,y) {
    return [-9,0,9].map(dx=>`<circle cx="${x+dx}" cy="${y}" r="2.4" fill="${ink}"/>`).join('');
  }
  function blendColour(a,b,t) {
    const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
    const aa=rgb(a),bb=rgb(b);
    return '#'+aa.map((v,i)=>Math.round(mix(v,bb[i],t)).toString(16).padStart(2,'0')).join('');
  }
  function morphPiece(type,pos,morph,{width=11.2,height=33.6,radius=27,balloon=1}={}) {
    const u=clamp(morph),w=width/2,h=height/2,r=radius*balloon;
    if(u===1 && balloon===1)return spider(type,pos,{radius,turns:.25});
    const a=[[-w,0],[-w,-h],[-w,-h],[0,-h],[w,-h],[w,-h],[w,0],[w,h],[w,h],[0,h],[-w,h],[-w,h],[-w,0]];
    const b=[[-.96*r,-.04*r],[-.99*r,-.65*r],[-.40*r,-1.10*r],[.13*r,-1.03*r],[.81*r,-.99*r],[1.05*r,-.44*r],[.98*r,.20*r],[.91*r,.84*r],[.30*r,1.06*r],[-.19*r,1.01*r],[-.78*r,.96*r],[-1.04*r,.55*r],[-.96*r,-.04*r]];
    const ps=a.map((v,i)=>point(v,b[i],u));
    const d=`M ${ps[0].join(' ')} `+[1,4,7,10].map(i=>`C ${ps[i].join(' ')} ${ps[i+1].join(' ')} ${ps[i+2].join(' ')}`).join(' ')+' Z';
    const fill=blendColour(palette.H,palette[type],smooth(u));
    return `<g transform="translate(${pos.join(' ')})"><path d="${d}" fill="${fill}"/><path class="zx-phase" fill="${phaseInk}" opacity="${smooth((u-.48)/.40)}" d="${phasePath(r,.25)}"/></g>`;
  }
  // Image 005: unlike colours remain distinct even when brought together.
  // This is a geometric comparison, deliberately not a fusion rewrite.
  const oppositeJoin=[[230,112],[305,87],[286,236],[371,216]];
  const oppositeLegs=[
    {n:0,c:[[126,39],[131,86],[174,103],oppositeJoin[0]]},
    {n:0,c:[[242,33],[246,72],[236,84],oppositeJoin[0]]},
    {n:0,c:[[105,303],[116,244],[142,169],oppositeJoin[0]]},
    {n:1,c:[[485,38],[485,122],[430,196],oppositeJoin[3]]},
    {n:1,c:[[299,307],[296,267],[327,235],oppositeJoin[3]]},
    {n:1,c:[[493,300],[476,257],[419,227],oppositeJoin[3]]},
  ];
  function oppositeFrame(t) {
    t=clamp(t);
    const excursion=.24*smooth(t<.5?t*2:(1-t)*2);
    const a=at(oppositeJoin,excursion),b=at(oppositeJoin,1-excursion);
    const outside=oppositeLegs.map(({n,c})=>exterior(c,n===0?a:b)).join('');
    return outside+wire([segment(oppositeJoin,excursion,1-excursion)])+
      spider('Z',a,{radius:27,turns:15/32})+spider('X',b,{radius:27,turns:1/8})+dots(188,66)+dots(405,280);
  }

  // Image 009: one H splits into three connected pieces. The side pieces
  // shoot outward and round into green spiders; the middle balloons into red.
  // Horizontal orientation makes the requested left/right separation immediate.
  const decompositionWire=line([95,170],[505,170]);
  function decompositionFrame(t) {
    t=clamp(t);
    const fixed=wire([decompositionWire]);
    if(t===0)return fixed+spider('H',[300,170],{radius:29});
    const spread=easeOut((t-.06)/.56),morph=smooth((t-.10)/.72);
    const distance=mix(11.2,88,spread);
    const balloon=1+.13*Math.sin(Math.PI*smooth((t-.20)/.80));
    return fixed+morphPiece('Z',[300-distance,170],morph)+
      morphPiece('X',[300,170],morph,{balloon})+
      morphPiece('Z',[300+distance,170],morph);
  }

  // Image 010: a Hadamard travels along the actual incoming cubic to the spider.
  // At contact the colour flips and one box leaves on each remaining leg.
  const colourLegs=[
    [[147,294],[206,296],[284,234],centre],
    [[170,40],[173,101],[242,150],centre],
    [[449,40],[443,112],[356,150],centre],
  ];
  const colourPaths=colourLegs.map(c=>legParts(c)[1]);
  const colourInk=colourLegs.map(c=>exterior(c)).join('');
  function colourFrame(t) {
    t=clamp(t);
    if(t<.43) {
      const position=mix(.24,1,smooth(t/.43));
      return colourInk+spider('Z',centre,{radius:28})+boxOn(colourPaths[0],position);
    }
    const impact=clamp((t-.43)/.19),decay=1-impact;
    const shake=[3.5*Math.sin(impact*Math.PI*4)*decay,1.9*Math.sin(impact*Math.PI*6)*decay];
    const position=1-.61*easeOut((t-.43)/.48);
    return colourInk+spider('X',shift(centre,shake),{radius:28})+
      boxOn(colourPaths[1],position)+boxOn(colourPaths[2],position);
  }

  // The live editor and the lesson use the same squeeze, crossing and recoil.
  // A short waist joins neighbouring copies until they pull free.
  function cluster(type, bodies, turns=0) {
    const join=bodies.slice(1).map((b,i)=>{
      const a=bodies[i],path=fusionPath(a.at,b.at,radius*a.scale,radius*b.scale);
      return path ? `<path class="zx-fusion-bridge" d="${path}" fill="${palette[type]}"/>` : '';
    }).join('');
    const dots=bodies.map(({at,scale,jelly},i)=>{
      if (i && at[0]===bodies[i-1].at[0] && at[1]===bodies[i-1].at[1]) return '';
      return spider(type,at,{radius,scale,jelly,turns});
    }).join('');
    return join+dots;
  }

  function pointer(at,t,release) {
    const away=smooth((t-release)/.105);
    if (t<=0 || away===1) return '';
    const p=shift(at,[36*away,-16*away]);
    return `<g class="drag-gesture" transform="translate(${xy(p)})" opacity="${smooth(t/.045)*(1-away)}">${gesturePointer}</g>`;
  }

  // A half-turn state passes through the fork. The same wedge rides both
  // outgoing wires and each curve ends at the centre of its copy.
  const fork=[342,170], state=[482,170];
  const copyLegs=[
    [[94,76],[174,72],[267,99],fork],
    [[94,264],[176,269],[267,241],fork],
  ];
  function copyFrame(t) {
    const pose=throughPose(state,fork,[-1,0],radius,'copy',t);
    const legs=copyLegs.map((c,i)=>pose.body(0,[211,102+136*i]));
    const cursor=pointer(pose.crossed ? fork : legs[0].at,t,.29);
    if (!pose.crossed) {
      const green=pose.body(1);
      return copyLegs.map(c=>exterior(c,green.at)).join('')+wire([line(legs[0].at,green.at)])+
        cluster('Z',[green])+cluster('X',[legs[0]],.5)+cursor;
    }
    const wires=copyLegs.map((c,i)=>{
      const [lead,tail]=legParts(c);
      const cut=split(tail,1-.5*pose.spread)[0];
      return wire([lead,[cut[0],cut[1],shift(cut[2],delta(legs[i].at,cut[3])),legs[i].at]]);
    }).join('');
    return wires+cluster('X',legs,.5)+cursor;
  }

  // Image 018, PQS (3.56): the bottom pair disappears; the top positions
  // survive. Their colours flip so each old green boundary reaches the new
  // red spider and vice versa. Lower wires reroute without moving boundaries.
  const reverse=c=>[...c].reverse();
  const morphCurve=(a,b,t)=>a.map((p,i)=>point(p,b[i],t));
  const squareStart={a:[220,102],b:[380,102],c:[220,238],d:[380,238]};
  const squareLegs=[
    [[118,36],[146,68],[183,90],squareStart.a],
    [[482,36],[454,68],[417,90],squareStart.b],
    [[118,304],[146,272],[220,278],squareStart.c],
    [[482,304],[454,272],[380,278],squareStart.d],
  ];
  const squareTop=bent(squareStart.a,squareStart.b,-18);
  const squareUpLeft=reverse(bent(squareStart.a,squareStart.c,18));
  const squareUpRight=reverse(bent(squareStart.b,squareStart.d,-18));
  function reroutedLower(index,u,soften) {
    const [lead,tail]=legParts(squareLegs[index]);
    const source=index===2?[tail,squareUpLeft,squareTop]:[tail,squareUpRight,reverse(squareTop)];
    const end=index===2?squareStart.b:squareStart.a;
    const target=[tail[0],tail[1],index===2?[350,173]:[250,173],end];
    const targetParts=[segment(target,0,.4),segment(target,.4,.75),segment(target,.75,1)];
    const parts=source.map((curve,i)=>morphCurve(curve,targetParts[i],u));
    // Round the old corners while the leg swings across.
    for(let i=1;i<parts.length;i++){
      const left=parts[i-1],right=parts[i];
      const offset=delta(right[0],point(left[2],right[1],.5)).map(x=>x*soften);
      left[2]=shift(left[2],offset);
      right[1]=shift(right[1],offset);
    }
    return wire([lead,...parts]);
  }
  function squareFrame(progress) {
    const {a,b,c,d}=squareStart;
    const release=.39;
    const pose=popPose(clamp((progress-release)/(1-release)),true);
    const grip=smooth((progress-.07)/.32)*(1-pose.home);
    const pulled=point(d,a,grip);
    const cursor=pointer(progress<release?pulled:a,progress,release);
    const top=exterior(squareLegs[0])+exterior(squareLegs[1])+wire([squareTop]);
    const topNodes=spider(pose.flip<.5?'Z':'X',a,{radius})+spider(pose.flip<.5?'X':'Z',b,{radius});
    const lower=pose.vanish===1 ? '' : wire([bent(c,pulled,18*(1-2*grip))],`opacity="${1-pose.vanish}"`);
    const scale=1-pose.vanish;
    const jelly={angle:Math.atan2(a[1]-d[1],a[0]-d[0]),stretch:pose.stretch,tip:pose.tip};
    const bottomNodes=scale===0 ? '' : spider('X',c,{radius,scale})+
      (grip>.999 ? '' : spider('Z',pulled,{radius,scale,jelly}));
    if (pose.home<1) {
      const sides=wire([squareUpLeft])+wire([bent(b,pulled,-18)]);
      return top+exterior(squareLegs[2])+exterior(squareLegs[3],pulled)+sides+lower+topNodes+bottomNodes+cursor;
    }
    const legs=reroutedLower(2,pose.route,pose.soften)+reroutedLower(3,pose.route,pose.soften);
    const puff=poof(c,pose.puff,{radius:38})+poof(d,pose.puff,{radius:38});
    return top+legs+lower+topNodes+bottomNodes+puff;
  }

  // Vertical, as on paper: two, still two with the colours exchanged, then
  // four. Each new dot keeps an outer wire and picks up BOTH opposite dots.
  const upper=[300,108], lower=[300,232];
  const ends=[[239,82],[361,82],[239,258],[361,258]];
  const legs=[
    [[199,14],[201,51],[249,71],upper],
    [[401,14],[399,51],[351,71],upper],
    [[199,326],[201,289],[249,269],lower],
    [[401,326],[399,289],[351,269],lower],
  ];
  function expansionFrame(t) {
    const pose=throughPose(upper,lower,[0,1],radius,'bialgebra',t);
    const green=ends.slice(2).map(p=>pose.body(0,p));
    const red=ends.slice(0,2).map(p=>pose.body(1,p));
    const positions=(pose.crossed ? [...red,...green] : [...green,...red]).map(body=>body.at);
    const outside=legs.map((leg,i)=>{
      const p=positions[i],lead=shift(leg[2],delta(p,leg[3]));
      const tangent=shift(p,[i%2 ? 18 : -18,i<2 ? -25 : 25]);
      return exterior(leg,p,point(lead,tangent,pose.spread));
    }).join('');
    const [a,b,c,d]=positions;
    const bow=20*pose.spread;
    const inside=pose.crossed ? wire([bent(a,c,bow)])+wire([bent(b,d,-bow)])+
      wire([line(a,d)])+wire([line(b,c)]) : wire([line(a,c)]);
    return outside+inside+cluster('X',red)+cluster('Z',green)+pointer(green[0].at,t,.285);
  }

  return {
    opposite:{frame:oppositeFrame,viewBox:'78 14 444 312',title:'Opposite colours',description:'A green and a red spider approach and return. Opposite colours do not fuse.'},
    decomposition:{frame:decompositionFrame,title:'Colour-change box',description:'One Hadamard box becomes three quarter-turn spiders, green, red and green, up to a nonzero global scalar.'},
    colour:{frame:colourFrame,title:'Colour change',description:'A Hadamard enters a green spider. The spider changes to red and one Hadamard appears on each of the other legs.'},
    copy:{frame:copyFrame,title:'Copy',description:'A red half-turn spider passes through a blank green spider and splits onto its two other wires.'},
    square:{frame:squareFrame,title:'Square popping',description:'Drag green onto green or red onto red. The two lower corners pop, the top corners change colour, and the lower wires swing across.'},
    expansion:{frame:expansionFrame,title:'Spider expansion',description:'The two spiders press together, exchange sides, then split. Each green spider connects to both red spiders.'},
  };
}

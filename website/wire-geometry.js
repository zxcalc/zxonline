// The editor and exercise drawings use the same tangents. At a spider the
// curve is free to fan out. A box has one direction shared by its two spans.
export function boxDirection(at, from, to) {
  const unit = p => {
    const x=p[0]-at[0], y=p[1]-at[1], length=Math.hypot(x,y);
    return length > 1e-6 ? [x/length,y/length] : undefined;
  };
  const u=unit(from), v=unit(to);
  if (!u || !v) return;
  const dx=v[0]-u[0], dy=v[1]-u[1], length=Math.hypot(dx,dy);
  // Across a hairpin the two leads point the same way.
  return length < 1e-3 ? [-u[1],u[0]] : [dx/length,dy/length];
}

const smooth = x => {
  const t=Math.max(0,Math.min(1,x));
  return t*t*(3-2*t);
};

// Leave the boundary horizontally. Cap the handle by the available
// horizontal room so a steep crossing doesn't double back on itself.
export function boundaryDirection(at, next) {
  const dx=next[0]-at[0], dy=next[1]-at[1], h=Math.hypot(dx,dy);
  if (!h) return;
  const run=Math.abs(dx)/h;
  return {
    derivative:[Math.sign(dx)*Math.min(1.25*h,1.42*Math.abs(dx)),1.25*dy*(1-smooth(run/.5))],
    steep:smooth((.76-run)/.4),
  };
}

// Cubic Hermite interpolation, expressed as Bézier spans. Pins share a
// derivative on both sides. A free end normally has zero second derivative.
export function wireSpans(points, start, end) {
  const last=points.length-1;
  const difference=(p,q)=>[p[0]-q[0],p[1]-q[1]];
  const advance=(p,d,t)=>[p[0]+t*d[0],p[1]+t*d[1]];
  // Ease diagonals into both spiders. Aligned circuit rows and columns
  // stay straight. Pins, boundary leads and through-box tangents take priority.
  if (last===1 && !start && !end) {
    const [a,b]=points, [dx,dy]=difference(b,a);
    const bend=(2*dx*dy/(dx*dx+dy*dy || 1))**2;
    const handle=[dx*(1/3+.095*bend),dy*(1/3-.24*bend)];
    return [[a,advance(a,handle,1),advance(b,handle,-1),b]];
  }
  const tangent=points.map((p,i)=>{
    if(i && i<last) return difference(points[i+1],points[i-1]).map(x=>x/2);
    const dir=i ? end : start;
    if (!dir) return;
    // A spider replacing a pin keeps the full derivative across the join,
    // including its magnitude when the adjacent spans have different lengths.
    if (dir.derivative) return dir.derivative.map(x=>x*(i ? -1 : 1));
    const length=Math.hypot(...difference(p,points[i ? last-1 : 1]));
    return dir.map(x=>x*length*(i ? -1.25 : 1.25));
  });
  const free=(i,j)=>{
    const chord=i===0 ? difference(points[1],points[0]) : difference(points[last],points[last-1]);
    if (!tangent[j]) return chord;
    const natural=chord.map((x,k)=>1.5*x-.5*tangent[j][k]);
    // Fan a steep lead out from the spider, clear of a vertical leg.
    const steep=last===1 && (start ?? end)?.steep;
    return steep ? natural.map((x,k)=>x*(1-steep)+chord[k]*(k ? .5 : 1.28)*steep) : natural;
  };
  const a=free(0,1), b=free(last,last-1);
  tangent[0] ??= a;
  tangent[last] ??= b;
  return points.slice(0,-1).map((p,i)=>[
    p,advance(p,tangent[i],1/3),advance(points[i+1],tangent[i+1],-1/3),points[i+1],
  ]);
}

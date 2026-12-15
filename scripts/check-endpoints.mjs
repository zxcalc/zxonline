// Independent tensor check for the exercises selected by slides.html. Node only.
// Each edge gets a bit. Entries are exact cyclotomic integers. Omitting the nonzero
// powers of sqrt(2) from X and H tensors preserves projective equality.
// This compares endpoints, independently of the editor and its solver.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { originalExercises } from '../website/original-exercises.js';

const read = name => readFileSync(new URL('../website/' + name, import.meta.url), 'utf8');
const bank = JSON.parse(read('course/graphs.json'));
const ids = [...read('slides.html').matchAll(/data-lesson-id="([^"]+)"/g)].map(m => m[1]);
assert.equal(ids.length, 15);
assert.equal(new Set(ids).size, ids.length);

// The new fusion puzzle uses thirty-seconds of a turn. The primitive root
// w satisfies w^16 = -1. For the quarter-turn puzzles the same construction
// reduces to Gaussian integers, with i^2 = -1.
function times(a,b) {
  const n=a.length;
  if(n===2)return [a[0]*b[0]-a[1]*b[1],a[0]*b[1]+a[1]*b[0]];
  const c=Array(n).fill(0n);
  for(let i=0;i<n;i++)if(a[i]) for(let j=0;j<n;j++)if(b[j]) {
    c[(i+j)%n] += (i+j>=n ? -1n : 1n)*a[i]*b[j];
  }
  return c;
}
const nonzero = entry => entry.some(x=>x!==0n);
function tensor(d, degree) {
  const {boundaries, nodes, edges} = d;
  const zero = () => Array(degree).fill(0n);
  const one=zero();
  one[0]=1n;
  assert(edges.length <= 20);
  const legs = new Map([...boundaries,...Object.keys(nodes)].map(x => [x, []]));
  edges.forEach((edge, k) => edge.forEach(name => legs.get(name).push(k)));
  const ends = boundaries.map(name => {
    const wires = legs.get(name);
    assert.equal(wires.length, 1);
    return wires[0];
  });
  const factors = Object.entries(nodes).map(([name, [kind, k]]) => {
    const exponent=((k%4+4)%4)*degree/2;
    assert(Number.isInteger(exponent), 'unsupported angle at '+name);
    const wires = legs.get(name);
    const n = wires.length;
    if (kind === 'H') assert(n === 2 && k === 0);
    assert(['Z','X','H'].includes(kind));
    const values = Array.from({length:n+1}, (_,ones) => {
      if (kind === 'H') return ones === 2 ? one.map(x=>-x) : one;
      const entry=zero();
      if(kind==='X' || ones===0)entry[0]=1n;
      if(kind==='X' || ones===n) {
        const sign=kind==='X' && ones%2 ? -1n : 1n;
        entry[exponent%degree] += exponent>=degree ? -sign : sign;
      }
      return entry;
    });
    return {wires,values};
  });
  const entries = Array.from({length:2**ends.length}, zero);
  assignment: for (let bits=0; bits<2**edges.length; ++bits) {
    let product = one;
    for (const {wires,values} of factors) {
      let ones = 0;
      for (const w of wires) ones += (bits >> w) & 1;
      if (!nonzero(values[ones])) continue assignment;
      product = times(product, values[ones]);
    }
    let slot = 0;
    for (const w of ends) slot = 2*slot + ((bits >> w) & 1);
    for(let j=0;j<degree;j++)entries[slot][j]+=product[j];
  }
  return entries;
}
function check(d, g, id) {
  assert.deepEqual(d.boundaries, g.boundaries, id + ' boundary order');
  const degree = [d,g].every(x=>Object.values(x.nodes).every(([,k])=>Number.isInteger(k))) ? 2 : 16;
  const a = tensor(d,degree), b = tensor(g,degree), k = a.findIndex(nonzero);
  assert(k >= 0 && nonzero(b[k]), id + ' zero tensor or pivot mismatch');
  for (let j=0; j<a.length; j++) {
    assert.deepEqual(times(a[j], b[k]), times(b[j], a[k]), id + ' entry ' + j);
  }
}
let goals = 0;
for (const id of ids) {
  const ex = originalExercises[id] ?? bank[id];
  const live = ex.editorStart ?? ex.start;
  for (const goal of [ex.goal, ...(ex.goalAlternatives ?? [])]) {
    check(live, goal, id);
    if (live !== ex.start) check(ex.start, goal, id + ' preview');
    goals++;
  }
  console.log('PASS', id, 'edges in preview and editor', ex.start.edges.length, live.edges.length);
}
console.log(ids.length, 'exercises and', goals, 'targets agree up to nonzero scalar with ordered boundaries.');

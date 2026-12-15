// Focused artwork/integration regressions. This is not a tensor-equivalence proof
// or a browser layout test; those checks are recorded separately.
// Run from any directory: node website/scripts/test-lesson-art.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { originalExercises } from '../original-exercises.js';
import * as art from '../lesson-diagrams.js';
import { phasePath } from '../spider-ink.js';
import { celebrationPose } from '../celebration.js';

test('the standing spiders alternate steps and wave, with an upright box on a spring', () => {
  const poses = Array.from({length:64},(_,i) => celebrationPose(i/20));
  for (const {left,right,box,wire} of poses) {
    for (const {wires,y} of [left,right]) {
      const tips = wires.split('M ').slice(1).map(path => path.trim().split(' ').slice(-2).map(Number));
      assert.equal(tips.length,8);
      const feet = tips.slice(2).map(([,foot]) => foot);
      assert.ok(tips.slice(0,2).every(([,hand]) => hand < y-19));
      assert.ok(feet.every(foot => foot > y+30 && foot <= 212));
      assert.ok(feet.includes(212), 'one foot is on the ground');
      assert.ok(feet[0] < feet[1] && feet[1] < feet[2] && feet[3] > feet[4] && feet[4] > feet[5]);
      for (const i of [1,3,4,5,6,7]) assert.ok(tips[i][0]-tips[i-1][0]>19);
    }
    assert.match(box,/^translate\(280 [\d.]+\)$/);
    assert.ok(wire.startsWith('M '+box.slice(10,-1)+' V '));
    assert.ok(wire.endsWith('280 211'));
  }
  assert.ok(new Set(poses.map(p => p.box)).size > 20);
  assert.ok(new Set(poses.map(p => p.left.y)).size > 10);
});

const root = new URL('../', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');
const [overview, deck] = await Promise.all(['index.html', 'slides.html'].map(read));
const allIds = Array.from({ length: 21 }, (_, i) => `image-${String(i + 2).padStart(3, '0')}`);
const exerciseIds = [3, 6, 8, 11, 13, 15, 17, 19, 21, 22].map(n => `image-${String(n).padStart(3, '0')}`);
const ruleIds = allIds.filter(id => !exerciseIds.includes(id));
const boundaryNames = new Set(Object.values(originalExercises).flatMap(exercise => exercise.start.boundaries));
const normalize = markup => markup.replace(/lesson-figure-\d+/g, 'lesson-figure-ID').replace(/intro-gate-mask-\d+/g, 'intro-gate-mask-ID');
const visibleText = markup => [...markup.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map(match => match[1].replace(/<[^>]+>/g, '').trim());
function checkSvg(markup, name) {
  assert.match(markup, /<svg\b/, `${name}: contains an SVG`);
  assert.doesNotMatch(markup, /NaN|Infinity|undefined/, `${name}: all geometry is finite`);
  assert.match(markup, /<path\b[^>]*d="[^\"]*C /, `${name}: uses curved wire geometry`);
  assert.doesNotMatch(markup, /<(?:script|animate|animateTransform)\b/, `${name}: no embedded script or implicit animation`);
  for (const label of visibleText(markup)) assert.ok(!boundaryNames.has(label), `${name}: boundary ${label} must not be visible`);
}

test('the introductory circuit is static and all 21 remaining drawings keep their overview destinations', () => {
  for (const [name, html] of [['overview', overview], ['deck', deck]]) {
    assert.match(html,/class="intro-caption-left">Left: [^<]+<\/span>\s*<span class="intro-caption-right">Right:/);
    const ids = [...html.matchAll(/data-lesson-art="([^"]+)"/g)].map(match => match[1]);
    assert.deepEqual(ids, allIds, `${name}: exactly one mount per original artwork, in order`);
    assert.equal((html.match(/data-intro-circuit\b/g)||[]).length,1,`${name}: introductory circuit is mounted exactly once`);
    assert.doesNotMatch(html, /data-lesson-art="intro-circuit"/, `${name}: intro never animates`);
    assert.match(html, /<script\b[^>]*src="lesson-additions\.js"/, `${name}: replacement artwork is mounted`);
  }
  const figures = [...overview.matchAll(/<figure\b[^>]*data-game-slide="(\d+)"[^>]*>([\s\S]*?)<\/figure>/g)];
  const links = figures.filter(match => /data-lesson-art=/.test(match[2])).map(match => Number(match[1]));
  assert.deepEqual(links, [1, 2, 3, 3, ...Array.from({ length: 17 }, (_, i) => i + 4)]);
  assert.deepEqual([...art.originalExerciseIds].sort(), [...exerciseIds].sort());
});

test('all five book previews render both halves from the same data as the editor', async () => {
  const bank = JSON.parse(await read('course/graphs.json'));
  const diagrams = [...deck.matchAll(/data-book-diagram="([^"]+)" data-which="([^"]+)"/g)];
  assert.equal(diagrams.length, 10);
  for (const [, id, which] of diagrams) {
    assert.ok(bank[id][which]);
    const markup = art.diagram(bank[id], { which });
    checkSvg(markup, id);
    assert.equal(normalize(markup), normalize(art.drawGraph(bank[id][which])));
  }
});

test('all 11 rules render finite curves at 41 motion samples', () => {
  assert.equal(art.availableRules.length, 11);
  for (const id of ruleIds) for(let sample=0;sample<=40;sample++) checkSvg(art.ruleDiagram(id,{progress:sample/40}),`${id}@${sample}/40`);
});

test('yanking endpoints and boundary tangents stay vertical, and Hopf spiders never move',()=>{
  for(let sample=0;sample<=40;sample++){
    const frame=art.ruleDiagram('yanking',{progress:sample/40});
    const path=frame.match(/<path d="([^"]+)"/)[1];
    const numbers=path.match(/-?\d+(?:\.\d+)?/g).map(Number);
    assert.equal(numbers[0],300);assert.equal(numbers[2],300);assert.equal(numbers[4],300);
    assert.equal(numbers.at(-2),300);assert.equal(numbers.at(-4),300);assert.equal(numbers.at(-6),300);
    const hopf=art.ruleDiagram('hopf',{progress:sample/40});
    const nodes=[...hopf.matchAll(/<g transform="translate\(([^)]+)\) scale\(1\)"/g)].map(m=>m[1]);
    assert.deepEqual(nodes,['225 170','375 170']);
  }
  assert.equal(originalExercises['image-006'].goal.edges.filter(e=>e.includes('z')&&e.includes('x')).length,1,'Fusion target has exactly one connecting wire');
});

test('all 10 exercise IDs reject rule animation and return only their unchanged authored endpoints', () => {
  const frozenData = JSON.stringify(originalExercises);
  for (const id of exerciseIds) {
    assert.throws(() => art.ruleDiagram(id), /No approved lesson animation/, id);
    const exercise = originalExercises[id];
    const start = normalize(art.drawGraph(exercise.start, { label: 'Exercise diagram' }));
    const goal = normalize(art.drawGraph(exercise.goal, { label: 'Goal diagram' }));
    assert.equal(normalize(art.exerciseDiagram(id, { variant: 'start' })), start);
    assert.equal(normalize(art.exerciseDiagram(id, { variant: 'goal' })), goal);
    const pair = normalize(art.exerciseDiagram(id));
    assert.equal(pair, `<div class="lesson-art-pair">${start}<span aria-hidden="true">→</span>${goal}</div>`);
    checkSvg(pair, id);
    for (const progress of [0, .25, .5, .75, 1]) {
      assert.equal(normalize(art.exerciseDiagram(id, { progress })), pair, `${id}: progress never transforms a puzzle into its answer`);
    }
    const { hint, ...diagrams } = exercise;
    if (id === 'image-021' || id === 'image-022') {
      assert.deepEqual(Object.keys(hint).sort(), ['after', 'steps', 'text']);
      assert.equal(hint.after, id === 'image-022' ? 10 : 6);
      assert.match(hint.text, id === 'image-022' ? /square/i : /once/i);
      for (const step of hint.steps) {
        assert.ok(step.text && step.back && step.examples.length);
        assert.ok(step.examples.every(g => !g.positions && !g.moves));
      }
    } else {
      assert.equal(hint, undefined, id);
    }
    assert.ok(Object.keys(diagrams).every(key => ['start', 'goal', 'editorStart', 'goalAlternatives'].includes(key)), `${id}: no solution trace is shipped`);
  }
  assert.equal(JSON.stringify(originalExercises), frozenData, 'Rendering does not mutate any authored graph');
});

function animationHarness(reducedMotion = false, deck = false) {
  const frames = new Map(), timers = new Map();
  let nextFrame = 0, intersection, slideChanged, active = true;
  const mediaListeners = new Set();
  const media = {
    matches: reducedMotion,
    addEventListener(type, callback) { if (type === 'change') mediaListeners.add(callback); },
    removeEventListener(type, callback) { if (type === 'change') mediaListeners.delete(callback); },
  };
  const win = {
    matchMedia: () => media,
    requestAnimationFrame: callback => { frames.set(++nextFrame, callback); return nextFrame; },
    setTimeout: callback => { timers.set(++nextFrame,callback);return nextFrame; },
    clearTimeout: id => timers.delete(id),
    cancelAnimationFrame: id => frames.delete(id), dispatchEvent() {},
    IntersectionObserver: class { constructor(callback) { intersection = callback; } observe() {} disconnect() {} },
    MutationObserver: class { constructor(callback) { slideChanged = callback; } observe() {} disconnect() {} },
  };
  const doc = {
    defaultView: win, hidden: false, addEventListener() {}, removeEventListener() {},
    createElement: tagName => ({ tagName, innerHTML: '', setAttribute() {}, addEventListener() {}, removeEventListener() {} }),
  };
  const slide = { classList: { contains: () => active } };
  const container = { ownerDocument: doc, host: null, closest: () => deck ? slide : null, replaceChildren(host) { this.host = host; } };
  return {
    container,
    setActive(value) { active=value; slideChanged(); },
    visible() { intersection([{ isIntersecting: true, intersectionRatio: 1 }]); },
    offscreen() { intersection([{ isIntersecting: false, intersectionRatio: 0 }]); },
    afterHold() { const callbacks=[...timers.values()];timers.clear();callbacks.forEach(callback=>callback()); },
    tick(now) { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback(now)); },
    setReducedMotion(value) { media.matches = value; [...mediaListeners].forEach(callback => callback({ matches: value })); },
    pending: () => frames.size+timers.size,
  };
}
test('each illustration loops on Overview and the active Learn slide, with no replay control',()=>{
  for(const deck of [false,true]) for(const id of ruleIds) {
    const h=animationHarness(false,deck);
    const dispose=art.mountRule(h.container,id);
    const html=()=>normalize(h.container.host.innerHTML);
    const first=html();
    assert.equal(h.container.host.tagName,'div');
    assert.doesNotMatch(first,/Replay|<button/);
    h.visible();h.tick(0);h.tick(6000);
    assert.equal(h.pending(),1);
    h.afterHold();
    assert.equal(html(),first);
    h.tick(8000);h.tick(14000);
    if(deck) {
      h.setActive(false);assert.equal(h.pending(),0);
      h.afterHold();assert.equal(h.pending(),0);
      h.setActive(true);assert.equal(html(),first);
    }
    h.offscreen();assert.equal(h.pending(),0);
    h.visible();assert.equal(html(),first);assert.equal(h.pending(),1);
    h.tick(16000);h.tick(22000);
    h.setReducedMotion(true);
    assert.equal(h.pending(),0);
    assert.equal((html().match(/<svg /g)||[]).length,id==='image-005'?1:2);
    h.setReducedMotion(false);assert.equal(h.pending(),1);
    dispose();assert.equal(h.pending(),0);
  }
});
test('exercise previews are static start-to-target pairs with no replay button or entrance animation',()=>{
  for(const id of exerciseIds){
    const harness=animationHarness();
    art.mountExercise(harness.container,id);
    assert.equal(normalize(harness.container.innerHTML),normalize(art.exerciseDiagram(id)));
    assert.equal(harness.container.host,null);
    assert.equal(harness.pending(),0);
  }
});

test('rule animations retain reduced-motion stills, while every exercise stays static',()=>{
  const harness=animationHarness(true);
  const cleanup=art.mountRule(harness.container,'identity');
  harness.visible();
  assert.equal(harness.pending(),0);
  assert.equal((harness.container.host.innerHTML.match(/<svg/g)||[]).length,2);
  harness.setReducedMotion(false);assert.equal(harness.pending(),1);
  harness.tick(0);harness.tick(1300);
  harness.setReducedMotion(true);assert.equal(harness.pending(),0);
  assert.equal((harness.container.host.innerHTML.match(/<svg/g)||[]).length,2);
  cleanup();
});

test('one wire bends, holds still for the pin, stays bent on release, then shakes straight', () => {
  const h=animationHarness(), cleanup=art.mountRule(h.container,'image-002');
  h.visible(); h.tick(0);
  const sample=t=>{h.tick(480+4500*t);return h.container.host.innerHTML;};
  const mid=html=>Number(html.match(/<path d="([^"]+)"/)[1].match(/-?\d+(?:\.\d+)?/g)[12]);
  const start=sample(0), held=sample(.29), waiting=sample(.35), pinned=sample(.54);
  assert.equal((start.match(/<svg/g)||[]).length,1);
  assert.equal(mid(start),300);
  assert.ok(mid(held)<200);
  assert.equal(mid(held),mid(waiting));
  assert.equal(mid(held),mid(pinned));
  assert.match(held,/wire-pointer/);
  assert.doesNotMatch(waiting,/pushpin/);
  assert.match(pinned,/assets\/pushpin\.svg/);
  assert.doesNotMatch(pinned,/wire-pointer/);
  const shake=[.69,.725,.765,.80].map(t=>mid(sample(t)));
  assert.ok(shake[0]>shake[1]+25 && shake[1]+25<shake[2] && shake[2]>shake[3]+25);
  assert.ok(mid(sample(.94))>300,'elastic overshoot');
  const end=sample(1);
  assert.equal(mid(end),300);
  assert.doesNotMatch(end,/wire-pointer|pushpin|<circle/);
  h.setReducedMotion(true);
  const still=h.container.host.innerHTML;
  assert.equal((still.match(/<svg/g)||[]).length,2);
  assert.match(still,/pushpin/);
  assert.doesNotMatch(still,/wire-pointer/);
  assert.equal(h.pending(),0);
  for (const html of [overview,deck]) {
    assert.ok(html.includes('<p>You can bend a wire any way you like. drag and hold to pin, and shake it to straighten!</p>'));
    assert.doesNotMatch(html,/Drag a wire and hold it still until the pin appears/);
  }
  cleanup();
});

const turns = html => [...html.matchAll(/data-turns="([^"]+)"/g)].map(m => +m[1]);
const dots = html => [...html.matchAll(/<g transform="translate\(([^)]+)\) scale\([^)]+\)"><path [^>]+fill="(#[a-f0-9]+)"/g)]
  .map(m => ({ at:m[1].split(' ').map(Number), colour:m[2] }));
const frame = (name, progress) => art.ruleDiagram(name, {progress});

test('the same white wedges rise anticlockwise from the right and wrap with no full disk', () => {
  assert.equal(phasePath(10,0), '');
  assert.equal(phasePath(10,1), '');
  assert.equal(phasePath(10,-.25),phasePath(10,.75));
  assert.equal(phasePath(100,.25),'M 0 0 L 78 0 A 78 78 0 0 0 0 -78 Z');
  assert.match(phasePath(100,.5),/ 0 0 0 -78 0 Z$/);
  assert.match(phasePath(100,.75),/ 0 1 0 0 78 Z$/);
  const example = art.introDiagram();
  assert.match(example,/<tspan [^>]*>T<\/tspan><tspan [^>]+y="-[^"]+"[^>]+font-style="normal">†<\/tspan>/);
  assert.deepEqual(turns(example), [.25,.5,.125,.875,.5]);
  assert.equal((example.match(/class="zx-phase"[^>]+fill="white"/g)||[]).length, 5);
  assert.doesNotMatch(example, /π|α|β|°/);
  assert.equal(normalize(example), normalize(art.introDiagram()));
  assert.deepEqual(turns(frame('decomposition',1)), [.25,.25,.25]);
  for (const id of exerciseIds) {
    const {start,goal} = originalExercises[id];
    for (const g of [start,goal]) {
      const markup = art.drawGraph(g);
      assert.doesNotMatch(markup, /π|α|β|°|<text/);
      assert.deepEqual(turns(markup), Object.values(g.nodes).map(([,q]) => ((q/4)%1+1)%1).filter(Boolean));
    }
  }
});

test('the fusion wedge starts at an eighth and springs just beyond the sum before settling', () => {
  const start = frame('fusion',0);
  const contact = frame('fusion',.55);
  const end = frame('fusion',1);
  assert.deepEqual(turns(start), [15/32,1/8]);
  assert.equal(turns(frame('fusion',.52)).at(-1),1/8);
  assert.ok(turns(frame('fusion',.65)).at(-1)>1/8);
  assert.ok(turns(frame('fusion',.78)).at(-1)>19/32);
  assert.ok(turns(frame('fusion',.9)).at(-1)<19/32);
  assert.doesNotMatch(start, /zx-fusion-bridge/);
  assert.match(contact, /class="zx-fusion-bridge"/);
  assert.doesNotMatch(end, /zx-fusion-bridge/);
  assert.deepEqual(turns(end), [19/32]);
  assert.equal(dots(end).length, 1);
});

test('the square opens only after the two colours have exchanged sides', () => {
  const pair = t => dots(frame('expansion',t)).sort((a,b) => a.at[1]-b.at[1]);
  const {X,Z} = art.lessonPalette;
  assert.deepEqual(pair(0).map(n=>n.colour),[Z,X]);
  assert.deepEqual(pair(.48).map(n=>n.colour),[X,Z]);
  assert.equal((frame('expansion',.58).match(/zx-fusion-bridge/g)||[]).length, 2);
  assert.deepEqual(pair(1).map(n=>n.colour),[X,X,Z,Z]);
  assert.equal((frame('expansion',1).match(/stroke-width="3.25"/g)||[]).length,8);
  assert.ok(pair(.8)[0].at[1] < pair(1)[0].at[1], 'opening rebounds before it settles');
  assert.deepEqual(turns(frame('copy',0)), [.5]);
  assert.deepEqual(turns(frame('copy',1)), [.5,.5]);
  assert.deepEqual(dots(frame('copy',1)).map(n=>n.colour),[X,X]);
});

test('square popping demonstrates a diagonal drag with static endpoints in reduced motion',()=>{
  const harness=animationHarness();
  const cleanup=art.mountRule(harness.container,'image-018');
  const html=()=>harness.container.host.innerHTML;
  harness.visible();
  harness.tick(0);
  assert.doesNotMatch(html(),/drag-gesture/);
  const green=()=>dots(html()).filter(n=>n.colour===art.lessonPalette.Z).map(n=>n.at);
  assert.deepEqual(green(),[[220,102],[380,238]]);
  harness.tick(1050);
  assert.match(html(),/drag-gesture/);
  assert.deepEqual(green()[0],[220,102]);
  assert.ok(green()[1][0]<380 && green()[1][0]>220 && green()[1][1]<238 && green()[1][1]>102);
  harness.tick(1435);
  assert.equal(green().length,1);
  harness.tick(1710);
  assert.deepEqual(green(),[[220,102],[380,238]],'the stretched corner springs home');
  harness.tick(2170);
  assert.deepEqual(dots(html()),[
    {at:[220,102],colour:art.lessonPalette.X},
    {at:[380,102],colour:art.lessonPalette.Z},
  ],'the top edge stays put and changes colour');
  assert.equal((html().match(/stroke-width="3.25"/g)||[]).length,5,'five wires remain');
  assert.equal((html().match(/data-poof="cloudlets"/g)||[]).length,2);
  const cloud=frame('identity',.4).match(/<g data-poof="cloudlets">[\s\S]*?<path d="([^"]+)"/)[1];
  assert.equal(html().split(cloud).length-1,34,'each corner has all 17 cloudlets of the identity puff');
  harness.tick(3010);
  assert.doesNotMatch(html(),/drag-gesture/);
  assert.deepEqual(dots(html()).map(n=>n.at),[[220,102],[380,102]]);
  assert.equal((html().match(/stroke-width="3.25"/g)||[]).length,5);
  assert.doesNotMatch(html(),/Replay/);
  harness.afterHold();
  assert.deepEqual(green(),[[220,102],[380,238]]);
  harness.setReducedMotion(true);
  assert.equal(harness.pending(),0);
  assert.doesNotMatch(html(),/drag-gesture/);
  assert.equal((html().match(/<svg/g)||[]).length,2);
  assert.equal(dots(html()).length,6);
  cleanup();
});

test('fusion dots are horizontal in the same-spider wire gaps',()=>{
  for(const progress of [0,.5,1]){
    const svg=art.ruleDiagram('fusion',{progress});
    const dots=[...svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="2.4"/g)].map(m=>[Number(m[1]),Number(m[2])]);
    assert.deepEqual(dots,[[178,60],[192,60],[206,60],[380,281],[394,281],[408,281]]);
  }
});

const text = html => html.replace(/<[^>]*>/g, '').replace(/&hellip;/g, '…').replace(/&rsquo;/g, '’').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const sections = [...deck.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section>/g)].filter(match => /class="[^"]*\bslide\b/.test(match[1]));
test('Leg Chop is first available after its explanation in section 5', () => {
  const intro = sections.findIndex(([, attrs]) => attrs.includes('data-title="5. Leg Chop"'));
  assert.ok(intro > 0);
  for (const [, , body] of sections.slice(0, intro)) {
    if (!body.includes('data-zx-exercise')) continue;
    const rules = body.match(/data-rules="([^"]+)"/)?.[1];
    assert.ok(rules && !rules.split(' ').includes('hopf'), 'early exercises must exclude Leg Chop');
  }
  assert.match(sections[intro+1][2], /data-rules="[^"]*\bhopf\b/);
  const exercise = originalExercises['image-006'];
  assert.deepEqual(exercise.editorStart ?? exercise.start, exercise.start);
  for (const graph of [exercise.start, exercise.goal]) {
    const mixed = graph.edges.filter(([a,b]) => graph.nodes[a] && graph.nodes[b] && graph.nodes[a][0] !== graph.nodes[b][0]);
    assert.equal(mixed.length, 1, 'fusion preserves the number of green-red wires');
  }
});

const lessonCopy = [
  ['0. General Introduction', 'All Quantum circuits are made of spiders and wires…'],
  ['1. Yanking', 'You can bend a wire any way you like. drag and hold to pin, and shake it to straighten!'],
  ['Exercise: Yanking', 'Straighten all three wires! Wiggle a wire back and forth to release all its pins at once.'],
  ['2. Spider Fusion', 'If two spiders of the same colour share a wire, drag one onto the other to fuse them. Their turns add up. A full turn leaves the spider blank.'],
  ['Exercise: Spider Fusion', 'Simplify the following circuit using spider fusion!'],
  ['3. Identity', 'When a phaseless spider only has one input and one out, you can remove it from the wire.'],
  ['Exercise: Identity', 'Use identity removal to turn the following into an identity wire…'],
  ['4. Colour Change', 'This is a Colour Change Box. It might not look like it, but it is actually made of green and red spiders as well:'],
  ['4. Colour Change', 'You can push colour change boxes through green or red spiders to flip their colour. All the other legs get a copied box from this process:'],
  ['Exercise: Colour Change', 'Simplify the diagram using the colour change property:'],
  ['4. Colour Change', 'Two colour change boxes on the same wire cancel each other out.'],
  ['Exercise: Colour Change', 'Use the properties of the colour change box to simplify:'],
  ['5. Leg Chop', 'When a green spider is connected to a red spider by two parallel wires, you can chop them off. (sorry, spiders).'],
  ['Exercise: Leg Chop', 'Use leg chopping to simplify the following diagram.'],
  ['6. Copy', 'Drag a one-legged red spider into a green spider. If the red spider is blank or has a half turn, a copy springs onto each of the other wires. The colours can be reversed.'],
  ['Exercise: Copy', 'Show that we can use this to simplify the following diagram.'],
  ['7. Square Popping', 'To pop the square, drag green onto green or red onto red. This works even when they’re diagonally opposite. You’re left with just two spiders.'],
  ['Exercise: Square Popping', 'Let’s use this powerful rewrite to simplify the diagram:'],
  ['7. Square Popping', 'Drag either blank spider into the other. They pass through each other and split onto the wires.'],
  ['Exercise: Square Popping', 'Push the green spider through the red one to simplify the following diagram. [Without the copy rule]'],
  ['8. Final Exercise', 'Prove that Square Popping lets us leg chop! [Without the hopf rule]'],
];

test("the first 21 slide titles, lesson text and captions match the course", () => {
  lessonCopy.forEach(([title, paragraph], index) => {
    assert.equal(sections[index][1].match(/data-title="([^"]*)"/)[1], title, `Title at slide ${index}`);
    assert.equal(text(sections[index][2].match(/<p\b[^>]*>([\s\S]*?)<\/p>/)[1]), paragraph, `Text at slide ${index}`);
  });
  for (const caption of ['Left: Quantum circuit written with unitary boxes', 'Right: The same circuit written with spiders and wires!', '(those yellow boxes are also spiders, as we will soon see)', 'This fact lets us reason about quantum circuits using the ZX calculus.']) assert.ok(text(sections[0][2]).includes(caption));
  assert.ok(sections[0][2].includes('href="https://arxiv.org/pdf/2012.13966"'));
  for (const i of [1, 2, 3, 14, 16, 18]) assert.ok(text(overview).includes(lessonCopy[i][1]), `Slide ${i} matches the overview`);
  for (const [i, index] of [2,4,6,9,11,13,15,17,19,20].entries()) {
    const lesson = exerciseIds[i];
    assert.ok(sections[index][2].includes(`data-lesson-id="${lesson}"`));
    assert.ok(sections[index][2].includes(`data-src="zx-canvas/index.html?embed=1&amp;lesson=${lesson}&amp;host=1"`));
    assert.match(sections[index][2], /class="zx-open-canvas"[^>]*>OK<\/button>/);
  }
});

test('only the 15 exercises open editors and the approved fusion row remains',()=>{
  assert.equal((deck.match(/data-zx-exercise/g)||[]).length,15);
  assert.doesNotMatch(deck,/course=1|data-original-exercise|book-practice|book-actions|data-book-hint|data-book-status/);
  assert.match(sections[3][2],/class="fusion-art-row"/);
  assert.equal((sections[3][2].match(/data-lesson-art=/g)||[]).length,2);
  for(const [,attrs,body] of sections) {
    if (/\bexercise\b/.test(attrs)) {
      assert.equal((body.match(/<iframe\b/g)||[]).length, 1);
      assert.equal((body.match(/<button\b/g)||[]).length, 1);
    } else if (attrs.includes('finish-slide')) {
      assert.doesNotMatch(body, /iframe/);
      assert.match(body, /class="course-finish"/);
      assert.match(body, /<button id="more-exercises-button" type="button">Do more exercises\?<\/button>/);
    } else assert.doesNotMatch(body, /iframe|<button/);
  }
});

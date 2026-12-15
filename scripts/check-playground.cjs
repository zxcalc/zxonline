// Drive the actual Playground through its frame. With Playwright installed,
// run node scripts/check-playground.cjs [--webkit | --touch] [--reduce].
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.ZX_URL || 'http://127.0.0.1:8770/';
const touch = process.argv.includes('--touch');
const safari = process.argv.includes('--webkit');
const reduce = process.argv.includes('--reduce');
const label = safari ? 'webkit' : touch ? 'phone' : 'desktop';
const viewport = {width:Number(process.env.W)||(touch?360:1120),height:Number(process.env.H)||(touch?640:766)};
const plus = ([x,y],dx,dy) => [x+dx,y+dy];
const line = (a,b,n=10) => Array.from({length:n+1},(_,i)=>a.map((v,k)=>v+i/n*(b[k]-v)));
const centre = async locator => {
  const {x,y,width,height} = await locator.boundingBox();
  return [x+width/2,y+height/2];
};

(async()=>{
  const browser = await (safari ? webkit.launch() : chromium.launch({channel:'chrome'}));
  const p = await browser.newPage({viewport,hasTouch:touch,isMobile:touch,reducedMotion:reduce?'reduce':'no-preference'});
  const errors = [];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(7000);
  p.setDefaultNavigationTimeout(30000);
  const session = touch ? await p.context().newCDPSession(p) : null;
  const save = async name => {
    if (process.env.PICS) await p.screenshot({path:process.env.PICS+'/'+label+'-play-'+name+'.png'});
  };
  try {
    await p.goto(new URL('playground.html',base).href);
    const f = p.frameLocator('iframe');
    const board = f.locator('#graph-editor-viewport');
    const nodes = f.locator('#nodeLayer>g'), paths = f.locator('#edgeLayer>g>g:first-child path:nth-child(2)');
    const button = name=>f.getByRole('button',{name,exact:true});
    const click = b => touch ? b.tap() : b.click();
    const ready = async()=>{
      await f.locator('#graph-editor-viewport[aria-busy="false"]').waitFor();
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    };
    const counts = async (n,e,where) => {
      await ready();
      assert.deepEqual([await nodes.count(),await paths.count()],[n,e],where);
    };
    const stroke = async (points,hold=0) => {
      const send = (type,q)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:q?[{x:q[0],y:q[1]}]:[]});
      if(touch) await send('touchStart',points[0]);
      else {await p.mouse.move(...points[0]); await p.mouse.down();}
      for(const q of points.slice(1)) if(touch) await send('touchMove',q); else await p.mouse.move(...q);
      if(hold) await p.waitForTimeout(hold);
      if(touch) await send('touchEnd'); else await p.mouse.up();
      await ready();
    };
    const drag = (from,to)=>stroke(line(from,to));
    const drop = async (title,to)=>drag(await centre(button(title)),to);
    const pen = async () => { await click(button('Draw wires')); await ready(); };
    const undo = async () => {await click(button('Undo'));await ready();};
    const turn = async k => Number(await nodes.nth(k).getAttribute('data-turns'));
    const reset = async () => {await p.reload();await counts(0,0,'empty board');};
    const d = i => paths.nth(i).getAttribute('d');
    await counts(0,0,'empty board');
    assert.equal(await f.locator('.zx-tool').count(),1);
    assert.equal(await f.locator('.zx-turns button').count(),8);
    const box = await board.boundingBox();
    const pt = (x,y)=>[box.x+box.width*x,box.y+box.height*y];
    const a=pt(.25,.48), b=pt(.75,.48);
    await drop('Green spider',a);
    await drop('Red spider',b);
    await counts(2,0,'two palette drops');
    await drop('one eighth turn',a);
    await drop('three quarters of a turn',b);
    assert.equal(await turn(0),1/8); assert.equal(await turn(1),.75);
    await drop('a quarter turn',b);
    assert.equal(await turn(1),0,'three quarters plus a quarter wraps');
    if (!reduce) await p.waitForTimeout(440);
    assert.equal(await nodes.nth(1).locator('.zx-phase').count(),0);
    await undo(); assert.equal(await turn(1),.75);
    await drop('a half turn',pt(.5,.85));
    await counts(2,0,'phase missed both spiders');
    await undo(); assert.equal(await turn(1),0);
    const field=f.locator('#phase-field');
    await field.fill('1/7');
    await drop('Custom turn',b);
    assert.equal(await turn(1),1/7);
    assert.equal(await turn(0),1/8);
    await field.fill('2/9');
    await drop('Custom turn',a);
    assert.equal(await turn(0),25/72,'add two ninths to one eighth');
    assert.equal(await turn(1),1/7,'dragging a custom turn leaves the selected neighbour alone');
    assert.equal(await field.inputValue(),'2/9','keep the same custom wedge for another drop');
    await field.focus();
    await field.blur();
    assert.equal(await turn(0),25/72,'reading the field does not set the phase');
    await drop('Custom turn',a);
    assert.equal(await turn(0),41/72,'stack the same custom turn again');
    await undo();
    assert.equal(await turn(0),25/72);
    await undo();
    assert.equal(await turn(0),1/8);
    assert.equal(await turn(1),1/7);
    await drop('one eighth turn',a);
    assert.equal(await turn(0),1/4);
    await click(button('a half turn'));
    assert.equal(await turn(0),.5,'a tap sets the turn directly');
    await drop('five eighths of a turn',a);
    assert.equal(await turn(0),1/8,'half plus five eighths');
    await pen();
    await stroke(line(a,b,22).map(([x,y],i)=>[x,y+Math.sin(i*1.8)*2.5]));
    await counts(2,1,'pen between spiders');
    assert.equal((await d(0)).split(' C').length,2,'ignore hand wobble');
    await drag(pt(.05,.48),a);
    await drag(b,pt(.95,.48));
    await counts(4,3,'one boundary at either end');
    await stroke(line(pt(.06,.81),pt(.94,.81),34).map(([x,y],i)=>[x,y+Math.sin(4*Math.PI*i/34)*box.height*.113]));
    await counts(6,4,'free wire makes two boundaries');
    const pins = (await d(3)).split(' C').length-2;
    assert.equal(pins,4,'one pin per deliberate crest or trough');
    await save('waves');
    await undo();await counts(4,3,'one undo removes stroke and both endpoints');
    await click(button('Redo'));await counts(6,4,'redo stroke');
    await drop('Hadamard',pt(.50,.48));
    await counts(7,5,'H sits on an existing wire');
    assert.equal(await button('Draw wires').getAttribute('aria-pressed'),'false');
    await save('insert');
    await drop('Hadamard',pt(.50,.19));
    await counts(10,7,'standalone H has exactly two loose ends');
    await save('example');
    await reset();
    await pen();
    await stroke(line(pt(.08,.64),pt(.92,.64),45).map(([x,y],i)=>
      [x,y-Math.sin(Math.PI*i/45)*box.height*.19+Math.sin(i*2.6)*4]));
    await counts(2,1,'freehand arch');
    assert.equal((await d(0)).split(' C').length-2,1,'one broad sweep leaves just one bend');
    await save('arch');
    await undo();
    await drag(a,b);
    await counts(2,1,'blank to blank');
    await drag(b,pt(.9,.2));
    await counts(2,1,'continue loose end without an extra boundary');
    assert.ok((await d(0)).includes(' C') && (await d(0)).split(' C').length>=3);
    await drop('Green spider',a);
    await counts(2,1,'replace a boundary with a spider');
    await drop('Red spider',pt(.9,.2));
    await counts(2,1,'replace the other boundary');
    await reset();
    await drop('Green spider',a); await drop('Red spider',b); await pen();
    await drag(a,b); await drag(a,b); await pen();
    await counts(2,2,'parallel wires');
    await drag(pt(.5,.26),pt(.5,.7));
    await counts(2,0,'cut in normal mode');
    await undo(); await counts(2,2,'undo the cut');
    await reset();
    const corners=[pt(.28,.33),pt(.72,.33),pt(.28,.67),pt(.72,.67)];
    for(let i=0;i<4;i++) await drop(i===0||i===3?'Green spider':'Red spider',corners[i]);
    await pen();
    for(const [i,j] of [[0,1],[1,3],[3,2],[2,0]]) await drag(corners[i],corners[j]);
    for(let i=0;i<4;i++) await drag(corners[i],pt(i%2?.9:.1,i<2?.18:.82));
    await pen();await counts(8,8,'four corners plus outside wires');
    const split=f.locator('dialog.zx-split[open]');
    const shake=async at=>{
      await stroke([0,20,-15,19,-5,0].map(x=>plus(at,x,0)));
      await split.waitFor();
    };
    await shake(corners[0]);
    const halos=split.locator('.zx-split-wire .zx-wire-halo');
    assert.equal(await halos.count(),3);
    for (const halo of await halos.all()) {
      const [opacity,animation]=await halo.evaluate(el=>[getComputedStyle(el).opacity,getComputedStyle(el).animationName]);
      assert.ok(Number(opacity)>0);
      assert.equal(animation,reduce?'none':'zx-wire-pulse');
    }
    assert.equal(await split.locator('.zx-wire-halo').evaluateAll(els=>els.filter(el=>
      !el.closest('.zx-split-wire') && Number(getComputedStyle(el).opacity)>0).length),0);
    assert.equal(await split.locator('.zx-split-wire circle[fill="white"], footer circle').count(),0);
    await p.waitForTimeout(320);
    const wire=split.locator('.zx-split-wire path:nth-child(2)').first();
    const sample=()=>wire.evaluate(path=>{
      const start=path.getPointAtLength(0),end=path.getPointAtLength(path.getTotalLength());
      const d=path.getAttribute('d');
      return {d,ends:[start.x,start.y,end.x,end.y],matched:d===path.previousElementSibling.getAttribute('d')};
    });
    const before=await sample();
    await p.waitForTimeout(250);
    const after=await sample();
    assert.ok(before.matched && after.matched, 'the halo follows the moving wire');
    assert.deepEqual(before.ends,after.ends,'both wire ends stay attached');
    assert.equal(before.d!==after.d,!reduce,'only the bend sways, respecting reduced motion');
    await save('split');
    const area=await split.boundingBox();
    const point=await wire.evaluate(path=>{
      for (let i=1; i<20; i++) {
        const pt=path.getPointAtLength(i*path.getTotalLength()/20).matrixTransform(path.getScreenCTM());
        const hit=document.elementFromPoint(pt.x,pt.y);
        if (hit?.tagName==='path' && hit.closest('.zx-split-wire')===path.closest('.zx-split-wire')) return [pt.x,pt.y];
      }
    });
    assert.ok(point,'an exposed part of the wire is clickable');
    await stroke([[area.x+point[0],area.y+point[1]]]);
    await p.waitForTimeout(reduce?50:350);
    assert.notDeepEqual((await sample()).ends,before.ends,'a tap moves the wire to the other spider');
    await click(split.locator('.zx-split-handle').first());
    await p.waitForTimeout(reduce?50:350);
    assert.deepEqual((await sample()).ends,before.ends,'a second tap switches the wire back');
    await click(split.locator('.zx-split-half').last());
    const blank=split.locator('.zx-split-picture');
    const position={x:12,y:14};
    await (touch ? blank.tap({position}) : blank.click({position}));
    await split.waitFor({state:'hidden'});
    await counts(8,8,'a blank click cancels the preview');
    assert.equal(await turn(0),0);
    await shake(corners[0]);
    const scroll=await p.evaluate(()=>scrollY);
    await click(p.locator('h1'));
    await split.waitFor({state:'hidden'});
    await p.evaluate(y=>scrollTo(0,y),scroll);
    await counts(8,8,'clicking outside the frame also cancels');
    const loop=[pt(.50,.21),pt(.82,.21),pt(.82,.79),pt(.18,.79),pt(.18,.21),pt(.50,.21)];
    await stroke(loop.slice(1).flatMap((q,k)=>line(loop[k],q,8)));
    await counts(6,5,'lasso pops in normal mode');
    await undo();
    await drag(corners[0],corners[3]);
    await counts(6,5,'diagonal same-colour drag pops');
    await reset();
    const left=pt(.28,.49),right=plus(left,56,0);
    await drop('Green spider',left);await drop('Green spider',right);
    await drop('one eighth turn',left);await drop('a half turn',right);
    await pen();await drag(left,right);await pen();
    await counts(2,1,'close neighbours');
    await stroke([left]);
    assert.equal(await f.locator('dialog[open],.zx-split-start').count(),0,'a tap only selects');
    await shake(left);
    await click(button('Cancel'));
    await counts(2,1,'shake near a neighbour, then cancel');
    assert.equal(await turn(0),1/8);
    assert.equal(await turn(1),.5);
    for (const xs of [[0,27,12,38,56],[0,60,41,61,46,57,56]]) {
      await stroke(xs.map(x=>plus(left,x,0)));
      assert.equal(await split.count(),0,'correcting a drop must not split the spider');
      await counts(1,0,'corrected drop still fuses');
      assert.equal(await turn(0),.625);
      await undo(); await counts(2,1,'undo corrected fusion');
    }
    if(!touch){
      await stroke([left]);
      await p.keyboard.press('s');
      await split.waitFor();
      await p.keyboard.press('Escape');
      await split.waitFor({state:'hidden'});
    }
    await stroke(line(plus(left,9,0),plus(left,13,0)));
    await counts(2,1,'a tiny off-centre move is not a fusion');
    await drag(plus(left,7,0),right);
    await counts(1,0,'close fusion');
    assert.equal(await turn(0),.625);
    await undo();await counts(2,1,'one-step undo');
    assert.deepEqual(errors,[]);
    console.log('PASS',label,viewport,'pieces, exact turns, pen, free ends, waves, H, cuts, square, fusion and undo');
  }catch(e){await save('error');console.error(errors);throw e;}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

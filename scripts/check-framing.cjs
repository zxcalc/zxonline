// Sample the actual SVG projection on every paint of the five-wire exercise.
// Run with node scripts/check-framing.cjs [--webkit].
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.ZX_URL || 'http://127.0.0.1:8770/';
const safari = process.argv.includes('--webkit');

(async () => {
  const browser = await (safari ? webkit.launch() : chromium.launch({channel:'chrome'}));
  try {
    const page = await browser.newPage({viewport:{width:1156,height:766},deviceScaleFactor:2});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      if (self === top) return;
      const samples = window.samples = [];
      function record() {
        const vp = document.getElementById('graph-editor-viewport');
        const nodes = [...document.querySelectorAll('#nodeLayer > g')];
        if (vp?.clientWidth && nodes.length >= 5) {
          const bounds = vp.getBoundingClientRect();
          // The five fixed boundary points delimit the centre of the paper
          // even when the interior is expanding and the scale is changing.
          const points = nodes.map(n => n.getScreenCTM());
          const [left,,topRight,,bottomRight] = points;
          const dx = (left.e + topRight.e - bounds.left - bounds.right) / 2;
          const dy = (topRight.f + bottomRight.f - bounds.top - bounds.bottom) / 2;
          const gap = Math.min(...points.map(p => Math.min(p.e - bounds.left, bounds.right - p.e,
            p.f - bounds.top, bounds.bottom - p.f)));
          samples.push({offset:Math.hypot(dx,dy), gap, size:nodes.length});
        }
        requestAnimationFrame(record);
      }
      requestAnimationFrame(record);
    });
    await page.goto(new URL('slides.html', base).href);
    await page.evaluate(() => localStorage.setItem('zx-online:max-unlocked-slide','21'));
    await page.goto(new URL('slides.html?test=expand#slide-21', base).href);
    await page.locator('#next-button').click();
    const element = await page.locator('.is-active iframe').elementHandle();
    const frame = await element.contentFrame();
    const point = id => frame.locator('#node-'+id).evaluate(el => {
      const m = el.getScreenCTM();
      return [m.e,m.f];
    });
    async function check(label, count) {
      await frame.waitForSelector('#graph-editor-viewport[aria-busy="false"]');
      await frame.waitForFunction(() => window.samples.length > 1);
      const samples = await frame.evaluate(() => window.samples.splice(0));
      const max = Math.max(...samples.map(s => s.offset));
      assert.equal(samples.at(-1).size, count, label+' node count');
      assert.ok(max < 1.1, label+' drifted '+max+' px');
      assert.ok(samples.every(s => s.gap > 0), label+' lost a node');
      console.log(label, samples.length, 'frames. Maximum drift', max.toFixed(2), 'px');
    }
    await frame.waitForSelector('#node-5');
    await page.waitForTimeout(350);
    const start = await frame.locator('#nodeLayer > g').count();
    await check('open',start);
    for (const [a,b] of [[5,9],[5,7],[5,8],[6,7],[6,9],[6,8]]) {
      const {x,y} = await element.boundingBox();
      const [sx,sy] = await point(a), [tx,ty] = await point(b);
      await page.mouse.move(x+sx,y+sy);
      await page.mouse.down();
      await page.mouse.move(x+tx,y+ty,{steps:9});
      await page.mouse.up();
      await page.waitForTimeout(1150);
      await check(a+' to '+b, start+3);
      await frame.getByTitle('Undo',{exact:true}).click();
      await page.waitForTimeout(420);
      await check('undo',start);
    }
    for (let k=0;k<16;k++) {
      await page.setViewportSize({width:1156-k*7,height:766-k*9});
      await page.waitForTimeout(26);
    }
    await page.waitForTimeout(250);
    await check('resize',start);
    assert.deepEqual(errors,[]);
    console.log('PASS five-wire expansion and resize');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode=1; });

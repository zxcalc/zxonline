// Against the local preview, with fresh in-memory progress in each run.
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const base = process.env.ZX_URL || 'http://127.0.0.1:8770/';
const safari = process.argv.includes('--webkit');
const shots = process.env.PICS;
const engine = safari ? 'webkit' : 'chrome';
const tick = page => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
});
const compare = (actual, expected, label) => {
  for (const key of ['x','y','width','height']) {
    assert.ok(Math.abs(actual[key]-expected[key]) < 1, label+' '+key+' '+actual[key]+' vs '+expected[key]);
  }
};
async function goals(page) {
  await page.goto(base+'index.html');
  await page.getByText('Unlock all',{ exact:true }).click();
  for (const i of [19,20,9,21,4,2,25]) {
    await page.goto(base+'slides.html?check='+i+'#slide-'+i);
    const stage = page.locator('.is-active [data-zx-exercise]');
    const toggle = stage.locator('.zx-open-canvas');
    const goal = stage.locator('.zx-goal-canvas');
    const shell = stage.locator('.zx-canvas-embed-shell');
    const frame = page.frameLocator('.is-active iframe');
    await goal.locator('svg').first().waitFor();
    await toggle.click();
    await frame.locator('#nodeLayer > g').first().waitFor({state:'attached'});
    await tick(page);
    const svg = frame.locator('#graph-editor-viewport');
    const check = async () => {
      const rect = await shell.boundingBox();
      const before = await svg.boundingBox();
      const drawing = await frame.locator('#nodeLayer').innerHTML();
      await toggle.click();
      await tick(page);
      assert.equal(await toggle.innerText(),'Hide Goal');
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      assert.ok(await shell.evaluate(el => el.inert));
      compare(await shell.boundingBox(),rect,'editor moved');
      compare(await goal.boundingBox(),rect,'goal missed editor');
      assert.ok(await goal.evaluate(el => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        return el.contains(hit) && Array.from(el.querySelectorAll('svg')).every(svg => {
          const box = svg.getBoundingClientRect();
          return box.width>50 && box.height>50 && box.top>=r.top && box.bottom<=r.bottom
            && box.left>=r.left && box.right<=r.right;
        });
      }), 'whole goal above editor, slide '+i);
      if (shots && [19,20,21].includes(i))
        await page.screenshot({path:shots+'/'+engine+'-goal-'+page.viewportSize().width+'-'+i+'.png'});
      if (i===19 || i===21) await page.keyboard.press('Escape');
      else await toggle.click();
      await tick(page);
      assert.equal(await toggle.innerText(),'See Goal');
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      assert.ok(!await shell.evaluate(el => el.inert));
      assert.ok(await goal.isHidden());
      compare(await svg.boundingBox(),before,'editor resized');
      assert.equal(await frame.locator('#nodeLayer').innerHTML(),drawing,'drawing changed');
    };
    for (const [width,height] of [[1156,766],[360,640],[900,525]]) {
      await page.setViewportSize({width,height});
      await tick(page);
      await check();
    }
    console.log(engine, 'goal overlay',i,'ok');
  }
}
(async () => {
  const browser = await (safari ? webkit.launch() : chromium.launch({channel:'chrome'}));
  try {
    const page = await browser.newPage({viewport:{width:1156,height:766}});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    page.setDefaultNavigationTimeout(30000);
    await goals(page);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});

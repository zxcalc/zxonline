// Open all 15 exercises, then hold the book request open while starting
// Fusion. It must work even if the bonus exercises can't load yet.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const base = process.env.ZX_URL || 'http://127.0.0.1:8770/';
async function check() {
  const browser = await chromium.launch({headless: true, channel: 'chrome'});
  try {
    const page = await browser.newPage({viewport: {width:1280, height:800}});
    page.setDefaultTimeout(10000);
    page.setDefaultNavigationTimeout(30000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
    await page.goto(base);
    await page.getByText('Unlock all', {exact:true}).click();
    await page.goto(base + 'slides.html');
    const slides = await page.locator('.slide:not(.finish-slide)').evaluateAll(xs =>
      xs.map((x,i) => [i, x.querySelector('[data-lesson-id]')?.dataset.lessonId]).filter(([,id]) => id));
    assert.equal(slides.length,15);
    for (const [index,id] of slides) {
      await page.goto(base + 'slides.html?check=' + index + '#slide-' + index);
      await page.waitForSelector('.is-active .zx-goal-canvas svg');
      await page.locator('.is-active .zx-open-canvas').click();
      const editor = page.frameLocator('.is-active iframe');
      await editor.locator('#nodeLayer > g').first().waitFor({state:'attached'});
      const rules = await editor.locator('.zx-rule').allTextContents();
      assert(rules.length > 0);
      console.log('PASS',index,id,rules.join(', '));
    }
    assert.deepEqual(errors,[]);
    const slow = await browser.newPage();
    slow.setDefaultTimeout(10000);
    slow.setDefaultNavigationTimeout(30000);
    let reads = 0;
    const book = Promise.withResolvers();
    await slow.route('**/course/graphs.json', async route => {
      ++reads;
      await book.promise;
      await route.continue();
    });
    await slow.addInitScript(() => {
      localStorage.setItem('zx-online:max-unlocked-slide','4');
    });
    try {
      await slow.goto(base + 'slides.html#slide-4', {waitUntil:'domcontentloaded'});
      await slow.waitForSelector('.is-active .lesson-art svg');
      await slow.locator('#next-button').click();
      await slow.frameLocator('.is-active iframe').locator('#nodeLayer > g').first().waitFor();
      assert.equal(reads,1);
      assert.equal(await slow.locator('[data-book-diagram] svg').count(),0);
    } finally {
      book.resolve();
    }
    await slow.locator('[data-book-diagram] svg').first().waitFor({state:'attached'});
    assert.equal(await slow.locator('[data-book-diagram] svg').count(),10);
    assert.equal(reads,1);
    console.log('PASS Fusion opens before the single book request finishes');

    const retry = await browser.newPage();
    retry.setDefaultTimeout(10000);
    retry.setDefaultNavigationTimeout(30000);
    await retry.route('**/course/graphs.json', route => route.fulfill({status:503}), {times:1});
    await retry.goto(base);
    await retry.locator('.zx-load-retry').first().click();
    await retry.locator('[data-book-diagram] svg').first().waitFor({state:'attached'});
    assert.equal(await retry.locator('[data-book-diagram] svg').count(),10);
    assert.equal(await retry.locator('.zx-load-retry').count(),0);
    console.log('PASS a single retry recovers all five bonus exercises');
  } finally {
    await browser.close();
  }
}
check().catch(e=>{console.error('FAIL',e.message);process.exitCode=1});

// Run against a local build. With no slide numbers this starts from empty
// storage at the introduction. Only pointer gestures and visible controls
// change diagrams or unlock slides. Pass slide numbers for isolated checks.
// --touch uses browser touch events, --alt takes alternate routes, --reduce
// requests reduced motion. --pairs pops by dragging same-colour corners.
// Set PICS=1 for screenshots or VERBOSE=1 for steps.
const {
  chromium
} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const base = process.env.ZX_URL || 'http://127.0.0.1:8770/';
const touch = process.argv.includes('--touch'),
  pairs = process.argv.includes('--pairs'),
  fast = process.argv.includes('--reduce'),
  alt = process.argv.includes('--alt');
const wanted = process.argv.slice(2).filter(x => /^\d+$/.test(x)).map(Number);
const tag = (touch ? 'phone' : 'desktop') + (fast ? '-quick' : '') + (alt ? '-alt' : '');
const verbose = !!process.env.VERBOSE,
  save = !!process.env.PICS;
const log = (...xs) => {
  if (verbose) console.log(...xs);
};
const exercises = [2, 4, 6, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 24, 25];
const plus = ([x, y], dx = 0, dy = 0) => [x + dx, y + dy];
const interp = (a, b, t) => a.map((n, k) => n + (b[k] - n) * t);
const line = (a, b, steps = 10) => Array.from({
  length: steps + 1
}, (_, i) => interp(a, b, i / steps));
const viewport = {
  width: Number(process.env.W) || (touch ? 390 : 1190),
  height: Number(process.env.H) || (touch ? 844 : 780)
};
const issues = [];

async function solve(p, cd, i) {
  const wait = ms => p.waitForTimeout(ms),
    next = p.locator('#next-button');
  const panel = p.locator('.is-active [data-lesson-id]'),
    id = await panel.getAttribute('data-lesson-id');
  const goal = panel.locator('.zx-goal-canvas');
  await goal.locator('svg').first().waitFor();
  assert.equal((await next.innerText()).trim(), 'OK');
  const click = el => touch ? el.tap() : el.click();
  const toggle = panel.locator('.zx-open-canvas');
  await click(next);
  const f = await (await panel.locator('iframe').elementHandle()).contentFrame();
  await f.waitForSelector('#nodeLayer > g', {
    state: 'attached'
  });
  assert.ok(await next.isDisabled());
  if (!wanted.length) {
    await click(toggle);
    await goal.waitFor();
    await wait(65);
    await click(toggle);
    await goal.waitFor({
      state: 'hidden'
    });
    await wait(75);
  }
  await wait(205);
  const rect = await (await f.frameElement()).boundingBox();
  const overlap = await panel.evaluate(root => {
    const q = root.closest('.slide').querySelector('p').getBoundingClientRect();
    const b = root.querySelector('.zx-open-canvas').getBoundingClientRect();
    return q.y < b.bottom && q.bottom > b.y && q.x < b.right && q.right > b.x;
  });
  assert.ok(!overlap, 'See Goal covers the question');
  const hint = f.getByRole('button', { name: 'Hint', exact: true });
  assert.equal(await hint.count(), 0, 'no hint before the learner has tried the proof');
  const allowed = await f.locator('.zx-rule').allTextContents();
  assert.ok(allowed.length);
  if ([4, 20].includes(i)) assert.ok(!allowed.includes('Leg chop'));
  if (i === 19) assert.ok(!allowed.includes('Copy'));
  const area = await f.locator('#graph-editor-viewport').boundingBox();
  const x0 = area.x - rect.x,
    x1 = x0 + area.width,
    y0 = area.y - rect.y,
    y1 = y0 + area.height;
  const point = q => plus(q, rect.x, rect.y);
  const send = (type, q) => cd.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: q ? [{
      x: point(q)[0],
      y: point(q)[1]
    }] : []
  });
  const gesture = async (pts, hold = 0) => {
    if (touch) await send('touchStart', pts[0]);else {
      await p.mouse.move(...point(pts[0]));
      await p.mouse.down();
    }
    for (const q of pts.slice(1)) if (touch) await send('touchMove', q);else await p.mouse.move(...point(q));
    if (hold) await wait(hold);
    if (touch) await send('touchEnd');else await p.mouse.up();
  };
  const tap = async (q, twice = false) => {
    if (touch) {
      await p.touchscreen.tap(...point(q));
      if (twice) {
        await wait(55);
        await p.touchscreen.tap(...point(q));
      }
    } else if (twice) await p.mouse.dblclick(...point(q), {
      delay: 45
    });else await p.mouse.click(...point(q));
  };
  const nodes = () => f.locator('#nodeLayer > g').evaluateAll(ns => Object.fromEntries(ns.map(n => {
    const m = n.getScreenCTM();
    return [Number(n.id.slice(5)), [m.e, m.f]];
  })));
  const edgeCount = () => f.locator('#edgeLayer > g').count();
  // Read the rendered wire in the board's coordinates, including all bends.
  const wire = (idx, t = .5) => f.locator('#edgeLayer > g > g:first-child path:nth-child(2)').nth(idx).evaluate((el, t) => {
    const q = el.getPointAtLength(t * el.getTotalLength()).matrixTransform(el.getScreenCTM());
    return [q.x, q.y];
  }, t);
  let at = await nodes(),
    step = 0;
  const spiderSize = await f.locator('#nodeLayer > g').last().evaluate(n => n.getBoundingClientRect().width);
  const scale = spiderSize / .9;
  const snap = async name => p.screenshot({
    path: tag + '-' + i + '-' + name + '.png',
    clip: rect
  });
  const inspect = async action => {
    at = await nodes();
    // The board can zoom out as a student expands a second square.
    const currentScale = await f.locator('#nodeLayer [data-turns] > circle:first-child').first()
      .evaluateAll(circles => circles[0]?.getBoundingClientRect().width / .9) || scale;
    const pts = Object.entries(at);
    const count = await edgeCount();
    log(i, step, action, pts.map(([id, q]) => id + '@' + q.map(Math.round).join(',')).join(' '), 'wires', count);
    if (save) await snap(step);
    for (const [n, q] of pts) {
      if (q[0] < x0 || q[0] > x1 || q[1] < y0 || q[1] > y1) issues.push([i, step, action, 'outside', n, q.map(Math.round)]);
      for (const [j, r] of pts) if (+j > +n && Math.hypot(q[0] - r[0], q[1] - r[1]) < currentScale * .645) issues.push([i, step, action, 'overlap', n, j, Math.round(Math.hypot(q[0] - r[0], q[1] - r[1]))]);
    }
    step++;
  };
  const ready = async () => {
    // During a split the new spider first occupies the old one's centre.
    // Measure the committed picture even when a busy machine skips frames.
    await f.locator('#graph-editor-viewport[aria-busy="false"]').waitFor();
    await f.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  };
  const settle = async action => {
    await ready();
    await inspect(action);
  };
  const detour = async (makeMistake, label, prompt) => {
    if (!process.argv.includes('--detours')) return;
    const good = await nodes();
    await makeMistake();
    const off = await nodes();
    assert.notDeepEqual(off,good);
    const extra = f.getByRole('button',{name:'Another hint',exact:true});
    await click(extra);
    const text = f.locator('#zx-hint-text');
    assert.match(await text.innerText(),prompt);
    const back = text.getByRole('button',{name:label});
    if (save) await snap('another-hint-'+step);
    await click(back);
    await ready();
    assert.deepEqual(await nodes(),good,'restore the exact earlier drawing');
    await click(f.getByTitle('Undo',{exact:true}));
    await ready();
    assert.deepEqual(await nodes(),off,'return via hint can be undone');
    await click(extra); await click(back);
    await settle('restore '+label);
    assert.deepEqual(at,good);
    assert.ok(await extra.isHidden());
    await click(hint);
    assert.match(await text.innerText(),prompt);
    await click(hint);
    assert.ok(await next.isDisabled());
  };
  const choose = async label => {
    const menu = f.locator('.zx-chooser');
    if (await menu.count()) {
      const button = label === 'X' || label === 'Z' ? menu.locator('button').filter({
        has: f.locator('path[fill="' + (label === 'Z' ? '#316f29' : '#e04f48') + '"]')
      }) : menu.getByText(label, {
        exact: true
      });
      await click(button);
    }
  };
  const drag = async (a, b, rule = 'fusion') => {
    assert.ok(at[a] && at[b], 'missing node on drag ' + a + ' -> ' + b);
    await gesture(line(at[a], at[b]));
    await choose(rule);
    await settle(rule + ' ' + a + ' -> ' + b);
    if (rule === 'fusion') assert.equal(at[a], undefined, 'failed fusion ' + a + ' -> ' + b);
  };
  const move = async (a, q) => {
    await gesture(line(at[a], q));
    await wait(55);
    await inspect('position ' + a);
    assert.ok(at[a]);
  };
  const remove = async a => {
    await tap(at[a], true);
    await choose('Identity');
    await settle('identity ' + a);
    assert.equal(at[a], undefined, 'failed identity ' + a);
  };
  const chop = async (a, b) => {
    const old = await edgeCount(),
      [x, y] = interp(at[a], at[b], .5);
    const dx = at[a][0] - x,
      dy = at[a][1] - y,
      len = Math.hypot(dx, dy);
    const span = Math.min(scale * .47, len * .47) + 16;
    const u = dy * span / len,
      v = dx * span / len;
    await gesture(line([x - u, y + v], [x + u, y - v]));
    await settle('leg chop ' + a + ' ' + b);
    assert.equal(await edgeCount(), old - 2, 'leg chop');
  };
  const loop = async (ids, pad = 24) => {
    const pts = ids.map(k => at[k]),
      xs = pts.map(q => q[0]),
      ys = pts.map(q => q[1]);
    const l = Math.max(x0 + 3, Math.min(...xs) - pad),
      r = Math.min(x1 - 3, Math.max(...xs) + pad);
    const t = Math.max(y0 + 3, Math.min(...ys) - pad),
      b = Math.min(y1 - 3, Math.max(...ys) + pad);
    // Start in the clearest corner. On a compact board, starting just above
    // the middle can pick up the top spider or its freshly split neighbour.
    const corners = [[l, t], [r, t], [r, b], [l, b]];
    const clearance = ([x, y]) => Math.min(...Object.values(at).map(([u, v]) => Math.hypot(u-x, v-y)));
    const first = corners.reduce((a,b) => clearance(a) >= clearance(b) ? a : b);
    corners.push(...corners.splice(0, corners.indexOf(first)), first);
    if (i === 17 || i === 21) {
      const x = (l + r) / 2,
        y = (t + b) / 2;
      const rx = Math.min(x - 4, x1 - x - 4, (Math.max(...xs) - Math.min(...xs)) * .87);
      const ry = Math.min(y - y0 - 4, y1 - y - 4, (Math.max(...ys) - Math.min(...ys)) * .8);
      await gesture(Array.from({
        length: 43
      }, (_, k) => {
        const t = k * 2 * Math.PI / 42;
        return [x + rx * Math.sin(t), y - ry * Math.cos(t)];
      }));
    } else await gesture(corners.slice(1).flatMap((q, k) => line(corners[k], q, 7)));
    await settle('loop ' + ids.join(' '));
    for (const k of ids) assert.equal(at[k], undefined, 'loop failed around ' + ids.join(' '));
  };
  const split = async (i, moving, phase = false) => {
    const q = at[i];
    await gesture([0, 17, -17, 17, -10, 0].map(d=>plus(q,alt ? d*.4 : d,alt ? d : 0)));
    await f.locator('dialog.zx-split[open]').waitFor();
    assert.deepEqual(await nodes(), at, 'shaking restores the starting position in the underlying diagram');
    await wait(fast ? 100 : 380);
    const assigned = () => f.evaluate(() => {
      const handles = Array.from(document.querySelectorAll('.zx-split-handle'));
      const b = document.querySelector('.zx-split-half:last-of-type > circle');
      const match = q => Math.hypot(q.x - b.cx.baseVal.value, q.y - b.cy.baseVal.value) < .01;
      return Array.from(document.querySelectorAll('.zx-split-wire path:nth-child(2)')).map((e, k) => [Number(handles[k].dataset.wire), match(e.getPointAtLength(0)) || match(e.getPointAtLength(e.getTotalLength()))]);
    });
    for (const [key, fresh] of await assigned()) if (fresh !== moving.includes(key)) await click(f.locator('.zx-split-handle[data-wire="' + key + '"]'));
    if (phase) await click(f.locator('.zx-split-half').last());
    await wait(fast ? 100 : 350);
    assert.deepEqual((await assigned()).filter(q => q[1]).map(q => q[0]).sort(), moving);
    await click(f.locator('.zx-split-done'));
    await settle('split ' + i);
  };
  log(i, 'viewport', x0, x1, y0, y1, 'scale', scale);
  await inspect('start');
  if (save && [2, 20, 22, 24].includes(i)) await p.screenshot({
    path: tag + '-' + i + '-page.png'
  });
  if (!wanted.length && i === 4) {
    const original = at;
    // An invalid drop must leave both dots accessible.
    await gesture(line(at[4], at[6]));
    await wait(90);
    assert.deepEqual(await nodes(), original);
    await drag(2, 3);
    if (!fast) {
      await gesture(line(at[3], at[4]));
      await wait(50);
      await click(f.getByTitle('Start again', {
        exact: true
      }));
      await wait(670);
      assert.deepEqual(await nodes(), original, 'restart during fusion');
      await inspect('restart');
      await drag(2, 3);
      await gesture(line(at[3], at[4]));
      await wait(50);
      await click(f.getByTitle('Undo', {
        exact: true
      }));
      await wait(670);
      assert.deepEqual(await nodes(), at, 'undo during fusion');
    }
    const progress = at;
    await click(p.locator('#back-button'));
    await click(next);
    await wait(270);
    assert.deepEqual(await nodes(), progress);
    assert.ok(await next.isDisabled());
    await click(f.getByTitle('Undo', {
      exact: true
    }));
    await wait(100);
    await inspect('back, return and undo');
    assert.ok(at[2]);
  }
  if (i === 20 && process.argv.includes('--pins')) {
    const undo = f.getByTitle('Undo', {exact:true});
    const paths = f.locator('#edgeLayer > g > g:first-child path:nth-child(2)');
    const coordinates = () => paths.evaluateAll(ps => ps.map(path => {
      const ctm = path.getScreenCTM();
      const nums = path.getAttribute('d').match(/-?[\d.]+(?:e[-+]?\d+)?/g).map(Number);
      const pts = [];
      for (let k=0;k<nums.length;k+=2) {
        const p = new DOMPoint(nums[k],nums[k+1]).matrixTransform(ctm);
        pts.push([p.x,p.y]);
      }
      return pts;
    }));
    const upper = (await wire(1))[1]<at[2][1] ? 1 : 2;
    const lower = 3-upper;
    await gesture(line(await wire(upper),plus(interp(at[2],at[3],.74),0,-scale*1.08)),415);
    await ready();
    await gesture(line(await wire(lower),plus(interp(at[2],at[3],.22),0,scale*1.32)),415);
    await ready();
    const before = await coordinates();
    assert.equal(before[lower].length,7);
    assert.equal(before[upper].length,7);
    if (save) await snap('pins');
    for (const [selected,colour] of [[lower,'Z'],[upper,'X']]) {
      const [x,y] = before[selected][3];
      const offset = touch ? 17 : 10;
      const q = await paths.nth(selected).evaluate((path,[x,y,d]) => {
        const map = path.getScreenCTM(), samples = [];
        for(let i=0;i<=500;i++) {
          const p = path.getPointAtLength(path.getTotalLength()*i/500).matrixTransform(map);
          if(p.x>x) samples.push([p.x,p.y,Math.abs(Math.hypot(p.x-x,p.y-y)-d)]);
        }
        return samples.sort((a,b)=>a[2]-b[2])[0].slice(0,2);
      },[x,y,offset]);
      await tap(q,true);
      await choose(colour);
      await ready();
      const pos = (await nodes())[4];
      assert.ok(pos && Math.hypot(pos[0]-x,pos[1]-y)<.1,'spider at the original pin');
      const after = await coordinates();
      assert.deepEqual(after.slice(0,-2),before.filter((_,k)=>k!==selected),'other arc unchanged');
      assert.deepEqual([...after.at(-2),...after.at(-1).slice(1)],before[selected],'exact cubic controls');
      if (save) await snap('pin-'+colour);
      await click(undo);
      await ready();
      assert.deepEqual(await coordinates(),before,'undo restores both pins');
    }
    for (let k=0;k<2;k++) { await click(undo); await ready(); }
    console.log('PASS pin replacement in both colours, both arcs and undo');
  }
  if (i === 20 && alt) {
    // The hint counts finished rules even after Undo. Repositioning dots
    // and opening the insertion menu must not bring it up prematurely.
    const undo = f.getByTitle('Undo', { exact: true });
    await gesture(line(at[2], plus(at[2], -18, 24)));
    await click(undo);
    // The pin checks above also commit two insertions, then undo them.
    for (let n = process.argv.includes('--pins') ? 3 : 1; n <= 10; n++) {
      await tap(await wire(1, .34), true);
      assert.equal(await hint.count(), 0);
      await choose('Z');
      await ready();
      assert.equal(await hint.count(), Number(n === 10), 'hint after ' + n + ' rules');
      await click(undo);
      await wait(65);
    }
    assert.deepEqual(await nodes(), at);
    assert.ok(await next.isDisabled());
    await click(hint);
    const help = f.locator('#zx-hint-text');
    assert.match(await help.innerText(), /square/i);
    if (save) await snap('hint');
    await click(hint);
    assert.ok(await help.isHidden());
  }
  // Node IDs refer to the rendered SVG. Each action below is a gesture.
  switch (i) {

    case 2:
      if (alt) {
        for (const [k, j] of [[0, 2], [0, 2], [0, 2], [0, 1], [0, 1], [1, 1], [2, 1]]) {
          const q = await f.locator('#edgeLayer > g > g:first-child path:nth-child(2)').nth(k).evaluate((el, j) => {
            const args = el.getAttribute('d').match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g).map(Number);
            const pt = new DOMPoint(args[6 * j], args[6 * j + 1]).matrixTransform(el.getScreenCTM());
            return [pt.x, pt.y];
          }, j);
          await gesture(line(q, plus(q, 17, 31), 6));
          await settle('release bend');
        }
        break;
      }
      for (const k of [0, 1, 2]) {
        const w = await wire(k, [.15, .38, .5][k]);
        await gesture([0, 14, -2, 13].map(dx => plus(w, dx, 0)));
        await settle('shake ' + k);
      }
      break;

    case 4:
      for (const [a, b] of alt ? [[7, 6], [3, 2], [4, 2], [5, 2]] : [[2, 3], [3, 4], [5, 4], [7, 6]]) await drag(a, b);
      break;

    case 6:
      await remove(3);
      await drag(2, 4);
      await remove(4);
      break;

    case 9:
      await drag(5, alt ? 4 : 6, 'Colour change');
      await drag(alt ? 4 : 6, alt ? 6 : 4);
      break;

    case 11:
      await drag(5, 6, 'Colour change');
      await drag(6, 4);
      break;

    case 13:
      await drag(alt ? 3 : 4, alt ? 4 : 3);
      await chop(2, alt ? 4 : 3);
      break;

    case 15:
      await drag(4, 5, 'Copy');
      await drag(10, 6);
      await drag(11, 7);
      await drag(6, 8, 'Copy');
      await drag(7, 9, 'Copy');
      break;

    case 17:
      {
        const z = alt ? 4 : 6,
          x = alt ? 7 : 9;
        if (pairs) await drag(alt ? 9 : 8, alt ? 5 : 4, 'Square popping');
        else await loop(alt ? [5, 6, 8, 9] : [4, 5, 7, 8], 30);
        await drag(10, z);
        await drag(11, x);
        await chop(z, x);
        await remove(z);
        await remove(x);
        break;
      }

    case 19:
      await drag(3, 4, 'Square popping');
      await detour(()=>drag(6,8,'Square popping'), 'Back to the square', /Fuse them/);
      await drag(7, 2);
      await drag(5, 8);
      await remove(2);
      await drag(9, 8);
      await chop(6, 8);
      break;

    case 20:
      {
        await tap(await wire(alt ? 1 : 2, .34), true);
        await choose('Z');
        await settle('insert Z');
        // Follow the actual second half of the arch after insertion.
        await tap(await wire((await edgeCount())-1, .5), true);
        await choose('X');
        await settle('insert X');
        await detour(()=>remove(5), 'Back to the square', /both wires/);
        await split(4, []);
        await split(5, []);
        await loop([2, 3, 4, 5], Math.max(15, .45 * scale));
        await detour(()=>drag(8,9,'Square popping'), 'Back to just after the pop', /copy rule/);
        await drag(6, 9, 'Copy');
        await drag(11, 8);
        await drag(7, 8, 'Copy');
        break;
      }

    case 21:
      if (pairs) await drag(alt ? 9 : 5, alt ? 7 : 6, 'Square popping');
      else await loop([5, 6, 7, 8, 9]);
      break;

    case 22:
      await drag(10, 6);
      await drag(13, 9);
      await drag(7, 8, 'Square popping');
      await drag(11, 17);
      await drag(15, 6);
      await drag(9, 16);
      await chop(6, 17);
      await remove(17);
      await drag(14, 12);
      await chop(12, 16);
      await remove(12);
      break;

    case 23:
      await drag(5, 9);
      await drag(7, 11);
      await chop(9, 11);
      await remove(11);
      await remove(9);
      await drag(13, 8);
      break;

    case 24:
      {
        await drag(5, 4);
        await split(8, [], true);
        await split(4, [7, 8]);
        const x = (at[6][0] + at[7][0]) / 2,
          y = at[6][1],
          d = (y - at[0][1]) / 3;
        await move(9, [x, Math.min(y1 - 18, y + 1.4 * d)]);
        await move(8, [x, y]);
        await move(10, [x, at[0][1] + d]);
        if (pairs) await drag(6, 7, 'Square popping');
        else await loop([6, 7, 8, 10], Math.min(24, d * .65));
        break;
      }

    case 25:
      if (pairs) await drag(5, 9, 'Square popping');
      else await loop([5, 7, 9, 11]);
      await drag(14, 8);
      await drag(13, 8);
      if (pairs) await drag(4, 8, 'Square popping');
      else await loop([4, 6, 8, 15]);
      await drag(10, 16);
      await drag(12, 17);
      await chop(16, 17);
      await remove(16);
      await remove(17);
      break;
  }
  if (i === 25) {
    for (const k of [0, 1]) {
      const ends = await Promise.all([0, .25, .5, .75, 1].map(t => wire(k, t)));
      assert.ok(ends.every(q => Math.abs(q[1] - ends[0][1]) < .1), 'last wires are straight');
    }
  }
  await p.locator('#next-button:enabled').waitFor({
    timeout: 1700
  });
  assert.equal((await next.innerText()).trim(), i === 25 ? 'Done!' : 'Next');
  assert.ok(await panel.evaluate(el => el.classList.contains('is-resolved')));
  assert.ok(await hint.isHidden(), 'no hint once solved');
  console.log('PASS', i, id, step - 1, 'moves');
}

async function main() {
  const b = await chromium.launch({
    channel: 'chrome',
    headless: true
  });
  const p = await b.newPage({
    viewport,
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: fast ? 'reduce' : 'no-preference'
  });
  const cd = await p.context().newCDPSession(p);
  p.setDefaultTimeout(4000);
  // A cold connection to a hosted build may take several seconds. Give
  // navigation its own budget without relaxing any gesture checks.
  p.setDefaultNavigationTimeout(30000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('response', r => {
    if (r.status() >= 400 && !r.url().includes('favicon')) errors.push(r.url());
  });
  const click = el => touch ? el.tap() : el.click();
  try {
    await p.goto(base + 'slides.html');
    const next = p.locator('#next-button');
    const slides = p.locator('.slide:not(.finish-slide)');
    assert.equal(await slides.count(), 26);
    for (const i of wanted.length ? wanted : Array.from({
      length: 26
    }, (_, i) => i)) {
      try {
        if (wanted.length) {
          await p.evaluate(i => localStorage.setItem('zx-online:max-unlocked-slide', i), i);
          await p.goto(base + 'slides.html?check=' + i + '#slide-' + i);
        }
        await p.locator('.slide.is-active').waitFor();
        assert.ok(await slides.nth(i).evaluate(el => el.classList.contains('is-active')));
        if (exercises.includes(i)) await solve(p, cd, i);else {
          const art = slides.nth(i).locator('.lesson-art');
          if (await art.count()) await art.first().locator('svg').first().waitFor();
          await p.waitForTimeout(120);
        }
        if (!wanted.length && (i === 19 || i === 20)) {
          const href = await p.locator('.deck-controls a').getAttribute('href');
          assert.equal(href, i === 19 ? 'index.html' : 'index.html#congrats');
        }
        await click(next);
        if (i === 20) {
          const party = p.locator('.finish-slide.is-active #congrats.is-earned');
          const more = p.getByRole('button', { name: 'Do more exercises?', exact: true });
          await party.locator('svg').waitFor();
          assert.ok(await next.isHidden());
          assert.equal(new URL(p.url()).hash, '#congrats');
          const bounds = await party.boundingBox(), button = await more.boundingBox();
          assert.ok(bounds.y >= 0 && button.y >= bounds.y + bounds.height - 1);
          assert.ok(button.y + button.height <= viewport.height);
          assert.ok(Math.abs(bounds.x + bounds.width/2 - button.x - button.width/2) < 1);
          const spring = party.locator('.spring');
          const before = await spring.getAttribute('d');
          await p.waitForTimeout(325);
          assert.equal(before !== await spring.getAttribute('d'), !fast);
          if (save) await p.screenshot({path:tag+'-finish-slide.png'});
          await click(p.locator('#back-button'));
          assert.ok(await slides.nth(20).locator('.is-resolved').isVisible());
          await click(next);
          await click(more);
          await slides.nth(21).locator('[data-lesson-id="PQS_BIALGEBRA_23"]').waitFor();
          assert.equal(new URL(p.url()).hash, '#slide-21');
          console.log('PASS final proof, celebration slide, Back and Do more exercises?');
        }
      } catch (e) {
        console.log('FAIL', i, e.stack.slice(0, 520));
        process.exitCode = 1;
        await p.screenshot({
          path: tag + '-' + i + '-error.png'
        });
        if (!wanted.length) break;
      }
    }
    if (!wanted.length && !process.exitCode) {
      await p.waitForURL('**/index.html#congrats');
      const finish = p.locator('#congrats');
      await p.locator('#congrats.is-earned svg').waitFor();
      await finish.scrollIntoViewIfNeeded();
      assert.equal(await finish.locator('.legs').count(),2);
      for (const path of await finish.locator('.legs').all()) {
        assert.equal((await path.getAttribute('d')).split('M ').length-1,8);
      }
      const top = finish.locator('.box .top-wire');
      const stem = () => top.evaluate(path => {
        const box = path.parentElement.querySelector('rect').getBoundingClientRect();
        const tip = path.getBoundingClientRect();
        return {tip:tip.y, length:(box.y-tip.y)/box.height};
      });
      const start = await stem();
      const spring = () => finish.locator('.spring').getAttribute('d');
      const before = await spring();
      await p.waitForTimeout(325);
      assert.equal(before !== await spring(), !fast, 'movement respects reduced motion');
      const end = await stem();
      assert.ok(Math.abs(end.length-20/34)<.001);
      assert.ok(Math.abs(end.length-start.length)<.001, 'the short top wire travels with the box');
      if (save) await finish.screenshot({path:tag+'-congrats.png'});
      await click(p.locator('[data-progress-action=start-over]'));
      assert.equal(await p.locator('#congrats.is-earned').count(),0);
      await click(p.locator('[data-progress-action=unlock-all]'));
      assert.equal(await p.locator('#congrats.is-earned').count(),0);
      console.log('PASS earned celebration, Start over and Unlock all');
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(issues, [], 'layout concerns ' + JSON.stringify(issues));
  } finally {
    await b.close();
  }
}
main().catch(e => {
  console.error(e);
  process.exitCode = 1;
});

const test = require('node:test'), assert = require('node:assert/strict');
const X = require('./fake.js');
let srv, br; test.before(async () => { srv = await X.serve(); br = await X.browser(); }); test.after(async () => { await br.close(); srv.close(); });
test('one phone passed around: whole game, reload, rematch, end', { timeout: 58000 }, async () => {
  const w = X.world(), p = await w.person(br, srv.url, {}, { nodb: true });
  await p.click('#new'); await p.locator('#mode-one').check({ force: true }); await p.click('#make'); await p.waitForSelector('text=at least two names');
  await p.fill('#p0', 'Ann'); await p.fill('#p1', 'Ben'); await p.click('#add'); await p.fill('#p2', 'Cy'); await p.locator('#target-5000').check({ force: true }); assert.equal(await p.inputValue('#p2'), 'Cy'); await p.click('#make'); await p.waitForSelector('#roll');
  let n = 0; while (!(await p.locator('#again').count())) { assert.ok(++n < 700);
    if (await p.locator('#best').count()) { await p.click('#best'); if (!(await p.locator('#bank').isDisabled())) await p.click('#bank'); else await p.click('#roll'); } else await p.click('#roll');
    await p.waitForFunction(() => !document.querySelector('.shake'), null, { polling: 20 });
    if (n === 5) { const was = await p.locator('main').innerText(); await p.reload(); await p.waitForSelector('#roll'); const strip = (s) => s.replace(/\n(Ann|Ben|Cy) (banked|lost)[^\n]*/g, ''); assert.equal(strip(await p.locator('.scores').innerText()), strip(was.slice(was.indexOf('Ann'), was.indexOf('Ann') + (await p.locator('.scores').innerText()).length))); } }
  assert.match(await p.locator('h1').innerText(), /won!/); await p.click('#again'); await p.waitForSelector('#roll'); await p.click('#back'); await p.click('#resume'); await p.click('#fold-more'); await p.click('#end'); await p.click('#end'); await p.waitForSelector('#new'); assert.equal(await p.locator('#resume').count(), 0);
  assert.deepEqual(p.errors, []);
});
test('fits every screen size with nothing cut off or covered, and big enough to tap', { timeout: 58000 }, async () => {
  for (const [width, height] of [[320, 568], [375, 667], [390, 700], [430, 850], [720, 900], [1280, 800]]) {
    const w = X.world(), p = await w.person(br, srv.url, { id: 'a' }, { width, height });
    const check = async (where) => { const r = await p.evaluate(() => { const W = innerWidth, bad = []; if (document.documentElement.scrollWidth > W) bad.push('page is ' + document.documentElement.scrollWidth);
      for (const e of document.querySelectorAll('main button,main input[type=text],main li,main p,main h1,main h2,main b')) { const b = e.getBoundingClientRect(); if (!b.width) continue; if (b.left < -1 || b.right > W + 1) bad.push(e.id + e.className + ' sticks out'); if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline' && !e.closest('.scores')) bad.push((e.id || e.className || e.tagName) + ' text is cut'); if (e.tagName === 'BUTTON' && b.height < 43) bad.push(e.id + ' only ' + b.height); }
      return bad; }); assert.deepEqual(r, [], `${width} ${where}`); };
    await check('home'); await p.click('#new'); await check('new'); await p.fill('#name', 'Wwwwwwwwwwwwwwww'); await p.click('#make'); await p.waitForSelector('#start'); await check('lobby');
    const id = [...w.docs.keys()][0], F = require('../page/engine.js'); let g = w.docs.get(id); for (let i = 0; i < 7; i++) g = F.join(g, 'x' + i, 'Mmmmmmmmmmmmmmm' + i, 1); g = F.start(g, 'a', 1, 0); g.players.forEach((q) => { q.score = 8850; }); g = F.roll(g, 'a', [], 1, (() => { const q = [1, 1, 5, 3, 4]; return () => q.shift(); })()); await w.op({}, 'set', id, g);
    await p.waitForSelector('#best'); await p.click('#best'); await check('eight players');
    // two players: dice and both buttons are all on the first screen
    let h = F.start(F.join(F.create({ id: 'a', name: 'Ann', now: 1 }), 'b', 'Ben', 1), 'a', 1, 0); h = F.roll(h, 'a', [], 1, (() => { const q = [1, 1, 5, 3, 4]; return () => q.shift(); })()); await w.op({}, 'set', 'games/bcdfgh', h); await p.click('#back'); await p.click('#g-bcdfgh'); await p.waitForSelector('#best'); await p.click('#d0');
    const lay = await p.evaluate(() => { const at = (id) => { const e = document.getElementById(id), b = e.getBoundingClientRect(), t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return [id, Math.round(b.top), Math.round(b.bottom), e.contains(t)]; }; return ['d0', 'd3', 'd4', 'roll', 'bank'].map(at); });
    for (const [n, top, bottom, hit] of lay) assert.ok(top >= 0 && bottom <= height && hit, `${width}x${height} ${JSON.stringify(lay)}`);
    await check('two players'); assert.deepEqual(p.errors, []); await p.context().close();
  }
});

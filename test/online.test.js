const test = require('node:test'), assert = require('node:assert/strict');
const X = require('./fake.js'), F = require('../page/engine.js');
let srv, br; test.before(async () => { srv = await X.serve(); br = await X.browser(); }); test.after(async () => { await br.close(); srv.close(); });
const T = { timeout: 58000 };
const msg = (p) => p.locator('#msg').innerText();
const setup = async (n, opt = {}) => { const w = X.world(), ps = [], names = ['Ann', 'Ben', 'Cy', 'Di'];
  for (let i = 0; i < n; i++) ps.push(await w.person(br, srv.url, { id: 'u_' + names[i] }));
  await ps[0].click('#new'); await ps[0].fill('#name', 'Ann'); if (opt.short) await ps[0].locator('#target-5000').check({ force: true }); await ps[0].click('#make'); await ps[0].waitForSelector('#start');
  const id = [...w.docs.keys()][0].split('/')[1];
  for (let i = 1; i < n; i++) { await ps[i].click('#g-' + id); await ps[i].fill('#name', names[i]); await ps[i].click('#join'); await ps[i].waitForSelector('#leave'); }
  await ps[0].waitForFunction((n) => document.querySelector('#start').textContent.includes(n + ' players'), n);
  await ps[0].evaluate(() => { Math.random = () => 0; }); await ps[0].click('#start'); await ps[0].waitForSelector('#roll');
  return { w, ps, id, game: () => w.docs.get('games/' + id) }; };
const clean = (ps) => ps.forEach((p) => assert.deepEqual(p.errors, []));

test('three people play a whole game to the end, everyone sees the same scores', { timeout: 260000 }, async () => {
  const { w, ps, game } = await setup(3, { short: true }); w.lag = [0, 4];
  const ids = ['u_Ann', 'u_Ben', 'u_Cy']; let turns = 0;
  const t0 = Date.now();
  // Banking makes the next player wait for the lease (3 s), so shorten it here: the lease itself is tested below.
  const op = w.op; w.op = (who, o, p, a) => op(who, o, p, o === 'acquire' ? { ...a, ttlMs: 1 } : a);
  while (game().status === 'playing' && Date.now() - t0 < 230000) {
    const g = game(), i = ids.indexOf(F.current(g).id), p = ps[i], rev = g.rev;
    await p.waitForFunction(() => { document.querySelector('#film-end')?.click(); return document.querySelector('#roll'); });
    if (g.turn.dice) { await p.click('#best'); const bank = p.locator('#bank'); if (!(await bank.isDisabled()) && (+(await bank.innerText()).replace(/\D/g, '') >= 350 || g.final)) { await bank.click(); turns++; } else await p.click('#roll'); }
    else await p.click('#roll');
    const until = Date.now() + 5000; while (game().rev === rev) { assert.ok(Date.now() < until, 'move did not save'); await new Promise((r) => setTimeout(r, 3)); }
    await p.waitForFunction((r) => !document.querySelector('.shake') && (document.querySelector('#again') || document.querySelector('#roll:not(:disabled)') || document.querySelector('#copy-nudge') || document.querySelector('#bank')), rev);
  }
  assert.equal(game().status, 'over'); assert.ok(turns > 3);
  const boards = []; for (const p of ps) { await p.waitForSelector('#again'); boards.push(await p.locator('.scores .pts').allInnerTexts()); }
  assert.deepEqual(boards[0], boards[1]); assert.deepEqual(boards[1], boards[2]);
  assert.deepEqual(boards[0].map((s) => +s.replace(',', '')), game().players.map((p) => p.score));
  // two people press Play again at once: one new game, both land in it
  w.op = op; // real leases again
  await Promise.all([ps[0].click('#again'), ps[1].click('#again')]);
  await Promise.all([ps[0], ps[1]].map((p) => p.waitForFunction(() => document.querySelector('.tray') && !document.querySelector('#again'), null, { timeout: 9000 })));
  assert.equal(await ps[0].evaluate(() => location.hash), await ps[1].evaluate(() => location.hash));
  assert.ok(w.docs.size <= 3);
  clean(ps);
});

test('a reload mid turn keeps the same dice, points and player', T, async () => {
  const { ps, game } = await setup(2); const [a, b] = ps;
  await X.rig(a, '11234645'); await a.click('#roll'); await a.waitForSelector('#bank');
  const dice = () => a.locator('#dice button').evaluateAll((e) => e.map((x) => x.getAttribute('aria-label')));
  await a.click('#d0'); await a.click('#d1'); await a.click('#roll'); await a.waitForFunction(() => document.querySelector('#d0.kept'));
  const before = await dice(), saved = JSON.stringify(game());
  await a.reload(); await a.waitForSelector('#bank'); assert.deepEqual(await dice(), before); assert.equal(await a.locator('#turnpts').innerText(), '200');
  await a.goto('about:blank'); await a.goto(srv.url); await a.click('#g-' + (await b.evaluate(() => location.hash.slice(6)))); await a.waitForSelector('#bank');
  assert.deepEqual(await dice(), before); assert.equal(JSON.stringify(game()), saved);
  // the other player sees the same dice and cannot touch them
  assert.equal(await b.locator('#roll').count(), 0); assert.equal(await b.locator('#dice button:not(:disabled)').count(), 0);
  assert.match(await b.locator('.tray').innerHTML(), /kept/); clean(ps);
});

test('the same player on two phones: one roll counts, the other screen catches up', T, async () => {
  const { w, ps, game, id } = await setup(2); const [a] = ps; w.lag = [60, 120];
  const a2 = await w.person(br, srv.url, { id: 'u_Ann' }, { hash: 'game-' + id }); await a2.waitForSelector('#roll');
  const rev = game().rev; await Promise.all([a.click('#roll'), a2.click('#roll')]);
  await new Promise((r) => setTimeout(r, 5500));
  assert.equal(game().rev, rev + 1, 'only one roll was saved');
  const d = (p) => p.locator('#dice button').evaluateAll((e) => e.map((x) => x.getAttribute('aria-label')));
  assert.deepEqual(await d(a), await d(a2)); assert.match((await msg(a)) + (await msg(a2)), /moved on/); clean([a, a2]);
});

test('a double tap rolls once, and a move that fails to save changes nothing', T, async () => {
  const { w, ps, game } = await setup(2); const [a] = ps; w.lag = [50, 80]; let rev = game().rev;
  await X.rig(a, '11234'); await a.evaluate(() => { const r = document.getElementById('roll'); r.click(); document.getElementById('roll').click(); r.click(); });
  await a.waitForSelector('#bank'); assert.equal(game().rev, rev + 1); rev++;
  w.fail = (who, op) => op === 'set'; await a.click('#d0'); await a.click('#roll'); await a.waitForFunction(() => /did not save/.test(document.querySelector('#msg').textContent));
  assert.equal(game().rev, rev); assert.equal(await a.locator('#d0.on').count(), 1, 'the pick is still there'); w.fail = null;
  await a.click('#roll'); await a.waitForFunction(() => !document.querySelector('.shake')); assert.equal(game().rev, rev + 1); clean(ps);
});

test('two people joining in the same moment both get a seat; leaving hands the game on', T, async () => {
  const w = X.world(); w.lag = [20, 60]; const a = await w.person(br, srv.url, { id: 'a' }); await a.click('#new'); await a.fill('#name', 'Ann'); await a.click('#make'); await a.waitForSelector('#start');
  const id = [...w.docs.keys()][0].split('/')[1], g = () => w.docs.get('games/' + id);
  const b = await w.person(br, srv.url, { id: 'b' }, { hash: 'game-' + id }), c = await w.person(br, srv.url, { id: 'c' }, { hash: 'game-' + id });
  await b.fill('#name', 'Sam'); await c.fill('#name', 'Sam');
  await Promise.all([b.click('#join'), c.click('#join')]); await b.waitForSelector('#leave', { timeout: 12000 }); await c.waitForSelector('#leave', { timeout: 12000 });
  assert.deepEqual(g().players.map((p) => p.name).sort(), ['Ann', 'Sam', 'Sam 2']);
  assert.equal(await b.locator('#start').count(), 0, 'only the host can start');
  await c.click('#leave'); await c.click('#leave'); await c.waitForSelector('#new', { timeout: 12000 }); assert.equal(g().players.length, 2);
  await a.click('#leave'); await a.click('#leave'); await b.waitForSelector('#start', { timeout: 12000 }); assert.equal(g().host, 'b');
  await b.click('#leave'); await b.click('#leave'); await b.waitForSelector('#new', { timeout: 12000 }); assert.equal(w.docs.size, 0); clean([a, b, c]);
});

test('leaving mid game, farkle, hot dice, opening rule and the last round on screen', T, async () => {
  const { w, ps, id, game } = await setup(3); const [a, b, c] = ps;
  await X.rig(a, '12345' + '12346'); await a.click('#roll'); await a.waitForSelector('#best'); await a.click('#best'); assert.equal(await a.locator('#roll').innerText(), '…and rolling!');
  await a.click('#roll'); await a.waitForFunction(() => /Hot dice/.test(document.querySelector('#stamp')?.textContent)); await a.click('#d0'); assert.equal(await a.locator('#bank').innerText(), 'Bank 850');
  await a.click('#bank'); await b.waitForSelector('#roll'); assert.match(await b.locator('#stamp').innerText(), /Ann banked 850/);
  await X.rig(b, '11634' + '234'); await b.click('#roll'); await b.waitForSelector('#best', { timeout: 9000 });
  assert.match(await b.locator('#d2').getAttribute('aria-label'), /does not score/); await b.click('#d0'); assert.match(await msg(b), /need 750/); assert.equal(await b.locator('#bank').isDisabled(), true);
  await b.click('#d1'); await b.click('#roll'); await b.waitForFunction(() => /Farkle! You lost 200/.test(document.querySelector('#stamp')?.textContent)); await c.waitForSelector('#roll'); assert.match(await c.locator('#stamp').innerText(), /Farkle! Ben lost 200/);
  await c.click('#fold-more'); await c.click('#leave'); await c.click('#leave'); await a.waitForSelector('#roll', { timeout: 12000 }); assert.match(await a.locator('.scores .left').innerText(), /Cy/);
  assert.equal(await c.locator('#roll').count(), 0);
  // move to the end of the game
  const g = JSON.parse(JSON.stringify(game())); g.players[0].score = 9000; g.players[1].score = 9500; g.rev++; await w.op({}, 'set', 'games/' + id, g);
  await a.waitForFunction(() => /9,000/.test(document.querySelector('.scores').textContent));
  await X.rig(a, '22233'); await a.click('#roll'); await a.waitForSelector('#best', { timeout: 9000 }); await a.click('#best'); await a.click('#bank');
  await b.waitForSelector('.notice'); assert.match(await b.locator('.notice').innerText(), /501 or more/); assert.match(await b.locator('.scores').innerText(), /To beat/);
  await X.rig(b, '22346'); await b.click('#roll'); await b.waitForSelector('#again', { timeout: 9000 }); assert.match(await b.locator('h1').innerText(), /Ann won!/); await a.waitForSelector('#again'); assert.match(await a.locator('h1').innerText(), /You won!/); clean(ps);
});

test('who can only look, who is signed out, and odd rows in the data', T, async () => {
  const { w, ps, id } = await setup(2);
  const v = await w.person(br, srv.url, { id: 'v', level: 'view' }, { hash: 'game-' + id }); await v.waitForSelector('.tray'); assert.equal(await v.locator('#roll,#bank,#join').count(), 0);
  await v.click('#back'); await v.waitForSelector('text=You can watch games here'); await v.click('#new'); assert.equal(await v.locator('#make').isDisabled(), true);
  const u = await w.person(br, srv.url, { id: 'u', level: 'view', shown: 'unknown' }); await u.click('#new'); await u.fill('#name', 'U'); await u.click('#make'); await u.waitForSelector('text=watch this game but not play');
  const out = await w.person(br, srv.url, {}, { nodb: true, hash: 'game-' + id }); await out.waitForSelector('text=sign in to Claude'); await out.click('#back'); await out.waitForSelector('text=pass one phone around'); 
  const bad = JSON.parse(JSON.stringify(w.docs.get('games/' + id))); bad.players[0].name = '<img src=x onerror="window.__x=1">'; w.docs.set('games/evil', bad); w.docs.set('games/junk', { v: 1, updated: 5 }); w.docs.set('games/junk2', { ...bad, turn: { p: 0, pts: 0, dice: ['<b>', 1, 1, 1, 1], kept: [0,0,0,0,0] } });
  const n = await w.person(br, srv.url, { id: 'n' }); await n.waitForSelector('#g-evil'); assert.equal(await n.locator('#g-junk,#g-junk2').count(), 0); assert.equal(await n.evaluate(() => window.__x), undefined);
  // a guest with no id is remembered by their browser
  const q = await w.person(br, srv.url, { id: null }); await q.click('#new'); await q.fill('#name', 'Guest'); await q.click('#make'); await q.waitForSelector('#start'); await q.reload(); await q.waitForSelector('#start'); clean([v, u, out, n, q, ...ps]);
});

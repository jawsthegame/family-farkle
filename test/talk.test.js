// The trash talk, and the party when someone gets on the board.
const test = require('node:test'), assert = require('node:assert/strict');
const { site, phone } = require('./site.js'), X = require('./fake.js');
let br; test.before(async () => { br = await X.browser(); }); test.after(() => br.close());
const T = { timeout: 58000 };
const table = async (s, opt = {}) => { const a = await phone(br, s.url, '', opt); await a.click('#new'); await a.fill('#name', 'Ann'); await a.click('#make'); await a.waitForSelector('#start');
  const b = await phone(br, a.url(), '', opt); await b.fill('#name', 'Ben'); await b.click('#join'); await b.waitForSelector('#leave'); await a.waitForSelector('#start:not(:disabled)'); const id = a.url().split('game-')[1]; return { a, b, id, g: () => JSON.parse(s.games.get(id)) }; };
const said = (p) => p.locator('#said li:not(.none)').evaluateAll((e) => e.map((x) => x.querySelector('b').textContent + ': ' + x.querySelector('p').textContent));
const has = (p, n) => p.waitForFunction((n) => document.querySelectorAll('#said li:not(.none)').length === n, n, { timeout: 9000 });
const saying = async (p, t) => { await p.fill('#say', t); await p.press('#say', 'Enter'); await p.waitForFunction(() => !document.querySelector('#say').value); };

test('talking reaches the other phone, in the lobby, the game and the next game, and never spoils a roll', T, async () => {
  const s = await site(), { a, b, id, g } = await table(s);
  await saying(a, '  You   are going down <b>Ben</b> '); await has(b, 1); assert.deepEqual(await said(b), ['Ann: You are going down <b>Ben</b>']); assert.deepEqual(await said(a), ['You: You are going down <b>Ben</b>']);
  await a.click('#start'); await a.waitForSelector('#roll'); await b.waitForSelector('text=Waiting for Ann');
  // Ann has dice picked when Ben talks: the picks stay, and the roll still counts though Ann's page has not heard Ben yet
  s.dice = [1, 1, 3, 4, 6]; await a.click('#roll'); await a.waitForSelector('#best'); await a.click('#d0'); const rev = g().rev;
  await saying(b, 'Dice of doom'); assert.equal(g().rev, rev); s.dice = [1, 5, 2, 2]; await a.click('#roll'); await a.waitForSelector('.die.kept'); assert.equal(g().rev, rev + 1); await a.click('#d1'); await has(a, 2); assert.equal(await a.locator('.die.on').count(), 1);
  // Ben is typing when Ann rolls: the letters and the cursor stay
  await b.focus('#say'); await b.keyboard.type('half a thou'); await b.evaluate(() => { window.__box = document.getElementById('say'); window.__blur = 0; window.__box.addEventListener('blur', () => window.__blur++); });
  s.dice = [2, 2, 3]; await a.click('#roll'); await b.waitForFunction(() => /Farkle!/.test(document.querySelector('#stamp')?.textContent), null, { timeout: 9000 }); await b.keyboard.type('ght'); assert.equal(await b.inputValue('#say'), 'half a thought'); assert.deepEqual(await b.evaluate(() => [window.__blur, window.__box === document.activeElement]), [0, true]);
  // The home screen says there is something to read, and reading it clears that
  await a.click('#back'); await saying(b, 'Where did you go?'); await a.waitForFunction((id) => /1 new in the trash talk/.test(document.getElementById('g-' + id)?.textContent), id, { timeout: 9000 }); await a.click('#g-' + id); await has(a, 3); await a.click('#back'); await a.waitForSelector('#g-' + id); assert.doesNotMatch(await a.locator('#g-' + id).innerText(), /new in the/);
  const listed = await a.evaluate(async () => (await (await fetch('/api/games')).json()).games[0].g); assert.equal(listed.chat, undefined); assert.equal(listed.talk, 3);
  // It carries on in the next game
  const o = g(); o.status = 'over'; o.turn = null; o.winner = o.players[0].id; o.rev++; s.db.put(id, o); await a.click('#g-' + id); await a.click('#again'); await a.waitForSelector('.tray:has(.blank)'); await has(a, 3); assert.deepEqual((await said(a)).at(-1), 'Ben: Where did you go?');
  for (const p of [a, b]) assert.deepEqual(p.errors, []); s.close(); });

test('only players can talk, nobody can flood it, and a message that fails stays in the box', T, async () => {
  const s = await site(), { a, b, id, g } = await table(s); await a.click('#start'); await a.waitForSelector('#roll');
  const post = (p, body) => p.evaluate(async ([id, body]) => { const r = await fetch('/api/games/' + id, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return (await r.json()).code || 'ok'; }, [id, body]);
  const c = await phone(br, a.url()); await c.waitForSelector('.tray'); assert.equal(await c.locator('#talk').count(), 0); assert.equal(await post(c, { do: 'say', text: 'hi' }), 'gone');
  await saying(b, 'Hello'); await c.waitForSelector('#said li', { timeout: 9000 }); assert.equal(await c.locator('#say').isVisible(), false);
  assert.equal(await post(b, { do: 'say', text: ' \u200b ' }), 'empty'); assert.equal(await post(b, { do: 'say', text: { x: 1 } }), 'ok'); assert.equal(await post(b, { do: 'say', text: 'Again' }), 'ok'); assert.equal(await post(b, { do: 'say', text: 'Again' }), 'ok'); assert.equal(g().chat.length, 3, 'the same words sent twice count once');
  for (const t of ['4', '5']) await post(b, { do: 'say', text: t }); assert.equal(await post(b, { do: 'say', text: '6' }), 'slow'); assert.equal(await post(a, { do: 'say', text: 'x'.repeat(500) }), 'ok'); assert.equal(g().chat.at(-1).text.length, 200);
  await a.route('**/api/games/' + id, (r) => r.abort()); await a.fill('#say', 'Lost words'); await a.click('#send'); await a.waitForSelector('#say-bad:not([hidden])'); assert.equal(await a.inputValue('#say'), 'Lost words'); await a.unroute('**/api/games/' + id); await a.click('#send'); await a.waitForFunction(() => !document.querySelector('#say').value); assert.equal(await a.locator('#say-bad').isVisible(), false);
  for (let i = 0; i < 120; i++) { s.skew += 3000; s.core.act(g().players[0].id, id, { do: 'say', text: 'n' + i }); } assert.equal(g().chat.length, 100); await a.waitForFunction(() => { const l = document.getElementById('said'); return /n119/.test(l.textContent) && l.scrollHeight - l.scrollTop - l.clientHeight < 5; }, null, { timeout: 9000 });
  for (const p of [a, b, c]) assert.deepEqual(p.errors, []); s.close(); });

test("someone's first points get a party on every phone, once, even on one that was away", T, async () => {
  const s = await site(), { a, b, id } = await table(s, { reducedMotion: 'no-preference' }); await a.click('#start'); await a.waitForSelector('#roll'); await b.waitForSelector('.tray'); const party = (p) => p.locator('#party'); const link = b.url();
  await b.goto('about:blank');
  s.dice = [1, 1, 1, 1, 6]; await a.click('#roll'); await a.click('#best'); await a.click('#bank'); await a.waitForSelector('#party:not([hidden])'); assert.match(await party(a).textContent(), /You.*are on the board!.*2,000 points/); assert.equal(await party(a).locator('canvas').count(), 1);
  await a.waitForFunction(() => { const c = document.querySelector('#party canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n > 500; }, null, { timeout: 4000 });
  await b.goto(link); await b.waitForSelector('#party:not([hidden])'); assert.match(await party(b).textContent(), /Ann.*is on the board!/);
  // It covers the screen but not the buttons
  s.dice = [2, 2, 2, 2, 2]; await b.click('#roll', { timeout: 2500 }); await b.waitForSelector('#party[hidden]', { state: 'attached', timeout: 7000 }); await b.click('#best'); await b.click('#bank'); await b.waitForSelector('#party:not([hidden])');
  await a.waitForFunction(() => /Ben.*is on the board!/.test(document.getElementById('party').textContent), null, { timeout: 9000 }); await a.waitForSelector('#party[hidden]', { state: 'attached', timeout: 7000 });
  await a.reload(); await a.waitForSelector('#roll'); s.dice = [1, 1, 1, 3, 4]; await a.click('#roll'); await a.click('#best'); await a.click('#bank'); await a.waitForSelector('text=You banked 1,000'); await b.waitForSelector('#roll', { timeout: 9000 }); assert.equal(await party(a).isVisible(), false); assert.equal(await party(b).isVisible(), false);
  for (const p of [a, b]) assert.deepEqual(p.errors, []); s.close(); });

test('a reaction plays on the other phones with the name of who sent it, also after being away', T, async () => {
  const s = await site(), { a, b, id, g } = await table(s, { reducedMotion: 'no-preference' }); await a.click('#start'); await a.waitForSelector('#roll'); const rev = g().rev, link = b.url(), fx = (p) => p.locator('.fx');
  await a.click('#fx-1'); await a.waitForSelector('.fx.rise'); await b.waitForSelector('.fx.rise', { timeout: 9000 }); assert.equal(await fx(b).locator('b').innerText(), 'Ann'); assert.equal(await fx(b).locator('i').count(), 7); assert.equal(g().rev, rev);
  assert.ok(await b.locator('.fx i').first().evaluate((e) => new Promise((k) => { const was = e.getBoundingClientRect().top; setTimeout(() => k(Math.abs(e.getBoundingClientRect().top - was) > 20), 300); })), 'it moves');
  await b.waitForFunction(() => !document.querySelector('.fx'), null, { timeout: 5000 }); await b.waitForTimeout(3000); assert.equal(await fx(b).count(), 0, 'and plays once'); assert.equal(await fx(a).count(), 0);
  await b.goto('about:blank'); await a.click('#fx-3'); await a.waitForFunction(() => /🔥🐔/.test(document.getElementById('said').textContent)); await b.goto(link); await b.waitForSelector('.fx.run', { timeout: 9000 }); await b.click('#fx-0'); await a.waitForSelector('.fx.shake b:has-text("Ben")', { timeout: 9000 }); await b.reload(); await b.waitForSelector('#said li'); await b.waitForTimeout(1500); assert.equal(await fx(b).count(), 0);
  const post = (body) => a.evaluate(async ([id, body]) => (await (await fetch('/api/games/' + id, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()).code || 'ok', [id, body]);
  for (const bad of ['x', 'toString', '__proto__', ['🔥'], null]) assert.equal(await post({ do: 'react', fx: bad }), 'move'); s.skew = 20000; for (let i = 0; i < 8; i++) assert.equal(await post({ do: 'react', fx: '🔥' }), 'ok'); assert.equal(await post({ do: 'react', fx: '🔥' }), 'slow');
  s.core.act(g().players[1].id, id, { do: 'say', text: 'Still here' }); s.skew += 10000; for (let i = 0; i < 90; i++) { s.skew += 3000; s.core.act(g().players[0].id, id, { do: 'react', fx: '💩' }); } assert.equal(g().chat.filter((m) => m.fx).length, 25); assert.ok(g().chat.some((m) => m.text === 'Still here'));
  for (const p of [a, b]) assert.deepEqual(p.errors, []); s.close(); });

test('a game holding a reaction that is no longer offered still opens; after Play again, a late phone still gets the party', T, async () => {
  const s = await site(), { a, b, id, g } = await table(s); await a.click('#start'); await a.waitForSelector('#roll'); const was = await b.evaluate(async (id) => { const r = await (await fetch('/api/games/' + id + '?rev=3')).json(); return r.same; }, id);
  await a.click('#fx-0'); await b.waitForSelector('.fx', { timeout: 9000 }); assert.equal(was, true); assert.equal(await b.evaluate(async (id) => (await (await fetch('/api/games/' + id + '?rev=3')).json()).same, id), true, 'a page from before the chat only hears about moves');
  const o = g(); o.chat[0].fx = '🎩'; o.status = 'over'; o.turn = null; o.winner = o.players[0].id; o.rev++; s.db.put(id, o); await b.reload(); await b.waitForSelector('#again'); assert.match(await b.locator('#said').innerText(), /🎩/);
  await a.waitForSelector('#again', { timeout: 9000 }); await b.click('#back'); await a.click('#again'); await a.waitForSelector('#roll'); s.dice = [1, 1, 1, 2, 3]; await a.click('#roll'); await a.click('#best'); await a.click('#fx-1'); await a.click('#bank'); await a.waitForSelector('#party:not([hidden])');
  const next = a.url().split('game-')[1]; await b.waitForSelector('#g-' + next, { timeout: 9000 }); await b.click('#g-' + next); await b.waitForSelector('#party:not([hidden])'); assert.match(await b.locator('#party').textContent(), /Ann.*is on the board/); await b.waitForSelector('.fx.rise');
  for (const p of [a, b]) assert.deepEqual(p.errors, []); s.close(); });

test('on claude.ai, a reaction and a roll at the same moment both count', T, async () => {
  const srv = await X.serve(), w = X.world(), a = await w.person(br, srv.url, { id: 'a' }), F = require('../page/engine.js'); w.lag = [30, 150];
  let g = F.start(F.join(F.create({ id: 'a', name: 'Ann', now: 1 }), 'b', 'Ben', 1), 'a', 1, 0); await w.op({}, 'set', 'games/bcdfgh', g); await a.click('#g-bcdfgh'); await a.waitForSelector('#roll');
  await a.evaluate(() => { document.getElementById('fx-1').click(); document.getElementById('roll').click(); document.getElementById('fx-2').click(); });
  for (const end = Date.now() + 15000; ;) { g = w.docs.get('games/bcdfgh'); if (g.rev === 4 && g.talk === 2) break; assert.ok(Date.now() < end, JSON.stringify([g.rev, g.talk])); await a.waitForTimeout(50); }
  assert.deepEqual(g.chat.map((m) => m.fx), ['🔥', '👏']); assert.deepEqual(a.errors, []); srv.close(); });

test('passing one phone: a party for each player, no chat', T, async () => {
  const s = await site(), p = await phone(br, s.url); await p.click('#new'); await p.locator('#mode-one').check({ force: true }); await p.fill('#p0', 'Ann'); await p.fill('#p1', 'Ben'); await p.locator('#open-0').check({ force: true }); await p.click('#make'); await p.waitForSelector('#roll'); assert.equal(await p.locator('#talk').count(), 0);
  await p.evaluate(() => { const q = [1, 2, 3, 4, 6, 1, 2, 3, 4, 6]; const real = crypto.getRandomValues.bind(crypto); crypto.getRandomValues = (x) => { if (x.length === 1 && q.length) { x[0] = q.shift() - 1; return x; } return real(x); }; });
  for (const n of ['Ann', 'Ben']) { await p.click('#roll'); await p.click('#best'); await p.click('#bank'); await p.waitForFunction((n) => new RegExp(n + '.*is on the board').test(document.getElementById('party').textContent), n); }
  assert.deepEqual(p.errors, []); s.close(); });

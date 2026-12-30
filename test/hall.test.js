// The lobby of a game that is going, and ending a game as a draw.
const test = require('node:test'), assert = require('node:assert/strict');
const { site, phone } = require('./site.js'), X = require('./fake.js');
let br; test.before(async () => { br = await X.browser(); }); test.after(() => br.close());
const T = { timeout: 58000 }, soon = { timeout: 9000 };
const table = async (s) => { const a = await phone(br, s.url); await a.click('#new'); await a.fill('#name', 'Ann'); await a.click('#make'); await a.waitForSelector('#start');
  const b = await phone(br, a.url()); await b.fill('#name', 'Ben'); await b.click('#join'); await b.waitForSelector('#leave'); await a.waitForSelector('#start:not(:disabled)'); await a.click('#start'); await a.waitForSelector('#roll'); const id = a.url().split('game-')[1]; return { a, b, id, link: a.url(), g: () => JSON.parse(s.games.get(id)) }; };
const text = (p, sel, re) => p.waitForFunction(([sel, re]) => new RegExp(re).test(document.querySelector(sel)?.textContent), [sel, re], soon);

test('someone with the link watches live, gets in the lobby without spoiling a roll, and is taken into the next game', T, async () => {
  const s = await site(), { a, b, id, link, g } = await table(s); await a.click('#copy-invite'); await a.waitForSelector('text=Copied'); const c = await phone(br, (await a.evaluate(() => navigator.clipboard.readText())).match(/http\S+/)[0]); await c.waitForSelector('text=You are watching this game');
  s.dice = [1, 1, 3, 4, 6]; await a.click('#roll'); await a.waitForSelector('#best'); await a.click('#d0'); await c.waitForFunction(() => document.querySelectorAll('#dice button').length === 5, null, soon); assert.equal(await c.locator('#dice button:not(:disabled)').count(), 0);
  // typing a name while someone rolls: the letters and the cursor stay
  await c.click('#hall-join'); await text(c, '#msg', 'Type your name'); await c.focus('#hall-name'); await c.keyboard.type('Unc'); await c.evaluate(() => { window.__blur = 0; document.getElementById('hall-name').addEventListener('blur', () => window.__blur++); });
  s.dice = [1, 2, 2, 3]; await a.click('#roll'); await c.waitForSelector('.die.kept', soon); await c.keyboard.type('le'); assert.deepEqual(await c.evaluate(() => [window.__blur, document.activeElement.id, document.activeElement.value]), [0, 'hall-name', 'Uncle']);
  // getting in leaves Ann's picks alone, and her next roll counts though her page may not know yet
  await a.waitForSelector('#best'); await a.click('#d1'); const rev = g().rev; await c.keyboard.press('Enter'); await c.waitForSelector('#hall-out'); assert.equal(g().rev, rev); s.dice = [5, 2, 3]; await a.click('#roll'); await a.waitForFunction(() => document.querySelectorAll('.die.kept').length === 2); assert.equal(g().rev, rev + 1);
  await text(a, '#hall-list', 'Uncle'); await text(b, '#hall-list', 'Uncle'); assert.equal(await b.locator('[id^=rm-]').count(), 0); assert.equal(await a.locator('[id^=rm-]').count(), 1);
  await c.fill('#say', 'Choke'); await c.press('#say', 'Enter'); await text(a, '#said', 'Uncle.*Choke'); await c.click('#fx-1'); await a.waitForSelector('.fx.rise', soon);
  await c.click('#back'); await c.waitForSelector('text=Waiting for the next game'); assert.match(await c.locator('#g-' + id).innerText(), /You're in the next game/); await c.click('#g-' + id); await c.waitForSelector('#hall-out');
  // out and in again, then the host takes someone out
  await c.click('#hall-out'); await c.waitForSelector('#hall-join'); await c.click('#hall-join'); await c.waitForSelector('#hall-out'); await a.waitForSelector('[id^=rm-]', soon); await a.click('[id^=rm-]'); await c.waitForSelector('#hall-join', soon); await c.click('#hall-join'); await c.waitForSelector('#hall-out');
  // the game ends as a draw
  assert.equal(await b.locator('#draw').count(), 0); await a.click('#fold-more'); await a.click('#draw'); assert.equal(g().status, 'playing'); await a.click('#draw'); for (const p of [a, b, c]) { await p.waitForSelector("text=It's a draw", soon); } assert.match(await b.locator('main').innerText(), /Ann ended the game early, so nobody wins/); assert.match(await a.locator('main').innerText(), /You ended the game early/);
  await text(c, '#app', 'It starts as soon as'); await text(b, '#again', '^Play again with Uncle$'); await b.click('#back'); await b.waitForSelector('#g-' + id); assert.match(await b.locator('#g-' + id).innerText(), /A draw,/); await b.click('#g-' + id); await b.click('#again');
  await c.waitForFunction((l) => location.href !== l && document.querySelectorAll('.scores li').length === 3 && !document.querySelector('#hall-out'), link, soon); assert.equal(c.url(), b.url()); await text(c, '.scores', 'Uncle.*You'); await a.click('#again'); await a.waitForSelector('#roll', soon);
  // the old game now points on to the next one, for anyone
  const d = await phone(br, link); await d.waitForSelector('#again'); assert.equal(await d.locator('#hall-join').count(), 0); await d.click('#again'); await d.waitForSelector('text=You are watching this game'); assert.equal(d.url(), b.url());
  for (const p of [a, b, c, d]) assert.deepEqual(p.errors, []); s.close(); });

test('pressing Join just as the game starts puts you in its lobby; a full lobby says so', T, async () => {
  const s = await site(), a = await phone(br, s.url); await a.click('#new'); await a.fill('#name', 'Ann'); await a.click('#make'); await a.waitForSelector('#start'); const id = a.url().split('game-')[1], g = () => JSON.parse(s.games.get(id)); s.core.act('b', id, { do: 'join', name: 'Ben' }); await a.waitForSelector('#start:not(:disabled)', soon);
  const c = await phone(br, a.url()); await c.fill('#name', 'Cy'); await c.route('**/api/games/' + id + '?*', (r) => r.abort()); await a.click('#start'); await a.waitForSelector('#roll'); await c.click('#join'); await c.waitForSelector('#hall-out'); assert.deepEqual(g().waiting.map((p) => p.name), ['Cy']);
  for (let i = 0; i < 7; i++) s.core.act('w' + i, id, { do: 'join', name: 'Wwwwwwwwwwwwwwww' }); const d = await phone(br, a.url()); await d.waitForSelector('text=The lobby is full'); assert.equal(await d.locator('#hall-join').count(), 0); assert.equal(await d.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await a.waitForFunction(() => document.querySelectorAll('#hall-list li').length === 8, null, soon); assert.equal(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  for (const p of [a, c, d]) assert.deepEqual(p.errors, []); s.close(); });

test('on claude.ai: the lobby and a roll at the same moment both count, and someone who can only look is not asked for a name', T, async () => {
  const srv = await X.serve(), w = X.world(), F = require('../page/engine.js'); w.lag = [20, 90]; const g = () => w.docs.get('games/bcdfgh');
  await w.op({}, 'set', 'games/bcdfgh', F.start(F.join(F.create({ id: 'a', name: 'Ann', now: Date.now() }), 'b', 'Ben', 1), 'a', Date.now(), 0)); const a = await w.person(br, srv.url, { id: 'a' }, { hash: 'game-bcdfgh' }), c = await w.person(br, srv.url, { id: 'c' }, { hash: 'game-bcdfgh' }), v = await w.person(br, srv.url, { id: 'v', level: 'view' }, { hash: 'game-bcdfgh' });
  await a.waitForSelector('#roll'); await c.fill('#hall-name', 'Cy'); await Promise.all([a.click('#roll'), c.click('#hall-join')]); await c.waitForSelector('#hall-out', { timeout: 12000 }); for (const end = Date.now() + 9000; g().rev < 4;) { assert.ok(Date.now() < end); await a.waitForTimeout(50); } assert.equal(g().waiting.length, 1);
  await text(v, '#hall-list', 'Cy'); assert.equal(await v.locator('#hall-join').isVisible(), false); await a.click('#fold-more'); await a.click('#draw'); await a.click('#draw'); await a.waitForSelector('#again', { timeout: 12000 }); await a.click('#again'); await c.waitForFunction(() => location.hash !== '#game-bcdfgh' && /Cy/.test(document.querySelector('.scores')?.textContent), null, { timeout: 15000 });
  await v.waitForSelector('#again', soon); await v.click('#again'); await v.waitForSelector('.tray'); assert.equal(await v.evaluate(() => location.hash), await c.evaluate(() => location.hash)); for (const p of [a, c, v]) assert.deepEqual(p.errors, []); srv.close(); });

test('passing one phone: a draw, and no lobby', T, async () => {
  const s = await site(), p = await phone(br, s.url); await p.click('#new'); await p.locator('#mode-one').check({ force: true }); await p.fill('#p0', 'Ann'); await p.fill('#p1', 'Ben'); await p.click('#make'); await p.waitForSelector('#roll'); assert.equal(await p.locator('#hall').count(), 0);
  await p.evaluate(() => { crypto.getRandomValues = ((q, real) => (x) => { if (x.length === 1 && q.length) { x[0] = q.shift() - 1; return x; } return real(x); })([2, 2, 3, 4, 6], crypto.getRandomValues.bind(crypto)); }); await p.click('#roll'); await p.waitForSelector("text=Ben, it's your turn"); // the host isn't the one whose turn it is
  await p.click('#fold-more'); await p.click('#draw'); await p.click('#draw'); await p.waitForSelector("text=It's a draw"); assert.match(await p.locator('main').innerText(), /The game ended early/); await p.click('#again'); await p.waitForSelector('#roll'); assert.deepEqual(p.errors, []); s.close(); });

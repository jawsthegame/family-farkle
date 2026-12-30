// Everyone sees everyone's moves, even the quick ones that were over between two looks at the server.
const test = require('node:test'), assert = require('node:assert/strict');
const { site, phone } = require('./site.js'), X = require('./fake.js');
let br; test.before(async () => { br = await X.browser(); }); test.after(() => br.close());
const T = { timeout: 58000 }, soon = { timeout: 12000 };
const table = async (s, opt = {}) => { const a = await phone(br, s.url, '', opt); await a.click('#new'); await a.fill('#name', 'Ann'); await a.click('#make'); await a.waitForSelector('#start');
  const b = await phone(br, a.url(), '', opt); await b.fill('#name', 'Ben'); await b.click('#join'); await b.waitForSelector('#leave'); await a.waitForSelector('#start:not(:disabled)'); await a.click('#start'); await a.waitForSelector('#roll'); await b.waitForSelector('text=Waiting for Ann'); const id = a.url().split('game-')[1], g = () => JSON.parse(s.games.get(id));
  const move = (dice, cmd) => { s.dice = [...String(dice)].map(Number); s.core.act(g().players[g().turn.p].id, id, { ...cmd, rev: g().rev }); }; return { a, b, id, link: a.url(), g, move }; };
const text = (p, sel, re) => p.waitForFunction(([sel, re]) => new RegExp(re).test(document.querySelector(sel)?.textContent), [sel, re], soon);
// Writes down every different picture of the dice, the message and the scores a page shows.
const watch = (p) => p.evaluate(() => { window.__saw = []; const look = () => { const d = [...document.querySelectorAll('#dice .die')].map((e) => (e.getAttribute('aria-label') || '-')[0] + (/kept/.test(e.className) ? 'k' : /held/.test(e.className) ? 'h' : '')).join(' '), t = [d, document.querySelector('#msg')?.textContent, document.querySelector('#stamp')?.textContent || '', [...document.querySelectorAll('.scores .pts')].map((e) => e.textContent).join('/')].join(' | '); if (window.__saw.at(-1) !== t) window.__saw.push(t); }; new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true }); look(); });
const saw = (p) => p.evaluate(() => window.__saw), order = (all, ...want) => { let i = 0; for (const w of want) { const at = all.findIndex((x, n) => n >= i && w.test(x)); assert.ok(at >= 0, `${w} missing or out of order in\n${all.join('\n')}`); i = at + 1; } };

test('a whole turn taken in a blink is shown roll by roll, to the other player and to someone watching', T, async () => {
  const s = await site(), { a, b, link, move } = await table(s), c = await phone(br, link); await c.waitForSelector('text=You are watching'); await c.waitForSelector('text=Waiting for Ann'); await watch(b); await watch(c);
  move('11134', { do: 'roll' }); move('52', { do: 'roll', pick: [0, 1, 2] }); move('', { do: 'bank', pick: [3] });
  await b.waitForSelector('#roll', soon); await text(c, '#stamp', 'Ann banked 1,050');
  for (const p of [b, c]) order(await saw(p), /^1 1 1 3 4 \| Ann rolled\. .*0\/0$/, /^1k 1k 1k 3 4 \| Ann is rolling again\. .*0\/0$/, /^1k 1k 1k 5 2 \| Ann rolled\. .*0\/0$/, /^1k 1k 1k 5k 2 \| Ann is banking\. .*0\/0$/, /Ann banked 1,050 \| 1,050\/0$/);
  await text(b, '#party', 'Ann.*is on the board'); assert.equal((await saw(a)) === undefined, true);
  // a farkle after hot dice, by the other one
  await watch(a); move('23456', { do: 'roll' }); move('22346', { do: 'roll', pick: [0, 1, 2, 3, 4] }); await a.waitForSelector('#roll', soon); order(await saw(a), /^2 3 4 5 6 \| Ben rolled/, /^2k 3k 4k 5k 6k \| Ben scored with all of them/, /Farkle! Ben lost 750/); assert.match(await a.locator('#stamp').innerText(), /Ben lost 750/);
  // a reload doesn't play it all again
  await a.reload(); await a.waitForSelector('#roll'); assert.equal(await a.locator('#film-end').count(), 0); for (const p of [a, b, c]) assert.deepEqual(p.errors, []); s.close(); });

test('coming back after a while plays the latest turns, can be skipped, and ends where the game stands', T, async () => {
  const s = await site(), { a, b, g, id, link, move } = await table(s), c = await phone(br, link); await c.waitForSelector('text=Waiting for Ann'); await c.goto('about:blank');
  for (let i = 0; i < 8; i++) { move('11134', { do: 'roll' }); move('', { do: 'bank', pick: [0, 1, 2] }); } assert.equal(g().players[0].score, 4000);
  await c.goto(link); await c.waitForSelector('#film-end'); const shown = await c.locator('.scores .pts').allInnerTexts(); assert.ok(shown.join() !== '4,000,4,000', shown.join()); await c.click('#film-end'); assert.deepEqual(await c.locator('.scores .pts').allInnerTexts(), ['4,000', '4,000']); assert.equal(await c.locator('#film-end').count(), 0);
  // the page goes on where it was, a message in the middle doesn't stop it, and an early end shows once the last roll has played
  await c.goto('about:blank'); await c.goto(link); await c.waitForSelector('text=Waiting for Ann'); assert.equal(await c.locator('#film-end').count(), 0); await b.waitForSelector('text=Waiting for Ann', soon); await b.waitForFunction(() => !document.querySelector('#film-end'), null, { timeout: 30000 }); await watch(c);
  move('11134', { do: 'roll' }); move('12', { do: 'roll', pick: [0, 1, 2] }); s.core.act(g().players[1].id, id, { do: 'say', text: 'Boo' }); s.core.act(g().host, id, { do: 'draw' }); await c.waitForSelector("text=It's a draw", soon); order(await saw(c), /^1 1 1 3 4 \| Ann rolled/, /^1k 1k 1k 1 2 \| Ann rolled/); assert.equal(await c.locator('#draw').count(), 0);
  // the next game plays from its start for someone who comes late
  const w = await phone(br, link); await w.fill('#hall-name', 'Cy'); await w.click('#hall-join'); await w.waitForSelector('#hall-out'); await w.goto('about:blank'); const next = s.core.act(g().host, id, { do: 'again' }).id, n = () => JSON.parse(s.games.get(next)); s.dice = [2, 2, 3, 4, 6]; s.core.act(n().players[0].id, next, { do: 'roll', rev: n().rev });
  await w.goto(link.replace(id, next)); await text(w, '#stamp', 'Farkle! Nothing for Ann'); for (const p of [a, b, c, w]) assert.deepEqual(p.errors, []); s.close(); });

test('a phone locked in the middle of a turn, a mistake while a turn plays, and the end of the game before the next one', T, async () => {
  const s = await site(), { b, g, id, link, move } = await table(s), c = await phone(br, link); await c.waitForSelector('text=Waiting for Ann'); const hide = (p, v) => p.evaluate((v) => { Object.defineProperty(document, 'hidden', { get: () => v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
  move('11134', { do: 'roll' }); await text(c, '#msg', 'Ann rolled'); await hide(c, true); move('', { do: 'bank', pick: [0, 1, 2] }); for (let i = 0; i < 14; i++) { move('11134', { do: 'roll' }); move('', { do: 'bank', pick: [0, 1, 2] }); } await c.waitForTimeout(500); await hide(c, false); const t0 = Date.now(); await c.waitForFunction(() => document.querySelector('#film-end')); await c.waitForFunction(() => !document.querySelector('#film-end') && !/banking|rolled/.test(document.querySelector('#msg').textContent), null, { timeout: 30000 }); assert.ok(Date.now() - t0 < 25000, 'took ' + (Date.now() - t0)); assert.deepEqual(await c.locator('.scores .pts').allInnerTexts(), g().players.map((p) => p.score.toLocaleString('en-US')));
  move('11134', { do: 'roll' }); await text(c, '#msg', 'rolled'); await c.click('#hall-join'); await text(c, '#msg', 'Type your name first'); await c.fill('#hall-name', 'Cy'); await c.click('#hall-join'); await c.waitForSelector('#hall-out');
  // the last turn is played to the end, and the result stays up a moment, before the lobby moves on
  const o = g(); o.players[0].score = 9500; o.players[1].score = 9600; o.turn.p = 1; o.turn.pts = 0; o.reel = []; o.rev++; s.db.put(id, o); await text(c, '.scores', '9,500'); await watch(c); move('', { do: 'bank', pick: [0, 1, 2] }); move('22346', { do: 'roll' }); assert.equal(g().status, 'over'); s.core.act(g().host, id, { do: 'again' });
  await c.waitForSelector('text=Ben won!', soon); assert.ok(!(await saw(c)).some((x) => /Ben banked.*Last turn for Ben/.test(x))); await c.waitForFunction((l) => location.href !== l, link, soon); for (const p of [b, c]) assert.deepEqual(p.errors, []); s.close(); });

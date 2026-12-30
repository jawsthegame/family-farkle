// The host skips someone who is away, and that player gets a catch-up turn.
const test = require('node:test'), assert = require('node:assert/strict');
const { site, phone } = require('./site.js'), X = require('./fake.js');
let br; test.before(async () => { br = await X.browser(); }); test.after(() => br.close());
const T = { timeout: 58000 }, soon = { timeout: 12000 };
const text = (p, sel, re) => p.waitForFunction(([sel, re]) => new RegExp(re).test(document.querySelector(sel)?.textContent), [sel, re], soon);
const fits = async (p) => assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

test('the host skips a player in the middle of a turn, everyone hears it, and the player gets two turns next time', T, async () => {
  const s = await site(), a = await phone(br, s.url); await a.click('#new'); await a.fill('#name', 'Ann'); await a.click('#make'); await a.waitForSelector('#start'); const id = a.url().split('game-')[1], g = () => JSON.parse(s.games.get(id));
  const b = await phone(br, a.url()); await b.fill('#name', 'Ben'); await b.click('#join'); await b.waitForSelector('#leave'); const c = await phone(br, a.url()); await c.fill('#name', 'Cy'); await c.click('#join'); await c.waitForSelector('#leave'); await text(a, '#start', '3 players'); await a.click('#start'); await a.waitForSelector('#roll');
  const roll = async (p, dice) => { s.dice = [...dice].map(Number); await p.waitForSelector('#roll:not(:disabled)', soon); await p.click('#roll'); };
  // Ann may put off her own turn only before she rolls
  await a.click('#fold-more'); await text(a, '#skip', 'Skip my turn for now'); await roll(a, '22346'); await text(a, '#msg', 'Waiting for Ben');
  await roll(b, '11134'); await b.click('#d0'); await b.click('#d1'); await b.click('#d2'); await roll(b, '52'); await text(a, '#turnpts', '1,000'); await a.waitForSelector('#skip', soon); for (const p of [b, c]) assert.equal(await p.locator('#skip').count(), 0);
  await a.click('#skip'); assert.equal(await a.locator('#skip').innerText(), 'Tap again. Ben gets a catch-up turn, but loses these 1,000'); await fits(a); assert.equal(g().turn.p, 1); await a.click('#skip');
  await text(c, '#msg', "^Ben was skipped, so it's your turn\\.$"); await text(b, '#msg', '^You were skipped\\. Waiting for Cy\\.$'); await text(a, '#msg', '^Ben was skipped\\. Waiting for Cy\\.$'); await text(b, '#owed', 'a catch-up turn right after your next one'); for (const p of [a, b, c]) { await text(p, '.scores', 'BenSkipped'); await fits(p); }
  // Ben's next turn, and the one he missed
  await roll(c, '22346'); await roll(a, '22346'); await text(b, '#msg', "^It's your turn\\. A catch-up turn comes right after it\\.$"); assert.equal(await b.locator('#owed').count(), 0); await roll(b, '11134'); await b.click('#d0'); await b.click('#d1'); await b.click('#d2'); await b.click('#bank');
  await text(b, '#msg', '^This is your catch-up turn\\.$'); await text(b, '#stamp', 'You banked 1,000'); await text(a, '#msg', "^Waiting for Ben's catch-up turn\\.$"); assert.doesNotMatch(await a.locator('.scores').innerText(), /Skipped/i);
  await roll(b, '15346'); await b.click('#d0'); await b.click('#bank'); await c.waitForSelector('#roll', soon); await text(c, '.scores', '1,100'); assert.equal(g().players[1].score, 1100);
  await a.waitForFunction(() => document.querySelector('#fold-log')); for (const p of [a, b, c]) assert.deepEqual(p.errors, []); s.close(); });

test('the last round: to the end of the line once, and the host can\'t win by skipping the last one', T, async () => {
  const s = await site(), a = await phone(br, s.url); await a.click('#new'); await a.fill('#name', 'Ann'); await a.click('#make'); await a.waitForSelector('#start'); const id = a.url().split('game-')[1], g = () => JSON.parse(s.games.get(id));
  s.core.act('b', id, { do: 'join', name: 'Ben' }); s.core.act('c', id, { do: 'join', name: 'Cy' }); await text(a, '#start', '3 players'); await a.click('#start'); await a.waitForSelector('#roll'); s.dice = [1, 1, 1, 1, 1]; await a.click('#roll'); for (let i = 0; i < 5; i++) await a.click('#d' + i); await a.click('#bank');
  await text(a, '#msg', 'Waiting for Ben'); await a.waitForSelector('#skip', soon); await a.click('#skip'); assert.equal(await a.locator('#skip').innerText(), 'Tap again. Ben gets a turn at the end'); await a.click('#skip'); await text(a, '#msg', 'Ben was skipped. Waiting for Cy'); await text(a, '.scores', 'BenSkipped');
  s.dice = [2, 2, 3, 4, 6]; s.core.act('c', id, { do: 'roll', rev: g().rev }); await text(a, '#msg', '^Waiting for Ben'); await text(a, '#skip-wait', 'Ben would get no other turn'); assert.equal(await a.locator('#skip').count(), 0); await fits(a); assert.throws(() => s.core.act(g().host, id, { do: 'skip', rev: g().rev }), (e) => e.code === 'wait');
  s.skew = 25 * 3600e3; s.core.act(g().host, id, { do: 'skip', whom: 'b', rev: g().rev }); await a.waitForSelector('text=You won!', soon); assert.deepEqual(a.errors, []); s.close(); });

test('passing one phone: anyone can be skipped, and the phone comes back to them twice', T, async () => {
  const s = await site(), p = await phone(br, s.url); await p.click('#new'); await p.locator('#mode-one').check({ force: true }); await p.fill('#p0', 'Ann'); await p.fill('#p1', 'Ben'); await p.click('#make'); await p.waitForSelector('#roll');
  const miss = async () => { await p.evaluate(() => { const real = window.__real ||= crypto.getRandomValues.bind(crypto), q = [2, 2, 3, 4, 6]; crypto.getRandomValues = (x) => { if (x.length === 1 && q.length) { x[0] = q.shift() - 1; return x; } return real(x); }; }); await p.click('#roll'); };
  const first = (await p.locator('#msg').innerText()).startsWith('Ann') ? ['Ann', 'Ben'] : ['Ben', 'Ann']; await p.click('#fold-more'); await p.click('#skip'); assert.equal(await p.locator('#skip').innerText(), `Tap again. ${first[0]} gets a catch-up turn`); await p.click('#skip'); await text(p, '#msg', `^${first[1]}, ${first[0]} was skipped, so it's your turn`);
  await miss(); await text(p, '#msg', `^${first[0]}, it's your turn\\. A catch-up turn comes right after it`); await miss(); await text(p, '#msg', `^${first[0]}, this is your catch-up turn`); await miss(); await text(p, '#msg', `^${first[1]}, it's your turn`); assert.deepEqual(p.errors, []); s.close(); });

test('while the end of a turn plays back, the host can not skip the next player by mistake', T, async () => {
  const s = await site(), a = await phone(br, s.url); await a.click('#new'); await a.fill('#name', 'Ann'); await a.click('#make'); await a.waitForSelector('#start'); const id = a.url().split('game-')[1], g = () => JSON.parse(s.games.get(id)), act = (who, dice, cmd) => { s.dice = [...dice].map(Number); s.core.act(who, id, { ...cmd, rev: g().rev }); };
  s.core.act('b', id, { do: 'join', name: 'Ben' }); s.core.act('c', id, { do: 'join', name: 'Cy' }); await text(a, '#start', '3 players'); await a.click('#start'); await a.waitForSelector('#roll'); s.dice = [2, 2, 3, 4, 6]; await a.click('#roll'); act('b', '11134', { do: 'roll' }); await a.waitForSelector('#skip', soon); await a.click('#skip'); await text(a, '#skip', 'Tap again');
  // Ben farkles between the two taps
  await a.evaluate(() => { window.__skips = []; new MutationObserver(() => { const el = document.querySelector('#skip'); if (el) window.__skips.push(el.textContent + ' | ' + document.querySelector('#msg').textContent); }).observe(document.querySelector('#app'), { childList: true, subtree: true, characterData: true }); });
  act('b', '2346', { do: 'roll', pick: [0] }); await text(a, '#msg', 'Waiting for Cy'); await a.waitForSelector('#skip', soon); assert.equal(await a.locator('#skip').innerText(), "Skip Cy's turn"); for (const x of await a.evaluate(() => window.__skips)) assert.match(x, /^Skip Cy's turn \| (Waiting for Cy|Cy)/);
  assert.throws(() => s.core.act(g().host, id, { do: 'skip', whom: 'b', rev: g().rev }), (e) => e.code === 'stale'); assert.deepEqual(a.errors, []); s.close(); });

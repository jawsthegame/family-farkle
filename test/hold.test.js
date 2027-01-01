// The host puts someone who is away on hold: play goes on and their turns are saved until they are back. And greedy guts.
const test = require('node:test'), assert = require('node:assert/strict');
const { site, phone } = require('./site.js'), X = require('./fake.js');
let br; test.before(async () => { br = await X.browser(); }); test.after(() => br.close());
const T = { timeout: 58000 }, soon = { timeout: 12000 };
const text = (p, sel, re) => p.waitForFunction(([sel, re]) => new RegExp(re).test(document.querySelector(sel)?.textContent), [sel, re], soon);
const fits = async (p) => assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
// Ann on her own page, and the others as the server sees them.
const ann = async (s, others, opt = {}) => { const a = await phone(br, s.url, '', opt); await a.click('#new'); await a.fill('#name', 'Ann'); await a.click('#make'); await a.waitForSelector('#start'); const id = a.url().split('game-')[1], g = () => JSON.parse(s.games.get(id));
  others.forEach((n) => s.core.act(n[0].toLowerCase(), id, { do: 'join', name: n })); return { a, id, g, act: (who, dice, cmd) => { s.dice = [...dice].map(Number); return s.core.act(who, id, { ...cmd, rev: g().rev }); } }; };
const roll = async (s, p, dice) => { await p.waitForSelector('#roll:not(:disabled)', soon); s.dice = [...dice].map(Number); await p.click('#roll'); for (const end = Date.now() + 9000; s.dice.length;) { assert.ok(Date.now() < end); await p.waitForTimeout(20); } };

test('on hold in the middle of a turn: play goes on, turns are saved, and "I\'m back" brings them all', T, async () => {
  const s = await site(), { a, id, g } = await ann(s, []), b = await phone(br, a.url()); await b.fill('#name', 'Ben'); await b.click('#join'); await b.waitForSelector('#leave'); const c = await phone(br, a.url()); await c.fill('#name', 'Cy'); await c.click('#join'); await c.waitForSelector('#leave'); await text(a, '#start', '3 players'); await a.click('#start'); await a.waitForSelector('#roll');
  await a.click('#fold-more'); await text(a, '#hold', '^Put me on hold$'); await roll(s, a, '22346'); await text(a, '#msg', 'Waiting for Ben');
  await roll(s, b, '11134'); await b.click('#d0'); await b.click('#d1'); await b.click('#d2'); await roll(s, b, '52'); await text(a, '#turnpts', '1,000'); await text(a, '#hold', '^Put Ben on hold$'); for (const p of [b, c]) assert.equal(await p.locator('#hold').count(), 0);
  await a.click('#hold'); assert.equal(await a.locator('#hold').innerText(), "Tap again. Ben's turns are saved, but not these 1,000"); await fits(a); assert.equal(g().turn.p, 1); await a.click('#hold');
  await text(c, '#msg', "^Ben is on hold, so it's your turn\\.$"); await text(b, '#msg', '^Waiting for Cy\\.$'); await text(a, '#msg', '^Ben is on hold\\. Waiting for Cy\\.$'); await text(b, '#held', "You're on hold, with 1 turn saved"); for (const p of [a, b, c]) { await text(p, '.scores', 'BenOn hold'); await fits(p); }
  await text(a, '#away', 'Ben is on hold, with 1 turn saved.*Ben is back'); await text(c, '#away', 'Ben is on hold, with 1 turn saved\\.$'); assert.equal(await b.locator('#away').count(), 0); await b.click('#back'); await text(b, '#g-' + id, "You're on hold"); await b.click('#g-' + id);
  // a round goes by without Ben. Then he is back while Cy has picked dice, and Cy's picks stay
  await roll(s, c, '22346'); await roll(s, a, '22346'); await text(b, '#held', '2 turns saved'); await roll(s, c, '11346'); await c.waitForSelector('#best'); await c.click('#d1'); const rev = g().rev; await b.click('#back-me'); await b.waitForSelector('#held', { state: 'detached' }); await text(b, '#owed', 'You get 2 catch-up turns right after your next one');
  await c.waitForSelector('#away', { state: 'detached', ...soon }); await text(c, '.scores', 'Ben\\+2 turns'); assert.equal(await c.locator('#d1').getAttribute('aria-pressed'), 'true'); assert.equal(g().rev, rev); await roll(s, c, '2346'); await roll(s, a, '22346');
  await text(b, '#msg', "^It's your turn\\. 2 catch-up turns come right after it\\.$"); await roll(s, b, '22346'); await text(b, '#msg', '^This is your catch-up turn\\. A catch-up turn comes right after it\\.$'); await text(a, '#msg', "^Waiting for Ben's catch-up turn\\.$"); await roll(s, b, '22346'); await text(b, '#msg', '^This is your catch-up turn\\.$'); await roll(s, b, '22346'); await c.waitForSelector('#roll', soon);
  for (const p of [a, b, c]) assert.deepEqual(p.errors, []); s.close(); });

test('the last round: out if the game ends first, and the host can not end it by putting the last one on hold', T, async () => {
  const s = await site(), { a, id, g, act } = await ann(s, ['Ben', 'Cy']); await text(a, '#start', '3 players'); await a.click('#start'); await roll(s, a, '11111'); for (let i = 0; i < 5; i++) await a.click('#d' + i); await a.click('#bank');
  await text(a, '#msg', 'Waiting for Ben'); await a.click('#hold', soon); await a.click('#hold'); await text(a, '#msg', 'Ben is on hold. Waiting for Cy'); await text(a, '#away', '1 turn saved'); await text(a, '#hold-wait', 'would end the game'); assert.equal(await a.locator('#hold').count(), 0); await fits(a);
  assert.throws(() => act('a', '', { do: 'back', who: 'b' }), (e) => e.code === 'host'); assert.throws(() => act(g().host, '', { do: 'hold' }), (e) => e.code === 'wait');
  await a.click('#back-b'); await a.waitForSelector('#away', { state: 'detached' }); await text(a, '#hold', '^Put Cy on hold$'); act('c', '22346', { do: 'roll' }); await text(a, '#msg', '^Waiting for Ben'); await text(a, '#hold-wait', 'would end the game');
  // a page from before the hold is told to reload
  assert.throws(() => act(g().host, '', { do: 'skip', whom: 'b' }), (e) => e.code === 'old'); s.skew = 25 * 3600e3; act(g().host, '', { do: 'hold', whom: 'b' }); await a.waitForSelector('text=You won!', soon); await text(a, '.scores', 'BenOut'); assert.deepEqual(a.errors, []); s.close(); });

test('while the end of a turn plays back, the host can not put the next player on hold by mistake', T, async () => {
  const s = await site(), { a, g, act } = await ann(s, ['Ben', 'Cy']); await text(a, '#start', '3 players'); await a.click('#start'); await roll(s, a, '22346'); await text(a, '#msg', 'Waiting for Ben'); act('b', '11134', { do: 'roll' }); await a.click('#hold', soon); await text(a, '#hold', 'Tap again');
  await a.evaluate(() => { window.__holds = []; new MutationObserver(() => { const el = document.querySelector('#hold'); if (el) window.__holds.push(el.textContent); }).observe(document.querySelector('#app'), { childList: true, subtree: true, characterData: true }); });
  act('b', '2346', { do: 'roll', pick: [0] }); await text(a, '#msg', 'Waiting for Cy'); await text(a, '#hold', '^Put Cy on hold$'); for (const x of await a.evaluate(() => window.__holds)) assert.equal(x, 'Put Cy on hold');
  assert.throws(() => act(g().host, '', { do: 'hold', whom: 'b' }), (e) => e.code === 'stale'); assert.deepEqual(a.errors, []); s.close(); });

test('passing one phone: anyone can be on hold, and comes back from the same phone', T, async () => {
  const s = await site(), p = await phone(br, s.url); await p.click('#new'); await p.locator('#mode-one').check({ force: true }); await p.fill('#p0', 'Ann'); await p.fill('#p1', 'Ben'); await p.click('#make'); await p.waitForSelector('#roll');
  const miss = async () => { await p.evaluate(() => { const real = window.__real ||= crypto.getRandomValues.bind(crypto), q = [2, 2, 3, 4, 6]; crypto.getRandomValues = (x) => { if (x.length === 1 && q.length) { x[0] = q.shift() - 1; return x; } return real(x); }; }); await p.click('#roll:not(:disabled)'); };
  const [x, y] = (await p.locator('#msg').innerText()).startsWith('Ann') ? ['Ann', 'Ben'] : ['Ben', 'Ann']; await p.click('#fold-more'); await p.click('#hold'); assert.equal(await p.locator('#hold').innerText(), `Tap again. ${x}'s turns are saved`); await p.click('#hold'); await text(p, '#msg', `^${y}, ${x} is on hold, so it's your turn`);
  await miss(); await text(p, '#away', `${x} is on hold, with 2 turns saved`); assert.equal(await p.locator('#hold').count(), 0); await p.click('#away button'); await miss(); await text(p, '#msg', `^${x}, it's your turn\\. 2 catch-up turns come`); await miss(); await miss(); await miss(); await text(p, '#msg', `^${y}, it's your turn`); assert.deepEqual(p.errors, []); s.close(); });

test('greedy guts: a farkle that loses more than 450 shows on every screen, once, and a smaller one does not', T, async () => {
  const s = await site(), { a, g, act } = await ann(s, ['Ben']), b = await phone(br, a.url()), seen = (p) => p.evaluate(() => { window.__guts = 0; new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.className === 'guts') window.__guts++; }).observe(document.getElementById('party'), { childList: true }); });
  await text(a, '#start', '2 players'); await a.click('#start'); await a.waitForSelector('#roll'); await b.waitForSelector('text=You are watching'); await seen(a); await seen(b);
  await roll(s, a, '55524'); await a.click('#best'); await roll(s, a, '23'); await text(a, '#party', 'Greedy guts!You just lost 500'); await text(a, '#stamp', 'You lost 500'); assert.ok((await a.locator('#pun').innerText()).length > 9); await text(b, '#party', 'Greedy guts!Ann just lost 500'); await fits(a); if (process.env.SHOT) { await a.waitForTimeout(1200); await a.screenshot({ path: process.env.SHOT }); }
  act('b', '44466', { do: 'roll' }); act('b', '23', { do: 'roll', pick: [0, 1, 2] }); await text(a, '#stamp', 'Ben lost 400'); await text(b, '#stamp', 'Ben lost 400'); await a.waitForSelector('#party[hidden]', { state: 'attached', timeout: 7000 });
  await a.reload(); await a.waitForSelector('#roll'); await a.waitForTimeout(600); assert.equal(await a.locator('.guts').count(), 0); assert.equal(await b.evaluate(() => window.__guts), 1); for (const p of [a, b]) assert.deepEqual(p.errors, []); s.close(); });

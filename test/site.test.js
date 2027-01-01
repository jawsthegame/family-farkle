const test = require('node:test'), assert = require('node:assert/strict');
const { site, phone } = require('./site.js'), { browser } = require('./fake.js');
let br; test.before(async () => { br = await browser(); }); test.after(() => br.close());
const T = { timeout: 200000 };
const table = async (s, n) => { const names = ['Ann', 'Ben', 'Cy'], a = await phone(br, s.url); await a.click('#new'); await a.fill('#name', 'Ann'); await a.click('#make'); await a.waitForSelector('#start'); await a.click('#copy-invite'); await a.waitForSelector('text=Copied');
  const link = (await a.evaluate(() => navigator.clipboard.readText())).match(/http\S+/)[0], ps = [a];
  for (let i = 1; i < n; i++) { const p = await phone(br, link); await p.fill('#name', names[i]); await p.click('#join'); await p.waitForSelector('#leave'); ps.push(p); }
  await a.waitForFunction((n) => document.querySelector('#start').textContent.includes(n + ' players'), n); await a.click('#start'); await a.waitForSelector('#roll'); return { ps, link, id: link.split('game-')[1], g: () => JSON.parse(s.games.get(link.split('game-')[1])) }; };
const send = (p, path, body, headers = {}) => p.evaluate(async ([path, body, headers]) => { const r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) } : {}); return [r.status, await r.json()]; }, [path, body, headers]);

test('join by link with no account; family scoring; reload; other phone; someone who only has the link', T, async () => {
  const s = await site(), { ps: [a, b], id, link, g } = await table(s, 2);
  s.dice = [2, 2, 2, 2, 3]; await a.click('#roll'); await a.waitForSelector('#best'); assert.match(await a.locator('#best').innerText(), /400/); await a.click('#best');
  const dice = (p) => p.locator('#dice button').evaluateAll((e) => e.map((x) => x.getAttribute('aria-label').split(',')[0]).join('')); const was = await dice(a), saved = JSON.stringify(g());
  await a.reload(); await a.waitForSelector('#best'); assert.equal(await dice(a), was); assert.equal(JSON.stringify(g()), saved);
  // same person, second phone, with their own link
  await a.click('#back'); await a.click('#fold-move'); await a.click('#copy-me'); await a.waitForSelector('text=Copied'); const mine = await a.evaluate(() => navigator.clipboard.readText()); assert.match(mine, /#me-[0-9a-f]{32}$/);
  const a2 = await phone(br, mine); await a2.waitForSelector('text=Are you Ann?'); await a2.click('#me-yes'); await a2.waitForSelector('#g-' + id); assert.ok(!a2.url().includes('me-')); await a2.click('#g-' + id); await a2.waitForSelector('#best'); await a2.click('#best'); assert.equal(await a2.locator('#bank').isDisabled(), true); s.dice = [6]; await a2.click('#roll'); await b.waitForSelector('#roll', { timeout: 8000 }); assert.equal(g().players[0].score, 0); assert.match(await b.locator('#stamp').innerText(), /Ann lost 400/);
  // a stranger with the link can watch, not play
  const c = await phone(br, link); await c.waitForSelector('.tray'); await c.waitForSelector('text=You are watching this game'); assert.equal(await c.locator('#roll').count(), 0); assert.equal((await send(c, 'games/' + id, { do: 'roll', rev: g().rev }))[1].code, 'turn'); assert.deepEqual((await send(c, 'games'))[1].games, []);
  assert.ok(!JSON.stringify(g()).includes(mine.split('me-')[1]), 'nobody else sees the key');
  for (const p of [a, a2, b, c]) assert.deepEqual(p.errors, []); s.close(); });

test('the server refuses cheating and nonsense', T, async () => {
  const s = await site(), { ps: [a, b], id, g } = await table(s, 2), r = () => g().rev; s.dice = [1, 1, 3, 4, 6];
  assert.equal((await send(b, 'games/' + id, { do: 'roll', rev: r() }))[1].code, 'turn');
  const two = await Promise.all([1, 2, 3].map(() => send(a, 'games/' + id, { do: 'roll', rev: r(), dice: [1, 1, 1, 1, 1, 1] }))); assert.deepEqual(two.map((x) => x[0]).sort(), [200, 409, 409]); assert.deepEqual(g().turn.dice, [1, 1, 3, 4, 6]);
  for (const [cmd, code] of [[{ do: 'bank', pick: [0, 1] }, 'open'], [{ do: 'roll', pick: [0, 1, 2, 3, 4] }, 'score'], [{ do: 'bank', pick: [2] }, 'score'], [{ do: 'roll', pick: ['0'] }, 'pick'], [{ do: 'roll', pick: 'x' }, 'none'], [{ do: 'win' }, 'move'], [{ do: 'delete' }, 'playing'], [{ do: 'again' }, 'playing'], [{ do: 'start' }, 'started'], [{ do: 'join', name: 'x' }, 'joined'], [{ do: 'hold' }, 'wait']]) assert.equal((await send(a, 'games/' + id, { rev: r(), ...cmd }))[1].code, code, JSON.stringify(cmd));
  assert.equal((await send(b, 'games/' + id, { do: 'remove', who: g().players[0].id }))[1].code, 'host'); assert.equal((await send(b, 'games/' + id, { do: 'remove' }))[1].code, 'gone');
  assert.equal((await send(a, 'games', '{"x":'))[0], 400); assert.equal((await send(a, 'games', '[]'))[0], 400); assert.equal((await send(a, 'games', 'x'.repeat(3000)))[0], 413); assert.equal((await send(a, 'games', { name: 'A', target: 1, open: 0 }))[1].code, 'rules'); assert.equal((await send(a, 'games', {}, { 'content-type': 'text/plain' }))[0], 415); assert.equal((await send(a, 'games/nosuchgame'))[0], 404); assert.equal((await send(a, 'me', { key: 'zz' }))[0], 400);
  const x = await fetch(s.url + 'api/games', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' }); assert.equal(x.status, 403); assert.equal((await fetch(s.url + 'api/games', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'null' }, body: '{}' })).status, 403); assert.equal((await fetch(s.url + 'api/games')).status, 401);
  s.skew = 25 * 3600e3; assert.equal((await send(b, 'games/' + id, { do: 'hold', rev: r() }))[0], 200); s.close(); });

test("someone else's private link asks first, and saying no changes nothing", T, async () => {
  const s = await site(), { ps: [a, b], id } = await table(s, 2), key = (p) => p.context().cookies().then((c) => c.find((x) => x.name === 'farkle').value);
  const ann = await key(a), ben = await key(b);
  await b.evaluate((k) => { location.hash = 'me-' + k; }, ann); await b.waitForSelector('text=Are you Ann?'); await b.waitForSelector('text=already has a place in 1 game'); assert.equal(await key(b), ben);
  await b.click('#copy-me'); await b.waitForSelector('text=Copied'); assert.ok((await b.evaluate(() => navigator.clipboard.readText())).endsWith('#me-' + ben));
  await b.click('#me-no'); await b.waitForSelector('#g-' + id); assert.equal(await key(b), ben); assert.match(await b.locator('#g-' + id).innerText(), /Ann's turn/);
  await b.evaluate((k) => { location.hash = 'me-' + k; }, ann); await b.click('#me-yes'); await b.waitForSelector('#g-' + id); assert.equal(await key(b), ann); assert.match(await b.locator('#g-' + id).innerText(), /Your turn/);
  // a yes whose answer got lost, then a no, leaves the phone as it was
  await b.evaluate((k) => { location.hash = 'me-' + k; }, ben); await b.waitForSelector('text=Are you Ben?'); await b.route('**/api/me', async (r) => { await r.fetch(); await r.abort(); }, { times: 1 }); await b.click('#me-yes'); await b.waitForSelector('.msg.bad'); assert.equal(await key(b), ben); await b.click('#me-no'); await b.waitForSelector('#g-' + id); assert.equal(await key(b), ann);
  // your own link on your own phone asks nothing
  await a.evaluate((k) => { location.hash = 'me-' + k; }, ann); await a.waitForSelector('#g-' + id); assert.equal(await a.locator('#me-yes').count(), 0);
  for (const p of [a, b]) assert.deepEqual(p.errors, []); s.close(); });

test('a request that never comes back does not freeze the page; a deleted next game is made again', T, async () => {
  const s = await site(), { ps: [a, b], id, g } = await table(s, 2); let held = 0;
  await b.route('**/api/games/' + id + '*', (r) => (held++ ? r.continue() : undefined)); await b.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await b.waitForTimeout(3000); assert.ok(held);
  const over = { ...g(), status: 'over', turn: null, winner: g().players[0].id, rev: g().rev + 1 }; s.db.put(id, over); await b.waitForSelector('#again', { timeout: 20000 });
  await a.waitForSelector('#again', { timeout: 20000 }); await a.click('#again'); await a.waitForSelector('.tray >> visible=true'); await a.waitForFunction(() => !document.querySelector('#again')); const next = g().next; assert.ok(next);
  s.db.del(next); await a.waitForSelector('text=This game is gone'); await a.evaluate((i) => { location.hash = 'game-' + i; }, id); await a.click('#again'); await a.waitForFunction(() => !document.querySelector('#again') && document.querySelector('.tray')); assert.notEqual(g().next, next);
  for (const p of [a, b]) assert.deepEqual(p.errors, []); s.close(); });

test('holding dice for a straight on the screen', T, async () => {
  const s = await site(), { ps: [a, b], g } = await table(s, 2), tap = async (p, ...n) => { for (const i of n) await p.click('#d' + i); }, msg = (p) => p.locator('#msg').innerText();
  s.dice = [1, 2, 3, 4, 6]; await a.click('#roll'); await a.waitForSelector('#best'); assert.match(await a.locator('#d4').getAttribute('aria-label'), /does not score/); await tap(a, 4); assert.equal(await a.locator('#roll').innerText(), 'Roll 4 dice'); assert.equal(await a.locator('#bank').isDisabled(), true); await tap(a, 4);
  await tap(a, 0, 1, 2, 3, 4); assert.equal(await msg(a), 'Leave at least one die to roll. You need 750 in one turn to get on the board.'); assert.equal(await a.locator('#roll').isDisabled(), true); await tap(a, 0, 2, 3, 4); assert.match(await msg(a), /holding 2\. Held dice only count/);
  await tap(a, 0, 2, 3); assert.match(await msg(a), /holding 2, 3 and 4\. Held dice only count/); assert.equal(await a.locator('#roll').innerText(), 'Roll 1 die'); assert.equal(await a.locator('#turnpts').innerText(), '100');
  s.dice = [5]; await a.click('#roll'); await a.waitForSelector('text=Pick the straight'); assert.match(await a.locator('#d2').getAttribute('aria-label'), /held/); assert.equal(await a.locator('.die.held').count(), 3);
  await b.waitForFunction(() => document.querySelectorAll('.die.held').length === 3, null, { timeout: 9000 });
  await a.reload(); await a.waitForSelector('text=Pick the straight'); assert.equal(await a.locator('.die.held').count(), 3);
  await tap(a, 4); assert.equal(await a.locator('#turnpts').innerText(), '750'); assert.equal(await a.locator('#roll').innerText(), '…and rolling!'); await a.click('#bank'); await b.waitForSelector('#roll', { timeout: 9000 }); assert.equal(g().players[0].score, 750);
  // Ben holds, gets another 1, lets the held dice go, then holds again and misses
  s.dice = [1, 2, 3, 4, 6]; await b.click('#roll'); await b.waitForSelector('#best'); await tap(b, 0, 1, 2, 3); s.dice = [1]; await b.click('#roll'); await b.waitForSelector('.die.held'); await b.waitForSelector('#best'); await tap(b, 4); assert.match(await msg(b), /Leave at least one die to roll/); assert.equal(await b.locator('#roll').isDisabled(), true);
  await tap(b, 1, 2, 3); assert.equal(await b.locator('#roll').innerText(), 'Roll 3 dice'); s.dice = [6, 6, 2]; await b.click('#roll'); await a.waitForSelector('#roll', { timeout: 9000 }); assert.equal(g().last.n, 200); // "Pick the best" keeps what is held when it still fits
  s.dice = [1, 2, 3, 6, 6]; await a.click('#roll'); await a.waitForSelector('#best'); await tap(a, 0, 1, 2); s.dice = [5, 6]; await a.click('#roll'); await a.waitForSelector('.die.held'); await a.click('#best'); assert.equal(await a.locator('.die.held').count(), 2); assert.equal(await a.locator('#roll').innerText(), 'Roll 1 die'); s.dice = [6]; await a.click('#roll'); await b.waitForSelector('#roll', { timeout: 9000 }); assert.equal(g().last.n, 150); assert.equal(g().players[1].score, 0);
  const pun = await a.locator('#pun').innerText(); assert.ok(pun.includes('Ann'), pun); assert.equal(await b.locator('#pun').innerText(), pun);
  for (const p of [a, b]) assert.deepEqual(p.errors, []); s.close(); });

test('a dropped connection after the roll was saved shows the saved dice, not new ones', T, async () => {
  const s = await site(), { ps: [a], g } = await table(s, 2); s.dice = [1, 1, 3, 4, 6]; s.drop = 1; await a.click('#roll'); await a.waitForSelector('#best', { timeout: 9000 });
  assert.deepEqual(g().turn.dice, [1, 1, 3, 4, 6]); assert.equal(g().turn.rolls, 1); assert.match(await a.locator('#d0').getAttribute('aria-label'), /^1/); assert.deepEqual(a.errors, []); s.close(); });

const whole = async (url, w) => { const s = { url, games: null }; const a = await phone(br, url), ps = [a]; await a.click('#new'); await a.fill('#name', 'Ann'); await a.locator('#target-5000').check({ force: true }); await a.locator('#open-0').check({ force: true }); await a.click('#make'); await a.waitForSelector('#start'); const link = a.url();
  for (const n of ['Ben', 'Cy']) { const p = await phone(br, link); await p.fill('#name', n); await p.click('#join'); await p.waitForSelector('#leave'); ps.push(p); } await a.waitForFunction(() => document.querySelector('#start').textContent.includes('3 players')); await a.click('#start');
  const end = Date.now() + 170000; let moves = 0; const done = async () => (await a.locator('#again').count()) > 0;
  while (!(await done())) { for (const p of ps) await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); assert.ok(Date.now() < end, 'ran out of time after ' + moves); for (const p of ps) { if (await p.locator('#film-end').count()) await p.click('#film-end', { timeout: 1000 }).catch(() => {}); while (await p.locator('#roll:not(:disabled), #best').count()) { moves++; if (await p.locator('#best').count()) { await p.click('#best'); const bank = p.locator('#bank'); if (!(await bank.isDisabled()) && (+(await bank.innerText()).replace(/\D/g, '') >= 350 || (await p.locator('.notice').count()))) await bank.click(); else await p.click('#roll'); } else await p.click('#roll'); await p.waitForFunction(() => !document.querySelector('.shake') && !document.querySelector('#roll:disabled:not([data-x])') || document.querySelector('#best'), null, { timeout: 5000 }).catch(() => {}); } } await a.waitForTimeout(60); }
  const boards = []; for (const p of ps) { await p.waitForSelector('#again', { timeout: 12000 }); boards.push((await p.locator('.scores .pts').allInnerTexts()).join()); } assert.equal(new Set(boards).size, 1);
  await Promise.all([ps[0].click('#again'), ps[1].click('#again')]); await Promise.all(ps.slice(0, 2).map((p) => p.waitForFunction(() => document.querySelector('.tray') && !document.querySelector('#again')))); assert.equal(ps[0].url(), ps[1].url()); for (const p of ps) assert.deepEqual(p.errors, []); return moves; };
test('three phones, a whole game, in Node', T, async () => { const s = await site(); console.log('moves', await whole(s.url), 'calls', s.calls); s.close(); });
test('three phones, a whole game, on the real Cloudflare runtime', { ...T, skip: !process.env.CF_URL }, async () => { console.log('moves', await whole(process.env.CF_URL)); });

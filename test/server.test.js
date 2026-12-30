// The server and its SQL, with no browser.
const test = require('node:test'), assert = require('node:assert/strict');
const { site } = require('./site.js');
const DAY = 24 * 3600e3, O = { name: 'Ann', target: 10000, open: 750 };
const rows = (s, t) => s.sql.prepare('SELECT COUNT(*) AS n FROM ' + t).get().n;

test('the number of games stays right, and seats follow the players', async () => {
  const s = await site(), { id } = s.core.create('a', O); s.core.act('b', id, { do: 'join', name: 'Ben' });
  assert.equal(s.db.count(), 1); assert.equal(rows(s, 'seats'), 2); assert.equal(s.core.list('b').games.length, 1);
  s.core.act('b', id, { do: 'leave' }); assert.equal(rows(s, 'seats'), 1); assert.equal(s.core.list('b').games.length, 0);
  s.core.act('a', id, { do: 'leave' }); assert.equal(s.db.count(), 0); assert.equal(rows(s, 'games'), 0); assert.equal(rows(s, 'seats'), 0);
  s.db.del(id); assert.equal(s.db.count(), 0); s.close(); });

test('someone in the lobby of a game sees it in their list, and keeps one seat in the next', async () => {
  const s = await site(), { id } = s.core.create('a', O); s.core.act('b', id, { do: 'join', name: 'Ben' }); s.core.act('a', id, { do: 'start', rev: 2 }); const g = s.core.act('c', id, { do: 'join', name: 'Cy', rev: 1 }).g;
  assert.throws(() => s.core.act('d', id, { do: 'join', name: ' ' }), (e) => e.code === 'name'); assert.equal(s.core.list('c').games[0].g.waiting[0].name, 'Cy'); assert.deepEqual(s.core.look('c'), { name: 'Cy', games: 1 }); assert.equal(rows(s, 'seats'), 3);
  assert.equal(s.core.read(id, g.rev, 0, 0).g.hall, 1); assert.deepEqual(s.core.read(id, g.rev, 0, 1), { same: true }); assert.deepEqual(s.core.read(id, g.rev, 0), { same: true }, 'a page from before the lobby is not told over and over');
  s.core.act('c', id, { do: 'leave' }); assert.equal(rows(s, 'seats'), 2); s.core.act('c', id, { do: 'join', name: 'Cy' }); s.core.act('b', id, { do: 'leave' }); s.core.act('b', id, { do: 'join', name: 'Ben' }); assert.equal(rows(s, 'seats'), 3);
  const next = s.core.act('a', id, { do: 'again' }).id; assert.deepEqual(s.db.get(next).players.map((p) => p.name), ['Ann', 'Cy', 'Ben']); assert.equal(s.core.act('c', id, { do: 'again' }).id, next); assert.equal(rows(s, 'seats'), 6); s.close(); });

test('deleting a game in the middle joins up the games on either side of it', async () => {
  const s = await site(), a = s.core.create('a', O).id; s.core.act('b', a, { do: 'join', name: 'Ben' }); s.core.act('a', a, { do: 'start', rev: 2 }); const next = (id) => { s.core.act('a', id, { do: 'draw' }); return s.core.act('a', id, { do: 'again' }).id; }, b = next(a), c = next(b);
  s.core.act('a', b, { do: 'delete' }); assert.equal(s.db.get(a).next, c); assert.equal(s.db.get(c).prev, a); s.core.act('a', c, { do: 'draw' }); s.core.act('a', c, { do: 'delete' }); assert.equal(s.db.get(a).next, null); s.close(); });

test('cleaning takes old games and games that never started, and leaves the rest', async () => {
  const s = await site(), at = (days) => { s.skew = days * DAY; }, start = (id) => { s.core.act('b', id, { do: 'join', name: 'B' }); s.core.act('a', id, { do: 'start', rev: 2 }); };
  const old = s.core.create('a', O).id; start(old); at(100); const kept = s.core.create('a', O).id; start(kept); const never = s.core.create('a', O).id; at(113); const waiting = s.core.create('a', O).id;
  s.db.clean(s.core.cutoffs()); assert.equal(s.db.count(), 4); at(115); s.db.clean(s.core.cutoffs()); assert.equal(s.db.get(never), null); assert.ok(s.db.get(waiting)); assert.equal(s.db.count(), 3);
  at(181); s.db.clean(s.core.cutoffs()); assert.equal(s.db.get(old), null); assert.ok(s.db.get(kept)); assert.equal(s.db.count(), 1); assert.equal(rows(s, 'seats'), 2); s.close(); });

test('one address can only make so many games in an hour, one person only so many at once', async () => {
  const s = await site(); for (let i = 0; i < 40; i++) s.core.create('p' + i, O, '1.2.3.4');
  assert.throws(() => s.core.create('new', O, '1.2.3.4'), (e) => e.code === 'slow'); s.core.create('new', O, '5.6.7.8'); s.skew = 3600e3; s.core.create('new2', O, '1.2.3.4'); assert.equal(rows(s, 'makers'), 2); s.db.clean(s.core.cutoffs()); assert.equal(rows(s, 'makers'), 1);
  const { address } = await import('../server/core.mjs'), at = (ip) => address(new Request('http://x', { headers: { 'cf-connecting-ip': ip } })); assert.equal(at('9.8.7.6'), '9.8.7.6'); assert.equal(at('2001:db8::1:1:1:1'), '2001:db8:0:0'); assert.equal(at('2001:db8::2:1:1:1'), '2001:db8:0:0'); assert.equal(at('2001:0db8:1:2:3:4:5:6'), '2001:db8:1:2'); assert.equal(at('::1'), '0:0:0:0');
  for (let i = 0; i < 40; i++) s.core.create('busy', O, 'x' + i); assert.throws(() => s.core.create('busy', O, 'y'), (e) => e.code === 'many');
  s.sql.exec('UPDATE total SET n = 20000'); assert.throws(() => s.core.create('late', O, 'z'), (e) => e.code === 'room'); s.close(); });

test('a big body is refused after the first bit of it', async () => {
  const { handle } = await import('../server/core.mjs'), s = await site(); let sent = 0;
  const body = new ReadableStream({ pull(c) { sent++; c.enqueue(new Uint8Array(1000)); if (sent > 5000) c.close(); } });
  const r = await handle(new Request('http://x/api/games', { method: 'POST', headers: { 'content-type': 'application/json' }, body, duplex: 'half' }), s.core); assert.equal(r.status, 413); assert.ok(sent < 10, 'read ' + sent);
  const me = async (b) => { const q = await handle(new Request('http://x/api/me', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }), s.core); return [q.status, await q.json(), q.headers.get('set-cookie')]; };
  assert.deepEqual(await me({ key: 'a'.repeat(32), look: true }), [200, { name: '', games: 0 }, null]); assert.match((await me({ key: 'a'.repeat(32) }))[2], /farkle=a{32}; .*HttpOnly/);
  assert.equal(JSON.parse(await (await handle(new Request('http://x/api/games', { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'farkle=' + 'b'.repeat(32) }, body: JSON.stringify({ ...O, name: 'Zoë' }) }), s.core)).text()).id.length, 8); s.close(); });

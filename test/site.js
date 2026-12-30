// Runs the real server code in Node with games in memory, so tests can choose the dice and the clock.
const http = require('http'), fs = require('fs'), path = require('path');
const PAGE = path.join(__dirname, '../page');
exports.site = async () => {
  const { createCore, handle } = await import('../server/core.mjs');
  const { createDb } = await import('../server/db.mjs'), { DatabaseSync } = require('node:sqlite'), sql = new DatabaseSync(':memory:');
  const db = createDb((q, ...a) => sql.prepare(q).all(...a), (fn) => { sql.exec('SAVEPOINT s'); try { const r = fn(); sql.exec('RELEASE s'); return r; } catch (e) { sql.exec('ROLLBACK TO s; RELEASE s'); throw e; } });
  const games = { get: (id) => JSON.stringify(db.get(id)) }, s = { sent: [], status: 201, games, db, sql, dice: [], skew: 0, lag: 0, calls: 0 };
  const core = createCore(db, { die: () => s.dice.shift() ?? 1 + Math.floor(Math.random() * 6), random: () => 0, send: async (sub, note) => { s.sent.push({ to: sub.endpoint, ...note }); return { status: s.status, why: '' }; }, now: () => Date.now() + s.skew }); s.core = core;
  const srv = http.createServer(async (q, r) => { const u = new URL(q.url, 'http://' + q.headers.host);
    if (u.pathname.startsWith('/api/')) { s.calls++; const b = []; for await (const c of q) b.push(c); if (s.lag) await new Promise((k) => setTimeout(k, s.lag)); const res = await handle(new Request(u, { method: q.method, headers: q.headers, body: q.method === 'POST' ? Buffer.concat(b) : undefined }), core); if (s.drop) { s.drop--; return q.socket.destroy(); } r.writeHead(res.status, Object.fromEntries(res.headers)); return r.end(await res.text()); }
    const p = path.join(PAGE, u.pathname === '/' ? 'index.html' : u.pathname); if (!fs.existsSync(p)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
  await new Promise((k) => srv.listen(0, '127.0.0.1', k)); s.url = `http://127.0.0.1:${srv.address().port}/`; s.close = () => { srv.closeAllConnections(); srv.close(); };
  return s;
};
exports.phone = async (br, url, hash = '', opt = {}) => { const ctx = await br.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'], ...opt }); await ctx.route(/fonts\.g/, (r) => r.abort()); const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(String(e.stack || e))); await p.goto(url + (hash ? '#' + hash : '')); return p; };

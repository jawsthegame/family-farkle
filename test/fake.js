// A stand-in for the page's shared database, one per test, with separate browsers as separate people.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const PAGE = path.join(__dirname, '../page');
exports.serve = () => new Promise((ok) => { const s = http.createServer((q, r) => { const f = q.url.split(/[?#]/)[0], p = path.join(PAGE, f === '/' ? 'index.html' : f);
  if (!fs.existsSync(p)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }); r.end(fs.readFileSync(p)); }).listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })); });
exports.browser = () => chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--no-sandbox', '--headless=new'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
exports.world = () => {
  const docs = new Map(), leases = new Map(), pages = new Set(); let ver = 0;
  const w = { docs, lag: [5, 40], fail: null, writes: 0, refused: 0 };
  const push = (p) => { for (const pg of pages) pg.evaluate((x) => window.__push?.(x), p).catch(() => {}); };
  w.op = async (who, op, p, arg) => {
    await wait(w.lag[0] + Math.random() * (w.lag[1] - w.lag[0]));
    if (w.fail?.(who, op, p)) return { err: 'unavailable' };
    if (['acquire', 'set', 'delete'].includes(op) && who.level === 'view') { w.refused++; return { err: 'invalid_argument' }; }
    if (op === 'get') return { data: docs.get(p) ?? null };
    if (op === 'list') return { data: [...docs].filter(([k]) => k.startsWith(p + '/')).map(([k, v]) => [k.slice(p.length + 1), v]) };
    if (op === 'acquire') { const l = leases.get(p), now = Date.now(); if (l && l.until > now && l.holder !== arg.holder) return { data: { acquired: false, expiresAt: new Date(l.until).toISOString() } };
      leases.set(p, { holder: arg.holder, until: now + arg.ttlMs }); return { data: { acquired: true, version: ++ver } }; }
    if (op === 'set') { docs.set(p, arg); w.writes++; push(p); return {}; }
    if (op === 'delete') { docs.delete(p); push(p); return {}; }
  };
  w.person = async (browser, url, who, { hash = '', width = 390, height = 760, nodb = false, storage } = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, reducedMotion: 'reduce', storageState: storage });
    await ctx.route(/fonts\.g/, (r) => r.abort());
    await ctx.exposeFunction('__op', (op, p, arg) => w.op(who, op, p, arg));
    await ctx.addInitScript(([id, nodb, level]) => {
      const subs = new Set(), call = async (...a) => { const r = await window.__op(...a); if (r.err) throw { code: r.err, message: r.err }; return r.data; };
      const snap = (id, d) => ({ id, exists: !!d, data: () => d ?? undefined, metadata: { fromCache: false, hasPendingWrites: false } });
      window.__push = (p) => subs.forEach((s) => s(p));
      const sub = (match, load, cb) => { let dead = false; const f = async (p) => { if (p && !match(p)) return; const v = await load().catch(() => null); if (v && !dead) cb(v); }; subs.add(f); f(); return () => { dead = true; subs.delete(f); }; };
      const doc = (p) => ({ id: p.split('/').pop(), get: async () => snap(p, await call('get', p)), set: (d) => call('set', p, JSON.parse(JSON.stringify(d))), delete: () => call('delete', p), acquire: (o) => call('acquire', p, o),
        onSnapshot: (cb) => sub((q) => q === p, async () => snap(p, await call('get', p)), cb) });
      const coll = (p) => { const q = { doc: (i) => doc(p + '/' + i), orderBy: () => q, limit: () => q, onSnapshot: (cb) => sub((x) => x.startsWith(p + '/'), async () => { const docs = (await call('list', p)).map(([i, d]) => snap(i, d)).sort((a, b) => b.data().updated - a.data().updated); return { docs, metadata: { fromCache: false } }; }, cb) }; return q; };
      window.claude = { use: async (n) => nodb ? null : n === 'db' ? { doc, collection: coll } : n === 'user' ? { id: async () => id, can: async () => (level === 'view' ? false : level === 'unknown' ? null : true) } : null };
    }, [who.id, nodb, who.shown ?? who.level ?? 'interact']);
    const page = await ctx.newPage(); page.errors = [];
    page.on('pageerror', (e) => page.errors.push(String(e.stack || e))); page.on('console', (m) => m.type() === 'error' && !/ERR_FAILED/.test(m.text()) && page.errors.push(m.text()));
    pages.add(page); page.on('close', () => pages.delete(page));
    await page.goto(url + (hash ? '#' + hash : ''));
    return page;
  };
  return w;
};
// Rig the dice of one browser: the next faces come from this list, then random again.
exports.rig = (page, faces) => page.evaluate((f) => { const q = [...String(f)].map(Number), real = crypto.getRandomValues.bind(crypto); crypto.getRandomValues = (a) => { if (a.length === 1 && q.length) { a[0] = q.shift() - 1; return a; } return real(a); }; }, faces);

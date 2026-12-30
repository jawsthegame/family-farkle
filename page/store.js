/* Where games are kept. Both stores have the same calls, so the game can move to another host by writing a third one.
     create({ name, target, open }) -> id      move(id, rev, who, cmd) -> game      watch(id, cb) -> stop      list(cb) -> stop
   move() is the only way a game changes. It refuses if the game moved on since the player last saw it. */
(function (root) {
  const F = root.Farkle, { GameError } = F;
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const int = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
  const LETTERS = 'bcdfghjkmnpqrstvwxz';
  const newId = () => Array.from(root.crypto.getRandomValues(new Uint8Array(6)), (n) => LETTERS[n % LETTERS.length]).join('');
  const stale = () => new GameError('stale', 'The game moved on. Here is where it stands now.');

  // Shared rows can hold anything, so only draw the ones that look like a game.
  function sane(g) {
    try {
      const n = g.players.length, size = F.sizeOf(g), dice = (t) => t.dice.length === size && t.dice.every((d) => int(d, 1, 6)) && t.kept.length === size && (!t.held || (Array.isArray(t.held) && t.held.length === size));
      return g.v === 1 && int(g.rev, 1, 1e9) && ['lobby', 'playing', 'over'].includes(g.status) && int(n, 1, 8)
        && g.players.every((p) => typeof p.id === 'string' && typeof p.name === 'string' && int(p.score, 0, 1e9))
        && [5, 6].includes(size) && int(g.rules.target, 1, 1e6) && int(g.rules.open, 0, 1e5) && Array.isArray(g.log)
        && g.log.every((e) => int(e.p, 0, n - 1)) && Number.isFinite(g.updated)
        && (g.status !== 'playing' || (int(g.turn.p, 0, n - 1) && int(g.turn.pts, 0, 1e9) && (!g.turn.dice || dice(g.turn))))
        && (!g.last || (int(g.last.p, 0, n - 1) && dice(g.last)))
        && (!g.chat || (Array.isArray(g.chat) && g.chat.length <= 200 && g.chat.every((m) => typeof m.name === 'string' && typeof m.text === 'string' && m.text.length <= 400 && Number.isFinite(m.at) && int(m.k, 0, 1e9) && (!m.fx || (typeof m.fx === 'string' && m.fx.length <= 20))))) && (g.talk === undefined || int(g.talk, 0, 1e9))
        && (!g.waiting || (Array.isArray(g.waiting) && g.waiting.length <= 8 && g.waiting.every((p) => typeof p.id === 'string' && typeof p.name === 'string'))) && (g.hall === undefined || int(g.hall, 0, 1e9))
        && (!g.reel || (Array.isArray(g.reel) && g.reel.length <= 100 && g.reel.every((s) => int(s.r, 1, 1e9) && int(s.p, 0, n - 1) && ['roll', 'farkle', 'bank'].includes(s.k) && /^[1-6]+$/.test(s.d) && s.d.length === size && /^[kh.]+$/.test(s.m) && s.m.length === size && int(s.n, 0, 1e9))))
        && [g.next, g.prev].every((x) => !x || /^[a-z]{4,12}$/.test(x));
    } catch { return false; }
  }

  // Inside claude.ai: the page's own shared database.
  function claudeStore(db, me) {
    const tab = 'tab_' + newId() + newId();
    const ref = (id) => db.doc('games/' + id);

    // One writer at a time: take a short lease, read the game fresh, change it, save it.
    // This page's own changes wait for each other, since the lease can't tell them apart.
    let line = Promise.resolve();
    const locked = (id, work) => { const mine = line.then(() => change(id, work)); line = mine.catch(() => {}); return mine; };
    async function change(id, work) {
      const doc = ref(id), until = Date.now() + 9000;
      for (;;) {
        const got = await doc.acquire({ holder: tab, ttlMs: 2000 });
        if (got.acquired) break;
        if (Date.now() > until) throw new GameError('busy', 'Someone else is saving. Try again in a moment.');
        await sleep(250 + Math.random() * 250);
      }
      const t0 = Date.now(), snap = await doc.get(), g = snap.exists ? copy(snap.data()) : null;
      if (snap.metadata && snap.metadata.fromCache) throw new GameError('offline', 'Could not reach the game. Check your connection and try again.');
      if (!g || !sane(g)) throw new GameError('gone', 'This game no longer exists.');
      const next = await work(g);
      if (Date.now() - t0 > 1200) {
        // Slow connection: make sure the lease is still ours and nothing changed before saving.
        const again = await doc.acquire({ holder: tab, ttlMs: 2000 });
        const now = again.acquired && (await doc.get());
        if (!now || !now.exists || now.data().rev !== g.rev || (now.data().talk || 0) !== (g.talk || 0) || (now.data().hall || 0) !== (g.hall || 0)) throw stale();
      }
      if (next.status === 'gone') await doc.delete(); else await doc.set(next);
      return next;
    }

    return {
      kind: 'online',
      async create(o) {
        const id = newId();
        await ref(id).set(F.create({ ...o, id: me, now: Date.now() }));
        return id;
      },
      move: (id, rev, who, cmd) => locked(id, (g) => { if (!F.anyRev(cmd) && g.rev !== rev) throw stale(); return F.apply(g, who, cmd, Date.now()); }),
      // The first person to ask makes the new game. Everyone after that is sent to the same one.
      async rematch(id) {
        let next;
        await locked(id, async (g) => {
          if (g.next && (await ref(g.next).get()).exists) { next = g.next; return g; }
          const fresh = F.rematch(g, me, Date.now(), Math.floor(Math.random() * F.nextUp(g).length));
          next = newId();
          await ref(next).set({ ...fresh, prev: id });
          return { ...g, next, rev: g.rev + 1 };
        });
        return next;
      },
      async remove(id) {
        const snap = await ref(id).get(), { prev = null, next = null } = snap.exists && sane(snap.data()) ? snap.data() : {};
        await ref(id).delete();
        // The game before this one now points at the game after it. Without one, its lobby opens again.
        const after = !!prev && !!next && (await ref(next).get()).exists;
        if (prev) await locked(prev, (g) => (g.next === id ? { ...g, next: after ? next : null, rev: g.rev + 1 } : g)).catch(() => {});
        if (after) await locked(next, (g) => (g.prev === id ? { ...g, prev } : g)).catch(() => {});
      },
      watch: (id, cb, fail) => ref(id).onSnapshot((s) => {
        if (!s.exists) { if (!s.metadata.fromCache) cb(null); return; }
        if (sane(s.data())) cb(s.data());
      }, fail),
      list: (cb, fail) => db.collection('games').orderBy('updated', 'desc').limit(80).onSnapshot((s) => {
        cb(s.docs.filter((d) => d.exists && sane(d.data())).map((d) => ({ id: d.id, g: d.data() })), s.metadata.fromCache);
      }, fail),
    };
  }

  // One game kept in this browser, for passing one phone around.
  function phoneStore() {
    const KEY = 'farkle.phone.v1';
    let mem = null;
    const read = () => {
      try { const g = JSON.parse(localStorage.getItem(KEY)); return g && sane(g) ? g : mem; } catch { return mem; }
    };
    const write = (g) => { mem = g; try { if (g) localStorage.setItem(KEY, JSON.stringify(g)); else localStorage.removeItem(KEY); } catch { /* kept in memory */ } };
    return {
      kind: 'phone',
      read,
      async create({ names, target, open }) {
        const now = Date.now();
        let g = F.create({ id: 'p0', name: names[0], target, open, now });
        names.slice(1).forEach((n, i) => { g = F.join(g, 'p' + (i + 1), n, now); });
        write(F.start(g, 'p0', now, 0));
        return 'phone';
      },
      async move(id, rev, who, cmd) {
        const g = read();
        if (!g) throw new GameError('gone', 'This game no longer exists.');
        if (!F.anyRev(cmd) && g.rev !== rev) throw stale();
        const next = F.apply(g, who, cmd, Date.now());
        write(next);
        return next;
      },
      async rematch() { const g = read(); write(F.rematch(g, F.active(g)[0].id, Date.now(), Math.floor(Math.random() * F.active(g).length))); return 'phone'; },
      async remove() { write(null); },
    };
  }

  // On its own site: the server keeps the games, rolls the dice and checks whose turn it is.
  function siteStore() {
    async function call(path, body) {
      let r, d;
      try {
        const signal = AbortSignal.timeout?.(8000); // a phone that slept can leave a request hanging for good
        r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal } : { cache: 'no-store', signal });
        d = await r.json();
      } catch { throw { code: 'unavailable' }; }
      if (r.ok) return d;
      if (d && d.code) throw new GameError(d.code, d.message);
      throw { code: 'unavailable' };
    }
    // Ask again every second or so while something is happening, less often when it has been quiet for a while.
    function poll(ask) {
      let dead = false, timer = 0, quiet = 0, asking = false;
      const run = async () => {
        clearTimeout(timer);
        if (dead || asking) return;
        if (!document.hidden) { asking = true; try { quiet = (await ask()) ? 0 : quiet + 1; } catch { quiet += 3; } asking = false; }
        if (!dead) timer = setTimeout(run, document.hidden ? 60000 : quiet < 8 ? 1500 : quiet < 60 ? 2500 : 6000);
      };
      const wake = () => { if (!document.hidden) { quiet = 0; run(); } };
      document.addEventListener('visibilitychange', wake);
      run();
      return () => { dead = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); };
    }
    return {
      kind: 'site',
      hello: () => call('me'),
      takeSeat: (key) => call('me', { key }),
      look: (key) => call('me', { key, look: true }), // whose link it is, without becoming them
      mine: async () => (await call('games')).games,
      async create(o) { return (await call('games', o)).id; },
      async move(id, rev, who, cmd) { return (await call('games/' + id, { ...cmd, rev })).g; },
      async rematch(id) { return (await call('games/' + id, { do: 'again' })).id; },
      remove: (id) => call('games/' + id, { do: 'delete' }),
      pushKey: async () => (await call('push')).key,
      phone: (o) => call('push', o), // this phone wants notifications ({ sub }) or no longer does ({ off })
      watch(id, cb) {
        let rev = 0, talk = 0, hall = 0;
        return poll(async () => {
          let d;
          try { d = await call(`games/${id}?rev=${rev}&talk=${talk}&hall=${hall}`); } catch (e) { if (e.code === 'gone') { cb(null); return false; } throw e; }
          if (d.same || !sane(d.g)) return false;
          rev = d.g.rev; talk = d.g.talk || 0; hall = d.g.hall || 0; cb(d.g); return true;
        });
      },
      list(cb) {
        let was = '';
        return poll(async () => { const d = await call('games'), now = JSON.stringify(d.games.map((x) => [x.id, x.g.rev, x.g.talk, x.g.hall])); cb(d.games.filter((x) => sane(x.g)), false); const changed = now !== was; was = now; return changed; });
      },
    };
  }

  root.FarkleStore = { claudeStore, phoneStore, siteStore, sane };
})(globalThis);

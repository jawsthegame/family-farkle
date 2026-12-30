/* The games in SQL. `run(query, ...values)` gives back rows, and `together(fn)` makes several writes count as one.
   Cloudflare's SQLite and Node's both fit, so the tests use these same queries. */
export const CLEAN_BATCH = 5000;
export function createDb(run, together) {
  run('CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, game TEXT NOT NULL, updated INTEGER NOT NULL, lobby INTEGER NOT NULL)');
  run('CREATE TABLE IF NOT EXISTS seats (person TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (person, id))');
  run('CREATE INDEX IF NOT EXISTS seats_id ON seats (id)');
  // How many games there are, kept as one number, because counting them would read every game each time.
  run('CREATE TABLE IF NOT EXISTS total (one INTEGER PRIMARY KEY, n INTEGER NOT NULL)');
  run('INSERT OR IGNORE INTO total (one, n) VALUES (1, 0)');
  // New games per internet address this hour. Emptied by the daily clean.
  run('CREATE TABLE IF NOT EXISTS makers (address TEXT PRIMARY KEY, hour INTEGER NOT NULL, n INTEGER NOT NULL)');
  // Phones that asked for a note when it's their turn, notes waiting to go out, and the keys to send them with.
  run('CREATE TABLE IF NOT EXISTS phones (endpoint TEXT PRIMARY KEY, person TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, site TEXT NOT NULL, made INTEGER NOT NULL)');
  run('CREATE INDEX IF NOT EXISTS phones_person ON phones (person)');
  run('CREATE TABLE IF NOT EXISTS notes (person TEXT NOT NULL, id TEXT NOT NULL, since INTEGER NOT NULL, due INTEGER NOT NULL, began INTEGER NOT NULL, PRIMARY KEY (person, id))');
  run('CREATE TABLE IF NOT EXISTS kept (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const has = (id) => run('SELECT 1 FROM games WHERE id = ?', id).length > 0;
  const del = (id) => together(() => {
    if (!has(id)) return;
    run('DELETE FROM games WHERE id = ?', id);
    run('DELETE FROM seats WHERE id = ?', id);
    run('UPDATE total SET n = n - 1 WHERE one = 1');
  });
  return {
    get: (id) => { const r = run('SELECT game FROM games WHERE id = ?', id)[0]; return r ? JSON.parse(r.game) : null; },
    put: (id, g) => together(() => {
      if (!has(id)) run('UPDATE total SET n = n + 1 WHERE one = 1');
      run('INSERT OR REPLACE INTO games (id, game, updated, lobby) VALUES (?, ?, ?, ?)', id, JSON.stringify(g), g.updated, g.status === 'lobby' ? 1 : 0);
      const now = [...g.players.filter((p) => !p.left), ...(g.waiting || [])].map((p) => p.id), was = run('SELECT person FROM seats WHERE id = ?', id).map((r) => r.person);
      for (const p of now) if (!was.includes(p)) run('INSERT INTO seats (person, id) VALUES (?, ?)', p, id);
      for (const p of was) if (!now.includes(p)) run('DELETE FROM seats WHERE person = ? AND id = ?', p, id);
    }),
    del,
    gamesOf: (p) => run('SELECT g.id, g.game FROM seats s JOIN games g ON g.id = s.id WHERE s.person = ? ORDER BY g.updated DESC LIMIT 60', p).map((r) => ({ id: r.id, g: JSON.parse(r.game) })),
    count: () => run('SELECT n FROM total WHERE one = 1')[0].n,
    tally: (address, hour) => together(() => {
      const r = run('SELECT hour, n FROM makers WHERE address = ?', address)[0], n = r && r.hour === hour ? r.n + 1 : 1;
      run('INSERT OR REPLACE INTO makers (address, hour, n) VALUES (?, ?, ?)', address, hour, n);
      return n;
    }),
    phonesOf: (p) => run('SELECT * FROM phones WHERE person = ? ORDER BY made DESC', p),
    addPhone: (person, { endpoint, p256dh, auth, site }, now, most) => together(() => {
      run('INSERT OR REPLACE INTO phones (endpoint, person, p256dh, auth, site, made) VALUES (?, ?, ?, ?, ?, ?)', endpoint, person, p256dh, auth, site, now);
      for (const r of run('SELECT endpoint FROM phones WHERE person = ? ORDER BY made DESC', person).slice(most)) run('DELETE FROM phones WHERE endpoint = ?', r.endpoint);
    }),
    dropPhone: (endpoint) => { run('DELETE FROM phones WHERE endpoint = ?', endpoint); },
    addNote: (person, id, since, due, began) => { run('INSERT OR REPLACE INTO notes (person, id, since, due, began) VALUES (?, ?, ?, ?, ?)', person, id, since, due, began ? 1 : 0); },
    nextNote: () => { const r = run('SELECT MIN(due) AS due FROM notes')[0]; return r && r.due; },
    // Taken off the list as they are read, so a note never goes out twice.
    takeNotes: (now, most) => together(() => { const all = run('SELECT person, id, since, began FROM notes WHERE due <= ? ORDER BY due LIMIT ?', now, most); for (const n of all) run('DELETE FROM notes WHERE person = ? AND id = ?', n.person, n.id); return all; }),
    keep: (name, value) => { run('INSERT OR REPLACE INTO kept (name, value) VALUES (?, ?)', name, JSON.stringify(value)); return value; },
    kept: (name) => { const r = run('SELECT value FROM kept WHERE name = ?', name)[0]; return r ? JSON.parse(r.value) : null; },
    // Removes old games, a batch at a time. True if there may be more to do.
    clean({ played, lobby, hour }) {
      run('DELETE FROM makers WHERE hour < ?', hour);
      const old = run('SELECT id FROM games WHERE updated < ? OR (lobby = 1 AND updated < ?) LIMIT ?', played, lobby, CLEAN_BATCH);
      for (const r of old) del(r.id);
      return old.length === CLEAN_BATCH;
    },
  };
}

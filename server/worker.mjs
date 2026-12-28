/* Farkle on Cloudflare: the page is served as static files, and one Durable Object holds every game. */
import { DurableObject } from 'cloudflare:workers';
import { createCore, handle } from './core.mjs';

export class Table extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, game TEXT NOT NULL, updated INTEGER NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS seats (person TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (person, id))');
    sql.exec('CREATE INDEX IF NOT EXISTS seats_id ON seats (id)');
    const one = (q, ...a) => sql.exec(q, ...a).toArray()[0];
    const db = {
      get: (id) => { const r = one('SELECT game FROM games WHERE id = ?', id); return r ? JSON.parse(r.game) : null; },
      put(id, g) {
        ctx.storage.transactionSync(() => {
          sql.exec('INSERT OR REPLACE INTO games (id, game, updated) VALUES (?, ?, ?)', id, JSON.stringify(g), g.updated);
          const now = g.players.filter((p) => !p.left).map((p) => p.id), was = sql.exec('SELECT person FROM seats WHERE id = ?', id).toArray().map((r) => r.person);
          for (const p of now) if (!was.includes(p)) sql.exec('INSERT INTO seats (person, id) VALUES (?, ?)', p, id);
          for (const p of was) if (!now.includes(p)) sql.exec('DELETE FROM seats WHERE person = ? AND id = ?', p, id);
        });
      },
      del(id) { ctx.storage.transactionSync(() => { sql.exec('DELETE FROM games WHERE id = ?', id); sql.exec('DELETE FROM seats WHERE id = ?', id); }); },
      gamesOf: (p) => sql.exec('SELECT g.id, g.game FROM seats s JOIN games g ON g.id = s.id WHERE s.person = ? ORDER BY g.updated DESC LIMIT 60', p).toArray().map((r) => ({ id: r.id, g: JSON.parse(r.game) })),
      count: () => one('SELECT COUNT(*) AS n FROM games').n,
    };
    this.core = createCore(db);
    this.old = () => { for (const r of sql.exec('SELECT id FROM games WHERE updated < ? LIMIT 200', this.core.cutoff()).toArray()) db.del(r.id); };
    ctx.blockConcurrencyWhile(async () => { if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + 24 * 3600 * 1000); });
  }
  fetch(req) { return handle(req, this.core); }
  async alarm() { this.old(); await this.ctx.storage.setAlarm(Date.now() + 24 * 3600 * 1000); }
}

export default {
  fetch(req, env) {
    if (new URL(req.url).pathname.startsWith('/api/')) return env.TABLE.get(env.TABLE.idFromName('family')).fetch(req);
    return env.ASSETS.fetch(req);
  },
};

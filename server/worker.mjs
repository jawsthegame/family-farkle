/* Farkle on Cloudflare: the page is served as static files, and one Durable Object holds every game. */
import { DurableObject } from 'cloudflare:workers';
import { createCore, handle } from './core.mjs';
import { createDb } from './db.mjs';

const DAY = 24 * 3600 * 1000;

export class Table extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.db = createDb((q, ...a) => ctx.storage.sql.exec(q, ...a).toArray(), (fn) => ctx.storage.transactionSync(fn));
    this.core = createCore(this.db);
    ctx.blockConcurrencyWhile(async () => { if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + DAY); });
  }
  fetch(req) { return handle(req, this.core); }
  async alarm() {
    const more = this.db.clean(this.core.cutoffs());
    await this.ctx.storage.setAlarm(Date.now() + (more ? 60 * 1000 : DAY));
  }
}

export default {
  fetch(req, env) {
    if (new URL(req.url).pathname.startsWith('/api/')) return env.TABLE.get(env.TABLE.idFromName('family')).fetch(req);
    return env.ASSETS.fetch(req);
  },
};

/* Farkle on Cloudflare: the page is served as static files, and one Durable Object holds every game. */
import { DurableObject } from 'cloudflare:workers';
import { createCore, handle } from './core.mjs';
import { createDb } from './db.mjs';

const DAY = 24 * 3600 * 1000;

export class Table extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.db = createDb((q, ...a) => ctx.storage.sql.exec(q, ...a).toArray(), (fn) => ctx.storage.transactionSync(fn));
    this.core = createCore(this.db, { wake: () => ctx.waitUntil(this.plan()) });
    ctx.blockConcurrencyWhile(async () => { if (!(await ctx.storage.getAlarm())) await this.plan(); });
  }
  fetch(req) { return handle(req, this.core); }
  async alarm() {
    try {
      if (Date.now() >= this.cleanAt()) this.db.keep('clean', Date.now() + (this.db.clean(this.core.cutoffs()) ? 60 * 1000 : DAY));
      await this.core.sendNotes();
    } finally { await this.plan(); }
  }
  cleanAt() { return this.db.kept('clean') || this.db.keep('clean', Date.now() + DAY); }
  // There is one alarm, so it goes off for whichever comes first: the daily cleaning or the next note.
  plan() { return this.ctx.storage.setAlarm(Math.min(this.cleanAt(), this.db.nextNote() || Infinity)); }
}

export default {
  fetch(req, env) {
    if (new URL(req.url).pathname.startsWith('/api/')) return env.TABLE.get(env.TABLE.idFromName('family')).fetch(req);
    return env.ASSETS.fetch(req);
  },
};

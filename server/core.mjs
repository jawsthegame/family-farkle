/* The server side of Farkle: who is asking, whose turn it is, and the dice. It knows nothing about the web host.
   `db` needs: get(id), put(id, game), del(id), gamesOf(person), count(), all calls instant (no waiting in between),
   so two people acting at once are handled one after the other. */
import '../page/engine.js';
import * as push from './push.mjs';
const F = globalThis.Farkle;

const LETTERS = 'bcdfghjkmnpqrstvwxz';
const HOUR = 3600 * 1000, DAY = 24 * HOUR;
export const KEEP_DAYS = 180;      // games nobody touched for this long are removed
export const LOBBY_DAYS = 14;      // and games that never started, after this long
const MAX_OPEN = 40;               // unfinished games one person can be in
const MAX_GAMES = 20000;
const PER_HOUR = 40;               // new games from one internet address in an hour, so nobody can fill the place up
const MAX_PHONES = 5;              // phones one person gets notes on
const NOTE_WAIT = 12 * 1000;       // a note waits this long, and isn't sent if that person has looked at the game by then
const NOTE_BATCH = 20;
const NOTE_RETRY = 60 * 1000;      // one that couldn't be sent is tried again, until it is 10 minutes old
const MAX_BODY = 2000;             // bytes in one request

export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
export const isKey = (k) => typeof k === 'string' && /^[0-9a-f]{32}$/.test(k);
// The key stays in that person's cookie. Everyone else only ever sees this id, which can't be turned back into the key.
export async function personOf(key) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('farkle:' + key));
  return 'p_' + Array.from(new Uint8Array(h).slice(0, 9), (b) => b.toString(16).padStart(2, '0')).join('');
}
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => LETTERS[n % LETTERS.length]).join('');

export function createCore(db, { now = Date.now, die, random, wake = () => {}, send = push.send } = {}) {
  const no = (code, message) => { throw new F.GameError(code, message); };
  // Counts this try, so nobody gets past the limit by waiting for the server to fall asleep.
  const tooMany = (from) => db.tally(from, Math.floor(now() / HOUR)) > PER_HOUR;
  const load = (id) => (/^[a-z]{4,12}$/.test(id) && db.get(id)) || no('gone', 'This game no longer exists.');

  // ---- notes ----
  const looked = new Map(); // when each person last had each game on their screen. A page only asks while it is showing.
  const saw = (me, id) => { if (looked.size > 5000) looked.clear(); looked.set(me + ' ' + id, now()); };
  const turnOf = (g) => (g && g.status === 'playing' ? F.current(g).id : null);
  // After a move: whoever's turn it became, or everyone else in a game that just started, hears about it.
  function tell(before, g, me, id) {
    const turn = turnOf(g), began = g.status === 'playing' && (!before || before.status === 'lobby');
    const who = began ? F.active(g).map((p) => p.id) : turn && turn !== turnOf(before) ? [turn] : [];
    // Someone else put them on hold, or the last round started without them.
    for (const p of g.status === 'playing' && before ? g.players : []) if (p.hold && ((g.final && !before.final) || !before.players.some((q) => q.id === p.id && q.hold))) who.push(p.id);
    let any = false;
    for (const p of who) if (p !== me && db.phonesOf(p).length) { db.addNote(p, id, now(), now() + NOTE_WAIT, began); any = true; }
    if (any) wake(now() + NOTE_WAIT);
  }
  // What a note says, or null if there is nothing to say any more.
  function wording(g, p, began) {
    if (!g || g.status !== 'playing') return null;
    const cur = F.current(g), name = (i) => g.players[i].name, me = g.players.find((x) => x.id === p && !x.left);
    if (!me) return null;
    if (me.hold && g.final && !me.done) return { title: 'Last round in Farkle', body: 'You\'re on hold. Open the game and tap "I\'m back" before the others are done, or you\'re out.' };
    if (me.hold) return { title: "You're on hold in Farkle", body: 'Your turns are saved. Open the game and tap "I\'m back" when you can play.' + (me.done ? '' : ' If the game ends first, you\'re out.') };
    if (cur.id !== p) return began ? { title: 'Your Farkle game has started', body: g.log.length ? `It's ${cur.name}'s turn.` : `${cur.name} goes first.` } : null;
    if (g.turn.dice) return null; // already rolling
    const last = g.last, beat = F.toBeat(g), n = (x) => x.toLocaleString('en-US');
    const news = !last ? '' : last.k === 'farkle' ? `${name(last.p)} farkled${last.n ? ` and lost ${n(last.n)}` : ''}. ` : `${name(last.p)} banked ${n(last.n)}. `;
    return { title: "It's your turn in Farkle", body: news + (beat > 0 ? `${me.owed ? `These are your last ${me.owed + 1} turns` : 'This is your last turn'}, and ${n(beat)} or more takes the lead.` : g.log.length ? `You have ${n(me.score)}.` : 'You go first.') + (me.owed && !(beat > 0) ? ` You also get ${me.owed > 1 ? `${me.owed} catch-up turns` : 'a catch-up turn'}.` : '') };
  }
  const keys = async () => { const had = db.kept('push'); if (had) return had; const made = await push.newKeys(); return db.kept('push') || db.keep('push', made); };
  // The same pass is used again for some hours, since Apple doesn't want a new one each time.
  async function passFor(k, sub) {
    const aud = new URL(sub.endpoint).origin, name = `pass ${aud} ${sub.site}`, had = db.kept(name);
    if (had && now() - had.made < 6 * HOUR) return had.jwt;
    return db.keep(name, { jwt: await push.pass(k, aud, sub.site, now()), made: now() }).jwt;
  }

  return {
    saw,
    pushKey: async () => ({ key: (await keys()).pub }),
    async phone(me, { sub, off }, site) {
      if (off !== undefined) { if (db.phonesOf(me).some((p) => p.endpoint === off)) db.dropPhone(off); return { on: false }; }
      if (!push.goodSub(sub)) no('phone', 'This browser can\'t get notes from here.');
      db.addPhone(me, { endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, site }, now(), MAX_PHONES);
      return { on: true };
    },
    nextNote: () => db.nextNote(),
    // Sends the notes that are due. Someone who has looked at the game since doesn't need one.
    async sendNotes() {
      const jobs = [];
      for (const { person, id, since, began } of db.takeNotes(now(), NOTE_BATCH)) {
        const note = (looked.get(person + ' ' + id) || 0) > since ? null : wording(db.get(id), person, began);
        const phones = note ? db.phonesOf(person) : [];
        if (phones.length) jobs.push({ person, id, since, began, phones, note: { ...note, id } });
      }
      if (!jobs.length) return 0;
      const k = await keys();
      const one = async (sub, note) => {
        try {
          const { status, why } = await send(sub, note, { keys: k, jwt: await passFor(k, sub), topic: note.id });
          if (status < 300) return 'sent';
          if (status === 404 || status === 410) { db.dropPhone(sub.endpoint); return 'off'; } // turned off on that phone
          console.error('note not sent', new URL(sub.endpoint).hostname, status, why);
          return status === 429 || status >= 500 ? 'later' : 'no';
        } catch (e) { console.error('note not sent', new URL(sub.endpoint).hostname, String(e)); return 'later'; }
      };
      await Promise.all(jobs.map(async (j) => {
        const how = await Promise.all(j.phones.map((sub) => one(sub, j.note)));
        if (how.includes('later') && !how.includes('sent') && now() - j.since < 10 * 60 * 1000) db.addNote(j.person, j.id, j.since, now() + NOTE_RETRY, j.began);
      }));
      return jobs.length;
    },

    list: (me) => ({ games: db.gamesOf(me).map(({ id, g: { chat, reel, ...g } }) => ({ id, g })) }), // what was said, and the rolls to play back, only go with the game itself

    // A page from before there was a chat or a lobby doesn't say how far it has seen those (talk, hall), so it isn't told.
    read(id, rev, talk, hall) {
      const g = load(id);
      return g.rev === rev && (talk === undefined || (g.talk || 0) === talk) && (hall === undefined || (g.hall || 0) === hall) ? { same: true } : { g };
    },

    // Whose private link this is, so a page can ask before it becomes that person.
    look(person) {
      const mine = db.gamesOf(person), g = mine[0] && mine[0].g;
      return { name: g ? F.member(g, person).name : '', games: mine.length };
    },

    create(me, { name, target, open }, from = '') {
      if (![5000, 10000].includes(target) || ![0, F.OPEN].includes(open)) no('rules', 'Those rules are not on offer.');
      if (!F.cleanName(name)) no('name', 'Type your name first.');
      if (db.gamesOf(me).filter((x) => x.g.status !== 'over').length >= MAX_OPEN) no('many', 'You have a lot of games going. Finish or leave one first.');
      if (db.count() >= MAX_GAMES) no('room', 'There is no room for another game right now.');
      if (tooMany(from)) no('slow', 'That is a lot of new games. Try again in an hour.');
      const id = newId();
      db.put(id, F.create({ id: me, name, target, open, now: now() }));
      return { id };
    },

    act(me, id, cmd) {
      const g = load(id), t = now();
      if (cmd.do === 'again') {
        if (g.next && db.get(g.next)) return { id: g.next };
        const fresh = F.rematch(g, me, t, Math.floor((random || Math.random)() * F.nextUp(g).length)), next = newId();
        db.put(next, { ...fresh, prev: id });
        db.put(id, { ...g, next, rev: g.rev + 1 });
        tell(null, fresh, me, next);
        return { id: next };
      }
      if (cmd.do === 'delete') {
        if (g.host !== me) no('host', 'Only the person who made the game can delete it.');
        if (g.status === 'playing') no('playing', 'A game that is still going can be left, not deleted.');
        db.del(id);
        // The game before this one now points at the game after it. Without one, its lobby opens again.
        const before = g.prev && db.get(g.prev), after = g.next && db.get(g.next);
        if (before && before.next === id) db.put(g.prev, { ...before, next: after ? g.next : null, rev: before.rev + 1 });
        if (after && after.prev === id) db.put(g.next, { ...after, prev: before ? g.prev : null });
        return { gone: true };
      }
      if (!F.anyRev(cmd) && g.rev !== cmd.rev) no('stale', 'The game moved on. Here is where it stands now.');
      const { first, ...safe } = cmd; // who starts is the server's pick
      if (safe.do === 'join' && !F.cleanName(safe.name)) no('name', 'Type your name first.');
      const next = F.apply(g, me, safe, t, { die, random });
      if (next.status === 'gone') db.del(id); else db.put(id, next);
      saw(me, id); tell(g, next, me, id);
      return { g: next };
    },
    cutoffs: () => ({ played: now() - KEEP_DAYS * DAY, lobby: now() - LOBBY_DAYS * DAY, hour: Math.floor(now() / HOUR) }),
  };
}

const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra } });

// Reads a small body, and stops as soon as it turns out to be a big one.
async function small(req) {
  const from = req.body && req.body.getReader(), parts = [];
  for (let n = 0; from;) {
    const { done, value } = await from.read();
    if (done) break;
    n += value.length;
    if (n > MAX_BODY) { from.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
}
// The internet address asking. Newer addresses (IPv6) come in blocks, so the first half stands for the whole home.
export function address(req) {
  const ip = req.headers.get('cf-connecting-ip') || '';
  if (!ip.includes(':')) return ip;
  const [a, b] = ip.split('::').map((x) => (x ? x.split(':') : [])); // '::' stands for a run of zeros
  const all = b ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return all.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(':');
}

// One request in, one answer out. Used by the Cloudflare Worker and by the tests.
export async function handle(req, core) {
  const url = new URL(req.url), path = url.pathname.replace(/^\/api\//, '').split('/');
  const cookie = /(?:^|;\s*)farkle=([0-9a-f]{32})(?:;|$)/.exec(req.headers.get('cookie') || '');
  let key = cookie && cookie[1];
  const setKey = (k) => ({ 'set-cookie': `farkle=${k}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}` });
  try {
    let body = null;
    if (req.method === 'POST') {
      const from = req.headers.get('origin');
      if (from && from.replace(/^https?:\/\//, '') !== url.host) return json({ code: 'origin', message: 'That came from another site.' }, 403);
      if (!/^application\/json/.test(req.headers.get('content-type') || '')) return json({ code: 'type', message: 'Not understood.' }, 415);
      const text = await small(req);
      if (text === null) return json({ code: 'size', message: 'Too long.' }, 413);
      try { body = JSON.parse(text); } catch { /* below */ }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ code: 'body', message: 'Not understood.' }, 400);
    } else if (req.method !== 'GET') return json({ code: 'method', message: 'Not allowed.' }, 405);

    if (path[0] === 'me' && path.length === 1) {
      if (body) { // moving to another phone with your own private link
        if (!isKey(body.key)) return json({ code: 'key', message: 'That link does not work.' }, 400);
        if (body.look) return json(core.look(await personOf(body.key)));
        key = body.key;
      }
      key = key || newKey();
      return json({ me: await personOf(key), key }, 200, setKey(key)); // also keeps the cookie from running out
    }
    // What the phone needs to know to keep Farkle on its Home Screen. An iPhone gives the app there its own cookies, so it
    // starts from that person's own link and stays the same person. Others share the browser's cookies, so they don't get it:
    // Android would pass the link on to Google.
    if (path[0] === 'app' && path.length === 1 && !body) return json({ name: 'Farkle: Schratz edition', short_name: 'Farkle', id: '/', start_url: key && url.searchParams.has('own') ? '/#me-' + key : '/', scope: '/', display: 'standalone', background_color: '#0d6b72', theme_color: '#0d6b72', icons: [{ src: '/icon.png', sizes: '360x360', type: 'image/png' }] }, 200, { 'content-type': 'application/manifest+json' });
    if (path[0] === 'push' && path.length === 1) {
      if (!body) return json(await core.pushKey());
      if (!key) return json({ code: 'who', message: 'Reload the page and try again.' }, 401);
      return json(await core.phone(await personOf(key), body, url.origin));
    }
    if (path[0] === 'games' && path.length <= 2) {
      const seen = (k) => (url.searchParams.has(k) ? Number(url.searchParams.get(k)) : undefined);
      if (path.length === 2 && !body) {
        const news = core.read(path[1], seen('rev'), seen('talk'), seen('hall')); // stops here if there is no such game
        if (key) core.saw(await personOf(key), path[1]);
        return json(news);
      }
      if (!key) return json({ code: 'who', message: 'Reload the page and try again.' }, 401);
      const me = await personOf(key);
      if (path.length === 2) return json(core.act(me, path[1], body));
      return json(body ? core.create(me, body, address(req)) : core.list(me));
    }
    return json({ code: 'path', message: 'Nothing here.' }, 404);
  } catch (e) {
    if (e instanceof F.GameError) return json({ code: e.code, message: e.message }, e.code === 'gone' ? 404 : 409);
    console.error(e);
    return json({ code: 'broken', message: 'Something went wrong. Try again.' }, 500);
  }
}

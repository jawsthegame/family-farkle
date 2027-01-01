/* The screens. Rules live in engine.js and saving lives in store.js. */
{
  const F = Farkle, S = FarkleStore;
  const PAGE_URL = 'https://claude.ai/artifact/E3mdWkQZFSgerENPTWnqe1'; // the claude.ai copy's own link, used in its invites
  const app = document.getElementById('app'), live = document.getElementById('live');
  const phone = S.phoneStore();
  const site = !self.claude; // on its own website, not inside claude.ai
  const cameWith = location.hash.slice(1);
  let online = null, me = null, myKey = '';

  const mem = {}; // small things this browser remembers
  const recall = (k) => { try { return localStorage.getItem('farkle.' + k) ?? mem[k] ?? ''; } catch { return mem[k] ?? ''; } };
  const keep = (k, v) => { mem[k] = v; try { localStorage.setItem('farkle.' + k, v); } catch { /* memory only */ } };

  // The same, kept for each game: how far this phone has read, and who it has seen get on the board.
  const perGame = (k) => { try { const m = JSON.parse(recall(k)); return m && typeof m === 'object' ? m : {}; } catch { return {}; } };
  const keepFor = (k, id, v) => { const { [id]: was, ...rest } = perGame(k); if (JSON.stringify(was) !== JSON.stringify(v)) keep(k, JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-60), [id, v]]))); };

  const ui = {
    view: 'home', id: null, game: null, sel: [], net: 'wait', readOnly: false, games: null, late: false,
    busy: false, shake: false, msg: '', bad: false, sure: '', open: {}, drawn: 0, fresh: 0, copied: '',
    ask: null, film: null, seen: null,
    form: { mode: 'own', names: ['', ''], target: 10000, open: F.OPEN },
  };
  let stopWatch = null, stopList = null, filmTimer = 0;

  // ---- small helpers -------------------------------------------------------

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'svg') el.innerHTML = v; // only ever drawings made in this file
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'open') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat(3).filter((x) => x != null && x !== false && x !== ''));
    return el;
  }
  const num = (n) => Number(n).toLocaleString('en-US');
  const PIPS = { 0: [], 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const pips = (n, r = 10) => (PIPS[n] || []).map((i) => `<circle cx="${25 + (i % 3) * 25}" cy="${24 + Math.floor(i / 3) * 24}" r="${r}"/>`).join('');
  const face = (n) => `<svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">${pips(n)}</svg>`;
  const ago = (t) => {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    if (m < 60 * 36) return Math.round(m / 60) + ' h ago';
    return Math.round(m / 1440) + ' days ago';
  };
  const list = (names) => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]);
  const say = (msg, bad = false) => { ui.msg = msg; ui.bad = bad; if (msg) live.textContent = msg; };

  // ---- who acts ------------------------------------------------------------

  const store = () => (ui.id === 'phone' ? phone : online);
  const actor = (g) => (ui.id === 'phone' ? F.current(g)?.id : me); // on one phone, whoever's turn it is
  const mine = (g) => g.status === 'playing' && (ui.id === 'phone' || (!ui.readOnly && F.current(g).id === me));

  // ---- moving between screens ----------------------------------------------

  function go(view, id = null) {
    stopWatch?.(); stopList?.(); stopWatch = stopList = null; endParty(); fxStage.replaceChildren(); clearTimeout(filmTimer);
    if (id !== ui.id) { talk.box.value = ''; talk.drawn = ''; talkSay(''); }
    ui.backTo = null; ui.called = false;
    Object.assign(ui, { view, id, game: null, sel: [], sure: '', msg: '', bad: false, busy: false, shake: false, drawn: 0, fresh: 0, copied: '', missing: false, film: null, seen: id ? perGame('seen')[id] ?? null : null });
    const want = view === 'game' ? (id === 'phone' ? 'one-phone' : 'game-' + id) : view === 'new' ? 'new-game' : 'games';
    if (location.hash.slice(1) !== want && !(want === 'games' && !location.hash)) { try { location.hash = want; } catch { /* the page still works */ } }
    if (view === 'game') open(id);
    if (view === 'home') listGames();
    render();
    scrollTo(0, 0);
  }

  function fromHash() {
    const w = location.hash.slice(1), m = /^game-([a-z]{4,12})$/.exec(w);
    if (m) return ['game', m[1]];
    if (w === 'one-phone' && phone.read()) return ['game', 'phone'];
    if (w === 'new-game') return ['new', null];
    return ['home', null];
  }
  addEventListener('hashchange', () => {
    if (site && location.hash.startsWith('#me-')) return location.reload();
    const [v, id] = fromHash(); if (v !== ui.view || id !== ui.id) go(v, id); });

  function listGames() {
    if (!online || stopList) return;
    stopList = online.list((rows, cached) => {
      ui.games = rows;
      if (!cached) ui.late = false;
      const now = JSON.stringify(rows.map((r) => [r.id, r.g.rev, r.g.talk, r.g.hall]));
      if (ui.view === 'home' && now !== ui.listed) { ui.listed = now; render(); }
    }, () => { ui.games = ui.games || []; if (ui.view === 'home') render(); });
  }

  function open(id) {
    if (id === 'phone') { show(phone.read()); return; }
    if (!online) return; // connect() calls this again
    bell.reg?.getNotifications?.({ tag: 'farkle-' + id }).then((all) => all.forEach((n) => n.close()), () => {});
    stopWatch = online.watch(id, (g) => { if (ui.id === id) show(g); }, () => { say('Lost touch with this game. Close the page and open it again.', true); render(); });
    ui.late = false;
    setTimeout(() => { if (ui.id === id && !ui.game && !ui.missing) { ui.late = true; render(); } }, 10000);
  }

  // A newer copy of the open game arrived, from this phone or someone else's.
  function show(g) {
    ui.missing = !g;
    if (!g) { clearTimeout(filmTimer); ui.film = null; }
    if (g && ui.game && g.rev < ui.game.rev) return;
    const same = g && ui.game && g.rev === ui.game.rev;
    if (same && ((g.talk || 0) < (ui.game.talk || 0) || (g.hall || 0) < (ui.game.hall || 0))) return;
    const quiet = same && (g.hall || 0) === (ui.game.hall || 0), was = ui.game;
    if (g) hearTalk(ui.game ? ui.game.talk || 0 : perGame('read')[ui.id] ?? (g.again ? 0 : null), g);
    ui.game = g;
    if (quiet && talk.el.parentNode === app) return drawTalk(g); // only something new to read, so leave the rest of the screen alone
    if (was && g && !was.next && g.next && waits(g)) ui.called = true; // the game they were waiting for
    if (was && g && (g.hall || 0) > (was.hall || 0)) { const came = F.waiting(g).filter((p) => p.id !== me && !waits(was, p.id)); if (came.length) live.textContent = `${list(came.map((p) => p.name))} ${came.length > 1 ? 'are' : 'is'} in the lobby.`; }
    if (same) return render();
    if (ui.game) { ui.sel = g.turn?.dice && mine(g) ? g.turn.dice.map((_, i) => i).filter((i) => F.isHeld(g.turn, i)) : []; if (!(ui.sure === 'draw' && g.status === 'playing' && Date.now() - ui.sureAt < 10000)) ui.sure = ''; } // held dice stay picked until let go
    if (g?.draw && was && !was.draw) live.textContent = drawLine(g);
    if (g && watchRolls(g)) return;
    if (ui.called && moveOn()) return;
    if (g) checkBoard(g);
    if (was?.turn?.dice) checkGreedy(g); // the others' come with their rolls, above
    if (g?.last && !(ui.id !== 'phone' && ui.drawn === 0)) announce(g);
    render();
  }

  // ---- watching the others roll --------------------------------------------
  // The page only asks for news now and then, so a quick turn can be over before it hears of it, and people often open a
  // game long after the last turn. So each game carries its latest rolls, and this plays the ones this phone hasn't shown.

  const CATCH_UP = 10; // steps to play after being away. Older turns are left out, but the last one is always played whole.
  function saw(rev) { if (ui.seen === null || ui.seen < rev) { ui.seen = rev; keepFor('seen', ui.id, rev); } }
  // True if there is something to play, or something playing already.
  function watchRolls(g) {
    if (ui.id === 'phone') return false;
    if (ui.seen === null) saw(g.again && inHere(g) ? 0 : g.rev); // the first look at this game on this phone. A game after Play again plays from its start.
    const was = ui.film, from = was ? was.upTo : ui.seen;
    let steps = [...(was ? was.steps.slice(1) : []), ...(g.reel || []).filter((s) => s.r > from && g.players[s.p].id !== me)];
    while (steps.length > CATCH_UP) {
      const end = steps.findIndex((s) => s.k !== 'roll') + 1; // where the oldest turn stops
      if (!end || end === steps.length) break;
      steps = steps.slice(end);
    }
    if (was) { was.steps = [...was.steps.slice(0, 1), ...steps]; was.upTo = g.rev; ui.drawn = g.rev; return true; }
    if (!steps.length) { saw(g.rev); return false; }
    ui.film = { steps, part: '', upTo: g.rev };
    ui.drawn = g.rev; // the dice tumble here, so not again afterwards
    nextFrame();
    return true;
  }
  const before = (s) => { if (s.first) return null; const all = ui.game.reel || [], b = all[all.findIndex((x) => x.r === s.r) - 1]; return b && b.p === s.p && b.k === 'roll' ? b : null; };

  // Each step is two frames: the dice they picked up from the roll before, and then what came of it.
  function nextFrame() {
    clearTimeout(filmTimer);
    const f = ui.film;
    if (!f) return;
    if (document.hidden) { filmTimer = setTimeout(nextFrame, 400); return; }
    if (f.part === 'end') { saw(f.steps[0].r); f.steps.shift(); f.part = ''; }
    const s = f.steps[0], more = f.steps.length > 1, pace = f.steps.length > 4 ? 0.65 : 1; // quicker when there is a lot to catch up on
    let yay = false;
    if (!s) return endFilm();
    f.part = !f.part && before(s) ? 'pick' : 'end';
    if (f.part === 'end' && s.k === 'bank' && !more) return endFilm(); // the board itself says so next
    render();
    if (f.part === 'end') {
      if (s.k !== 'bank') tumble([...s.m].map((c, i) => (c === '.' ? i : -1)).filter((i) => i >= 0), s.k === 'farkle');
      if (s.k !== 'roll') { announce(f.shown); yay = checkBoard(f.shown) || checkGreedy(f.shown); }
    }
    filmTimer = setTimeout(nextFrame, yay ? 4600 : pace * (f.part === 'pick' ? 800 : s.k === 'roll' ? (more ? 1300 : 900) : s.k === 'bank' ? 1600 : more ? 3000 : 1000));
  }
  function endFilm() {
    clearTimeout(filmTimer);
    const s = ui.film.steps.at(-1);
    ui.film = null;
    if (ui.sure === 'hold') ui.sure = '';
    saw(ui.game.rev);
    if (ui.game.last && s?.k !== 'farkle') announce(ui.game);
    checkBoard(ui.game);
    render();
    if (ui.called) { const id = ui.id; setTimeout(() => { if (ui.id === id && ui.called) moveOn(); }, 4000); } // time to see how it ended
  }
  // The game as it stood at the step being played, so the scores don't give away what comes next.
  function filmed(g) {
    const { steps, part } = ui.film, s = steps[0], pick = part === 'pick', later = pick ? steps : steps.slice(1), b = pick && before(s);
    const marks = pick && s.hot ? 'k'.repeat(s.m.length) : s.m, kept = [...marks].map((c) => c === 'k'), held = [...marks].map((c) => c === 'h'), dice = [...(b ? b.d : s.d)].map(Number);
    const sum = (i, k, n) => later.reduce((t, x) => t + (x.p === i && x.k === k ? n(x) : 0), 0);
    const done = !pick && s.k !== 'roll', turn = { p: s.p, dice: done ? null : dice, kept, held, pts: done ? 0 : s.n, rolls: 1, hot: !pick && !!s.hot, at: g.turn?.at ?? g.updated };
    return { ...g, status: 'playing', winner: null, turn, last: done ? { k: s.k, p: s.p, n: s.n, dice, kept, held } : null,
      final: g.final && g.players.some((p, i) => p.id === g.final.by && p.score - sum(i, 'bank', (x) => x.n) < g.rules.target) ? null : g.final, // not before the bank that starts the last round
      players: g.players.map((p, i) => ({ ...p, score: Math.max(0, p.score - sum(i, 'bank', (x) => x.n)), farkles: (p.farkles || 0) - sum(i, 'farkle', () => 1) })) };
  }
  // Into the next game from the lobby of this one. What they were typing comes along.
  function moveOn() {
    ui.called = false;
    if (ui.busy || !ui.game?.next) return false;
    const typed = talk.busy === ui.id ? '' : talk.box.value, at = document.activeElement === talk.box;
    go('game', ui.game.next); talk.box.value = typed; ui.backTo = at ? talk.box : null;
    return true;
  }
  function announce(g) {
    const n = g.players[g.last.p].name;
    live.textContent = g.last.k === 'farkle' ? `${n} farkled and lost ${g.last.n} points. ${FarklePuns.pun(g)}` : `${n} banked ${g.last.n} points.`;
  }

  const waits = (g, id = me) => F.waiting(g).some((p) => p.id === id);
  const inHere = (g) => ui.id === 'phone' || !!F.member(g, me); // playing, or in the lobby for the next one
  const drawLine = (g) => { if (ui.id === 'phone') return 'The game ended early, so nobody wins.'; const e = g.log.filter((x) => x.k === 'draw').pop(), p = e && g.players[e.p]; return `${p ? (p.id === me ? 'You' : p.name) : 'The host'} ended the game early, so nobody wins.`; };

  // ---- the lobby -----------------------------------------------------------
  // Someone who opens a game that is already going watches it, and can get in the next one. The form is made once, like the
  // chat's box, so typing a name isn't interrupted when someone rolls.

  const hall = { box: h('input', { type: 'text', id: 'hall-name', maxlength: 16, autocomplete: 'given-name', placeholder: 'Shown to the other players', oninput: (e) => keep('name', e.target.value) }), go: h('button', { class: 'btn full', id: 'hall-join', type: 'submit' }, 'Get in the next game') };
  hall.form = h('form', { class: 'plain', id: 'hall-form', onsubmit: (e) => { e.preventDefault(); joinHall(); } }, h('label', { class: 'f' }, 'Want in? Type your name', hall.box), hall.go);
  function joinHall() {
    const n = F.cleanName(hall.box.value);
    if (!n) { say('Type your name first.', true); render(); return hall.box.focus(); }
    keep('name', n); hall.box.blur(); act({ do: 'join', name: n });
  }
  function lobbyBox(g) {
    if (ui.id === 'phone' || g.next) return null;
    const who = F.waiting(g), over = g.status === 'over', plays = F.active(g).some((p) => p.id === me), host = g.host === me, waitsHere = waits(g), out = [h('h2', { id: 'hall' }, 'Lobby')];
    hall.go.disabled = ui.busy;
    if (hall.form.parentNode !== app) hall.box.value = recall('name');
    const isIn = (p) => F.nextUp(g).some((q) => q.id === p.id), rows = (title, ps) => ps.length > 0 && [h('p', { class: 'soft' }, title), h('ul', { class: 'scores' }, ps.map((p) => h('li', null, h('span', { class: 'who' }, p.name), p.id === me && h('span', { class: 'tag' }, 'You'),
      host && p.id !== me && h('button', { type: 'button', class: 'link', id: 'rm-' + p.id, disabled: ui.busy, onclick: () => act({ do: 'remove', who: p.id }) }, 'Remove'))))];
    if (who.length) out.push(h('div', { id: 'hall-list', style: 'display:grid;gap:10px' }, rows(over ? 'In the next game:' : 'Watching, and in the next game:', who.filter(isIn)), rows(`In line for the one after, since a game has ${F.MAX_PLAYERS} seats:`, who.filter((p) => !isIn(p)))));
    if (waitsHere) out.push(h('p', { class: 'plain' }, !isIn({ id: me }) ? `The next game already has ${F.MAX_PLAYERS} players. You can watch it, and you keep your place in line for the one after.` : over ? "You're in the next game. It starts as soon as one of the players taps Play again." : "You're in the next game. It starts once this one is over and one of the players taps Play again. Until then you can watch and talk trash."),
      h('button', { type: 'button', class: 'link', id: 'hall-out', style: 'justify-self:start', disabled: ui.busy, onclick: () => act({ do: 'leave' }) }, 'Leave the lobby'));
    else if (plays) out.push(h('p', { class: 'soft small' }, `${who.length ? '' : 'Nobody is waiting. '}Anyone who opens the link can watch, and get in the next game.`), copyBox('invite', 'Copy a link to watch or join', `Watch our game of Farkle, the Schratz edition, and get in the next one: ${gameLink() || 'open the Farkle page and look under Watch'}`));
    else if (ui.readOnly) return who.length ? h('section', null, out) : null;
    else if (who.length >= F.MAX_PLAYERS) out.push(h('p', { class: 'plain' }, 'The lobby is full. You can still watch.'));
    else return [h('section', null, out), hall.form];
    return h('section', null, out);
  }

  // ---- notifications ---------------------------------------------------------
  // Only on the game's own site. An iPhone allows them only for a site that was added to the Home Screen and opened from there.

  const bell = { state: 'no', busy: false, bad: '', key: '', reg: null };
  const homeApp = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const oldPhone = iPhone && /OS (\d+)_(\d+)/.exec(navigator.userAgent), tooOld = !!oldPhone && +oldPhone[1] * 100 + +oldPhone[2] < 1604;
  const notSafari = iPhone && (/CriOS|FxiOS|EdgiOS|GSA|OPT\/|DuckDuckGo/.test(navigator.userAgent) || !/Safari\//.test(navigator.userAgent)); // another browser, or one inside an app
  const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  async function checkBell() {
    const can = 'serviceWorker' in navigator && 'PushManager' in self && 'Notification' in self;
    if (!can) bell.state = !iPhone ? 'no' : homeApp || tooOld ? 'old' : 'home';
    else if (Notification.permission === 'denied') bell.state = 'blocked';
    else {
      try {
        // Everything is made ready here, because the phone wants its question to come straight from the tap.
        [bell.reg, bell.key] = await Promise.all([navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }), online.pushKey()]);
        const sub = Notification.permission === 'granted' && await bell.reg.pushManager.getSubscription();
        if (sub) await online.phone({ sub: sub.toJSON() }); // also when this phone has become someone else
        bell.state = sub ? 'on' : 'off';
      } catch { bell.state = 'no'; }
    }
    if (bell.state !== 'no') render();
  }
  async function ringOn() {
    if (bell.busy) return;
    const asked = Notification.requestPermission();
    bell.busy = true; bell.bad = ''; render();
    try {
      const said = await asked;
      if (said === 'denied') bell.state = 'blocked';
      if (said === 'granted') {
        const o = { userVisibleOnly: true, applicationServerKey: bytes(bell.key) }, make = () => bell.reg.pushManager.subscribe(o);
        await navigator.serviceWorker.ready;
        const sub = await make().catch(async (e) => { const old = await bell.reg.pushManager.getSubscription(); if (!old) throw e; await old.unsubscribe(); return make(); });
        await online.phone({ sub: sub.toJSON() });
        bell.state = 'on';
      }
    } catch { bell.bad = 'That did not work. Check your connection and try again.'; }
    bell.busy = false; render();
  }
  async function ringOff() {
    if (bell.busy) return;
    bell.busy = true; bell.bad = ''; render();
    try {
      const sub = await bell.reg.pushManager.getSubscription();
      if (sub) { await online.phone({ off: sub.endpoint }); await sub.unsubscribe(); }
      bell.state = 'off';
    } catch { bell.bad = 'That did not work. Check your connection and try again.'; }
    bell.busy = false; render();
  }
  function bellBox(full = false) {
    const s = bell.state, soft = (...t) => h('p', { class: 'soft small' }, ...t);
    if (!site || s === 'no') return null;
    const inside = s === 'on' ? (full ? [soft("This phone gets a notification when it's your turn."), h('button', { type: 'button', class: 'link', id: 'bell-off', style: 'justify-self:start', disabled: bell.busy, onclick: ringOff }, 'Turn them off')] : [soft("You'll get a notification on this phone when it's your turn.")])
      : s === 'off' ? [btn('bell-on', bell.busy ? 'Turning on' : "Notify me when it's my turn", ringOn, 'alt full', bell.busy)]
      : s === 'blocked' ? [soft('Notifications from Farkle are blocked on this phone. You can allow them in its settings.')]
      : s === 'old' ? [soft('Notifications need iOS 16.4 or newer.')]
      : [fold('bell', "Get notified when it's your turn", h('p', { class: 'small' }, 'An iPhone only allows this from the Home Screen, so it takes a moment, once:'), h('ol', { class: 'steps small' }, [notSafari && 'Copy your own link with the button below and open it in Safari. Safari then knows who you are.', 'In Safari, tap Share (it can be behind the ••• button), then Add to Home Screen.', 'Open Farkle from your Home Screen. Your games come along.', "Tap \"Notify me when it's my turn\" there, then Allow."].filter(Boolean).map((t) => h('li', null, t))), notSafari && copyBox('own', 'Copy my own link', location.origin + '/#me-' + myKey), notSafari && h('p', { class: 'soft small' }, 'Keep that link to yourself, since anyone with it can take your turns.'))];
    return h('div', { id: 'bell', style: 'display:grid;gap:8px' }, inside, bell.bad && h('p', { class: 'msg bad' }, bell.bad));
  }
  // The Home Screen app starts from this person's own link, so this is read again whenever this phone becomes someone else.
  function homeLink() {
    document.getElementById('home-app')?.remove();
    document.head.append(h('link', { id: 'home-app', rel: 'manifest', href: '/api/app?' + (iPhone ? 'own&' : '') + Date.now(), crossorigin: 'use-credentials' }));
  }
  if (site) navigator.serviceWorker?.addEventListener?.('message', (e) => { if (/^[a-z]{4,12}$/.test(e.data?.game)) location.hash = 'game-' + e.data.game; });

  // ---- trash talk ----------------------------------------------------------
  // These parts are made once and stay on the page, so typing isn't interrupted when someone else rolls.

  const talk = { list: h('ul', { class: 'said', id: 'said', tabindex: '0', 'aria-label': 'Trash talk' }), box: h('input', { type: 'text', id: 'say', maxlength: String(F.SAY_MAX), autocomplete: 'off', enterkeyhint: 'send', placeholder: 'Say it to their face', 'aria-label': 'Your trash talk' }), bad: h('p', { class: 'msg bad', id: 'say-bad', hidden: true }), drawn: '', busy: '' };
  talk.form = h('form', { class: 'say', onsubmit: (e) => { e.preventDefault(); sendTalk(); } }, talk.box, h('button', { class: 'btn', id: 'send', type: 'submit' }, 'Send'));
  talk.fx = h('div', { class: 'fxs', role: 'group', 'aria-label': 'Send a reaction' }, Object.keys(F.REACTIONS).map((e, i) => h('button', { type: 'button', id: 'fx-' + i, 'aria-label': 'Send ' + e, onclick: () => sendFx(e) }, e)));
  talk.el = h('section', { class: 'talk', id: 'talk' }, h('h2', null, 'Trash talk'), talk.fx, talk.list, talk.bad, talk.form);
  const talkSay = (t) => { talk.bad.textContent = t; talk.bad.hidden = !t; if (t) live.textContent = t; };

  function talkBox(g) {
    if (ui.id === 'phone') return null; // they're in the same room
    const can = !ui.readOnly && inHere(g);
    if (!can && !g.chat?.length) return null;
    talk.form.hidden = talk.fx.hidden = !can;
    drawTalk(g);
    return talk.el;
  }
  function drawTalk(g) {
    const chat = g.chat || [], now = [ui.id, g.talk, chat.length, Math.floor(Date.now() / 60000)].join();
    if (!document.hidden) keepFor('read', ui.id, g.talk || 0);
    if (now === talk.drawn) return;
    const l = talk.list, atEnd = l.scrollHeight - l.scrollTop - l.clientHeight < 40, was = l.scrollTop;
    talk.drawn = now;
    const rows = []; // reactions in a row from one person share a line
    for (const m of chat) { const r = rows[rows.length - 1]; if (m.fx && r?.fx && r.id === m.id) r.fx += m.fx; else rows.push({ ...m }); }
    l.replaceChildren(...(rows.length ? rows.map((m) => h('li', { class: (m.id === me ? 'mine' : '') + (m.fx ? ' just-fx' : '') }, h('b', null, m.id === me ? 'You' : m.name), m.fx ? h('span', { class: 'fx-line' }, m.fx) : [h('span', { class: 'when' }, ago(m.at)), h('p', null, m.text)])) : [h('li', { class: 'none' }, 'Nothing yet. Someone has to start it.')]));
    const down = () => { l.scrollTop = atEnd ? l.scrollHeight : was; };
    down(); requestAnimationFrame(down); // again once it is on the page
  }
  // What the others said or sent since `since`. Reactions that came while this phone was away play when it opens the game.
  function hearTalk(since, g) {
    const fresh = Number.isInteger(since) ? (g.chat || []).filter((m) => m.k > since && m.id !== me) : [];
    if (!fresh.length) return;
    live.textContent = fresh.slice(-5).map((m) => (m.fx ? `${m.name} sent ${m.fx}` : `${m.name} says: ${m.text}`)).join('. ');
    fresh.filter((m) => m.fx).slice(-6).forEach((m, i) => { const id = ui.id; setTimeout(() => { if (ui.id === id) playFx(m.fx, m.name); }, 100 + i * 700); });
  }

  const fxStage = document.getElementById('fx');
  // A reaction flies over the screen: a few copies, the first with the sender's name.
  function playFx(fx, name) {
    const how = Object.keys(F.REACTIONS).includes(fx) && F.REACTIONS[fx];
    if (!how) return; // one that has since been taken off the list
    const some = matchMedia('(prefers-reduced-motion: reduce)').matches || how === 'run' ? 1 : how === 'clap' || how === 'shake' ? 3 : 7;
    const el = h('div', { class: 'fx ' + how }, Array.from({ length: some }, (_, i) => h('span', { style: `--x:${Math.round(some === 1 ? 50 : 12 + (76 * i) / (some - 1))}%;--late:${((i * 37) % 60) * 10}ms;--turn:${((i * 53) % 50) - 25}deg` }, h('i', null, fx))), h('b', null, name));
    fxStage.append(el);
    while (fxStage.children.length > 6) fxStage.firstChild.remove();
    setTimeout(() => el.remove(), 3000);
  }
  async function sendFx(fx) {
    const { id, game } = ui;
    if (!game) return;
    talkSay(''); playFx(fx, 'You');
    try { const next = await store().move(id, game.rev, me, { do: 'react', fx }); if (ui.id === id) show(next); }
    catch (e) { if (ui.id === id) talkSay(e instanceof F.GameError ? e.message : 'That may not have sent. Check your connection and try again.'); }
  }
  async function sendTalk() {
    const typed = talk.box.value, text = F.cleanSay(typed), { id, game } = ui;
    if (!text || talk.busy === id || !game) return;
    talk.busy = id; talkSay('');
    try {
      const next = await store().move(id, game.rev, me, { do: 'say', text });
      if (ui.id !== id) return;
      if (talk.box.value === typed) talk.box.value = '';
      show(next);
      talk.list.scrollTop = talk.list.scrollHeight;
    } catch (e) { if (ui.id === id) talkSay(e instanceof F.GameError ? e.message : 'That may not have sent. Check your connection and try again.'); }
    finally { if (talk.busy === id) talk.busy = ''; }
  }

  // ---- getting on the board ------------------------------------------------

  // Someone's first points get a party, on every phone, once. A phone that was away sees it the next time it opens the game.
  function checkBoard(g) {
    if (g.status === 'lobby') return keepFor('board', ui.id, []);
    const known = perGame('board')[ui.id] ?? (g.again ? [] : null), on = g.players.filter((p) => p.score > 0);
    keepFor('board', ui.id, on.map((p) => p.id));
    const fresh = Array.isArray(known) ? on.filter((p) => !known.includes(p.id) && !p.left) : [];
    if (fresh.length) party(fresh);
    return fresh.length > 0;
  }
  // Farkling away a lot gets this, on every phone.
  function checkGreedy(g) {
    if (!g || !F.greedy(g)) return false;
    const p = g.players[g.last.p], you = ui.id !== 'phone' && p.id === me;
    endParty();
    stage.append(h('div', { class: 'guts' }, h('div', { class: 'guts-art', svg: gutsArt() }), h('p', { class: 'guts-big' }, 'Greedy guts!'), h('p', { class: 'guts-who' }, `${you ? 'You' : p.name} just lost ${num(g.last.n)}`)));
    stage.hidden = false;
    setTimeout(() => { live.textContent += ' Greedy guts!'; }, 50);
    partyTimer = setTimeout(endParty, 4600);
    return true;
  }
  const stage = document.getElementById('party');
  let partyTimer = 0, partyRun = 0;
  function endParty() { clearTimeout(partyTimer); cancelAnimationFrame(partyRun); stage.hidden = true; stage.replaceChildren(); }
  function party(who) {
    endParty();
    const you = ui.id !== 'phone' && who.some((p) => p.id === me), names = list([...(you ? ['You'] : []), ...who.filter((p) => !(you && p.id === me)).map((p) => p.name)]);
    const line = `${names} ${you || who.length > 1 ? 'are' : 'is'} on the board!`, pts = who.length === 1 ? `${num(who[0].score)} points and off to the races` : 'Now it gets interesting';
    const art = h('canvas'), box = h('div', { class: 'yay' }, h('p', { class: 'yay-name' }, names), h('p', { class: 'yay-board' }, `${you || who.length > 1 ? 'are' : 'is'} on the board!`), h('p', { class: 'yay-pts' }, pts));
    stage.append(art, box); stage.hidden = false;
    setTimeout(() => { live.textContent = line; }, 50); // after the line about banking
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) confetti(art);
    partyTimer = setTimeout(endParty, 4600);
  }
  function confetti(art) {
    const W = innerWidth, H = innerHeight, x = art.getContext('2d'), sharp = Math.min(2, devicePixelRatio || 1);
    if (!x) return;
    art.width = W * sharp; art.height = H * sharp; x.scale(sharp, sharp);
    const tones = ['#ff6a4d', '#ffd84a', '#fff', '#7fe3e0', '#ff9fc2'], r = Math.random, power = Math.sqrt(H) * 0.62;
    // Two cannons in the bottom corners, then a shower from the top.
    const bits = Array.from({ length: 220 }, (_, i) => {
      const side = i % 2, shot = i < 140;
      return { x: shot ? (side ? W + 10 : -10) : r() * W, y: shot ? H * 0.92 : -20 - r() * H * 0.5, vx: shot ? (side ? -1 : 1) * (2 + r() * W * 0.016) : r() * 2 - 1, vy: shot ? -power * (0.6 + r() * 0.6) : 2 + r() * 2,
        wait: shot ? (i % 4 > 1 ? 500 : 0) + r() * 200 : 700, w: 7 + r() * 8, h: 5 + r() * 9, a: r() * 7, va: r() * 0.3 - 0.15, flip: r() * 7, tone: tones[i % tones.length], round: i % 5 === 0 };
    });
    let t0 = 0, last = 0;
    const draw = (t) => {
      t0 = t0 || t; const gone = t - t0, k = Math.min(3, (t - (last || t)) / 16.7); last = t;
      x.clearRect(0, 0, W, H); x.globalAlpha = Math.max(0, Math.min(1, (4500 - gone) / 700));
      for (const b of bits) {
        if (gone < b.wait) continue;
        b.vy = Math.min(b.vy + 0.32 * k, 5.5); b.vx *= 1 - 0.012 * k; b.x += (b.vx + Math.sin(b.flip) * 0.7) * k; b.y += b.vy * k; b.a += b.va * k; b.flip += 0.12 * k;
        x.save(); x.translate(b.x, b.y); x.rotate(b.a); x.scale(1, Math.cos(b.flip)); x.fillStyle = b.tone;
        if (b.round) { x.beginPath(); x.arc(0, 0, b.w / 2, 0, 7); x.fill(); } else x.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        x.restore();
      }
      if (gone < 4500) partyRun = requestAnimationFrame(draw);
    };
    partyRun = requestAnimationFrame(draw);
  }

  // ---- moves ---------------------------------------------------------------

  async function act(cmd, { shake = false, home = false, who } = {}) {
    if (ui.busy) return;
    const { id, game } = ui;
    ui.busy = true; ui.shake = shake; ui.sure = ''; say('');
    render();
    const t0 = Date.now();
    try {
      const next = await store().move(id, game.rev, who ?? actor(game) ?? me, cmd);
      if (shake) await new Promise((r) => setTimeout(r, Math.max(0, 350 - (Date.now() - t0))));
      if (ui.id !== id) return;
      ui.busy = ui.shake = false;
      if (home || next.status === 'gone') return go('home');
      const newer = next.rev > (ui.game?.rev ?? 0);
      show(next);
      if (ui.id === id && (!newer || ui.film)) render();
    } catch (e) {
      if (ui.id !== id) return;
      ui.busy = ui.shake = false;
      fail(e);
      render();
    }
  }
  function fail(e) {
    if (e instanceof F.GameError) return say(e.message, true);
    if (e?.code === 'invalid_argument') { ui.readOnly = true; return say('You can watch this game but not play. Ask whoever sent you the link to let you edit.', true); }
    if (e?.code === 'quota_exceeded') return say('There is no room left to save games. Delete an old one first.', true);
    say('That did not save. Check your connection and try again.', true);
  }

  const doRoll = () => { act({ do: 'roll', pick: [...ui.sel] }, { shake: true }); };
  const doBank = () => { act({ do: 'bank', pick: [...ui.sel] }); };

  async function make() {
    const f = ui.form, rules = { target: f.target, open: f.open };
    if (f.mode === 'one') {
      const names = f.names.map(F.cleanName).filter(Boolean);
      if (names.length < 2) { say('Type at least two names.', true); return render(); }
      keep('names', JSON.stringify(names));
      await phone.create({ names, ...rules });
      return go('game', 'phone');
    }
    const name = F.cleanName(recall('name'));
    if (!name) { say('Type your name first.', true); render(); return document.getElementById('name')?.focus(); }
    if (!online || ui.busy) return;
    ui.busy = true; say(''); render();
    try { go('game', await online.create({ name, ...rules })); }
    catch (e) { ui.busy = false; fail(e); if (site && e?.code === 'unavailable') say('The answer got lost. Look under Games first, since the game may be there.', true); render(); }
  }

  async function again() {
    if (ui.busy) return;
    ui.busy = true; render();
    try {
      const id = await store().rematch(ui.id);
      go('game', id);
    } catch (e) { ui.busy = false; fail(e); render(); }
  }

  async function drop() {
    const id = ui.id;
    try { await store().remove(id); if (ui.id === id) go('home'); } catch (e) { if (ui.id === id) { fail(e); render(); } }
  }

  function copyText(key, text) {
    const done = (ok) => { ui.copied = ok ? key : ''; ui.showText = ok ? '' : text; render(); };
    try { navigator.clipboard.writeText(text).then(() => done(true), () => done(false)); } catch { done(false); }
  }
  const gameLink = () => (site ? location.origin + '/#game-' + ui.id : PAGE_URL ? PAGE_URL + '#game-' + ui.id : '');

  // ---- drawing -------------------------------------------------------------

  const btn = (id, label, onclick, cls = '', off = false) => h('button', { id, class: 'btn ' + cls, type: 'button', disabled: off, onclick }, label);
  // Asks once more in place before doing something that can't be undone.
  const sureBtn = (id, label, sure, onclick) => btn(id, ui.sure === id ? sure : label, () => { if (ui.sure === id) { ui.sure = ''; onclick(); } else { ui.sure = id; ui.sureAt = Date.now(); render(); } }, ui.sure === id ? 'sun full' : 'alt full', ui.busy);

  function fold(key, title, ...kids) {
    const d = h('details', { open: !!ui.open[key] }, h('summary', { id: 'fold-' + key }, title), h('div', null, kids));
    d.addEventListener('toggle', () => { ui.open[key] = d.open; });
    return d;
  }

  const header = (back) => h('claude-header', null,
    back && h('button', { class: 'back', id: 'back', type: 'button', onclick: () => go('home') },
      h('span', { svg: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 3 5 9l6 6"/></svg>', style: 'display:flex' }), 'Games'),
    h('span', { class: 'grow' }));

  // The score card reads its numbers from the rules, so the two can't disagree.
  const COMBOS = [['Each 1', [1]], ['Each 5', [5]], ['Two pair and a 1', [1, 3, 3, 6, 6]], ['Two pair and a 5', [5, 3, 3, 6, 6]], ['Straight, 1 to 5', [1, 2, 3, 4, 5]], ['Straight, 2 to 6', [2, 3, 4, 5, 6]], ['Full house', [3, 3, 3, 2, 2]]];
  const combos = () => [h('ul', { class: 'combos' }, COMBOS.map(([n, d]) => h('li', null, h('span', null, n), h('span', { class: 'minis', svg: d.map(face).join('') }), h('b', null, num(F.scoreAll(d)))))),
    h('h3', null, 'Three, four and five of a kind'),
    h('table', null, h('thead', null, h('tr', null, ['', 'Three', 'Four', 'Five'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, [1, 2, 3, 4, 5, 6].map((n) => h('tr', null, h('th', { scope: 'row', 'aria-label': n + 's' }, h('span', { class: 'minis', svg: face(n) })), [3, 4, 5].map((k) => h('td', null, num(F.SCORES.kind[n][k]))))))),
    h('p', { class: 'soft small' }, 'You always get the best score your dice can make.')];
  const rules = (r) => h('ol', { class: 'rules' }, [
    'Roll all five dice. Keep the ones that score, then roll the rest or bank your points.',
    'If a roll has nothing that scores and does not finish a straight, that is a farkle. Your turn ends and its points are gone.',
    'If all your dice score, you have hot dice. You can roll them all again and add to the same turn.',
    'You can hold any dice you like and roll the rest. Held dice are worth nothing unless they finish a straight. Everything else has to come from one roll.',
    `A straight is worth ${num(F.SCORES.straight)} for all five dice together, however many rolls it took.`,
    r ? (r.open ? `To get on the board you need ${num(r.open)} in one turn. After that you can bank any amount.` : 'You can bank any amount from your first turn.')
      : `To get on the board you need ${F.OPEN} in one turn, unless you turn that off when you start.`,
    `When someone banks ${r ? num(r.target) : 'the winning score'} or more, everyone else gets one last turn. The highest score wins, and a tie goes to whoever got there first.`,
    'Whoever made the game can put someone who is away on hold. The game goes on, and every turn they miss is saved for when they are back. If the game ends first, they are out.',
  ].map((t) => h('li', null, t)));

  // A belly with a mouth, far too full of dice.
  function gutsArt() {
    const W = ['#fff', '#e3eeee', '#c2d3d5'], Y = ['#ffd84a', '#f2c330', '#d3a31c'];
    return `<svg viewBox="0 0 400 300" aria-hidden="true">
      <ellipse cx="200" cy="284" rx="150" ry="14" fill="#000" opacity=".25"/>
      <path d="M120 262c-6 12-26 14-34 12M280 262c6 12 26 14 34 12" stroke="#8f2713" stroke-width="16" stroke-linecap="round" fill="none"/>
      <path d="M52 170C22 168 14 140 24 122M348 170C378 168 386 140 376 122" stroke="#c8432a" stroke-width="18" stroke-linecap="round" fill="none"/>
      <path d="M200 30C290 30 352 92 352 168C352 238 288 276 200 276C112 276 48 238 48 168C48 92 110 30 200 30Z" fill="#ff6a4d"/>
      <path d="M96 196C100 246 150 264 200 264C250 264 300 246 304 196C280 220 244 228 200 228C156 228 120 220 96 196Z" fill="#ff8a70"/>
      <path d="M92 128C120 112 280 112 308 128C316 196 262 232 200 232C138 232 84 196 92 128Z" fill="#5c1a0e"/>
      <path d="M128 212C146 196 180 192 200 200C222 192 254 196 272 212C250 226 226 232 200 232C174 232 150 226 128 212Z" fill="#ff9fc2"/>
      ${cube(150, 176, 0.36, -18, 3, 6, 2, W)}${cube(206, 160, 0.4, 10, 5, 1, 4, Y)}${cube(258, 180, 0.34, 24, 2, 4, 6, W)}
      <path d="M104 124l14 26 16-29zM268 121l16 29 14-26z" fill="#fff"/>
      <circle cx="150" cy="78" r="25" fill="#fff"/><circle cx="250" cy="78" r="25" fill="#fff"/><circle cx="157" cy="86" r="11" fill="#12282b"/><circle cx="243" cy="86" r="11" fill="#12282b"/>
      <path d="M120 54L176 66M280 54L224 66" stroke="#8f2713" stroke-width="9" stroke-linecap="round"/>
      <path d="M200 246q7 8 0 14q-7-6 0-14Z" fill="#8f2713"/>
      ${cube(60, 66, 0.3, -24, 1, 2, 3, W)}${cube(344, 58, 0.3, 20, 6, 5, 4, Y)}
    </svg>`;
  }

  // The picture on the first screen: a cup throwing dice, drawn as cubes with three lit faces.
  function cube(x, y, s, turn, a, b, c, tone) {
    const f = (m, n, fill) => `<g transform="matrix(${m})"><rect width="100" height="100" rx="15" fill="${fill}"/><g fill="#12282b">${pips(n, 9.5)}</g></g>`;
    return `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${s})">` + f('.866 .5 -.866 .5 0 -100', a, tone[0]) + f('.866 .5 0 1 -86.6 -50', b, tone[1]) + f('.866 -.5 0 1 0 0', c, tone[2]) + '</g>';
  }
  function heroArt() {
    const W = ['#fff', '#e3eeee', '#c2d3d5'], Y = ['#ffd84a', '#f2c330', '#d3a31c'];
    const shade = (x, y, r) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.26}" fill="#000" opacity=".22"/>`;
    return `<svg viewBox="0 0 640 380" role="img" aria-label="A coral cup throwing five dice">
      <defs><linearGradient id="cup" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8a70"/><stop offset=".55" stop-color="#ff6a4d"/><stop offset="1" stop-color="#c93d22"/></linearGradient></defs>
      <ellipse cx="330" cy="318" rx="312" ry="56" fill="#000" opacity=".16"/>
      ${shade(150, 322, 118)}
      <g transform="translate(150 190) rotate(68)">
        <path d="M-88-92C-84 20-74 84-62 118C-40 136 40 136 62 118C74 84 84 20 88-92Z" fill="url(#cup)"/>
        <path d="M-83-34C-40-14 40-14 83-34L81-8C40 12-40 12-81-8Z" fill="#ffd84a"/>
        <path d="M-68 88C-36 104 36 104 68 88" fill="none" stroke="#8f2713" stroke-width="5"/>
        <ellipse cx="0" cy="-92" rx="90" ry="30" fill="#ff8a70"/><ellipse cx="0" cy="-92" rx="76" ry="22" fill="#5c1a0e"/>
      </g>
      ${shade(330, 330, 60)}${shade(480, 342, 66)}
      ${cube(302, 132, 0.42, -24, 3, 6, 2, W)}${cube(408, 78, 0.46, 18, 5, 1, 4, W)}${cube(540, 110, 0.42, -12, 2, 4, 6, Y)}
      ${cube(330, 276, 0.52, 8, 1, 2, 3, Y)}${cube(480, 276, 0.62, -6, 6, 5, 4, W)}
    </svg>`;
  }

  function gameRow({ id, g }) {
    const names = g.players.map((p) => p.name), my = g.players.find((p) => p.id === me), inHall = waits(g), cur = F.current(g);
    let title = list(names), sub, side = '', cls = '';
    if (g.status === 'lobby') { sub = my ? 'Waiting to start' : g.players.length >= F.MAX_PLAYERS ? 'Full' : 'Open to join'; side = my ? 'Open' : 'Join'; }
    else if (g.status === 'over') { const w = g.players.find((p) => p.id === g.winner); sub = `${w ? w.name + ' won' : g.draw ? 'A draw' : 'Nobody won'}, ${ago(g.updated)}`; side = w ? num(w.score) : ''; }
    else if (cur.id === me) { sub = `Your turn, since ${ago(g.turn.at)}`; side = 'Play'; cls = 'now'; }
    else { sub = `${cur.name}'s turn, since ${ago(g.turn.at)}`; side = my && !my.left ? num(my.score) : 'Watch'; }
    if (g.status === 'playing' && my?.hold) sub += ". You're on hold";
    if (inHall && !g.next) sub += F.nextUp(g).some((p) => p.id === me) ? ". You're in the next game" : ". You're in the lobby";
    const unread = F.member(g, me) ? (g.talk || 0) - (perGame('read')[id] || 0) : 0;
    if (unread > 0) sub += `. ${unread} new in the trash talk`;
    return h('li', null, h('button', { type: 'button', class: cls, id: 'g-' + id, onclick: () => go('game', id) }, h('b', null, title), h('span', null, sub), h('i', null, side)));
  }

  // Someone opened a private link. It might have been sent by mistake in place of an invite, so ask before becoming that person.
  function askWho() {
    const { key, name, games, lose } = ui.ask, who = name || 'the person who sent it', done = () => { ui.ask = null; go('home'); };
    // A yes that seemed to fail may still have gone through, so a no then puts this phone back.
    const no = async () => { if (ui.busy) return; if (ui.ask.tried) { ui.busy = true; render(); try { await online.takeSeat(myKey); } catch (e) { ui.busy = false; fail(e); return render(); } } done(); };
    const yes = async () => {
      if (ui.busy) return;
      ui.busy = ui.ask.tried = true; say(''); render();
      try { const d = await online.takeSeat(key); me = d.me; myKey = d.key; homeLink(); if (bell.state === 'on') checkBell(); ui.games = null; ui.listed = ''; if (name) keep('name', name); done(); } catch (e) { ui.busy = false; fail(e); render(); }
    };
    return [header(false), h('h2', { style: 'font-size:32px' }, name ? `Are you ${name}?` : 'Is this your own link?'),
      h('p', null, `This link belongs to ${who}. It lets this phone play ${name ? name + "'s" : 'their'} ${games === 1 ? 'game' : 'games'} and take ${name ? name + "'s" : 'their'} turns.`),
      h('p', { class: 'plain' }, `If you are someone else, say no and ask ${who} for the invite from inside the game.`),
      lose > 0 && h('p', { class: 'plain' }, `This phone already has a place in ${lose} ${lose === 1 ? 'game' : 'games'} as you. If you say yes, it loses ${lose === 1 ? 'it' : 'them'}, unless you save your own link first.`),
      lose > 0 && copyBox('me', 'Copy my own link', location.origin + '/#me-' + myKey),
      ui.msg && h('p', { class: 'msg bad' }, ui.msg),
      btn('me-no', 'No, keep this phone as it is', no, 'full', ui.busy), btn('me-yes', name ? `Yes, I'm ${name}` : 'Yes, this is my link', yes, 'alt full', ui.busy)];
  }

  function home() {
    if (ui.ask) return askWho();
    const out = [], local = phone.read(), games = ui.games || [];
    const inIt = (g) => g.players.some((p) => p.id === me && !p.left);
    const group = (title, rows) => rows.length && h('section', null, h('h2', null, title), h('ul', { class: 'games' }, rows.map(gameRow)));
    const playing = games.filter(({ g }) => g.status === 'playing'), turn = playing.filter(({ g }) => F.current(g).id === me);
    out.push(
      group('Your turn', turn),
      group('Your games', games.filter(({ g }) => g.status !== 'over' && inIt(g) && !(g.status === 'playing' && F.current(g).id === me))),
      group('Waiting for the next game', games.filter(({ g }) => waits(g) && !g.next)),
      group('Open to join', games.filter(({ g }) => g.status === 'lobby' && !inIt(g))),
      local && local.status !== 'over' && h('section', null, h('h2', null, 'On this phone'), h('ul', { class: 'games' }, h('li', null,
        h('button', { type: 'button', id: 'resume', onclick: () => go('game', 'phone') }, h('b', null, list(local.players.map((p) => p.name))), h('span', null, `${F.current(local).name}'s turn`), h('i', null, 'Play'))))),
      btn('new', 'New game', () => go('new'), 'full'),
      ui.net === 'off' && h('p', { class: 'plain' }, site ? "Your online games can't be reached right now. Check your connection and reload. You can still pass one phone around." : 'To play from separate phones, sign in to Claude and ask whoever sent you this page to let you edit. You can still pass one phone around.'),
      ui.net === 'wait' && h('p', { class: 'soft small' }, ui.late ? 'Still trying to reach your online games. You can pass one phone around in the meantime.' : 'Looking for your online games.'),
      ui.net === 'on' && ui.readOnly && h('p', { class: 'plain' }, 'You can watch games here but not play yet. Ask whoever sent you this page to let you edit.'),
      group('Watch', playing.filter(({ g }) => !inIt(g) && !waits(g)).slice(0, 5)),
      group('Finished', games.filter(({ g }) => g.status === 'over' && !(waits(g) && !g.next)).slice(0, 5)),
    );
    if (games.length) out.push(bellBox(true));
    if (site && myKey && games.length) out.push(fold('move', 'Use another phone', h('p', null, 'This phone remembers who you are. To play the same games on another phone or browser, open your own link there. Keep it to yourself, since anyone with it can take your turns.'), copyBox('me', 'Copy my link', location.origin + '/#me-' + myKey)));
    return [!site && header(false), h('div', { class: 'home' },
      h('div', { class: 'hero' }, h('div', { svg: heroArt() }), h('h1', null, 'Farkle'), h('p', { class: 'edition' }, 'Schratz edition'), h('p', null, 'Roll, keep what scores, and stop before your luck does.')),
      h('div', { class: 'side' }, out.filter(Boolean), h('section', null, h('h2', null, 'How it works'), rules())),
      h('section', { class: 'all' }, h('h2', null, 'What scores'), combos()))];
  }

  function seg(name, legend, options, value, set) {
    return h('fieldset', null, h('legend', null, legend), h('div', { class: 'seg' }, options.map(([v, label]) => h('label', null,
      h('input', { type: 'radio', name, id: name + '-' + v, value: String(v), checked: v === value, onchange: () => { set(v); say(''); render(); } }), h('span', null, label)))));
  }
  const nameBox = () => h('label', { class: 'f' }, 'Your name',
    h('input', { type: 'text', id: 'name', maxlength: 16, autocomplete: 'given-name', placeholder: 'Shown to the other players', value: recall('name'), oninput: (e) => keep('name', e.target.value) }));

  function newGame() {
    const f = ui.form, one = f.mode === 'one', local = phone.read();
    if (!f.filled) { f.filled = true; try { const n = JSON.parse(recall('names')); if (n.length > 1) f.names = n; } catch { /* first time */ } }
    return [header(true), h('h2', { style: 'font-size:32px' }, 'New game'),
      seg('mode', 'How are you playing?', [['own', 'Everyone on their own phone'], ['one', 'Passing this phone around']], f.mode, (v) => { f.mode = v; }),
      one ? h('fieldset', null, h('legend', null, 'Players, in order'), h('div', { class: 'names' }, f.names.map((n, i) =>
        h('input', { type: 'text', id: 'p' + i, maxlength: 16, 'aria-label': 'Player ' + (i + 1), placeholder: 'Player ' + (i + 1), value: n, oninput: (e) => { f.names[i] = e.target.value; } }))),
        f.names.length < F.MAX_PLAYERS && h('button', { type: 'button', class: 'link', id: 'add', style: 'justify-self:start', onclick: () => { f.names.push(''); render(); document.getElementById('p' + (f.names.length - 1)).focus(); } }, 'Add a player'))
        : nameBox(),
      seg('target', 'Play to', [[10000, '10,000'], [5000, '5,000, a shorter game']], f.target, (v) => { f.target = v; }),
      seg('open', 'First points', [[F.OPEN, `Need ${F.OPEN} in one turn`], [0, 'Any amount counts']], f.open, (v) => { f.open = v; }),
      one && local && local.status !== 'over' && h('p', { class: 'soft small' }, 'This replaces the game already going on this phone.'),
      !one && ui.net !== 'on' && h('p', { class: 'plain' }, ui.net !== 'off' ? 'Still connecting.' : site ? "Online games can't be reached right now. Check your connection and reload." : 'Playing from separate phones needs you to be signed in to Claude, with permission to edit this page.'),
      ui.msg && h('p', { class: 'msg bad' }, ui.msg),
      btn('make', one ? 'Start rolling' : ui.busy ? 'Making the game' : 'Make the game', make, 'full', ui.busy || (!one && (ui.net !== 'on' || ui.readOnly)))];
  }

  function copyBox(key, label, text, cls = 'alt full') {
    return [btn('copy-' + key, ui.copied === key ? 'Copied' : label, () => copyText(key, text), cls),
      ui.showText === text && h('p', { class: 'plain', style: 'user-select:all;-webkit-user-select:all' }, text)];
  }

  function lobby(g) {
    const inIt = F.seat(g, me) >= 0, host = g.host === me, full = g.players.length >= F.MAX_PLAYERS, alone = g.players.length < 2;
    const startBtn = btn('start', alone ? 'Waiting for someone to join' : `Start with ${g.players.length} players`, () => act({ do: 'start' }), 'full', ui.busy || alone);
    const joinNow = () => { const n = F.cleanName(recall('name')); if (!n) { say('Type your name first.', true); render(); return document.getElementById('name').focus(); } act({ do: 'join', name: n }); };
    return [h('h2', { style: 'font-size:32px' }, inIt ? 'Waiting for players' : `Join ${g.players[0].name}'s game`),
      h('p', { class: 'soft' }, `Playing to ${num(g.rules.target)}. ${g.rules.open ? `You need ${num(g.rules.open)} in one turn to get on the board.` : 'Any amount counts from the first turn.'}`),
      h('ul', { class: 'scores' }, g.players.map((p) => h('li', null, h('span', { class: 'who' }, p.name), h('span', { class: 'tag' }, p.id === me ? 'You' : p.id === g.host ? 'Host' : ''),
        host && p.id !== me && h('button', { type: 'button', class: 'link', id: 'rm-' + p.id, onclick: () => act({ do: 'remove', who: p.id }) }, 'Remove')))),
      !inIt && !full && !ui.readOnly && nameBox(),
      h('p', { class: 'msg' + (ui.bad ? ' bad' : ''), id: 'msg' }, ui.msg || (inIt && !host ? `${g.players.find((p) => p.id === g.host)?.name || 'The host'} starts the game.` : full && !inIt ? 'This game is full.' : '')),
      !inIt && !full && btn('join', 'Join', joinNow, 'full', ui.busy || ui.readOnly),
      host && !alone && startBtn,
      inIt && copyBox('invite', 'Copy an invite', `Join my game of Farkle, the Schratz edition: ${gameLink() || 'open the Farkle page and look under Open to join'}`, alone ? 'full' : 'alt full'),
      inIt && h('p', { class: 'soft small' }, site ? 'Send it to everyone who should play. They open the link and type a name.' : 'Each person has to be added to this page in Share before the invite works for them.'),
      host && alone && startBtn,
      talkBox(g),
      inIt && sureBtn('leave', g.players.length > 1 ? 'Leave this game' : 'Delete this game', g.players.length > 1 ? 'Tap again to leave' : 'Tap again to delete', () => act({ do: 'leave' }, { home: true }))];
  }

  function scoreboard(g) {
    const cur = F.current(g);
    return h('ul', { class: 'scores' + (g.players.length > 3 ? ' many' : ''), 'aria-label': 'Scores' }, g.players.map((p) => {
      const tag = p.left ? 'Left' : p.id === g.winner ? 'Won' : g.final && g.status === 'playing' && g.final.by === p.id ? 'To beat' : p.hold ? (g.status === 'playing' ? 'On hold' : g.draw ? '' : 'Out') : p.owed && g.status === 'playing' ? `+${turns(p.owed)}` : p.id === me && ui.id !== 'phone' ? 'You' : '';
      return h('li', { class: (cur && cur.id === p.id) || p.id === g.winner ? 'now' : p.left ? 'left' : '', 'aria-current': cur && cur.id === p.id ? 'true' : null },
        h('span', { class: 'bar', style: `width:${Math.min(100, (100 * p.score) / g.rules.target)}%` }), h('span', { class: 'who' }, p.name), tag && h('span', { class: 'tag' }, tag), h('span', { class: 'pts' }, num(p.score)));
    }));
  }

  function tray(g, my) {
    const t = g.turn, fromTurn = !!t?.dice, d = fromTurn ? t : g.last, freeNow = fromTurn && my && !ui.busy;
    const all = Array.from({ length: F.sizeOf(g) }, (_, i) => i), free = d ? all.filter((i) => !d.kept[i]) : [], useful = fromTurn ? F.useful(t) : new Set();
    const dice = h('div', { class: 'dice' + (all.length === 5 ? ' five' : '') + (ui.shake ? ' shake' : '') + (free.every((i) => ui.sel.includes(i)) ? ' all' : ''), id: 'dice', role: 'group', 'aria-label': 'Dice' }, all.map((i) => {
      if (!d) return h('span', { class: 'die blank' });
      const n = d.dice[i], kept = d.kept[i], held = F.isHeld(d, i), on = my && fromTurn ? ui.sel.includes(i) : held && fromTurn, dull = fromTurn ? !kept && !held && !useful.has(i) : g.last.k === 'farkle' && !kept;
      const label = `${n}, ${kept ? 'kept' : on ? (held ? 'held' : 'picked') : held ? 'was held' : dull ? 'does not score' : 'can be kept'}`;
      return h('button', { type: 'button', id: 'd' + i, class: 'die' + (kept ? ' kept' : held && on ? ' on held' : on ? ' on' : dull ? ' dull' : ''), svg: face(n), 'aria-label': label, 'aria-pressed': String(on), disabled: !freeNow || kept,
        onclick: () => { ui.sel = on ? ui.sel.filter((x) => x !== i) : [...ui.sel, i].sort(); say(''); render(); } });
    }));
    let stamp = '', good = false;
    if (!fromTurn && g.last && !ui.shake) {
      const n = g.players[g.last.p].name, you = ui.id !== 'phone' && g.players[g.last.p].id === me;
      if (g.last.k === 'farkle') stamp = g.last.n ? `Farkle! ${you ? 'You' : n} lost ${num(g.last.n)}` : `Farkle! Nothing for ${you ? 'you' : n}`;
      else { stamp = `${you ? 'You' : n} banked ${num(g.last.n)}`; good = true; }
    } else if (fromTurn && t.hot && !ui.shake) { stamp = 'Hot dice!'; good = true; }
    return h('div', { class: 'tray' }, dice, stamp && h('p', { class: 'stamp' + (good ? ' good' : ''), id: 'stamp' }, stamp), !fromTurn && !ui.shake && g.last?.k === 'farkle' && h('p', { class: 'pun', id: 'pun' }, FarklePuns.pun(g)));
  }

  function playing(g) {
    const my = mine(g), cur = F.current(g), t = g.turn, size = F.sizeOf(g), j = my && t.dice ? F.judge(t, ui.sel) : {}, jb = my && t.dice ? F.judge(t, ui.sel, true) : {}, pts = j.pts || jb.pts || 0, total = t.pts + pts;
    const picked = (list) => (list || []).map((i) => t.dice[i]).sort(), news = t.dice ? ui.sel.filter((i) => !F.isHeld(t, i)) : [], holding = picked(j.hold);
    const free = Array.from({ length: size }, (_, i) => i).filter((i) => !t.kept[i]), left = free.length - ui.sel.length, one = ui.id === 'phone';
    const block = t.dice && pts ? F.bankBlock(g, total) : '', need = F.toBeat(g);
    const lastLog = g.log.at(-1), gone = !t.dice && ['hold', 'skip'].includes(lastLog?.k) ? g.players[lastLog.p] : null, onHold = lastLog?.k === 'hold', self = !one && F.active(g).find((p) => p.id === me);
    let msg = ui.msg;
    if (!msg && my && !ui.busy) {
      if (!t.dice) msg = (one ? cur.name + ', ' : '') + (t.extra ? "this is your catch-up turn." : gone && gone.id !== cur.id ? `${gone.name} ${onHold ? 'is on hold' : 'was skipped'}, so it's your turn.` : "it's your turn.") + (cur.owed ? ` ${cur.owed > 1 ? `${cur.owed} catch-up turns come` : 'A catch-up turn comes'} right after it.` : ''), msg = msg[0].toUpperCase() + msg.slice(1);
      else if (!ui.sel.length) msg = 'Tap the dice you want to keep.';
      else if (j.why) msg = pts && !block ? `${j.why.slice(0, -1)}, or bank.` : j.why + (block ? ' ' + block : '');
      else if (!news.length) msg = 'Tap any new dice you want to keep, or roll on.';
      else if (holding.length) msg = `You're holding ${list(holding.map(String))}. Held dice only count if they finish a straight.${pts && block ? ' ' + block : ''}`;
      else if (block) msg = block;
      else if (left === 0) msg = 'They all score. You can roll all your dice again.';
    }
    const film = ui.film, step = film?.steps[0], behind = film && (film.steps.length > 1 || mine(ui.game) || ui.game.status !== 'playing');
    if (film && !ui.msg) msg = film.part === 'pick' ? (step.k === 'bank' ? `${cur.name} is banking.` : step.hot ? `${cur.name} scored with all of them…` : `${cur.name} is rolling again.`) : step.k === 'roll' ? `${cur.name} rolled.` : '';
    if (!msg && !my && !film) msg = t.dice ? `${cur.name} is rolling.` : `${gone && gone.id !== me ? `${gone.name} ${onHold ? 'is on hold' : 'was skipped'}. ` : ''}Waiting for ${cur.name}${t.extra ? "'s catch-up turn" : ''}.`;
    const best = my && t.dice ? F.bestChoice(t) : null;
    const holdOk = !one && !ui.readOnly && F.canHold(g, me, Date.now()), inIt = one || F.active(g).some((p) => p.id === me), host = g.host === me, more = cur.owed || 0;
    return [scoreboard(g),
      need > 0 && !(film && !t.dice) && h('p', { class: 'notice' }, `Last ${more ? `${more + 1} turns` : 'turn'} for ${my && !one ? 'you' : cur.name}: ${num(need)} or more takes the lead.`),
      self?.hold && h('div', { class: 'notice hold', id: 'held' }, h('span', null, `You're on hold, with ${turns(saved(g, self))} saved. If the game ends first, you're out.`), !ui.readOnly && btn('back-me', "I'm back", () => act({ do: 'back' }), 'full', ui.busy)),
      !my && !film && self?.owed > 0 && !self.hold && h('p', { class: 'notice', id: 'owed' }, `You get ${self.owed > 1 ? `${self.owed} catch-up turns` : 'a catch-up turn'} right after your next one.`),
      tray(g, my),
      (my || t.dice) && h('div', { class: 'turn' }, h('span', null, h('strong', { id: 'turnpts' }, num(total)), h('span', { class: 'soft' }, ' this turn')),
        h('div', null, j.straight ? `Straight: ${num(F.SCORES.straight)} for all of them` : pts ? `${F.describe(picked(j.score || jb.score), size)}: +${num(pts)}` : my && best && !ui.busy ? h('button', { type: 'button', class: 'link', id: 'best', onclick: () => { const more = [...best.pick, ...ui.sel.filter((i) => F.isHeld(t, i) && !best.pick.includes(i))]; ui.sel = F.judge(t, more).why ? best.pick : more; say(''); render(); } }, best.straight ? 'Pick the straight' : `Pick the best ${num(best.pts)}`) : '')),
      h('p', { class: 'msg' + (ui.bad ? ' bad' : ''), id: 'msg' }, msg),
      my && h('div', { class: 'act row' },
        t.dice && btn('bank', pts && !block ? `Bank ${num(total)}` : 'Bank', doBank, 'sun', ui.busy || !!jb.why || !!block),
        btn('roll', ui.shake ? 'Rolling' : !t.dice ? 'Roll the dice' : j.why ? 'Roll again' : left === 0 ? '…and rolling!' : `Roll ${left} ${left === 1 ? 'die' : 'dice'}`, doRoll, '', ui.busy || (!!t.dice && !!j.why))),
      behind && (ui.skipEl ||= btn('film-end', 'Skip ahead', () => ui.film && endFilm(), 'alt full')), // one button for good, so a redraw can't swallow a tap
      !my && !behind && inIt && h('div', { class: 'plain' }, h('span', null, `Their turn started ${ago(t.at)}. A message can help.`),
        copyBox('nudge', `Copy a note for ${cur.name}`, `${cur.name}, it's your turn in Farkle${gameLink() ? ': ' + gameLink() : '.'}`),
        !film && (holdOk ? holdBtn(g) : host && !one && !ui.readOnly && h('span', { class: 'soft small', id: 'hold-wait' }, F.holdEnds(g) ? `Putting ${cur.name} on hold would end the game, so it has to wait a full day. You can also end it as a draw below.`
          : `Everyone else is on hold, so ${cur.name} can't be.`))),
      holdBox(g),
      !my && !behind && (inIt || waits(g)) && bellBox(),
      !inIt && !waits(g) && h('p', { class: 'plain' }, 'You are watching this game.' + (site ? ' If you joined it in another browser or app, open it there, or use "Use another phone" there to bring your place here.' : '')),
      !inIt && lobbyBox(g),
      talkBox(g),
      inIt && lobbyBox(ui.game),
      extras(film ? { ...g, status: ui.game.status } : g, inIt)];
  }

  const turns = (n) => `${n} ${n === 1 ? 'turn' : 'turns'}`;
  const saved = (g, p) => (p.owed || 0) + (g.final ? 1 : 0); // what someone on hold gets when they come back. In the last round their own last turn waits too.
  // Everyone can see who is on hold. The host can bring them back, for someone who says so in the chat or on the phone.
  function holdBox(g) {
    const one = ui.id === 'phone', away = F.active(g).filter((p) => p.hold && (one || p.id !== me));
    return away.length > 0 && h('div', { class: 'plain', id: 'away' }, away.map((p) => [h('span', null, `${p.name} is on hold, with ${turns(saved(g, p))} saved.`),
      (one || g.host === me) && !ui.readOnly && btn('back-' + p.id, `${p.name} is back`, () => act({ do: 'back', who: p.id }, { who: one ? g.host : me }), 'alt full', ui.busy)]));
  }
  // What happens to the player is on the button, so nobody does it without knowing.
  function holdBtn(g) {
    const cur = F.current(g), you = ui.id !== 'phone' && cur.id === me, pts = g.turn.pts, who = you ? 'you' : cur.name, lost = pts ? `, but not these ${num(pts)}` : '';
    const [label, sure] = F.holdKeeps(g) ? [you ? 'Skip my other turns' : `Skip ${who}'s other turns`, `Tap again. ${you ? 'You keep' : `${who} keeps`} ${num(cur.score)}${lost}`]
      : [`Put ${you ? 'me' : who} on hold`, F.holdEnds(g) ? `Tap again. The game ends, and ${who} ${you ? 'are' : 'is'} out` : `Tap again. ${you ? 'Your' : `${who}'s`} turns are saved${lost}`];
    return sureBtn('hold', label, sure, () => act({ do: 'hold', whom: cur.id }, { who: ui.id === 'phone' ? g.host : me }));
  }

  function extras(g, inIt) {
    const one = ui.id === 'phone', host = g.host === me, others = F.active(g).filter((p) => p.id !== me);
    const words = { bank: 'banked', farkle: 'farkled', left: 'left', removed: 'was removed', skip: 'was skipped', hold: 'went on hold', back: 'is back', draw: 'called it a draw', final: 'set the score to beat' };
    return h('div', null,
      g.log.length > 0 && fold('log', 'Turn by turn', h('ul', { class: 'log' }, [...g.log].reverse().map((e) => h('li', null, h('span', null, `${g.players[e.p].name} ${words[e.k] || ''}`), h('b', null, e.k === 'bank' ? '+' + num(e.n) : e.k === 'farkle' && e.n ? 'lost ' + num(e.n) : ''))))),
      fold('scores', 'What scores', combos()),
      fold('rules', 'Rules', rules(g.rules)),
      inIt && g.status === 'playing' && fold('more', one ? 'Hold, end or leave' : host ? 'Hold, end, leave or remove' : 'Leave',
        !ui.film && (one || (host && F.current(g).id === me)) && F.canHold(g, one ? g.host : me, Date.now()) && holdBtn(g),
        (one || host) && [h('p', { class: 'soft small' }, 'You can stop the game here as a draw. Nobody wins, and the scores stay up.'), sureBtn('draw', 'End it now as a draw', one ? 'Tap again to end it' : 'Tap again to end it for everyone', () => act({ do: 'draw' }, { who: g.host }))],
        one ? [...F.active(g).length > 2 ? F.active(g).map((p) => sureBtn('out-' + p.id, `Take ${p.name} out`, `Tap again to take ${p.name} out`, () => act({ do: 'leave' }, { who: p.id }))) : [], sureBtn('end', 'Delete this game', 'Tap again to delete it', drop)]
          : [sureBtn('leave', 'Leave this game', 'Tap again to leave for good', () => act({ do: 'leave' })),
            host && others.map((p) => sureBtn('out-' + p.id, `Remove ${p.name}`, `Tap again to remove ${p.name}`, () => act({ do: 'remove', who: p.id })))]));
  }

  function over(g) {
    const w = g.players.find((p) => p.id === g.winner), one = ui.id === 'phone', inIt = one || F.active(g).some((p) => p.id === me), added = F.nextUp(g).filter((p) => waits(g, p.id)).map((p) => p.name);
    return [h('h1', { style: 'font-size:clamp(34px,10vw,52px);text-align:center;overflow-wrap:anywhere' }, w ? (w.id === me && !one ? 'You won!' : `${w.name} won!`) : g.draw ? "It's a draw" : 'Game over'),
      g.draw && h('p', { style: 'text-align:center' }, drawLine(g)),
      scoreboard(g), g.last && tray(g, false),
      h('p', { class: 'msg' + (ui.bad ? ' bad' : ''), id: 'msg' }, ui.msg),
      g.next ? btn('again', 'Go to the next game', inIt && !ui.readOnly ? again : () => go('game', g.next), 'full', ui.busy)
        : inIt && F.nextUp(g).length > 1 && !ui.readOnly && btn('again', added.length ? `Play again with ${list(added)}` : 'Play again', again, 'full', ui.busy),
      btn('home', 'Back to games', () => go('home'), 'alt full'),
      !inIt && lobbyBox(g),
      talkBox(g),
      inIt && lobbyBox(g),
      extras(g, inIt),
      !one && g.host === me && sureBtn('delete', 'Delete this game', 'Tap again to delete', drop)];
  }

  function gameView() {
    const g = ui.game;
    if (!g) {
      const text = ui.missing ? 'This game is gone. Whoever made it may have deleted it.' : ui.net === 'off' ? site ? "This game can't be reached right now. Check your connection and reload." : 'To open this game, sign in to Claude and ask whoever sent you the link to add you to this page.' : ui.late ? 'This game can\'t be reached yet. Check your connection.' : 'Opening the game.';
      return [header(true), h('p', { class: 'plain' }, text), ui.missing && btn('home', 'Back to games', () => go('home'), 'full')];
    }
    return [header(true), ui.film ? playing(ui.film.shown = filmed(g)) : g.status === 'lobby' ? lobby(g) : g.status === 'over' ? over(g) : playing(g)];
  }

  function render() {
    const at = document.activeElement, fid = at && app.contains(at) ? at.id : '', caret = fid && at.type === 'text' ? [at.selectionStart, at.selectionEnd] : null;
    const kids = ui.view === 'home' ? home() : ui.view === 'new' ? newGame() : gameView();
    app.className = ui.view === 'home' ? 'wide' : '';
    const all = kids.flat(3).filter((x) => x && x !== true);
    for (const c of [...app.childNodes]) if (!all.includes(c)) c.remove(); // draw around the chat and the name box, so the keyboard stays up
    let next = app.firstChild;
    for (const x of all) { if (x === next) next = x.nextSibling; else app.insertBefore(x, next); }
    if (ui.backTo?.isConnected) { ui.backTo.focus({ preventScroll: true }); ui.backTo = null; }
    if (fid && document.activeElement !== at) { const el = document.getElementById(fid); if (el && !el.disabled) { el.focus({ preventScroll: true }); if (caret) el.setSelectionRange(...caret); } }
    throwDice();
  }

  // Dice tumble in once for each new roll, whoever rolled it.
  function throwDice() {
    const g = ui.game;
    if (ui.view !== 'game' || !g || g.rev === ui.drawn || ui.shake || ui.film) return;
    const first = ui.drawn === 0, t = g.turn?.dice ? g.turn : g.last?.k === 'farkle' ? g.last : null;
    ui.drawn = g.rev;
    if (!first && t) tumble(t.dice.map((_, i) => i).filter((i) => !t.kept[i] && !F.isHeld(t, i)), g.last?.k === 'farkle');
  }
  function tumble(which, miss) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const i of which) {
      const el = document.getElementById('d' + i), spin = (i % 2 ? 1 : -1) * (300 + i * 40);
      el?.animate?.([{ transform: `translate(${(1 - (i % 3)) * 60}px,-70px) rotate(${spin}deg) scale(.7)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 420 + i * 40, easing: 'cubic-bezier(.2,.9,.3,1.15)' });
    }
    if (miss) document.getElementById('stamp')?.animate?.([{ transform: 'scale(.4)', opacity: 0 }, { opacity: 0, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 800, easing: 'ease-out' });
  }

  // ---- start up ------------------------------------------------------------

  async function connect() {
    const slow = setTimeout(() => { ui.late = true; if (ui.view !== 'new') render(); }, 10000);
    try { await (site ? connectSite() : connectClaude()); } catch { ui.net = 'off'; }
    clearTimeout(slow);
    if (online) {
      ui.net = 'on'; ui.late = false;
      if (ui.view === 'home') listGames();
      if (ui.view === 'game' && ui.id !== 'phone' && !stopWatch) open(ui.id);
    } else ui.net = 'off';
    render();
  }
  async function connectSite() {
    const s = S.siteStore(), moved = /^me-([0-9a-f]{32})$/.exec(cameWith);
    const keepTrying = async (ask) => { for (let n = 0; ; n++) { try { return await ask(); } catch (e) { if (n > 4) throw e; await new Promise((r) => setTimeout(r, 1500)); } } };
    if (moved) history.replaceState(null, '', location.pathname + '#games');
    const d = await keepTrying(s.hello);
    // An iPhone gives the app on the Home Screen its own cookies, so there it starts out as nobody. The first time, it becomes
    // the person who put it there, and after that it stays who it is. Any other private link asks first, there too.
    const own = moved && iPhone && homeApp ? moved[1].slice(0, 8) : '', had = own && recall('home');
    if (own && moved[1] !== d.key && !had && !(await keepTrying(s.mine)).length) Object.assign(d, await keepTrying(() => s.takeSeat(moved[1])));
    if (own && !had) keep('home', own);
    if (moved && moved[1] !== d.key && !(own && own === had)) {
      const who = await keepTrying(() => s.look(moved[1])), mine = await keepTrying(s.mine);
      ui.ask = { key: moved[1], ...who, lose: mine.length };
    }
    me = d.me; myKey = d.key; online = s;
    homeLink(); checkBell();
  }
  async function connectClaude() {
    const [db, user] = await Promise.all([self.claude?.use?.('db') ?? null, self.claude?.use?.('user') ?? null]);
    if (!db) return;
    me = await user?.id?.() ?? null;
    if (!me) { me = recall('me') || 'd_' + crypto.randomUUID(); keep('me', me); } // some guests have no id, so this browser stands in for them
    if ((await user?.can?.('data.write')) === false) ui.readOnly = true;
    online = S.claudeStore(db, me);
  }

  function boot(was) {
    const [v, id] = fromHash();
    if (was?.form) ui.form = was.form;
    if (v === 'home' && was?.view && was.view !== 'home') go(was.view, was.id); else go(v, id);
    if (was?.sel && ui.game && was.rev === ui.game.rev) { ui.sel = was.sel; render(); }
    connect();
  }
  const hot = self.claude?.hot;
  hot?.snapshot?.(() => ({ view: ui.view, id: ui.id, sel: ui.sel, rev: ui.game?.rev, form: ui.form }));
  if (hot?.ready) hot.ready(boot); else boot(hot?.data ?? {});
  setInterval(() => { if (!document.hidden && !ui.busy && (ui.view === 'home' || (ui.view === 'game' && ui.game?.status === 'playing' && !mine(ui.game)))) render(); }, 60000);
}

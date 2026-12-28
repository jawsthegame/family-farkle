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

  const ui = {
    view: 'home', id: null, game: null, sel: [], net: 'wait', readOnly: false, games: null, late: false,
    busy: false, shake: false, msg: '', bad: false, sure: '', open: {}, drawn: 0, fresh: 0, copied: '',
    ask: null,
    form: { mode: 'own', names: ['', ''], target: 10000, open: F.OPEN },
  };
  let stopWatch = null, stopList = null;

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
    stopWatch?.(); stopList?.(); stopWatch = stopList = null;
    Object.assign(ui, { view, id, game: null, sel: [], sure: '', msg: '', bad: false, busy: false, shake: false, drawn: 0, fresh: 0, copied: '', missing: false });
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
      const now = JSON.stringify(rows.map((r) => [r.id, r.g.rev]));
      if (ui.view === 'home' && now !== ui.listed) { ui.listed = now; render(); }
    }, () => { ui.games = ui.games || []; if (ui.view === 'home') render(); });
  }

  function open(id) {
    if (id === 'phone') { show(phone.read()); return; }
    if (!online) return; // connect() calls this again
    stopWatch = online.watch(id, (g) => { if (ui.id === id) show(g); }, () => { say('Lost touch with this game. Close the page and open it again.', true); render(); });
    ui.late = false;
    setTimeout(() => { if (ui.id === id && !ui.game && !ui.missing) { ui.late = true; render(); } }, 10000);
  }

  // A newer copy of the open game arrived, from this phone or someone else's.
  function show(g) {
    ui.missing = !g;
    if (g && ui.game && g.rev < ui.game.rev) return;
    const same = g && ui.game && g.rev === ui.game.rev;
    ui.game = g;
    if (same) return;
    if (ui.game) { ui.sel = g.turn?.dice && mine(g) ? g.turn.dice.map((_, i) => i).filter((i) => F.isHeld(g.turn, i)) : []; ui.sure = ''; } // held dice stay picked until let go
    if (g?.last && !(ui.id !== 'phone' && ui.drawn === 0)) announce(g);
    render();
  }
  function announce(g) {
    const n = g.players[g.last.p].name;
    live.textContent = g.last.k === 'farkle' ? `${n} farkled and lost ${g.last.n} points. ${FarklePuns.pun(g)}` : `${n} banked ${g.last.n} points.`;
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
      if (next.rev > (ui.game?.rev ?? 0)) show(next); else render();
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
    try { await store().remove(id); go('home'); } catch (e) { fail(e); render(); }
  }

  function copyText(key, text) {
    const done = (ok) => { ui.copied = ok ? key : ''; ui.showText = ok ? '' : text; render(); };
    try { navigator.clipboard.writeText(text).then(() => done(true), () => done(false)); } catch { done(false); }
  }
  const gameLink = () => (site ? location.origin + '/#game-' + ui.id : PAGE_URL ? PAGE_URL + '#game-' + ui.id : '');

  // ---- drawing -------------------------------------------------------------

  const btn = (id, label, onclick, cls = '', off = false) => h('button', { id, class: 'btn ' + cls, type: 'button', disabled: off, onclick }, label);
  // Asks once more in place before doing something that can't be undone.
  const sureBtn = (id, label, sure, onclick) => btn(id, ui.sure === id ? sure : label, () => { if (ui.sure === id) { ui.sure = ''; onclick(); } else { ui.sure = id; render(); } }, ui.sure === id ? 'sun full' : 'alt full', ui.busy);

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
    'Roll all five dice. Keep at least one die that scores, then roll the rest or bank your points.',
    'If a roll has nothing that scores, that is a farkle. Your turn ends and its points are gone.',
    'If all your dice score, you have hot dice. You can roll them all again and add to the same turn.',
    'Dice only combine when they come from the same roll, except for a straight. Beside a die that scores, you can hold others for a straight and roll the rest. If that roll scores nothing and does not finish the straight, it is a farkle.',
    `A straight is worth ${num(F.SCORES.straight)} for all five dice together, however many rolls it took.`,
    r ? (r.open ? `To get on the board you need ${num(r.open)} in one turn. After that you can bank any amount.` : 'You can bank any amount from your first turn.')
      : `To get on the board you need ${F.OPEN} in one turn, unless you turn that off when you start.`,
    `When someone banks ${r ? num(r.target) : 'the winning score'} or more, everyone else gets one last turn. The highest score wins, and a tie goes to whoever got there first.`,
  ].map((t) => h('li', null, t)));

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
    const names = g.players.map((p) => p.name), my = g.players.find((p) => p.id === me), cur = F.current(g);
    let title = list(names), sub, side = '', cls = '';
    if (g.status === 'lobby') { sub = my ? 'Waiting to start' : g.players.length >= F.MAX_PLAYERS ? 'Full' : 'Open to join'; side = my ? 'Open' : 'Join'; }
    else if (g.status === 'over') { const w = g.players.find((p) => p.id === g.winner); sub = `${w ? w.name : 'Nobody'} won, ${ago(g.updated)}`; side = w ? num(w.score) : ''; }
    else if (cur.id === me) { sub = `Your turn, since ${ago(g.turn.at)}`; side = 'Play'; cls = 'now'; }
    else { sub = `${cur.name}'s turn, since ${ago(g.turn.at)}`; side = my && !my.left ? num(my.score) : 'Watch'; }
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
      try { const d = await online.takeSeat(key); me = d.me; myKey = d.key; ui.games = null; ui.listed = ''; if (name) keep('name', name); done(); } catch (e) { ui.busy = false; fail(e); render(); }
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
      group('Open to join', games.filter(({ g }) => g.status === 'lobby' && !inIt(g))),
      local && local.status !== 'over' && h('section', null, h('h2', null, 'On this phone'), h('ul', { class: 'games' }, h('li', null,
        h('button', { type: 'button', id: 'resume', onclick: () => go('game', 'phone') }, h('b', null, list(local.players.map((p) => p.name))), h('span', null, `${F.current(local).name}'s turn`), h('i', null, 'Play'))))),
      btn('new', 'New game', () => go('new'), 'full'),
      ui.net === 'off' && h('p', { class: 'plain' }, site ? "Your online games can't be reached right now. Check your connection and reload. You can still pass one phone around." : 'To play from separate phones, sign in to Claude and ask whoever sent you this page to let you edit. You can still pass one phone around.'),
      ui.net === 'wait' && h('p', { class: 'soft small' }, ui.late ? 'Still trying to reach your online games. You can pass one phone around in the meantime.' : 'Looking for your online games.'),
      ui.net === 'on' && ui.readOnly && h('p', { class: 'plain' }, 'You can watch games here but not play yet. Ask whoever sent you this page to let you edit.'),
      group('Watch', playing.filter(({ g }) => !inIt(g)).slice(0, 5)),
      group('Finished', games.filter(({ g }) => g.status === 'over').slice(0, 5)),
    );
    if (site && myKey && games.length) out.push(fold('move', 'Use another phone', h('p', null, 'This phone remembers who you are. To play the same games on another phone or browser, open your own link there. Keep it to yourself, since anyone with it can take your turns.'), copyBox('me', 'Copy my link', location.origin + '/#me-' + myKey)));
    return [!site && header(false), h('div', { class: 'home' },
      h('div', { class: 'hero' }, h('div', { svg: heroArt() }), h('h1', null, 'Farkle'), h('p', null, 'Roll, keep what scores, and stop before your luck does.')),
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
      inIt && copyBox('invite', 'Copy an invite', `Join my game of Farkle: ${gameLink() || 'open the Farkle page and look under Open to join'}`, alone ? 'full' : 'alt full'),
      inIt && h('p', { class: 'soft small' }, site ? 'Send it to everyone who should play. They open the link and type a name.' : 'Each person has to be added to this page in Share before the invite works for them.'),
      host && alone && startBtn,
      inIt && sureBtn('leave', g.players.length > 1 ? 'Leave this game' : 'Delete this game', g.players.length > 1 ? 'Tap again to leave' : 'Tap again to delete', () => act({ do: 'leave' }, { home: true }))];
  }

  function scoreboard(g) {
    const cur = F.current(g);
    return h('ul', { class: 'scores' + (g.players.length > 3 ? ' many' : ''), 'aria-label': 'Scores' }, g.players.map((p) => {
      const tag = p.left ? 'Left' : p.id === g.winner ? 'Won' : g.final && g.status === 'playing' && g.final.by === p.id ? 'To beat' : p.id === me && ui.id !== 'phone' ? 'You' : '';
      return h('li', { class: (cur && cur.id === p.id) || p.id === g.winner ? 'now' : p.left ? 'left' : '', 'aria-current': cur && cur.id === p.id ? 'true' : null },
        h('span', { class: 'bar', style: `width:${Math.min(100, (100 * p.score) / g.rules.target)}%` }), h('span', { class: 'who' }, p.name), tag && h('span', { class: 'tag' }, tag), h('span', { class: 'pts' }, num(p.score)));
    }));
  }

  function tray(g, my) {
    const t = g.turn, fromTurn = !!t?.dice, d = fromTurn ? t : g.last, freeNow = fromTurn && my && !ui.busy;
    const all = Array.from({ length: F.sizeOf(g) }, (_, i) => i), free = d ? all.filter((i) => !d.kept[i]) : [], useful = fromTurn ? F.useful(t) : new Set();
    const dice = h('div', { class: 'dice' + (all.length === 5 ? ' five' : '') + (ui.shake ? ' shake' : '') + (free.every((i) => ui.sel.includes(i)) ? ' all' : ''), id: 'dice', role: 'group', 'aria-label': 'Dice' }, all.map((i) => {
      if (!d) return h('span', { class: 'die blank' });
      const n = d.dice[i], kept = d.kept[i], held = F.isHeld(d, i), on = my && fromTurn ? ui.sel.includes(i) : held && fromTurn, dull = fromTurn ? !kept && !useful.has(i) : g.last.k === 'farkle' && !kept;
      const label = `${n}, ${kept ? 'kept' : on ? (held ? 'held for a straight' : 'picked') : dull ? 'does not score' : held ? 'was held' : 'can be kept'}`;
      return h('button', { type: 'button', id: 'd' + i, class: 'die' + (kept ? ' kept' : held && on ? ' on held' : on ? ' on' : dull ? ' dull' : ''), svg: face(n), 'aria-label': label, 'aria-pressed': String(on), disabled: !freeNow || kept || dull,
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
    let msg = ui.msg;
    if (!msg && my && !ui.busy) {
      if (!t.dice) msg = one ? `${cur.name}, it's your turn.` : "It's your turn.";
      else if (!news.length) msg = ui.sel.length ? 'Tap the new dice you want to keep.' : 'Tap the dice you want to keep.';
      else if (!pts) msg = news.length === 1 && !ui.sel.some((i) => F.isHeld(t, i)) ? (F.keeps(t.dice, free).some((k) => k.pick.length > 1 && k.pick.every((i) => t.dice[i] === t.dice[news[0]])) ? 'That die needs others with it to score.' : 'That die needs one that scores beside it.') : j.why;
      else if (j.why) msg = j.why;
      else if (holding.length) msg = `You're holding ${list(holding.map(String))} for a straight. If you roll and nothing scores, it's a farkle.${block ? ' ' + block : ''}`;
      else if (block) msg = block;
      else if (left === 0) msg = 'They all score. You can roll all your dice again.';
    }
    if (!msg && !my) msg = t.dice ? `${cur.name} is rolling.` : `Waiting for ${cur.name}.`;
    const best = my && t.dice ? F.bestChoice(t) : null;
    const skipOk = !one && !ui.readOnly && F.canSkip(g, me, Date.now()), inIt = one || F.active(g).some((p) => p.id === me);
    return [scoreboard(g),
      need > 0 && h('p', { class: 'notice' }, `Last turn for ${my && !one ? 'you' : cur.name}: ${num(need)} or more takes the lead.`),
      tray(g, my),
      (my || t.dice) && h('div', { class: 'turn' }, h('span', null, h('strong', { id: 'turnpts' }, num(total)), h('span', { class: 'soft' }, ' this turn')),
        h('div', null, j.straight ? `Straight: ${num(F.SCORES.straight)} for all of them` : pts ? `${F.describe(picked(j.score || jb.score), size)}: +${num(pts)}` : my && best && !ui.busy ? h('button', { type: 'button', class: 'link', id: 'best', onclick: () => { const more = [...best.pick, ...ui.sel.filter((i) => F.isHeld(t, i) && !best.pick.includes(i))]; ui.sel = F.judge(t, more).why ? best.pick : more; say(''); render(); } }, best.straight ? 'Pick the straight' : `Pick the best ${num(best.pts)}`) : '')),
      h('p', { class: 'msg' + (ui.bad ? ' bad' : ''), id: 'msg' }, msg),
      my && h('div', { class: 'act row' },
        t.dice && btn('bank', pts && !block ? `Bank ${num(total)}` : 'Bank', doBank, 'sun', ui.busy || !!jb.why || !!block),
        btn('roll', ui.shake ? 'Rolling' : !t.dice ? 'Roll the dice' : !pts || j.why ? 'Roll again' : left === 0 ? '…and rolling!' : `Roll ${left} ${left === 1 ? 'die' : 'dice'}`, doRoll, '', ui.busy || (!!t.dice && !!j.why))),
      !my && inIt && h('div', { class: 'plain' }, h('span', null, `Their turn started ${ago(t.at)}. This page doesn't send alerts, so a message can help.`),
        copyBox('nudge', `Copy a note for ${cur.name}`, `${cur.name}, it's your turn in Farkle${gameLink() ? ': ' + gameLink() : '.'}`),
        skipOk && sureBtn('skip', `Skip ${cur.name}'s turn`, 'Tap again to skip', () => act({ do: 'skip' }))),
      !inIt && site && h('p', { class: 'plain' }, 'You are watching this game. If you joined it in another browser or app, open it there, or use "Use another phone" there to bring your place here.'),
      extras(g, inIt)];
  }

  function extras(g, inIt) {
    const one = ui.id === 'phone', host = g.host === me, others = F.active(g).filter((p) => p.id !== me);
    const words = { bank: 'banked', farkle: 'farkled', left: 'left', removed: 'was removed', skip: 'was skipped', final: 'set the score to beat' };
    return h('div', null,
      g.log.length > 0 && fold('log', 'Turn by turn', h('ul', { class: 'log' }, [...g.log].reverse().map((e) => h('li', null, h('span', null, `${g.players[e.p].name} ${words[e.k] || ''}`), h('b', null, e.k === 'bank' ? '+' + num(e.n) : e.k === 'farkle' && e.n ? 'lost ' + num(e.n) : ''))))),
      fold('scores', 'What scores', combos()),
      fold('rules', 'Rules', rules(g.rules)),
      inIt && g.status === 'playing' && fold('more', 'Leave or remove',
        one ? [...F.active(g).length > 2 ? F.active(g).map((p) => sureBtn('out-' + p.id, `Take ${p.name} out`, `Tap again to take ${p.name} out`, () => act({ do: 'leave' }, { who: p.id }))) : [], sureBtn('end', 'End this game', 'Tap again to end it', drop)]
          : [sureBtn('leave', 'Leave this game', 'Tap again to leave for good', () => act({ do: 'leave' })),
            host && others.map((p) => sureBtn('out-' + p.id, `Remove ${p.name}`, `Tap again to remove ${p.name}`, () => act({ do: 'remove', who: p.id })))]));
  }

  function over(g) {
    const w = g.players.find((p) => p.id === g.winner), one = ui.id === 'phone', inIt = one || F.active(g).some((p) => p.id === me);
    return [h('h1', { style: 'font-size:clamp(34px,10vw,52px);text-align:center;overflow-wrap:anywhere' }, w ? (w.id === me && !one ? 'You won!' : `${w.name} won!`) : 'Game over'),
      scoreboard(g), g.last && tray(g, false),
      h('p', { class: 'msg' + (ui.bad ? ' bad' : ''), id: 'msg' }, ui.msg),
      inIt && F.active(g).length > 1 && !ui.readOnly && btn('again', g.next ? 'Go to the next game' : 'Play again', again, 'full', ui.busy),
      btn('home', 'Back to games', () => go('home'), 'alt full'),
      extras(g, inIt),
      !one && g.host === me && sureBtn('delete', 'Delete this game', 'Tap again to delete', drop)];
  }

  function gameView() {
    const g = ui.game;
    if (!g) {
      const text = ui.missing ? 'This game is gone. Whoever made it may have deleted it.' : ui.net === 'off' ? site ? "This game can't be reached right now. Check your connection and reload." : 'To open this game, sign in to Claude and ask whoever sent you the link to add you to this page.' : ui.late ? 'This game can\'t be reached yet. Check your connection.' : 'Opening the game.';
      return [header(true), h('p', { class: 'plain' }, text), ui.missing && btn('home', 'Back to games', () => go('home'), 'full')];
    }
    return [header(true), g.status === 'lobby' ? lobby(g) : g.status === 'over' ? over(g) : playing(g)];
  }

  function render() {
    const at = document.activeElement, fid = at && app.contains(at) ? at.id : '', caret = fid && at.type === 'text' ? [at.selectionStart, at.selectionEnd] : null;
    const kids = ui.view === 'home' ? home() : ui.view === 'new' ? newGame() : gameView();
    app.className = ui.view === 'home' ? 'wide' : '';
    app.replaceChildren(...kids.flat(3).filter((x) => x && x !== true));
    if (fid) { const el = document.getElementById(fid); if (el && !el.disabled) { el.focus({ preventScroll: true }); if (caret) el.setSelectionRange(...caret); } }
    throwDice();
  }

  // Dice tumble in once for each new roll, whoever rolled it.
  function throwDice() {
    const g = ui.game;
    if (ui.view !== 'game' || !g || g.rev === ui.drawn || ui.shake) return;
    const first = ui.drawn === 0, t = g.turn?.dice ? g.turn : g.last?.k === 'farkle' ? g.last : null;
    ui.drawn = g.rev;
    if (first || !t || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < t.dice.length; i++) {
      if (t.kept[i] || F.isHeld(t, i)) continue;
      const el = document.getElementById('d' + i), spin = (i % 2 ? 1 : -1) * (300 + i * 40);
      el?.animate?.([{ transform: `translate(${(1 - (i % 3)) * 60}px,-70px) rotate(${spin}deg) scale(.7)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 420 + i * 40, easing: 'cubic-bezier(.2,.9,.3,1.15)' });
    }
    if (g.last?.k === 'farkle') document.getElementById('stamp')?.animate?.([{ transform: 'scale(.4)', opacity: 0 }, { opacity: 0, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 800, easing: 'ease-out' });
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
    if (moved && moved[1] !== d.key) {
      const who = await keepTrying(() => s.look(moved[1])), mine = await keepTrying(s.mine);
      ui.ask = { key: moved[1], ...who, lose: mine.length };
    }
    me = d.me; myKey = d.key; online = s;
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

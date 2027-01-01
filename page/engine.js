/* Farkle rules. No screen code and no storage code in here: every move takes a game, returns a new one,
   and throws a GameError if the move is not allowed. Works in the page and in Node. */
(function (root) {
  const OPEN_WAIT = 24 * 3600 * 1000; // how long a turn sits before another player may put them on hold
  const GREEDY = 450; // losing more than this to a farkle is greedy guts
  const MAX_PLAYERS = 8;
  const LOG_MAX = 60;
  const CHAT_MAX = 100; // messages kept per game
  const SAY_MAX = 200;  // letters in one message
  // Reactions players can send. The second word is how it moves on the other screens (see .fx in index.html).
  const REACTIONS = { '😂': 'shake', '🔥': 'rise', '👏': 'clap', '🐔': 'run', '💩': 'drop', '😭': 'rain' };
  const REEL_MAX = 40;  // rolls kept so that other players can watch them
  const DICE = 5;       // the family plays with five. Games also work with six (rules.dice), which adds the six dice sets below.
  const OPEN = 750;     // points needed in one turn to get on the board

  class GameError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  const no = (code, message) => { throw new GameError(code, message); };
  const copy = (x) => JSON.parse(JSON.stringify(x));

  // ---- scoring -------------------------------------------------------------

  const counts = (dice) => { const c = [0, 0, 0, 0, 0, 0, 0]; for (const d of dice) c[d]++; return c; };
  // The family's scoring. Change the points here and both the game and its score card follow.
  // kind lists three, four, five (and six) of each number: 10, 20 and 100 times what one is worth, counting a 1 as 100 and a 2 as 20.
  const SCORES = {
    single: { 1: 100, 5: 50 },
    kind: {
      1: { 3: 1000, 4: 2000, 5: 10000, 6: 100000 },
      2: { 3: 200, 4: 400, 5: 2000, 6: 4000 },
      3: { 3: 300, 4: 600, 5: 3000, 6: 6000 },
      4: { 3: 400, 4: 800, 5: 4000, 6: 8000 },
      5: { 3: 500, 4: 1000, 5: 5000, 6: 10000 },
      6: { 3: 600, 4: 1200, 5: 6000, 6: 12000 },
    },
    straight: 750,
    fullHouse: 1000,              // three of one number and two of another, five dice only
    twoPair: { 1: 300, 5: 250 },  // two pair and a 1, or two pair and a 5, all in one roll of five dice
    threePairs: 1500, fourAndPair: 1500, twoTriplets: 2500,
  };

  // Every die different and in a row: 1 to 5 or 2 to 6 with five dice, 1 to 6 with six.
  const isStraight = (dice, size) => dice.length === size && new Set(dice).size === size && Math.max(...dice) - Math.min(...dice) === size - 1;

  const isFullHouse = (dice, size) => size === 5 && dice.length === 5 && counts(dice).includes(3) && counts(dice).includes(2);

  // Two pair with a 1 or a 5 left over: gives that odd die, or 0.
  function twoPairOdd(dice, size) {
    if (size !== 5 || dice.length !== 5) return 0;
    const c = counts(dice);
    return c.filter((n) => n === 2).length === 2 && SCORES.twoPair[c.indexOf(1)] ? c.indexOf(1) : 0;
  }

  // Best score that uses EVERY die given, or 0 if some die is left over. `size` is how many dice the game has.
  function scoreAll(dice, size = DICE) {
    if (!dice.length || dice.length > size) return 0;
    const c = counts(dice);
    let best = isStraight(dice, size) ? SCORES.straight : isFullHouse(dice, size) ? SCORES.fullHouse : SCORES.twoPair[twoPairOdd(dice, size)] || 0;
    if (dice.length === 6) {
      const seen = c.filter((n) => n > 0).sort((a, b) => b - a).join('');
      if (seen === '222') best = SCORES.threePairs;
      if (seen === '42') best = SCORES.fourAndPair;
      if (seen === '33') best = SCORES.twoTriplets;
    }
    let sum = 0;
    for (let f = 1; f <= 6; f++) {
      if (!c[f]) continue;
      const s = faceScore(f, c[f]);
      if (!s) return best;
      sum += s;
    }
    return Math.max(best, sum);
  }

  function faceScore(face, n) {
    const single = SCORES.single[face] || 0;
    let best = single * n;
    for (let k = 3; k <= n; k++) {
      const set = SCORES.kind[face][k];
      const rest = n - k;
      if (rest && !single) continue;
      best = Math.max(best, set + single * rest);
    }
    return best;
  }

  // Every way to keep some of these positions so that all of them score.
  function keeps(dice, free) {
    const out = [];
    for (let m = 1; m < 1 << free.length; m++) {
      const pick = free.filter((_, i) => m & (1 << i));
      const pts = scoreAll(pick.map((i) => dice[i]), dice.length);
      if (pts) out.push({ pick, pts });
    }
    return out;
  }

  // The best keep to suggest. Between equal scores, using every die wins (you get to roll them all again), then using the fewest.
  function bestKeep(dice, free) {
    const all = (k) => (k.pick.length === free.length ? 0 : k.pick.length);
    return keeps(dice, free).sort((a, b) => b.pts - a.pts || all(a) - all(b))[0] || null;
  }

  // ---- holding dice ------------------------------------------------------------
  // A turn's dice are kept (they scored, and stay put), held (set aside, worth nothing yet, free to let go of again)
  // or fresh (just rolled). Any dice can be held, but dice from different rolls only ever combine into a straight.

  const free = (t) => t.dice.map((_, i) => i).filter((i) => !t.kept[i]);
  const isHeld = (t, i) => !!(t.held && t.held[i]);

  // What picking these dice comes to: { score, hold, pts, straight }, or { why } if it isn't allowed.
  // score and hold are positions, and pts is what the turn gains, which can be 0 when rolling on.
  function judge(t, pick, banking = false) {
    const size = t.dice.length, at = (list) => list.map((i) => t.dice[i]), kept = t.dice.map((_, i) => i).filter((i) => t.kept[i]);
    const full = kept.length + pick.length === size;
    // A straight scores as one, however many rolls it took, in place of any 1 or 5 already counted.
    if (full && isStraight(at([...kept, ...pick]), size)) {
      return { score: pick, hold: [], straight: true, pts: SCORES.straight - at(kept).reduce((n, d) => n + SCORES.single[d], 0) };
    }
    if (!pick.length) return { why: 'Pick at least one die to keep.' };
    const fresh = pick.filter((i) => !isHeld(t, i)), every = scoreAll(at(fresh), size);
    const best = every ? { pick: fresh, pts: every } : bestKeep(t.dice, fresh) || { pick: [], pts: 0 };
    const hold = pick.filter((i) => !best.pick.includes(i));
    if (banking) return best.pts ? { score: best.pick, hold: [], pts: best.pts } : { why: 'Pick a new die that scores before you bank.' };
    if (full && hold.length) return { why: 'Leave at least one die to roll.' };
    return { score: best.pick, hold, pts: best.pts };
  }

  // Every pick that scores with nothing held, the finished straight included.
  function choices(t) {
    const all = free(t), fresh = all.filter((i) => !isHeld(t, i)), out = keeps(t.dice, fresh), j = fresh.length < t.dice.length && judge(t, all);
    if (j && j.straight) out.push({ pick: all, pts: j.pts, straight: true });
    return out;
  }
  const bestChoice = (t) => choices(t).reduce((a, b) => (!a || b.pts > a.pts || (b.pts === a.pts && b.pick.length === free(t).length) ? b : a), null);

  // Dice that score right now, alone or with others. The rest can still be held.
  const useful = (t) => new Set(choices(t).flatMap((c) => c.pick));

  const canScore = (dice, size = dice.length) => dice.some((d) => SCORES.single[d]) || counts(dice).some((n) => n > 2) || scoreAll(dice, size) > 0;

  function describe(dice, size = DICE) {
    const c = counts(dice), name = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
    const plural = (f, n) => (n === 1 ? name[f] : name[f] + (f === 6 ? 'es' : 's'));
    const total = scoreAll(dice, size);
    if (!total) return '';
    if (isStraight(dice, size)) return 'Straight';
    if (isFullHouse(dice, size) && total === SCORES.fullHouse) return 'Full house';
    if (twoPairOdd(dice, size)) return `Two pair and a ${twoPairOdd(dice, size)}`;
    if (dice.length === 6) {
      const seen = c.filter((n) => n > 0).sort((a, b) => b - a).join('');
      if (total === SCORES.threePairs && seen === '222') return 'Three pairs';
      if (total === SCORES.fourAndPair && seen === '42') return 'Four of a kind and a pair';
      if (total === SCORES.twoTriplets && seen === '33') return 'Two triplets';
    }
    const parts = [];
    for (let f = 1; f <= 6; f++) if (c[f]) parts.push(name[c[f]] + ' ' + plural(f, c[f]));
    const s = parts.join(' and ');
    return s[0].toUpperCase() + s.slice(1);
  }

  // ---- dice ----------------------------------------------------------------

  function fairDie() {
    const a = new Uint8Array(1);
    do { root.crypto.getRandomValues(a); } while (a[0] >= 252); // 252 = 42 * 6, so no face is favoured
    return (a[0] % 6) + 1;
  }

  // ---- games ---------------------------------------------------------------

  // Names lose anything that can't be seen (blank letters, marks that turn text around), so nobody shows up nameless.
  const cut = (s, n) => { let out = ''; for (const c of s) { if (out.length + c.length > n) break; out += c; } return out; }; // never splits an emoji
  function clean(s, n) {
    const t = cut(String(s || '').replace(/\s+/g, ' ').replace(/(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Co}\p{Cs}\u115f\u1160\u2800\u3164\uffa0]/gu, '').trim(), n).trim();
    return /[\p{L}\p{N}\p{P}\p{S}]/u.test(t) ? t : '';
  }
  const cleanName = (s) => clean(s, 16), cleanSay = (s) => clean(s, SAY_MAX);
  const newPlayer = (id, name) => ({ id, name: cleanName(name) || 'Player', score: 0, farkles: 0, left: false });

  function create({ id, name, target = 10000, open = OPEN, dice = DICE, now }) {
    return {
      v: 1, rev: 1, status: 'lobby', rules: { target, open, dice }, host: id,
      players: [newPlayer(id, name)], turn: null, final: null, last: null, log: [],
      winner: null, next: null, created: now, updated: now,
    };
  }

  const sizeOf = (g) => g.rules.dice || 6; // the first games saved had six and did not say so
  const freshTurn = (p, now) => ({ p, dice: null, kept: [], pts: 0, rolls: 0, hot: false, at: now });
  const seat = (g, id) => g.players.findIndex((p) => p.id === id);
  const active = (g) => g.players.filter((p) => !p.left);
  const current = (g) => (g.status === 'playing' ? g.players[g.turn.p] : null);

  function begin(g, now) {
    g.rev++; g.updated = now;
    return g;
  }
  // One step of a turn, kept so that other phones can play it back even if they weren't looking at the time.
  // r is the game's rev, d the dice after it, m what each die is (k kept, h held, . rolled), n the turn's points by then,
  // hot means all the dice had scored and were rolled again, and first is the first roll of a turn.
  function film(g, k, hot = false) {
    const t = g.turn, step = { r: g.rev, p: t.p, k, d: t.dice.join(''), m: t.dice.map((_, i) => (t.kept[i] ? 'k' : isHeld(t, i) ? 'h' : '.')).join(''), n: t.pts };
    if (hot) step.hot = true;
    if (t.rolls === 1 && k !== 'bank') step.first = true;
    g.reel = [...(g.reel || []), step].slice(-REEL_MAX);
  }
  function note(g, entry) { g.log.push(entry); if (g.log.length > LOG_MAX) g.log.shift(); }

  // Joining a game that is already going puts you in its lobby: you watch this one and are in the next.
  function join(g0, id, name, now) {
    const open = g0.status === 'lobby';
    if (open ? seat(g0, id) >= 0 : member(g0, id)) no('joined', 'You are already in this game.');
    if (!open && g0.next) no('next', 'The next game has already started. Go there to watch it.');
    if ((open ? g0.players : waiting(g0)).length >= MAX_PLAYERS) no('full', open ? 'This game is full.' : 'The lobby is full.');
    const wanted = cleanName(name) || 'Player', taken = [...g0.players, ...waiting(g0)].filter((p) => p.id !== id).map((p) => p.name.toLowerCase());
    let label = wanted;
    for (let n = 2; taken.includes(label.toLowerCase()); n++) label = cut(wanted, 14) + ' ' + n;
    if (!open) return inLobby(g0, [...waiting(g0), { id, name: label }]);
    const g = begin(copy(g0), now);
    g.players.push(newPlayer(id, label));
    return g;
  }

  // ---- the lobby of a game that is going -------------------------------------
  // People in it watch, can talk, and are in the next game. Like talk, coming and going leaves rev alone, so it never
  // spoils a roll. `hall` counts it instead.
  const waiting = (g) => g.waiting || [];
  const inLobby = (g0, who) => { const g = copy(g0); g.waiting = who; g.hall = (g.hall || 0) + 1; return g; };
  const member = (g, id) => active(g).find((p) => p.id === id) || waiting(g).find((p) => p.id === id);
  // Who plays the next game: everyone still here, then the lobby in the order they came, as far as there are seats.
  const nextUp = (g) => [...active(g), ...waiting(g)].slice(0, MAX_PLAYERS);

  function start(g0, id, now, first = 0) {
    if (g0.status !== 'lobby') no('started', 'This game has already started.');
    if (g0.host !== id) no('host', 'Only the person who made the game can start it.');
    if (g0.players.length < 2) no('alone', 'You need at least two players.');
    const g = begin(copy(g0), now);
    g.status = 'playing';
    g.turn = freshTurn(first % g.players.length, now);
    return g;
  }

  function myTurn(g, id) {
    if (g.status !== 'playing') no('over', 'This game is not being played right now.');
    if (current(g).id !== id) no('turn', 'It is not your turn.');
  }

  // Check a choice of dice (positions 0 to 5), add its points to the turn, and hold the rest of what was picked.
  function take(g, pick, banking) {
    const t = g.turn;
    if (!t.dice) no('roll', 'Roll first.');
    if (!Array.isArray(pick) || !pick.length) no('none', 'Pick at least one die to keep.');
    if (new Set(pick).size !== pick.length || pick.some((i) => !Number.isInteger(i) || i < 0 || i >= t.dice.length || t.kept[i])) no('pick', 'Those dice are not free.');
    const j = judge(t, pick, banking);
    if (j.why) no('score', j.why);
    t.pts += j.pts;
    for (const i of j.score) t.kept[i] = true;
    t.held = t.dice.map((_, i) => j.hold.includes(i));
  }

  function roll(g0, id, pick, now, die = fairDie) {
    myTurn(g0, id);
    const g = begin(copy(g0), now), t = g.turn;
    if (t.dice) {
      take(g, pick);
      t.hot = t.kept.every(Boolean);
      if (t.hot) t.kept = t.kept.map(() => false);
    } else { t.dice = Array(sizeOf(g)).fill(0); t.kept = t.dice.map(() => false); }
    const thrown = free(t).filter((i) => !isHeld(t, i));
    for (const i of thrown) t.dice[i] = die();
    t.rolls++; t.at = now;
    g.last = null;
    const miss = !choices(t).length;
    film(g, miss ? 'farkle' : 'roll', t.hot);
    if (miss) {
      const p = g.players[t.p];
      p.farkles++;
      g.last = { k: 'farkle', p: t.p, n: t.pts, dice: t.dice, kept: t.kept, held: t.held || null, rolls: t.rolls };
      note(g, { k: 'farkle', p: t.p, n: t.pts });
      pass(g, now);
    }
    return g;
  }

  // Why banking is not allowed right now, or '' if it is.
  function bankBlock(g, pts) {
    const p = current(g), need = g.rules.open;
    if (p.score === 0 && need && pts < need) return 'You need ' + need + ' in one turn to get on the board.';
    return '';
  }

  function bank(g0, id, pick, now) {
    myTurn(g0, id);
    const g = begin(copy(g0), now), t = g.turn, p = g.players[t.p];
    take(g, pick, true);
    const why = bankBlock(g, t.pts);
    if (why) no('open', why);
    p.score += t.pts;
    p.got = g.rev; // when, for a tie
    film(g, 'bank');
    g.last = { k: 'bank', p: t.p, n: t.pts, dice: t.dice, kept: t.kept, rolls: t.rolls };
    note(g, { k: 'bank', p: t.p, n: t.pts, s: p.score });
    if (!g.final && p.score >= g.rules.target) {
      const others = [];
      for (let k = 1; k < g.players.length; k++) {
        const q = g.players[(t.p + k) % g.players.length];
        if (!q.left) others.push(q.id);
      }
      g.final = { by: p.id, order: [p.id, ...others], queue: others };
      note(g, { k: 'final', p: t.p });
    }
    return pass(g, now);
  }

  // The turn is over. Someone who was on hold goes again first, for the turns they missed.
  function pass(g, now) {
    const from = g.turn.p, p = g.players[from];
    if (p.owed && !p.left) { p.owed--; g.turn = { ...freshTurn(from, now), extra: true }; return g; }
    return next(g, from, now);
  }
  // Whoever is on hold is passed over, and that turn is saved for them. In the last round their one turn stays in the line
  // (`stays` is for someone put on hold just now), and the game ends when nobody else is left in it.
  const here = (g) => active(g).filter((p) => !p.hold);
  const stillIn = (p) => !p.left && (!p.hold || !!p.done); // who can still win as things stand
  function next(g, from, now, stays) {
    const free = () => { if (!here(g).length) for (const p of g.players) p.hold = false; }; // everyone who could play has left
    if (g.final) {
      if (!stays) g.final.queue = g.final.queue.filter((x) => x !== g.players[from].id);
      if (!g.players.some(stillIn)) free();
      const id = g.final.queue.find((x) => here(g).some((p) => p.id === x));
      if (!id) return finish(g);
      const i = seat(g, id), p = g.players[i];
      g.turn = freshTurn(i, now);
      if (p.done) { p.owed--; g.turn.extra = true; }
      return g;
    }
    free();
    for (let k = 1; k <= g.players.length; k++) {
      const i = (from + k) % g.players.length, p = g.players[i];
      if (p.left) continue;
      if (!p.hold) { g.turn = freshTurn(i, now); return g; }
      p.owed = (p.owed || 0) + 1;
    }
    return finish(g);
  }

  function finish(g) {
    g.status = 'over';
    g.turn = null;
    // Whoever is still on hold is out, unless they had their last turn. A tie goes to whoever got there first. Games from before that was kept go by the order of the turns.
    const order = g.final ? g.final.order : g.players.map((p) => p.id), known = active(g).every((p) => p.got || !p.score);
    const inGame = (g.players.some(stillIn) ? g.players.filter(stillIn) : active(g)).sort((a, b) => b.score - a.score || (known ? (a.got || 0) - (b.got || 0) : 0) || order.indexOf(a.id) - order.indexOf(b.id));
    g.winner = inGame.length ? inGame[0].id : null;
    return g;
  }

  // Leave, or be taken out by the host. `by` is whoever asked for it.
  function remove(g0, id, by, now) {
    if (waiting(g0).some((p) => p.id === id)) {
      if (by !== id && by !== g0.host) no('host', 'Only the person who made the game can remove someone.');
      if (g0.next) no('next', by === id ? 'The next game has already started. You can leave it there.' : 'The next game has already started. You can remove them there.');
      return inLobby(g0, waiting(g0).filter((p) => p.id !== id));
    }
    const i = seat(g0, id);
    if (i < 0) no('gone', 'That player is not in this game.');
    if (by !== id && by !== g0.host) no('host', 'Only the person who made the game can remove a player.');
    if (g0.status === 'over') no('over', 'This game is over.');
    if (g0.players[i].left) no('gone', 'That player already left.');
    const g = begin(copy(g0), now);
    if (g.status === 'lobby') {
      g.players.splice(i, 1);
      if (!g.players.length) g.status = 'gone';
      else if (g.host === id) g.host = g.players[0].id;
      return g;
    }
    const theirs = g.turn.p === i;
    g.players[i].left = true;
    note(g, { k: by === id ? 'left' : 'removed', p: i });
    if (g.final) g.final.queue = g.final.queue.filter((x) => x !== id);
    if (g.host === id) { const h = here(g)[0] || active(g)[0]; if (h) g.host = h.id; }
    if (active(g).length < 2) { g.last = null; return finish(g); }
    if (theirs) { g.last = null; pass(g, now); }
    return g;
  }

  // The host can stop a game at any time. Nobody wins, and the scores stay as they were.
  function draw(g0, by, now) {
    if (g0.host !== by) no('host', 'Only the person who made the game can end it.');
    if (g0.status !== 'playing') no('over', 'This game is not being played right now.');
    const g = begin(copy(g0), now);
    note(g, { k: 'draw', p: seat(g, by) });
    return Object.assign(g, { status: 'over', turn: null, last: null, winner: null, draw: true });
  }

  // The host can put whoever's turn it is on hold, also themselves if they haven't rolled yet (after a roll it would be a way
  // out of bad dice). Anyone else in the game can once the turn has waited a full day. So must the host if it would end the
  // game there and then, since the host plays too and could win by it.
  const canHold = (g, by, now) => g.status === 'playing' && active(g).some((p) => p.id === by)
    && ((g.final && g.turn.extra) || here(g).some((p) => p.id !== current(g).id))
    && (current(g).id === by ? by === g.host && !g.turn.dice && !holdEnds(g) : (by === g.host && !holdEnds(g)) || now - g.turn.at >= OPEN_WAIT);
  const holdEnds = (g) => !!g.final && !g.final.queue.some((id) => id !== current(g).id && here(g).some((p) => p.id === id));

  // `whom` is who the page meant, so a turn that changed a moment ago never costs someone else theirs.
  function hold(g0, by, now, whom) {
    if (whom && g0.status === 'playing' && current(g0).id !== whom) no('stale', 'That turn just ended. Here is where the game stands now.');
    if (!canHold(g0, by, now)) no('wait', g0.status !== 'playing' ? 'This game is not being played right now.' : current(g0).id === by ? 'You can\'t go on hold in this turn. Finish it first.'
      : !here(g0).some((p) => p.id !== current(g0).id) ? 'Everyone else is on hold, so somebody has to come back first.' : g0.host === by ? 'That would end the game, so this turn has to wait a full day first.' : 'You can put someone on hold once their turn has waited a full day.');
    const g = begin(copy(g0), now), from = g.turn.p, p = g.players[from], q = g.final && g.final.queue;
    note(g, { k: 'hold', p: from });
    g.last = null;
    p.hold = true;
    if (!q || g.turn.extra) p.owed = (p.owed || 0) + 1;
    if (q && g.turn.extra) { p.done = true; if (!q.includes(p.id)) q.push(p.id); } // had their last turn, so the score counts even if they don't come back
    return next(g, from, now, true);
  }

  // Back in the game, by themselves or by the host. Their saved turns come when it's their turn. This leaves rev alone, like
  // the lobby does, so it never spoils the roll of whoever is playing.
  function back(g0, id, by) {
    if (g0.status !== 'playing') no('over', 'This game is not being played right now.');
    const i = seat(g0, id);
    if (i < 0 || g0.players[i].left) no('gone', 'That player is not in this game.');
    if (by !== id && by !== g0.host) no('host', 'Only the person who made the game can bring someone back.');
    if (!g0.players[i].hold) return g0; // tapped twice
    const g = copy(g0);
    g.players[i].hold = false;
    note(g, { k: 'back', p: i });
    g.hall = (g.hall || 0) + 1;
    return g;
  }

  const greedy = (g) => !!g.last && g.last.k === 'farkle' && g.last.n > GREEDY;

  function rematch(g0, id, now, first = 0) {
    if (g0.status !== 'over') no('playing', 'This game is not over yet.');
    const who = nextUp(g0);
    if (!active(g0).some((p) => p.id === id)) no('gone', 'You were not in this game at the end.');
    if (who.length < 2) no('alone', 'You need at least two players.');
    const g = create({ id: who.some((p) => p.id === g0.host) ? g0.host : who[0].id, name: 'x', target: g0.rules.target, open: g0.rules.open, dice: sizeOf(g0), now });
    g.players = who.map((p) => newPlayer(p.id, p.name));
    g.status = 'playing';
    g.turn = freshTurn(first % who.length, now);
    g.again = true;
    const rest = waiting(g0).filter((p) => !who.some((q) => q.id === p.id));
    if (rest.length) g.waiting = copy(rest); // no seat left, so they are first in line for the one after
    if (g0.chat) g.chat = copy(g0.chat).map((m) => ({ ...m, k: 0 })); // the trash talk goes on
    return g;
  }

  // Trash talk and reactions. They leave rev alone, so they never get in the way of someone's roll. `talk` counts them instead,
  // and each one keeps its number (k), so a phone can tell which are new to it.
  function post(g0, p, m, now) {
    const g = copy(g0);
    g.talk = (g.talk || 0) + 1;
    g.chat = [...(g.chat || []), { id: p.id, name: p.name, ...m, at: now, k: g.talk }];
    const fx = g.chat.filter((x) => x.fx);
    if (fx.length > CHAT_MAX / 4) g.chat.splice(g.chat.indexOf(fx[0]), 1); // so reactions can't push out what was said
    g.chat = g.chat.slice(-CHAT_MAX);
    return g;
  }
  const talker = (g, id) => member(g, id) || no('gone', 'Only players and people in the lobby can talk here.');
  function react(g, id, fx, now) {
    const p = talker(g, id);
    if (!Object.keys(REACTIONS).includes(fx)) no('move', 'That is not a reaction.');
    if ((g.chat || []).filter((m) => m.fx && m.id === id && now - m.at < 10000).length >= 8) no('slow', 'Easy. Give them a second to enjoy that.');
    return post(g, p, { text: '', fx }, now);
  }
  function say(g0, id, text, now) {
    const p = talker(g0, id), said = cleanSay(text), theirs = (g0.chat || []).filter((m) => m.id === id && !m.fx), last = theirs[theirs.length - 1];
    if (!said) no('empty', 'Type something first.');
    if (last && last.text === said && now - last.at < 20000) return g0; // sent twice by a bad connection
    if (theirs.length >= 5 && now - theirs[theirs.length - 5].at < 10000) no('slow', 'Easy. Give them a second to read that.');
    return post(g0, p, { text: said }, now);
  }

  // Every move as plain data, so a page or a server can make it: { do: 'roll', pick: [0, 3] } and so on.
  function apply(g, who, cmd, now, { die = fairDie, random = Math.random } = {}) {
    switch (cmd && cmd.do) {
      case 'join': return join(g, who, cmd.name, now);
      case 'start': return start(g, who, now, cmd.first ?? Math.floor(random() * g.players.length));
      case 'roll': return roll(g, who, cmd.pick || [], now, die);
      case 'bank': return bank(g, who, cmd.pick || [], now);
      case 'leave': return remove(g, who, who, now);
      case 'remove': return remove(g, cmd.who, who, now);
      case 'hold': return hold(g, who, now, cmd.whom);
      case 'skip': return no('old', 'Skipping has changed. Close Farkle, open it again, and then put them on hold.'); // a page from before the hold
      case 'back': return back(g, cmd.who || who, who);
      case 'draw': return draw(g, who, now);
      case 'say': return say(g, who, cmd.text, now);
      case 'react': return react(g, who, cmd.fx, now);
      default: return no('move', 'That is not a move.');
    }
  }
  // Joining, leaving, coming back, talking and calling it a draw are fine even if someone else moved a moment ago. Everything else is not.
  const anyRev = (cmd) => ['join', 'leave', 'remove', 'back', 'draw', 'say', 'react'].includes(cmd && cmd.do);

  // Points the current player still needs to go in front, during the last round.
  function toBeat(g) {
    if (!g.final || g.status !== 'playing') return 0;
    const me = current(g);
    return Math.max(...g.players.filter((p) => stillIn(p) && p.id !== me.id).map((p) => p.score)) + 1 - me.score;
  }

  const Farkle = { SCORES, DICE, OPEN, sizeOf, apply, anyRev, GameError, MAX_PLAYERS, OPEN_WAIT, scoreAll, keeps, bestKeep, canScore, judge, choices, bestChoice, useful, isHeld, describe, fairDie, cleanName, cleanSay, SAY_MAX, REACTIONS, create, join, start, roll, bank,
    bankBlock, GREEDY, greedy, remove, draw, waiting, member, nextUp, hold, canHold, holdEnds, back, rematch, current, active, seat, toBeat };
  root.Farkle = Farkle;
  if (typeof module !== 'undefined') module.exports = Farkle;
})(typeof globalThis !== 'undefined' ? globalThis : this);

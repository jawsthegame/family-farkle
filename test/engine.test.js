const test = require('node:test'), assert = require('node:assert/strict');
const F = require('../page/engine.js');
const S = (s, size) => F.scoreAll([...s].map(Number), size);

test('five dice: every combination', () => {
  const t = { 1:100,5:50,11:200,55:100,15:150,111:1000,222:200,666:600,1111:2000,2222:400,3333:600,4444:800,5555:1000,6666:1200,11111:10000,22222:2000,33333:3000,55555:5000,66666:6000,12222:500,
    12345:750,23456:750,54321:750,12233:300,16633:300,15522:300,52233:250,51122:250,11552:0,22334:0,22336:0,1223:0,13456:0,1234:0,2345:0,22233:1000,11122:1000,11155:1100,22211:1000,55511:1000,66611:1000,66622:1000,2223:0,33331:700,15555:1100,2:0,22:0,111111:0 };
  for (const [k, v] of Object.entries(t)) assert.equal(S(k), v, k);
});
test('six dice: every combination', () => {
  const t = { 1:100,5:50,11:200,55:100,15:150,111:1000,222:200,333:300,444:400,555:500,666:600,1111:2000,2222:400,6666:1200,
    11111:10000,33333:3000,111111:100000,222222:4000,666666:12000,123456:750,112233:1500,445566:1500,222255:1500,111155:2100,222444:2500,111555:2500,
    333366:1500, 2:0,23:0,22:0,2223:0,1112:0,2221:300,2225:250,22215:350,55551:1100,111122:1500,22221:500,222211:1500,222215:550,
    22222:2000,222225:2050,222224:0,11234:0,12345:0,223344:1500, 115:250,1155:300,333155:500,
    11155:1100,111116:0,111115:10050,555551:5100 };
  for (const [k, v] of Object.entries(t)) assert.equal(S(k, 6), v, k);
});

test('scores agree with an independent brute force over all 6^n throws', () => {
  // second implementation: split the dice into named melds in every way
  const melds = (c, n, size) => { const o = [];
    if (c[1]) o.push([[1], 100]); if (c[5]) o.push([[5], 50]);
    for (let f = 1; f <= 6; f++) for (let k = 3; k <= c[f]; k++) o.push([Array(k).fill(f), f === 1 ? [1000, 2000, 10000, 100000][k - 3] : f * [100, 200, 1000, 2000][k - 3]]);
    const d = [1, 2, 3, 4, 5, 6].filter((f) => c[f]); if (size === 5 && n === 5 && d.length === 5 && d[4] - d[0] === 4) o.push([d, 750]);
    const q = c.slice(1).filter(Boolean).sort().join(); if (size === 5 && n === 5 && q === '2,3') o.push([[1, 2, 3, 4, 5, 6].flatMap((f) => Array(c[f]).fill(f)), 1000]); if (size === 5 && n === 5 && q === '1,2,2' && (c[1] === 1 || c[5] === 1)) o.push([[1, 2, 3, 4, 5, 6].flatMap((f) => Array(c[f]).fill(f)), c[1] === 1 ? 300 : 250]);
    if (n === 6) { const all = []; for (let f = 1; f <= 6; f++) for (let k = 0; k < c[f]; k++) all.push(f);
      const s = c.slice(1).filter(Boolean);
      if (s.length === 6) o.push([all, 750]);
      if (s.length === 3 && s.every((x) => x === 2)) o.push([all, 1500]);
      if (s.length === 2 && s.includes(4)) o.push([all, 1500]);
      if (s.length === 2 && s[0] === 3) o.push([all, 2500]); }
    return o; };
  for (const size of [5, 6]) {
  const memo = {};
  const best = (c) => { const n = c.reduce((a, b) => a + b, 0); if (!n) return 0; const k = c.join(); if (k in memo) return memo[k];
    let b = -1; for (const [d, p] of melds(c, n, size)) { const e = [...c]; d.forEach((x) => e[x]--); const r = best(e); if (r >= 0) b = Math.max(b, p + r); } return memo[k] = b; };
  let farkles = 0;
  for (let n = 1; n <= size; n++) for (let m = 0; m < 6 ** n; m++) {
    const d = []; let x = m; for (let i = 0; i < n; i++) { d.push(x % 6 + 1); x = Math.floor(x / 6); }
    const c = [0,0,0,0,0,0,0]; d.forEach((v) => c[v]++);
    assert.equal(F.scoreAll(d, size), Math.max(0, best(c)), d.join(''));
    const free = d.map((_, i) => i), some = F.keeps(size === n ? d : [...d, ...Array(size - n).fill(0)], free).length > 0;
    assert.equal(F.canScore(d, size), some, d.join(''));
    if (n === size && !some) farkles++;
  }
  console.log(size, 'dice, first roll farkles', farkles, 'of', 6 ** size);
  if (size === 6) assert.equal(farkles, 1080); // the known 2.3% chance
  }
});

const game = (n = 2, opt = {}) => { let g = F.create({ id: 'a', name: 'Ann', now: 0, dice: 6, open: 500, ...opt }); for (let i = 1; i < n; i++) g = F.join(g, 'abcdefgh'[i], 'P' + i, 0); return F.start(g, 'a', 0); };
const dice = (s) => { const q = [...s].map(Number); return () => { if (!q.length) throw Error('out of dice'); return q.shift(); }; };
const err = (code) => (e) => e instanceof F.GameError && e.code === code;

test('five dice: 750 to open, hot dice, straight, and a rematch keeps the rules', () => {
  let g = F.start(F.join(F.create({ id: 'a', name: 'A', now: 0 }), 'b', 'B', 0), 'a', 0); assert.deepEqual(g.rules, { target: 10000, open: 750, dice: 5 });
  g = F.roll(g, 'a', [], 1, dice('66616')); assert.equal(g.turn.dice.length, 5); 
  assert.equal(F.bankBlock(g, 700), 'You need 750 in one turn to get on the board.'); assert.equal(F.bankBlock(g, 750), '');
  assert.throws(() => F.roll(g, 'a', [5], 1), err('pick'));
  g = F.start(F.join(F.create({ id: 'a', name: 'A', now: 0 }), 'b', 'B', 0), 'a', 0);
  g = F.roll(g, 'a', [], 1, dice('32456')); g = F.roll(g, 'a', [0, 1, 2, 3, 4], 1, dice('12346')); assert.equal(g.turn.hot, true); assert.equal(g.turn.pts, 750); g = F.bank(g, 'a', [0], 1); assert.equal(g.players[0].score, 850);
  g = F.roll(g, 'b', [], 1, dice('22346')); assert.equal(g.last.k, 'farkle'); assert.equal(F.current(g).id, 'a');
  g.players[0].score = 9000; g = F.roll(g, 'a', [], 1, dice('11111')); g = F.bank(g, 'a', [0, 1, 2, 3, 4], 1); assert.equal(g.players[0].score, 19000); g = F.roll(g, 'b', [], 1, dice('22346')); assert.equal(g.status, 'over'); assert.deepEqual(F.rematch(g, 'a', 1).rules, g.rules);
});

test('turn order, keeping, banking and the 500 opening', () => {
  let g = game();
  assert.throws(() => F.roll(g, 'b', [], 1), err('turn'));
  assert.throws(() => F.bank(g, 'a', [0], 1), err('roll'));
  g = F.roll(g, 'a', [], 1, dice('112346'));
  assert.throws(() => F.roll(g, 'a', [], 1), err('none'));
  assert.throws(() => F.bank(g, 'a', [2], 1), err('score'));
  assert.throws(() => F.roll(g, 'a', [0, 0], 1), err('pick'));
  assert.throws(() => F.roll(g, 'a', [7], 1), err('pick'));
  assert.throws(() => F.bank(g, 'a', [0, 1], 1), err('open'));
  const before = JSON.stringify(g);
  g = F.roll(g, 'a', [0, 1], 1, dice('4445'));
  assert.notEqual(JSON.stringify(g), before);
  assert.deepEqual(g.turn.dice, [1, 1, 4, 4, 4, 5]);
  assert.throws(() => F.bank(g, 'a', [0], 1), err('pick'));
  g = F.bank(g, 'a', [2, 3, 4], 2);
  assert.equal(g.players[0].score, 600);
  assert.equal(F.current(g).id, 'b');
  assert.throws(() => F.bank(g, 'a', [5], 2), err('turn'));
});

test('sets cannot be built across throws', () => {
  let g = F.roll(game(2, { open: 0 }), 'a', [], 1, dice('522346'));
  g = F.roll(g, 'a', [0], 1, dice('55236'));
  g = F.bank(g, 'a', [1, 2], 1);
  assert.equal(g.players[0].score, 150);
});

const five = (s) => F.roll(game(2, { dice: 5, open: 750 }), 'a', [], 1, dice(s));
const at = (g, s) => { const out = []; for (const c of s) out.push(g.turn.dice.findIndex((d, i) => d === +c && !g.turn.kept[i] && !out.includes(i))); return out; };

test('holding dice for a straight', () => {
  // 1, 2, 3, 4 held: a 5 makes it, for 750 in all and not on top of the 100
  let g = five('12346'), h = F.roll(g, 'a', at(g, '1234'), 1, dice('5'));
  assert.equal(h.turn.pts, 100); assert.deepEqual(h.turn.kept, [true, false, false, false, false]); assert.deepEqual(h.turn.held, [false, true, true, true, false]);
  assert.deepEqual(F.bestChoice(h.turn).pick, [1, 2, 3, 4]); assert.equal(F.bank(h, 'a', [1, 2, 3, 4], 1).players[0].score, 750);
  const hot = F.roll(h, 'a', [1, 2, 3, 4], 1, dice('12346')); assert.equal(hot.turn.pts, 750); assert.equal(hot.turn.hot, true); assert.ok(!hot.turn.kept.some(Boolean) && !hot.turn.held.some(Boolean));
  // a 6 is a farkle, and so is one more of a number already held
  for (const d of '6234') { h = F.roll(g, 'a', at(g, '1234'), 1, dice(d)); assert.equal(F.current(h).id, 'b'); assert.equal(h.last.k, 'farkle'); assert.equal(h.last.n, 100); }
  // another 1 scores: keep it and let the held dice go, but it can't join the straight
  h = F.roll(g, 'a', at(g, '1234'), 1, dice('1')); assert.throws(() => F.roll(h, 'a', [1, 2, 3, 4], 1), err('score'));
  const k = F.roll(h, 'a', [4], 1, dice('555')); assert.equal(k.turn.pts, 200); assert.deepEqual(k.turn.dice, [1, 5, 5, 5, 1]);
  // held dice still picked do not stop a bank, and score nothing
  h = F.roll(game(2, { dice: 5, open: 0 }), 'a', [], 1, dice('12346')); h = F.roll(h, 'a', at(h, '1234'), 1, dice('1')); assert.equal(F.bank(h, 'a', [1, 2, 3, 4], 1).players[0].score, 200);
  // either end finishes 2 to 5
  g = five('23454'); for (const d of '16') assert.equal(F.judge(F.roll(g, 'a', [0, 1, 2, 3], 1, dice(d)).turn, [0, 1, 2, 4]).pts, 700);
});

test('any dice can be held, and only a straight uses them later', () => {
  // two 6s held, then a third: no 600, and nothing else scores, so it is a farkle
  let g = five('12663'), h = F.roll(g, 'a', at(g, '66'), 1, dice('624')); assert.equal(F.current(h).id, 'b'); assert.equal(h.last.n, 0); assert.deepEqual(h.last.held, [false, false, true, true, false]);
  h = F.roll(g, 'a', at(g, '66'), 1, dice('651')); assert.equal(h.turn.pts, 0); assert.deepEqual(F.bestChoice(h.turn).pts, 150); // the 5 and the 1, not three 6s
  // only what scores is counted: the 1 beside two 6s, three 3s beside a 4
  assert.deepEqual(F.judge(g.turn, at(g, '166')), { score: [0], hold: [2, 3], pts: 100 }); assert.ok(!F.useful(g.turn).has(2));
  h = five('33342'); assert.deepEqual(F.judge(h.turn, at(h, '3334')), { score: [0, 1, 2], hold: [3], pts: 300 }); assert.deepEqual([...F.useful(h.turn)].sort(), [0, 1, 2]);
  // a die that scores can be passed over: roll the extra 1 again for the straight
  g = five('12346'); h = F.roll(g, 'a', at(g, '1234'), 1, dice('1')); h = F.roll(h, 'a', [1, 2, 3], 1, dice('5')); assert.equal(h.turn.pts, 100); assert.equal(F.judge(h.turn, [1, 2, 3, 4]).pts, 650);
  // nothing scored yet, all of the straight held
  g = five('52346'); h = F.roll(g, 'a', at(g, '234'), 1, dice('15')); assert.equal(h.turn.pts, 0); assert.equal(F.bank(h, 'a', F.bestChoice(h.turn).pick, 1).players[0].score, 750);
  // not allowed: nothing picked, no die left to roll, banking with nothing new that scores
  g = five('12663'); assert.throws(() => F.roll(g, 'a', [], 1), err('none')); assert.throws(() => F.roll(g, 'a', [0, 1, 2, 3, 4], 1), err('score')); assert.throws(() => F.bank(g, 'a', [1, 2, 3], 1), err('score'));
  // 1 and 5 kept in one roll, the middle in the next: a straight with nothing held
  g = five('15366'); h = F.roll(g, 'a', at(g, '15'), 1, dice('234')); assert.equal(F.current(h).id, 'a'); assert.equal(F.bank(h, 'a', [2, 3, 4], 1).players[0].score, 750);
  h = F.roll(g, 'a', at(g, '15'), 1, dice('236')); assert.equal(F.current(h).id, 'b');
  // two dice to go: getting only one of them is still a farkle, and held dice never make three of a kind
  g = five('53466'); h = F.roll(g, 'a', at(g, '534'), 1, dice('26')); assert.equal(F.judge(h.turn, [1, 2, 3, 4]).straight, true); h = F.roll(g, 'a', at(g, '534'), 1, dice('24')); assert.equal(F.current(h).id, 'b'); h = F.roll(g, 'a', at(g, '534'), 1, dice('33')); assert.equal(F.current(h).id, 'b');
  // a turn saved before holding existed
  g = five('15366'); delete g.turn.held; assert.equal(F.roll(g, 'a', [0], 1, dice('5366')).turn.pts, 100);
});

test('hot dice throws all six again and keeps the points', () => {
  let g = F.roll(game(), 'a', [], 1, dice('123456'));
  g = F.roll(g, 'a', [0, 1, 2, 3, 4, 5], 1, dice('122346'));
  assert.equal(g.turn.pts, 750); assert.equal(g.turn.hot, true); assert.ok(g.turn.kept.every((k) => !k));
  g = F.bank(g, 'a', [0], 1);
  assert.equal(g.players[0].score, 850);
});

test('the suggestion uses every die when the points are equal', () => {
  assert.equal(F.bestKeep([1, 1, 2, 2, 5], [0, 1, 2, 3, 4]).pick.length, 5); assert.equal(F.bestKeep([1, 5, 2, 3, 3], [0, 1, 2, 3, 4]).pts, 150); assert.equal(F.describe([1, 2, 2, 3, 3]), 'Two pair and a 1');
});

test('a farkle loses the turn and only the turn', () => {
  let g = F.roll(game(), 'a', [], 1, dice('111555')); g = F.bank(g, 'a', [0,1,2,3,4,5], 1);
  g = F.roll(g, 'b', [], 1, dice('223446'));
  assert.equal(F.current(g).id, 'a'); assert.equal(g.last.k, 'farkle'); assert.equal(g.last.n, 0);
  g = F.roll(g, 'a', [], 1, dice('111234')); g = F.roll(g, 'a', [0,1,2], 1, dice('236'));
  assert.equal(g.players[0].score, 2500); assert.equal(g.last.n, 1000); assert.equal(g.players[0].farkles, 1); assert.equal(F.current(g).id, 'b');
});

const jump = (g, scores) => { g = JSON.parse(JSON.stringify(g)); scores.forEach((s, i) => g.players[i].score = s); return g; };
const big = (g, id) => F.bank(F.roll(g, id, [], 9, dice('222444')), id, [0,1,2,3,4,5], 9);      // 2500
const small = (g, id) => F.bank(F.roll(g, id, [], 9, dice('122346')), id, [0], 9);               // 100
const bust = (g, id) => F.roll(g, id, [], 9, dice('223446'));

test('last round: each other player gets exactly one turn', () => {
  let g = jump(game(3), [2000, 8000, 7000]); g = small(g, 'a'); g = big(g, 'b');
  assert.deepEqual(g.final.queue, ['c', 'a']); assert.equal(g.status, 'playing');
  assert.equal(F.toBeat(g), 10501 - 7000);
  g = bust(g, 'c'); assert.equal(F.current(g).id, 'a');
  g = small(g, 'a'); assert.equal(g.status, 'over'); assert.equal(g.winner, 'b');
  assert.throws(() => F.roll(g, 'b', [], 9), err('over'));
});
test('last round: a chaser can pass the leader, and a tie stays with whoever got there first', () => {
  let g = jump(game(3), [9000, 9500, 9000]); g = big(g, 'a'); g = big(g, 'b'); g = bust(g, 'c');
  assert.equal(g.winner, 'b');
  g = jump(game(2), [9000, 9000]); g = big(g, 'a'); g = big(g, 'b'); assert.equal(g.winner, 'a');
});

test('leaving: in the lobby, mid turn, as leader in the last round, and down to one', () => {
  let l = F.join(F.create({ id: 'a', name: 'A', now: 0 }), 'b', 'B', 0);
  l = F.remove(l, 'a', 'a', 0); assert.equal(l.host, 'b'); l = F.remove(l, 'b', 'b', 0); assert.equal(l.status, 'gone');
  let g = F.roll(game(3), 'a', [], 1, dice('112346')); g = F.remove(g, 'a', 'a', 2);
  assert.equal(F.current(g).id, 'b'); assert.equal(g.host, 'b'); assert.equal(g.turn.dice, null);
  assert.throws(() => F.remove(g, 'b', 'c', 2), err('host'));
  g = F.roll(g, 'b', [], 3, dice('223446')); assert.equal(F.current(g).id, 'c');
  g = F.roll(g, 'c', [], 3, dice('223446')); assert.equal(F.current(g).id, 'b', 'skips the player who left');
  g = F.remove(g, 'c', 'b', 4); assert.equal(g.status, 'over'); assert.equal(g.winner, 'b');
  g = jump(game(3), [9000, 100, 300]); g = big(g, 'a'); g = F.remove(g, 'a', 'a', 9); g = small(g, 'b'); g = small(g, 'c');
  assert.equal(g.status, 'over'); assert.equal(g.winner, 'c');
  g = jump(game(3), [9000, 100, 300]); g = big(g, 'a'); g = F.remove(g, 'c', 'c', 9); g = small(g, 'b'); assert.equal(g.status, 'over'); assert.equal(g.winner, 'a');
});

test('skip only after a day; join rules; rematch', () => {
  let g = game(2); assert.throws(() => F.skip(g, 'b', 1000), err('wait')); assert.throws(() => F.skip(F.roll(g, 'a', [], 1, dice('112346')), 'a', 9e9), err('wait'));
  g = F.skip(g, 'b', F.OPEN_WAIT); assert.equal(F.current(g).id, 'b');
  assert.throws(() => F.join(g, 'a', 'Z', 1), err('joined'));
  let l = F.create({ id: 'a', name: '  Sam  ', now: 0 }); assert.equal(l.players[0].name, 'Sam');
  assert.throws(() => F.join(l, 'a', 'x', 0), err('joined')); assert.throws(() => F.start(l, 'a', 0), err('alone'));
  l = F.join(l, 'b', 'sam', 0); assert.equal(l.players[1].name, 'sam 2'); assert.throws(() => F.start(l, 'b', 0), err('host'));
  for (let i = 0; i < 6; i++) l = F.join(l, 'x' + i, 'n' + i, 0); assert.throws(() => F.join(l, 'q', 'q', 0), err('full'));
  g = jump(game(2), [9000, 0]); g = big(g, 'a'); g = bust(g, 'b'); const r = F.rematch(g, 'b', 5, 1);
  assert.equal(r.status, 'playing'); assert.deepEqual(r.players.map((p) => p.score), [0, 0]); assert.equal(F.current(r).id, 'b');
  // Someone who left can't start the next game for the others.
  g = F.remove(jump(game(3), [9000, 0, 0]), 'c', 'c', 4); g = big(g, 'a'); g = bust(g, 'b'); assert.equal(g.status, 'over');
  assert.throws(() => F.rematch(g, 'c', 5), err('gone')); assert.equal(F.rematch(g, 'b', 5).players.length, 2);
});

test('250 random games all end properly, moves never change their input', () => {
  let held = 0, seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, die = () => 1 + Math.floor(rnd() * 6);
  for (let n = 0; n < 250; n++) {
    const size = 2 + n % 7; let g = game(size, { target: n % 2 ? 5000 : 10000, open: n % 3 ? 750 : 0, dice: n % 5 ? 5 : 6 }), steps = 0, finals = {}, now = 1;
    while (g.status === 'playing') {
      assert.ok(++steps < 20000); now++;
      const id = F.current(g).id, was = JSON.stringify(g), t = g.turn;
      if (rnd() < 0.001) { const p = F.active(g)[Math.floor(rnd() * F.active(g).length)]; g = F.remove(g, p.id, p.id, now); continue; }
      if (g.final && !t.dice) finals[id] = (finals[id] || 0) + 1;
      let h;
      if (!t.dice) h = F.roll(g, id, [], now, die);
      else { const o = F.choices(t); assert.ok(o.length, 'never stuck');
        let k = o[Math.floor(rnd() * o.length)]; const more = t.dice.map((_, i) => i).filter((i) => !t.kept[i] && !k.pick.includes(i) && rnd() < 0.6);
        if (more.length && more.length < 4 && rnd() < 0.1) k = { pick: [], pts: 0 };
        if (more.length && !F.judge(t, [...k.pick, ...more]).why) { held++; k = { pick: [...k.pick, ...more] }; }
        if (!k.pick.length) k = o[0];
        const jb = F.judge(t, k.pick, true); h = !jb.why && !F.bankBlock(g, t.pts + jb.pts) && rnd() < 0.5 ? F.bank(g, id, k.pick, now) : F.roll(g, id, k.pick, now, die); }
      assert.equal(JSON.stringify(g), was); assert.equal(h.rev, g.rev + 1); g = h;
    }
    const top = Math.max(...F.active(g).map((p) => p.score));
    assert.equal(g.players.find((p) => p.id === g.winner).score, top);
    for (const v of Object.values(finals)) assert.equal(v, 1);
    assert.ok(JSON.stringify(g).length < 8000);
  }
  assert.ok(held > 500, 'held ' + held);
});

test('names that can not be seen are not names, and emoji stay whole', () => {
  for (const n of ['\u200b\u200b', '\u3164', '\u202e', ' \n ', '\u2800', '\ufe0f', '\u034f', '\u17b4', '\u200d', null, '\ud83d']) assert.equal(F.cleanName(n), '', JSON.stringify(n));
  assert.equal(F.cleanName('  Aunt\n Jo \u202e'), 'Aunt Jo'); assert.equal(F.cleanName('José'), 'José'); assert.equal(F.cleanName('👨‍👩‍👧'), '👨‍👩‍👧'); assert.equal(F.cleanName('a'.repeat(15) + '🎲'), 'a'.repeat(15)); assert.equal(F.cleanName('🎲'.repeat(9)), '🎲'.repeat(8));
});

test('every farkle gets a line, the same one each time, and no line repeats until its list runs out', () => {
  const P = require('../page/puns.js'), g = (farkles, last) => ({ created: 1.7e12, players: [{ name: 'Mo $& {p}', farkles }, { name: 'B', farkles: 0 }], last: { k: 'farkle', p: 0, n: 100, held: null, ...last } });
  for (const [last, list] of [[{}, P.ANY], [{ n: 0 }, [...P.NOTHING, ...P.ANY]], [{ n: 1250 }, P.LOTS], [{ dice: [1, 3, 6, 6, 6], kept: [true, false, false, false, false], held: [false, true, false, false, false] }, P.STRAIGHT], [{ dice: [1, 3, 6, 6, 4], kept: [true, false, false, false, false], held: [false, false, true, true, false] }, P.ANY]]) {
    const said = list.map((_, i) => P.pun(g(i, last))); assert.equal(new Set(said).size, list.length); assert.equal(P.pun(g(3, last)), said[3]);
    for (const s of said) { assert.ok(s.includes('Mo $& {p}'), s); assert.ok(!/\u2014|undefined/.test(s), s); assert.ok(s.length < 110, s); }
    if (list === P.LOTS) assert.ok(said.every((s) => s.includes('1,250')));
  }
  assert.equal(P.pun({ last: null }), ''); assert.equal(P.pun({ last: { k: 'bank' } }), '');
});

test('the dice are fair', () => { const c = [0,0,0,0,0,0,0], N = 120000; for (let i = 0; i < N; i++) c[F.fairDie()]++;
  const chi = c.slice(1).reduce((s, x) => s + (x - N / 6) ** 2 / (N / 6), 0); assert.ok(chi < 25, 'chi ' + chi); });

// The owner's own turn, Dec 28: three 1s, kept, then another 1. "This should have been scored 1100 not 400."
test('three 1s and then a fourth from the next roll are 1,100', () => {
  let g = five('11146'); g = F.roll(g, 'a', at(g, '111'), 2, dice('14')); g = F.bank(g, 'a', at(g, '1'), 3);
  assert.equal(g.last.n, 1100); assert.equal(g.players[0].score, 1100);
});

test('the lobby of a game that is going: watch, talk, and be in the next one, without touching a roll', () => {
  let g = F.roll(game(2), 'a', [], 1, dice('112346')); const rev = g.rev, was = JSON.stringify(g), w = F.join(g, 'z', 'p1', 2); assert.equal(JSON.stringify(g), was);
  assert.equal(w.rev, rev); assert.equal(w.hall, 1); assert.equal(w.updated, g.updated); assert.deepEqual(F.waiting(w), [{ id: 'z', name: 'p1 2' }]); assert.equal(w.players.length, 2);
  assert.throws(() => F.join(w, 'z', 'Z', 2), err('joined')); assert.throws(() => F.roll(w, 'z', [], 2), err('turn')); assert.throws(() => F.skip(w, 'z', 9e12), err('wait')); assert.throws(() => F.draw(w, 'z', 3), err('host'));
  assert.equal(F.apply(w, 'z', { do: 'say', text: 'Boo' }, 3).chat[0].name, 'p1 2'); assert.throws(() => F.apply(g, 'z', { do: 'say', text: 'Boo' }, 3), err('gone'));
  assert.throws(() => F.remove(w, 'z', 'b', 3), err('host')); let x = F.remove(w, 'z', 'a', 3); assert.equal(x.hall, 2); assert.equal(x.rev, rev); assert.deepEqual(F.waiting(x), []); assert.equal(F.waiting(F.remove(w, 'z', 'z', 3)).length, 0);
  // Someone who left can wait for the next one. It ends with one player and a lobby, and that is enough for a next game.
  x = F.join(F.remove(w, 'b', 'b', 4), 'b', 'P1', 5); assert.equal(x.status, 'over'); assert.deepEqual(F.nextUp(x).map((p) => p.id), ['a', 'z', 'b']); assert.equal(F.waiting(x)[1].name, 'P1');
  assert.throws(() => F.rematch(x, 'z', 6), err('gone')); const r = F.rematch(x, 'a', 6, 1); assert.deepEqual(r.players.map((p) => [p.id, p.name, p.score]), [['a', x.players[0].name, 0], ['z', 'p1 2', 0], ['b', 'P1', 0]]); assert.equal(F.current(r).id, 'z'); assert.equal(r.waiting, undefined);
  assert.throws(() => F.join({ ...x, next: 'bcdfgh' }, 'q', 'Q', 6), err('next'));
  // Seats run out: the rest stay in line.
  let f = game(7); for (let i = 0; i < 8; i++) f = F.join(f, 'w' + i, 'w' + i, 1); assert.throws(() => F.join(f, 'q', 'q', 1), err('full')); const n = F.rematch(F.draw(f, 'a', 2), 'a', 3); assert.equal(n.players.length, 8); assert.equal(n.players[7].id, 'w0'); assert.deepEqual(n.waiting.map((p) => p.id), ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7']);
});

test('the host can end a game as a draw, whoever is rolling, and nobody else can', () => {
  let g = F.roll(jump(game(3), [2000, 900, 0]), 'a', [], 1, dice('112346')); assert.throws(() => F.draw(g, 'b', 2), err('host'));
  g = F.draw(g, 'a', 2); assert.equal(g.status, 'over'); assert.equal(g.winner, null); assert.equal(g.draw, true); assert.equal(g.turn, null); assert.deepEqual(g.players.map((p) => p.score), [2000, 900, 0]); assert.equal(g.log.at(-1).k, 'draw');
  assert.throws(() => F.draw(g, 'a', 3), err('over')); assert.throws(() => F.draw(F.create({ id: 'a', name: 'A', now: 0 }), 'a', 3), err('over')); assert.equal(F.anyRev({ do: 'draw' }), true); assert.equal(F.rematch(g, 'b', 4).draw, undefined);
  g = F.draw(F.remove(game(3), 'a', 'a', 1), 'b', 2); assert.equal(g.draw, true, 'the game passes to the next host');
});

test('each roll and bank is kept for the others to watch, the latest 40', () => {
  let g = F.roll(game(2), 'a', [], 1, dice('112346')); assert.deepEqual(g.reel, [{ r: g.rev, p: 0, k: 'roll', d: '112346', m: '......', n: 0, first: true }]); g = F.roll(g, 'a', [0], 1, dice('15346')); assert.deepEqual(g.reel[1], { r: g.rev, p: 0, k: 'roll', d: '115346', m: 'k.....', n: 100 });
  g = F.roll(g, 'a', [1, 2], 1, dice('111')); g = F.bank(g, 'a', [3, 4, 5], 1); assert.deepEqual(g.reel.at(-1), { r: g.rev, p: 0, k: 'bank', d: '115111', m: 'kkkkkk', n: 1250 }); g = F.roll(g, 'b', [], 1, dice('223446')); assert.equal(g.reel.at(-1).k, 'farkle');
  for (let i = 0; i < 50; i++) g = F.roll(g, F.current(g).id, [], 1, dice('223446')); assert.equal(g.reel.length, 40); assert.equal(g.reel.at(-1).r, g.rev); g = F.rematch(F.draw(g, 'a', 2), 'a', 3); assert.equal(g.reel, undefined);
});

test('the host skips someone, who gets a catch-up turn right after their next one', () => {
  const five = (n) => game(n, { dice: 5, open: 750 }), at = (g) => [F.current(g).id, !!g.turn.extra], P = (g, id) => g.players[F.seat(g, id)], miss = (g) => F.roll(g, F.current(g).id, [], 5, dice('22346'));
  let g = miss(five(3)); assert.deepEqual(at(g), ['b', false]); assert.throws(() => F.skip(g, 'c', 5), err('wait')); assert.throws(() => F.skip(g, 'x', 9e12), err('wait'));
  g = F.roll(g, 'b', [], 6, dice('11134')); g = F.roll(g, 'b', [0, 1, 2], 6, dice('52')); const old = JSON.stringify(g); g = F.skip(g, 'a', 7);
  assert.notEqual(JSON.stringify(g), old); assert.deepEqual(at(g), ['c', false]); assert.equal(P(g, 'b').score, 0); assert.equal(F.owed(g, P(g, 'b')), 1); assert.equal(g.log.at(-1).k, 'skip');
  g = miss(miss(g)); assert.deepEqual(at(g), ['b', false]); g = miss(g); assert.deepEqual(at(g), ['b', true]); assert.equal(F.owed(g, P(g, 'b')), 0); assert.equal(g.turn.dice, null);
  // skipped on the catch-up turn, and on the turn after: both come back, and everyone ends with the same number of turns
  g = F.skip(g, 'a', 8); assert.deepEqual(at(g), ['c', false]); g = F.skip(miss(miss(g)), 'a', 9); assert.equal(F.owed(g, P(g, 'b')), 2); g = miss(miss(g)); const run = []; for (let i = 0; i < 4; i++) { run.push(at(g).join()); g = miss(g); } assert.deepEqual(run, ['b,false', 'b,true', 'b,true', 'c,false']);
  // the host may put off their own turn, but not after a roll. Leaving gives the turns up. The next game starts clean.
  g = F.skip(g, 'a', 10); assert.deepEqual(at(g), ['b', false]); assert.equal(F.owed(g, P(g, 'a')), 1); g = F.remove(miss(miss(g)), 'a', 'a', 11); assert.equal(g.host, 'b'); assert.deepEqual(at(g), ['b', false]); assert.equal(F.owed(g, P(g, 'a')), 0);
  g = F.skip(miss(g), 'b', 12); g = F.rematch(F.draw(g, 'b', 13), 'b', 14); assert.ok(g.players.every((p) => !p.owed));
});

test('skipping in the last round: to the end of the line once, and it always ends', () => {
  const five = (n) => game(n, { dice: 5, open: 750 }), at = (g) => [F.current(g).id, !!g.turn?.extra], miss = (g) => F.roll(g, F.current(g).id, [], 5, dice('22346')), win = (g) => F.bank(F.roll(g, F.current(g).id, [], 5, dice('11111')), F.current(g).id, [0, 1, 2, 3, 4], 5);
  const day = F.OPEN_WAIT + 9;
  let g = win(five(3)); assert.deepEqual(at(g), ['b', false]); assert.equal(F.skipLoses(g), false); assert.throws(() => F.skip(g, 'a', 6, 'c'), err('stale')); g = F.skip(g, 'a', 6, 'b'); assert.deepEqual(at(g), ['c', false]); assert.equal(F.owed(g, g.players[1]), 1);
  g = F.skip(g, 'a', 6); assert.deepEqual(at(g), ['b', false]); assert.equal(F.owed(g, g.players[1]), 0); assert.equal(F.skipLoses(g), true); assert.throws(() => F.skip(g, 'a', 6), err('wait')); g = F.skip(g, 'a', day); assert.deepEqual(at(g), ['c', false]); assert.equal(F.skipLoses(g), true); g = F.skip(g, 'a', 2 * day); assert.equal(g.status, 'over'); assert.equal(g.winner, 'a');
  // the host can't win by skipping the last one to play
  g = win(five(2)); assert.throws(() => F.skip(g, 'a', 6), err('wait')); g = F.skip(g, 'a', day); assert.equal(g.status, 'over'); assert.equal(g.winner, 'a');
  // a tie goes to whoever got there first, also when the line changed. An older game goes by the order of the turns.
  for (const old of [false, true]) { g = F.skip(jump(win(five(3)), [10000, 1000, 1000]), 'a', 6); if (old) delete g.players[0].got; g = win(win(g)); assert.deepEqual(g.players.map((p) => p.score), [10000, 11000, 11000]); assert.equal(g.winner, old ? 'b' : 'c'); }
  // a turn owed from before still counts, for the others and for whoever set the score to beat
  g = F.skip(miss(five(3)), 'a', 6); g = win(miss(g)); assert.deepEqual(at(g), ['b', false]); g = miss(g); assert.deepEqual(at(g), ['b', true]); g = win(g); assert.deepEqual(at(g), ['c', false]); g = miss(g); assert.equal(g.status, 'over'); assert.equal(g.winner, 'a');
  g = F.skip(miss(five(3)), 'a', 6); g = win(miss(miss(g))); assert.equal(g.final.by, 'b'); assert.deepEqual(at(g), ['b', true]); g = win(g); assert.equal(g.players[1].score, 20000); assert.deepEqual(at(g), ['c', false]); g = miss(miss(g)); assert.equal(g.status, 'over'); assert.equal(g.winner, 'b');
  g = F.skip(miss(five(3)), 'a', 6); g = F.skip(win(miss(miss(g))), 'a', 7); assert.deepEqual(at(g), ['c', false]); g = miss(miss(g)); assert.deepEqual(at(g), ['b', false]); g = miss(g); assert.equal(g.status, 'over'); assert.equal(g.winner, 'b');
});

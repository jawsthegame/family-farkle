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

test('others on hold only after a day; join rules; rematch', () => {
  let g = game(2); assert.throws(() => F.hold(g, 'b', 1000), err('wait')); assert.throws(() => F.hold(F.roll(g, 'a', [], 1, dice('112346')), 'a', 9e9), err('wait'));
  g = F.hold(g, 'b', F.OPEN_WAIT); assert.equal(F.current(g).id, 'b');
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
  assert.throws(() => F.join(w, 'z', 'Z', 2), err('joined')); assert.throws(() => F.roll(w, 'z', [], 2), err('turn')); assert.throws(() => F.hold(w, 'z', 9e12), err('wait')); assert.throws(() => F.draw(w, 'z', 3), err('host'));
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

const held = (() => { const five = (n) => game(n, { dice: 5, open: 750 }), at = (g) => [g.turn && F.current(g).id, !!g.turn?.extra].join(), P = (g, id) => g.players[F.seat(g, id)], miss = (g) => F.roll(g, F.current(g).id, [], 5, dice('22346')), win = (g) => F.bank(F.roll(g, F.current(g).id, [], 5, dice('11111')), F.current(g).id, [0, 1, 2, 3, 4], 5); return { five, at, P, miss, win }; })();

test('on hold: play goes on, each missed turn is saved, and they all come when the player is back', () => {
  const { five, at, P, miss } = held; let g = miss(five(3)); assert.equal(at(g), 'b,false'); assert.throws(() => F.hold(g, 'c', 5), err('wait')); assert.throws(() => F.hold(g, 'x', 9e12), err('wait')); assert.throws(() => F.hold(g, 'a', 5, 'c'), err('stale'));
  g = F.roll(g, 'b', [], 6, dice('11134')); g = F.roll(g, 'b', [0, 1, 2], 6, dice('52')); g = F.hold(g, 'a', 7, 'b'); assert.equal(at(g), 'c,false'); assert.equal(P(g, 'b').score, 0); assert.equal(P(g, 'b').owed, 1); assert.equal(P(g, 'b').hold, true); assert.equal(g.log.at(-1).k, 'hold');
  for (let i = 0; i < 3; i++) { assert.equal(at(g), 'c,false'); g = miss(g); assert.equal(at(g), 'a,false'); g = miss(g); } assert.equal(P(g, 'b').owed, 4);
  // coming back never spoils the roll of whoever is playing, and only that player or the host can do it
  assert.throws(() => F.back(g, 'b', 'c'), err('host')); assert.throws(() => F.back(g, 'x', 'a'), err('gone')); g = F.roll(g, 'c', [], 8, dice('11346')); const b = F.back(g, 'b', 'b'); assert.equal(b.rev, g.rev); assert.equal(b.hall, (g.hall || 0) + 1); assert.deepEqual(b.turn, g.turn); assert.equal(F.back(b, 'b', 'a'), b); assert.equal(F.back(g, 'b', 'a').players[1].hold, false);
  g = miss(F.roll(b, 'c', [0, 1], 8, dice('346'))); const run = []; for (let i = 0; i < 6; i++) { run.push(at(g)); g = miss(g); } assert.deepEqual(run, ['b,false', 'b,true', 'b,true', 'b,true', 'b,true', 'c,false']); assert.equal(P(g, 'b').owed, 0);
  // on hold again during a saved turn: that one is saved again
  g = miss(g); assert.equal(at(g), 'b,false'); g = miss(miss(miss(F.back(F.hold(g, 'a', 9), 'b', 'b')))); assert.equal(at(g), 'b,true'); assert.equal(P(g, 'b').owed, 0); g = F.hold(g, 'a', 9); assert.equal(P(g, 'b').owed, 1); assert.equal(P(g, 'b').hold, true); assert.equal(at(g), 'c,false');
});

test('on hold: who can be, when nobody else is left, and a page from before', () => {
  const { five, at, P, miss } = held; let g = five(3);
  g = F.hold(g, 'a', 1); assert.equal(at(g), 'b,false'); g = F.hold(g, 'a', 1); assert.equal(at(g), 'c,false'); assert.throws(() => F.hold(g, 'a', 9e12), err('wait')); // nobody would be left to play
  let h = F.remove(g, 'c', 'c', 2); assert.equal(at(h), 'a,false'); assert.ok(h.players.every((p) => !p.hold)); // everyone who was left is back
  g = miss(miss(g)); assert.equal(at(g), 'c,false'); assert.equal(P(g, 'a').owed, 3); g = miss(F.back(g, 'a', 'a')); assert.equal(at(g), 'a,false'); assert.throws(() => F.hold(F.roll(g, 'a', [], 5, dice('11346')), 'a', 5), err('wait')); // not after a roll
  h = F.remove(F.remove(g, 'a', 'a', 3), 'c', 'c', 3); assert.equal(h.status, 'over'); assert.equal(h.winner, 'b'); // the last one in the game wins it, also from hold
  h = F.remove(g, 'b', 'a', 3); assert.equal(h.status, 'playing'); assert.throws(() => F.back(h, 'b', 'a'), err('gone'));
  assert.throws(() => F.apply(miss(five(2)), 'a', { do: 'skip', whom: 'b' }, 4), err('old')); h = F.apply(miss(five(2)), 'a', { do: 'hold', whom: 'b' }, 4); assert.equal(P(h, 'b').hold, true); assert.equal(at(h), 'a,false'); assert.equal(F.apply(h, 'b', { do: 'back' }, 5).players[1].hold, false); assert.equal(F.anyRev({ do: 'back' }), true);
  h = F.rematch(F.draw(h, 'a', 6), 'a', 7); assert.ok(h.players.every((p) => !p.hold && !p.owed));
  // a game from the days of the skip: a turn that was owed still comes, and so does one that had been moved to the end
  h = miss(five(3)); h.players[1].owed = 1; h = miss(h); assert.equal(at(h), 'b,true');
});

test('on hold in the last round: out if the game ends first, and the host can not end it that way', () => {
  const { five, at, P, miss, win } = held, day = F.OPEN_WAIT + 9;
  // back in time: the last turn and the saved ones
  let g = F.hold(miss(five(3)), 'a', 6); g = win(miss(g)); assert.equal(at(g), 'c,false'); let h = miss(F.back(g, 'b', 'b')); assert.equal(at(h), 'b,false'); h = miss(h); assert.equal(at(h), 'b,true'); h = win(h); assert.equal(h.status, 'over'); assert.equal(h.winner, 'a');
  // not back: out, even with the best score
  h = miss(jump(g, [10000, 12000, 0])); assert.equal(h.status, 'over'); assert.equal(h.winner, 'a'); assert.equal(h.players[1].hold, true);
  // put on hold in the last round, and back before it ends
  g = win(five(3)); assert.equal(at(g), 'b,false'); g = F.hold(g, 'a', 6); assert.equal(at(g), 'c,false'); assert.equal(P(g, 'b').owed || 0, 0); h = miss(F.back(g, 'b', 'a')); assert.equal(at(h), 'b,false'); assert.equal(miss(h).status, 'over'); assert.equal(miss(g).status, 'over');
  // the host can't win by putting the last one on hold, unless the turn has waited a day
  assert.equal(F.holdEnds(g), true); assert.throws(() => F.hold(g, 'a', 7), err('wait')); h = F.hold(g, 'a', day); assert.equal(h.status, 'over'); assert.equal(h.winner, 'a'); g = win(five(2)); assert.throws(() => F.hold(g, 'a', 6), err('wait')); assert.equal(F.hold(g, 'a', day).winner, 'a');
  // on a saved turn after the last one: still saved, and the score counts either way. The host can't end it there either
  g = F.back(F.hold(F.hold(miss(five(3)), 'a', 6), 'a', 6), 'b', 'b'); assert.equal(at(g), 'a,false'); g = win(jump(win(g), [10000, 500, 0])); assert.equal(at(g), 'b,true'); assert.equal(P(g, 'b').score, 10500); assert.equal(F.holdEnds(g), true); assert.throws(() => F.hold(g, 'a', 7), err('wait')); h = F.hold(g, 'a', day); assert.equal(h.status, 'over'); assert.equal(h.winner, 'b');
  g = F.back(g, 'c', 'c'); h = F.hold(g, 'a', 7); assert.equal(at(h), 'c,false'); assert.equal(P(h, 'b').owed, 1); assert.equal(miss(miss(h)).winner, 'b'); h = miss(miss(F.back(h, 'b', 'b'))); assert.equal(at(h), 'b,true'); assert.equal(P(h, 'b').owed, 0); h = miss(h); assert.equal(h.status, 'over'); assert.equal(h.winner, 'b');
  // the host goes to someone who is here, and the score to beat is that of someone who can still win
  h = F.hold(miss(five(4)), 'a', 6); assert.equal(F.remove(h, 'a', 'a', 7).host, 'c'); h = jump(win(h), [1000, 9000, 10000, 0]); assert.equal(at(h), 'd,false'); h = F.remove(h, 'c', 'c', 8); assert.equal(F.toBeat(h), 1001);
  // whoever set the score leaves while the others are on hold: they are back
  g = win(F.hold(F.hold(miss(five(4)), 'a', 6), 'a', 6)); assert.equal(at(g), 'a,false'); g = F.remove(F.remove(g, 'd', 'a', 7), 'a', 'a', 7); assert.equal(at(g), 'b,false'); assert.ok(g.players.every((p) => !p.hold)); g = miss(miss(g)); assert.equal(at(g), 'c,false'); g = miss(miss(g)); assert.equal(g.status, 'over'); assert.equal(g.winner, 'b');
  // a tie goes to whoever got there first, also when the line changed. An older game goes by the order of the turns.
  for (const old of [false, true]) { g = F.hold(jump(win(five(3)), [10000, 1000, 1000]), 'a', 6); if (old) delete g.players[0].got; g = F.roll(g, 'c', [], 5, dice('11111')); g = win(F.bank(F.back(g, 'b', 'b'), 'c', [0, 1, 2, 3, 4], 5)); assert.deepEqual(g.players.map((p) => p.score), [10000, 11000, 11000]); assert.equal(g.winner, old ? 'b' : 'c'); }
});

test('greedy guts: a farkle that loses more than 450', () => {
  const { five, P } = held; let g = F.roll(five(2), 'a', [], 1, dice('11555')); g = F.roll(g, 'a', [0, 1], 1, dice('234')); assert.equal(g.last?.n, 200); assert.equal(F.greedy(g), false);
  for (const [first, pick, n, yes] of [['44466', [0, 1, 2], 400, false], ['55566', [0, 1, 2], 500, true]]) { g = F.roll(F.roll(five(2), 'a', [], 1, dice(first)), 'a', pick, 1, dice('23')); assert.equal(g.last.n, n); assert.equal(F.greedy(g), yes); }
  g = F.roll(five(2), 'a', [], 1, dice('44415')); g = F.roll(g, 'a', [0, 1, 2, 4], 1, dice('3')); assert.equal(g.last.n, 450); assert.equal(F.greedy(g), false); assert.equal(P(g, 'a').farkles, 1);
});

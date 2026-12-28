/* What the game says when someone farkles. {n} is the player's name and {p} the points they lost.
   Add, change or drop lines freely. Keep them fit for the whole family, but they don't have to be nice. */
(function (root) {
  const ANY = [
    'What the farkle was that, {n}?',
    'Farkle, farkle, little star. {n}, how bad your rollings are.',
    'Dice try, {n}.',
    'That roll was a die-saster, {n}.',
    '{n}, that was un-farkling-believable.',
    'For fark\'s sake, {n}.',
    '{n} is on a roll. Straight downhill.',
    'That was a dice-grace, {n}.',
    '{n}, you couldn\'t roll a sleeping bag.',
    'We\'re not mad, {n}. We\'re dice-appointed.',
    '{n}, your plan has more holes than the dice do.',
    'Let the good times roll, {n}. Just let someone else do the rolling.',
    'That\'s how they roll, {n}. Away from you.',
    '{n} put the "ow" in "throw".',
    'There are six sides to every story, {n}, and you lose in all of them.',
    '{n} is a real roll model for what not to do.',
    'Stick to egg rolls, {n}.',
    'Roll call! Points? Absent. {n}? Sent to the principal.',
    '{n} has been dice-qualified from bragging.',
    'You have to roll with the punches, {n}. That one was right in the face.',
    '{n}, that was dice-functional.',
    'What a bust, {n}. Put it in a museum.',
    'Some people are high rollers. {n} just gets eye rolls.',
    'Never say die, {n}. These ones already hate you.',
    '{n} tried to cut the losses and cubed them.',
    'Pip pip, {n}. Those points have left the building.',
    'The odds were fine, {n}. You\'re the odd one.',
    'Class dice-missed, {n}. Go sit down.',
    'Greed is a dice-ease, {n}, and you have a bad case.',
    'Slice it or dice it, {n}, you still blew it.',
    'Rock and roll, {n}. You sank like the first one.',
    'Payroll called, {n}. You\'re not on it.',
    'That roll was stale, {n}. Even the ducks said no.',
    'That was a dicey move, {n}, and the dice moved out.',
    'Heads will roll, {n}. It\'s a shame your dice won\'t.',
    '{n}, that was dice-gusting. There are children watching.',
    'Snake eyes would have been kinder, {n}. Even the snake looked away.',
  ];
  const NOTHING = [ // farkled before scoring anything
    'Nothing rolled, nothing gained, {n}.',
    'Zero points, {n}. You really cornered the market on nothing.',
    '{n} came, {n} shook, {n} got nothing. Veni, vidi, dicey.',
    'That\'s not a start, {n}. That\'s a non-starter.',
    '{n} rolled out of bed for this?',
  ];
  const LOTS = [ // threw away 500 or more
    '{p} points, {n}, and you dice-carded every one.',
    '{p} points gone. {n} should have banked on banking.',
    '{n} had {p} points and no interest in the bank.',
    'The bank was open, {n}. You gave {p} points the old heave-roll.',
    'Easy come, easy throw. Say goodbye to {p} points, {n}.',
  ];
  const STRAIGHT = [ // was holding dice for a straight
    'Straight to the back of the line, {n}.',
    'Let\'s get one thing straight, {n}. It wasn\'t that.',
    '{n} went straight for it and straight into a ditch.',
    'To set the record straight, {n}, that was terrible.',
    'Straight answer, {n}? That was a bad idea.',
  ];

  // The same farkle gets the same line on every phone, and farkles in a row don't repeat until a list runs out.
  function pun(g) {
    const l = g.last;
    if (!l || l.k !== 'farkle' || !Number.isFinite(g.created)) return '';
    const set = l.dice ? l.dice.filter((_, i) => l.kept[i] || (l.held && l.held[i])) : [];
    const chasing = l.held && l.held.some(Boolean) && new Set(set).size === set.length && Math.max(...set) - Math.min(...set) < l.dice.length;
    const list = chasing ? STRAIGHT : l.n >= 500 ? LOTS : l.n ? ANY : NOTHING.concat(ANY);
    const count = g.players.reduce((n, p) => n + (p.farkles || 0), 0);
    const line = list[(Math.floor(g.created / 1000) + count) % list.length];
    return line.replace(/\{(n|p)\}/g, (_, k) => (k === 'n' ? g.players[l.p].name : l.n.toLocaleString('en-US')));
  }
  root.FarklePuns = { pun, ANY, NOTHING, LOTS, STRAIGHT };
  if (typeof module !== 'undefined') module.exports = root.FarklePuns;
})(typeof globalThis !== 'undefined' ? globalThis : this);

# Family Farkle: notes for the next session

Read README.md first. The scoring is the family's own, in the owner's words (Dec 27, 2026):
"1 is 100, 4 1s is 1000, 5 1s is 10000 and so on", "five dice", "750 to get on the board", "3 2s is 200, 4 is 400, 5 is 2000",
"Straight is 750, full house is 1000. Also a one and two pair on a full roll is 300, a five and two pair is 250".
Dec 28, 2026: "I should be able to hold dice for a straight", and holding 1, 2, 3, 4 and rolling a 6: "Yes, it's a farkle". Then "We should just allow holding of any dice to keep it simple", and on whether two held 6s and a new one make 600: "No, only straights build up".
"Pun-based commentary should be generated when farkling. It can be a bit aggressive." (`page/puns.js`, written lines, so it costs nothing and works offline). "When all dice can be scored and you can roll again, it should say '…and rolling!' on the roll button".
Our own guesses, not confirmed: three 1s are 300, 3s to 6s follow the pattern of the 2s, a player may hold dice and roll on without taking a die that scores, and a finished straight is 750 in all (not on top of a 1 or 5 already kept).

- The game is known as the "Schratz edition" (the owner's words). The name is on the first screen, the tab, the link preview and the invite.
- Rules go in `page/engine.js` only. The page, the server and the score card all read from it.
- No build step and no libraries in the page. Players have no accounts and must be able to join from a link.
- Dice are rolled and turns are checked on the server. Never trust the page for either.
- Never show or log a person's key (the `farkle` cookie). Others only see the id made from it.
- Player names are other people's text: put them on the page as text, never as HTML.
- Changes go in as a pull request with a Copilot review.
- Writing style: plain words, no em dashes.

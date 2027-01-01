# Family Farkle: notes for the next session

Read README.md first. The scoring is the family's own, in the owner's words (Dec 27, 2026):
"1 is 100, 4 1s is 1000, 5 1s is 10000 and so on", "five dice", "750 to get on the board", "3 2s is 200, 4 is 400, 5 is 2000",
"Straight is 750, full house is 1000. Also a one and two pair on a full roll is 300, a five and two pair is 250".
Dec 28, 2026: "I should be able to hold dice for a straight", and holding 1, 2, 3, 4 and rolling a 6: "Yes, it's a farkle". Then "We should just allow holding of any dice to keep it simple", and on whether two held 6s and a new one make 600: "No, only straights build up".
"Pun-based commentary should be generated when farkling. It can be a bit aggressive." (`page/puns.js`, written lines, so it costs nothing and works offline). "When all dice can be scored and you can roll again, it should say '…and rolling!' on the roll button".
Dec 28, 2026, on three 1s and then another 1 from the next roll: "The three ones were rolled first. This should have been scored 1100 not 400", so three 1s are 1,000. Then "Four ones in one roll are 2000" and "3 is 10x and 4 is 20x. 5 is 100x", which holds for every number and replaces the 1,000 for four 1s above.
Also Dec 28, 2026: "Add a chat for shit talking.", "Also make a big deal and confetti animation when someone gets on the board", "Simple animated reactions would also be great" "That you can send to the other players". On the screen it says "Trash talk", since children play too.
Dec 29, 2026: "Add a lobby to farkle so folks can join in the next game and they can observe", and "Also admin can end the game early with a draw". The admin is taken to be the person who made the game (`host`).
Also Dec 29, 2026: "Make sure every can see each others moves", so the steps of each turn are kept in `reel` and played back on the other phones (`watchRolls` in `page/app.js`).
And: "Admin should be able to skip someone, and they will be able to do a catch up turn".
Jan 1, 2027, in place of that skip: "Instead of skipping, it should put the player on hold until skip them, banking their turns until they come back. If the game ends without them, they're out." `hold` on a player, `owed` counts the saved turns, and `turn.extra` marks one. Our choices: the player or the host ends the hold, saved turns come right after the player's next one, the next game starts with nobody on hold, and a hold that would end the game at once waits a full day. `done` is someone who had their last turn, so the score counts from hold too. Pages from before send `skip`, and are told to reload.
Also Jan 1, 2027: "if someone has a good score and then farkles (over 450) show a big graphic for GREEDY GUTS!" (`GREEDY`, more than 450 points lost in that turn).
And: "Add iOS notifications?" They go out when it's someone's turn and when a game starts, not for the trash talk (our choice).
Our own guesses, not confirmed: three 1s and two 5s are 1,100 rather than a full house's 1,000 (always the best score), a player may hold dice and roll on without taking a die that scores, and a finished straight is 750 in all (not on top of a 1 or 5 already kept).

- The game is known as the "Schratz edition" (the owner's words). The name is on the first screen, the tab, the link preview and the invite.
- Rules go in `page/engine.js` only. The page, the server and the score card all read from it.
- No build step and no libraries in the page. Players have no accounts and must be able to join from a link.
- Dice are rolled and turns are checked on the server. Never trust the page for either.
- Never show or log a person's key (the `farkle` cookie). Others only see the id made from it.
- Talking and reacting never change `rev`, or a message would spoil someone's roll. They count in `talk` instead. The chat's box is made once and stays on the page while the rest is redrawn, so the keyboard stays up on a phone.
- Coming into or leaving the lobby of a running game (`waiting`), or back from hold, doesn't change `rev` either. It counts in `hall`. The lobby's name form also stays on the page while the rest is redrawn.
- The Durable Object has one alarm. It serves both the daily cleaning and the notifications (`plan` in `server/worker.mjs`).
- Player names and messages are other people's text: put them on the page as text, never as HTML.
- Changes go in as a pull request with a review by a separate Claude that has not seen the work, in place of Copilot (the owner's words, Dec 27). Merging to `main` puts it online, and games already going have to keep working.
- Writing style: plain words, no em dashes.

# Farkle: Schratz edition

A turn based dice game for 2 to 8 people, with five dice. Each person plays on their own phone by opening a link and typing a name, with no account. One phone can also be passed around.

## Run it on this computer
`npm install`, then `npm start`, and open http://localhost:8787.

## Put it online (Cloudflare, free plan)
- **From the dashboard:** Workers & Pages, Create application, GitHub, pick this repository, keep the name `family-farkle` (it has to match `wrangler.jsonc`) and the settings it finds, Save and Deploy. After that, every merge to `main` goes online by itself.
- **From a terminal:** `npx wrangler login`, then `npm run deploy`.

It then has an address like `family-farkle.YOURNAME.workers.dev`. No keys or settings are needed.

## Scoring
Change the points in `SCORES` at the top of `page/engine.js`. The game, the server and the score card all read from there.

| Dice | Points |
|---|---|
| Each 1, each 5 | 100, 50 |
| Three, four, five 1s | 1,000, 2,000, 10,000 |
| Three of a kind (2 to 6) | The number times 100 |
| Four of a kind (2 to 6) | The number times 200 |
| Five of a kind (2 to 6) | The number times 1,000 |
| Two pair and a 1, two pair and a 5 (one roll of all five) | 300, 250 |
| Straight, 1 to 5 or 2 to 6 | 750 |
| Full house (three of one, two of another) | 1,000 |

A player can hold any dice and roll the rest. Dice only combine when they come from one roll, except for a straight, so held dice are worth nothing unless they finish one. A roll that scores nothing and doesn't finish a straight is a farkle. A finished straight is 750 for all five dice, in place of any 1 or 5 already counted.

You need 750 in one turn to get on the board (this can be turned off per game). When someone banks the target (10,000 or 5,000), everyone else gets one last turn. A tie goes to whoever got there first. Someone who leaves can't win, even if they set the score to beat.

`DICE` and `OPEN` in the same file set the number of dice and the points to open. The rules also work with six dice, which adds three pairs, four of a kind and a pair, and two triplets.

## Trash talk and reactions
Each game has a chat for its players, from the lobby to the end, and it carries on into the next game after Play again. Six reactions fly over everyone's screen with the sender's name, also when someone opens the game later. Anyone with the game's link can read the chat, but only players and people in its lobby can write. The latest 100 messages are kept, and one person can send 5 messages or 8 reactions in 10 seconds. Change the reactions in `REACTIONS` in `page/engine.js`.

Someone's first points in a game get a banner and confetti on every phone, once.

## Seeing each other's moves
Every roll, keep and bank plays on everyone else's screen, one step at a time, even when the turn was over before their phone heard about it. Someone who was away sees the latest turns when they open the game, and can skip ahead. Each game keeps its latest 40 steps for this.

## Notifications
"Notify me when it's my turn" sends a phone a notification when that person's turn comes, when a game they are in starts, and when someone puts them on hold. It waits 12 seconds, and isn't sent if they have looked at the game by then. A computer left open on the game counts as looking. Each person can have it on 5 phones.

- **iPhone (iOS 16.4 or newer):** Apple only allows this for a site on the Home Screen. In Safari: Share, Add to Home Screen, open Farkle from there, tap the button, then Allow. The app on the Home Screen starts from that person's own link, so their games come along.
- **Android and computers:** tap the button and allow it.

No account or key is needed: the server makes its own keys the first time and keeps them with the games. What a notification says is encrypted for the phone it goes to.

## Lobby
Anyone who opens the link of a game that is going watches it live. If they type a name they are in its lobby: they can write in the trash talk, and they are in the next game when one of the players taps Play again. Their page then goes there by itself. The lobby holds 8. If the next game has no seat left, they stay in line for the one after. The person who made the game can take someone out of the lobby.

## On hold
The person who made the game can put whoever's turn it is on hold, with "Put Ben on hold" under the dice. The game goes on without Ben, and every turn he misses is saved, the one he was in included (points not banked in it are gone). When he taps "I'm back", or the person who made the game taps "Ben is back", the saved turns come right after his next one. If the game ends while he is still on hold, he is out and can't win. He gets a notification when he is put on hold and when the last round starts without him, if he has those on.

They can also put themselves on hold before they roll, under "Hold, end, leave or remove". Anyone else in the game can put someone on hold once their turn has waited a full day.

In the last round, someone on hold can still come back for their last turn and the saved ones until everyone else is done. Putting the last one left on hold would end the game there and then, so that turn has to wait a full day first, also for the person who made the game, since that person plays too. Someone who had their last turn already and is on a saved one can go on hold too, and their score counts even if they don't come back.

## Greedy guts
A farkle that loses more than 450 points gets a big "Greedy guts!" on every screen. Change the number in `GREEDY` in `page/engine.js`.

## Ending early
The person who made the game (or whoever it passed to, if they left) can end it at any time as a draw, under "Hold, end, leave or remove". Nobody wins and the scores stay up.

## How it is built
- `page/engine.js`: the rules. No screen and no storage. The server uses the same file.
- `page/store.js`: where games are kept (this site's server, a claude.ai page, or this phone).
- `page/puns.js`: what the game says when someone farkles. Lines are easy to add or drop.
- `page/app.js`, `page/index.html`: the screens.
- `server/core.mjs`: who is asking, whose turn it is, and the dice. The dice are rolled here, so a page can't pick them.
- `server/push.mjs`: notifications, from keys and encryption to sending. `page/sw.js` shows them on the phone.
- `server/db.mjs`: the games in SQL.
- `server/worker.mjs`: the Cloudflare part. One Durable Object holds every game.

People are known by a cookie. "Use another phone" on the first screen gives them a private link that carries it over, and the page asks before a phone becomes someone else. Anyone with a game's link can watch it. Search engines are asked to leave the site out, since it carries the family's name. Games nobody touches for 180 days are removed, and games that never started after 14 days. One internet address can make 40 new games an hour, and the addresses are kept for about a day to count that. The free plan allows 100,000 requests a day, so a stranger with the address could still use that up for a day.

## Tests
`npm test` checks the rules and the server (Node 22 or newer). The other tests in `test/` play whole games in a real browser with separate players, and need Playwright: `node --test test/site.test.js` (or `phone`, `online`, `talk`, `hall`, `moves`, `push`, `hold`). Set `CF_URL` to a running `npm start` address to play one against Cloudflare's own runtime too. If Playwright or its browser is somewhere unusual, set `PLAYWRIGHT` and `CHROMIUM` to their paths.

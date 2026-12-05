# Spades

![Bidding with the suggested bid marked, then a few tricks against Normal bots](docs/screenshots/hero.gif)

The classic four-player partnership card game in the browser: bidding, nil and blind nil, bags, and a race to 500. You and a partner play against two bots at Easy, Normal or Hard, or you open a room and play friends online, with bots filling the empty seats. It installs as an app, and bot games work offline.

**Status: complete, deployed and playable.** Scripted browser runs and an exploratory AI tester have played it through. Real groups of players have not, and it has not been tried on a physical phone.

**Play it:** https://zach-shirley.github.io/spades/ (also https://spades-iota-liard.vercel.app)

Online rooms use a free server that sleeps when nobody is playing. The first connection can take up to a minute; the game says "Waking server…" while it waits. Bot games start instantly and need no server.

![A trick in progress: legal cards are lifted, the rest are dimmed; the team board shows each side's tricks against its bid](docs/screenshots/desktop-trick.webp)

| Bidding | Hand summary | Blind nil |
|---|---|---|
| ![The bid panel with every seat's bid and a suggested bid](docs/screenshots/desktop-bidding.webp) | ![Each team's hand scored line by line](docs/screenshots/desktop-summary.webp) | ![Cards stay face down while blind nil is still possible](docs/screenshots/desktop-blind-nil.webp) |

<img src="docs/screenshots/phone-bidding.webp" alt="Phone layout while bidding: the bid panel docks above the hand so every seat stays visible" width="270"> <img src="docs/screenshots/phone-trick.webp" alt="Phone layout during a trick" width="270">

The screenshots come from `node scripts/screenshots.mjs <url>`, and the GIF from `node scripts/hero-gif.mjs <url>`.

## How to play

**Quick start:**

1. Press **New game**. You and the player across from you (your partner) play against the other two.
2. **Bid** how many tricks you think your hand will take. The dot marks what a bot would bid with your cards. Your bid and your partner's add up to your team's contract.
3. **Play** a card each trick. Follow the suit that was led if you can. Spades beat every other suit, but you can't lead them until one has been played.
4. Make your contract for 10 points a trick bid. Every extra trick is a **bag**, worth 1 point, and every 10 bags cost 100 points. Fall short and you lose 10 points a trick bid. First team to 500 wins.

On a phone, tap a card to lift it and tap it again to play it. You can also slide a finger along your hand to pick a card and flick it up to play.

### Full rules

Standard partnership Spades:

- **Teams:** four players in two partnerships. You sit across from your partner, and your team's tricks and score are shared.
- **Bidding:** after the deal, each player bids in turn, starting left of the dealer. A bid is how many tricks you expect to take (1 to 13), or **nil** (none at all). A team's two bids add up to its contract. The deal moves one seat clockwise each hand.
- **Play:** the player left of the dealer leads. Follow the suit led if you can, otherwise play anything. Spades are trumps: the highest spade wins the trick; with no spade played, the highest card of the suit led wins.
- **Breaking spades:** nobody may lead a spade until a spade has been played on another suit, unless they hold nothing but spades.
- **Contract:** make it and score 10 per trick bid, plus 1 per extra trick. Each extra trick is a **bag**. Fall short (be *set*) and lose 10 per trick bid.
- **Bags:** every time a team's running bag count reaches 10, it loses 100 points and the count drops by 10.
- **Nil:** take no tricks for +100, or −100 if you take even one. A nil bidder's tricks never count toward the partner's contract; they count as bags. Your partner can cover you by winning the tricks you might otherwise take.
- **Blind nil:** bid nil before looking at your cards, for ±200. By default only a team trailing by 100 or more may bid it. When it is open to you, your cards are dealt face down. You can look, which gives up blind nil, or bid it on your turn.
- **End:** the first team to 500 wins. If both teams pass 500 in the same hand, the higher score wins, and a tie plays another hand. With the mercy rule on, a team that falls to −200 loses.

Tap a dimmed card to see why it can't be played. With a mouse, one click plays a card; on a touch screen the first tap selects it. Your hand is sorted so the suits alternate colour, with spades on the right. Short call-outs mark the big moments, each with its own sound: spades breaking, a bid made, a team set, a nil broken. A team that makes a nil gets a chime, and a winning team gets falling suit confetti. The bid panel marks the bid a bot would make with your hand. The team board under the top bar shows both scores, both bag counts and, during play, each team's tricks against its bid. **Last trick**, **Tricks** and **Scores** review the hand and the game.

**First game:** three short tips appear when they help: your first bid, your first card and your first finished hand. Skip them, or bring them back from the menu. The in-game **Menu** has the full rules, the bot level for this game (change it any time; the bots switch from their next move) and a volume slider. **Scores** opens a chart of the running totals for two teams, with the target line, above the hand-by-hand table. Every sound goes through one volume control and a gentle compressor, so stacked sounds never clip; card sounds vary a little each time and come from the side of the table the card was played from.

**Your record:** every finished solo game goes into a record kept on this device. Open it with **Your record** on the home screen. It shows games, wins and win rate at each bot level, your current and best win streak, best final score, best single hand, your team's contracts made, nils, blind nils. The game-over screen shows your record at that bot level and flags a new best score, best hand or win streak. You can reset the record from the same screen.

### House rules

Set these on the home screen for solo games; in an online room the host sets them.

| Rule | Default |
|---|---|
| Game ends at 200, 300 or 500 | **500** |
| Nil bids allowed | **on** |
| Blind nil: off, only when your team is down 100 or more, or always | **down 100+** |
| A team at −200 loses (mercy rule) | **on** |

Blind nil here does not include the card exchange with partner that some groups play.

## Bots

- **Easy** counts its tricks roughly and adds noise to its bid. It never bids nil. It takes a trick whenever it can, pays no attention to its partner, and plays a random legal card one time in four.
- **Normal** counts honours, spade length and trumping chances to make its bid. It bids nil on hands that are safe enough, and is more willing when its partner has bid a solid contract. It never makes a second nil on one team, and shades its bid up when its team is close to 10 bags. In play it decides each trick whether the team still needs tricks or should duck to avoid bags. Once its own bid is made it only keeps fighting to set the opponents when they need nearly every trick left, so it can't be baited into collecting bags chasing a set that will never come. It does not overtake a partner whose card will hold. It wins cheaply as last to play and trumps in with its lowest winning spade. As a nil bidder it sheds its highest card that still loses. With a nil partner it cashes winners and plays high in front of them. Against a nil opponent it leads low and lets them win tricks. When its team is far behind late in the game, it gambles on blind nil.
- **Hard** chooses its bids and its cards by simulation.
  - **Bidding:** it takes the formula's bid, its neighbours and (on a near-nil hand) nil, and tries each on sampled deals: the seats still to bid answer with the formula, and the hand is played out. It bids whichever scored best on average.
  - **Play:** it tracks which players have shown out of which suits. For each decision it deals the unseen cards consistently with those voids, then keeps the deals that fit the bids: a seat that bid 5 probably holds about five tricks, and a nil bidder probably holds no high spades. It plays each legal card out to the end of the hand with the Normal policy for all four seats, 128 deals per decision (96 on the online server), and picks the card with the best average result, scored exactly: contract, nils, bags and the bag penalty, for its team against the other.

### Simulation

`npm run sim -- <games> <samples>` plays full games (to 500) of one team of bots against another. The teams swap seats every game, so the first bid favours nobody. Measured on 2026-12-03, after the polish pass:

| Match | Games | Win rate | Points per hand | Contracts made | Bags per hand |
|---|---|---|---|---|---|
| Normal vs Easy | 200 | Normal **93.5%** | 43.5 vs 17.1 | 97% vs 75% | 1.72 vs 1.13 |
| Hard (128 samples) vs Normal | 40 | Hard **87.5%** | 56.4 vs 20.0 | 88% vs 94% | 1.17 vs 1.94 |
| Hard (64 samples) vs Easy | 30 | Hard **100%** | 61.6 vs 9.7 | 94% vs 69% | 1.60 vs 1.26 |

Before the polish pass, Hard beat Normal 70% of the time. Simulated bidding is the main reason for the jump: Hard now bids nil far more often and makes most of them (77 of 87 against Normal), while Normal's nils mostly fail against it (18 of 46). Against the previous version of itself (60 games each, 48 samples), the new Hard won 63% with both changes, 58% with only the simulated bids, and 52% with only the bid-reading deals. The new Normal beat the previous Normal 56% of the time over 300 games, thanks to the bag-aware set rule.

## Online multiplayer

- Create a room and share the five-letter code or the invite link (`?room=CODE`). Two to four people can play. Seats 1 and 3 are partners, as are seats 2 and 4. In the lobby, anyone can move to an open seat to choose a partner. When the host starts, bots at the room's difficulty take the empty seats.
- The server is authoritative. It deals, validates every bid and play, and sends each player only their own hand. Other hands are reduced to card counts, and a player who may still bid blind nil is not even sent their own cards until they choose to look.
- **Refresh or drop:** your seat is held for 30 seconds while you reconnect, and the others see a countdown. A refresh keeps your seat, because the seat token is stored per browser tab.
- **Bot takeover:** if you don't come back in time, a bot plays your seat, and you can still return and take it back. If you choose **Leave**, a bot takes the seat for the rest of the game. A newcomer can join a game in progress by taking over a bot's seat.
- If a connected player does nothing for 75 seconds, a bot makes that one move for them so the table never stalls. The hand summary deals the next hand once everyone has clicked continue, or after 12 seconds.

## How it works

| Part | Where | Notes |
|---|---|---|
| Rules engine | `src/engine/` | Pure functions over immutable state: deal (seeded PRNG), looking at cards, bidding, legal plays, tricks, scoring (`scoreTeam`), bags, game end. `viewFor` builds what one seat may see. |
| Bots | `src/bots/` | `heuristic.ts` is the Normal play policy (and the rollout policy). `bots.ts` holds bidding, nil and blind-nil choices, Easy, and Hard's Monte Carlo search. `simulate.ts` runs team-against-team matches. |
| Server | `server/server.ts` | Node + Socket.IO: rooms, seats, seat changes in the lobby, reconnect tokens, takeover timers, bot pacing. It imports the same engine and bots as the client. |
| Client | `src/App.tsx`, `src/ui/`, `src/net/` | React + Vite. Card faces, suit shapes and card backs are SVG drawn for the project; sounds are synthesised with the Web Audio API. |
| PWA | `vite.config.ts`, `public/manifest.webmanifest` | The build writes `sw.js`, which precaches every file so bot games play offline. Cache names carry the scope. |

### Base path (Foundry Arcade)

The same build works at a domain root and under a sub-path. Routing, the manifest, the icons and the service worker are all relative to the base:

```powershell
npx vite build --base=/play/spades/
$env:BASE_PATH="/play/spades/"; npm run build
```

Under Git Bash, prefix the command with `MSYS_NO_PATHCONV=1`.

### Hosting

The client is a Vercel static site that deploys on every push to `main`. The server is a free Render web service (`spades-server`, https://spades-server-qm2i.onrender.com, health check at `/health`) that also deploys on every push to `main`. Free Render services sleep after about 15 minutes without traffic. The first request after that takes up to a minute, and rooms held in memory are lost when the server sleeps or redeploys.

## Run locally

```bash
npm install
npm run dev:multiplayer   # client on http://127.0.0.1:4294 and server on :4295
npm test                  # unit, invariant, bot and server tests
npm run build             # type-check and build the client (with the service worker)
npm run sim -- 40 32      # bot simulation (games, samples per Hard move)
```

`npm run dev` on its own runs just the client, which is all solo play needs. Opened on localhost, the client talks to the local server; everywhere else it talks to the Render server. Set `VITE_SERVER_URL` to override.

## Verification

Automated (`npm test`, 50 tests, Vitest):

- **Engine** (25): dealing, bidding order and dealer rotation, bid validation, nil turned off. Blind nil: who may bid it, cards hidden before looking, looking gives up the option, and the off and always settings. Spades can't be led before they break, except from an all-spade hand. Follow suit; trick winners with and without trumps; breaking spades. Scoring: an exact contract, overtricks, a set, the 10-bag penalty (including landing exactly on 10, and two penalties in one hand), nil made and broken (the nil bidder's tricks count as bags, not toward the contract), blind nil at ±200, double nil. Plus a full hand's bookkeeping, game end, a tie past the target playing on, and the mercy rule.
- **Random-play invariants** (1): 100 random games across five rule sets, checking:
  - card conservation, follow suit, and spades never led early;
  - 13 tricks per hand, bags always 0–9, and every hand's score recomputed independently;
  - that no view ever shows another seat's cards, or a seat's own before it looks;
  - a winner with the higher score at the end.
- **Bots** (14): every difficulty plays complete legal games, including blind nil. Bids are always 0–13 and trick counts are sane. Bots bid nil on low hands, never with high spades, and never after a partner's nil. They gamble on blind nil only when far behind. In play they duck as a nil bidder, cover a nil partner, don't overtake a winning partner, and win cheaply as last to play. Sampled deals respect voids. Hard's simulated bid stays within what its team has left, its imagined deals give a nil bidder far fewer top spades than blind sampling does, and a team that has made its bid ducks instead of chasing a set the opponents will make anyway. Normal beats Easy.
- **Server** (10, over real Socket.IO connections):
  - rooms: creating and joining, choosing a seat in the lobby, a full room refusing a fifth player;
  - hand privacy, and refused out-of-turn bids, junk bids, blind bids after looking, and early spade leads;
  - a complete game with two humans and two bots, plus a rematch;
  - connection loss: reconnecting, bot takeover after the grace period and reclaiming the seat, leaving mid-game, host hand-off.

Browser checks:

- `node scripts/e2e.mjs solo <url> desktop|phone [difficulty]` plays a full game to the end by clicking like a player. It reveals or bids blind nil when offered, takes the suggested bid or a random one, plays random legal cards, and fails on any console error. At phone size it plays with touch: tap to select and tap again to play, plus one card flicked up with real touch events.
- `node scripts/e2e.mjs multi <url>` runs two browsers (a desktop host and a phone guest) against the deployed server. It creates a room, joins by link and starts with two bots, then checks that the two hands are disjoint. Then it plays four tricks, refreshes the guest and checks the seat and hand come back. Finally it closes the guest, sees the countdown and the bot takeover, and finishes the hand with the bot in that seat.
- An exploratory pass on the live site by a separate AI tester (Claude Sonnet, about 4 hands at target 200 with blind nil set to Always). It checked every hand summary by hand, including a broken blind nil, a broken nil whose tricks became bags, and a mercy-rule loss, and found no rule or scoring errors. It also checked spade-lead and follow-suit hints, partner play, dialogs, restart confirmation, resume after reload, and the phone layout. Its findings were fixed: the game-ending hand now shows its breakdown on the game-over screen, the blind-nil text matches the table rule, and the blind-nil panel closes once you bid it. A second Sonnet pass after the polish pass checked the phone layout, touch play, desktop one-click play, the call-outs against the actual state, the last-trick and menu dialogs, and hand order, with no console errors. Its findings were fixed: a stale hint could hide the "tap again" prompt, and call-outs covered the trick (they now sit above the status line, one per trick). The winning confetti was checked with a rigged near-win game, not in that pass.

Never tested: a physical phone or tablet, Safari or Firefox, how the sounds actually sound on different devices, real groups playing online, and many simultaneous rooms on the free server.

## Known limitations

- Rooms live in the server's memory: a server sleep, restart or redeploy ends every open game.
- There are no accounts, chat or public matchmaking; rooms are private and joined by code.
- Names are free text (letters, numbers and a little punctuation, up to 16 characters) and are not moderated.
- Hot-seat play (several people sharing one screen) is not offered, because Spades hands are secret. Play online from separate devices instead.
- Hard runs on the main thread in solo play. On a laptop a card takes about 60 ms on average (at most about 0.35 s) and a bid about 40 ms; a slow phone may pause briefly.
- Normal and Easy bid from a trick-counting formula. Hard's bid simulation plays the hand out with the Normal policy, so it judges a bid by how Normal would play it.
- At phone width all 13 cards fit in one row, so each card shows only a narrow strip until the hand thins out. Tap-to-select and sliding along the hand make the strips easy to pick.

## Story

Spades is the partnership cousin of Hearts, and this project was built by reusing Zach's [Hearts](https://github.com/Zach-Shirley/hearts): the card art, table, sounds, Socket.IO room server (bot fill, reconnect and takeover) and deployment pattern all carried over. What changed is everything that makes Spades Spades: a new rules engine (bidding, nil, blind nil, trumps, bags, team scoring), new bots that think about their partner and their contract, team-centred screens and a new midnight-blue table. It was built in one session as part of Foundry's batch of card and board games for the Foundry Arcade.

## AI assistance and Zach's role

This was built by Claude Code (Anthropic's Claude Opus 5.5) working in Zach's environment: the rules engine, bots, server changes, client, tests, simulation, browser testing and deployment, adapted from the Hearts project that the same tools built earlier. Zach chose to build Spades and set the scope: standard partnership rules with nil, blind nil and bags to 500; bots with partner awareness; online play on a separate free server; offline install; hosting in the Foundry Arcade. He also decided how it is published. As of publication Zach has not yet play-tested this version; problems found in that play-test will be fixed in later commits.

## Attribution

- Spades is a traditional card game; its rules are not owned by anyone. The house rules follow common published conventions.
- Fonts: [Fraunces](https://github.com/undercasetype/Fraunces) and [Inter](https://github.com/rsms/inter), both under the SIL Open Font License 1.1, bundled through the Fontsource packages.
- Libraries: React, Vite, Socket.IO, TypeScript, Vitest, Playwright and tsx, each under its own license (MIT or Apache-2.0).
- The card faces, suit shapes, card backs, court emblems, icons and all sounds were made for this project and Hearts. No third-party art or audio is used.

## License

No license has been chosen yet. All rights reserved; source is public to read.

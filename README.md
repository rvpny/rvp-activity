# RVP Activity — Discord Activity

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Multi-game Discord Activity hub: choose between shared-board **SET**, turn-based **Yahtzee** versus, **Connect Four** (Empat Sejajar), **Secret Word** (Kata Rahasia), **Barrier** (pawn duel), **Box & Dot** (classic Dots and Boxes), **Reversi** (8×8 Othello), and **Sambung Kata** (Indonesian word chain). Server is authoritative.

Built with Node.js (Express + `ws`), SQLite (`node:sqlite`), and a Vite client using `@discord/embedded-app-sdk`.

## Language (i18n)
- Default UI language is **English**; the header dropdown (next to the music controls, `#lang-select`) switches to **Bahasa Indonesia** and back. The choice persists in `localStorage` (`rvp-lang`) and never resets game state — only text is re-rendered.
- `client/src/i18n.js` uses English source strings as keys; `t(key, vars)` looks up the `id` dictionary with English fallback, `applyStatic()` translates static HTML text/attrs, `trServer()` localizes server notices/errors both directions, and `localizeName()` maps bot names (`Bot Mudah/Sedang/Sulit` ↔ `Easy/Medium/Hard Bot`).
- Secret Word (Kata Rahasia) words, categories, and clues stay Indonesian in both languages. `/terms-of-service` and `/privacy-policy` are English.

## Home / game chooser
- On launch, pick SET, Yahtzee, Connect Four, Secret Word, Barrier, Box & Dot, Reversi, or Sambung Kata; each game has its own screen and WS room state
- Header `← Home` lets you switch games any time; re-opening the same game in the same Activity instance resumes its room (leaving an active Empat Sejajar seat forfeits)
- Brand/HUD and page title follow the selected game
- Chill-fun background music (Web Audio synth, no audio files) starts after the first click/keypress and follows the screen: **lobby/home** plays the playlist (`Santai` = lo-fi loop, `Ceria` = bouncy shop-style loop; each plays its full 8-bar loop then hands over to the next), **in-game** (all games while `playing`) plays one shared driving loop (`Fokus`), and **finish** plays one shared warm end loop (`Penutup`) for both winner and loser. All tracks share one constant tempo (96 BPM), so scene/track switches never change speed. The winner also hears a one-shot crowd cheer + fanfare (`playCheer`) on top of the finish music; the loser gets the same finish music without the cheer. Header controls: volume slider 0-100 (default 70) and a speaker icon button that mutes/unmutes music + sound effects (slash icon when muted). Speaker waves follow the volume (0 = none, 1/2/3 waves for low/mid/high). Volume persists in `localStorage`
- SFX: button clicks and win/lose sounds are boosted over the music so they stay clear at any BGM volume

## SET
- **Lobby**: choose **Solo** or **Multiplayer**, pick mode, then start
- **Host** is the first currently connected player and transfers if host disconnects; only host can start or reshuffle
- 12 cards on board; multiplayer players in the same Activity instance share a board, solo uses a private board
- pick 3 cards → server validates SET rule → score + board refills
- first player to the target (default 10, `SET_TARGET` env, per-mode target otherwise) wins; the board freezes and **Play again** restarts immediately
- **modes**: easy (count=1 cards only, first to 7), medium (first to 10), hard (first to 15); choose mode when starting a new round
- players joining an active multiplayer match join in progress without resetting it
- each correct set reports its time in seconds; a streak counts consecutive correct sets (a wrong pick resets it)
- **Hint**: server reveals a valid SET to you only — **1 hint per calendar day per player** (server local time, kept in SQLite)
- **Result showcase**: when a round ends, an overlay shows the winner, round duration, fastest SET, longest streak, and final standings; host can pick the next mode and **Main lagi**
- **Quick reactions**: preset emoji reactions float for everyone in the room during an active round (server-validated, rate-limited, not persisted)
- scores stored in local SQLite (`server/data/set.db`) and reloaded after a server restart

## Yahtzee
- **Lobby**: everyone connected in the room plays; host starts (**2, 3, or more players**, also works solo for practice)
- **Bot opponent**: host can add one bot at **Mudah / Sedang / Sulit** difficulty in the lobby (change difficulty or remove before starting); the bot takes its own turns automatically, stays across **Main lagi**, and is simulated server-side
- **Turn-based**: players take turns in order; each turn has up to **3 rolls** of 5 dice, click dice to **hold** them between rolls
- **13 categories**: Ones–Sixes, Three/Four of a Kind, Full House, Small/Large Straight, Yahtzee, Chance; upper bonus **+35** when upper subtotal ≥ 63
- **Server-authoritative**: out-of-turn rolls/scores, category reuse, invalid holds, and fourth rolls are rejected
- **Disconnects**: if the player whose turn it is drops, the turn passes to the next connected player; late joiners get a fresh card
- **Result**: overlay shows winner (or tie), duration, final standings; host can start **Main lagi** with connected players and the bot
- Yahtzee state lives in server memory only (not persisted to SQLite); rooms are pruned LRU

## Connect Four (Empat Sejajar)
- **7×6 board, 2 players**: host takes the first seat (disc 1) and moves first; a second human joins the second seat, or host can add **one bot** in the lobby. Extra players are spectators.
- **Bot opponent**: host adds/replaces/removes one bot at **Mudah / Sedang / Sulit** in the lobby only (easy = random column, medium = instant win/block + center, hard = minimax alpha-beta). Bot moves run server-side paced by `C4_BOT_DELAY_MS` (default 600ms, clamped 0-5000) and stay across **Main lagi**.
- **Rules**: players alternate dropping a disc into a non-full column; first to four in a row (horizontal, vertical, diagonals) wins, full board is a draw. Server validates turn order, column bounds, and full columns.
- **Disconnects / leaving**: a seated player who disconnects or switches game mid-match forfeits; opponent wins.
- **Result**: overlay shows winner/draw and duration; host can start **Main lagi** (bot kept) or **Kembali ke Lobby**. State lives in server memory only (rooms pruned LRU).

## Secret Word (Kata Rahasia)
- **Party word guess**: everyone connected when the host starts plays together (1+ players; also works solo for practice); late joiners enter mid-game at 0 points.
- **Rounds**: `KATA_ROUNDS` rounds (default 5), each with a hidden Indonesian word shown only as category, clue, and first-letter pattern (`K _ _ _`). Round timer `KATA_ROUND_MS` (default 60s), answer reveal `KATA_REVEAL_MS` (default 3.5s) before the next round starts automatically.
- **Scoring**: first correct guess reveals the answer and earns **+10** for that player; each player gets max **3 wrong guesses per round**, reset each round. Timeout reveals the answer with no points.
- **Result**: highest total wins, ties supported; host can start **Main lagi** (scores reset, connected players rejoin). State lives in server memory only (rooms pruned LRU); the secret answer is never sent while guessing.
- **Word pack**: 100+ Indonesian words/categories/clues in `server/src/game/kata-words.js`; override with `KATA_WORDS_JSON` (JSON array of `{word, category, clue}` or plain words) for tests/custom packs.

## Barrier
- **Pawn duel board**: 2 players (or 1 player + bot when solo) race to reach the opponent's back row. Host moves first.
- **Board sizes**: choose **Cepat** (7×7, 6 walls each) or **Klasik** (9×9, 10 walls each) in the lobby before starting. Mode cannot change mid-round.
- **Each turn**: either **move** 1 step orthogonally, or **place** one 2-cell wall on a groove between cells. Walls cannot cross or overlap, neither pawn may be blocked from reaching its goal (server validates via BFS pathfinding), and a wall may never leave a pawn with zero legal moves (no trapping/caging).
- **Jumping**: if the opponent is directly ahead, the square between must be open (no wall in between); jump straight over them if that square is open, otherwise jump diagonally left or right.
- **Win**: first to place your pawn on the opponent's home row wins.
- **Bot opponent**: only available when you are alone in the room. Host adds one bot at **Mudah / Sedang / Sulit** in the lobby. With 2+ humans, the bot slot is hidden — humans play each other.
  - *Mudah*: random legal move, 75% chance to move rather than place a wall.
  - *Sedang*: greedy BFS — prefers moves that shorten own distance to goal while blocking opponent's path; top-16 wall placements considered.
  - *Sulit*: shallow minimax (2-ply) with move and wall evaluation.
- **Disconnects**: a seated player who disconnects or switches game mid-match forfeits; opponent wins.
- **Result**: overlay shows winner, reason (reach/forfeit), and duration; host can start **Main lagi** (bot kept) or **Kembali ke Lobby**. State lives in server memory only (rooms pruned LRU).
- Bot moves run server-side paced by `BR_BOT_DELAY_MS` (default 600ms, clamped 0-5000).



## Box & Dot
- **Classic Dots and Boxes**: draw one line between two adjacent dots per turn. Drawing the 4th side of a 1×1 box claims that box and you move again (chain as many boxes as you can close). When every edge is drawn, the player with the most boxes wins; a tie is a draw (possible on even box counts).
- **Board modes** (host picks in the lobby, locked during a round):
  - *Small*: 3×3 boxes (4×4 dots) — 2 players.
  - *Medium* (default): 4×4 boxes (5×5 dots) — 2 players.
  - *Large*: 5×5 boxes (6×6 dots) — 2 players.
  - *Trio*: 6×6 boxes (7×7 dots) — exactly 3 players.
  - *Party*: 8×8 boxes (9×9 dots) — 3–4 players.
- **Turn order**: host moves first; turns rotate through all seated players (2–4). Seats are filled from connected humans up to the mode max; extras are spectators.
- **Bot opponent**: only for 2-player modes when you are alone in the room; host adds one bot at **Mudah / Sedang / Sulit** in the lobby (Trio/Party disables the bot; switching to them drops it).
  - *Mudah*: random legal edge.
  - *Sedang*: takes any box it can close; otherwise picks the edge that creates the fewest 3-sided boxes for the opponent.
  - *Sulit*: simulates greedy captures for itself and the opponent, prefers moves that score boxes and avoid gifting them; keeps chaining captures while available.
- **Disconnects**: a seated player who disconnects or switches game mid-match forfeits; the remaining player(s) with the highest score win (tie = draw).
- **Result**: overlay shows winner/draw, boxes, duration, and per-player scores; host can start **Main lagi** (bot kept) or **Kembali ke Lobby**. State lives in server memory only (rooms pruned LRU).
- Bot moves run server-side paced by `BD_BOT_DELAY_MS` (default 600ms, clamped 0-5000).

## Reversi
- **Standard 8×8 Othello**, 2 human players, no bot. Opening discs are set; the host moves first and seats fill from connected humans.
- **Legal moves**: a move must trap at least one opponent disc in one of 8 directions; trapped discs flip. If the player on turn has no legal move, the turn passes automatically; when neither side can move, the game ends and the most discs wins (equal = draw).
- **Disconnects**: a seated player who disconnects or switches game mid-match forfeits; the remaining player wins. Host can start **Main lagi** or **Kembali ke Lobby**. State lives in server memory only.

## Sambung Kata
- **Word chain**, 2 or more human players, no bot and no dictionary. First word is free; each later word must start with the last letter of the previous word, may not repeat, and must be 2-24 letters A-Z (server normalizes case/whitespace).
- **Rounds**: every player gets 5 turns, then the game ends and the highest word count wins (equal = draw). Turns follow the connected player order, host first.
- **Validation is format-only**: the server checks turn order, the starting letter, repeats, and letter count, not whether the word exists in Indonesian.
- **Disconnects**: a seated player who disconnects or switches game mid-match forfeits; the best remaining score wins. Host can start **Main lagi** or **Kembali ke Lobby**. State lives in server memory only.

## Run (local dev, PC + cloudflared)

1. Install deps
```powershell
git clone https://github.com/rvpny/rvp-activity.git
cd rvp-activity
npm install
npm --prefix client install
```

2. Create `.env` from `.env.example` and fill:
- `DISCORD_CLIENT_ID`
- `DISCORD_CLIENT_SECRET`

(The client ID is served to the browser by `/api/config`; no rebuild needed after editing `.env`.)

3. Run dev (server :3001, client :5173)
```powershell
npm run dev
```

### One-command start (server + tunnel)
```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```
Builds the client if missing, restarts the server, and starts the named Cloudflare tunnel `rvp-set`.
URL is permanent: `https://set.rvp.my.id`. URL Mappings only need `set.rvp.my.id` once.

**First-time setup (once per machine):**
```powershell
cloudflared tunnel login            # pick zone rvp.my.id in the browser
cloudflared tunnel create rvp-set   # prints tunnel ID + credentials file
cloudflared tunnel route dns rvp-set set.rvp.my.id
```
Write `%USERPROFILE%\.cloudflared\config.yml`:
```yaml
tunnel: <TUNNEL-ID>
credentials-file: <path-to>\<TUNNEL-ID>.json
ingress:
  - hostname: set.rvp.my.id
    service: http://localhost:3001
  - service: http_status:404
```
(Make sure `cloudflared` is on `PATH`, or use its full install path.)

4. Discord Developer Portal
- Activities → URL Mappings: `/` = `set.rvp.my.id`
- Activities → Settings: Enable Activities
- OAuth2 → Redirects: `https://127.0.0.1`

5. Launch from App Launcher in a small test server (<25 members, or verified app).

## Production (single origin)
```powershell
npm --prefix client run build
npm run start
```
Serve/tunnel port `3001` and point URL Mapping to that host.

## Test
```powershell
node --test client/test/*.test.js
node --test server/test/*.test.js
```

## License
MIT — see [LICENSE](LICENSE).

## Notes / risks
- No localStorage trust for game state; state lives on server.
- Room key = Discord Activity `instanceId`, so each launch gets its own room; local dev uses `?room=name` or `local`. SET, Yahtzee, Empat Sejajar, Kata Rahasia, Barrier, Box & Dot, Reversi, and Sambung Kata share the key but are isolated by game.
- SET scores persist in SQLite (`server/data/set.db`, `node:sqlite`) and reload when a room is first touched. Yahtzee, Empat Sejajar, Kata Rahasia, Barrier, Box & Dot, Reversi, and Sambung Kata are in-memory only and reset on server restart. Bot turns are paced at `YZ_BOT_DELAY_MS` (Yahtzee, default 500ms) and `C4_BOT_DELAY_MS` (Empat Sejajar, default 600ms), clamped 0-5000, mainly for tests. Kata uses `KATA_ROUNDS`, `KATA_ROUND_MS`, `KATA_REVEAL_MS`, and `KATA_WORDS_JSON`. Barrier uses `BR_BOT_DELAY_MS` and Box & Dot uses `BD_BOT_DELAY_MS` (both default 600ms, clamped 0-5000).
- URL is permanent `https://set.rvp.my.id`; mapping `/` → `set.rvp.my.id`. Quick-tunnel `start.ps1` was replaced by named tunnel `rvp-set`.
- Auto-restart: Windows task `RVP SET Activity` runs `watchdog.ps1` every 5 min + at logon via `wscript.exe` + `watchdog-hidden.vbs` (GUI host, so no console window flashes). Log: `%TEMP%\rvp-watchdog.log`.

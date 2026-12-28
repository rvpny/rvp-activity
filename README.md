# RVP Board — Discord Activity

Multi-game Discord Activity hub: choose between shared-board **SET**, turn-based **Yahtzee** versus, **Empat Sejajar** (connect-four duel), and **Kata Rahasia** (word-guess party). Server is authoritative.

## Home / game chooser
- On launch, pick SET, Yahtzee, Empat Sejajar, or Kata Rahasia; each game has its own screen and WS room state
- Header `← Home` lets you switch games any time; re-opening the same game in the same Activity instance resumes its room (leaving an active Empat Sejajar seat forfeits)
- Brand/HUD and page title follow the selected game
- Chill-fun background music (Web Audio synth, no audio files) starts after the first click/keypress; it is a playlist: each track (`Santai` = lo-fi loop, `Ceria` = bouncy shop-style loop, both original) plays its full loop and then the next one takes over. Each track is a 3-phase cycle: intro (2 bars, slower and lighter), groove (4 bars at full tempo), bridge (2 bars that glide the tempo toward the next track and end in a drum fill). Header controls: volume slider 0-100 (default 70) and a speaker icon button that mutes/unmutes music + sound effects (slash icon when muted). Speaker waves follow the volume (0 = none, 1/2/3 waves for low/mid/high). Volume persists in `localStorage`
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

## Empat Sejajar
- **7×6 board, 2 players**: host takes the first seat (disc 1) and moves first; a second human joins the second seat, or host can add **one bot** in the lobby. Extra players are spectators.
- **Bot opponent**: host adds/replaces/removes one bot at **Mudah / Sedang / Sulit** in the lobby only (easy = random column, medium = instant win/block + center, hard = minimax alpha-beta). Bot moves run server-side paced by `C4_BOT_DELAY_MS` (default 600ms, clamped 0-5000) and stay across **Main lagi**.
- **Rules**: players alternate dropping a disc into a non-full column; first to four in a row (horizontal, vertical, diagonals) wins, full board is a draw. Server validates turn order, column bounds, and full columns.
- **Disconnects / leaving**: a seated player who disconnects or switches game mid-match forfeits; opponent wins.
- **Result**: overlay shows winner/draw and duration; host can start **Main lagi** (bot kept) or **Kembali ke Lobby**. State lives in server memory only (rooms pruned LRU).

## Kata Rahasia
- **Party word guess**: everyone connected when the host starts plays together (1+ players; also works solo for practice); late joiners enter mid-game at 0 points.
- **Rounds**: `KATA_ROUNDS` rounds (default 5), each with a hidden Indonesian word shown only as category, clue, and first-letter pattern (`K _ _ _`). Round timer `KATA_ROUND_MS` (default 60s), answer reveal `KATA_REVEAL_MS` (default 3.5s) before the next round starts automatically.
- **Scoring**: first correct guess reveals the answer and earns **+10** for that player; each player gets max **3 wrong guesses per round**, reset each round. Timeout reveals the answer with no points.
- **Result**: highest total wins, ties supported; host can start **Main lagi** (scores reset, connected players rejoin). State lives in server memory only (rooms pruned LRU); the secret answer is never sent while guessing.
- **Word pack**: 100+ Indonesian words/categories/clues in `server/src/game/kata-words.js`; override with `KATA_WORDS_JSON` (JSON array of `{word, category, clue}` or plain words) for tests/custom packs.

## Run (local dev, PC + cloudflared)

1. Install deps
```powershell
cd C:\Users\Administrator\set-activity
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
(cloudflared is at `C:\Program Files (x86)\cloudflared\cloudflared.exe` if it is not on `PATH`.)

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
npm test
node --test client/test/*.test.js
```

## Notes / risks
- No localStorage trust for game state; state lives on server.
- Room key = Discord Activity `instanceId`, so each launch gets its own room; local dev uses `?room=name` or `local`. SET, Yahtzee, Empat Sejajar, and Kata Rahasia share the key but are isolated by game.
- SET scores persist in SQLite (`server/data/set.db`, `node:sqlite`) and reload when a room is first touched. Yahtzee, Empat Sejajar, and Kata Rahasia are in-memory only and reset on server restart. Bot turns are paced at `YZ_BOT_DELAY_MS` (Yahtzee, default 500ms) and `C4_BOT_DELAY_MS` (Empat Sejajar, default 600ms), clamped 0-5000, mainly for tests. Kata uses `KATA_ROUNDS`, `KATA_ROUND_MS`, `KATA_REVEAL_MS`, and `KATA_WORDS_JSON`.
- URL is permanent `https://set.rvp.my.id`; mapping `/` → `set.rvp.my.id`. Quick-tunnel `start.ps1` was replaced by named tunnel `rvp-set`.
- Auto-restart: Windows task `RVP SET Activity` runs `watchdog.ps1` every 5 min + at logon via `wscript.exe` + `watchdog-hidden.vbs` (GUI host, so no console window flashes). Log: `%TEMP%\rvp-watchdog.log`.

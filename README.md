# SET — Discord Activity

Shared-board SET for Discord Activities (iframe). Server is authoritative.

## What it is
- **Lobby** on entry; choose **Solo** or **Multiplayer**, then start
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
```

## Notes / risks
- No localStorage trust for game state; state lives on server.
- Room key = Discord Activity `instanceId`, so each launch gets its own board; local dev uses room `local`.
- Scores persist in SQLite (`server/data/set.db`, `node:sqlite`); a room reloads them when first touched, so points survive a server restart.
- URL is permanent `https://set.rvp.my.id`; mapping `/` → `set.rvp.my.id`. Quick-tunnel `start.ps1` was replaced by named tunnel `rvp-set`.
- Auto-restart: Windows task `RVP SET Activity` runs `watchdog.ps1` every 5 min + at logon via `wscript.exe` + `watchdog-hidden.vbs` (GUI host, so no console window flashes). Log: `%TEMP%\rvp-watchdog.log`.

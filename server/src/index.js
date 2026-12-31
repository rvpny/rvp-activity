import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { exchangeCode } from "./auth.js";
import { RoomStore } from "./game/room.js";
import {
  YahtzeeStore,
  CATEGORY_LABELS,
  BOT_ID,
  BOT_DIFFICULTIES,
  DEFAULT_BOT_DIFFICULTY,
} from "./game/yahtzee.js";
import { chooseBotAction } from "./game/yahtzee-bot.js";
import {
  Connect4Store,
  C4_BOT_ID,
  C4_DIFFICULTIES,
  C4_DEFAULT_BOT_DIFFICULTY,
} from "./game/connect4.js";
import { chooseBotMove } from "./game/connect4-bot.js";
import { KataStore } from "./game/kata.js";
import {
  BarrierStore,
  BR_BOT_ID,
  BR_DIFFICULTIES,
  BR_DEFAULT_BOT_DIFFICULTY,
  BR_MODES,
  BR_DEFAULT_MODE,
} from "./game/barrier.js";
import { chooseBotAction as chooseBarrierBotAction } from "./game/barrier-bot.js";
import {
  BdStore,
  BD_BOT_ID,
  BD_DIFFICULTIES,
  BD_DEFAULT_BOT_DIFFICULTY,
  BD_MODES,
  BD_DEFAULT_MODE,
} from "./game/boxdot.js";
import { chooseBotAction as chooseBdBotAction } from "./game/boxdot-bot.js";
import { openDb } from "./db.js";
import { ReversiStore } from "./game/reversi.js";
import { WordchainStore } from "./game/wordchain.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const CLIENT_DIST = path.resolve(__dirname, "../../client/dist");
const DATA_DB = process.env.SET_DB || path.resolve(__dirname, "../data/set.db");
const rawBotDelay = Number(process.env.YZ_BOT_DELAY_MS);
const YZ_BOT_DELAY_MS = Number.isFinite(rawBotDelay) ? Math.min(5000, Math.max(0, rawBotDelay)) : 500;
const rawC4Delay = Number(process.env.C4_BOT_DELAY_MS);
const C4_BOT_DELAY_MS = Number.isFinite(rawC4Delay) ? Math.min(5000, Math.max(0, rawC4Delay)) : 600;
const rawBrDelay = Number(process.env.BR_BOT_DELAY_MS);
const BR_BOT_DELAY_MS = Number.isFinite(rawBrDelay) ? Math.min(5000, Math.max(0, rawBrDelay)) : 600;
const rawBdDelay = Number(process.env.BD_BOT_DELAY_MS);
const BD_BOT_DELAY_MS = Number.isFinite(rawBdDelay) ? Math.min(5000, Math.max(0, rawBdDelay)) : 600;

const app = express();
app.use(express.json());
// Discord Activity proxy may prefix requests with /.proxy
app.use((req, _res, next) => {
  if (req.url.startsWith("/.proxy/")) req.url = req.url.slice("/.proxy".length) || "/";
  next();
});

const db = openDb(DATA_DB);
// Solo room ids are registered explicitly; guessing from the id would misread any
// room key that happens to contain "-solo-" (e.g. a ?room= test name).
const soloRoomIds = new Set();
const rooms = new RoomStore({
  load: (roomId) => db.top(roomId, 50),
  loadState: (roomId) => db.loadRoomState(roomId),
  isSolo: (roomId) => soloRoomIds.has(roomId),
});
const yahtzeeRooms = new YahtzeeStore({ max: 100 });
const yzBotTimers = new Map();
const c4Rooms = new Connect4Store({ max: 100 });
const c4BotTimers = new Map();
const kataRooms = new KataStore({ max: 100 });
const kataTimers = new Map();
const barrierRooms = new BarrierStore({ max: 100 });
const barrierBotTimers = new Map();
const bdRooms = new BdStore({ max: 100 });
const bdBotTimers = new Map();
const reversiRooms = new ReversiStore({ max: 100 });
const wordchainRooms = new WordchainStore({ max: 100 });

function persistRoom(room) {
  if (room.phase === "playing") db.saveRoomState(room.id, room.persistable());
  else db.clearRoomState(room.id);
}

// Each Activity launch creates a new solo room; drop ones nobody touched for a week.
const ROOM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
function pruneStaleRooms() {
  try {
    db.pruneRooms(ROOM_TTL_MS);
  } catch (err) {
    console.error("room prune failed:", err.message);
  }
}
pruneStaleRooms();
setInterval(pruneStaleRooms, 24 * 60 * 60 * 1000).unref();

app.get("/api/health", (_req, res) => res.json({ ok: true }));

// Client ID is public (it is in every Discord URL); serving it avoids baking it into the bundle.
app.get("/api/config", (_req, res) => res.json({ clientId: process.env.DISCORD_CLIENT_ID || "" }));

app.post("/api/token", async (req, res) => {
  try {
    const code = req.body?.code;
    if (!code) return res.status(400).json({ error: "missing code" });
    if (!process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_CLIENT_SECRET) {
      return res.status(500).json({ error: "server missing DISCORD_CLIENT_ID/SECRET" });
    }
    const token = await exchangeCode(String(code));
    res.json({ access_token: token.access_token });
  } catch (err) {
    console.error("token error:", err.message);
    res.status(500).json({ error: "token exchange failed" });
  }
});

app.get("/api/leaderboard", (req, res) => {
  const room = String(req.query.room || "local");
  res.json({ room, scores: db.top(room, 20) });
});

app.get("/api/leaderboard/all", (req, res) => {
  const mode = requestedMode(req.query.mode, "medium");
  res.json({ mode, scores: db.topAll(mode, 20) });
});

app.get("/terms-of-service", (_req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Terms of Service - RVP Board</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 16px; line-height: 1.6; color: #1d2430; background: #fdf6e9; }
    h1 { font-size: 24px; margin-bottom: 8px; }
    h2 { font-size: 18px; margin: 24px 0 8px; color: #1e6b5a; }
    p { margin: 0 0 12px; }
    ul { margin: 8px 0 16px 20px; padding: 0; }
    li { margin: 4px 0; }
    .meta { font-size: 13px; color: #6a6870; border-top: 1px solid #e7dfcf; padding-top: 12px; margin-top: 24px; }
    a { color: #1e6b5a; text-decoration: underline; }
  </style>
</head>
<body>
  <h1>Terms of Service</h1>
  <p><strong>RVP Board</strong> is a Discord Activity offering server-authoritative multiplayer games: SET, Yahtzee, Connect Four, Secret Word, Barrier, and Box &amp; Dot.</p>
  <p><strong>Effective date:</strong> December 27, 2026</p>

  <h2>1. Acceptance of Terms</h2>
  <p>By opening or using this application, you agree to these terms of service. If you do not agree, do not use this application.</p>

  <h2>2. Service Description</h2>
  <p>This application is a collection of games built as a Discord Activity. In SET, players join a shared room, pick 3 cards that form a SET, and race to reach the target score first. In Yahtzee, 2 or more players take turns rolling 5 dice up to 3 times, holding dice, and filling 13 scoring categories; the highest total wins. In Connect Four, two players (or one player against a bot) take turns dropping discs on a 7×6 board to line up four in a row; a disconnected player is considered to have lost. In Secret Word, players guess an Indonesian secret word from clues and letter patterns across 5 timed rounds; a correct answer is worth +10 points and at most 3 wrong guesses are allowed per round. In Barrier, two players (or one player against a bot when alone) take turns moving a pawn or placing barriers on a 7×7 board (Quick mode, 6 barriers) or 9×9 (Classic mode, 10 barriers) until a pawn reaches the opponent's side; a disconnected player is considered to have lost. In Box &amp; Dot (classic Dots and Boxes), 2–4 players (or one player against a bot in 2-player modes) take turns drawing lines between adjacent dots; closing a 1×1 box scores a point and grants another turn, and the player with the most boxes when the board is full wins. All games are validated by the server (server-authoritative).</p>

  <h2>3. User Eligibility</h2>
  <p>You must have an active Discord account and be at least 13 years old (or the minimum age required by Discord in your region).</p>

  <h2>4. User Responsibilities</h2>
  <ul>
    <li>Do not use bots, scripts, or automated tools to play the games.</li>
    <li>Do not exploit vulnerabilities or attempt to deceive the server validation system.</li>
    <li>Respect other players; do not spam or disrupt others.</li>
  </ul>

  <h2>5. Intellectual Property</h2>
  <p>All assets, code, and content of this application belong to the application owner (RVP). SET and Yahtzee are trademarks associated with their respective games. Connect Four, Secret Word, and Barrier are original RVP games. Box &amp; Dot is a digital adaptation of the classic board game Dots and Boxes.</p>

  <h2>6. Disclaimer of Warranties</h2>
  <p>The application is provided "as is" without warranties of any kind. We do not guarantee the availability, performance, or continuity of the application at any time.</p>

  <h2>7. Limitation of Liability</h2>
  <p>The application owner is not liable for any damages arising from the use of or inability to use this application.</p>

  <h2>8. Termination of Access</h2>
  <p>We may suspend or restrict your access to this application at any time without prior notice, including for violations of these terms.</p>

  <h2>9. Changes to Terms</h2>
  <p>We may update these terms at any time. Changes take effect immediately once published at this URL.</p>

  <h2>10. Contact</h2>
  <p>If you have questions about these terms, contact us via the admin email at the domain <strong>rvp.my.id</strong>.</p>

  <div class="meta">RVP Board · https://set.rvp.my.id</div>
</body>
</html>`);
});

app.get("/privacy-policy", (_req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Privacy Policy - RVP Board</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 16px; line-height: 1.6; color: #1d2430; background: #fdf6e9; }
    h1 { font-size: 24px; margin-bottom: 8px; }
    h2 { font-size: 18px; margin: 24px 0 8px; color: #1e6b5a; }
    p { margin: 0 0 12px; }
    ul { margin: 8px 0 16px 20px; padding: 0; }
    li { margin: 4px 0; }
    .meta { font-size: 13px; color: #6a6870; border-top: 1px solid #e7dfcf; padding-top: 12px; margin-top: 24px; }
    a { color: #1e6b5a; text-decoration: underline; }
  </style>
</head>
<body>
  <h1>Privacy Policy</h1>
  <p><strong>RVP Board</strong> respects your privacy. This policy explains what information we collect and how we use it.</p>
  <p><strong>Effective date:</strong> December 27, 2026</p>

  <h2>1. Information We Collect</h2>
  <p>When you use this application through Discord, we receive the following data from the Discord SDK:</p>
  <ul>
    <li>Discord ID and username (username / global name)</li>
    <li>Your Discord avatar</li>
    <li>Discord Activity instanceId (to group players in the same room)</li>
  </ul>
  <p>During gameplay, we record:</p>
  <ul>
    <li>SET scores, streaks, and best times per room</li>
    <li>Daily hint usage (the last date a hint was used)</li>
    <li>Yahtzee, Connect Four, Secret Word, Barrier, and Box &amp; Dot scores and round history are only stored temporarily in server memory while the room is active and are not written to the database</li>
  </ul>

  <h2>2. Information We Do NOT Collect</h2>
  <ul>
    <li>Your email address</li>
    <li>Your Discord password</li>
    <li>The contents of private messages or Discord chats</li>
    <li>Physical location, phone number, or other identity data</li>
  </ul>

  <h2>3. How We Use Information</h2>
  <ul>
    <li>To show the leaderboard and your scores in the game interface.</li>
    <li>To limit hints to once per day per user.</li>
    <li>To preserve your SET scores after a server restart (stored in a local SQLite database).</li>
  </ul>

  <h2>4. Data Storage</h2>
  <p>Data is stored in a local SQLite database on the developer's computer (host PC), not on an external public server. Data is not shared with third parties, except Discord as the Activity platform.</p>

  <h2>5. Data Reuse</h2>
  <p>Your data is only used within the context of this application and is not used for advertising, marketing, or profiling outside the application.</p>

  <h2>6. Your Rights</h2>
  <p>You can:</p>
  <ul>
    <li>Request a copy of the data associated with your Discord ID.</li>
    <li>Request deletion of your score data and hint usage.</li>
    <li>Stop using the application at any time.</li>
  </ul>
  <p>Contact us to make those requests.</p>

  <h2>7. Third Parties</h2>
  <p>This application runs as a Discord Activity. Discord may have its own separate privacy policy. Please read Discord's Privacy Policy on the official Discord website.</p>

  <h2>8. Changes to This Policy</h2>
  <p>We may update this policy at any time. Changes take effect immediately once published at this URL.</p>

  <h2>9. Contact</h2>
  <p>If you have questions or privacy requests, contact us via the admin email at the domain <strong>rvp.my.id</strong>.</p>

  <div class="meta">RVP Board · https://set.rvp.my.id</div>
</body>
</html>`);
});

// Serve built client in production.
app.use(express.static(CLIENT_DIST));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api") || req.path.startsWith("/ws")) return next();
  res.sendFile(path.join(CLIENT_DIST, "index.html"), (err) => {
    if (err) res.status(404).send("client not built; run npm run build or use npm run dev");
  });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

function cleanRoomKey(value) {
  return String(value || "local").replace(/[^\w-]/g, "").slice(0, 128) || "local";
}

function soloRoomKey(sharedRoomId, userId) {
  return cleanRoomKey(`${sharedRoomId}-solo-${userId}`);
}

function startGame(room, mode = room.mode) {
  if (room.phase !== "lobby") return false;
  db.resetRoom(room.id);
  room.start(mode);
  persistRoom(room);
  return true;
}

const allowedModes = ["easy", "medium", "hard"];

function requestedMode(value, fallback) {
  return allowedModes.includes(value) ? value : fallback;
}

function safeSend(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

const RATE_MS = {
  claim: 250, hint: 750, start: 750, again: 750, reshuffle: 250, leave: 750, react: 300,
  yz_start: 750, yz_again: 750, yz_roll: 120, yz_hold: 80, yz_score: 250,
  yz_add_bot: 300, yz_remove_bot: 300,
  c4_start: 500, c4_again: 500, c4_lobby: 500, c4_drop: 150,
  c4_add_bot: 300, c4_remove_bot: 300,
  kata_start: 500, kata_again: 500, kata_guess: 150,
  br_start: 500, br_again: 500, br_lobby: 500, br_mode: 200,
  br_move: 120, br_wall: 120, br_add_bot: 300, br_remove_bot: 300,
  bd_start: 500, bd_again: 500, bd_lobby: 500, bd_mode: 200,
  bd_edge: 100, bd_add_bot: 300, bd_remove_bot: 300,
  rv_start: 500, rv_again: 500, rv_lobby: 500, rv_place: 100,
  wc_start: 500, wc_again: 500, wc_lobby: 500, wc_word: 150,
};
const REACTIONS = new Set(["🔥", "👏", "😄", "🤯", "🧠", "💀"]);
function allowRate(ws, type) {
  const ms = RATE_MS[type];
  if (!ms) return true;
  const now = Date.now();
  ws.rate ??= Object.create(null);
  const next = ws.rate[type] || 0;
  if (now < next) return false;
  ws.rate[type] = now + ms;
  return true;
}

function clientGame(client) {
  if (["yahtzee", "connect4", "kata", "barrier", "boxdot", "reversi", "wordchain"].includes(client.game)) return client.game;
  return "set";
}

function clientId(client) {
  return String(client.user?.id || "").slice(0, 64);
}

function hostId(roomId, game = "set") {
  for (const client of wss.clients) {
    if (client.readyState !== client.OPEN || client.roomId !== roomId || clientGame(client) !== game) continue;
    const id = clientId(client);
    if (id) return id;
  }
  return null;
}

function isHost(ws) {
  const id = clientId(ws);
  return !!id && hostId(ws.roomId, clientGame(ws)) === id;
}

function broadcast(roomId, msg, skip = null, game = "set") {
  const text = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client === skip || client.readyState !== client.OPEN || client.roomId !== roomId || clientGame(client) !== game) continue;
    client.send(text);
  }
}

function connectedPlayers(roomId, game = "set", exclude = null) {
  const players = new Map();
  for (const client of wss.clients) {
    if (client === exclude || client.readyState !== client.OPEN || client.roomId !== roomId || clientGame(client) !== game) continue;
    const id = clientId(client);
    if (!id) continue;
    players.set(id, { id, name: String(client.user?.name || "Player").slice(0, 32) });
  }
  return [...players.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function orderedPlayers(roomId, game) {
  const host = hostId(roomId, game);
  return connectedPlayers(roomId, game).sort((a, b) =>
    (a.id === host ? -1 : 0) - (b.id === host ? -1 : 0) || a.name.localeCompare(b.name));
}

function yahtzeeUsers(roomId) {
  const connected = connectedPlayers(roomId, "yahtzee");
  const host = hostId(roomId, "yahtzee");
  return connected.sort((a, b) => (a.id === host ? -1 : 0) - (b.id === host ? -1 : 0) || a.name.localeCompare(b.name));
}

function yahtzeeRoundUsers(room) {
  return [...yahtzeeUsers(room.id), ...room.botPlayers()];
}

function yahtzeePresent(room) {
  return [...connectedPlayers(room.id, "yahtzee"), ...room.botPlayers()];
}

function yahtzeeScoreNotice(room, res) {
  let notice = `${res.player.name} — ${CATEGORY_LABELS[res.category] || res.category}: ${res.scored} poin.`;
  if (res.finished && room.winner) {
    notice = room.winner.tied
      ? `Seri! ${room.winners.map((p) => p.name).join(", ")} — ${room.winner.total} poin.`
      : `${room.winner.name} menang Yahtzee dengan ${room.winner.total} poin!`;
  }
  return notice;
}

function sendYahtzeeState(ws, room, extra = {}) {
  safeSend(ws, {
    ...room.snapshot(),
    connected: yahtzeePresent(room),
    hostId: hostId(room.id, "yahtzee"),
    ...extra,
  });
}

function yahtzeeBroadcast(room, extra = {}, skip = null) {
  const base = {
    ...room.snapshot(),
    connected: yahtzeePresent(room),
    hostId: hostId(room.id, "yahtzee"),
    ...extra,
  };
  const text = JSON.stringify(base);
  for (const client of wss.clients) {
    if (client === skip || client.readyState !== client.OPEN || client.roomId !== room.id || clientGame(client) !== "yahtzee") continue;
    client.send(text);
  }
}

function clearYzBotTimer(roomId) {
  const timer = yzBotTimers.get(roomId);
  if (timer) {
    clearTimeout(timer);
    yzBotTimers.delete(roomId);
  }
}

function scheduleYzBotStep(roomId, delay = YZ_BOT_DELAY_MS) {
  clearYzBotTimer(roomId);
  const timer = setTimeout(() => {
    yzBotTimers.delete(roomId);
    runYzBotStep(roomId);
  }, delay);
  yzBotTimers.set(roomId, timer);
}

function syncYzBotTimer(room) {
  if (!room) return;
  const current = room.currentPlayer();
  const hasHumans = connectedPlayers(room.id, "yahtzee").length > 0;
  if (room.phase !== "playing" || !current?.isBot || !hasHumans) {
    clearYzBotTimer(room.id);
    return;
  }
  if (yzBotTimers.has(room.id)) return;
  scheduleYzBotStep(room.id);
}

function runYzBotStep(roomId) {
  const room = yahtzeeRooms.peek(roomId);
  if (!room || room.phase !== "playing") return;
  const bot = room.currentPlayer();
  if (!bot || !bot.isBot) return;
  if (connectedPlayers(room.id, "yahtzee").length === 0) return;

  const action = chooseBotAction(bot.difficulty, room.dice, room.rollsLeft, bot);
  if (action.type === "score") {
    const res = room.score(bot.id, action.category);
    if (!res.ok) {
      yahtzeeBroadcast(room);
      return;
    }
    yahtzeeBroadcast(room, { notice: yahtzeeScoreNotice(room, res) });
  } else {
    if (action.holds.length) {
      const holdRes = room.setHolds(bot.id, action.holds);
      if (!holdRes.ok) {
        yahtzeeBroadcast(room);
        return;
      }
    }
    const rollRes = room.roll(bot.id);
    if (!rollRes.ok) {
      yahtzeeBroadcast(room);
      return;
    }
    yahtzeeBroadcast(room);
  }
  syncYzBotTimer(room);
}

function connect4Users(roomId) {
  const connected = connectedPlayers(roomId, "connect4");
  const host = hostId(roomId, "connect4");
  return connected.sort((a, b) => (a.id === host ? -1 : 0) - (b.id === host ? -1 : 0) || a.name.localeCompare(b.name));
}

function connect4RoundUsers(room) {
  const [host, ...rest] = connect4Users(room.id);
  if (!host) return [...room.botPlayers(), ...rest];
  return [host, ...room.botPlayers(), ...rest];
}

function connect4Present(room) {
  return [...connectedPlayers(room.id, "connect4"), ...room.botPlayers()];
}

function sendConnect4State(ws, room, extra = {}) {
  safeSend(ws, {
    ...room.snapshot(),
    connected: connect4Present(room),
    hostId: hostId(room.id, "connect4"),
    ...extra,
  });
}

function connect4Broadcast(room, extra = {}, skip = null) {
  const text = JSON.stringify({
    ...room.snapshot(),
    connected: connect4Present(room),
    hostId: hostId(room.id, "connect4"),
    ...extra,
  });
  for (const client of wss.clients) {
    if (client === skip || client.readyState !== client.OPEN || client.roomId !== room.id || clientGame(client) !== "connect4") continue;
    client.send(text);
  }
}

function c4Error(ws, message) {
  safeSend(ws, { type: "c4_error", message });
}

function c4ResultNotice(room) {
  if (room.draw) return "Papan penuh — seri!";
  if (!room.winner) return "";
  return room.winner.reason === "forfeit"
    ? `${room.winner.name} menang karena lawan terputus.`
    : `${room.winner.name} menang dengan empat sejajar!`;
}

function clearC4BotTimer(roomId) {
  const timer = c4BotTimers.get(roomId);
  if (timer) {
    clearTimeout(timer);
    c4BotTimers.delete(roomId);
  }
}

function scheduleC4BotStep(roomId, delay = C4_BOT_DELAY_MS) {
  clearC4BotTimer(roomId);
  const timer = setTimeout(() => {
    c4BotTimers.delete(roomId);
    runC4BotStep(roomId);
  }, delay);
  c4BotTimers.set(roomId, timer);
}

function syncC4BotTimer(room) {
  if (!room) return;
  const current = room.currentPlayer();
  const hasHumans = connectedPlayers(room.id, "connect4").length > 0;
  if (room.phase !== "playing" || !current?.isBot || !hasHumans) {
    clearC4BotTimer(room.id);
    return;
  }
  if (c4BotTimers.has(room.id)) return;
  scheduleC4BotStep(room.id);
}

function runC4BotStep(roomId) {
  const room = c4Rooms.peek(roomId);
  if (!room || room.phase !== "playing") return;
  const bot = room.currentPlayer();
  if (!bot || !bot.isBot) return;
  if (connectedPlayers(room.id, "connect4").length === 0) return;

  const column = chooseBotMove(bot.difficulty, room.board, bot.disc);
  if (column == null) {
    connect4Broadcast(room);
    return;
  }
  const res = room.drop(bot.id, column);
  if (!res.ok) {
    connect4Broadcast(room);
    return;
  }
  const notice = res.finished
    ? c4ResultNotice(room)
    : `${bot.name} menjatuhkan keping di kolom ${column + 1}.`;
  connect4Broadcast(room, { notice });
  syncC4BotTimer(room);
}

function handleConnect4Message(ws, msg) {
  const room = c4Rooms.peek(ws.roomId);
  if (!room) return;

  if (msg.type === "c4_add_bot") {
    if (room.phase !== "lobby") return c4Error(ws, "Bot hanya bisa diatur di lobby.");
    if (!isHost(ws)) return c4Error(ws, "Hanya host yang bisa mengatur bot.");
    if (!allowRate(ws, "c4_add_bot")) return c4Error(ws, "Terlalu cepat. Coba lagi.");
    const difficulty = String(msg.difficulty || C4_DEFAULT_BOT_DIFFICULTY);
    if (!C4_DIFFICULTIES.includes(difficulty)) return c4Error(ws, "Kesulitan bot tidak dikenal.");
    const res = room.setBot(difficulty);
    if (!res.ok) return c4Error(ws, res.reason);
    connect4Broadcast(room, { notice: `${res.bot.name} siap sebagai lawan bot.` });
    return;
  }

  if (msg.type === "c4_remove_bot") {
    if (room.phase !== "lobby") return c4Error(ws, "Bot hanya bisa dihapus di lobby.");
    if (!isHost(ws)) return c4Error(ws, "Hanya host yang bisa menghapus bot.");
    if (!allowRate(ws, "c4_remove_bot")) return c4Error(ws, "Terlalu cepat. Coba lagi.");
    const res = room.removeBot();
    if (!res.ok) return c4Error(ws, res.reason);
    connect4Broadcast(room, { notice: "Bot dihapus dari room." });
    return;
  }

  if (msg.type === "c4_start") {
    if (room.phase !== "lobby") return c4Error(ws, "Game sudah berjalan.");
    if (!isHost(ws)) return c4Error(ws, "Hanya host yang bisa memulai.");
    if (!allowRate(ws, "c4_start")) return c4Error(ws, "Terlalu cepat. Coba lagi.");
    const res = room.startGame(connect4RoundUsers(room));
    if (!res.ok) return c4Error(ws, res.reason);
    const first = room.currentPlayer();
    connect4Broadcast(room, { notice: `Empat Sejajar dimulai! ${first?.name || "Pemain"} jalan pertama.` });
    syncC4BotTimer(room);
    return;
  }

  if (msg.type === "c4_drop") {
    if (!allowRate(ws, "c4_drop")) return c4Error(ws, "Terlalu cepat. Coba lagi.");
    const res = room.drop(ws.user.id, msg.column);
    if (!res.ok) return c4Error(ws, res.reason);
    const mover = room.players.get(ws.user.id);
    const notice = res.finished
      ? c4ResultNotice(room)
      : `${mover?.name || "Pemain"} menjatuhkan keping di kolom ${res.column + 1}.`;
    connect4Broadcast(room, { notice });
    syncC4BotTimer(room);
    return;
  }

  if (msg.type === "c4_again") {
    if (room.phase !== "finished") return c4Error(ws, "Game belum selesai.");
    if (!isHost(ws)) return c4Error(ws, "Hanya host yang bisa memulai ronde baru.");
    if (!allowRate(ws, "c4_again")) return c4Error(ws, "Terlalu cepat. Coba lagi.");
    const res = room.again(connect4RoundUsers(room));
    if (!res.ok) return c4Error(ws, res.reason);
    const first = room.currentPlayer();
    connect4Broadcast(room, { notice: `Ronde baru dimulai! ${first?.name || "Pemain"} jalan pertama.` });
    syncC4BotTimer(room);
    return;
  }

  if (msg.type === "c4_lobby") {
    if (room.phase === "lobby") return;
    if (!isHost(ws)) return c4Error(ws, "Hanya host yang bisa kembali ke lobby.");
    if (!allowRate(ws, "c4_lobby")) return c4Error(ws, "Terlalu cepat. Coba lagi.");
    room.toLobby();
    connect4Broadcast(room, { notice: "Kembali ke lobby Empat Sejajar." });
    syncC4BotTimer(room);
  }
}

function barrierUsers(roomId) {
  const connected = connectedPlayers(roomId, "barrier");
  const host = hostId(roomId, "barrier");
  return connected.sort((a, b) => (a.id === host ? -1 : 0) - (b.id === host ? -1 : 0) || a.name.localeCompare(b.name));
}

function barrierRoundUsers(room) {
  const [host, ...rest] = barrierUsers(room.id);
  if (!host) return [...room.botPlayers(), ...rest];
  return [host, ...room.botPlayers(), ...rest];
}

function barrierPresent(room) {
  return [...connectedPlayers(room.id, "barrier"), ...room.botPlayers()];
}

function sendBarrierState(ws, room, extra = {}) {
  safeSend(ws, {
    ...room.snapshot(),
    connected: barrierPresent(room),
    hostId: hostId(room.id, "barrier"),
    ...extra,
  });
}

function barrierBroadcast(room, extra = {}, skip = null) {
  const text = JSON.stringify({
    ...room.snapshot(),
    connected: barrierPresent(room),
    hostId: hostId(room.id, "barrier"),
    ...extra,
  });
  for (const client of wss.clients) {
    if (client === skip || client.readyState !== client.OPEN || client.roomId !== room.id || clientGame(client) !== "barrier") continue;
    client.send(text);
  }
}

function brError(ws, message) {
  safeSend(ws, { type: "br_error", message });
}

function brResultNotice(room) {
  if (!room.winner) return "";
  return room.winner.reason === "forfeit"
    ? `${room.winner.name} menang karena lawan terputus.`
    : `${room.winner.name} mencapai sisi lawan dan menang!`;
}

function clearBrBotTimer(roomId) {
  const timer = barrierBotTimers.get(roomId);
  if (timer) {
    clearTimeout(timer);
    barrierBotTimers.delete(roomId);
  }
}

function scheduleBrBotStep(roomId, delay = BR_BOT_DELAY_MS) {
  clearBrBotTimer(roomId);
  const timer = setTimeout(() => {
    barrierBotTimers.delete(roomId);
    runBrBotStep(roomId);
  }, delay);
  barrierBotTimers.set(roomId, timer);
}

function syncBrBotTimer(room) {
  if (!room) return;
  const current = room.currentPlayer();
  const hasHumans = connectedPlayers(room.id, "barrier").length > 0;
  if (room.phase !== "playing" || !current?.isBot || !hasHumans) {
    clearBrBotTimer(room.id);
    return;
  }
  if (barrierBotTimers.has(room.id)) return;
  scheduleBrBotStep(room.id);
}

function runBrBotStep(roomId) {
  const room = barrierRooms.peek(roomId);
  if (!room || room.phase !== "playing") return;
  const bot = room.currentPlayer();
  if (!bot || !bot.isBot) return;
  if (connectedPlayers(room.id, "barrier").length === 0) return;

  const state = {
    size: room.size,
    seats: room.seats,
    positions: room.positions,
    walls: room.walls,
    wallsLeft: room.wallsLeft,
  };
  const action = chooseBarrierBotAction(bot.difficulty, state, bot.id);
  if (!action) {
    barrierBroadcast(room);
    return;
  }
  const res = action.type === "wall"
    ? room.placeWall(bot.id, action.orient, action.r, action.c)
    : room.move(bot.id, action.to);
  if (!res.ok) {
    barrierBroadcast(room);
    return;
  }
  const notice = res.finished
    ? brResultNotice(room)
    : action.type === "wall"
      ? `${bot.name} memasang penghalang.`
      : `${bot.name} melangkah.`;
  barrierBroadcast(room, { notice });
  syncBrBotTimer(room);
}

function handleBarrierMessage(ws, msg) {
  const room = barrierRooms.peek(ws.roomId);
  if (!room) return;

  if (msg.type === "br_mode") {
    if (room.phase !== "lobby") return brError(ws, "Mode hanya bisa diganti di lobby.");
    if (!isHost(ws)) return brError(ws, "Hanya host yang bisa memilih mode.");
    if (!allowRate(ws, "br_mode")) return brError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.setMode(String(msg.mode || ""));
    if (!res.ok) return brError(ws, res.reason);
    barrierBroadcast(room, { notice: `Mode ${BR_MODES[room.mode].label}: papan ${room.size}×${room.size}, ${BR_MODES[room.mode].walls} penghalang per pemain.` });
    return;
  }

  if (msg.type === "br_add_bot") {
    if (room.phase !== "lobby") return brError(ws, "Bot hanya bisa diatur di lobby.");
    if (!isHost(ws)) return brError(ws, "Hanya host yang bisa mengatur bot.");
    if (!allowRate(ws, "br_add_bot")) return brError(ws, "Terlalu cepat. Coba lagi.");
    if (connectedPlayers(room.id, "barrier").length > 1) return brError(ws, "Bot hanya bisa dipakai saat kamu sendirian di room.");
    const difficulty = String(msg.difficulty || BR_DEFAULT_BOT_DIFFICULTY);
    if (!BR_DIFFICULTIES.includes(difficulty)) return brError(ws, "Kesulitan bot tidak dikenal.");
    const res = room.setBot(difficulty);
    if (!res.ok) return brError(ws, res.reason);
    barrierBroadcast(room, { notice: `${res.bot.name} siap sebagai lawan bot.` });
    return;
  }

  if (msg.type === "br_remove_bot") {
    if (room.phase !== "lobby") return brError(ws, "Bot hanya bisa dihapus di lobby.");
    if (!isHost(ws)) return brError(ws, "Hanya host yang bisa menghapus bot.");
    if (!allowRate(ws, "br_remove_bot")) return brError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.removeBot();
    if (!res.ok) return brError(ws, res.reason);
    barrierBroadcast(room, { notice: "Bot dihapus dari room." });
    return;
  }

  if (msg.type === "br_start") {
    if (room.phase !== "lobby") return brError(ws, "Game sudah berjalan.");
    if (!isHost(ws)) return brError(ws, "Hanya host yang bisa memulai.");
    if (!allowRate(ws, "br_start")) return brError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.startGame(barrierRoundUsers(room));
    if (!res.ok) return brError(ws, res.reason);
    const first = room.currentPlayer();
    barrierBroadcast(room, { notice: `Barrier dimulai! ${first?.name || "Pemain"} jalan pertama (${room.mode === "cepat" ? "Cepat" : "Klasik"}).` });
    syncBrBotTimer(room);
    return;
  }

  if (msg.type === "br_move") {
    if (!allowRate(ws, "br_move")) return brError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.move(ws.user.id, msg.to);
    if (!res.ok) return brError(ws, res.reason);
    const mover = room.players.get(ws.user.id);
    barrierBroadcast(room, { notice: res.finished ? brResultNotice(room) : `${mover?.name || "Pemain"} melangkah.` });
    syncBrBotTimer(room);
    return;
  }

  if (msg.type === "br_wall") {
    if (!allowRate(ws, "br_wall")) return brError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.placeWall(ws.user.id, String(msg.orient || ""), msg.r, msg.c);
    if (!res.ok) return brError(ws, res.reason);
    const mover = room.players.get(ws.user.id);
    barrierBroadcast(room, {
      notice: `${mover?.name || "Pemain"} memasang penghalang (sisa ${room.wallsLeft[ws.user.id]}).`,
    });
    syncBrBotTimer(room);
    return;
  }

  if (msg.type === "br_again") {
    if (room.phase !== "finished") return brError(ws, "Game belum selesai.");
    if (!isHost(ws)) return brError(ws, "Hanya host yang bisa memulai ronde baru.");
    if (!allowRate(ws, "br_again")) return brError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.again(barrierRoundUsers(room));
    if (!res.ok) return brError(ws, res.reason);
    const first = room.currentPlayer();
    barrierBroadcast(room, { notice: `Ronde baru dimulai! ${first?.name || "Pemain"} jalan pertama.` });
    syncBrBotTimer(room);
    return;
  }

  if (msg.type === "br_lobby") {
    if (room.phase === "lobby") return;
    if (!isHost(ws)) return brError(ws, "Hanya host yang bisa kembali ke lobby.");
    if (!allowRate(ws, "br_lobby")) return brError(ws, "Terlalu cepat. Coba lagi.");
    room.toLobby();
    barrierBroadcast(room, { notice: "Kembali ke lobby Barrier." });
    syncBrBotTimer(room);
  }
}

function bdUsers(roomId) {
  const connected = connectedPlayers(roomId, "boxdot");
  const host = hostId(roomId, "boxdot");
  return connected.sort((a, b) => (a.id === host ? -1 : 0) - (b.id === host ? -1 : 0) || a.name.localeCompare(b.name));
}

function bdRoundUsers(room) {
  const [host, ...rest] = bdUsers(room.id);
  if (!host) return [...room.botPlayers(), ...rest];
  return [host, ...room.botPlayers(), ...rest];
}

function bdPresent(room) {
  return [...connectedPlayers(room.id, "boxdot"), ...room.botPlayers()];
}

function sendBdState(ws, room, extra = {}) {
  safeSend(ws, {
    ...room.snapshot(),
    connected: bdPresent(room),
    hostId: hostId(room.id, "boxdot"),
    ...extra,
  });
}

function bdBroadcast(room, extra = {}, skip = null) {
  const text = JSON.stringify({
    ...room.snapshot(),
    connected: bdPresent(room),
    hostId: hostId(room.id, "boxdot"),
    ...extra,
  });
  for (const client of wss.clients) {
    if (client === skip || client.readyState !== client.OPEN || client.roomId !== room.id || clientGame(client) !== "boxdot") continue;
    client.send(text);
  }
}

function bdError(ws, message) {
  safeSend(ws, { type: "bd_error", message });
}

function bdResultNotice(room) {
  if (room.draw) return "Semua kotak terisi — seri!";
  if (!room.winner) return "";
  return room.winner.reason === "forfeit"
    ? `${room.winner.name} menang karena lawan terputus.`
    : `${room.winner.name} menang dengan ${room.winner.score} kotak!`;
}

function clearBdBotTimer(roomId) {
  const timer = bdBotTimers.get(roomId);
  if (timer) {
    clearTimeout(timer);
    bdBotTimers.delete(roomId);
  }
}

function scheduleBdBotStep(roomId, delay = BD_BOT_DELAY_MS) {
  clearBdBotTimer(roomId);
  const timer = setTimeout(() => {
    bdBotTimers.delete(roomId);
    runBdBotStep(roomId);
  }, delay);
  bdBotTimers.set(roomId, timer);
}

function syncBdBotTimer(room) {
  if (!room) return;
  const current = room.currentPlayer();
  const hasHumans = connectedPlayers(room.id, "boxdot").length > 0;
  if (room.phase !== "playing" || !current?.isBot || !hasHumans) {
    clearBdBotTimer(room.id);
    return;
  }
  if (bdBotTimers.has(room.id)) return;
  scheduleBdBotStep(room.id);
}

function runBdBotStep(roomId) {
  const room = bdRooms.peek(roomId);
  if (!room || room.phase !== "playing") return;
  const bot = room.currentPlayer();
  if (!bot || !bot.isBot) return;
  if (connectedPlayers(room.id, "boxdot").length === 0) return;

  const state = {
    size: room.size,
    seats: room.seats,
    hEdges: room.hEdges,
    vEdges: room.vEdges,
    boxes: room.boxes,
    scores: room.scores,
  };
  const action = chooseBdBotAction(bot.difficulty, state, bot.id);
  if (!action) {
    bdBroadcast(room);
    return;
  }
  const res = room.drawEdge(bot.id, action.orient, action.r, action.c);
  if (!res.ok) {
    bdBroadcast(room);
    return;
  }
  const notice = res.finished
    ? bdResultNotice(room)
    : res.gained > 0
      ? `${bot.name} menutup ${res.gained} kotak dan jalan lagi.`
      : `${bot.name} menarik garis.`;
  bdBroadcast(room, { notice });
  syncBdBotTimer(room);
}

function handleBdMessage(ws, msg) {
  const room = bdRooms.peek(ws.roomId);
  if (!room) return;

  if (msg.type === "bd_mode") {
    if (room.phase !== "lobby") return bdError(ws, "Mode hanya bisa diganti di lobby.");
    if (!isHost(ws)) return bdError(ws, "Hanya host yang bisa memilih mode.");
    if (!allowRate(ws, "bd_mode")) return bdError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.setMode(String(msg.mode || ""));
    if (!res.ok) return bdError(ws, res.reason);
    const cfg = BD_MODES[room.mode];
    bdBroadcast(room, { notice: `Mode ${cfg.label}: ${cfg.boxes}×${cfg.boxes} kotak (${room.size}×${room.size} titik), ${cfg.minPlayers === cfg.maxPlayers ? cfg.minPlayers : `${cfg.minPlayers}-${cfg.maxPlayers}`} pemain.` });
    return;
  }

  if (msg.type === "bd_add_bot") {
    if (room.phase !== "lobby") return bdError(ws, "Bot hanya bisa diatur di lobby.");
    if (!isHost(ws)) return bdError(ws, "Hanya host yang bisa mengatur bot.");
    if (!allowRate(ws, "bd_add_bot")) return bdError(ws, "Terlalu cepat. Coba lagi.");
    if (connectedPlayers(room.id, "boxdot").length > 1) return bdError(ws, "Bot hanya bisa dipakai saat kamu sendirian di room.");
    if (BD_MODES[room.mode].minPlayers > 2) return bdError(ws, "Bot hanya bisa dipakai di mode 2 pemain.");
    const difficulty = String(msg.difficulty || BD_DEFAULT_BOT_DIFFICULTY);
    if (!BD_DIFFICULTIES.includes(difficulty)) return bdError(ws, "Kesulitan bot tidak dikenal.");
    const res = room.setBot(difficulty);
    if (!res.ok) return bdError(ws, res.reason);
    bdBroadcast(room, { notice: `${res.bot.name} siap sebagai lawan bot.` });
    return;
  }

  if (msg.type === "bd_remove_bot") {
    if (room.phase !== "lobby") return bdError(ws, "Bot hanya bisa dihapus di lobby.");
    if (!isHost(ws)) return bdError(ws, "Hanya host yang bisa menghapus bot.");
    if (!allowRate(ws, "bd_remove_bot")) return bdError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.removeBot();
    if (!res.ok) return bdError(ws, res.reason);
    bdBroadcast(room, { notice: "Bot dihapus dari room." });
    return;
  }

  if (msg.type === "bd_start") {
    if (room.phase !== "lobby") return bdError(ws, "Game sudah berjalan.");
    if (!isHost(ws)) return bdError(ws, "Hanya host yang bisa memulai.");
    if (!allowRate(ws, "bd_start")) return bdError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.startGame(bdRoundUsers(room));
    if (!res.ok) return bdError(ws, res.reason);
    const first = room.currentPlayer();
    bdBroadcast(room, { notice: `Box & Dot dimulai! ${first?.name || "Pemain"} jalan pertama (${BD_MODES[room.mode].label} ${BD_MODES[room.mode].boxes}×${BD_MODES[room.mode].boxes} kotak).` });
    syncBdBotTimer(room);
    return;
  }

  if (msg.type === "bd_edge") {
    if (!allowRate(ws, "bd_edge")) return bdError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.drawEdge(ws.user.id, String(msg.orient || ""), msg.r, msg.c);
    if (!res.ok) return bdError(ws, res.reason);
    const mover = room.players.get(ws.user.id);
    const notice = res.finished
      ? bdResultNotice(room)
      : res.gained > 0
        ? `${mover?.name || "Pemain"} menutup ${res.gained} kotak dan jalan lagi.`
        : `${mover?.name || "Pemain"} menarik garis.`;
    bdBroadcast(room, { notice });
    syncBdBotTimer(room);
    return;
  }

  if (msg.type === "bd_again") {
    if (room.phase !== "finished") return bdError(ws, "Game belum selesai.");
    if (!isHost(ws)) return bdError(ws, "Hanya host yang bisa memulai ronde baru.");
    if (!allowRate(ws, "bd_again")) return bdError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.again(bdRoundUsers(room));
    if (!res.ok) return bdError(ws, res.reason);
    const first = room.currentPlayer();
    bdBroadcast(room, { notice: `Ronde baru dimulai! ${first?.name || "Pemain"} jalan pertama.` });
    syncBdBotTimer(room);
    return;
  }

  if (msg.type === "bd_lobby") {
    if (room.phase === "lobby") return;
    if (!isHost(ws)) return bdError(ws, "Hanya host yang bisa kembali ke lobby.");
    if (!allowRate(ws, "bd_lobby")) return bdError(ws, "Terlalu cepat. Coba lagi.");
    room.toLobby();
    bdBroadcast(room, { notice: "Kembali ke lobby Box & Dot." });
    syncBdBotTimer(room);
  }
}

function kataUsers(roomId) {
  const connected = connectedPlayers(roomId, "kata");
  const host = hostId(roomId, "kata");
  return connected.sort((a, b) => (a.id === host ? -1 : 0) - (b.id === host ? -1 : 0) || a.name.localeCompare(b.name));
}

function sendKataState(ws, room, extra = {}) {
  safeSend(ws, {
    ...room.snapshot(),
    connected: connectedPlayers(room.id, "kata"),
    hostId: hostId(room.id, "kata"),
    ...extra,
  });
}

function kataBroadcast(room, extra = {}, skip = null) {
  const text = JSON.stringify({
    ...room.snapshot(),
    connected: connectedPlayers(room.id, "kata"),
    hostId: hostId(room.id, "kata"),
    ...extra,
  });
  for (const client of wss.clients) {
    if (client === skip || client.readyState !== client.OPEN || client.roomId !== room.id || clientGame(client) !== "kata") continue;
    client.send(text);
  }
}

function kataError(ws, message) {
  safeSend(ws, { type: "kata_error", message });
}

function kataRoundNotice(room) {
  return `Ronde ${room.roundIndex + 1}/${room.rounds}: ${room.category} — ${room.clue}`;
}

function kataFinishNotice(room) {
  if (!room.winner) return "Game Kata Rahasia selesai.";
  if (room.winner.tied) {
    return `Seri! ${room.winners.map((p) => p.name).join(", ")} — ${room.winner.score} poin.`;
  }
  return `${room.winner.name} menang Kata Rahasia dengan ${room.winner.score} poin!`;
}

function clearKataTimer(roomId) {
  const timer = kataTimers.get(roomId);
  if (timer) {
    clearTimeout(timer);
    kataTimers.delete(roomId);
  }
}

function syncKataTimer(room) {
  if (!room) return;
  clearKataTimer(room.id);
  if (room.phase !== "playing") return;
  const deadline = room.stage === "guess"
    ? room.roundDeadline
    : room.stage === "reveal" ? room.revealUntil : null;
  if (deadline == null) return;
  const delay = Math.max(0, deadline - Date.now());
  const timer = setTimeout(() => {
    kataTimers.delete(room.id);
    runKataTick(room.id);
  }, delay);
  kataTimers.set(room.id, timer);
}

function runKataTick(roomId) {
  const room = kataRooms.peek(roomId);
  if (!room || room.phase !== "playing") return;
  const before = { stage: room.stage, roundIndex: room.roundIndex };
  const changed = room.advance(Date.now());
  if (changed) {
    let notice = "";
    if (room.phase === "finished") {
      notice = kataFinishNotice(room);
    } else if (room.stage === "reveal") {
      notice = room.roundWinner
        ? `${room.roundWinner.name} benar! Jawabannya ${room.answer}.`
        : `Waktu habis! Jawabannya: ${room.answer}.`;
    } else if (room.stage === "guess" && (before.stage === "reveal" || before.roundIndex !== room.roundIndex)) {
      notice = kataRoundNotice(room);
    }
    kataBroadcast(room, { notice });
  }
  syncKataTimer(room);
}

function handleKataMessage(ws, msg) {
  const room = kataRooms.peek(ws.roomId);
  if (!room) return;

  if (msg.type === "kata_start") {
    if (room.phase !== "lobby") return kataError(ws, "Game sudah berjalan.");
    if (!isHost(ws)) return kataError(ws, "Hanya host yang bisa memulai.");
    if (!allowRate(ws, "kata_start")) return kataError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.startGame(kataUsers(room.id));
    if (!res.ok) return kataError(ws, res.reason);
    kataBroadcast(room, { notice: `Kata Rahasia dimulai! ${kataRoundNotice(room)}` });
    syncKataTimer(room);
    return;
  }

  if (msg.type === "kata_guess") {
    if (!allowRate(ws, "kata_guess")) return kataError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.guess(ws.user.id, msg.guess);
    if (!res.ok) {
      if (res.expired) {
        kataBroadcast(room, { notice: `Waktu habis! Jawabannya: ${room.answer}.` });
        syncKataTimer(room);
      }
      return kataError(ws, res.reason);
    }
    if (res.correct) {
      kataBroadcast(room, { notice: `${ws.user.name} benar! Jawabannya ${room.answer}. +${res.gained} poin.` });
      syncKataTimer(room);
    } else {
      kataBroadcast(room, { notice: `${ws.user.name} menebak salah (${res.remaining} kesempatan tersisa).` });
    }
    return;
  }

  if (msg.type === "kata_again") {
    if (room.phase !== "finished") return kataError(ws, "Game belum selesai.");
    if (!isHost(ws)) return kataError(ws, "Hanya host yang bisa memulai game baru.");
    if (!allowRate(ws, "kata_again")) return kataError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.again(kataUsers(room.id));
    if (!res.ok) return kataError(ws, res.reason);
    kataBroadcast(room, { notice: `Kata Rahasia baru dimulai! ${kataRoundNotice(room)}` });
    syncKataTimer(room);
  }
}

function broadcastPlayers(roomId) {
  const room = rooms.get(String(roomId || "local"));
  if (!room) return;
  broadcast(roomId, {
    type: "players",
    players: room.snapshot().players,
    connected: connectedPlayers(roomId),
    hostId: hostId(roomId),
  });
}

// State goes to everyone, but each client gets its own row: the HUD score must not
// depend on being inside the capped top-10 list.
function broadcastState(room, extra = {}, skip = null) {
  const base = { ...room.snapshot(), connected: connectedPlayers(room.id), hostId: hostId(room.id), ...extra };
  for (const client of wss.clients) {
    if (client === skip || client.readyState !== client.OPEN || client.roomId !== room.id || clientGame(client) !== "set") continue;
    client.send(JSON.stringify({ ...base, you: room.playerRow(client.user.id) }));
  }
}

function sendState(ws, room, extra = {}) {
  safeSend(ws, { ...room.snapshot(), connected: connectedPlayers(room.id), hostId: hostId(room.id), ...extra, you: room.playerRow(ws.user.id) });
}

function yzError(ws, message) {
  safeSend(ws, { type: "yz_error", message });
}

function handleYahtzeeMessage(ws, msg) {
  const room = yahtzeeRooms.peek(ws.roomId);
  if (!room) return;

  if (msg.type === "yz_add_bot") {
    if (room.phase !== "lobby") return yzError(ws, "Bot hanya bisa diatur di lobby.");
    if (!isHost(ws)) return yzError(ws, "Hanya host yang bisa mengatur bot.");
    if (!allowRate(ws, "yz_add_bot")) return yzError(ws, "Terlalu cepat. Coba lagi.");
    const difficulty = String(msg.difficulty || DEFAULT_BOT_DIFFICULTY);
    if (!BOT_DIFFICULTIES.includes(difficulty)) return yzError(ws, "Kesulitan bot tidak dikenal.");
    const res = room.setBot(difficulty);
    if (!res.ok) return yzError(ws, res.reason);
    yahtzeeBroadcast(room, { notice: `${res.bot.name} siap sebagai lawan bot.` });
    syncYzBotTimer(room);
    return;
  }

  if (msg.type === "yz_remove_bot") {
    if (room.phase !== "lobby") return yzError(ws, "Bot hanya bisa dihapus di lobby.");
    if (!isHost(ws)) return yzError(ws, "Hanya host yang bisa menghapus bot.");
    if (!allowRate(ws, "yz_remove_bot")) return yzError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.removeBot();
    if (!res.ok) return yzError(ws, res.reason);
    yahtzeeBroadcast(room, { notice: "Bot dihapus dari room." });
    syncYzBotTimer(room);
    return;
  }

  if (msg.type === "yz_start") {
    if (room.phase !== "lobby") return yzError(ws, "Game sudah berjalan.");
    if (!isHost(ws)) return yzError(ws, "Hanya host yang bisa memulai.");
    if (!allowRate(ws, "yz_start")) return yzError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.startGame(yahtzeeRoundUsers(room));
    if (!res.ok) return yzError(ws, res.reason);
    const first = room.currentPlayer();
    yahtzeeBroadcast(room, { notice: `Yahtzee dimulai! Giliran ${first?.name || "pemain"}.` });
    syncYzBotTimer(room);
    return;
  }

  if (msg.type === "yz_roll") {
    if (!allowRate(ws, "yz_roll")) return yzError(ws, "Terlalu cepat.");
    const res = room.roll(ws.user.id);
    if (!res.ok) return yzError(ws, res.reason);
    yahtzeeBroadcast(room);
    return;
  }

  if (msg.type === "yz_hold") {
    if (!allowRate(ws, "yz_hold")) return;
    const res = room.toggleHold(ws.user.id, msg.index);
    if (!res.ok) return yzError(ws, res.reason);
    yahtzeeBroadcast(room);
    return;
  }

  if (msg.type === "yz_score") {
    if (!allowRate(ws, "yz_score")) return yzError(ws, "Terlalu cepat.");
    const res = room.score(ws.user.id, msg.category);
    if (!res.ok) return yzError(ws, res.reason);
    yahtzeeBroadcast(room, { notice: yahtzeeScoreNotice(room, res) });
    syncYzBotTimer(room);
    return;
  }

  if (msg.type === "yz_again") {
    if (room.phase !== "finished") return yzError(ws, "Game belum selesai.");
    if (!isHost(ws)) return yzError(ws, "Hanya host yang bisa memulai ronde baru.");
    if (!allowRate(ws, "yz_again")) return yzError(ws, "Terlalu cepat. Coba lagi.");
    const res = room.again(yahtzeeRoundUsers(room));
    if (!res.ok) return yzError(ws, res.reason);
    const first = room.currentPlayer();
    yahtzeeBroadcast(room, { notice: `Ronde baru dimulai! Giliran ${first?.name || "pemain"}.` });
    syncYzBotTimer(room);
    return;
  }
}

function handleWordchainMessage(ws, msg) {
  const room = wordchainRooms.peek(ws.roomId);
  if (!room) return;
  const error = (message) => safeSend(ws, { type: "wc_error", message });

  if (msg.type === "wc_start" || msg.type === "wc_again") {
    if (!isHost(ws)) return error("Hanya host yang bisa memulai.");
    if (!allowRate(ws, msg.type)) return error("Terlalu cepat.");
    const users = orderedPlayers(room.id, "wordchain");
    const res = msg.type === "wc_start" ? room.start(users) : room.again(users);
    if (!res.ok) return error(res.reason);
    const first = room.players.get(room.turnId);
    return wordchainBroadcast(room, {
      notice: `Sambung Kata dimulai! ${first?.name || "Pemain"} jalan pertama.`,
    });
  }

  if (msg.type === "wc_word") {
    if (!allowRate(ws, "wc_word")) return error("Terlalu cepat.");
    const res = room.submit(ws.user.id, msg.word);
    if (!res.ok) return error(res.reason);
    const notice = res.snapshot.phase === "finished"
      ? wordchainResultNotice(room)
      : `${ws.user.name} memainkan ${res.word}.`;
    return wordchainBroadcast(room, { notice });
  }

  if (msg.type === "wc_lobby") {
    if (!isHost(ws)) return error("Hanya host yang bisa kembali ke lobby.");
    if (!allowRate(ws, "wc_lobby")) return error("Terlalu cepat.");
    room.toLobby();
    return wordchainBroadcast(room, { notice: "Kembali ke lobby Sambung Kata." });
  }
}

function wordchainResultNotice(room) {
  if (room.winner?.tied) return "Sambung Kata selesai - seri!";
  return `${room.winner?.name || "Pemain"} menang Sambung Kata!`;
}

function wordchainBroadcast(room, extra = {}, skip = null) {
  const msg = {
    ...room.snapshot(),
    connected: connectedPlayers(room.id, "wordchain"),
    hostId: hostId(room.id, "wordchain"),
    ...extra,
  };
  for (const client of wss.clients) {
    if (client !== skip
      && client.readyState === client.OPEN
      && client.roomId === room.id
      && clientGame(client) === "wordchain") safeSend(client, msg);
  }
}

function handleReversiMessage(ws, msg) {
  const room = reversiRooms.peek(ws.roomId);
  if (!room) return;
  const error = (message) => safeSend(ws, { type: "rv_error", message });

  if (msg.type === "rv_start" || msg.type === "rv_again") {
    if (!isHost(ws)) return error("Hanya host yang bisa memulai.");
    if (!allowRate(ws, msg.type)) return error("Terlalu cepat.");
    const users = orderedPlayers(room.id, "reversi");
    const res = msg.type === "rv_start" ? room.start(users) : room.again(users);
    if (!res.ok) return error(res.reason);
    return reversiBroadcast(room, { notice: "Reversi dimulai!" });
  }

  if (msg.type === "rv_place") {
    if (!allowRate(ws, "rv_place")) return error("Terlalu cepat.");
    const res = room.place(ws.user.id, msg.cell);
    if (!res.ok) return error(res.reason);
    return reversiBroadcast(room, {
      notice: res.snapshot.phase === "finished" ? reversiResultNotice(room) : "Langkah dimainkan.",
    });
  }

  if (msg.type === "rv_lobby") {
    if (!isHost(ws)) return error("Hanya host yang bisa kembali ke lobby.");
    if (!allowRate(ws, "rv_lobby")) return error("Terlalu cepat.");
    room.toLobby();
    return reversiBroadcast(room, { notice: "Kembali ke lobby Reversi." });
  }
}

function reversiResultNotice(room) {
  if (room.winner?.tied) return "Reversi selesai - seri!";
  return `${room.winner?.name || "Pemain"} menang Reversi!`;
}

function reversiBroadcast(room, extra = {}, skip = null) {
  const msg = {
    ...room.snapshot(),
    connected: connectedPlayers(room.id, "reversi"),
    hostId: hostId(room.id, "reversi"),
    ...extra,
  };
  for (const client of wss.clients) {
    if (client !== skip
      && client.readyState === client.OPEN
      && client.roomId === room.id
      && clientGame(client) === "reversi") safeSend(client, msg);
  }
}

wss.on("connection", (ws) => {
  ws.roomId = "local";
  ws.user = { id: "anon-" + Math.random().toString(36).slice(2, 8), name: "Player" };

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }

    if (msg.type === "hello") {
      // Discord Activity instance groups players; local dev falls back to one room.
      const roomKey = cleanRoomKey(msg.room);
      const game = ["yahtzee", "connect4", "kata", "barrier", "boxdot", "reversi", "wordchain"].includes(msg.game) ? msg.game : "set";
      const sharedRoomId = roomKey;
      const oldRoomId = ws.roomId;
      const oldGame = clientGame(ws);
      const oldUserId = ws.user?.id;
      ws.game = game;
      ws.roomId = roomKey;
      ws.sharedRoomId = sharedRoomId;
      let id = String(msg.user?.id || ws.user.id).slice(0, 64);
      if (!id || id === BOT_ID || id === C4_BOT_ID || id === BR_BOT_ID || id === BD_BOT_ID) id = "user-" + Math.random().toString(36).slice(2, 8);
      const name = String(msg.user?.name || "Player").slice(0, 32);
      ws.user = { id, name };
      if (oldRoomId && (oldRoomId !== roomKey || oldGame !== game)) {
        if (oldGame === "yahtzee") {
          const old = yahtzeeRooms.peek(oldRoomId);
          if (old) {
            yahtzeeBroadcast(old);
            syncYzBotTimer(old);
          }
        } else if (oldGame === "connect4") {
          const old = c4Rooms.peek(oldRoomId);
          if (old) {
            const extra = {};
            if (old.phase === "playing" && oldUserId) {
              const fres = old.forfeit(oldUserId);
              if (fres.ok) extra.notice = c4ResultNotice(old);
            }
            connect4Broadcast(old, extra);
            syncC4BotTimer(old);
          }
        } else if (oldGame === "kata") {
          const old = kataRooms.peek(oldRoomId);
          if (old) kataBroadcast(old);
        } else if (oldGame === "barrier") {
          const old = barrierRooms.peek(oldRoomId);
          if (old) {
            const extra = {};
            if (old.phase === "playing" && oldUserId) {
              const fres = old.forfeit(oldUserId);
              if (fres.ok) extra.notice = brResultNotice(old);
            }
            barrierBroadcast(old, extra);
            syncBrBotTimer(old);
          }
        } else if (oldGame === "boxdot") {
          const old = bdRooms.peek(oldRoomId);
          if (old) {
            const extra = {};
            if (old.phase === "playing" && oldUserId) {
              const fres = old.forfeit(oldUserId);
              if (fres.ok) extra.notice = bdResultNotice(old);
            }
            bdBroadcast(old, extra);
            syncBdBotTimer(old);
          }
        } else if (oldGame === "reversi") {
          const old = reversiRooms.peek(oldRoomId);
          if (old) {
            const extra = {};
            if (old.phase === "playing" && oldUserId) {
              const fres = old.forfeit(oldUserId);
              if (fres.ok) extra.notice = reversiResultNotice(old);
            }
            reversiBroadcast(old, extra);
          }
        } else if (oldGame === "wordchain") {
          const old = wordchainRooms.peek(oldRoomId);
          if (old) {
            const extra = {};
            if (old.phase === "playing" && oldUserId) {
              const fres = old.forfeit(oldUserId);
              if (fres.ok) extra.notice = wordchainResultNotice(old);
            }
            wordchainBroadcast(old, extra);
          }
        } else broadcastPlayers(oldRoomId);
      }

      if (game === "yahtzee") {
        const yzRoom = yahtzeeRooms.get(roomKey);
        yzRoom.addPlayer(ws.user);
        const notice = yzRoom.phase === "lobby"
          ? "Pilih pemain, lalu host mulai Yahtzee."
          : yzRoom.phase === "playing"
            ? "Game Yahtzee sedang berjalan."
            : "Game selesai. Host bisa memulai ronde baru.";
        sendYahtzeeState(ws, yzRoom, { notice });
        yahtzeeBroadcast(yzRoom, { notice: `${name} bergabung.` }, ws);
        syncYzBotTimer(yzRoom);
        return;
      }

      if (game === "connect4") {
        const c4Room = c4Rooms.get(roomKey);
        const notice = c4Room.phase === "lobby"
          ? "Pilih lawan, lalu host mulai Empat Sejajar."
          : c4Room.phase === "playing"
            ? "Game Empat Sejajar sedang berjalan."
            : "Game selesai. Host bisa main lagi atau kembali ke lobby.";
        sendConnect4State(ws, c4Room, { notice });
        connect4Broadcast(c4Room, { notice: `${name} bergabung.` }, ws);
        syncC4BotTimer(c4Room);
        return;
      }

      if (game === "barrier") {
        const brRoom = barrierRooms.get(roomKey);
        const notice = brRoom.phase === "lobby"
          ? "Pilih mode dan lawan, lalu host mulai Barrier."
          : brRoom.phase === "playing"
            ? "Game Barrier sedang berjalan."
            : "Game selesai. Host bisa main lagi atau kembali ke lobby.";
        sendBarrierState(ws, brRoom, { notice });
        barrierBroadcast(brRoom, { notice: `${name} bergabung.` }, ws);
        syncBrBotTimer(brRoom);
        return;
      }

      if (game === "boxdot") {
        const bdRoom = bdRooms.get(roomKey);
        const notice = bdRoom.phase === "lobby"
          ? "Pilih mode dan lawan, lalu host mulai Box & Dot."
          : bdRoom.phase === "playing"
            ? "Game Box & Dot sedang berjalan."
            : "Game selesai. Host bisa main lagi atau kembali ke lobby.";
        sendBdState(ws, bdRoom, { notice });
        bdBroadcast(bdRoom, { notice: `${name} bergabung.` }, ws);
        syncBdBotTimer(bdRoom);
        return;
      }

      if (game === "kata") {
        const kRoom = kataRooms.get(roomKey);
        kRoom.addPlayer(ws.user);
        const notice = kRoom.phase === "lobby"
          ? "Pilih pemain, lalu host mulai Kata Rahasia."
          : kRoom.phase === "playing"
            ? "Kata Rahasia sedang berjalan. Kamu ikut dengan skor 0."
            : "Game selesai. Host bisa memulai game baru.";
        sendKataState(ws, kRoom, { notice });
        kataBroadcast(kRoom, { notice: `${name} bergabung.` }, ws);
        syncKataTimer(kRoom);
        return;
      }

      if (game === "wordchain") {
        const room = wordchainRooms.get(roomKey);
        room.addPlayer(ws.user);
        const notice = room.phase === "lobby"
          ? "Pilih pemain, lalu host mulai Sambung Kata."
          : room.phase === "playing"
            ? "Game Sambung Kata sedang berjalan."
            : "Game selesai. Host bisa main lagi atau kembali ke lobby.";
        safeSend(ws, {
          ...room.snapshot(),
          connected: connectedPlayers(room.id, "wordchain"),
          hostId: hostId(room.id, "wordchain"),
          notice,
        });
        wordchainBroadcast(room, { notice: `${name} bergabung.` }, ws);
        return;
      }

      if (game === "reversi") {
        const room = reversiRooms.get(roomKey);
        room.addPlayer(ws.user);
        const notice = room.phase === "lobby"
          ? "Pilih pemain, lalu host mulai Reversi."
          : room.phase === "playing"
            ? "Game Reversi sedang berjalan."
            : "Game selesai. Host bisa main lagi atau kembali ke lobby.";
        safeSend(ws, {
          ...room.snapshot(),
          connected: connectedPlayers(room.id, "reversi"),
          hostId: hostId(room.id, "reversi"),
          notice,
        });
        reversiBroadcast(room, { notice: `${name} bergabung.` }, ws);
        return;
      }

      const room = rooms.get(roomKey);
      room.upsertPlayer(ws.user);
      const notice = room.phase === "lobby"
        ? "Pilih Solo atau Multiplayer."
        : "Match sedang berjalan.";
      sendState(ws, room, { notice });
      broadcastPlayers(roomKey);
      return;
    }

    if (clientGame(ws) === "yahtzee") {
      handleYahtzeeMessage(ws, msg);
      return;
    }
    if (clientGame(ws) === "connect4") {
      handleConnect4Message(ws, msg);
      return;
    }
    if (clientGame(ws) === "kata") {
      handleKataMessage(ws, msg);
      return;
    }
    if (clientGame(ws) === "wordchain") {
      handleWordchainMessage(ws, msg);
      return;
    }
    if (clientGame(ws) === "reversi") {
      handleReversiMessage(ws, msg);
      return;
    }
    if (clientGame(ws) === "barrier") {
      handleBarrierMessage(ws, msg);
      return;
    }
    if (clientGame(ws) === "boxdot") {
      handleBdMessage(ws, msg);
      return;
    }

    const room = rooms.get(ws.roomId);

    if (msg.type === "start") {
      if (room.phase !== "lobby") {
        safeSend(ws, { type: "error", message: "Match already started." });
        return;
      }
      if (!isHost(ws)) {
        safeSend(ws, { type: "error", message: "Only host can start." });
        return;
      }
      if (!allowRate(ws, "start")) return safeSend(ws, { type: "error", message: "Too fast. Try again." });

      const mode = requestedMode(msg.mode, room.mode);
      const multiplayer = msg.multiplayer === true;
      const oldRoomId = ws.roomId;
      let target = room;

      if (multiplayer) {
        if (!startGame(room, mode)) return;
      } else {
        const targetRoomId = soloRoomKey(ws.sharedRoomId || oldRoomId, ws.user.id);
        soloRoomIds.add(targetRoomId);
        ws.roomId = targetRoomId;
        target = rooms.get(targetRoomId);
        target.upsertPlayer(ws.user);
        // A solo round left over from a dropped socket must not block the new one.
        if (target.phase !== "lobby") {
          target.toLobby();
          db.resetRoom(target.id);
        }
        if (!startGame(target, mode)) return;
        if (oldRoomId && oldRoomId !== targetRoomId) broadcastPlayers(oldRoomId);
      }

      const kind = multiplayer ? "Multiplayer" : "Solo";
      broadcastState(target, { notice: `${ws.user.name} started ${kind}. First to ${target.target} wins.` });
      broadcastPlayers(target.id);
      return;
    }

    if (msg.type === "claim") {
      if (!allowRate(ws, "claim")) return safeSend(ws, { type: "error", message: "Too fast. Try again." });
      const result = room.claim(ws.user, msg.version, msg.ids);
      if (!result.ok) {
        safeSend(ws, { type: "claim_bad", ids: Array.isArray(msg.ids) ? msg.ids : [], reason: result.reason, stale: !!result.stale });
        if (result.stale) sendState(ws, room);
        // A wrong pick clears that player's streak, so everyone's list must refresh.
        broadcastPlayers(room.id);
        return;
      }
      db.addPoint(room.id, result.player, room.mode);
      db.recordBest(result.player.id, room.mode, result.player.name, result.ms, result.streak);
      persistRoom(room);
      safeSend(ws, {
        type: "claim_ok",
        ids: result.ids,
        points: result.player.points,
        name: result.player.name,
        ms: result.ms,
        streak: result.streak,
        bestMs: result.bestMs,
        won: !!result.won,
      });
      const secs = (result.ms / 1000).toFixed(1);
      const streak = result.streak >= 2 ? ` · streak x${result.streak}` : "";
      const notice = result.won
        ? `${result.player.name} wins! First to ${room.target}.`
        : `${result.player.name} found a SET in ${secs}s${streak}`;
      broadcastState(room, { notice }, ws);
      // The claimer gets the new board but keeps its own "SET! 3.4s" status line.
      sendState(ws, room);
      return;
    }

    if (msg.type === "hint") {
      if (!allowRate(ws, "hint")) return safeSend(ws, { type: "error", message: "Too fast. Try again." });
      const result = room.hint();
      if (!result.ok) safeSend(ws, { type: "hint_bad", reason: result.reason });
      else if (!db.useHintToday(ws.user.id)) safeSend(ws, { type: "hint_bad", reason: "One hint per day." });
      // Only the requester ever receives this; nothing is broadcast.
      else safeSend(ws, { type: "hint", ids: result.ids, version: result.version });
      return;
    }

    if (msg.type === "react") {
      if (room.phase !== "playing" || room.winner) return;
      const emoji = String(msg.emoji || "");
      if (!REACTIONS.has(emoji)) return;
      if (!allowRate(ws, "react")) return;
      broadcast(room.id, { type: "reaction", emoji, user: { id: ws.user.id, name: ws.user.name } });
      return;
    }

    if (msg.type === "again") {
      if (room.phase !== "playing" || !room.winner) return;
      if (!isHost(ws)) {
        safeSend(ws, { type: "error", message: "Only host can restart." });
        return;
      }
      if (!allowRate(ws, "again")) return safeSend(ws, { type: "error", message: "Too fast. Try again." });
      const mode = requestedMode(msg.mode, room.mode);
      db.resetRoom(room.id);
      const snap = room.resetGame(mode);
      persistRoom(room);
      broadcastState(room, { notice: `New round. First to ${snap.target} wins.` });
      return;
    }

    if (msg.type === "reshuffle") {
      if (room.phase !== "playing" || room.winner) return; // lobby and finished rounds accept no no-op reshuffle
      if (!isHost(ws)) {
        safeSend(ws, { type: "error", message: "Only host can reshuffle." });
        return;
      }
      if (!allowRate(ws, "reshuffle")) return safeSend(ws, { type: "error", message: "Too fast. Try again." });
      room.reshuffle();
      persistRoom(room);
      broadcastState(room, { notice: `${ws.user.name} reshuffled the board.` });
      return;
    }

    if (msg.type === "leave") {
      if (!allowRate(ws, "leave")) return safeSend(ws, { type: "error", message: "Too fast. Try again." });
      if (room.phase !== "playing") return;
      if (!room.solo) return safeSend(ws, { type: "error", message: "Leave to lobby is only for solo." });
      const sharedRoomId = ws.sharedRoomId || cleanRoomKey(String(room.id).split("-solo-")[0]);
      const oldRoomId = ws.roomId;
      room.toLobby();
      db.resetRoom(room.id);
      persistRoom(room);
      ws.roomId = sharedRoomId;
      const lobby = rooms.get(sharedRoomId);
      lobby.upsertPlayer(ws.user);
      sendState(ws, lobby, { notice: "Kembali ke lobby." });
      if (oldRoomId && oldRoomId !== sharedRoomId) broadcastPlayers(oldRoomId);
      broadcastPlayers(sharedRoomId);
      return;
    }
  });

  ws.on("close", () => {
    if (!ws.roomId) return;
    if (clientGame(ws) === "yahtzee") {
      const room = yahtzeeRooms.peek(ws.roomId);
      if (!room) return;
      const extra = {};
      if (room.phase === "playing") {
        const connected = new Set(connectedPlayers(room.id, "yahtzee", ws).map((p) => p.id));
        if (room.skipDisconnected(connected)) {
          extra.notice = `${ws.user?.name || "Pemain"} terputus. Giliran dilewati.`;
        }
      }
      yahtzeeBroadcast(room, extra);
      syncYzBotTimer(room);
      return;
    }
    if (clientGame(ws) === "connect4") {
      const room = c4Rooms.peek(ws.roomId);
      if (!room) return;
      const extra = {};
      if (room.phase === "playing") {
        const res = room.forfeit(ws.user.id);
        if (res.ok) extra.notice = c4ResultNotice(room);
      }
      connect4Broadcast(room, extra);
      syncC4BotTimer(room);
      return;
    }
    if (clientGame(ws) === "kata") {
      const room = kataRooms.peek(ws.roomId);
      if (!room) return;
      kataBroadcast(room);
      return;
    }
    if (clientGame(ws) === "wordchain") {
      const room = wordchainRooms.peek(ws.roomId);
      if (!room) return;
      const extra = {};
      if (room.phase === "playing") {
        const res = room.forfeit(ws.user?.id);
        if (res.ok) extra.notice = wordchainResultNotice(room);
      }
      wordchainBroadcast(room, extra);
      return;
    }
    if (clientGame(ws) === "reversi") {
      const room = reversiRooms.peek(ws.roomId);
      if (!room) return;
      const extra = {};
      if (room.phase === "playing") {
        const res = room.forfeit(ws.user?.id);
        if (res.ok) extra.notice = reversiResultNotice(room);
      }
      reversiBroadcast(room, extra);
      return;
    }
    if (clientGame(ws) === "barrier") {
      const room = barrierRooms.peek(ws.roomId);
      if (!room) return;
      const extra = {};
      if (room.phase === "playing") {
        const res = room.forfeit(ws.user.id);
        if (res.ok) extra.notice = brResultNotice(room);
      }
      barrierBroadcast(room, extra);
      syncBrBotTimer(room);
      return;
    }
    if (clientGame(ws) === "boxdot") {
      const room = bdRooms.peek(ws.roomId);
      if (!room) return;
      const extra = {};
      if (room.phase === "playing") {
        const res = room.forfeit(ws.user.id);
        if (res.ok) extra.notice = bdResultNotice(room);
      }
      bdBroadcast(room, extra);
      syncBdBotTimer(room);
      return;
    }
    broadcastPlayers(ws.roomId);
  });

  safeSend(ws, { type: "error", message: "Send hello to join." });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`rvp-activity server on http://127.0.0.1:${PORT}`);
  console.log(`serving client from ${CLIENT_DIST} (if built)`);
});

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
import { openDb } from "./db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const CLIENT_DIST = path.resolve(__dirname, "../../client/dist");
const DATA_DB = process.env.SET_DB || path.resolve(__dirname, "../data/set.db");
const rawBotDelay = Number(process.env.YZ_BOT_DELAY_MS);
const YZ_BOT_DELAY_MS = Number.isFinite(rawBotDelay) ? Math.min(5000, Math.max(0, rawBotDelay)) : 500;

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
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Ketentuan Layanan - RVP Game Hub</title>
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
  <h1>Ketentuan Layanan (Terms of Service)</h1>
  <p><strong>RVP Game Hub</strong> adalah Discord Activity yang menyediakan permainan SET dan Yahtzee multiplayer berbasis server.</p>
  <p><strong>Tanggal efektif:</strong> 9 Desember 2026</p>

  <h2>1. Penerimaan Ketentuan</h2>
  <p>Dengan membuka atau menggunakan aplikasi ini, Anda setuju dengan ketentuan layanan ini. Jika Anda tidak setuju, jangan gunakan aplikasi ini.</p>

  <h2>2. Deskripsi Layanan</h2>
  <p>Aplikasi ini adalah kumpulan permainan berbasis Discord Activity. Di SET, pemain bergabung ke ruangan bersama, memilih 3 kartu yang membentuk SET, dan berlomba mencapai target poin terlebih dahulu. Di Yahtzee, 2 pemain atau lebih bergiliran melempar 5 dadu hingga 3 kali, menahan dadu, dan mengisi 13 kategori skor; total tertinggi menang. Semua permainan divalidasi oleh server (server-authoritative).</p>

  <h2>3. Kelayakan Pengguna</h2>
  <p>Anda harus memiliki akun Discord yang aktif dan berusia minimal 13 tahun (atau usia minimum sesuai ketentuan Discord di wilayah Anda).</p>

  <h2>4. Tanggung Jawab Pengguna</h2>
  <ul>
    <li>Jangan menggunakan bot, skrip, atau alat otomatis untuk memainkan permainan.</li>
    <li>Jangan mengeksploitasi kerentanan atau mencoba menipu sistem validasi server.</li>
    <li>Hormati pemain lain; jangan melakukan spam atau gangguan.</li>
  </ul>

  <h2>5. Hak Kekayaan Intelektual</h2>
  <p>Semua aset, kode, dan konten aplikasi ini milik pemilik aplikasi (RVP). SET dan Yahtzee adalah merek dagang yang terkait dengan permainan masing-masing.</p>

  <h2>6. Penolakan Jaminan</h2>
  <p>Aplikasi disediakan "sebagaimana adanya" tanpa jaminan apapun. Kami tidak jamin ketersediaan, kinerja, atau kelangsungan aplikasi kapan pun.</p>

  <h2>7. Pembatasan Tanggung Jawab</h2>
  <p>Pemilik aplikasi tidak bertanggung jawab atas kerugian apapun yang timbul dari penggunaan atau ketidakmampuan menggunakan aplikasi ini.</p>

  <h2>8. Penutupan Akses</h2>
  <p>Kami dapat menutup atau membatasi akses Anda ke aplikasi ini kapan pun tanpa pemberitahuan sebelumnya, termasuk pelanggaran ketentuan ini.</p>

  <h2>9. Perubahan Ketentuan</h2>
  <p>Kami dapat memperbarui ketentuan ini kapan pun. Perubahan berlaku segera setelah dipublikasikan di URL ini.</p>

  <h2>10. Kontak</h2>
  <p>Jika Anda memiliki pertanyaan tentang ketentuan ini, hubungi kami melalui email admin di domain <strong>rvp.my.id</strong>.</p>

  <div class="meta">RVP Game Hub · https://set.rvp.my.id</div>
</body>
</html>`);
});

app.get("/privacy-policy", (_req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Kebijakan Privasi - RVP Game Hub</title>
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
  <h1>Kebijakan Privasi (Privacy Policy)</h1>
  <p><strong>RVP Game Hub</strong> menghargai privasi Anda. Kebijakan ini menjelaskan informasi apa yang kami kumpulkan dan bagaimana kami menggunakannya.</p>
  <p><strong>Tanggal efektif:</strong> 9 Desember 2026</p>

  <h2>1. Informasi yang Kami Kumpulkan</h2>
  <p>Saat Anda menggunakan aplikasi ini melalui Discord, kami menerima data berikut dari Discord SDK:</p>
  <ul>
    <li>Discord ID dan nama pengguna (username / global name)</li>
    <li>Avatar Discord Anda</li>
    <li>instanceId Discord Activity (untuk mengelompokkan pemain dalam ruangan yang sama)</li>
  </ul>
  <p>Selama permainan, kami mencatat:</p>
  <ul>
    <li>Skor SET, streak, dan waktu terbaik (best time) per ruangan</li>
    <li>Penggunaan hint harian (tanggal terakhir penggunaan hint)</li>
    <li>Skor Yahtzee hanya disimpan sementara di memori server selama room aktif dan tidak ditulis ke database</li>
  </ul>

  <h2>2. Informasi yang TIDAK Kami Kumpulkan</h2>
  <ul>
    <li>Alamat email Anda</li>
    <li>Kata sandi Discord Anda</li>
    <li>Isi pesan pribadi atau obrolan Discord</li>
    <li>Lokasi fisik, nomor telepon, atau data identitas lainnya</li>
  </ul>

  <h2>3. Bagaimana Kami Menggunakan Informasi</h2>
  <ul>
    <li>Menampilkan papan peringkat (leaderboard) dan skor Anda di antarmuka permainan.</li>
    <li>Membatasi hint satu kali per hari per pengguna.</li>
    <li>Melestarikan skor SET Anda setelah server di-restart (disimpan di database SQLite lokal).</li>
  </ul>

  <h2>4. Penyimpanan Data</h2>
  <p>Data disimpan dalam database SQLite lokal di komputer pengembang (host PC), bukan di server publik eksternal. Data tidak dibagikan kepada pihak ketiga, kecuali Discord sebagai platform Activity.</p>

  <h2>5. Pemakaian Ulang Data</h2>
  <p>Data Anda hanya digunakan dalam konteks aplikasi ini dan tidak digunakan untuk iklan, pemasaran, atau profilasi di luar aplikasi.</p>

  <h2>6. Hak Anda</h2>
  <p>Anda dapat:</p>
  <ul>
    <li>Meminta salinan data yang terkait dengan Discord ID Anda.</li>
    <li>Meminta penghapusan data skor dan penggunaan hint Anda.</li>
    <li>Menghentikan penggunaan aplikasi kapan pun.</li>
  </ul>
  <p>Hubungi kami untuk menyampaikan permintaan tersebut.</p>

  <h2>7. Pihak Ketiga</h2>
  <p>Aplikasi ini berjalan sebagai Discord Activity. Discord dapat memiliki kebijakan privasi sendiri yang terpisah. Silakan baca Kebijakan Privasi Discord di situs resmi Discord.</p>

  <h2>8. Perubahan Kebijakan</h2>
  <p>Kami dapat memperbarui kebijakan ini kapan pun. Perubahan berlaku segera setelah dipublikasikan di URL ini.</p>

  <h2>9. Kontak</h2>
  <p>Jika Anda memiliki pertanyaan atau permintaan privasi, hubungi kami melalui email admin di domain <strong>rvp.my.id</strong>.</p>

  <div class="meta">RVP Game Hub · https://set.rvp.my.id</div>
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
  return client.game === "yahtzee" ? "yahtzee" : "set";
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

wss.on("connection", (ws) => {
  ws.roomId = "local";
  ws.user = { id: "anon-" + Math.random().toString(36).slice(2, 8), name: "Player" };

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }

    if (msg.type === "hello") {
      // Discord Activity instance groups players; local dev falls back to one room.
      const roomKey = cleanRoomKey(msg.room);
      const game = msg.game === "yahtzee" ? "yahtzee" : "set";
      const sharedRoomId = roomKey;
      const oldRoomId = ws.roomId;
      const oldGame = clientGame(ws);
      ws.game = game;
      ws.roomId = roomKey;
      ws.sharedRoomId = sharedRoomId;
      let id = String(msg.user?.id || ws.user.id).slice(0, 64);
      if (!id || id === BOT_ID) id = "user-" + Math.random().toString(36).slice(2, 8);
      const name = String(msg.user?.name || "Player").slice(0, 32);
      ws.user = { id, name };
      if (oldRoomId && (oldRoomId !== roomKey || oldGame !== game)) {
        if (oldGame === "yahtzee") {
          const old = yahtzeeRooms.peek(oldRoomId);
          if (old) {
            yahtzeeBroadcast(old);
            syncYzBotTimer(old);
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
    broadcastPlayers(ws.roomId);
  });

  safeSend(ws, { type: "error", message: "Send hello to join." });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`set-activity server on http://127.0.0.1:${PORT}`);
  console.log(`serving client from ${CLIENT_DIST} (if built)`);
});

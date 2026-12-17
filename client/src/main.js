import "./style.css";
import { DiscordSDK } from "@discord/embedded-app-sdk";
import { Board, CARD_KEYS } from "./board.js";
import { isMuted, playSfx, toggleMuted } from "./sfx.js";

const statusEl = document.getElementById("status");
const playersEl = document.getElementById("players");
const scoreEl = document.getElementById("hud-score");
const deckEl = document.getElementById("hud-deck");
const targetEl = document.getElementById("hud-target");
const clearBtn = document.getElementById("clear");
const hintBtn = document.getElementById("hint");
const againBtn = document.getElementById("again");
const reshuffleBtn = document.getElementById("reshuffle");
const modeSelect = document.getElementById("mode-select");
const againModeWrap = document.getElementById("again-mode-wrap");
const againModeSelect = document.getElementById("again-mode-select");
const lobbyEl = document.getElementById("lobby");
const gameEl = document.getElementById("game");
const lobbyPlayersEl = document.getElementById("lobby-players");
const soloBtn = document.getElementById("solo");
const multiplayerBtn = document.getElementById("multiplayer");
const muteBtn = document.getElementById("mute");
const confettiEl = document.getElementById("confetti");
const tabPlayersBtn = document.getElementById("tab-players");
const tabLeaderboardBtn = document.getElementById("tab-leaderboard");
const panelPlayers = document.getElementById("panel-players");
const panelLeaderboard = document.getElementById("panel-leaderboard");
const leaderboardEl = document.getElementById("leaderboard");
const historyEl = document.getElementById("history");
const historyWrap = document.getElementById("history-wrap");
const lbModeBtns = [...document.querySelectorAll(".lb-mode")];
let leaderboardMode = "medium";

const params = new URLSearchParams(location.search);
const isDiscord = params.has("frame_id");
const apiBase = isDiscord ? "/.proxy" : "";
let auth = { user: { id: "local-" + Math.random().toString(36).slice(2, 8), username: "You" } };
let ws = null;
let myScore = 0;
let instanceId = null;
let disconnectedSelection = [];
let roundFinished = false;
let phase = "lobby";
let lastWinnerId = null;
let winnerSoundReady = false;
let hostId = null;
let hintUsedToday = false;
let isSoloRoom = false;
let leaveArmed = false;
let leaveTimer = null;
const leaveBtn = document.getElementById("leave");

function setScore(points) {
  myScore = Number(points) || 0;
  scoreEl.textContent = String(myScore);
  scoreEl.setAttribute("aria-label", `score ${myScore}`);
}

function setStatus(text, tone = "info") {
  statusEl.textContent = text;
  statusEl.dataset.tone = tone;
  statusEl.setAttribute("role", tone === "bad" ? "alert" : "status");
  statusEl.setAttribute("aria-live", "polite");
  statusEl.setAttribute("aria-atomic", "true");
}

function renderPlayers(players) {
  playersEl.innerHTML = "";
  if (!players || players.length === 0) {
    playersEl.innerHTML = `<li class="empty">Belum ada skor.</li>`;
    return;
  }
  for (const p of players) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = p.name
      + (p.id === auth.user.id ? " (you)" : "")
      + (p.id === hostId ? " (host)" : "");
    const right = document.createElement("span");
    right.className = "right";
    if (p.streak >= 2) {
      const streak = document.createElement("span");
      streak.className = "streak";
      streak.textContent = `x${p.streak}`;
      streak.title = `${p.streak} SET beruntun`;
      right.append(streak);
    }
    const pts = document.createElement("span");
    pts.className = "pts";
    pts.textContent = String(p.points);
    right.append(pts);
    li.append(name, right);
    playersEl.appendChild(li);
  }
}

function renderLeaderboard(scores) {
  leaderboardEl.innerHTML = "";
  if (!scores || scores.length === 0) {
    leaderboardEl.innerHTML = `<li class="empty">Belum ada skor.</li>`;
    return;
  }
  for (const p of scores) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = p.name + (p.id === auth.user.id ? " (you)" : "");
    const right = document.createElement("span");
    right.className = "right";
    if (p.maxStreak >= 2) {
      const streak = document.createElement("span");
      streak.className = "streak";
      streak.textContent = `x${p.maxStreak}`;
      streak.title = `Streak terpanjang: ${p.maxStreak} SET beruntun`;
      right.append(streak);
    }
    if (p.bestMs != null) {
      const best = document.createElement("span");
      best.className = "best";
      best.textContent = `${(p.bestMs / 1000).toFixed(1)}s`;
      best.title = "SET tercepat";
      right.append(best);
    }
    const pts = document.createElement("span");
    pts.className = "pts";
    pts.textContent = String(p.points);
    right.append(pts);
    li.append(name, right);
    leaderboardEl.appendChild(li);
  }
}

function renderHistory(history) {
  historyEl.innerHTML = "";
  if (!history || history.length === 0) {
    historyWrap.hidden = true;
    return;
  }
  historyWrap.hidden = false;
  for (const h of history) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = `${h.name}${h.id === auth.user.id ? " (you)" : ""}`;
    const right = document.createElement("span");
    right.className = "right";
    right.textContent = `${h.mode} · ${h.target}`;
    li.append(name, right);
    historyEl.appendChild(li);
  }
}

async function loadLeaderboard() {
  leaderboardEl.innerHTML = `<li class="empty">Memuat...</li>`;
  try {
    const res = await fetch(`${apiBase}/api/leaderboard/all?mode=${encodeURIComponent(leaderboardMode)}`);
    if (!res.ok) throw new Error(`status ${res.status}`);
    const data = await res.json();
    renderLeaderboard(data.scores || []);
  } catch {
    leaderboardEl.innerHTML = `<li class="empty">Gagal memuat papan skor.</li>`;
  }
}

function selectLeaderboardMode(mode) {
  leaderboardMode = mode;
  for (const btn of lbModeBtns) {
    const on = btn.dataset.mode === mode;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", String(on));
  }
  loadLeaderboard();
}

function showTab(name) {
  const showPlayers = name === "players";
  tabPlayersBtn.classList.toggle("active", showPlayers);
  tabLeaderboardBtn.classList.toggle("active", !showPlayers);
  tabPlayersBtn.setAttribute("aria-selected", String(showPlayers));
  tabLeaderboardBtn.setAttribute("aria-selected", String(!showPlayers));
  panelPlayers.hidden = !showPlayers;
  panelLeaderboard.hidden = showPlayers;
  if (!showPlayers) loadLeaderboard();
}

function renderConnected(connected) {
  lobbyPlayersEl.innerHTML = "";
  if (!connected || connected.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = "Belum ada pemain.";
    lobbyPlayersEl.appendChild(empty);
    return;
  }
  for (const p of connected) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = p.name
      + (p.id === auth.user.id ? " (you)" : "")
      + (p.id === hostId ? " (host)" : "");
    li.appendChild(name);
    lobbyPlayersEl.appendChild(li);
  }
}

function isHost() {
  return !!hostId && hostId === auth.user.id;
}

function updateHostControls() {
  const host = isHost();
  soloBtn.disabled = !host;
  multiplayerBtn.disabled = !host;
  reshuffleBtn.disabled = !host;
  againBtn.disabled = !host;
  leaveBtn.hidden = !(phase === "playing" && isSoloRoom);
}

function syncHintButton() {
  hintBtn.disabled = hintUsedToday;
  hintBtn.textContent = hintUsedToday ? "Hint habis" : "Hint";
  hintBtn.title = hintUsedToday ? "Hint sudah dipakai hari ini" : "Tampilkan satu SET (sekali per hari)";
}

function syncMute() {
  const muted = isMuted();
  muteBtn.textContent = muted ? "Suara: off" : "Suara: on";
  muteBtn.setAttribute("aria-pressed", String(muted));
  muteBtn.title = muted ? "Nyalakan suara" : "Matikan suara";
}

function burstConfetti() {
  confettiEl.innerHTML = "";
  const colors = ["#d4544a", "#2a8a63", "#7a5ab8", "#e6c24d", "#4a90d9"];
  for (let i = 0; i < 36; i++) {
    const piece = document.createElement("span");
    piece.className = "confetti-piece";
    piece.style.left = `${8 + Math.random() * 84}%`;
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.25}s`;
    piece.style.transform = `rotate(${Math.random() * 360}deg)`;
    confettiEl.appendChild(piece);
  }
  setTimeout(() => { confettiEl.innerHTML = ""; }, 1800);
}

function setView(value) {
  phase = value === "playing" ? "playing" : "lobby";
  lobbyEl.hidden = phase === "playing";
  gameEl.hidden = phase !== "playing";
  if (phase === "lobby") {
    clearBtn.hidden = true;
    hintBtn.hidden = true;
    againBtn.hidden = true;
    reshuffleBtn.hidden = true;
    againModeWrap.hidden = true;
    leaveBtn.hidden = true;
    disarmLeave();
    roundFinished = false;
  }
}

function isPlaying() {
  return phase === "playing";
}

function disarmLeave() {
  leaveArmed = false;
  clearTimeout(leaveTimer);
  leaveTimer = null;
  leaveBtn.textContent = "Kembali ke lobby";
  leaveBtn.classList.remove("armed");
}

function startMatch(multiplayer) {
  if (!isHost()) return;
  send({ type: "start", multiplayer, mode: modeSelect.value });
}

const board = new Board(document.getElementById("board"), (version, ids) => {
  if (!isPlaying() || !send({ type: "claim", version, ids })) {
    board.clearSelection();
    board.setLocked(false);
    setStatus(isPlaying() ? "Terputus. Pilih lagi setelah tersambung." : "Lobby. Mulai game dulu.", "bad");
  }
});

clearBtn.addEventListener("click", () => board.clearSelection());
hintBtn.addEventListener("click", () => { if (isPlaying() && !hintUsedToday) send({ type: "hint" }); });
againBtn.addEventListener("click", () => { if (isPlaying() && isHost()) send({ type: "again", mode: againModeSelect.value }); });
reshuffleBtn.addEventListener("click", () => { if (isPlaying() && isHost()) send({ type: "reshuffle" }); });
leaveBtn.addEventListener("click", () => {
  if (!isPlaying() || !isSoloRoom) return;
  // window.confirm() is unavailable inside the Discord Activity iframe, so confirm inline.
  if (!leaveArmed) {
    leaveArmed = true;
    leaveBtn.textContent = "Yakin? Klik lagi";
    leaveBtn.classList.add("armed");
    leaveTimer = setTimeout(disarmLeave, 4000);
    setStatus("Klik sekali lagi untuk kembali ke lobby.", "info");
    return;
  }
  disarmLeave();
  if (!send({ type: "leave" })) setStatus("Terputus. Coba lagi setelah tersambung.", "bad");
});
soloBtn.addEventListener("click", () => startMatch(false));
multiplayerBtn.addEventListener("click", () => startMatch(true));
muteBtn.addEventListener("click", () => { toggleMuted(); syncMute(); });
tabPlayersBtn.addEventListener("click", () => showTab("players"));
tabLeaderboardBtn.addEventListener("click", () => showTab("leaderboard"));
for (const btn of lbModeBtns) btn.addEventListener("click", () => selectLeaderboardMode(btn.dataset.mode));

document.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest("button");
  if (!button || button.classList.contains("card")) return; // cards already play `pick`
  playSfx("click");
});

document.addEventListener("keydown", (event) => {
  if (!isPlaying()) return;
  const target = event.target;
  if (target instanceof Element && target.closest("input, textarea, select, [contenteditable]")) return;
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;

  if (event.key === "Escape") {
    event.preventDefault();
    board.clearSelection();
    return;
  }
  if (event.repeat) return;

  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (key === "h") { event.preventDefault(); if (!roundFinished) send({ type: "hint" }); return; }
  if (key === "r") { event.preventDefault(); if (!roundFinished && isHost()) send({ type: "reshuffle" }); return; }

  const cardIndex = CARD_KEYS.indexOf(event.key);
  if (cardIndex === -1 || !board.cards[cardIndex]) return;
  event.preventDefault();
  board.toggle(board.cards[cardIndex].id);
});

function send(msg) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify(msg));
    return true;
  } catch {
    return false;
  }
}

function connect() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${proto}//${location.host}${apiBase}/ws`);
  ws.addEventListener("open", () => {
    send({ type: "hello", room: instanceId, user: { id: auth.user.id, name: auth.user.username || auth.user.global_name || "Player" } });
    setStatus("Tersambung. Pilih Solo atau Multiplayer.", "good");
  });
  ws.addEventListener("close", () => {
    disconnectedSelection = [...board.selected];
    setStatus("Terputus. Menghubungkan ulang...", "bad");
    setTimeout(connect, 1200);
  });
  ws.addEventListener("message", (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handle(msg);
  });
}

function handle(msg) {
  if (msg.type === "state") {
    const playing = msg.phase === "playing";
    hostId = msg.hostId || null;
    isSoloRoom = !!msg.solo;
    setView(msg.phase || "lobby");
    renderConnected(msg.connected || []);
    renderPlayers(msg.players || []);
    renderHistory(msg.history || []);
    updateHostControls();
    const me = msg.you || (msg.players || []).find((p) => p.id === auth.user.id);
    setScore(me ? me.points : myScore);
    roundFinished = playing && !!msg.winner;

    const winnerId = msg.winner ? msg.winner.id : null;
    if (winnerSoundReady && winnerId && winnerId !== lastWinnerId) {
      const won = winnerId === auth.user.id;
      playSfx(won ? "win" : "lose");
      if (won) burstConfetti();
    }
    lastWinnerId = winnerId;
    winnerSoundReady = true;

    if (playing) {
      board.setState(msg);
      deckEl.textContent = String(msg.deckCount);
      if (msg.target) targetEl.textContent = String(msg.target);
      // A finished round freezes the board until someone starts a new one.
      againBtn.hidden = !msg.winner;
      againModeWrap.hidden = !msg.winner;
      reshuffleBtn.hidden = !!msg.winner;
      clearBtn.hidden = !!msg.winner;
      hintBtn.hidden = !!msg.winner;
      leaveBtn.hidden = !isSoloRoom;
      if (leaveBtn.hidden) disarmLeave();
      board.setLocked(roundFinished);
    } else {
      board.clearSelection();
      leaveBtn.hidden = true;
    }

    if (msg.mode) {
      if (modeSelect.value !== msg.mode) modeSelect.value = msg.mode;
      if (againModeSelect.value !== msg.mode) againModeSelect.value = msg.mode;
    }
    if (msg.notice) setStatus(msg.notice, "info");
    if (disconnectedSelection.length) {
      const saved = disconnectedSelection;
      const kept = saved.filter((id) => board.selected.has(id)).length;
      setStatus(kept ? "Tersambung ulang; pilihan valid dipertahankan." : "Tersambung ulang; pilihan dibersihkan.", kept ? "good" : "bad");
      disconnectedSelection = [];
    }
    return;
  }
  if (msg.type === "players") {
    hostId = msg.hostId || null;
    renderPlayers(msg.players);
    renderConnected(msg.connected || []);
    updateHostControls();
    const me = (msg.players || []).find((p) => p.id === auth.user.id);
    if (me) setScore(me.points);
    return;
  }
  if (msg.type === "claim_ok") {
    playSfx("correct");
    board.selected.clear(); // own claim processed; don't preserve submitted picks
    board.refresh();
    board.flash("good", msg.ids);
    setScore(msg.points);
    if (msg.won) roundFinished = true;
    const secs = (msg.ms / 1000).toFixed(1);
    const best = msg.bestMs != null ? (msg.bestMs / 1000).toFixed(1) : secs;
    const streak = msg.streak >= 2 ? ` · streak x${msg.streak}` : "";
    if (msg.won) setStatus(`Kamu menang! Yang pertama mencapai ${targetEl.textContent}.`, "good");
    else setStatus(`SET! ${secs}s${streak} · terbaik ${best}s`, "good");
    return;
  }
  if (msg.type === "hint") {
    if (msg.version !== board.version) return; // board moved on; ids are stale
    hintUsedToday = true;
    syncHintButton();
    board.flash("hint", msg.ids);
    setStatus("Hint: 3 kartu ditandai.", "info");
    setTimeout(() => board.clearHints(), 1800);
    return;
  }
  if (msg.type === "hint_bad") {
    if (roundFinished || msg.reason === "Round finished. Start a new one.") return;
    if (msg.reason === "One hint per day.") { hintUsedToday = true; syncHintButton(); }
    setStatus(msg.reason || "Hint tidak tersedia.", "bad");
    return;
  }
  if (msg.type === "claim_bad") {
    if (roundFinished || msg.reason === "Round finished. Start a new one.") return;
    if (String(msg.reason || "").startsWith("Not a set")) playSfx("wrong");
    board.flash("bad", msg.ids);
    setStatus(msg.reason || "Bukan SET. Cek bentuk, warna, isi, jumlah: tiap fitur harus sama semua atau beda semua.", "bad");
    setTimeout(() => { board.clearSelection(); if (!roundFinished) board.setLocked(false); }, 500);
    return;
  }
  if (msg.type === "error") {
    setStatus(msg.message || "Terjadi kesalahan.", "bad");
    if (!roundFinished) board.setLocked(false);
    return;
  }
}

async function setupDiscord() {
  const cfgRes = await fetch(`${apiBase}/api/config`);
  if (!cfgRes.ok) throw new Error(`config fetch failed (${cfgRes.status})`);
  const { clientId } = await cfgRes.json();
  if (!clientId) throw new Error("server missing DISCORD_CLIENT_ID in .env");
  const discordSdk = new DiscordSDK(clientId);
  await discordSdk.ready();
  instanceId = discordSdk.instanceId || null;

  const { code } = await discordSdk.commands.authorize({
    client_id: clientId,
    response_type: "code",
    state: "",
    prompt: "none",
    scope: ["identify"],
  });

  const res = await fetch(`${apiBase}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) throw new Error(`token exchange failed (${res.status})`);
  const { access_token } = await res.json();

  const authResult = await discordSdk.commands.authenticate({ access_token });
  if (!authResult) throw new Error("Discord authenticate failed");
  auth = authResult;
}

async function start() {
  try {
    if (isDiscord) {
      setStatus("Otorisasi Discord…");
      await setupDiscord();
    } else {
      // ?room=name lets you test several "instances" locally; default keeps one shared dev room.
      instanceId = params.get("room") || null;
      setStatus("Mode lokal (tanpa Discord SDK). Buka dalam Discord untuk autentikasi nyata.", "info");
    }
  } catch (err) {
    console.error(err);
    setStatus(`Otorisasi gagal: ${err.message}. Menjalankan mode lokal.`, "bad");
    // Fall through to local mode so UI is still testable.
  }
  connect();
}

syncMute();
syncHintButton();
start();

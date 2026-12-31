import "./style.css";
import { DiscordSDK } from "@discord/embedded-app-sdk";
import { Board, CARD_KEYS } from "./board.js";
import { isMuted, playSfx, toggleMuted } from "./sfx.js";
import { getBgmVolume, initBgm, playCheer, setBgmScene, setBgmVolume, startBgm, stopBgm } from "./bgm.js";
import { YahtzeeView } from "./yahtzee.js";
import { Connect4View } from "./connect4.js";
import { KataView } from "./kata.js";
import { BarrierView } from "./barrier.js";
import { BdView } from "./boxdot.js";
import { ReversiView } from "./reversi.js";
import { WordchainView } from "./wordchain.js";
import { getLang, localizeName, setLang, t, trServer } from "./i18n.js";

const statusEl = document.getElementById("status");
const connectionEl = document.getElementById("connection-indicator");
const homeEl = document.getElementById("home");
const setViewEl = document.getElementById("set-view");
const yahtzeeViewEl = document.getElementById("yahtzee-view");
const connect4ViewEl = document.getElementById("connect4-view");
const kataViewEl = document.getElementById("kata-view");
const barrierViewEl = document.getElementById("barrier-view");
const boxdotViewEl = document.getElementById("boxdot-view");
const reversiViewEl = document.getElementById("reversi-view");
const wordchainViewEl = document.getElementById("wordchain-view");
const setHudEl = document.getElementById("set-hud");
const homeBtn = document.getElementById("home-btn");
const pickSetBtn = document.getElementById("pick-set");
const pickYahtzeeBtn = document.getElementById("pick-yahtzee");
const pickConnect4Btn = document.getElementById("pick-connect4");
const pickKataBtn = document.getElementById("pick-kata");
const brandEyebrow = document.getElementById("brand-eyebrow");
const brandBadge = document.getElementById("brand-badge");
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
const langSelect = document.getElementById("lang-select");
const bgmVolumeInput = document.getElementById("bgm-volume");
const bgmVolumeOut = document.getElementById("bgm-volume-out");
const confettiEl = document.getElementById("confetti");
const tabPlayersBtn = document.getElementById("tab-players");
const tabLeaderboardBtn = document.getElementById("tab-leaderboard");
const panelPlayers = document.getElementById("panel-players");
const panelLeaderboard = document.getElementById("panel-leaderboard");
const leaderboardEl = document.getElementById("leaderboard");
const historyEl = document.getElementById("history");
const historyWrap = document.getElementById("history-wrap");
const lbModeBtns = [...document.querySelectorAll(".lb-mode")];
const modeBadge = document.getElementById("mode-badge");
const modeBlurb = document.getElementById("mode-blurb");
const reactionBar = document.getElementById("reaction-bar");
const reactionBtns = [...document.querySelectorAll(".reaction-btn")];
const reactionLayer = document.getElementById("reactions-layer");
const reactionLive = document.getElementById("reaction-live");
const resultEl = document.getElementById("result");
const resultCard = resultEl.querySelector(".result-card");
const resultKicker = document.getElementById("result-kicker");
const resultTitle = document.getElementById("result-title");
const resultSubtitle = document.getElementById("result-subtitle");
const resultDuration = document.getElementById("result-duration");
const resultFastest = document.getElementById("result-fastest");
const resultFastestBy = document.getElementById("result-fastest-by");
const resultStreak = document.getElementById("result-streak");
const resultStreakBy = document.getElementById("result-streak-by");
const resultStandings = document.getElementById("result-standings");
const resultActions = document.getElementById("result-actions");
const resultWait = document.getElementById("result-wait");
const leaveBtn = document.getElementById("leave");
const baseActions = leaveBtn.parentElement;
const MODE_INFO = {
  easy: { label: "Easy", blurb: "27 cards (one of each) · first to 7 sets" },
  medium: { label: "Medium", blurb: "81 cards full deck · first to 10 sets" },
  hard: { label: "Hard", blurb: "81 cards full deck · first to 15 sets" },
};
let resultOpen = false;
let leaderboardMode = "medium";
let lastStatus = { text: "Choose a game to start.", tone: "info", vars: null };
let lastSetState = null;
let lastResultMsg = null;

const params = new URLSearchParams(location.search);
const isDiscord = params.has("frame_id");
const apiBase = isDiscord ? "/.proxy" : "";
let auth = { user: { id: "local-" + Math.random().toString(36).slice(2, 8), username: "Player" } };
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
let currentGame = null; // "set" | "yahtzee" | "connect4" | "kata" | "barrier" | "boxdot" | "reversi" | "wordchain" | null (home)
let reconnectTimer = null;

function sendYz(msg) {
  return currentGame === "yahtzee" && send(msg);
}
function sendC4(msg) {
  return currentGame === "connect4" && send(msg);
}
function sendKata(msg) {
  return currentGame === "kata" && send(msg);
}
function sendBr(msg) {
  return currentGame === "barrier" && send(msg);
}
function sendBd(msg) {
  return currentGame === "boxdot" && send(msg);
}
function sendRv(msg) {
  return currentGame === "reversi" && send(msg);
}
function sendWc(msg) {
  return currentGame === "wordchain" && send(msg);
}

function celebrateWin() {
  burstConfetti();
  playCheer();
}

// Lobby playlist on home/lobby screens, shared in-game loop while playing, end loop when finished.
function syncBgmScene(phase, finished = false) {
  if (finished || phase === "finished") setBgmScene("finish");
  else if (phase === "playing") setBgmScene("ingame");
  else setBgmScene("lobby");
}

const yzView = new YahtzeeView({
  send: sendYz,
  getMe: () => auth.user.id,
  onCelebrate: celebrateWin,
});
const c4View = new Connect4View({
  send: sendC4,
  getMe: () => auth.user.id,
  onCelebrate: celebrateWin,
});
const kataView = new KataView({
  send: sendKata,
  getMe: () => auth.user.id,
  onCelebrate: celebrateWin,
});
const barrierView = new BarrierView({
  send: sendBr,
  getMe: () => auth.user.id,
  onCelebrate: celebrateWin,
});
const boxdotView = new BdView({
  send: sendBd,
  getMe: () => auth.user.id,
  onCelebrate: celebrateWin,
});
const reversiView = new ReversiView({
  send: sendRv,
  getMe: () => auth.user.id,
  onCelebrate: celebrateWin,
});
const wordchainView = new WordchainView({
  send: sendWc,
  getMe: () => auth.user.id,
  onCelebrate: celebrateWin,
});

function setScore(points) {
  myScore = Number(points) || 0;
  scoreEl.textContent = String(myScore);
  scoreEl.setAttribute("aria-label", t("score {n}", { n: myScore }));
}

function applyStatus() {
  const text = trServer(t(lastStatus.text, lastStatus.vars));
  statusEl.textContent = text;
  statusEl.dataset.tone = lastStatus.tone;
  statusEl.setAttribute("role", lastStatus.tone === "bad" ? "alert" : "status");
  statusEl.setAttribute("aria-live", "polite");
  statusEl.setAttribute("aria-atomic", "true");
}

function setConnectionState(state) {
  const label = state === "connected" ? "Connected" : state === "reconnecting" ? "Reconnecting" : state === "offline" ? "Offline" : "Connecting";
  connectionEl.dataset.state = state;
  connectionEl.title = t(label);
  connectionEl.setAttribute("aria-label", t(label));
}

function setStatus(text, tone = "info", vars = null) {
  lastStatus = { text, tone, vars };
  applyStatus();
}

function playerLabel(p, extraHost = false) {
  return localizeName(p.name)
    + (p.id === auth.user.id ? " " + t("(you)") : "")
    + (extraHost && p.id === hostId ? " " + t("(host)") : "");
}

function renderPlayers(players) {
  playersEl.innerHTML = "";
  if (!players || players.length === 0) {
    playersEl.innerHTML = `<li class="empty">${t("No scores yet.")}</li>`;
    return;
  }
  for (const p of players) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = playerLabel(p, true);
    const right = document.createElement("span");
    right.className = "right";
    if (p.streak >= 2) {
      const streak = document.createElement("span");
      streak.className = "streak";
      streak.textContent = `x${p.streak}`;
      streak.title = t("{n} SETs in a row", { n: p.streak });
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
    leaderboardEl.innerHTML = `<li class="empty">${t("No scores yet.")}</li>`;
    return;
  }
  for (const p of scores) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = localizeName(p.name) + (p.id === auth.user.id ? " " + t("(you)") : "");
    const right = document.createElement("span");
    right.className = "right";
    if (p.maxStreak >= 2) {
      const streak = document.createElement("span");
      streak.className = "streak";
      streak.textContent = `x${p.maxStreak}`;
      streak.title = t("Longest streak: {n} SETs in a row", { n: p.maxStreak });
      right.append(streak);
    }
    if (p.bestMs != null) {
      const best = document.createElement("span");
      best.className = "best";
      best.textContent = `${(p.bestMs / 1000).toFixed(1)}s`;
      best.title = t("Fastest SET");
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
    name.textContent = localizeName(h.name) + (h.id === auth.user.id ? " " + t("(you)") : "");
    const right = document.createElement("span");
    right.className = "right";
    const modeLabel = MODE_INFO[h.mode] ? t(MODE_INFO[h.mode].label) : h.mode;
    right.textContent = `${modeLabel} · ${h.target}`;
    li.append(name, right);
    historyEl.appendChild(li);
  }
}

async function loadLeaderboard() {
  leaderboardEl.innerHTML = `<li class="empty">${t("Loading...")}</li>`;
  try {
    const res = await fetch(`${apiBase}/api/leaderboard/all?mode=${encodeURIComponent(leaderboardMode)}`);
    if (!res.ok) throw new Error(`status ${res.status}`);
    const data = await res.json();
    renderLeaderboard(data.scores || []);
  } catch {
    leaderboardEl.innerHTML = `<li class="empty">${t("Failed to load leaderboard.")}</li>`;
  }
}

function selectLeaderboardMode(mode) {
  leaderboardMode = mode;
  for (const btn of lbModeBtns) {
    const on = btn.dataset.mode === mode;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", String(on));
    btn.tabIndex = on ? 0 : -1;
  }
  loadLeaderboard();
}

function showTab(name) {
  const showPlayers = name === "players";
  tabPlayersBtn.classList.toggle("active", showPlayers);
  tabLeaderboardBtn.classList.toggle("active", !showPlayers);
  tabPlayersBtn.setAttribute("aria-selected", String(showPlayers));
  tabLeaderboardBtn.setAttribute("aria-selected", String(!showPlayers));
  tabPlayersBtn.tabIndex = showPlayers ? 0 : -1;
  tabLeaderboardBtn.tabIndex = showPlayers ? -1 : 0;
  panelPlayers.hidden = !showPlayers;
  panelLeaderboard.hidden = showPlayers;
  if (!showPlayers) loadLeaderboard();
}

function renderConnected(connected) {
  lobbyPlayersEl.innerHTML = "";
  if (!connected || connected.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = t("No players yet.");
    lobbyPlayersEl.appendChild(empty);
    return;
  }
  for (const p of connected) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = playerLabel(p, true);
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
  againModeSelect.disabled = !host;
  resultWait.hidden = host || !resultOpen;
  leaveBtn.hidden = !(phase === "playing" && isSoloRoom);
}

function syncModeInfo(mode) {
  const info = MODE_INFO[mode] || MODE_INFO.medium;
  modeBadge.textContent = t(info.label);
  modeBlurb.textContent = t(info.blurb);
}

function formatDuration(ms) {
  const total = Math.max(0, Number(ms) || 0);
  if (total < 60000) return `${(total / 1000).toFixed(1)}s`;
  const mins = Math.floor(total / 60000);
  const secs = Math.round((total % 60000) / 1000);
  return `${mins}m ${secs}s`;
}

function openResult(msg) {
  const wasOpen = resultOpen;
  resultOpen = true;
  lastResultMsg = msg;
  const winner = msg.winner;
  const won = winner && winner.id === auth.user.id;
  const modeInfo = MODE_INFO[msg.mode] || { label: msg.mode };

  resultKicker.textContent = won ? t("Congratulations!") : t("Round over");
  resultTitle.textContent = won
    ? t("You win! 🎉")
    : t("{name} wins", { name: localizeName(winner?.name || "Player") });
  resultSubtitle.textContent = t("Mode {mode} · first to {target} sets.", { mode: t(modeInfo.label), target: msg.target });

  const stats = msg.roundStats || {};
  resultDuration.textContent = stats.durationMs != null ? formatDuration(stats.durationMs) : "–";
  resultFastest.textContent = stats.fastestMs != null ? `${(stats.fastestMs / 1000).toFixed(1)}s` : "–";
  resultFastestBy.textContent = stats.fastestName || "";
  resultStreak.textContent = stats.bestStreak ? `x${stats.bestStreak}` : "–";
  resultStreakBy.textContent = stats.bestStreakName || "";

  resultStandings.innerHTML = "";
  for (const [index, p] of (msg.players || []).entries()) {
    const li = document.createElement("li");
    const rank = document.createElement("span");
    rank.className = "rank";
    rank.textContent = `${index + 1}.`;
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = playerLabel(p, true);
    const right = document.createElement("span");
    right.className = "right";
    if (p.streak >= 2) {
      const streak = document.createElement("span");
      streak.className = "streak";
      streak.textContent = `x${p.streak}`;
      right.append(streak);
    }
    const pts = document.createElement("span");
    pts.className = "pts";
    pts.textContent = String(p.points);
    right.append(pts);
    li.append(rank, name, right);
    resultStandings.appendChild(li);
  }

  resultEl.hidden = false;
  resultActions.append(leaveBtn);
  updateHostControls();

  if (!wasOpen) {
    if (isHost()) againBtn.focus();
    else resultCard.focus();
  }
}

function closeResult() {
  if (!resultOpen) return;
  resultOpen = false;
  resultEl.hidden = true;
  resultWait.hidden = true;
  if (leaveBtn.parentElement !== baseActions) baseActions.append(leaveBtn);
}

function spawnReaction(emoji, name, own) {
  const el = document.createElement("span");
  el.className = "reaction-float";
  el.style.left = `${12 + Math.random() * 70}%`;
  el.textContent = emoji;
  if (!own && name) {
    const label = document.createElement("small");
    label.textContent = name;
    el.append(label);
  }
  reactionLayer.appendChild(el);
  setTimeout(() => el.remove(), 1700);
  reactionLive.textContent = `${localizeName(name || t("Player"))}: ${emoji}`;
}

function syncHintButton() {
  hintBtn.disabled = hintUsedToday;
  hintBtn.textContent = hintUsedToday ? t("Hint used up") : t("Hint");
  hintBtn.title = hintUsedToday ? t("Hint already used today") : t("Show one SET (once per day)");
}

function speakerLevel(volume, muted) {
  if (muted || volume <= 0) return 0;
  if (volume <= 33) return 1;
  if (volume <= 66) return 2;
  return 3;
}

function syncMute() {
  const muted = isMuted();
  muteBtn.setAttribute("aria-pressed", String(muted));
  muteBtn.setAttribute("aria-label", muted ? t("Unmute sound") : t("Mute sound"));
  muteBtn.title = muted ? t("Turn on music & sound effects") : t("Turn off music & sound effects");
  langSelect.value = getLang();
  if (muted) stopBgm();
  else startBgm();
  syncSpeaker();
}

function syncSpeaker() {
  const muted = isMuted();
  muteBtn.dataset.level = String(speakerLevel(getBgmVolume(), muted));
  muteBtn.dataset.muted = String(muted);
}

function syncMusicControls() {
  const volume = getBgmVolume();
  bgmVolumeInput.value = String(volume);
  bgmVolumeInput.style.setProperty("--vol", `${volume}%`);
  bgmVolumeOut.textContent = String(volume);
  syncSpeaker();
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

function setChromeLabels(game) {
  if (game === "set") {
    brandEyebrow.textContent = t("Discord Activity · Game Triple");
    brandBadge.textContent = "SET";
    document.title = "RVP · SET";
  } else if (game === "yahtzee") {
    brandEyebrow.textContent = t("Discord Activity · Dice Duel");
    brandBadge.textContent = "YAHTZEE";
    document.title = "RVP · Yahtzee";
  } else if (game === "connect4") {
    brandEyebrow.textContent = t("Discord Activity · Disc Duel");
    brandBadge.textContent = t("CONNECT4");
    document.title = t("RVP · Connect Four");
  } else if (game === "kata") {
    brandEyebrow.textContent = t("Discord Activity · Word Guess");
    brandBadge.textContent = t("WORD");
    document.title = t("RVP · Secret Word");
  } else if (game === "barrier") {
    brandEyebrow.textContent = t("Discord Activity · Board Duel");
    brandBadge.textContent = "BARRIER";
    document.title = "RVP · Barrier";
  } else if (game === "boxdot") {
    brandEyebrow.textContent = t("Discord Activity · Board Duel");
    brandBadge.textContent = "BOX & DOT";
    document.title = "RVP · Box & Dot";
  } else if (game === "reversi") {
    brandEyebrow.textContent = t("Discord Activity · Disc Duel");
    brandBadge.textContent = "REVERSI";
    document.title = "RVP · Reversi";
  } else if (game === "wordchain") {
    brandEyebrow.textContent = t("Discord Activity · Word Chain");
    brandBadge.textContent = "SAMBUNG KATA";
    document.title = "RVP · Sambung Kata";
  } else {
    brandEyebrow.textContent = t("Discord Activity · RVP Board");
    brandBadge.textContent = "BOARD";
    document.title = "RVP Board";
  }
}

function setChrome(game) {
  homeEl.hidden = game !== null;
  setViewEl.hidden = game !== "set";
  yahtzeeViewEl.hidden = game !== "yahtzee";
  connect4ViewEl.hidden = game !== "connect4";
  kataViewEl.hidden = game !== "kata";
  barrierViewEl.hidden = game !== "barrier";
  boxdotViewEl.hidden = game !== "boxdot";
  reversiViewEl.hidden = game !== "reversi";
  wordchainViewEl.hidden = game !== "wordchain";
  setHudEl.hidden = game !== "set";
  homeBtn.hidden = game === null;
  setChromeLabels(game);
}

function disconnectSocket() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  const old = ws;
  ws = null;
  if (old) {
    try { old.close(); } catch { /* ignore */ }
  }
}

function openGame(game) {
  if (!["set", "yahtzee", "connect4", "kata", "barrier", "boxdot", "reversi", "wordchain"].includes(game)) return;
  disconnectSocket();
  currentGame = game;
  setConnectionState("connecting");
  setBgmScene("lobby");
  if (game === "set") {
    yzView.resetView();
    c4View.resetView();
    kataView.resetView();
    closeResult();
    board.clearSelection();
    board.setState({ version: -1, board: [] });
    setView("lobby");
    setChrome("set");
    setStatus("Connecting to SET...", "info");
  } else if (game === "yahtzee") {
    if (phase === "playing") { closeResult(); setView("lobby"); }
    yzView.resetView();
    setChrome("yahtzee");
    setStatus("Connecting to Yahtzee...", "info");
  } else if (game === "connect4") {
    if (phase === "playing") { closeResult(); setView("lobby"); }
    c4View.resetView();
    setChrome("connect4");
    setStatus("Connecting to Connect Four...", "info");
  } else if (game === "kata") {
    if (phase === "playing") { closeResult(); setView("lobby"); }
    kataView.resetView();
    setChrome("kata");
    setStatus("Connecting to Secret Word...", "info");
  } else if (game === "barrier") {
    if (phase === "playing") { closeResult(); setView("lobby"); }
    barrierView.resetView();
    setChrome("barrier");
    setStatus("Connecting to Barrier...", "info");
  } else if (game === "boxdot") {
    if (phase === "playing") { closeResult(); setView("lobby"); }
    boxdotView.resetView();
    setChrome("boxdot");
    setStatus("Connecting to Box & Dot...", "info");
  } else if (game === "reversi") {
    if (phase === "playing") { closeResult(); setView("lobby"); }
    reversiView.resetView();
    setChrome("reversi");
    setStatus("Connecting to Reversi...", "info");
  } else if (game === "wordchain") {
    if (phase === "playing") { closeResult(); setView("lobby"); }
    wordchainView.resetView();
    setChrome("wordchain");
    setStatus("Connecting to Sambung Kata...", "info");
  }
  connect();
}

function goHome() {
  disconnectSocket();
  currentGame = null;
  lastSetState = null;
  lastResultMsg = null;
  setBgmScene("lobby");
  closeResult();
  if (phase === "playing") setView("lobby");
  board.clearSelection();
  yzView.resetView();
  c4View.resetView();
  kataView.resetView();
  barrierView.resetView();
  boxdotView.resetView();
  reversiView.resetView();
  wordchainView.resetView();
  setChrome(null);
  setStatus("Choose a game to start.", "info");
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
    reactionBar.hidden = true;
    closeResult();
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
  leaveBtn.textContent = t("Back to lobby");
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
    setStatus(isPlaying() ? "Disconnected. Pick again after reconnecting." : "Lobby. Start a game first.", "bad");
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
    leaveBtn.textContent = t("Are you sure? Click again");
    leaveBtn.classList.add("armed");
    leaveTimer = setTimeout(disarmLeave, 4000);
    setStatus("Click again to return to the lobby.", "info");
    return;
  }
  disarmLeave();
  if (!send({ type: "leave" })) setStatus("Disconnected. Try again after reconnecting.", "bad");
});
soloBtn.addEventListener("click", () => startMatch(false));
multiplayerBtn.addEventListener("click", () => startMatch(true));
muteBtn.addEventListener("click", () => { toggleMuted(); syncMute(); syncMusicControls(); });
bgmVolumeInput.addEventListener("input", () => { setBgmVolume(Number(bgmVolumeInput.value)); syncMusicControls(); });
tabPlayersBtn.addEventListener("click", () => showTab("players"));
tabLeaderboardBtn.addEventListener("click", () => showTab("leaderboard"));
for (const btn of lbModeBtns) btn.addEventListener("click", () => selectLeaderboardMode(btn.dataset.mode));
document.querySelectorAll('[role="tablist"]').forEach((list) => list.addEventListener("keydown", (event) => {
  const tabs = [...list.children].filter((element) => element.matches('[role="tab"]'));
  const index = tabs.indexOf(event.target);
  if (index < 0) return;
  const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % tabs.length
    : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index + tabs.length - 1) % tabs.length
      : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
  if (next < 0) return;
  event.preventDefault();
  tabs[next].focus();
  tabs[next].click();
}));
for (const btn of reactionBtns) {
  btn.addEventListener("click", () => {
    if (isPlaying() && !roundFinished) send({ type: "react", emoji: btn.dataset.emoji });
  });
}
pickSetBtn.addEventListener("click", () => openGame("set"));
pickYahtzeeBtn.addEventListener("click", () => openGame("yahtzee"));
pickConnect4Btn.addEventListener("click", () => openGame("connect4"));
pickKataBtn.addEventListener("click", () => openGame("kata"));
const pickBarrierBtn = document.getElementById("pick-barrier");
pickBarrierBtn?.addEventListener("click", () => openGame("barrier"));
const pickBoxdotBtn = document.getElementById("pick-boxdot");
pickBoxdotBtn?.addEventListener("click", () => openGame("boxdot"));
const pickReversiBtn = document.getElementById("pick-reversi");
pickReversiBtn?.addEventListener("click", () => openGame("reversi"));
const pickWordchainBtn = document.getElementById("pick-wordchain");
pickWordchainBtn?.addEventListener("click", () => openGame("wordchain"));
homeBtn.addEventListener("click", goHome);
modeSelect.addEventListener("change", () => syncModeInfo(modeSelect.value));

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
  if (!currentGame) return;
  disconnectSocket();
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${proto}//${location.host}${apiBase}/ws`);
  ws = socket;
  socket.addEventListener("open", () => {
    if (ws !== socket) return;
    setConnectionState("connected");
    send({
      type: "hello",
      game: currentGame,
      room: instanceId,
      user: { id: auth.user.id, name: auth.user.username || auth.user.global_name || "Player" },
    });
    if (currentGame === "set") setStatus("Connected. Choose Solo or Multiplayer.", "good");
    else if (currentGame === "yahtzee") setStatus("Connected to the Yahtzee room.", "good");
    else if (currentGame === "connect4") setStatus("Connected to the Connect Four room.", "good");
    else if (currentGame === "kata") setStatus("Connected to the Secret Word room.", "good");
    else if (currentGame === "barrier") setStatus("Connected to the Barrier room.", "good");
    else if (currentGame === "boxdot") setStatus("Connected to the Box & Dot room.", "good");
    else if (currentGame === "reversi") setStatus("Connected to the Reversi room.", "good");
    else if (currentGame === "wordchain") setStatus("Connected to the Sambung Kata room.", "good");
    else setStatus("Connected to the Secret Word room.", "good");
  });
  socket.addEventListener("close", () => {
    if (ws !== socket) return;
    ws = null;
    disconnectedSelection = [...board.selected];
    setConnectionState("reconnecting");
    setStatus("Disconnected. Reconnecting...", "bad");
    reconnectTimer = setTimeout(connect, 1200);
  });
  socket.addEventListener("message", (ev) => {
    if (ws !== socket) return;
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handle(msg);
  });
}

function handle(msg) {
  if (currentGame === "yahtzee") {
    if (msg.type === "yz_error") {
      setStatus(msg.message || "Action failed.", "bad");
      return;
    }
    if (msg.game === "yahtzee") {
      if (msg.notice) setStatus(msg.notice, "info");
      syncBgmScene(msg.phase);
      yzView.handle(msg);
    }
    return;
  }
  if (currentGame === "connect4") {
    if (msg.type === "c4_error") {
      setStatus(msg.message || "Action failed.", "bad");
      return;
    }
    if (msg.game === "connect4") {
      if (msg.notice) setStatus(msg.notice, "info");
      syncBgmScene(msg.phase);
      c4View.handle(msg);
    }
    return;
  }
  if (currentGame === "kata") {
    if (msg.type === "kata_error") {
      setStatus(msg.message || "Action failed.", "bad");
      return;
    }
    if (msg.game === "kata") {
      if (msg.notice) setStatus(msg.notice, "info");
      syncBgmScene(msg.phase);
      kataView.handle(msg);
    }
    return;
  }
  if (currentGame === "barrier") {
    if (msg.type === "br_error") {
      setStatus(msg.message || "Action failed.", "bad");
      return;
    }
    if (msg.game === "barrier") {
      if (msg.notice) setStatus(msg.notice, "info");
      syncBgmScene(msg.phase);
      barrierView.handle(msg);
    }
    return;
  }
  if (currentGame === "boxdot") {
    if (msg.type === "bd_error") {
      setStatus(msg.message || "Action failed.", "bad");
      return;
    }
    if (msg.game === "boxdot") {
      if (msg.notice) setStatus(msg.notice, "info");
      syncBgmScene(msg.phase);
      boxdotView.handle(msg);
    }
    return;
  }
  if (currentGame === "reversi") {
    if (msg.type === "rv_error") {
      setStatus(msg.message || "Action failed.", "bad");
      return;
    }
    if (msg.game === "reversi") {
      if (msg.notice) setStatus(msg.notice, "info");
      syncBgmScene(msg.phase);
      reversiView.handle(msg);
    }
    return;
  }
  if (currentGame === "wordchain") {
    if (msg.type === "wc_error") {
      setStatus(msg.message || "Action failed.", "bad");
      return;
    }
    if (msg.game === "wordchain") {
      if (msg.notice) setStatus(msg.notice, "info");
      syncBgmScene(msg.phase);
      wordchainView.handle(msg);
    }
    return;
  }
  if (currentGame !== "set") return;
  if (msg.type === "state") {
    lastSetState = msg;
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
    syncBgmScene(msg.phase, roundFinished);

    const winnerId = msg.winner ? msg.winner.id : null;
    if (winnerSoundReady && winnerId && winnerId !== lastWinnerId) {
      const won = winnerId === auth.user.id;
      playSfx(won ? "win" : "lose");
      if (won) celebrateWin();
    }
    lastWinnerId = winnerId;
    winnerSoundReady = true;

    if (playing) {
      board.setState(msg);
      deckEl.textContent = String(msg.deckCount);
      if (msg.target) targetEl.textContent = String(msg.target);
      syncModeInfo(msg.mode || modeSelect.value);
      // A finished round freezes the board until someone starts a new one.
      againBtn.hidden = !msg.winner;
      againModeWrap.hidden = !msg.winner;
      reshuffleBtn.hidden = !!msg.winner;
      clearBtn.hidden = !!msg.winner;
      hintBtn.hidden = !!msg.winner;
      reactionBar.hidden = !!msg.winner;
      if (msg.winner) openResult(msg);
      else closeResult();
      updateHostControls();
      leaveBtn.hidden = !isSoloRoom;
      if (leaveBtn.hidden) disarmLeave();
      board.setLocked(roundFinished);
    } else {
      board.clearSelection();
      leaveBtn.hidden = true;
      reactionBar.hidden = true;
      closeResult();
    }

    if (msg.mode) {
      if (modeSelect.value !== msg.mode) {
        modeSelect.value = msg.mode;
        syncModeInfo(msg.mode);
      }
      if (againModeSelect.value !== msg.mode) againModeSelect.value = msg.mode;
    }
    if (msg.notice) setStatus(msg.notice, "info");
    if (disconnectedSelection.length) {
      const saved = disconnectedSelection;
      const kept = saved.filter((id) => board.selected.has(id)).length;
      setStatus(kept ? "Reconnected; valid picks kept." : "Reconnected; picks cleared.", kept ? "good" : "bad");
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
  if (msg.type === "reaction") {
    spawnReaction(msg.emoji, msg.user?.name || t("Player"), msg.user?.id === auth.user.id);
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
    const streak = msg.streak >= 2 ? t(" · streak x{streak}", { streak: msg.streak }) : "";
    if (msg.won) setStatus("You win! First to {target}.", "good", { target: targetEl.textContent });
    else setStatus("SET! {secs}s{streak} · best {best}s", "good", { secs, streak, best });
    return;
  }
  if (msg.type === "hint") {
    if (msg.version !== board.version) return; // board moved on; ids are stale
    hintUsedToday = true;
    syncHintButton();
    board.flash("hint", msg.ids);
    setStatus("Hint: 3 cards marked.", "info");
    setTimeout(() => board.clearHints(), 1800);
    return;
  }
  if (msg.type === "hint_bad") {
    if (roundFinished || msg.reason === "Round finished. Start a new one.") return;
    if (msg.reason === "One hint per day.") { hintUsedToday = true; syncHintButton(); }
    setStatus(msg.reason || "Hint unavailable.", "bad");
    return;
  }
  if (msg.type === "claim_bad") {
    if (roundFinished || msg.reason === "Round finished. Start a new one.") return;
    if (String(msg.reason || "").startsWith("Not a set")) playSfx("wrong");
    board.flash("bad", msg.ids);
    setStatus(msg.reason || "Not a SET. Check shape, color, fill, count: each must match all or differ.", "bad");
    setTimeout(() => { board.clearSelection(); if (!roundFinished) board.setLocked(false); }, 500);
    return;
  }
  if (msg.type === "error") {
    setStatus(msg.message || "Something went wrong.", "bad");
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
  let message = "Choose a game to start.";
  let vars = null;
  let tone = "info";
  try {
    if (isDiscord) {
      setStatus("Discord authorization...");
      await setupDiscord();
    } else {
      // ?room=name lets you test several "instances" locally; default keeps one shared dev room.
      instanceId = params.get("room") || null;
      message = "Local mode (no Discord SDK). Choose a game to start.";
    }
  } catch (err) {
    console.error(err);
    message = "Authorization failed: {message}. Local mode active. Choose a game to start.";
    vars = { message: err.message };
    tone = "bad";
    // Fall through to local mode so UI is still testable.
  }
  currentGame = null;
  setChrome(null);
  yzView.resetView();
  c4View.resetView();
  kataView.resetView();
  barrierView.resetView();
  boxdotView.resetView();
  reversiView.resetView();
  wordchainView.resetView();
  setStatus(message, tone, vars);
}

function renderLanguage() {
  langSelect.value = getLang();
  setConnectionState(connectionEl.dataset.state || "connecting");
  setChromeLabels(currentGame);
  syncModeInfo(lastSetState?.mode || modeSelect.value);
  syncHintButton();
  syncMute();
  applyStatus();
  if (lastSetState) {
    renderConnected(lastSetState.connected || []);
    renderPlayers(lastSetState.players || []);
    renderHistory(lastSetState.history || []);
  }
  if (resultOpen && lastResultMsg) openResult(lastResultMsg);
  if (!panelLeaderboard.hidden) loadLeaderboard();
  yzView.renderLanguage();
  c4View.renderLanguage();
  kataView.renderLanguage();
  barrierView.renderLanguage();
  boxdotView.renderLanguage();
  reversiView.renderLanguage();
  wordchainView.renderLanguage();
  leaveBtn.textContent = leaveArmed ? t("Are you sure? Click again") : t("Back to lobby");
}

window.addEventListener("rvp-langchange", renderLanguage);
langSelect.addEventListener("change", () => setLang(langSelect.value));
langSelect.value = getLang();
initBgm();
syncMute();
syncMusicControls();
syncHintButton();
syncModeInfo(modeSelect.value);
start();

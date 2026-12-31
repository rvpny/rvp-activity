import { playSfx } from "./sfx.js";
import { localizeName, t } from "./i18n.js";

function formatDuration(ms) {
  const total = Math.max(0, Number(ms) || 0);
  if (total < 60000) return `${(total / 1000).toFixed(1)}s`;
  const mins = Math.floor(total / 60000);
  return `${mins}m ${Math.round((total % 60000) / 1000)}s`;
}

// Keep in sync with server BD_MODES (lobby preview only; server is authoritative).
const MODES = {
  kecil: { label: "Small", size: 4, boxes: 3, minPlayers: 2, maxPlayers: 2 },
  sedang: { label: "Medium", size: 5, boxes: 4, minPlayers: 2, maxPlayers: 2 },
  besar: { label: "Large", size: 6, boxes: 5, minPlayers: 2, maxPlayers: 2 },
  trio: { label: "Trio", size: 7, boxes: 6, minPlayers: 3, maxPlayers: 3 },
  pesta: { label: "Party", size: 9, boxes: 8, minPlayers: 3, maxPlayers: 4 },
};
const DEFAULT_MODE = "sedang";

function modeCfg(mode) {
  return MODES[mode] || MODES[DEFAULT_MODE];
}

export class BdView {
  constructor({ send, getMe, onCelebrate }) {
    this.send = send;
    this.getMe = getMe;
    this.onCelebrate = onCelebrate;
    this.state = null;

    // Lobby
    this.lobby = document.getElementById("bd-lobby");
    this.lobbyPlayers = document.getElementById("bd-lobby-players");
    this.modeSelect = document.getElementById("bd-mode-select");
    this.modeNote = document.getElementById("bd-mode-note");
    this.botDifficultyEl = document.getElementById("bd-bot-difficulty");
    this.addBotBtn = document.getElementById("bd-add-bot");
    this.removeBotBtn = document.getElementById("bd-remove-bot");
    this.botNote = document.getElementById("bd-bot-note");
    this.startBtn = document.getElementById("bd-start");
    this.startNote = document.getElementById("bd-start-note");

    // Game
    this.gameEl = document.getElementById("bd-game");
    this.resultEl = document.getElementById("bd-result");
    this.resultKicker = this.resultEl.querySelector(".yz-result-kicker");
    this.resultTitle = document.getElementById("bd-result-title");
    this.resultSub = document.getElementById("bd-result-sub");
    this.againBtn = document.getElementById("bd-again");
    this.lobbyBtn = document.getElementById("bd-to-lobby");
    this.waitNote = document.getElementById("bd-wait");
    this.turnName = document.getElementById("bd-turn-name");
    this.turnBadge = document.getElementById("bd-turn-badge");
    this.playersEl = document.getElementById("bd-players");
    this.boardEl = document.getElementById("bd-board");
    this.hintEl = document.getElementById("bd-hint");

    this.startBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "bd_start" });
    });
    this.modeSelect.addEventListener("change", () => {
      if (this.isHost() && this.state?.phase === "lobby") {
        this.send({ type: "bd_mode", mode: this.modeSelect.value });
      }
    });
    this.addBotBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") {
        this.send({ type: "bd_add_bot", difficulty: this.botDifficultyEl.value });
      }
    });
    this.removeBotBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "bd_remove_bot" });
    });
    this.againBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "finished") this.send({ type: "bd_again" });
    });
    this.lobbyBtn.addEventListener("click", () => {
      if (this.isHost() && this.state && this.state.phase !== "lobby") this.send({ type: "bd_lobby" });
    });
  }

  get me() { return this.getMe(); }

  isHost() {
    return !!this.state && this.state.hostId === this.me;
  }

  isMyTurn(state = this.state) {
    return !!state && state.phase === "playing" && state.turnId === this.me;
  }

  handle(msg) {
    if (!msg || msg.game !== "boxdot") return;
    this.render(msg);
  }

  resetView() {
    this.state = null;
    this.lobby.hidden = false;
    this.gameEl.hidden = true;
    this.resultEl.hidden = true;
    this.boardEl.innerHTML = "";
    this.playersEl.innerHTML = "";
    this.lobbyPlayers.innerHTML = `<li class="empty">${t("Connecting...")}</li>`;
    this.turnName.textContent = t("Connecting...");
    this.turnBadge.textContent = t("Waiting");
    this.hintEl.textContent = t("Waiting for players...");
    this.startBtn.disabled = true;
    this.startNote.textContent = t("Connecting to the Box & Dot room...");
    this.addBotBtn.disabled = true;
    this.removeBotBtn.hidden = true;
    this.botDifficultyEl.disabled = true;
    this.botNote.textContent = t("Connecting...");
    this.modeSelect.disabled = true;
    this.modeSelect.value = DEFAULT_MODE;
    this.modeNote.textContent = t("Connecting...");
  }

  renderLanguage() {
    if (this.state) this.render(this.state);
    else this.resetView();
  }

  render(state) {
    const prev = this.state;
    this.state = state;
    const phase = state.phase;
    this.lobby.hidden = phase !== "lobby";
    this.gameEl.hidden = phase === "lobby";
    if (phase === "lobby") {
      this.renderLobby(state);
      return;
    }
    this.renderGame(state);
    if (!prev) return;
    if (phase === "playing" && prev.phase === "playing" && state.turnCount > prev.turnCount) {
      playSfx("pick");
    }
    if (phase === "finished" && prev.phase !== "finished") {
      const won = (state.winners || []).some((w) => w.id === this.me);
      playSfx(won ? "win" : "lose");
      if (won) this.onCelebrate?.();
    }
  }

  renderLobby(state) {
    const me = this.me;
    const hostId = state.hostId;
    const connected = [...(state.connected || [])];
    connected.sort((a, b) =>
      (Number(b.id === hostId) - Number(a.id === hostId)) ||
      (Number(!!a.isBot) - Number(!!b.isBot)) ||
      a.name.localeCompare(b.name)
    );
    const bot = connected.find((p) => p.isBot) || state.bot || null;
    const humans = connected.filter((p) => !p.isBot);
    const host = this.isHost();
    const cfg = modeCfg(state.mode);
    const botAllowed = cfg.minPlayers <= 2;
    const humansSeated = Math.min(humans.length, cfg.maxPlayers);
    const withBot = bot && botAllowed && humans.length === 1;
    const total = humansSeated + (withBot ? 1 : 0);

    this.lobbyPlayers.innerHTML = "";
    if (!connected.length) {
      this.lobbyPlayers.innerHTML = `<li class="empty">${t("No players yet.")}</li>`;
    } else {
      for (const p of connected) {
        const li = document.createElement("li");
        const name = document.createElement("span");
        name.className = "name";
        name.textContent = localizeName(p.name) + (p.id === me ? " " + t("(you)") : "");
        const right = document.createElement("span");
        right.className = "right";
        const badge = document.createElement("span");
        badge.className = "pts";
        badge.textContent = p.id === hostId ? t("host") : p.isBot ? t("bot") : t("ready");
        right.append(badge);
        li.append(name, right);
        this.lobbyPlayers.append(li);
      }
    }

    this.modeSelect.disabled = !host;
    if (state.mode) this.modeSelect.value = state.mode;
    const need = cfg.minPlayers === cfg.maxPlayers ? `${cfg.minPlayers}` : `${cfg.minPlayers}-${cfg.maxPlayers}`;
    this.modeNote.textContent = host
      ? t("{boxes}×{boxes} boxes ({size}×{size} dots) · needs {need} players · most boxes wins.", { boxes: cfg.boxes, size: cfg.size, need })
      : t("Only the host can change the mode.");

    this.botDifficultyEl.disabled = !host || !botAllowed || humans.length > 1;
    this.addBotBtn.disabled = !host || !botAllowed || humans.length > 1;
    this.addBotBtn.textContent = t(bot ? "Replace Bot" : "Add Bot");
    this.removeBotBtn.hidden = !host || !bot;
    this.removeBotBtn.disabled = !host || !bot;
    if (bot) this.botDifficultyEl.value = bot.difficulty || "medium";
    const botName = bot ? localizeName(bot.name) : "";
    if (!botAllowed) {
      this.botNote.textContent = t("Bots are only for 2-player modes; this mode needs human players.");
    } else if (humans.length > 1) {
      this.botNote.textContent = t("A bot can only be used when you are alone in the room.");
    } else if (bot) {
      this.botNote.textContent = t("{bot} is active. Pick a difficulty or remove it.", { bot: botName });
    } else {
      this.botNote.textContent = host ? t("Pick a difficulty and add a bot.") : t("Only the host can manage bots.");
    }

    const ready = total >= cfg.minPlayers;
    this.startBtn.disabled = !host || !ready;
    this.startBtn.textContent = host
      ? (withBot ? t("Start against {bot}", { bot: botName }) : t("Start ({players})", { players: t(humansSeated === 1 ? "{n} player" : "{n} players", { n: humansSeated }) }))
      : t("Waiting for the host");
    if (!host) {
      this.startNote.textContent = t("Only the host can start.");
    } else if (!ready) {
      const needText = cfg.minPlayers === cfg.maxPlayers ? `${cfg.minPlayers}` : `${cfg.minPlayers}-${cfg.maxPlayers}`;
      this.startNote.textContent = t("Mode {mode} needs {need} players (currently {humans}{bot}).", { mode: t(cfg.label), need: needText, humans: humans.length, bot: bot ? " + bot" : "" });
    } else if (withBot) {
      this.startNote.textContent = t("You are playing against {bot}. You move first.", { bot: botName });
    } else {
      const names = humans.slice(0, cfg.maxPlayers).map((p) => localizeName(p.name)).join(", ");
      const extra = humans.length > cfg.maxPlayers
        ? t(humans.length - cfg.maxPlayers === 1 ? " (+{n} spectator)" : " (+{n} spectators)", { n: humans.length - cfg.maxPlayers })
        : "";
      this.startNote.textContent = t("{names} play{extra}. Host moves first.", { names, extra });
    }
  }

  renderGame(state) {
    const me = this.me;
    const finished = state.phase === "finished";
    const draw = !!state.draw;
    const players = state.players || [];
    const current = players.find((p) => p.id === state.turnId) || null;
    const myTurn = this.isMyTurn(state);
    const seated = (state.seats || []).includes(me);
    const host = this.isHost();

    this.turnName.textContent = finished
      ? (draw ? t("Draw") : t("{name} wins", { name: localizeName(state.winner?.name || "Player") }))
      : current
        ? localizeName(current.name) + (current.id === me ? " " + t("(you)") : "")
        : "–";
    this.turnName.classList.toggle("my-turn", myTurn);
    this.turnBadge.textContent = finished ? t("Finished") : myTurn ? t("Your turn") : current?.isBot ? t("Bot turn") : t("Waiting");

    this.resultEl.hidden = !finished;
    if (finished) this.renderResult(state, host, draw);

    this.renderRoster(state, me);
    this.renderBoard(state, myTurn && !finished);

    if (finished) {
      this.hintEl.textContent = t("Round over. See the result above.");
    } else if (!seated) {
      this.hintEl.textContent = t("You are a spectator. The players above are competing.");
    } else if (myTurn) {
      const last = state.lastMove;
      this.hintEl.textContent = last?.kind === "edge" && last.by === me && last.boxes > 0
        ? t("You closed {n} boxes — move again! Click a line to draw it.", { n: last.boxes })
        : t("Click a dashed line to draw it. Close a box to score & move again.");
    } else if (current?.isBot) {
      this.hintEl.textContent = t("{name} is thinking...", { name: localizeName(current.name) });
    } else {
      this.hintEl.textContent = t("Waiting for {name}...", { name: localizeName(current?.name || "Player") });
    }
    if (finished && prev?.phase !== "finished") this.resultTitle.focus();
  }

  renderResult(state, host, draw) {
    const me = this.me;
    const duration = state.durationMs != null ? formatDuration(state.durationMs) : "";
    const won = !!state.winner && state.winner.id === me;
    const scores = state.players.map((p) => `${localizeName(p.name)}: ${state.scores?.[p.id] ?? 0}`).join(" · ");
    const winnerName = localizeName(state.winner?.name || "Player");
    this.resultKicker.textContent = won ? t("Congratulations!") : t("Game over");
    this.resultTitle.textContent = draw
      ? t("Draw! 🤝")
      : won ? t("You win! 🎉") : t("{name} wins", { name: winnerName });
    let why;
    if (draw) why = t("equal box scores");
    else if (state.winner?.reason === "forfeit") why = t("opponent disconnected");
    else why = t("{n} boxes", { n: state.winner?.score ?? 0 });
    this.resultSub.textContent = t("{drawOrName} — {why}{extra}. Scores: {scores}.", {
      drawOrName: draw ? t("Full board") : winnerName,
      why,
      extra: duration ? ` · ${duration}` : "",
      scores,
    });
    this.againBtn.hidden = !host;
    this.againBtn.disabled = !host;
    this.lobbyBtn.hidden = !host;
    this.lobbyBtn.disabled = !host;
    this.waitNote.hidden = host;
  }

  renderRoster(state, me) {
    this.playersEl.innerHTML = "";
    for (const p of state.players || []) {
      const li = document.createElement("li");
      li.className = `bd-player side-${p.side}`;
      const active = state.phase === "playing" && state.turnId === p.id;
      if (active) li.classList.add("active");
      const chip = document.createElement("span");
      chip.className = `bd-chip side-${p.side}`;
      chip.setAttribute("aria-hidden", "true");
      const name = document.createElement("span");
      name.className = "bd-pname";
      name.textContent = localizeName(p.name) + (p.id === me ? " " + t("(you)") : "");
      const score = document.createElement("span");
      score.className = "bd-score";
      const s = state.scores?.[p.id] ?? 0;
      score.textContent = t("{n} boxes", { n: s });
      score.title = t("{n} boxes owned", { n: s });
      li.append(chip, name, score);
      if (active) {
        const tag = document.createElement("span");
        tag.className = "bd-turn-tag";
        tag.textContent = t("turn");
        li.append(tag);
      }
      this.playersEl.appendChild(li);
    }
  }

  renderBoard(state, interactive) {
    const size = state.size || 5;      // dots per side
    const boxN = size - 1;              // boxes per side
    const hEdges = state.hEdges || [];
    const vEdges = state.vEdges || [];
    const boxes = state.boxes || [];
    const last = state.lastMove;
    this.boardEl.innerHTML = "";

    const field = document.createElement("div");
    field.className = "bd-field";
    const pct = (n) => `${(n / boxN) * 100}%`;

    // Boxes (behind edges)
    for (let r = 0; r < boxN; r++) {
      for (let c = 0; c < boxN; c++) {
        const bi = r * boxN + c;
        const ownerSide = boxes[bi] || 0;
        const el = document.createElement("div");
        el.className = `bd-box${ownerSide ? ` side-${ownerSide}` : ""}`;
        el.style.left = pct(c);
        el.style.top = pct(r);
        el.style.width = pct(1);
        el.style.height = pct(1);
        if (ownerSide) {
          const owner = (state.players || []).find((p) => p.side === ownerSide);
          el.setAttribute("aria-label", t("{name} owns box {row},{col}", { name: localizeName(owner?.name || "player"), row: r + 1, col: c + 1 }));
        }
        field.appendChild(el);
      }
    }

    // Edges: horizontal then vertical
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < boxN; c++) {
        const idx = r * boxN + c;
        const ownerSide = hEdges[idx] || 0;
        const el = document.createElement("button");
        el.type = "button";
        el.className = `bd-edge bd-edge-h${ownerSide ? ` side-${ownerSide}` : ""}`;
        if (last?.kind === "edge" && last.orient === "h" && last.r === r && last.c === c) el.classList.add("bd-last");
        el.style.left = pct(c);
        el.style.top = pct(r);
        el.style.width = pct(1);
        el.dataset.orient = "h";
        el.dataset.r = String(r);
        el.dataset.c = String(c);
        el.disabled = !(interactive && !ownerSide);
        if (interactive && !ownerSide) {
          el.classList.add("bd-edge-open");
          el.setAttribute("aria-label", t("Draw a horizontal line at row {row}, column {col}", { row: r + 1, col: c + 1 }));
          el.addEventListener("click", () => {
            if (this.isMyTurn()) this.send({ type: "bd_edge", orient: "h", r, c });
          });
        } else {
          el.tabIndex = -1;
        }
        field.appendChild(el);
      }
    }
    for (let r = 0; r < boxN; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        const ownerSide = vEdges[idx] || 0;
        const el = document.createElement("button");
        el.type = "button";
        el.className = `bd-edge bd-edge-v${ownerSide ? ` side-${ownerSide}` : ""}`;
        if (last?.kind === "edge" && last.orient === "v" && last.r === r && last.c === c) el.classList.add("bd-last");
        el.style.left = pct(c);
        el.style.top = pct(r);
        el.style.height = pct(1);
        el.dataset.orient = "v";
        el.dataset.r = String(r);
        el.dataset.c = String(c);
        el.disabled = !(interactive && !ownerSide);
        if (interactive && !ownerSide) {
          el.classList.add("bd-edge-open");
          el.setAttribute("aria-label", t("Draw a vertical line at row {row}, column {col}", { row: r + 1, col: c + 1 }));
          el.addEventListener("click", () => {
            if (this.isMyTurn()) this.send({ type: "bd_edge", orient: "v", r, c });
          });
        } else {
          el.tabIndex = -1;
        }
        field.appendChild(el);
      }
    }

    // Dots on top
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const dot = document.createElement("span");
        dot.className = "bd-node";
        dot.style.left = pct(c);
        dot.style.top = pct(r);
        dot.setAttribute("aria-hidden", "true");
        field.appendChild(dot);
      }
    }

    this.boardEl.appendChild(field);
  }
}

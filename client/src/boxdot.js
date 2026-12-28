import { playSfx } from "./sfx.js";

function formatDuration(ms) {
  const total = Math.max(0, Number(ms) || 0);
  if (total < 60000) return `${(total / 1000).toFixed(1)}s`;
  const mins = Math.floor(total / 60000);
  return `${mins}m ${Math.round((total % 60000) / 1000)}s`;
}

// Keep in sync with server BD_MODES (lobby preview only; server is authoritative).
const MODES = {
  kecil: { label: "Kecil", size: 4, boxes: 3, minPlayers: 2, maxPlayers: 2 },
  sedang: { label: "Sedang", size: 5, boxes: 4, minPlayers: 2, maxPlayers: 2 },
  besar: { label: "Besar", size: 6, boxes: 5, minPlayers: 2, maxPlayers: 2 },
  trio: { label: "Trio", size: 7, boxes: 6, minPlayers: 3, maxPlayers: 3 },
  pesta: { label: "Pesta", size: 9, boxes: 8, minPlayers: 3, maxPlayers: 4 },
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
    this.lobbyPlayers.innerHTML = `<li class="empty">Menghubungkan...</li>`;
    this.turnName.textContent = "Menghubungkan...";
    this.turnBadge.textContent = "Menunggu";
    this.hintEl.textContent = "Menunggu pemain...";
    this.startBtn.disabled = true;
    this.startNote.textContent = "Menghubungkan ke room Box & Dot...";
    this.addBotBtn.disabled = true;
    this.removeBotBtn.hidden = true;
    this.botDifficultyEl.disabled = true;
    this.botNote.textContent = "Menghubungkan...";
    this.modeSelect.disabled = true;
    this.modeSelect.value = DEFAULT_MODE;
    this.modeNote.textContent = "Menghubungkan...";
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
      this.lobbyPlayers.innerHTML = `<li class="empty">Belum ada pemain.</li>`;
    } else {
      for (const p of connected) {
        const li = document.createElement("li");
        const name = document.createElement("span");
        name.className = "name";
        name.textContent = p.name + (p.id === me ? " (kamu)" : "");
        const right = document.createElement("span");
        right.className = "right";
        const badge = document.createElement("span");
        badge.className = "pts";
        badge.textContent = p.id === hostId ? "host" : p.isBot ? "bot" : "siap";
        right.append(badge);
        li.append(name, right);
        this.lobbyPlayers.append(li);
      }
    }

    this.modeSelect.disabled = !host;
    if (state.mode) this.modeSelect.value = state.mode;
    const need = cfg.minPlayers === cfg.maxPlayers ? `${cfg.minPlayers}` : `${cfg.minPlayers}-${cfg.maxPlayers}`;
    this.modeNote.textContent = host
      ? `${cfg.boxes}×${cfg.boxes} kotak (${cfg.size}×${cfg.size} titik) · butuh ${need} pemain · kotak terbanyak menang.`
      : "Hanya host yang bisa mengubah mode.";

    this.botDifficultyEl.disabled = !host || !botAllowed || humans.length > 1;
    this.addBotBtn.disabled = !host || !botAllowed || humans.length > 1;
    this.addBotBtn.textContent = bot ? "Ganti Bot" : "Tambah Bot";
    this.removeBotBtn.hidden = !host || !bot;
    this.removeBotBtn.disabled = !host || !bot;
    if (bot) this.botDifficultyEl.value = bot.difficulty || "medium";
    if (!botAllowed) {
      this.botNote.textContent = "Bot hanya untuk mode 2 pemain; mode ini butuh pemain manusia.";
    } else if (humans.length > 1) {
      this.botNote.textContent = "Bot hanya bisa dipakai saat kamu sendirian di room.";
    } else if (bot) {
      this.botNote.textContent = `${bot.name} aktif. Pilih kesulitan atau hapus.`;
    } else {
      this.botNote.textContent = host ? "Pilih kesulitan dan tambahkan bot." : "Hanya host yang bisa mengatur bot.";
    }

    const ready = total >= cfg.minPlayers;
    this.startBtn.disabled = !host || !ready;
    this.startBtn.textContent = host
      ? (withBot ? `Mulai lawan ${bot.name}` : `Mulai (${humansSeated} pemain)`)
      : "Menunggu host";
    if (!host) {
      this.startNote.textContent = "Hanya host yang bisa memulai.";
    } else if (!ready) {
      const needText = cfg.minPlayers === cfg.maxPlayers ? `${cfg.minPlayers}` : `${cfg.minPlayers}-${cfg.maxPlayers}`;
      this.startNote.textContent = `Mode ${cfg.label} butuh ${needText} pemain (sekarang ${humans.length} manusia${bot ? " + bot" : ""}).`;
    } else if (withBot) {
      this.startNote.textContent = `Kamu melawan ${bot.name}. Kamu jalan pertama.`;
    } else {
      const names = humans.slice(0, cfg.maxPlayers).map((p) => p.name).join(", ");
      const extra = humans.length > cfg.maxPlayers ? ` (+${humans.length - cfg.maxPlayers} penonton)` : "";
      this.startNote.textContent = `${names} bermain${extra}. Host jalan pertama.`;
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
      ? (draw ? "Seri!" : `${state.winner?.name || "Pemain"} menang`)
      : current
        ? current.name + (current.id === me ? " (kamu)" : "")
        : "–";
    this.turnName.classList.toggle("my-turn", myTurn);
    this.turnBadge.textContent = finished ? "Selesai" : myTurn ? "Giliranmu" : current?.isBot ? "Bot jalan" : "Menunggu";

    this.resultEl.hidden = !finished;
    if (finished) this.renderResult(state, host, draw);

    this.renderRoster(state, me);
    this.renderBoard(state, myTurn && !finished);

    if (finished) {
      this.hintEl.textContent = "Ronde selesai. Lihat hasil di atas.";
    } else if (!seated) {
      this.hintEl.textContent = "Kamu penonton. Pemain di atas sedang bertanding.";
    } else if (myTurn) {
      const last = state.lastMove;
      this.hintEl.textContent = last?.kind === "edge" && last.by === me && last.boxes > 0
        ? `Kamu menutup ${last.boxes} kotak — jalan lagi! Klik garis untuk menarik garis.`
        : "Klik garis putus-putus untuk menarik garis. Tutup kotak untuk dapat poin & jalan lagi.";
    } else if (current?.isBot) {
      this.hintEl.textContent = `${current.name} sedang berpikir...`;
    } else {
      this.hintEl.textContent = `Menunggu ${current?.name || "pemain"}...`;
    }
  }

  renderResult(state, host, draw) {
    const me = this.me;
    const duration = state.durationMs != null ? formatDuration(state.durationMs) : "";
    const won = !!state.winner && state.winner.id === me;
    const scores = state.players.map((p) => `${p.name}: ${state.scores?.[p.id] ?? 0}`).join(" · ");
    this.resultKicker.textContent = won ? "Selamat!" : "Game selesai";
    this.resultTitle.textContent = draw
      ? "Seri! 🤝"
      : won ? "Kamu menang! 🎉" : `${state.winner?.name || "Pemain"} menang`;
    let why;
    if (draw) why = "skor kotak sama";
    else if (state.winner?.reason === "forfeit") why = "lawan terputus";
    else why = `${state.winner?.score ?? 0} kotak`;
    this.resultSub.textContent = `${draw ? "Papan penuh" : state.winner?.name || "Pemain"} — ${why}${duration ? ` · ${duration}` : ""}. Skor: ${scores}.`;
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
      name.textContent = p.name + (p.id === me ? " (kamu)" : "");
      const score = document.createElement("span");
      score.className = "bd-score";
      const s = state.scores?.[p.id] ?? 0;
      score.textContent = `${s} kotak`;
      score.title = `${s} kotak dimiliki`;
      li.append(chip, name, score);
      if (active) {
        const tag = document.createElement("span");
        tag.className = "bd-turn-tag";
        tag.textContent = "giliran";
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
          el.setAttribute("aria-label", `Kotak ${r + 1},${c + 1} milik ${owner?.name || "pemain"}`);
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
          el.setAttribute("aria-label", `Tarik garis horizontal baris ${r + 1} kolom ${c + 1}`);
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
          el.setAttribute("aria-label", `Tarik garis vertikal baris ${r + 1} kolom ${c + 1}`);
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

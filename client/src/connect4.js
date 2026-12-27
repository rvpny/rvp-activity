import { playSfx } from "./sfx.js";

const COLS = 7;
const ROWS = 6;

function formatDuration(ms) {
  const total = Math.max(0, Number(ms) || 0);
  if (total < 60000) return `${(total / 1000).toFixed(1)}s`;
  const mins = Math.floor(total / 60000);
  return `${mins}m ${Math.round((total % 60000) / 1000)}s`;
}

export class Connect4View {
  constructor({ send, getMe, onCelebrate }) {
    this.send = send;
    this.getMe = getMe;
    this.onCelebrate = onCelebrate;
    this.state = null;

    this.lobby = document.getElementById("c4-lobby");
    this.game = document.getElementById("c4-game");
    this.lobbyPlayers = document.getElementById("c4-lobby-players");
    this.botDifficultyEl = document.getElementById("c4-bot-difficulty");
    this.addBotBtn = document.getElementById("c4-add-bot");
    this.removeBotBtn = document.getElementById("c4-remove-bot");
    this.botNote = document.getElementById("c4-bot-note");
    this.startBtn = document.getElementById("c4-start");
    this.startNote = document.getElementById("c4-start-note");

    this.resultEl = document.getElementById("c4-result");
    this.resultKicker = this.resultEl.querySelector(".yz-result-kicker");
    this.resultTitle = document.getElementById("c4-result-title");
    this.resultSub = document.getElementById("c4-result-sub");
    this.againBtn = document.getElementById("c4-again");
    this.lobbyBtn = document.getElementById("c4-to-lobby");
    this.waitNote = document.getElementById("c4-wait");
    this.turnName = document.getElementById("c4-turn-name");
    this.turnBadge = document.getElementById("c4-turn-badge");
    this.playersEl = document.getElementById("c4-players");
    this.boardEl = document.getElementById("c4-board");
    this.hintEl = document.getElementById("c4-hint");

    this.startBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "c4_start" });
    });
    this.addBotBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") {
        this.send({ type: "c4_add_bot", difficulty: this.botDifficultyEl.value });
      }
    });
    this.removeBotBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "c4_remove_bot" });
    });
    this.againBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "finished") this.send({ type: "c4_again" });
    });
    this.lobbyBtn.addEventListener("click", () => {
      if (this.isHost() && this.state && this.state.phase !== "lobby") this.send({ type: "c4_lobby" });
    });
  }

  get me() {
    return this.getMe();
  }

  isHost() {
    return !!this.state && this.state.hostId === this.me;
  }

  canDrop(state = this.state) {
    return !!state && state.phase === "playing" && state.turnId === this.me;
  }

  handle(msg) {
    if (!msg || msg.game !== "connect4") return;
    this.render(msg);
  }

  resetView() {
    this.state = null;
    this.lobby.hidden = false;
    this.game.hidden = true;
    this.resultEl.hidden = true;
    this.boardEl.innerHTML = "";
    this.playersEl.innerHTML = "";
    this.lobbyPlayers.innerHTML = `<li class="empty">Menghubungkan...</li>`;
    this.turnName.textContent = "Menghubungkan...";
    this.turnBadge.textContent = "Menunggu";
    this.hintEl.textContent = "Menunggu pemain...";
    this.startBtn.disabled = true;
    this.startNote.textContent = "Menghubungkan ke room Empat Sejajar...";
    this.addBotBtn.disabled = true;
    this.removeBotBtn.hidden = true;
    this.botDifficultyEl.disabled = true;
    this.botNote.textContent = "Menghubungkan...";
  }

  render(state) {
    const prev = this.state;
    this.state = state;
    const phase = state.phase;
    this.lobby.hidden = phase !== "lobby";
    this.game.hidden = phase === "lobby";
    if (phase === "lobby") {
      this.renderLobby(state);
      return;
    }
    this.renderGame(state, prev);
    if (!prev) return;
    if (phase === "playing" && prev.phase === "playing" && state.moves > prev.moves) {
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
    connected.sort((a, b) => (Number(b.id === hostId) - Number(a.id === hostId))
      || (Number(!!a.isBot) - Number(!!b.isBot))
      || a.name.localeCompare(b.name));
    const bot = connected.find((p) => p.isBot) || state.bot || null;
    const humans = connected.filter((p) => !p.isBot);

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
        badge.textContent = p.id === hostId ? "host" : p.isBot ? `bot · ${p.name}` : "siap";
        right.append(badge);
        li.append(name, right);
        this.lobbyPlayers.append(li);
      }
    }

    const host = this.isHost();
    this.botDifficultyEl.disabled = !host;
    this.addBotBtn.disabled = !host;
    this.addBotBtn.textContent = bot ? "Ganti Bot" : "Tambah Bot";
    this.removeBotBtn.hidden = !host || !bot;
    this.removeBotBtn.disabled = !host || !bot;
    if (bot) this.botDifficultyEl.value = bot.difficulty || "medium";
    this.botNote.textContent = host
      ? (bot
        ? `${bot.name} aktif. Pilih kesulitan lalu Ganti Bot, atau hapus bot.`
        : "Pilih kesulitan lalu tambahkan bot ke room.")
      : "Hanya host yang bisa mengatur bot.";

    this.startBtn.disabled = !host;
    this.startBtn.textContent = host
      ? (bot ? "Mulai lawan Bot" : `Mulai (${humans.length} pemain)`)
      : "Menunggu host";
    if (!host) {
      this.startNote.textContent = bot
        ? `${bot.name} ikut bermain. Hanya host yang bisa memulai.`
        : "Hanya host yang bisa memulai.";
    } else if (bot) {
      this.startNote.textContent = humans.length > 1
        ? `Kamu melawan ${bot.name}; ${humans.length - 1} pemain lain jadi penonton.`
        : `Kamu melawan ${bot.name}. Kamu jalan pertama.`;
    } else if (humans.length <= 1) {
      this.startNote.textContent = "Butuh 2 pemain, atau tambah bot untuk main sendiri.";
    } else if (humans.length === 2) {
      this.startNote.textContent = `${humans[0].name} melawan ${humans[1].name}. Kamu jalan pertama.`;
    } else {
      this.startNote.textContent = `${humans[0].name} melawan ${humans[1].name}; ${humans.length - 2} pemain lain jadi penonton.`;
    }
  }

  renderGame(state, prev) {
    const me = this.me;
    const finished = state.phase === "finished";
    const players = state.players || [];
    const current = players.find((p) => p.id === state.turnId) || null;
    const myTurn = this.canDrop(state);
    const seated = (state.seats || []).includes(me);
    const host = this.isHost();

    this.turnName.textContent = finished
      ? (state.draw ? "Seri" : `${state.winner?.name || "Pemain"} menang`)
      : current
        ? current.name + (current.id === me ? " (kamu)" : "")
        : "–";
    this.turnName.classList.toggle("my-turn", myTurn);
    this.turnBadge.textContent = finished
      ? "Selesai"
      : myTurn ? "Giliranmu" : current?.isBot ? "Bot jalan" : "Menunggu";

    this.resultEl.hidden = !finished;
    if (finished) this.renderResult(state, host);

    this.renderRoster(state, me);
    this.renderBoard(state, myTurn && !finished);

    if (finished) {
      this.hintEl.textContent = "Ronde selesai. Lihat hasil dan tombol di atas.";
    } else if (!seated) {
      this.hintEl.textContent = "Kamu penonton. Dua pemain di atas sedang bertanding.";
    } else if (myTurn) {
      this.hintEl.textContent = "Pilih kolom untuk menjatuhkan kepingmu.";
    } else if (current?.isBot) {
      this.hintEl.textContent = `${current.name} sedang berpikir...`;
    } else {
      this.hintEl.textContent = `Menunggu ${current?.name || "pemain"} menjatuhkan keping...`;
    }
  }

  renderResult(state, host) {
    const me = this.me;
    const duration = state.durationMs != null ? formatDuration(state.durationMs) : "";
    if (state.draw) {
      this.resultKicker.textContent = "Papan penuh";
      this.resultTitle.textContent = "Seri! 🤝";
      this.resultSub.textContent = `Tidak ada yang menyusun empat sejajar${duration ? ` · ${duration}` : ""}.`;
    } else {
      const winner = state.winner;
      const won = !!winner && winner.id === me;
      this.resultKicker.textContent = won ? "Selamat!" : "Game selesai";
      this.resultTitle.textContent = won ? "Kamu menang! 🎉" : `${winner?.name || "Pemain"} menang`;
      const why = winner?.reason === "forfeit"
        ? "menang karena lawan terputus"
        : "menyusun empat sejajar";
      this.resultSub.textContent = `${winner?.name || "Pemain"} ${why}${duration ? ` · ${duration}` : ""}.`;
    }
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
      li.className = `c4-player disc-${p.disc}`;
      const active = state.phase === "playing" && state.turnId === p.id;
      if (active) li.classList.add("active");
      const disc = document.createElement("span");
      disc.className = `c4-disc disc-${p.disc}`;
      disc.setAttribute("aria-hidden", "true");
      const name = document.createElement("span");
      name.className = "c4-pname";
      name.textContent = p.name + (p.id === me ? " (kamu)" : "");
      li.append(disc, name);
      if (active) {
        const tag = document.createElement("span");
        tag.className = "c4-turn-tag";
        tag.textContent = "giliran";
        li.append(tag);
      }
      this.playersEl.append(li);
    }
  }

  renderBoard(state, interactive) {
    const active = document.activeElement;
    const focusCol = active && active.classList && active.classList.contains("c4-col")
      ? active.dataset.col
      : null;
    const win = new Set(state.winningLine || []);
    const lastCell = state.lastMove?.cell;
    this.boardEl.innerHTML = "";

    for (let c = 0; c < COLS; c++) {
      const full = state.board?.[c] !== 0;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "c4-col";
      btn.dataset.col = String(c);
      btn.disabled = !interactive || full;
      btn.setAttribute("aria-label", `Kolom ${c + 1}${full ? ", penuh" : ": jatuhkan keping"}`);
      btn.title = full ? `Kolom ${c + 1} penuh` : `Jatuhkan keping di kolom ${c + 1}`;
      if (interactive && !full) {
        btn.addEventListener("click", () => {
          if (this.canDrop()) this.send({ type: "c4_drop", column: c });
        });
      }
      for (let r = 0; r < ROWS; r++) {
        const idx = r * COLS + c;
        const disc = state.board?.[idx] || 0;
        const cell = document.createElement("span");
        cell.className = "c4-cell";
        if (disc) cell.classList.add(`disc-${disc}`);
        if (win.has(idx)) cell.classList.add("win");
        if (lastCell === idx) cell.classList.add("last");
        cell.setAttribute("aria-hidden", "true");
        btn.append(cell);
      }
      this.boardEl.append(btn);
    }

    if (focusCol != null) {
      const next = this.boardEl.querySelector(`.c4-col[data-col="${focusCol}"]`);
      if (next && !next.disabled) next.focus();
    }
  }
}

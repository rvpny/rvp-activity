import { playSfx } from "./sfx.js";

function formatDuration(ms) {
  const total = Math.max(0, Number(ms) || 0);
  if (total < 60000) return `${(total / 1000).toFixed(1)}s`;
  const mins = Math.floor(total / 60000);
  return `${mins}m ${Math.round((total % 60000) / 1000)}s`;
}

export class BarrierView {
  constructor({ send, getMe, onCelebrate }) {
    this.send = send;
    this.getMe = getMe;
    this.onCelebrate = onCelebrate;
    this.state = null;
    this.interactive = false;
    this.mode = "move"; // "move" | "wall"
    this.wallOrient = "h";

    // Lobby
    this.lobby = document.getElementById("br-lobby");
    this.lobbyPlayers = document.getElementById("br-lobby-players");
    this.modeSelect = document.getElementById("br-mode-select");
    this.modeNote = document.getElementById("br-mode-note");
    this.botDifficultyEl = document.getElementById("br-bot-difficulty");
    this.addBotBtn = document.getElementById("br-add-bot");
    this.removeBotBtn = document.getElementById("br-remove-bot");
    this.botNote = document.getElementById("br-bot-note");
    this.startBtn = document.getElementById("br-start");
    this.startNote = document.getElementById("br-start-note");

    // Game
    this.gameEl = document.getElementById("br-game");
    this.resultEl = document.getElementById("br-result");
    this.resultKicker = this.resultEl.querySelector(".yz-result-kicker");
    this.resultTitle = document.getElementById("br-result-title");
    this.resultSub = document.getElementById("br-result-sub");
    this.againBtn = document.getElementById("br-again");
    this.lobbyBtn = document.getElementById("br-to-lobby");
    this.waitNote = document.getElementById("br-wait");
    this.turnName = document.getElementById("br-turn-name");
    this.turnBadge = document.getElementById("br-turn-badge");
    this.playersEl = document.getElementById("br-players");
    this.boardEl = document.getElementById("br-board");
    this.hintEl = document.getElementById("br-hint");
    this.modeBtnMove = document.getElementById("br-mode-move");
    this.modeBtnWall = document.getElementById("br-mode-wall");
    this.wallBtnH = document.getElementById("br-wall-h");
    this.wallBtnV = document.getElementById("br-wall-v");

    this.startBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "br_start" });
    });
    this.modeSelect.addEventListener("change", () => {
      if (this.isHost() && this.state?.phase === "lobby") {
        this.send({ type: "br_mode", mode: this.modeSelect.value });
      }
    });
    this.addBotBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") {
        this.send({ type: "br_add_bot", difficulty: this.botDifficultyEl.value });
      }
    });
    this.removeBotBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "br_remove_bot" });
    });
    this.againBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "finished") this.send({ type: "br_again" });
    });
    this.lobbyBtn.addEventListener("click", () => {
      if (this.isHost() && this.state && this.state.phase !== "lobby") this.send({ type: "br_lobby" });
    });
    this.modeBtnMove?.addEventListener("click", () => {
      this.mode = "move";
      this.syncModeButtons();
      this.renderBoard(this.state, this.interactive);
    });
    this.modeBtnWall?.addEventListener("click", () => {
      this.mode = "wall";
      this.syncModeButtons();
      this.renderBoard(this.state, this.interactive);
    });
    this.wallBtnH?.addEventListener("click", () => { this.wallOrient = "h"; this.syncWallButtons(); this.renderBoard(this.state, this.interactive); });
    this.wallBtnV?.addEventListener("click", () => { this.wallOrient = "v"; this.syncWallButtons(); this.renderBoard(this.state, this.interactive); });
  }

  get me() { return this.getMe(); }

  isHost() {
    return !!this.state && this.state.hostId === this.me;
  }

  isMyTurn(state = this.state) {
    return !!state && state.phase === "playing" && state.turnId === this.me;
  }

  handle(msg) {
    if (!msg || msg.game !== "barrier") return;
    this.render(msg);
  }

  resetView() {
    this.state = null;
    this.interactive = false;
    this.mode = "move";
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
    this.startNote.textContent = "Menghubungkan ke room Barrier...";
    this.addBotBtn.disabled = true;
    this.removeBotBtn.hidden = true;
    this.botDifficultyEl.disabled = true;
    this.botNote.textContent = "Menghubungkan...";
    this.modeSelect.disabled = true;
    this.modeSelect.value = "cepat";
    this.modeNote.textContent = "Menghubungkan...";
  }

  syncModeButtons() {
    if (!this.modeBtnMove || !this.modeBtnWall) return;
    this.modeBtnMove.classList.toggle("active", this.mode === "move");
    this.modeBtnWall.classList.toggle("active", this.mode === "wall");
  }

  syncWallButtons() {
    if (!this.wallBtnH || !this.wallBtnV) return;
    this.wallBtnH.classList.toggle("active", this.wallOrient === "h");
    this.wallBtnV.classList.toggle("active", this.wallOrient === "v");
  }

  render(state) {
    const prev = this.state;
    this.state = state;
    this.interactive = this.isMyTurn(state);
    const phase = state.phase;
    this.lobby.hidden = phase !== "lobby";
    this.gameEl.hidden = phase === "lobby";
    if (phase === "lobby") {
      this.renderLobby(state);
      return;
    }
    this.renderGame(state, prev);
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

    // Mode select — always editable by host
    this.modeSelect.disabled = !host;
    if (state.mode) this.modeSelect.value = state.mode;
    const m = state.mode || "cepat";
    const size = m === "cepat" ? 7 : 9;
    const walls = m === "cepat" ? 6 : 10;
    this.modeNote.textContent = host
      ? `Papan ${size}×${size}, ${walls} penghalang per pemain.`
      : "Hanya host yang bisa mengubah mode.";

    this.botDifficultyEl.disabled = !host;
    this.addBotBtn.disabled = !host;
    this.addBotBtn.textContent = bot ? "Ganti Bot" : "Tambah Bot";
    this.removeBotBtn.hidden = !host || !bot;
    this.removeBotBtn.disabled = !host || !bot;
    if (bot) this.botDifficultyEl.value = bot.difficulty || "medium";
    this.botNote.textContent = host
      ? (bot ? `${bot.name} aktif. Pilih kesulitan atau hapus.` : "Pilih kesulitan dan tambahkan bot.")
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
    } else if (humans.length === 1) {
      this.startNote.textContent = "Butuh 2 pemain, atau tambah bot untuk main sendiri.";
    } else if (humans.length >= 2) {
      this.startNote.textContent = `${humans[0].name} melawan ${humans[1].name}. Host jalan pertama.`;
    }
  }

  renderGame(state, prev) {
    const me = this.me;
    const finished = state.phase === "finished";
    const players = state.players || [];
    const current = players.find((p) => p.id === state.turnId) || null;
    const myTurn = this.isMyTurn(state);
    const seated = (state.seats || []).includes(me);
    const host = this.isHost();

    this.turnName.textContent = finished
      ? `${state.winner?.name || "Pemain"} menang`
      : current
        ? current.name + (current.id === me ? " (kamu)" : "")
        : "–";
    this.turnName.classList.toggle("my-turn", myTurn);
    this.turnBadge.textContent = finished ? "Selesai" : myTurn ? "Giliranmu" : current?.isBot ? "Bot jalan" : "Menunggu";

    this.resultEl.hidden = !finished;
    if (finished) this.renderResult(state, host);

    this.renderRoster(state, me);
    this.renderBoard(state, myTurn && !finished);

    this.syncModeButtons();
    this.syncWallButtons();

    const wallsLeft = state.wallsLeft?.[me] ?? 0;
    const canPlace = myTurn && wallsLeft > 0;
    this.modeBtnWall.disabled = !canPlace;
    if (!canPlace && this.mode === "wall") {
      this.mode = "move";
      this.syncModeButtons();
    }

    if (finished) {
      this.hintEl.textContent = "Ronde selesai. Lihat hasil di atas.";
    } else if (!seated) {
      this.hintEl.textContent = "Kamu penonton. Dua pemain di atas sedang bertanding.";
    } else if (myTurn) {
      this.hintEl.textContent = this.mode === "move"
        ? "Klik kotak tujuan untuk melangkah."
        : `Klik celah antar kotak untuk pasang penghalang (sisa ${wallsLeft}).`;
    } else if (current?.isBot) {
      this.hintEl.textContent = `${current.name} sedang berpikir...`;
    } else {
      this.hintEl.textContent = `Menunggu ${current?.name || "pemain"}...`;
    }
  }

  renderResult(state, host) {
    const me = this.me;
    const duration = state.durationMs != null ? formatDuration(state.durationMs) : "";
    const won = !!state.winner && state.winner.id === me;
    this.resultKicker.textContent = won ? "Selamat!" : "Game selesai";
    this.resultTitle.textContent = won ? "Kamu menang! 🎉" : `${state.winner?.name || "Pemain"} menang`;
    const why = state.winner?.reason === "forfeit" ? "lawan terputus" : "mencapai sisi lawan";
    this.resultSub.textContent = `${state.winner?.name || "Pemain"} ${why}${duration ? ` · ${duration}` : ""}.`;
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
      li.className = `br-player side-${p.side}`;
      const active = state.phase === "playing" && state.turnId === p.id;
      if (active) li.classList.add("active");
      const side = document.createElement("span");
      side.className = `br-side side-${p.side}`;
      const name = document.createElement("span");
      name.className = "br-pname";
      name.textContent = p.name + (p.id === me ? " (kamu)" : "");
      const walls = document.createElement("span");
      walls.className = "br-walls-left";
      const left = state.wallsLeft?.[p.id] ?? 0;
      walls.textContent = left;
      walls.title = `${left} penghalang tersisa`;
      li.append(side, name, walls);
      if (active) {
        const tag = document.createElement("span");
        tag.className = "br-turn-tag";
        tag.textContent = "giliran";
        li.append(tag);
      }
      this.playersEl.appendChild(li);
    }
  }

  renderBoard(state, interactive) {
    const size = state.size || 7;
    this.boardEl.innerHTML = "";

    // Build the cell map
    const cellMap = {};
    if (state.positions) {
      for (const [id, pos] of Object.entries(state.positions)) {
        cellMap[`${pos.r},${pos.c}`] = id;
      }
    }
    const me = this.me;
    const wallsLeft = (state.wallsLeft?.[me] ?? 0) > 0;
    const wallSlots = size - 1;
    const vBase = wallSlots * wallSlots;
    const wallMode = interactive && this.mode === "wall" && wallsLeft;
    const legalMoves = (interactive && this.mode === "move") ? this._legalMoves(state) : [];
    const cell = 100 / size;
    const slotFrom = (orient, r, c) => {
      const el = document.createElement("button");
      el.type = "button";
      const idx = (orient === "h" ? 0 : vBase) + r * wallSlots + c;
      const placed = state.walls?.[idx] === 1;
      el.className = `br-wall-slot br-wall-${orient}${placed ? " placed" : ""}`;
      el.dataset.orient = orient;
      el.dataset.r = String(r);
      el.dataset.c = String(c);
      el.disabled = true;
      if (orient === "h") {
        // Groove between row r and r+1, spanning col c..c+1
        el.style.left = `${c * cell}%`;
        el.style.top = `${(r + 1) * cell}%`;
        el.style.width = `${2 * cell}%`;
      } else {
        // Groove between col c and c+1, spanning row r..r+1
        el.style.left = `${(c + 1) * cell}%`;
        el.style.top = `${r * cell}%`;
        el.style.height = `${2 * cell}%`;
      }
      const canPlace = wallMode && !placed && this.wallOrient === orient;
      if (canPlace) {
        el.disabled = false;
        el.classList.add("br-wall-can");
        el.title = orient === "h" ? "Pasang penghalang horizontal" : "Pasang penghalang vertikal";
        el.setAttribute("aria-label", `Pasang penghalang ${orient === "h" ? "horizontal" : "vertikal"} di baris ${r + 1} kolom ${c + 1}`);
        el.addEventListener("click", () => {
          if (this.canAct()) this.send({ type: "br_wall", orient, r, c });
        });
      } else if (placed) {
        el.title = orient === "h" ? "Penghalang horizontal" : "Penghalang vertikal";
      } else {
        el.tabIndex = -1;
      }
      return el;
    };

    const frag = document.createDocumentFragment();

    // Grid
    const grid = document.createElement("div");
    grid.className = "br-grid";
    grid.style.gridTemplateColumns = `repeat(${size}, minmax(0, 1fr))`;
    grid.style.gridTemplateRows = `repeat(${size}, minmax(0, 1fr))`;

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const node = document.createElement("div");
        node.className = "br-cell";
        node.dataset.r = String(r);
        node.dataset.c = String(c);

        const occupant = cellMap[`${r},${c}`];
        if (occupant) {
          const p = state.players?.find((pl) => pl.id === occupant);
          if (p) {
            node.classList.add(`pawn-${p.side}`);
            node.setAttribute("aria-label", `${p.name} di (${r + 1},${c + 1})`);
          }
        }

        if (interactive && this.mode === "move" && !occupant && legalMoves.some((m) => m.r === r && m.c === c)) {
          node.classList.add("br-move-ok");
          node.setAttribute("role", "button");
          node.setAttribute("tabindex", "0");
          node.setAttribute("aria-label", `Jalan ke baris ${r + 1} kolom ${c + 1}`);
          node.addEventListener("click", () => {
            if (this.canAct()) this.send({ type: "br_move", to: { r, c } });
          });
        }

        grid.appendChild(node);
      }
    }
    frag.appendChild(grid);

    // Wall overlay (placed walls + clickable grooves)
    const wallWrap = document.createElement("div");
    wallWrap.className = "br-walls-layer";
    for (let r = 0; r < wallSlots; r++) {
      for (let c = 0; c < wallSlots; c++) {
        wallWrap.appendChild(slotFrom("h", r, c));
        wallWrap.appendChild(slotFrom("v", r, c));
      }
    }
    frag.appendChild(wallWrap);

    this.boardEl.appendChild(frag);
  }

  _legalMoves(state) {
    if (!state || !state.positions || !state.seats || !this.me) return [];
    // Client-side preview: compute the 4-direction + jump moves from the client's pawn
    const size = state.size || 7;
    const pos = state.positions[this.me];
    if (!pos) return [];
    const oppId = state.seats.find((s) => s !== this.me);
    const opp = oppId ? state.positions[oppId] : null;
    const moves = [];
    const inside = (r, c) => r >= 0 && r < size && c >= 0 && c < size;

    // Check edge blocked (simplified — uses server for validation)
    const blocked = (r1, c1, r2, c2) => {
      const idx = (r1, c1, r2, c2) => {
        if (r1 === r2) { // horizontal move
          const c = Math.min(c1, c2);
          const idx2 = r1 * (size - 1) + c;
          return state.walls?.[idx2] === 1;
        } else { // vertical move
          const vBase = (size - 1) * (size - 1);
          const r = Math.min(r1, r2);
          const idx2 = vBase + r * (size - 1) + c1;
          return state.walls?.[idx2] === 1;
        }
      };
      return idx(r1, c1, r2, c2);
    };

    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = pos.r + dr;
      const nc = pos.c + dc;
      if (!inside(nr, nc) || (opp && opp.r === nr && opp.c === nc)) continue;
      if (!blocked(pos.r, pos.c, nr, nc)) moves.push({ r: nr, c: nc });
    }
    return moves;
  }

  canAct() {
    return this.isMyTurn(this.state) && this.state.phase === "playing";
  }
}

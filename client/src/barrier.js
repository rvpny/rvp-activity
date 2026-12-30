import { playSfx } from "./sfx.js";
import { localizeName, t } from "./i18n.js";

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
    this.lobbyPlayers.innerHTML = `<li class="empty">${t("Connecting...")}</li>`;
    this.turnName.textContent = t("Connecting...");
    this.turnBadge.textContent = t("Waiting");
    this.modeBtnWall.textContent = t("🧱 Barrier");
    this.hintEl.textContent = t("Waiting for players...");
    this.startBtn.disabled = true;
    this.startNote.textContent = t("Connecting to the Barrier room...");
    this.addBotBtn.disabled = true;
    this.removeBotBtn.hidden = true;
    this.botDifficultyEl.disabled = true;
    this.botNote.textContent = t("Connecting...");
    this.modeSelect.disabled = true;
    this.modeSelect.value = "cepat";
    this.modeNote.textContent = t("Connecting...");
  }

  renderLanguage() {
    if (this.state) this.render(this.state);
    else this.resetView();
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
        badge.textContent = p.id === hostId ? t("host") : p.isBot ? t("bot · {name}", { name: localizeName(p.name) }) : t("ready");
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
      ? t("Board {size}×{size}, {walls} barriers per player.", { size, walls })
      : t("Only the host can change the mode.");

    this.botDifficultyEl.disabled = !host;
    this.addBotBtn.disabled = !host;
    this.addBotBtn.textContent = t(bot ? "Replace Bot" : "Add Bot");
    this.removeBotBtn.hidden = !host || !bot;
    this.removeBotBtn.disabled = !host || !bot;
    if (bot) this.botDifficultyEl.value = bot.difficulty || "medium";
    const botName = bot ? localizeName(bot.name) : "";
    this.botNote.textContent = host
      ? (bot ? t("{bot} is active. Pick a difficulty or remove it.", { bot: botName }) : t("Pick a difficulty and add a bot."))
      : t("Only the host can manage bots.");

    this.startBtn.disabled = !host;
    this.startBtn.textContent = host
      ? (bot ? t("Start against Bot") : t("Start ({players})", { players: t(humans.length === 1 ? "{n} player" : "{n} players", { n: humans.length }) }))
      : t("Waiting for the host");
    if (!host) {
      this.startNote.textContent = bot
        ? t("{bot} is playing too. Only the host can start.", { bot: botName })
        : t("Only the host can start.");
    } else if (bot) {
      const rest = humans.length - 1;
      this.startNote.textContent = rest > 0
        ? t(rest === 1 ? "You are playing against {bot}; {n} other player is a spectator." : "You are playing against {bot}; {n} other players are spectators.", { bot: botName, n: rest })
        : t("You are playing against {bot}. You move first.", { bot: botName });
    } else if (humans.length === 1) {
      this.startNote.textContent = t("Need 2 players, or add a bot to play solo.");
    } else if (humans.length >= 2) {
      this.startNote.textContent = t("{p1} vs {p2}. Host moves first.", { p1: localizeName(humans[0].name), p2: localizeName(humans[1].name) });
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
      ? t("{name} wins", { name: localizeName(state.winner?.name || "Player") })
      : current
        ? localizeName(current.name) + (current.id === me ? " " + t("(you)") : "")
        : "–";
    this.turnName.classList.toggle("my-turn", myTurn);
    this.turnBadge.textContent = finished ? t("Finished") : myTurn ? t("Your turn") : current?.isBot ? t("Bot turn") : t("Waiting");

    this.resultEl.hidden = !finished;
    if (finished) this.renderResult(state, host);

    this.renderRoster(state, me);
    this.renderBoard(state, myTurn && !finished);

    this.syncModeButtons();
    this.syncWallButtons();

    const wallsLeft = state.wallsLeft?.[me] ?? 0;
    this.modeBtnWall.textContent = t("🧱 Barrier ({n})", { n: wallsLeft });
    const canPlace = myTurn && wallsLeft > 0;
    this.modeBtnWall.disabled = !canPlace;
    if (!canPlace && this.mode === "wall") {
      this.mode = "move";
      this.syncModeButtons();
    }

    if (finished) {
      this.hintEl.textContent = t("Round over. See the result above.");
    } else if (!seated) {
      this.hintEl.textContent = t("You are a spectator. The two players above are competing.");
    } else if (myTurn) {
      this.hintEl.textContent = this.mode === "move"
        ? t("Click a target square to move.")
        : t("Click a gap between squares to place a barrier ({n} left).", { n: wallsLeft });
    } else if (current?.isBot) {
      this.hintEl.textContent = t("{name} is thinking...", { name: localizeName(current.name) });
    } else {
      this.hintEl.textContent = t("Waiting for {name}...", { name: localizeName(current?.name || "Player") });
    }
  }

  renderResult(state, host) {
    const me = this.me;
    const duration = state.durationMs != null ? formatDuration(state.durationMs) : "";
    const won = !!state.winner && state.winner.id === me;
    const name = localizeName(state.winner?.name || "Player");
    this.resultKicker.textContent = won ? t("Congratulations!") : t("Game over");
    this.resultTitle.textContent = won ? t("You win! 🎉") : t("{name} wins", { name });
    const why = state.winner?.reason === "forfeit" ? t("opponent disconnected") : t("reached the opponent's side");
    this.resultSub.textContent = t("{name} {reason}{extra}.", { name, reason: why, extra: duration ? ` · ${duration}` : "" });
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
      name.textContent = localizeName(p.name) + (p.id === me ? " " + t("(you)") : "");
      const walls = document.createElement("span");
      walls.className = "br-walls-left";
      const left = state.wallsLeft?.[p.id] ?? 0;
      walls.textContent = t("🧱 {n} left", { n: left });
      walls.title = t("{n} barriers left", { n: left });
      li.append(side, name, walls);
      if (active) {
        const tag = document.createElement("span");
        tag.className = "br-turn-tag";
        tag.textContent = t("turn");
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
        el.title = orient === "h" ? t("Place a horizontal barrier") : t("Place a vertical barrier");
        el.setAttribute("aria-label", t("Place a {orient} barrier at row {row}, column {col}", { orient: t(orient === "h" ? "horizontal" : "vertical"), row: r + 1, col: c + 1 }));
        el.addEventListener("click", () => {
          if (this.canAct()) this.send({ type: "br_wall", orient, r, c });
        });
      } else if (placed) {
        el.title = orient === "h" ? t("Horizontal barrier") : t("Vertical barrier");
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
            node.setAttribute("aria-label", t("{name} at ({row},{col})", { name: localizeName(p.name), row: r + 1, col: c + 1 }));
          }
        }

        if (interactive && this.mode === "move" && !occupant && legalMoves.some((m) => m.r === r && m.c === c)) {
          node.classList.add("br-move-ok");
          node.setAttribute("role", "button");
          node.setAttribute("tabindex", "0");
          node.setAttribute("aria-label", t("Move to row {row}, column {col}", { row: r + 1, col: c + 1 }));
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

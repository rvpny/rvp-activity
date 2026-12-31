import { playSfx } from "./sfx.js";
import { localizeName, t } from "./i18n.js";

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
    this.lobbyPlayers.innerHTML = `<li class="empty">${t("Connecting...")}</li>`;
    this.turnName.textContent = t("Connecting...");
    this.turnBadge.textContent = t("Waiting");
    this.hintEl.textContent = t("Waiting for players...");
    this.startBtn.disabled = true;
    this.startNote.textContent = t("Connecting to the Connect Four room...");
    this.addBotBtn.disabled = true;
    this.removeBotBtn.hidden = true;
    this.botDifficultyEl.disabled = true;
    this.botNote.textContent = t("Connecting...");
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

    const host = this.isHost();
    this.botDifficultyEl.disabled = !host;
    this.addBotBtn.disabled = !host;
    this.addBotBtn.textContent = t(bot ? "Replace Bot" : "Add Bot");
    this.removeBotBtn.hidden = !host || !bot;
    this.removeBotBtn.disabled = !host || !bot;
    if (bot) this.botDifficultyEl.value = bot.difficulty || "medium";
    const botName = bot ? localizeName(bot.name) : "";
    this.botNote.textContent = host
      ? (bot
        ? t("{bot} is active. Pick a difficulty then Replace Bot, or remove the bot.", { bot: botName })
        : t("Pick a difficulty and add a bot to the room."))
      : t("Only the host can manage bots.");

    this.startBtn.disabled = !host;
    this.startBtn.textContent = host
      ? (bot ? t("Start against Bot") : t("Start ({players})", { players: t(humans.length === 1 ? "{n} player" : "{n} players", { n: humans.length }) }))
      : t("Waiting for the host");
    const others = humans.length - 1;
    if (!host) {
      this.startNote.textContent = bot
        ? t("{bot} is playing too. Only the host can start.", { bot: botName })
        : t("Only the host can start.");
    } else if (bot) {
      this.startNote.textContent = humans.length > 1
        ? t(others === 1 ? "You are playing against {bot}; {n} other player is a spectator." : "You are playing against {bot}; {n} other players are spectators.", { bot: botName, n: others })
        : t("You are playing against {bot}. You move first.", { bot: botName });
    } else if (humans.length <= 1) {
      this.startNote.textContent = t("Need 2 players, or add a bot to play solo.");
    } else if (humans.length === 2) {
      this.startNote.textContent = t("{p1} vs {p2}. You move first.", { p1: localizeName(humans[0].name), p2: localizeName(humans[1].name) });
    } else {
      const rest = humans.length - 2;
      this.startNote.textContent = t(rest === 1 ? "{p1} vs {p2}; {n} other player is a spectator." : "{p1} vs {p2}; {n} other players are spectators.", {
        p1: localizeName(humans[0].name),
        p2: localizeName(humans[1].name),
        n: rest,
      });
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
      ? (state.draw ? t("Draw") : t("{name} wins", { name: localizeName(state.winner?.name || "Player") }))
      : current
        ? localizeName(current.name) + (current.id === me ? " " + t("(you)") : "")
        : "–";
    this.turnName.classList.toggle("my-turn", myTurn);
    this.turnBadge.textContent = finished
      ? t("Finished")
      : myTurn ? t("Your turn") : current?.isBot ? t("Bot turn") : t("Waiting");

    this.resultEl.hidden = !finished;
    if (finished) this.renderResult(state, host);

    this.renderRoster(state, me);
    this.renderBoard(state, myTurn && !finished);

    if (finished) {
      this.hintEl.textContent = t("Round over. See the result and buttons above.");
    } else if (!seated) {
      this.hintEl.textContent = t("You are a spectator. The two players above are competing.");
    } else if (myTurn) {
      this.hintEl.textContent = t("Pick a column to drop your disc.");
    } else if (current?.isBot) {
      this.hintEl.textContent = t("{name} is thinking...", { name: localizeName(current.name) });
    } else {
      this.hintEl.textContent = t("Waiting for {name} to drop a disc...", { name: localizeName(current?.name || "Player") });
    }
    if (finished && prev?.phase !== "finished") this.resultTitle.focus();
  }

  renderResult(state, host) {
    const me = this.me;
    const duration = state.durationMs != null ? formatDuration(state.durationMs) : "";
    const extra = duration ? ` · ${duration}` : "";
    if (state.draw) {
      this.resultKicker.textContent = t("Full board");
      this.resultTitle.textContent = t("Draw! 🤝");
      this.resultSub.textContent = t("No one made four in a row{extra}.", { extra });
    } else {
      const winner = state.winner;
      const won = !!winner && winner.id === me;
      this.resultKicker.textContent = won ? t("Congratulations!") : t("Game over");
      this.resultTitle.textContent = won ? t("You win! 🎉") : t("{name} wins", { name: localizeName(winner?.name || "Player") });
      const why = winner?.reason === "forfeit"
        ? t("won because the opponent disconnected")
        : t("made four in a row");
      this.resultSub.textContent = t("{name} {reason}{extra}.", {
        name: localizeName(winner?.name || "Player"),
        reason: why,
        extra,
      });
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
      name.textContent = localizeName(p.name) + (p.id === me ? " " + t("(you)") : "");
      li.append(disc, name);
      if (active) {
        const tag = document.createElement("span");
        tag.className = "c4-turn-tag";
        tag.textContent = t("turn");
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
      btn.setAttribute("aria-label", full ? t("Column {n}, full", { n: c + 1 }) : t("Column {n}: drop disc", { n: c + 1 }));
      btn.title = full ? t("Column {n} full", { n: c + 1 }) : t("Drop a disc in column {n}", { n: c + 1 });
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

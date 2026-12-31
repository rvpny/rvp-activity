import { playSfx } from "./sfx.js";
import { localizeName, t } from "./i18n.js";

export class ReversiView {
  constructor({ send, getMe, onCelebrate }) {
    this.send = send;
    this.getMe = getMe;
    this.onCelebrate = onCelebrate;
    this.state = null;

    this.lobby = document.getElementById("rv-lobby");
    this.game = document.getElementById("rv-game");
    this.lobbyPlayers = document.getElementById("rv-players");
    this.startBtn = document.getElementById("rv-start");
    this.startNote = document.getElementById("rv-start-note");
    this.resultEl = document.getElementById("rv-result");
    this.resultKicker = this.resultEl.querySelector(".yz-result-kicker");
    this.resultTitle = document.getElementById("rv-result-title");
    this.resultSub = document.getElementById("rv-result-sub");
    this.againBtn = document.getElementById("rv-again");
    this.lobbyBtn = document.getElementById("rv-to-lobby");
    this.waitNote = document.getElementById("rv-wait");
    this.turnName = document.getElementById("rv-turn-name");
    this.turnBadge = document.getElementById("rv-turn-badge");
    this.playersEl = document.getElementById("rv-players-live");
    this.boardEl = document.getElementById("rv-board");
    this.hintEl = document.getElementById("rv-hint");

    this.startBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "rv_start" });
    });
    this.againBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "finished") this.send({ type: "rv_again" });
    });
    this.lobbyBtn.addEventListener("click", () => {
      if (this.isHost() && this.state && this.state.phase !== "lobby") this.send({ type: "rv_lobby" });
    });
  }

  get me() {
    return this.getMe();
  }

  isHost() {
    return !!this.state && this.state.hostId === this.me;
  }

  handle(msg) {
    if (!msg || msg.game !== "reversi") return;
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
    this.startNote.textContent = t("Connecting to the Reversi room...");
  }

  renderLanguage() {
    if (this.state) this.render(this.state);
    else this.resetView();
  }

  render(state) {
    const prev = this.state;
    this.state = state;
    const phase = state.phase;
    const finished = phase === "finished";
    const connected = state.connected || [];
    const host = this.isHost();

    this.lobby.hidden = phase !== "lobby";
    this.game.hidden = phase === "lobby";
    this.startBtn.disabled = !host || connected.length < 2;
    this.startNote.textContent = !host
      ? t("Only the host can start.")
      : connected.length < 2
        ? t("Need 2 players in the room.")
        : t("Start when both players are ready.");

    this.renderLobby(connected);
    if (phase === "lobby") return;

    this.renderGame(state, prev, host);
    if (finished && prev?.phase !== "finished") {
      const won = (state.winners || []).some((player) => player.id === this.me);
      playSfx(won ? "win" : "lose");
      if (won) this.onCelebrate?.();
    }
  }

  renderLobby(connected) {
    this.lobbyPlayers.innerHTML = "";
    if (!connected.length) {
      this.lobbyPlayers.innerHTML = `<li class="empty">${t("No players yet.")}</li>`;
      return;
    }
    for (const player of connected) {
      const li = document.createElement("li");
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = localizeName(player.name)
        + (player.id === this.me ? " " + t("(you)") : "")
        + (player.id === this.state.hostId ? " " + t("(host)") : "");
      const right = document.createElement("span");
      right.className = "right";
      right.textContent = player.id === this.state.hostId ? t("host") : t("ready");
      li.append(name, right);
      this.lobbyPlayers.append(li);
    }
  }

  renderGame(state, prev, host) {
    const finished = state.phase === "finished";
    const players = state.players || [];
    const current = players.find((player) => player.id === state.turnId) || null;
    const myTurn = state.phase === "playing" && state.turnId === this.me;
    const seated = (state.seats || []).includes(this.me);

    this.turnName.textContent = finished
      ? state.winner?.tied
        ? t("Draw")
        : t("{name} wins", { name: localizeName(state.winner?.name || "Player") })
      : current
        ? localizeName(current.name) + (current.id === this.me ? " " + t("(you)") : "")
        : "—";
    this.turnName.classList.toggle("my-turn", myTurn);
    this.turnBadge.textContent = finished
      ? t("Finished")
      : myTurn ? t("Your turn") : t("Waiting");

    this.resultEl.hidden = !finished;
    if (finished) this.renderResult(state, host);

    this.renderRoster(state);
    this.renderBoard(state, myTurn && !finished);

    if (finished) {
      this.hintEl.textContent = t("Round over. See the result above.");
    } else if (!seated) {
      this.hintEl.textContent = t("You are a spectator. The two players above are competing.");
    } else if (myTurn) {
      this.hintEl.textContent = t("Pick a highlighted square.");
    } else {
      this.hintEl.textContent = t("Waiting for {name}...", { name: localizeName(current?.name || "Player") });
    }

    if (finished && prev?.phase !== "finished") this.resultTitle.focus();
  }

  renderResult(state, host) {
    const won = (state.winners || []).some((player) => player.id === this.me);
    const tied = !!state.winner?.tied;
    this.resultKicker.textContent = won ? t("Congratulations!") : t("Game over");
    this.resultTitle.textContent = tied
      ? t("Draw!")
      : won
        ? t("You win! 🎉")
        : t("{name} wins", { name: localizeName(state.winner?.name || "Player") });

    if (tied) {
      this.resultSub.textContent = (state.winners || [])
        .map((player) => `${localizeName(player.name)}: ${player.discs}`)
        .join(" · ");
    } else if (state.winner?.reason === "forfeit") {
      this.resultSub.textContent = t("Opponent disconnected.");
    } else {
      this.resultSub.textContent = t("{n} discs", { n: state.winner?.discs || 0 });
    }

    this.againBtn.hidden = !host;
    this.againBtn.disabled = !host;
    this.lobbyBtn.hidden = !host;
    this.lobbyBtn.disabled = !host;
    this.waitNote.hidden = host;
  }

  renderRoster(state) {
    this.playersEl.innerHTML = "";
    for (const player of state.players || []) {
      const li = document.createElement("li");
      li.className = `c4-player disc-${player.disc}`;
      if (state.phase === "playing" && state.turnId === player.id) li.classList.add("active");

      const disc = document.createElement("span");
      disc.className = `c4-disc disc-${player.disc}`;
      disc.setAttribute("aria-hidden", "true");
      const name = document.createElement("span");
      name.className = "c4-pname";
      name.textContent = localizeName(player.name) + (player.id === this.me ? " " + t("(you)") : "");
      const score = document.createElement("b");
      score.textContent = String((state.board || []).filter((value) => value === player.disc).length);
      li.append(disc, name, score);

      if (state.phase === "playing" && state.turnId === player.id) {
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
    const focusCell = active?.classList?.contains("rv-cell") ? active.dataset.cell : null;
    // Only the player on turn sees legal squares; everyone else just watches discs.
    const legal = interactive ? new Set(state.legalMoves || []) : new Set();
    const last = state.lastMove?.cell;
    this.boardEl.innerHTML = "";

    for (let cell = 0; cell < 64; cell++) {
      const disc = state.board?.[cell] || 0;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rv-cell";
      btn.dataset.cell = String(cell);
      if (disc) btn.classList.add(`disc-${disc}`);
      if (legal.has(cell)) btn.classList.add("rv-legal");
      if (last === cell) btn.classList.add("rv-last");
      btn.disabled = !interactive || !legal.has(cell);
      btn.setAttribute("aria-label", legal.has(cell)
        ? t("Place disc at square {n}", { n: cell + 1 })
        : t("Board square {n}", { n: cell + 1 }));
      if (interactive && legal.has(cell)) {
        btn.addEventListener("click", () => {
          if (this.state?.phase === "playing" && this.state.turnId === this.me) {
            this.send({ type: "rv_place", cell });
          }
        });
      }
      this.boardEl.append(btn);
    }

    if (focusCell != null) {
      const next = this.boardEl.querySelector(`.rv-cell[data-cell="${focusCell}"]:not(:disabled)`);
      if (next) next.focus();
    }
  }
}

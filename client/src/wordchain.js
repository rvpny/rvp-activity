import { playSfx } from "./sfx.js";
import { localizeName, t } from "./i18n.js";

export class WordchainView {
  constructor({ send, getMe, onCelebrate }) {
    this.send = send;
    this.getMe = getMe;
    this.onCelebrate = onCelebrate;
    this.state = null;

    this.lobby = document.getElementById("wc-lobby");
    this.game = document.getElementById("wc-game");
    this.lobbyPlayers = document.getElementById("wc-players");
    this.startBtn = document.getElementById("wc-start");
    this.startNote = document.getElementById("wc-start-note");
    this.resultEl = document.getElementById("wc-result");
    this.resultKicker = this.resultEl.querySelector(".yz-result-kicker");
    this.resultTitle = document.getElementById("wc-result-title");
    this.resultSub = document.getElementById("wc-result-sub");
    this.againBtn = document.getElementById("wc-again");
    this.lobbyBtn = document.getElementById("wc-to-lobby");
    this.waitNote = document.getElementById("wc-wait");
    this.turnName = document.getElementById("wc-turn-name");
    this.turnBadge = document.getElementById("wc-turn-badge");
    this.wordsEl = document.getElementById("wc-words");
    this.form = document.getElementById("wc-form");
    this.input = document.getElementById("wc-input");
    this.submitBtn = document.getElementById("wc-submit");
    this.hintEl = document.getElementById("wc-hint");
    this.standingsEl = document.getElementById("wc-standings");

    this.startBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "wc_start" });
    });
    this.againBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "finished") this.send({ type: "wc_again" });
    });
    this.lobbyBtn.addEventListener("click", () => {
      if (this.isHost() && this.state && this.state.phase !== "lobby") this.send({ type: "wc_lobby" });
    });
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      const word = this.input.value.trim();
      if (!word || this.input.disabled) return;
      this.send({ type: "wc_word", word });
      this.input.value = "";
    });
  }

  get me() {
    return this.getMe();
  }

  isHost() {
    return !!this.state && this.state.hostId === this.me;
  }

  handle(msg) {
    if (!msg || msg.game !== "wordchain") return;
    this.render(msg);
  }

  resetView() {
    this.state = null;
    this.lobby.hidden = false;
    this.game.hidden = true;
    this.resultEl.hidden = true;
    this.wordsEl.innerHTML = "";
    this.standingsEl.innerHTML = "";
    this.input.value = "";
    this.input.disabled = true;
    this.submitBtn.disabled = true;
    this.lobbyPlayers.innerHTML = `<li class="empty">${t("Connecting...")}</li>`;
    this.turnName.textContent = t("Connecting...");
    this.turnBadge.textContent = t("Waiting");
    this.hintEl.textContent = t("Waiting for players...");
    this.startBtn.disabled = true;
    this.startNote.textContent = t("Connecting to the Sambung Kata room...");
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
        ? t("Need at least 2 players in the room.")
        : t("Start when everyone is ready.");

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

    this.renderStandings(players);
    this.wordsEl.innerHTML = "";
    for (const word of state.words || []) {
      const li = document.createElement("li");
      li.className = "wc-word";
      li.textContent = word;
      this.wordsEl.append(li);
    }
    this.wordsEl.scrollTop = this.wordsEl.scrollHeight;

    this.input.disabled = !myTurn;
    this.submitBtn.disabled = !myTurn;
    if (myTurn && prev?.turnId !== state.turnId) this.input.focus();

    if (finished) {
      this.hintEl.textContent = t("Round over. See the result above.");
    } else if (myTurn) {
      this.hintEl.textContent = state.lastLetter
        ? t("Start with {letter}", { letter: state.lastLetter })
        : t("Choose any word");
    } else {
      this.hintEl.textContent = t("Waiting for {name}...", { name: localizeName(current?.name || "Player") });
    }

    this.resultEl.hidden = !finished;
    if (finished) this.renderResult(state, host);
    if (finished && prev?.phase !== "finished") this.resultTitle.focus();
  }

  renderResult(state, host) {
    const winner = state.winner;
    const tied = !!winner?.tied;
    const won = (state.winners || []).some((player) => player.id === this.me);
    this.resultKicker.textContent = won ? t("Congratulations!") : t("Game over");
    this.resultTitle.textContent = tied
      ? t("Draw!")
      : won
        ? t("You win! 🎉")
        : t("{name} wins", { name: localizeName(winner?.name || "Player") });
    if (tied) this.resultSub.textContent = t("Tied at {n} words", { n: winner.score });
    else if (winner?.reason === "forfeit") this.resultSub.textContent = t("Opponent disconnected.");
    else this.resultSub.textContent = t("{n} words", { n: state.words?.length || 0 });

    this.againBtn.hidden = !host;
    this.againBtn.disabled = !host;
    this.lobbyBtn.hidden = !host;
    this.lobbyBtn.disabled = !host;
    this.waitNote.hidden = host;
  }

  renderStandings(players) {
    const sorted = [...players].sort((a, b) =>
      (b.score || 0) - (a.score || 0) || localizeName(a.name).localeCompare(localizeName(b.name)));
    this.standingsEl.innerHTML = "";
    sorted.forEach((player, index) => {
      const li = document.createElement("li");
      if (player.id === this.me) li.className = "me";
      const rank = document.createElement("span");
      rank.className = "kata-rank";
      rank.textContent = `${index + 1}.`;
      const name = document.createElement("span");
      name.className = "kata-name";
      name.textContent = localizeName(player.name) + (player.id === this.me ? " " + t("(you)") : "");
      const score = document.createElement("span");
      score.className = "kata-score";
      score.textContent = String(player.score || 0);
      li.append(rank, name, score);
      this.standingsEl.append(li);
    });
  }
}

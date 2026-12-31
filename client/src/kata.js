import { playSfx } from "./sfx.js";
import { localizeName, t } from "./i18n.js";

function formatDuration(ms) {
  const total = Math.max(0, Number(ms) || 0);
  if (total < 60000) return `${(total / 1000).toFixed(1)}s`;
  const mins = Math.floor(total / 60000);
  return `${mins}m ${Math.round((total % 60000) / 1000)}s`;
}

export class KataView {
  constructor({ send, getMe, onCelebrate }) {
    this.send = send;
    this.getMe = getMe;
    this.onCelebrate = onCelebrate;
    this.state = null;
    this.deadline = 0;
    this.stageTotal = 0;

    this.lobby = document.getElementById("kata-lobby");
    this.game = document.getElementById("kata-game");
    this.lobbyPlayers = document.getElementById("kata-lobby-players");
    this.startBtn = document.getElementById("kata-start");
    this.startNote = document.getElementById("kata-start-note");

    this.resultEl = document.getElementById("kata-result");
    this.resultTitle = document.getElementById("kata-result-title");
    this.resultSub = document.getElementById("kata-result-sub");
    this.againBtn = document.getElementById("kata-again");
    this.waitNote = document.getElementById("kata-wait");

    this.roundEl = document.getElementById("kata-round");
    this.roundsEl = document.getElementById("kata-rounds");
    this.categoryEl = document.getElementById("kata-category");
    this.timerEl = document.getElementById("kata-timer");
    this.timerBar = document.getElementById("kata-timer-bar");
    this.clueEl = document.getElementById("kata-clue");
    this.patternEl = document.getElementById("kata-pattern");
    this.revealEl = document.getElementById("kata-reveal");
    this.revealAnswer = document.getElementById("kata-reveal-answer");
    this.revealNote = document.getElementById("kata-reveal-note");
    this.form = document.getElementById("kata-form");
    this.input = document.getElementById("kata-input");
    this.submitBtn = document.getElementById("kata-submit");
    this.feedbackEl = document.getElementById("kata-feedback");
    this.playersCount = document.getElementById("kata-players-count");
    this.standingsEl = document.getElementById("kata-standings");

    this.startBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "kata_start" });
    });
    this.againBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "finished") this.send({ type: "kata_again" });
    });
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!this.canGuess()) return;
      const raw = this.input.value.trim();
      if (!raw) return;
      if (!/^[A-Za-z]+$/.test(raw)) {
        this.feedbackEl.textContent = t("Guesses may only contain letters A-Z.");
        this.input.focus();
        return;
      }
      this.input.value = "";
      this.send({ type: "kata_guess", guess: raw });
      this.input.focus();
    });
    this.timerId = setInterval(() => this.tick(), 200);
  }

  get me() {
    return this.getMe();
  }

  isHost() {
    return !!this.state && this.state.hostId === this.me;
  }

  mine(state = this.state) {
    return (state?.players || []).find((p) => p.id === this.me) || null;
  }

  canGuess(state = this.state) {
    if (!state || state.phase !== "playing" || state.stage !== "guess") return false;
    const me = this.mine(state);
    return !!me && me.attemptsLeft > 0;
  }

  handle(msg) {
    if (!msg || msg.game !== "kata") return;
    this.render(msg);
  }

  resetView() {
    this.state = null;
    this.deadline = 0;
    this.lobby.hidden = false;
    this.game.hidden = true;
    this.resultEl.hidden = true;
    this.lobbyPlayers.innerHTML = `<li class="empty">${t("Connecting...")}</li>`;
    this.startBtn.disabled = true;
    this.startNote.textContent = t("Connecting to the Secret Word room...");
    this.standingsEl.innerHTML = "";
    this.playersCount.textContent = t("0 players");
    this.input.value = "";
    this.input.disabled = true;
    this.submitBtn.disabled = true;
    this.feedbackEl.textContent = "";
    this.timerEl.textContent = "–";
    this.timerBar.style.width = "0%";
    this.timerBar.classList.remove("low");
    this.patternEl.innerHTML = "";
    this.categoryEl.textContent = t("Category");
    this.revealEl.hidden = true;
    this.roundEl.textContent = "–";
    this.roundsEl.textContent = "–";
  }

  renderLanguage() {
    if (this.state) this.render(this.state);
    else this.resetView();
  }

  render(state) {
    const prev = this.state;
    const me = this.me;
    this.state = state;
    const phase = state.phase;

    this.lobby.hidden = phase !== "lobby";
    this.game.hidden = phase === "lobby";
    if (phase === "lobby") {
      this.renderLobby(state);
      return;
    }
    this.renderGame(state, prev, me);

    if (!prev) return;
    const before = (prev.players || []).find((p) => p.id === me);
    const now = (state.players || []).find((p) => p.id === me);
    if (prev.phase === "playing" && phase === "playing" && before && now) {
      if (now.wrong > before.wrong) playSfx("wrong");
      else if (now.score > before.score) playSfx("correct");
    }
    if (phase === "finished" && prev.phase !== "finished") {
      const won = (state.winners || []).some((w) => w.id === me);
      playSfx(won ? "win" : "lose");
      if (won) this.onCelebrate?.();
    }
  }

  renderLobby(state) {
    const me = this.me;
    const hostId = state.hostId;
    const connected = [...(state.connected || [])];
    connected.sort((a, b) => (Number(b.id === hostId) - Number(a.id === hostId))
      || a.name.localeCompare(b.name));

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
        badge.textContent = p.id === hostId ? t("host") : t("ready");
        right.append(badge);
        li.append(name, right);
        this.lobbyPlayers.append(li);
      }
    }

    const host = this.isHost();
    this.startBtn.disabled = !host;
    this.startBtn.textContent = host
      ? t("Start Secret Word ({players})", { players: t(connected.length === 1 ? "{n} player" : "{n} players", { n: connected.length }) })
      : t("Waiting for the host");
    if (!host) {
      this.startNote.textContent = t("Only the host can start. Everyone in the room joins automatically.");
    } else if (connected.length <= 1) {
      this.startNote.textContent = t("You are alone — you can start for practice, or wait for other players to join.");
    } else {
      this.startNote.textContent = t("{players} ready. Everyone guesses in each round.", { players: t("{n} players", { n: connected.length }) });
    }
  }

  renderGame(state, prev, me) {
    const phase = state.phase;
    const finished = phase === "finished";
    const playing = phase === "playing";
    const stage = state.stage;
    const mine = this.mine(state);

    if (prev && state.round !== prev.round) this.input.value = "";
    if (finished && prev && prev.phase === "playing") this.input.value = "";

    const tokens = state.answer
      ? state.answer.split("")
      : String(state.pattern || "").split(" ").filter(Boolean);
    this.roundEl.textContent = String(state.round || "–");
    this.roundsEl.textContent = String(state.totalRounds || "–");
    this.categoryEl.textContent = state.category || t("Category");
    this.clueEl.textContent = state.clue || "";
    this.playersCount.textContent = t("{n} players", { n: (state.players || []).length });

    this.patternEl.innerHTML = "";
    this.patternEl.setAttribute("aria-label", tokens.length
      ? t("Secret word: {pattern}", { pattern: tokens.join(" ") })
      : t("Secret word letter pattern"));
    for (const token of tokens) {
      const tile = document.createElement("span");
      tile.className = token === "_" ? "kata-letter blank" : "kata-letter known";
      tile.textContent = token;
      this.patternEl.append(tile);
    }

    const revealed = playing && stage === "reveal";
    this.revealEl.hidden = !revealed;
    if (revealed) {
      this.revealAnswer.textContent = state.answer || "";
      this.revealNote.textContent = state.roundWinner
        ? t("{name} guessed correctly!", { name: localizeName(state.roundWinner.name) })
        : t("No one guessed correctly before time ran out.");
    } else {
      this.revealAnswer.textContent = "";
      this.revealNote.textContent = "";
    }

    this.deadline = playing ? Date.now() + (Number(state.remainingMs) || 0) : 0;
    this.stageTotal = playing
      ? (stage === "guess" ? Number(state.roundMs) || 0 : Number(state.revealMs) || 0)
      : 0;
    if (playing) {
      this.tick();
    } else {
      this.timerEl.textContent = finished ? t("Finished") : "–";
      this.timerBar.style.width = "0%";
      this.timerBar.classList.remove("low");
    }

    const canGuess = this.canGuess(state);
    this.input.disabled = !canGuess;
    this.submitBtn.disabled = !canGuess;
    this.form.hidden = !playing;

    if (!playing) {
      this.feedbackEl.textContent = finished ? t("Game over. See the result above.") : "";
    } else if (stage === "reveal") {
      this.feedbackEl.textContent = t("Answer revealed. Next round starting soon...");
    } else if (!mine) {
      this.feedbackEl.textContent = t("You are not registered as a player yet.");
    } else if (mine.attemptsLeft <= 0) {
      this.feedbackEl.textContent = t("Out of wrong guesses for this round. Wait for the next round.");
    } else {
      this.feedbackEl.textContent = t("Wrong guesses left: {left}/{limit} · correct answer +10 points.", { left: mine.attemptsLeft, limit: state.wrongLimit });
    }

    this.resultEl.hidden = !finished;
    if (finished) {
      const winner = state.winner;
      const winners = state.winners || [];
      const tied = winners.length > 1 || winner?.tied;
      const won = winners.some((w) => w.id === me);
      const dur = state.durationMs != null ? ` · ${formatDuration(state.durationMs)}` : "";
      this.resultTitle.textContent = tied
        ? t("Draw! 🤝")
        : won ? t("You win! 🎉") : winner ? t("{name} wins", { name: localizeName(winner.name) }) : t("Game over");
      if (tied) {
        this.resultSub.textContent = t("{names}{extra}", {
          names: winners.map((w) => `${localizeName(w.name)} (${w.score})`).join(", "),
          extra: dur,
        });
      } else if (winner) {
        this.resultSub.textContent = t("{name} — {points} pts{extra}", { name: localizeName(winner.name), points: winner.score, extra: dur });
      } else {
        this.resultSub.textContent = "";
      }
      const host = this.isHost();
      this.againBtn.hidden = !host;
      this.againBtn.disabled = !host;
      this.waitNote.hidden = host;
    }

    if (finished && prev?.phase !== "finished") this.resultTitle.focus();
    this.renderStandings(state, me);
  }

  renderStandings(state, me) {
    const players = state.standings || state.players || [];
    const wrongLimit = Math.max(1, Number(state.wrongLimit) || 3);
    this.standingsEl.innerHTML = "";
    for (const [index, p] of players.entries()) {
      const li = document.createElement("li");
      if (p.id === me) li.classList.add("me");
      const rank = document.createElement("span");
      rank.className = "kata-rank";
      rank.textContent = `${index + 1}.`;
      const name = document.createElement("span");
      name.className = "kata-name";
      name.textContent = localizeName(p.name) + (p.id === me ? " " + t("(you)") : "");
      const lives = document.createElement("span");
      lives.className = "kata-lives";
      lives.setAttribute("aria-label", t("Wrong {wrong} of {limit}", { wrong: p.wrong || 0, limit: wrongLimit }));
      for (let i = 0; i < wrongLimit; i++) {
        const dot = document.createElement("span");
        dot.className = i < (p.wrong || 0) ? "kata-life used" : "kata-life";
        lives.append(dot);
      }
      const score = document.createElement("span");
      score.className = "kata-score";
      score.textContent = t("{points} pts", { points: Number(p.score) || 0 });
      li.append(rank, name, lives, score);
      this.standingsEl.append(li);
    }
  }

  tick() {
    const state = this.state;
    if (!state || state.phase !== "playing" || !this.deadline) return;
    const left = Math.max(0, this.deadline - Date.now());
    this.timerEl.textContent = `${Math.ceil(left / 1000)}s`;
    const pct = this.stageTotal > 0
      ? Math.min(100, Math.max(0, (left / this.stageTotal) * 100))
      : 0;
    this.timerBar.style.width = `${pct}%`;
    this.timerBar.classList.toggle("low", state.stage === "guess" && left <= 10_000);
  }
}

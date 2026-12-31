import { playSfx } from "./sfx.js";
import { localizeName, t } from "./i18n.js";

const CATEGORIES = [
  { id: "ones", label: "Ones" },
  { id: "twos", label: "Twos" },
  { id: "threes", label: "Threes" },
  { id: "fours", label: "Fours" },
  { id: "fives", label: "Fives" },
  { id: "sixes", label: "Sixes" },
  { id: "threeKind", label: "Three of a Kind" },
  { id: "fourKind", label: "Four of a Kind" },
  { id: "fullHouse", label: "Full House" },
  { id: "smallStraight", label: "Small Straight" },
  { id: "largeStraight", label: "Large Straight" },
  { id: "yahtzee", label: "Yahtzee" },
  { id: "chance", label: "Chance" },
];

const PIPS = {
  1: [[2, 2]],
  2: [[1, 1], [3, 3]],
  3: [[1, 1], [2, 2], [3, 3]],
  4: [[1, 1], [1, 3], [3, 1], [3, 3]],
  5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]],
  6: [[1, 1], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3]],
};

function filledCount(state) {
  return (state.players || []).reduce((sum, p) => sum + (Number(p.filled) || 0), 0);
}

function formatDuration(ms) {
  const total = Math.max(0, Number(ms) || 0);
  if (total < 60000) return `${(total / 1000).toFixed(1)}s`;
  const mins = Math.floor(total / 60000);
  return `${mins}m ${Math.round((total % 60000) / 1000)}s`;
}

export class YahtzeeView {
  constructor({ send, getMe, onCelebrate }) {
    this.send = send;
    this.getMe = getMe;
    this.onCelebrate = onCelebrate;
    this.state = null;

    this.lobby = document.getElementById("yz-lobby");
    this.game = document.getElementById("yz-game");
    this.lobbyPlayers = document.getElementById("yz-lobby-players");
    this.startBtn = document.getElementById("yz-start");
    this.startNote = document.getElementById("yz-start-note");
    this.botDifficultyEl = document.getElementById("yz-bot-difficulty");
    this.addBotBtn = document.getElementById("yz-add-bot");
    this.removeBotBtn = document.getElementById("yz-remove-bot");
    this.botNote = document.getElementById("yz-bot-note");
    this.turnName = document.getElementById("yz-turn-name");
    this.rollsBadge = document.getElementById("yz-rolls");
    this.diceEl = document.getElementById("yz-dice");
    this.rollBtn = document.getElementById("yz-roll");
    this.hintEl = document.getElementById("yz-hint");
    this.playersCount = document.getElementById("yz-players-count");
    this.scoreHead = document.getElementById("yz-score-head");
    this.scoreBody = document.getElementById("yz-score-body");
    this.scoreFoot = document.getElementById("yz-score-foot");
    this.resultEl = document.getElementById("yz-result");
    this.resultTitle = document.getElementById("yz-result-title");
    this.resultSub = document.getElementById("yz-result-sub");
    this.againBtn = document.getElementById("yz-again");
    this.waitNote = document.getElementById("yz-wait");

    this.rollBtn.addEventListener("click", () => {
      if (this.canRoll()) this.send({ type: "yz_roll" });
    });
    this.startBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "yz_start" });
    });
    this.againBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "finished") this.send({ type: "yz_again" });
    });
    this.addBotBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") {
        this.send({ type: "yz_add_bot", difficulty: this.botDifficultyEl.value });
      }
    });
    this.removeBotBtn.addEventListener("click", () => {
      if (this.isHost() && this.state?.phase === "lobby") this.send({ type: "yz_remove_bot" });
    });
  }

  resetView() {
    this.state = null;
    this.lobby.hidden = false;
    this.game.hidden = true;
    this.resultEl.hidden = true;
    this.diceEl.innerHTML = "";
    this.scoreHead.innerHTML = "";
    this.scoreBody.innerHTML = "";
    this.scoreFoot.innerHTML = "";
    this.lobbyPlayers.innerHTML = `<li class="empty">${t("Connecting...")}</li>`;
    this.startBtn.disabled = true;
    this.startNote.textContent = t("Connecting to the Yahtzee room...");
    this.addBotBtn.disabled = true;
    this.removeBotBtn.hidden = true;
    this.botDifficultyEl.disabled = true;
    this.botNote.textContent = t("Connecting...");
    this.turnName.textContent = t("Connecting...");
  }

  renderLanguage() {
    if (this.state) this.render(this.state);
    else this.resetView();
  }

  get me() {
    return this.getMe();
  }

  isHost() {
    return !!this.state && this.state.hostId === this.me;
  }

  isMyTurn(state = this.state) {
    return !!state && state.phase === "playing" && state.turnId === this.me;
  }

  canRoll() {
    const s = this.state;
    return !!s && s.phase === "playing" && s.turnId === this.me && s.rollsLeft > 0;
  }

  handle(msg) {
    if (!msg || msg.game !== "yahtzee") return;
    if (msg.type === "yz_error") return;
    this.render(msg);
  }

  render(state) {
    const prev = this.state;
    this.state = state;
    const me = this.me;
    const phase = state.phase;

    this.lobby.hidden = phase !== "lobby";
    this.game.hidden = phase === "lobby";
    this.renderLobby(state, me);
    if (phase !== "lobby") this.renderGame(state, prev, me);

    if (prev && phase === "playing" && state.turnId === prev.turnId) {
      if (state.rollsLeft < prev.rollsLeft) playSfx("click");
      else if (state.version > prev.version && state.held.some((h, i) => h !== prev.held[i])) playSfx("pick");
    }
    if (prev && phase !== "lobby" && filledCount(state) > filledCount(prev)) {
      if (phase !== "finished") playSfx("correct");
    }
    if (prev && phase === "finished" && prev.phase !== "finished") {
      const won = (state.winners || []).some((w) => w.id === me);
      playSfx(won ? "win" : "lose");
      if (won) this.onCelebrate?.();
    }
  }

  renderLobby(state, me) {
    const connected = Array.isArray(state.connected) && state.connected.length
      ? [...state.connected]
      : [...(state.players || [])];
    const hostId = state.hostId;
    connected.sort((a, b) => (Number(b.id === hostId) - Number(a.id === hostId))
      || (Number(!!a.isBot) - Number(!!b.isBot))
      || a.name.localeCompare(b.name));
    const bot = connected.find((p) => p.isBot) || null;
    const humans = connected.filter((p) => !p.isBot).length;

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

    const host = this.isHost();
    this.botDifficultyEl.disabled = !host;
    this.addBotBtn.disabled = !host;
    this.addBotBtn.textContent = t(bot ? "Replace Bot" : "Add Bot");
    this.removeBotBtn.hidden = !host || !bot;
    this.removeBotBtn.disabled = !host || !bot;
    if (bot) this.botDifficultyEl.value = bot.difficulty || "medium";
    const botName = bot ? localizeName(bot.name) : "";
    const playersLabel = t(humans === 1 ? "{n} player" : "{n} players", { n: humans });
    this.botNote.textContent = host
      ? (bot
        ? t("{bot} is active. Pick a difficulty then Replace Bot, or remove the bot.", { bot: botName })
        : t("Pick a difficulty and add a bot to the room."))
      : t("Only the host can manage bots.");

    this.startBtn.disabled = !host;
    this.startBtn.textContent = host
      ? t("Start Yahtzee ({players}{bot})", { players: playersLabel, bot: bot ? t(" + bot") : "" })
      : t("Waiting for the host");
    if (!host) {
      this.startNote.textContent = bot
        ? t("{bot} is playing too. Only the host can start.", { bot: botName })
        : t("Only the host can start. Everyone else joins automatically.");
    } else if (bot && humans <= 1) {
      this.startNote.textContent = t("You are playing against {bot}. Press start to play.", { bot: botName });
    } else if (bot) {
      this.startNote.textContent = t("{players} + {bot} ready. Everyone plays.", { players: playersLabel, bot: botName });
    } else if (humans <= 1) {
      this.startNote.textContent = t("You are alone — you can start for practice, add a bot, or wait for other players to join.");
    } else {
      this.startNote.textContent = t("{players} ready. Everyone connected will play.", { players: playersLabel });
    }
  }

  renderGame(state, prev, me) {
    const finished = state.phase === "finished";
    const current = (state.players || []).find((p) => p.id === state.turnId);
    const myTurn = this.isMyTurn(state);

    this.turnName.textContent = finished
      ? t("Game over")
      : current ? localizeName(current.name) + (current.id === me ? " " + t("(you)") : "") : "–";
    this.turnName.classList.toggle("my-turn", myTurn);
    this.rollsBadge.textContent = finished
      ? t("Finished")
      : state.rollsLeft === 3 ? t("Not rolled yet") : t("Roll {used}/3", { used: 3 - state.rollsLeft });

    this.rollBtn.disabled = !this.canRoll();
    this.rollBtn.textContent = finished
      ? t("Game over")
      : myTurn
        ? (state.rollsLeft > 0 ? t("Roll Dice ({n} left)", { n: state.rollsLeft }) : t("Pick a category"))
        : t("Waiting for turn");
    if (finished) this.hintEl.textContent = t("Round over. See the result and final scores below.");
    else if (!myTurn) {
      this.hintEl.textContent = current?.isBot
        ? t("{name} is playing...", { name: localizeName(current.name) })
        : t("Waiting for {name} to roll...", { name: localizeName(current?.name || "Player") });
    } else if (state.rollsLeft === 3) this.hintEl.textContent = t("Press Roll Dice to start your turn.");
    else if (state.rollsLeft > 0) this.hintEl.textContent = t("Click the dice you want to hold, then roll again. Or pick a category now.");
    else this.hintEl.textContent = t("Out of rolls. Pick a category in the scorecard.");

    this.resultEl.hidden = !finished;
    if (finished) {
      const winner = state.winner;
      const winners = state.winners || [];
      const tied = winners.length > 1 || winner?.tied;
      const won = winners.some((w) => w.id === me);
      const extra = state.durationMs != null ? ` · ${formatDuration(state.durationMs)}` : "";
      this.resultTitle.textContent = tied
        ? t("Draw! 🤝")
        : won ? t("You win! 🎉") : winner ? t("{name} wins", { name: localizeName(winner.name) }) : t("Game over");
      if (tied) {
        this.resultSub.textContent = t("{names} — {points} pts{extra}", {
          names: winners.map((p) => localizeName(p.name)).join(", "),
          points: winner?.total ?? 0,
          extra,
        });
      } else if (winner) {
        this.resultSub.textContent = t("{name} — {points} pts{extra}", {
          name: localizeName(winner.name),
          points: winner.total,
          extra,
        });
      } else this.resultSub.textContent = "";
      const host = this.isHost();
      this.againBtn.hidden = !host;
      this.againBtn.disabled = !host;
      this.waitNote.hidden = host;
    }

    if (finished && prev?.phase !== "finished") this.resultTitle.focus();
    this.renderDice(state);
    this.renderScorecard(state, me);
  }

  renderDice(state) {
    const active = document.activeElement;
    const focusIndex = active && active.classList && active.classList.contains("die") ? Number(active.dataset.index) : null;
    const myTurn = this.isMyTurn(state);
    const canHold = myTurn && state.rollsLeft > 0 && state.rollsLeft < 3;
    this.diceEl.innerHTML = "";

    for (let i = 0; i < 5; i++) {
      const value = Number(state.dice?.[i]) || 0;
      const held = !!state.held?.[i];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "die";
      btn.dataset.index = String(i);
      btn.dataset.value = String(value);
      btn.classList.toggle("held", held);
      btn.setAttribute("aria-pressed", String(held));
      if (value === 0) {
        btn.classList.add("blank");
        btn.disabled = true;
        btn.setAttribute("aria-label", t("Die {n}: not rolled yet", { n: i + 1 }));
        btn.innerHTML = `<span class="die-face" aria-hidden="true"><span class="die-unknown">?</span></span>`;
      } else {
        btn.setAttribute("aria-label", t("Die {n}: {value}{held}", { n: i + 1, value, held: held ? t(", held") : "" }));
        const face = document.createElement("span");
        face.className = "die-face";
        face.setAttribute("aria-hidden", "true");
        for (const [r, c] of PIPS[value] || []) {
          const pip = document.createElement("span");
          pip.className = "pip";
          pip.style.gridRow = String(r);
          pip.style.gridColumn = String(c);
          face.append(pip);
        }
        btn.append(face);
        const holdLabel = document.createElement("span");
        holdLabel.className = "die-tag";
        holdLabel.textContent = held ? t("hold") : "";
        btn.append(holdLabel);
        btn.disabled = !canHold;
        if (canHold) btn.addEventListener("click", () => this.send({ type: "yz_hold", index: i }));
      }
      this.diceEl.append(btn);
    }

    if (focusIndex != null && canHold && !Number.isNaN(focusIndex)) {
      const next = this.diceEl.querySelector(`.die[data-index="${focusIndex}"]`);
      if (next && !next.disabled) next.focus();
    }
  }

  renderScorecard(state, me) {
    const players = state.players || [];
    const myTurn = this.isMyTurn(state);
    const canPick = myTurn && state.rollsLeft < 3 && state.rollsLeft >= 0 && state.preview;
    this.playersCount.textContent = t("{n} players", { n: players.length });

    this.scoreHead.innerHTML = "";
    const headRow = document.createElement("tr");
    const corner = document.createElement("th");
    corner.scope = "col";
    corner.className = "yz-cat-col";
    corner.textContent = t("Category");
    headRow.append(corner);
    for (const p of players) {
      const th = document.createElement("th");
      th.scope = "col";
      th.className = "yz-player-head";
      if (p.id === me) th.classList.add("you");
      if (p.id === state.turnId) th.classList.add("active");
      const name = document.createElement("span");
      name.className = "yz-pname";
      name.textContent = localizeName(p.name) + (p.isBot ? " " + t("(bot)") : p.id === me ? " " + t("(you)") : "") + (p.id === state.hostId ? " " + t("(host)") : "");
      const total = document.createElement("small");
      total.className = "yz-ptotal";
      total.textContent = `${p.total} ${t("pts")}`;
      th.append(name, total);
      headRow.append(th);
    }
    this.scoreHead.append(headRow);

    this.scoreBody.innerHTML = "";
    for (const cat of CATEGORIES) {
      const tr = document.createElement("tr");
      const label = document.createElement("th");
      label.scope = "row";
      label.className = "yz-cat-col";
      label.textContent = t(cat.label);
      tr.append(label);
      for (const p of players) {
        const td = document.createElement("td");
        td.className = "yz-score-cell";
        if (p.id === state.turnId) td.classList.add("yz-turn-col");
        if (p.id === me) td.classList.add("you");
        const score = p.scores?.[cat.id];
        if (score != null) {
          td.textContent = String(score);
          td.classList.add("yz-scored");
          if (score === 0) td.classList.add("zero");
        } else if (canPick && p.id === me) {
          const pts = Number(state.preview[cat.id]) || 0;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "yz-pick-btn";
          btn.dataset.category = cat.id;
          btn.textContent = `+${pts}`;
          btn.setAttribute("aria-label", t("Pick {category}, score {pts}", { category: t(cat.label), pts }));
          btn.title = t("Pick {category}: {pts} pts", { category: t(cat.label), pts });
          btn.addEventListener("click", () => this.send({ type: "yz_score", category: cat.id }));
          td.append(btn);
        } else {
          td.textContent = "–";
          td.classList.add("yz-empty");
        }
        tr.append(td);
      }
      this.scoreBody.append(tr);
    }

    this.scoreFoot.innerHTML = "";
    const addFootRow = (label, valueFn, rowClass = "") => {
      const tr = document.createElement("tr");
      if (rowClass) tr.className = rowClass;
      const th = document.createElement("th");
      th.scope = "row";
      th.className = "yz-cat-col";
      th.textContent = label;
      tr.append(th);
      for (const p of players) {
        const td = document.createElement("td");
        td.className = "yz-total-cell";
        if (p.id === state.turnId) td.classList.add("yz-turn-col");
        const value = valueFn(p);
        td.textContent = typeof value === "number" ? String(value) : value;
        tr.append(td);
      }
      this.scoreFoot.append(tr);
    };
    addFootRow(t("Upper subtotal"), (p) => p.upperSubtotal);
    addFootRow(t("Bonus ≥ 63"), (p) => (p.upperBonus ? `+${p.upperBonus}` : "–"));
    addFootRow(t("Total"), (p) => p.total, "yz-grand-total");
  }
}

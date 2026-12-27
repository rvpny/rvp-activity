import { playSfx } from "./sfx.js";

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
    this.lobbyPlayers.innerHTML = `<li class="empty">Menghubungkan...</li>`;
    this.startBtn.disabled = true;
    this.startNote.textContent = "Menghubungkan ke room Yahtzee...";
    this.addBotBtn.disabled = true;
    this.removeBotBtn.hidden = true;
    this.botDifficultyEl.disabled = true;
    this.botNote.textContent = "Menghubungkan...";
    this.turnName.textContent = "Menghubungkan...";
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
      ? `Mulai Yahtzee (${humans} pemain${bot ? " + bot" : ""})`
      : "Menunggu host";
    if (!host) {
      this.startNote.textContent = bot
        ? `${bot.name} ikut bermain. Hanya host yang bisa memulai.`
        : "Hanya host yang bisa memulai. Pemain lain otomatis ikut serta.";
    } else if (bot && humans <= 1) {
      this.startNote.textContent = `Kamu melawan ${bot.name}. Tekan mulai untuk bermain.`;
    } else if (bot) {
      this.startNote.textContent = `${humans} pemain + ${bot.name} siap. Semua ikut serta.`;
    } else if (humans <= 1) {
      this.startNote.textContent = "Kamu sendirian — bisa mulai untuk latihan, tambah bot, atau tunggu pemain lain bergabung.";
    } else {
      this.startNote.textContent = `${humans} pemain siap. Semua yang terhubung akan ikut serta.`;
    }
  }

  renderGame(state, prev, me) {
    const finished = state.phase === "finished";
    const current = (state.players || []).find((p) => p.id === state.turnId);
    const myTurn = this.isMyTurn(state);

    this.turnName.textContent = finished ? "Game selesai" : current ? current.name + (current.id === me ? " (kamu)" : "") : "–";
    this.turnName.classList.toggle("my-turn", myTurn);
    this.rollsBadge.textContent = finished
      ? "Selesai"
      : state.rollsLeft === 3 ? "Belum lempar" : `Lemparan ${3 - state.rollsLeft}/3`;

    this.rollBtn.disabled = !this.canRoll();
    this.rollBtn.textContent = finished
      ? "Game selesai"
      : myTurn
        ? (state.rollsLeft > 0 ? `Lempar Dadu (${state.rollsLeft}x lagi)` : "Pilih kategori")
        : "Menunggu giliran";
    if (finished) this.hintEl.textContent = "Ronde selesai. Lihat hasil dan skor akhir di bawah.";
    else if (!myTurn) {
      this.hintEl.textContent = current?.isBot
        ? `${current.name} sedang bermain...`
        : `Menunggu ${current?.name || "pemain"} melempar dadu...`;
    } else if (state.rollsLeft === 3) this.hintEl.textContent = "Tekan Lempar Dadu untuk memulai giliranmu.";
    else if (state.rollsLeft > 0) this.hintEl.textContent = "Klik dadu yang mau ditahan, lalu lempar lagi. Atau pilih kategori sekarang.";
    else this.hintEl.textContent = "Lemparan habis. Pilih kategori di tabel skor.";

    this.resultEl.hidden = !finished;
    if (finished) {
      const winner = state.winner;
      const winners = state.winners || [];
      const tied = winners.length > 1 || winner?.tied;
      const won = winners.some((w) => w.id === me);
      this.resultTitle.textContent = tied ? "Seri! 🤝" : won ? "Kamu menang! 🎉" : winner ? `${winner.name} menang` : "Game selesai";
      if (tied) this.resultSub.textContent = `${winners.map((p) => p.name).join(", ")} — ${winner?.total ?? 0} poin${state.durationMs != null ? ` · ${formatDuration(state.durationMs)}` : ""}`;
      else if (winner) this.resultSub.textContent = `${winner.name} — ${winner.total} poin${state.durationMs != null ? ` · ${formatDuration(state.durationMs)}` : ""}`;
      else this.resultSub.textContent = "";
      const host = this.isHost();
      this.againBtn.hidden = !host;
      this.againBtn.disabled = !host;
      this.waitNote.hidden = host;
    }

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
        btn.setAttribute("aria-label", `Dadu ${i + 1}: belum dilempar`);
        btn.innerHTML = `<span class="die-face" aria-hidden="true"><span class="die-unknown">?</span></span>`;
      } else {
        btn.setAttribute("aria-label", `Dadu ${i + 1}: ${value}${held ? ", ditahan" : ""}`);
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
        holdLabel.textContent = held ? "tahan" : "";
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
    this.playersCount.textContent = `${players.length} pemain`;

    this.scoreHead.innerHTML = "";
    const headRow = document.createElement("tr");
    const corner = document.createElement("th");
    corner.scope = "col";
    corner.className = "yz-cat-col";
    corner.textContent = "Kategori";
    headRow.append(corner);
    for (const p of players) {
      const th = document.createElement("th");
      th.scope = "col";
      th.className = "yz-player-head";
      if (p.id === me) th.classList.add("you");
      if (p.id === state.turnId) th.classList.add("active");
      const name = document.createElement("span");
      name.className = "yz-pname";
      name.textContent = p.name + (p.isBot ? " (bot)" : p.id === me ? " (kamu)" : "") + (p.id === state.hostId ? " (host)" : "");
      const total = document.createElement("small");
      total.className = "yz-ptotal";
      total.textContent = `${p.total} pts`;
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
      label.textContent = cat.label;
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
          btn.setAttribute("aria-label", `Pilih ${cat.label}, skor ${pts}`);
          btn.title = `Pilih ${cat.label}: ${pts} poin`;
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
    addFootRow("Upper subtotal", (p) => p.upperSubtotal);
    addFootRow("Bonus ≥ 63", (p) => (p.upperBonus ? `+${p.upperBonus}` : "–"));
    addFootRow("Total", (p) => p.total, "yz-grand-total");
  }
}

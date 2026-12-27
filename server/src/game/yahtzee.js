export const UPPER_CATEGORIES = ["ones", "twos", "threes", "fours", "fives", "sixes"];
export const LOWER_CATEGORIES = ["threeKind", "fourKind", "fullHouse", "smallStraight", "largeStraight", "yahtzee", "chance"];
export const CATEGORIES = [...UPPER_CATEGORIES, ...LOWER_CATEGORIES];

export const CATEGORY_LABELS = {
  ones: "Ones",
  twos: "Twos",
  threes: "Threes",
  fours: "Fours",
  fives: "Fives",
  sixes: "Sixes",
  threeKind: "Three of a Kind",
  fourKind: "Four of a Kind",
  fullHouse: "Full House",
  smallStraight: "Small Straight",
  largeStraight: "Large Straight",
  yahtzee: "Yahtzee",
  chance: "Chance",
};

const FACE = { ones: 1, twos: 2, threes: 3, fours: 4, fives: 5, sixes: 6 };

function countsOf(dice) {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) counts[d] += 1;
  return counts;
}

function sum(dice) {
  return dice.reduce((a, b) => a + b, 0);
}

export function scoreCategory(category, dice) {
  if (!Array.isArray(dice) || dice.length !== 5) return 0;
  if (FACE[category]) return countsOf(dice)[FACE[category]] * FACE[category];
  const total = sum(dice);
  const counts = countsOf(dice);
  const values = counts.slice(1);
  const unique = [...new Set(dice)].sort((a, b) => a - b);

  switch (category) {
    case "threeKind":
      return counts.some((c, i) => i > 0 && c >= 3) ? total : 0;
    case "fourKind":
      return counts.some((c, i) => i > 0 && c >= 4) ? total : 0;
    case "fullHouse": {
      const sorted = values.filter((c) => c > 0).sort((a, b) => a - b);
      return (sorted.length === 2 && sorted[0] === 2 && sorted[1] === 3) || (sorted.length === 1 && sorted[0] === 5) ? 25 : 0;
    }
    case "smallStraight": {
      const has = (start) => [start, start + 1, start + 2, start + 3].every((v) => unique.includes(v));
      return has(1) || has(2) || has(3) ? 30 : 0;
    }
    case "largeStraight":
      return (unique.length === 5 && ((unique[0] === 1 && unique[4] === 5) || (unique[0] === 2 && unique[4] === 6))) ? 40 : 0;
    case "yahtzee":
      return values.includes(5) ? 50 : 0;
    case "chance":
      return total;
    default:
      return 0;
  }
}

export function rollDie(rand = Math.random) {
  return Math.min(5, Math.max(0, Math.floor(rand() * 6))) + 1;
}

function emptyScores() {
  return Object.fromEntries(CATEGORIES.map((cat) => [cat, null]));
}

function summary(player) {
  const scores = { ...player.scores };
  const upperSubtotal = UPPER_CATEGORIES.reduce((sum, cat) => sum + (scores[cat] || 0), 0);
  const upperBonus = upperSubtotal >= 63 ? 35 : 0;
  const lowerSubtotal = LOWER_CATEGORIES.reduce((sum, cat) => sum + (scores[cat] || 0), 0);
  const filled = CATEGORIES.filter((cat) => scores[cat] != null).length;
  return {
    id: player.id,
    name: player.name,
    scores,
    upperSubtotal,
    upperBonus,
    lowerSubtotal,
    total: upperSubtotal + upperBonus + lowerSubtotal,
    filled,
  };
}

function isFull(player) {
  return CATEGORIES.every((cat) => player.scores[cat] != null);
}

function normalizeUsers(users) {
  const out = [];
  const seen = new Set();
  for (const user of Array.isArray(users) ? users : []) {
    if (!user || user.id == null) continue;
    const id = String(user.id);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: String(user.name || "Player").slice(0, 32) });
  }
  return out;
}

export class YahtzeeRoom {
  constructor(id = "local") {
    this.id = String(id || "local");
    this.touchedAt = Date.now();
    this.phase = "lobby";
    this.version = 0;
    this.players = new Map();
    this.order = [];
    this.turnId = null;
    this.dice = [0, 0, 0, 0, 0];
    this.held = [false, false, false, false, false];
    this.rollsLeft = 3;
    this.winner = null;
    this.winners = [];
    this.history = [];
    this.roundStartedAt = null;
    this.roundDurationMs = null;
  }

  addPlayer(user) {
    if (!user || user.id == null) return null;
    const id = String(user.id);
    const name = String(user.name || "Player").slice(0, 32);
    const existing = this.players.get(id);
    if (existing) {
      existing.name = name;
      return existing;
    }
    // Finished standings stay frozen; new arrivals join the next round.
    if (this.phase === "finished") return null;
    const player = { id, name, scores: emptyScores() };
    this.players.set(id, player);
    this.order.push(id);
    return player;
  }

  startGame(users, now = Date.now()) {
    if (this.phase !== "lobby") return { ok: false, reason: "Game sudah berjalan." };
    return this.beginRound(users, now);
  }

  again(users, now = Date.now()) {
    if (this.phase !== "finished") return { ok: false, reason: "Game belum selesai." };
    return this.beginRound(users, now);
  }

  beginRound(users, now) {
    const list = normalizeUsers(users);
    if (list.length === 0) return { ok: false, reason: "Belum ada pemain." };
    this.players = new Map();
    this.order = [];
    for (const user of list) {
      this.players.set(user.id, { id: user.id, name: user.name, scores: emptyScores() });
      this.order.push(user.id);
    }
    this.phase = "playing";
    this.version += 1;
    this.turnId = this.order[0];
    this.dice = [0, 0, 0, 0, 0];
    this.held = [false, false, false, false, false];
    this.rollsLeft = 3;
    this.winner = null;
    this.winners = [];
    this.roundStartedAt = now;
    this.roundDurationMs = null;
    return { ok: true, snapshot: this.snapshot(now) };
  }

  currentPlayer() {
    return this.players.get(this.turnId) || null;
  }

  roll(userId, rand = Math.random, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    if (this.turnId !== String(userId)) return { ok: false, reason: "Bukan giliranmu." };
    if (this.rollsLeft <= 0) return { ok: false, reason: "Lemparan habis. Pilih kategori." };
    if (this.rollsLeft === 3) {
      this.dice = this.dice.map(() => rollDie(rand));
      this.held = [false, false, false, false, false];
    } else {
      this.dice = this.dice.map((die, i) => (this.held[i] ? die : rollDie(rand)));
    }
    this.rollsLeft -= 1;
    this.version += 1;
    return { ok: true, snapshot: this.snapshot(now) };
  }

  toggleHold(userId, index, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    if (this.turnId !== String(userId)) return { ok: false, reason: "Bukan giliranmu." };
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0 || i > 4) return { ok: false, reason: "Dadu tidak valid." };
    if (this.rollsLeft === 3) return { ok: false, reason: "Lempar dadu dulu sebelum menahan." };
    if (this.rollsLeft <= 0) return { ok: false, reason: "Lemparan habis. Pilih kategori." };
    this.held[i] = !this.held[i];
    this.version += 1;
    return { ok: true, snapshot: this.snapshot(now) };
  }

  score(userId, category, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    if (this.turnId !== String(userId)) return { ok: false, reason: "Bukan giliranmu." };
    if (!CATEGORIES.includes(category)) return { ok: false, reason: "Kategori tidak dikenal." };
    if (this.rollsLeft === 3) return { ok: false, reason: "Lempar dadu dulu." };
    const player = this.currentPlayer();
    if (!player) return { ok: false, reason: "Pemain tidak ditemukan." };
    if (player.scores[category] != null) return { ok: false, reason: "Kategori sudah terisi." };

    const scored = scoreCategory(category, this.dice);
    player.scores[category] = scored;
    this.version += 1;
    if (this.allFull()) {
      this.finish(now);
    } else {
      this.advanceTurn();
    }
    return {
      ok: true,
      scored,
      category,
      player: { id: player.id, name: player.name },
      finished: this.phase === "finished",
      snapshot: this.snapshot(now),
    };
  }

  allFull() {
    return this.order.length > 0 && this.order.every((id) => {
      const p = this.players.get(id);
      return p && isFull(p);
    });
  }

  advanceTurn() {
    const idx = this.order.indexOf(this.turnId);
    for (let step = 1; step <= this.order.length; step++) {
      const nextId = this.order[(idx + step) % this.order.length];
      const player = this.players.get(nextId);
      if (player && !isFull(player)) {
        this.turnId = nextId;
        break;
      }
    }
    this.dice = [0, 0, 0, 0, 0];
    this.held = [false, false, false, false, false];
    this.rollsLeft = 3;
    this.version += 1;
  }

  finish(now) {
    this.phase = "finished";
    this.turnId = null;
    this.roundDurationMs = this.roundStartedAt != null ? Math.max(0, now - this.roundStartedAt) : 0;
    this.version += 1;
    const standings = this.standings();
    const top = standings.length ? standings[0].total : 0;
    const winners = standings.filter((p) => p.total === top).map((p) => ({ id: p.id, name: p.name, total: p.total }));
    this.winners = winners;
    this.winner = winners.length
      ? { id: winners[0].id, name: winners[0].name, total: top, tied: winners.length > 1, winners }
      : null;
    this.history.unshift({ winners: winners.map((p) => p.name), total: top, at: Date.now() });
    this.history.length = Math.min(this.history.length, 5);
  }

  // If the player whose turn it is dropped, pass the dice to the next connected
  // player instead of freezing the room. Returns true when the turn changed.
  skipDisconnected(connectedIds) {
    if (this.phase !== "playing") return false;
    const connected = connectedIds instanceof Set ? connectedIds : new Set(connectedIds || []);
    const current = this.currentPlayer();
    if (current && connected.has(current.id)) return false;
    const idx = this.order.indexOf(this.turnId);
    for (let step = 1; step <= this.order.length; step++) {
      const nextId = this.order[(idx + step) % this.order.length];
      const player = this.players.get(nextId);
      if (player && connected.has(nextId) && !isFull(player)) {
        this.turnId = nextId;
        this.dice = [0, 0, 0, 0, 0];
        this.held = [false, false, false, false, false];
        this.rollsLeft = 3;
        this.version += 1;
        return true;
      }
    }
    return false;
  }

  standings() {
    return this.order
      .map((id) => this.players.get(id))
      .filter(Boolean)
      .map(summary)
      .sort((a, b) => b.total - a.total || b.upperSubtotal - a.upperSubtotal || a.name.localeCompare(b.name));
  }

  preview() {
    if (this.phase !== "playing" || this.rollsLeft === 3 || this.dice.some((d) => d < 1)) return null;
    return Object.fromEntries(CATEGORIES.map((cat) => [cat, scoreCategory(cat, this.dice)]));
  }

  snapshot(now = Date.now()) {
    const players = this.order
      .map((id) => this.players.get(id))
      .filter(Boolean)
      .map(summary);
    return {
      game: "yahtzee",
      version: this.version,
      phase: this.phase,
      players,
      order: [...this.order],
      standings: this.standings(),
      turnId: this.phase === "playing" ? this.turnId : null,
      dice: this.phase === "lobby" ? [0, 0, 0, 0, 0] : [...this.dice],
      held: [...this.held],
      rollsLeft: this.rollsLeft,
      preview: this.preview(),
      winners: this.winners,
      winner: this.winner,
      history: this.history,
      durationMs: this.roundDurationMs != null
        ? this.roundDurationMs
        : (this.phase === "playing" && this.roundStartedAt != null ? Math.max(0, now - this.roundStartedAt) : null),
    };
  }
}

export class YahtzeeStore {
  constructor({ max = 100 } = {}) {
    this.rooms = new Map();
    this.max = max;
  }

  get(id = "local") {
    const key = String(id || "local");
    let room = this.rooms.get(key);
    if (!room) {
      if (this.rooms.size >= this.max) {
        let oldestKey = null;
        let oldest = Infinity;
        for (const [k, r] of this.rooms) if (r.touchedAt < oldest) { oldest = r.touchedAt; oldestKey = k; }
        if (oldestKey) this.rooms.delete(oldestKey);
      }
      room = new YahtzeeRoom(key);
      this.rooms.set(key, room);
    }
    room.touchedAt = Date.now();
    return room;
  }

  peek(id = "local") {
    return this.rooms.get(String(id || "local")) || null;
  }
}

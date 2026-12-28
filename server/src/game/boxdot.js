export const BD_BOT_ID = "__bd_bot__";
export const BD_DIFFICULTIES = ["easy", "medium", "hard"];
export const BD_BOT_LABELS = { easy: "Mudah", medium: "Sedang", hard: "Sulit" };
export const BD_DEFAULT_BOT_DIFFICULTY = "medium";

// Dots and Boxes: size = dots per side. boxes = (size-1)^2.
// minPlayers/maxPlayers gate the lobby: 6x6 kotak = 3 pemain, 8x8 kotak = 3-4 pemain.
export const BD_MODES = {
  kecil: { label: "Kecil", size: 4, boxes: 3, minPlayers: 2, maxPlayers: 2 },   // 9 kotak
  sedang: { label: "Sedang", size: 5, boxes: 4, minPlayers: 2, maxPlayers: 2 }, // 16 kotak
  besar: { label: "Besar", size: 6, boxes: 5, minPlayers: 2, maxPlayers: 2 },   // 25 kotak
  trio: { label: "Trio", size: 7, boxes: 6, minPlayers: 3, maxPlayers: 3 },     // 36 kotak, 3 pemain
  pesta: { label: "Pesta", size: 9, boxes: 8, minPlayers: 3, maxPlayers: 4 },   // 64 kotak, 3-4 pemain
};
export const BD_DEFAULT_MODE = "sedang";

export function bdBotName(difficulty) {
  return `Bot ${BD_BOT_LABELS[difficulty] || BD_BOT_LABELS[BD_DEFAULT_BOT_DIFFICULTY]}`;
}

// Edge indices:
// horizontal edge (r, c): dot row r (0..size-1), col c (0..size-2)
//   idx = r * (size - 1) + c
// vertical edge (r, c): dot row r (0..size-2), col c (0..size-1)
//   idx = r * size + c
function insideEdge(size, orient, r, c) {
  if (orient === "h") {
    return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < size && c >= 0 && c < size - 1;
  }
  if (orient === "v") {
    return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < size - 1 && c >= 0 && c < size;
  }
  return false;
}

export function edgeIndex(size, orient, r, c) {
  return orient === "h" ? r * (size - 1) + c : r * size + c;
}

function hasEdge(state, orient, r, c) {
  if (!insideEdge(state.size, orient, r, c)) return false;
  const arr = orient === "h" ? state.hEdges : state.vEdges;
  return arr[edgeIndex(state.size, orient, r, c)] !== 0;
}

export function boxCompleted(state, br, bc) {
  const size = state.size;
  return hasEdge(state, "h", br, bc)
    && hasEdge(state, "h", br + 1, bc)
    && hasEdge(state, "v", br, bc)
    && hasEdge(state, "v", br, bc + 1);
}

// Empty boxes (r,c) touching an edge; each new edge can close at most two boxes.
export function adjacentBoxes(state, orient, r, c) {
  const size = state.size;
  const out = [];
  if (orient === "h") {
    if (r > 0) out.push([r - 1, c]);
    if (r < size - 1) out.push([r, c]);
  } else {
    if (c > 0) out.push([r, c - 1]);
    if (c < size - 1) out.push([r, c]);
  }
  return out;
}

function normalizeUsers(users) {
  const out = [];
  const seen = new Set();
  for (const user of Array.isArray(users) ? users : []) {
    if (!user || user.id == null) continue;
    const id = String(user.id);
    const isBot = !!user.isBot;
    if (!isBot && id === BD_BOT_ID) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const difficulty = isBot && BD_DIFFICULTIES.includes(user.difficulty)
      ? user.difficulty
      : BD_DEFAULT_BOT_DIFFICULTY;
    out.push({
      id,
      name: isBot ? bdBotName(difficulty) : String(user.name || "Player").slice(0, 32),
      isBot,
      difficulty: isBot ? difficulty : null,
    });
  }
  return out;
}

function publicPlayer(player) {
  return {
    id: player.id,
    name: player.name,
    isBot: !!player.isBot,
    difficulty: player.isBot ? player.difficulty : null,
    side: player.side,
  };
}

export class BdRoom {
  constructor(id = "local") {
    this.id = String(id || "local");
    this.touchedAt = Date.now();
    this.phase = "lobby";
    this.version = 0;
    this.mode = BD_DEFAULT_MODE;
    this.size = BD_MODES[BD_DEFAULT_MODE].size;
    this.hEdges = [];
    this.vEdges = [];
    this.boxes = [];
    this.scores = {};
    this.players = new Map();
    this.seats = [];
    this.turnId = null;
    this.turnCount = 0;
    this.winner = null;
    this.winners = [];
    this.draw = false;
    this.lastMove = null;
    this.startedAt = null;
    this.finishedAt = null;
    this.durationMs = null;
    this.bot = null;
  }

  setMode(mode) {
    if (this.phase !== "lobby") return { ok: false, reason: "Mode hanya bisa diganti di lobby." };
    if (!BD_MODES[mode]) return { ok: false, reason: "Mode tidak dikenal." };
    if (this.mode === mode) return { ok: true, changed: false, mode };
    if (BD_MODES[mode].minPlayers > 2) this.bot = null;
    this.mode = mode;
    this.size = BD_MODES[mode].size;
    this.version += 1;
    return { ok: true, changed: true, mode };
  }

  setBot(difficulty) {
    if (this.phase !== "lobby") return { ok: false, reason: "Bot hanya bisa diatur di lobby." };
    if (!BD_DIFFICULTIES.includes(difficulty)) return { ok: false, reason: "Kesulitan bot tidak dikenal." };
    const updated = !!this.bot;
    this.bot = {
      id: BD_BOT_ID,
      name: bdBotName(difficulty),
      isBot: true,
      difficulty,
    };
    this.version += 1;
    return { ok: true, updated, bot: { ...this.bot } };
  }

  removeBot() {
    if (this.phase !== "lobby") return { ok: false, reason: "Bot hanya bisa dihapus di lobby." };
    if (!this.bot) return { ok: false, reason: "Belum ada bot." };
    this.bot = null;
    this.version += 1;
    return { ok: true };
  }

  botPlayers() {
    return this.bot ? [{ ...this.bot }] : [];
  }

  // Host (first human) gets side 1 and the first move. All seated humans play (up to
  // mode max); a bot only fills the second seat when the host is alone in a 2-player mode.
  selectSeats(users) {
    const cfg = BD_MODES[this.mode];
    const all = normalizeUsers(users);
    const humans = all.filter((u) => !u.isBot);
    const bot = all.find((u) => u.isBot) || (this.bot ? normalizeUsers([this.bot])[0] : null);
    if (humans.length >= cfg.minPlayers) return humans.slice(0, cfg.maxPlayers);
    if (humans.length === 1 && bot && cfg.minPlayers <= 2) return [humans[0], bot];
    return null;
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
    const cfg = BD_MODES[this.mode];
    const seats = this.selectSeats(users);
    if (!seats) {
      const humans = normalizeUsers(users).filter((u) => !u.isBot).length;
      const need = cfg.minPlayers === cfg.maxPlayers
        ? `${cfg.minPlayers} pemain`
        : `${cfg.minPlayers}-${cfg.maxPlayers} pemain`;
      return { ok: false, reason: `Mode ${cfg.label} butuh ${need} (sekarang ${humans} manusia).` };
    }
    const { size } = BD_MODES[this.mode];
    this.size = size;
    this.phase = "playing";
    this.players = new Map();
    this.seats = [];
    this.scores = {};
    this.hEdges = Array(size * (size - 1)).fill(0);
    this.vEdges = Array((size - 1) * size).fill(0);
    this.boxes = Array((size - 1) * (size - 1)).fill(0);
    for (const [i, user] of seats.entries()) {
      const side = i + 1;
      const player = { ...user, side };
      this.players.set(user.id, player);
      this.seats.push(user.id);
      this.scores[user.id] = 0;
      if (player.isBot) {
        this.bot = { id: player.id, name: player.name, isBot: true, difficulty: player.difficulty };
      }
    }
    this.turnId = this.seats[0];
    this.turnCount = 0;
    this.winner = null;
    this.winners = [];
    this.draw = false;
    this.lastMove = null;
    this.startedAt = now;
    this.finishedAt = null;
    this.durationMs = null;
    this.version += 1;
    return { ok: true, snapshot: this.snapshot(now) };
  }

  currentPlayer() {
    return this.players.get(this.turnId) || null;
  }

  otherSeatId(userId) {
    if (!this.seats.includes(String(userId))) return null;
    const index = this.seats.indexOf(String(userId));
    return this.seats.length > 1 ? this.seats[(index + 1) % this.seats.length] : null;
  }

  finishGame(now, winner, draw = false) {
    this.phase = "finished";
    this.turnId = null;
    this.finishedAt = now;
    this.durationMs = this.startedAt != null ? Math.max(0, now - this.startedAt) : 0;
    this.winner = winner;
    this.winners = winner ? [{ id: winner.id, name: winner.name, side: winner.side, score: winner.score }] : [];
    this.draw = !!draw;
    this.version += 1;
  }

  allEdgesDrawn() {
    return this.hEdges.every((v) => v !== 0) && this.vEdges.every((v) => v !== 0);
  }

  drawEdge(userId, rawOrient, rawR, rawC, now = Date.now(), rng = Math.random) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    const id = String(userId);
    if (this.turnId !== id) return { ok: false, reason: "Bukan giliranmu." };
    const player = this.currentPlayer();
    if (!player) return { ok: false, reason: "Pemain tidak ditemukan." };
    const orient = String(rawOrient || "");
    const r = Number(rawR);
    const c = Number(rawC);
    if (!insideEdge(this.size, orient, r, c)) return { ok: false, reason: "Garis di luar papan." };
    const arr = orient === "h" ? this.hEdges : this.vEdges;
    const idx = edgeIndex(this.size, orient, r, c);
    if (arr[idx] !== 0) return { ok: false, reason: "Garis itu sudah ada." };

    const side = player.side;
    arr[idx] = side;
    const boxSide = this.size - 1;
    const gained = [];
    for (const [br, bc] of adjacentBoxes(this, orient, r, c)) {
      const bi = br * boxSide + bc;
      if (this.boxes[bi] === 0 && boxCompleted(this, br, bc)) {
        this.boxes[bi] = side;
        gained.push([br, bc]);
      }
    }
    this.scores[id] = (this.scores[id] || 0) + gained.length;
    this.turnCount += 1;
    this.lastMove = { kind: "edge", by: id, orient, r, c, boxes: gained.length };
    let finished = false;
    if (this.allEdgesDrawn()) {
      finished = true;
      this.finishByScores(now, this.seats, "boxes");
    } else if (gained.length === 0) {
      this.turnId = this.otherSeatId(id);
      this.version += 1;
    } else {
      // Completing a box keeps the turn; version bump for the snapshot.
      this.version += 1;
    }
    return {
      ok: true,
      finished,
      gained: gained.length,
      boxes: gained,
      snapshot: this.snapshot(now),
    };
  }

  finishByScores(now, ids, reason) {
    let top = -1;
    for (const id of ids) top = Math.max(top, this.scores[id] || 0);
    const leaders = ids.filter((id) => (this.scores[id] || 0) === top);
    if (leaders.length !== 1) {
      this.finishGame(now, null, true);
      return;
    }
    const winnerId = leaders[0];
    this.finishGame(now, {
      ...publicPlayer(this.players.get(winnerId)),
      score: top,
      reason,
    }, false);
  }

  forfeit(userId, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    const loserId = String(userId);
    if (!this.seats.includes(loserId)) return { ok: false, reason: "Bukan pemain." };
    const remaining = this.seats.filter((id) => id !== loserId);
    if (!remaining.length) return { ok: false, reason: "Pemain tidak ditemukan." };
    this.finishByScores(now, remaining, "forfeit");
    return { ok: true, winner: this.winner, snapshot: this.snapshot(now) };
  }

  toLobby() {
    this.phase = "lobby";
    this.size = BD_MODES[this.mode].size;
    this.hEdges = [];
    this.vEdges = [];
    this.boxes = [];
    this.scores = {};
    this.players = new Map();
    this.seats = [];
    this.turnId = null;
    this.turnCount = 0;
    this.winner = null;
    this.winners = [];
    this.draw = false;
    this.lastMove = null;
    this.startedAt = null;
    this.finishedAt = null;
    this.durationMs = null;
    this.version += 1;
    return { ok: true, snapshot: this.snapshot() };
  }

  snapshot(now = Date.now()) {
    const players = this.seats
      .map((id) => this.players.get(id))
      .filter(Boolean)
      .map(publicPlayer);
    return {
      game: "boxdot",
      version: this.version,
      phase: this.phase,
      mode: this.mode,
      modeLabel: BD_MODES[this.mode].label,
      size: this.size,
      boxCount: this.size - 1,
      hEdges: [...this.hEdges],
      vEdges: [...this.vEdges],
      boxes: [...this.boxes],
      scores: { ...this.scores },
      players,
      seats: [...this.seats],
      turnId: this.phase === "playing" ? this.turnId : null,
      turnCount: this.turnCount,
      winner: this.winner ? { ...this.winner } : null,
      winners: this.winners.map((w) => ({ ...w })),
      draw: this.draw,
      lastMove: this.lastMove ? structuredClone(this.lastMove) : null,
      bots: this.botPlayers(),
      bot: this.bot ? { ...this.bot } : null,
      durationMs: this.durationMs != null
        ? this.durationMs
        : (this.phase === "playing" && this.startedAt != null ? Math.max(0, now - this.startedAt) : 0),
    };
  }
}

export class BdStore {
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
      room = new BdRoom(key);
      this.rooms.set(key, room);
    }
    room.touchedAt = Date.now();
    return room;
  }

  peek(id = "local") {
    return this.rooms.get(String(id || "local")) || null;
  }
}

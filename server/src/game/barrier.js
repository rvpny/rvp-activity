export const BR_BOT_ID = "__br_bot__";
export const BR_DIFFICULTIES = ["easy", "medium", "hard"];
export const BR_BOT_LABELS = { easy: "Mudah", medium: "Sedang", hard: "Sulit" };
export const BR_DEFAULT_BOT_DIFFICULTY = "medium";

// mode -> board size (N×N squares, (N-1)×(N-1) wall slots) and walls per player.
export const BR_MODES = {
  cepat: { label: "Cepat", size: 7, walls: 6 },
  klasik: { label: "Klasik", size: 9, walls: 10 },
};
export const BR_DEFAULT_MODE = "cepat";

export function brBotName(difficulty) {
  return `Bot ${BR_BOT_LABELS[difficulty] || BR_BOT_LABELS[BR_DEFAULT_BOT_DIFFICULTY]}`;
}

// Wall coordinates: h wall at (r, c) occupies the groove below row r spanning cols c..c+1
// (0 <= r < size-1, 0 <= c < size-1). v wall at (r, c) occupies the groove right of col c
// spanning rows r..r+1. Absent entries are 0.
function inside(size, r, c) {
  return r >= 0 && r < size && c >= 0 && c < size;
}

// Walls are 1-indexed to match the pinned arrays; 0 means empty.
function wallAt(walls, isH, size, r, c) {
  if (r < 0 || r >= size - 1 || c < 0 || c >= size - 1) return false;
  const idx = (isH ? 0 : (size - 1) * (size - 1)) + r * (size - 1) + c;
  return walls[idx] === 1;
}

export function edgeBlocked(walls, size, r1, c1, r2, c2) {
  if (r1 === r2) {
    const c = Math.min(c1, c2);
    return wallAt(walls, false, size, r1 - 1, c) || wallAt(walls, false, size, r1, c);
  }
  const r = Math.min(r1, r2);
  return wallAt(walls, true, size, r, c1 - 1) || wallAt(walls, true, size, r, c1);
}

// Shortest number of steps from (r, c) to goalRow, ignoring pawns.
export function distanceToRow(walls, size, from, goalRow) {
  const seen = new Uint8Array(size * size);
  let frontier = [from.r * size + from.c];
  seen[frontier[0]] = 1;
  let dist = 0;
  while (frontier.length) {
    const next = [];
    for (const idx of frontier) {
      const r = Math.floor(idx / size);
      const c = idx % size;
      if (r === goalRow) return dist;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nr = r + dr;
        const nc = c + dc;
        if (!inside(size, nr, nc) || seen[nr * size + nc]) continue;
        if (edgeBlocked(walls, size, r, c, nr, nc)) continue;
        seen[nr * size + nc] = 1;
        next.push(nr * size + nc);
      }
    }
    frontier = next;
    dist += 1;
  }
  return Infinity;
}

export function wallSlotIndex(size, orient, r, c) {
  return (orient === "h" ? 0 : (size - 1) * (size - 1)) + r * (size - 1) + c;
}

function wallInvalidReason(walls, size, orient, r, c) {
  const slots = size - 1;
  if (orient !== "h" && orient !== "v") return "Arah penghalang tidak valid.";
  if (!Number.isInteger(r) || !Number.isInteger(c)) return "Posisi penghalang tidak valid.";
  if (r < 0 || r >= slots || c < 0 || c >= slots) return "Penghalang di luar papan.";
  if (wallAt(walls, orient === "h", size, r, c)) return "Sudah ada penghalang di situ.";
  if (orient === "h") {
    // Forbidden: vertical walls crossing (r,c), ending on h (r,c), or touching h's ends from above/below.
    for (const [vr, vc] of [[r, c], [r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
      if (wallAt(walls, false, size, vr, vc)) return "Penghalang menyilang penghalang lain.";
    }
  } else {
    for (const [hr, hc] of [[r, c], [r, c - 1], [r, c + 1], [r - 1, c], [r + 1, c]]) {
      if (wallAt(walls, true, size, hr, hc)) return "Penghalang menyilang penghalang lain.";
    }
  }
  return null;
}

// Why can't fully valid walls be placed: return null when legal for `pawn`.
export function wallBlockedReason(walls, size, pawn, goalRow, orient, r, c) {
  const before = distanceToRow(walls, size, pawn, goalRow);
  const idx = wallSlotIndex(size, orient, r, c);
  walls[idx] = 1;
  const after = distanceToRow(walls, size, pawn, goalRow);
  walls[idx] = 0;
  if (before !== Infinity && after === Infinity) return "Penghalang menutup total jalan pemain.";
  return null;
}

export function canPlaceWall(state, orient, r, c) {
  const bad = wallInvalidReason(state.walls, state.size, orient, r, c);
  if (bad) return bad;
  const size = state.size;
  const idx = wallSlotIndex(size, orient, r, c);
  const before = state.seats.map((id) => {
    const goal = state.seats[0] === id ? 0 : size - 1;
    const oppId = state.seats.find((s) => s !== id);
    const pawn = state.positions[id];
    const opp = oppId ? state.positions[oppId] : null;
    return { pawn, goal, opp, dist: distanceToRow(state.walls, size, pawn, goal) };
  });
  state.walls[idx] = 1;
  let blocked = null;
  try {
    for (const item of before) {
      if (item.dist !== Infinity && distanceToRow(state.walls, size, item.pawn, item.goal) === Infinity) {
        blocked = "Penghalang menutup total jalan pemain.";
        break;
      }
      if (movesFrom(state.walls, size, item.pawn, item.opp).length === 0) {
        blocked = "Penghalang mengurung pemain.";
        break;
      }
    }
  } finally {
    state.walls[idx] = 0;
  }
  return blocked;
}

function movesFrom(walls, size, from, opp) {
  const moves = [];
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const nr = from.r + dr;
    const nc = from.c + dc;
    if (!inside(size, nr, nc)) continue;
    if (opp && opp.r === nr && opp.c === nc) {
      // Opponent is directly ahead: only jump if the gap to the opponent is open.
      if (edgeBlocked(walls, size, from.r, from.c, nr, nc)) continue;
      // Straight jump first, diagonal jump if that landing is blocked.
      const lr = nr + dr;
      const lc = nc + dc;
      if (inside(size, lr, lc) && !edgeBlocked(walls, size, nr, nc, lr, lc)) {
        moves.push({ r: lr, c: lc });
      } else {
        for (const [ddr, ddc] of dr !== 0 ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]]) {
          const r = nr + ddr;
          const c = nc + ddc;
          if (!inside(size, r, c) || (r === from.r && c === from.c)) continue;
          if (edgeBlocked(walls, size, nr, nc, r, c)) continue;
          moves.push({ r, c });
        }
      }
    } else if (!edgeBlocked(walls, size, from.r, from.c, nr, nc)) {
      moves.push({ r: nr, c: nc });
    }
  }
  return moves;
}

export function pawnMoves(state, id) {
  const from = state.positions[id];
  const oppId = state.seats.find((s) => s !== id);
  const opp = oppId ? state.positions[oppId] : null;
  return movesFrom(state.walls, state.size, from, opp);
}

// Walls that could block the edge between two adjacent squares; all are validated by canPlaceWall.
export function wallCandidate(state, r1, c1, r2, c2) {
  const size = state.size;
  if (r1 === r2) {
    const c = Math.min(c1, c2);
    return [{ orient: "v", r: r1, c }];
  }
  const r = Math.min(r1, r2);
  return [{ orient: "h", r, c: c1 }];
}

function normalizeUsers(users) {
  const out = [];
  const seen = new Set();
  for (const user of Array.isArray(users) ? users : []) {
    if (!user || user.id == null) continue;
    const id = String(user.id);
    const isBot = !!user.isBot;
    if (!isBot && id === BR_BOT_ID) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const difficulty = isBot && BR_DIFFICULTIES.includes(user.difficulty)
      ? user.difficulty
      : BR_DEFAULT_BOT_DIFFICULTY;
    out.push({
      id,
      name: isBot ? brBotName(difficulty) : String(user.name || "Player").slice(0, 32),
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

export class BarrierRoom {
  constructor(id = "local") {
    this.id = String(id || "local");
    this.touchedAt = Date.now();
    this.phase = "lobby";
    this.version = 0;
    this.mode = BR_DEFAULT_MODE;
    this.size = BR_MODES[BR_DEFAULT_MODE].size;
    this.walls = [];
    this.positions = {};
    this.wallsLeft = {};
    this.players = new Map();
    this.seats = [];
    this.turnId = null;
    this.turnCount = 0;
    this.winner = null;
    this.winners = [];
    this.winPath = [];
    this.lastMove = null;
    this.startedAt = null;
    this.finishedAt = null;
    this.durationMs = null;
    this.bot = null;
  }

  setMode(mode) {
    if (this.phase !== "lobby") return { ok: false, reason: "Mode hanya bisa diganti di lobby." };
    if (!BR_MODES[mode]) return { ok: false, reason: "Mode tidak dikenal." };
    if (this.mode === mode) return { ok: true, changed: false, mode };
    this.mode = mode;
    this.size = BR_MODES[mode].size;
    this.version += 1;
    return { ok: true, changed: true, mode };
  }

  setBot(difficulty) {
    if (this.phase !== "lobby") return { ok: false, reason: "Bot hanya bisa diatur di lobby." };
    if (!BR_DIFFICULTIES.includes(difficulty)) return { ok: false, reason: "Kesulitan bot tidak dikenal." };
    const updated = !!this.bot;
    this.bot = {
      id: BR_BOT_ID,
      name: brBotName(difficulty),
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

  // Host (first human) gets the bottom seat and the first move; bot only seats a lone host.
  selectSeats(users) {
    const all = normalizeUsers(users);
    const humans = all.filter((u) => !u.isBot);
    const bot = all.find((u) => u.isBot) || (this.bot ? normalizeUsers([this.bot])[0] : null);
    if (humans.length >= 2) return humans.slice(0, 2);
    if (humans.length === 1 && bot) return [humans[0], bot];
    if (!bot && all.length === 2) return all.slice(0, 2);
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
    const seats = this.selectSeats(users);
    if (!seats) return { ok: false, reason: "Butuh 2 pemain atau tambah bot." };
    const { size, walls } = BR_MODES[this.mode];
    this.size = size;
    this.phase = "playing";
    this.players = new Map();
    this.seats = [];
    this.positions = {};
    this.wallsLeft = {};
    this.walls = Array((size - 1) * (size - 1) * 2).fill(0);
    for (const [i, user] of seats.entries()) {
      const side = i + 1;
      const player = { ...user, side };
      this.players.set(user.id, player);
      this.seats.push(user.id);
      this.wallsLeft[user.id] = walls;
      this.positions[user.id] = side === 1 ? { r: size - 1, c: Math.floor(size / 2) } : { r: 0, c: Math.floor(size / 2) };
      if (player.isBot) {
        this.bot = { id: player.id, name: player.name, isBot: true, difficulty: player.difficulty };
      }
    }
    this.turnId = this.seats[0];
    this.turnCount = 0;
    this.winner = null;
    this.winners = [];
    this.winPath = [];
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
    return this.seats.find((id) => id !== String(userId)) || null;
  }

  goalRowFor(id) {
    return this.seats[0] === id ? 0 : this.size - 1;
  }

  finishGame(now, winner, winPath = []) {
    this.phase = "finished";
    this.turnId = null;
    this.finishedAt = now;
    this.durationMs = this.startedAt != null ? Math.max(0, now - this.startedAt) : 0;
    this.winner = winner;
    this.winners = winner ? [{ id: winner.id, name: winner.name, side: winner.side }] : [];
    this.winPath = [...winPath];
    this.version += 1;
  }

  applyMove(player, from, to, now) {
    this.positions[player.id] = { r: to.r, c: to.c };
    this.turnCount += 1;
    this.lastMove = { kind: "move", by: player.id, from: { ...from }, to: { ...to } };
    if (this.positions[player.id].r === this.goalRowFor(player.id)) {
      this.finishGame(now, { ...publicPlayer(player), reason: "reach" });
      return { ok: true, finished: true, snapshot: this.snapshot(now) };
    }
    this.turnId = this.otherSeatId(player.id);
    this.version += 1;
    return { ok: true, finished: false, snapshot: this.snapshot(now) };
  }

  move(userId, to, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    const id = String(userId);
    if (this.turnId !== id) return { ok: false, reason: "Bukan giliranmu." };
    const player = this.currentPlayer();
    if (!player) return { ok: false, reason: "Pemain tidak ditemukan." };
    const r = Number(to?.r);
    const c = Number(to?.c);
    if (!Number.isInteger(r) || !Number.isInteger(c)) return { ok: false, reason: "Tujuan tidak valid." };
    const legal = pawnMoves(this.snapshot(), id).some((m) => m.r === r && m.c === c);
    if (!legal) return { ok: false, reason: "Langkah tidak valid." };
    const from = { ...this.positions[id] };
    return this.applyMove(player, from, { r, c }, now);
  }

  placeWall(userId, rawOrient, rawR, rawC, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    const id = String(userId);
    if (this.turnId !== id) return { ok: false, reason: "Bukan giliranmu." };
    const player = this.currentPlayer();
    if (!player) return { ok: false, reason: "Pemain tidak ditemukan." };
    if ((this.wallsLeft[id] || 0) <= 0) return { ok: false, reason: "Penghalangmu habis." };
    const orient = String(rawOrient || "");
    const r = Number(rawR);
    const c = Number(rawC);
    const bad = canPlaceWall(this, orient, r, c);
    if (bad) return { ok: false, reason: bad };
    this.walls[wallSlotIndex(this.size, orient, r, c)] = 1;
    this.wallsLeft[id] -= 1;
    this.turnCount += 1;
    this.lastMove = { kind: "wall", by: player.id, orient, r, c };
    this.turnId = this.otherSeatId(player.id);
    this.version += 1;
    return { ok: true, finished: false, snapshot: this.snapshot(now) };
  }

  forfeit(userId, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    const loserId = String(userId);
    if (!this.seats.includes(loserId)) return { ok: false, reason: "Bukan pemain." };
    const winner = this.players.get(this.otherSeatId(loserId));
    if (!winner) return { ok: false, reason: "Pemain tidak ditemukan." };
    this.finishGame(now, { ...publicPlayer(winner), reason: "forfeit" });
    return { ok: true, winner: this.winner, snapshot: this.snapshot(now) };
  }

  toLobby() {
    this.phase = "lobby";
    this.size = BR_MODES[this.mode].size;
    this.walls = [];
    this.positions = {};
    this.wallsLeft = {};
    this.players = new Map();
    this.seats = [];
    this.turnId = null;
    this.turnCount = 0;
    this.winner = null;
    this.winners = [];
    this.winPath = [];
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
      game: "barrier",
      version: this.version,
      phase: this.phase,
      mode: this.mode,
      modeLabel: BR_MODES[this.mode].label,
      size: this.size,
      walls: [...this.walls],
      wallsLeft: { ...this.wallsLeft },
      positions: Object.fromEntries(Object.entries(this.positions).map(([k, p]) => [k, { ...p }])),
      players,
      seats: [...this.seats],
      turnId: this.phase === "playing" ? this.turnId : null,
      turnCount: this.turnCount,
      winner: this.winner ? { ...this.winner } : null,
      winners: this.winners.map((w) => ({ ...w })),
      winPath: [...this.winPath],
      lastMove: this.lastMove ? structuredClone(this.lastMove) : null,
      legalMoves: this.phase === "playing" ? pawnMoves(this, this.turnId) : [],
      bots: this.botPlayers(),
      bot: this.bot ? { ...this.bot } : null,
      durationMs: this.durationMs != null
        ? this.durationMs
        : (this.phase === "playing" && this.startedAt != null ? Math.max(0, now - this.startedAt) : null),
    };
  }
}

export class BarrierStore {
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
      room = new BarrierRoom(key);
      this.rooms.set(key, room);
    }
    room.touchedAt = Date.now();
    return room;
  }

  peek(id = "local") {
    return this.rooms.get(String(id || "local")) || null;
  }
}

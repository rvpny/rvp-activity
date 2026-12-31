export const REVERSI_SIZE = 8;
export const REVERSI_DIRECTIONS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

export function cellIndex(row, col) {
  return row * REVERSI_SIZE + col;
}

export function initialBoard() {
  const board = Array(REVERSI_SIZE * REVERSI_SIZE).fill(0);
  board[cellIndex(3, 3)] = 2;
  board[cellIndex(3, 4)] = 1;
  board[cellIndex(4, 3)] = 1;
  board[cellIndex(4, 4)] = 2;
  return board;
}

function normalizeUsers(users) {
  const out = [];
  const seen = new Set();
  for (const user of Array.isArray(users) ? users : []) {
    if (!user?.id) continue;
    const id = String(user.id);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: String(user.name || "Player").slice(0, 32) });
  }
  return out;
}

export function flipsFor(board, player, cell) {
  const index = Number(cell);
  if (!Number.isInteger(index) || index < 0 || index >= board.length || board[index] !== 0) return [];
  const row = Math.floor(index / REVERSI_SIZE);
  const col = index % REVERSI_SIZE;
  const out = [];
  for (const [dr, dc] of REVERSI_DIRECTIONS) {
    const line = [];
    let r = row + dr;
    let c = col + dc;
    while (r >= 0 && r < REVERSI_SIZE && c >= 0 && c < REVERSI_SIZE && board[cellIndex(r, c)] === 3 - player) {
      line.push(cellIndex(r, c));
      r += dr;
      c += dc;
    }
    if (line.length && r >= 0 && r < REVERSI_SIZE && c >= 0 && c < REVERSI_SIZE && board[cellIndex(r, c)] === player) {
      out.push(...line);
    }
  }
  return out;
}

export function legalMoves(board, player) {
  return board
    .map((value, cell) => (value === 0 && flipsFor(board, player, cell).length ? cell : -1))
    .filter((cell) => cell >= 0);
}

function scoreBoard(board, seats, players) {
  return seats.map((id, i) => ({
    id,
    name: players.get(id).name,
    discs: board.filter((value) => value === i + 1).length,
  })).sort((a, b) => b.discs - a.discs || a.name.localeCompare(b.name));
}

export class ReversiRoom {
  constructor(id = "local") {
    this.id = String(id);
    this.touchedAt = Date.now();
    this.phase = "lobby";
    this.version = 0;
    this.players = new Map();
    this.seats = [];
    this.board = initialBoard();
    this.turnId = null;
    this.winner = null;
    this.winners = [];
    this.lastMove = null;
    this.startedAt = null;
    this.durationMs = null;
  }

  addPlayer(user) {
    if (!user?.id || this.phase !== "lobby") return null;
    const id = String(user.id);
    const name = String(user.name || "Player").slice(0, 32);
    if (this.players.has(id)) {
      this.players.get(id).name = name;
    } else if (this.players.size < 2) {
      this.players.set(id, { id, name });
      this.seats.push(id);
    }
    return this.players.get(id) || null;
  }

  beginRound(users, now) {
    const list = normalizeUsers(users).slice(0, 2);
    if (list.length < 2) return { ok: false, reason: "Butuh 2 pemain." };
    this.players = new Map(list.map((user) => [user.id, user]));
    this.seats = list.map((user) => user.id);
    this.board = initialBoard();
    this.phase = "playing";
    this.turnId = this.seats[0];
    this.winner = null;
    this.winners = [];
    this.lastMove = null;
    this.startedAt = now;
    this.durationMs = null;
    this.version += 1;
    return { ok: true, snapshot: this.snapshot(now) };
  }

  start(users, now = Date.now()) {
    if (this.phase !== "lobby") return { ok: false, reason: "Game sudah berjalan." };
    return this.beginRound(users, now);
  }

  again(users, now = Date.now()) {
    if (this.phase !== "finished") return { ok: false, reason: "Game belum selesai." };
    return this.beginRound(users, now);
  }

  place(userId, rawCell, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    if (this.turnId !== String(userId)) return { ok: false, reason: "Bukan giliranmu." };
    const cell = Number(rawCell);
    if (!Number.isInteger(cell) || cell < 0 || cell >= this.board.length) {
      return { ok: false, reason: "Kotak tidak valid." };
    }
    const player = this.seats.indexOf(this.turnId) + 1;
    const flips = flipsFor(this.board, player, cell);
    if (!flips.length) return { ok: false, reason: "Langkah tidak sah." };
    this.board[cell] = player;
    for (const flipped of flips) this.board[flipped] = player;
    this.lastMove = { cell, player, flips: flips.length };
    this.version += 1;
    this.advanceTurn(now);
    return { ok: true, snapshot: this.snapshot(now) };
  }

  advanceTurn(now) {
    const other = this.seats.find((id) => id !== this.turnId);
    if (legalMoves(this.board, this.seats.indexOf(other) + 1).length) {
      this.turnId = other;
      return;
    }
    if (legalMoves(this.board, this.seats.indexOf(this.turnId) + 1).length) return;
    this.finishByScore(now);
  }

  finishByScore(now) {
    const counts = scoreBoard(this.board, this.seats, this.players);
    const max = Math.max(...counts.map((player) => player.discs));
    this.winners = counts.filter((player) => player.discs === max);
    this.winner = this.winners.length === 1
      ? { ...this.winners[0], reason: "score" }
      : { tied: true, discs: max };
    this.finish(now);
  }

  finish(now) {
    this.phase = "finished";
    this.turnId = null;
    this.durationMs = this.startedAt == null ? 0 : Math.max(0, now - this.startedAt);
    this.version += 1;
  }

  forfeit(userId, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    const loserId = String(userId);
    if (!this.seats.includes(loserId)) return { ok: false, reason: "Bukan pemain." };
    const winnerId = this.seats.find((id) => id !== loserId);
    const winner = this.players.get(winnerId);
    if (!winner) return { ok: false, reason: "Pemain tidak ditemukan." };
    this.winners = [{ ...winner, reason: "forfeit" }];
    this.winner = this.winners[0];
    this.finish(now);
    return { ok: true, snapshot: this.snapshot(now) };
  }

  toLobby() {
    this.phase = "lobby";
    this.players = new Map();
    this.seats = [];
    this.board = initialBoard();
    this.turnId = null;
    this.winner = null;
    this.winners = [];
    this.lastMove = null;
    this.startedAt = null;
    this.durationMs = null;
    this.version += 1;
    return { ok: true, snapshot: this.snapshot() };
  }

  snapshot(now = Date.now()) {
    return {
      game: "reversi",
      version: this.version,
      phase: this.phase,
      board: [...this.board],
      players: this.seats
        .map((id, i) => ({ ...this.players.get(id), disc: i + 1 }))
        .filter(Boolean),
      seats: [...this.seats],
      turnId: this.phase === "playing" ? this.turnId : null,
      legalMoves: this.phase === "playing" && this.turnId
        ? legalMoves(this.board, this.seats.indexOf(this.turnId) + 1)
        : [],
      winner: this.winner,
      winners: this.winners,
      lastMove: this.lastMove,
      durationMs: this.durationMs ?? (this.startedAt ? Math.max(0, now - this.startedAt) : null),
    };
  }
}

export class ReversiStore {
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
      room = new ReversiRoom(key);
      this.rooms.set(key, room);
    }
    room.touchedAt = Date.now();
    return room;
  }

  peek(id = "local") {
    return this.rooms.get(String(id || "local")) || null;
  }
}

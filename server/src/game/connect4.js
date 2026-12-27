export const ROWS = 6;
export const COLS = 7;
export const C4_BOT_ID = "__c4_bot__";
export const C4_DIFFICULTIES = ["easy", "medium", "hard"];
export const C4_BOT_LABELS = { easy: "Mudah", medium: "Sedang", hard: "Sulit" };
export const C4_DEFAULT_BOT_DIFFICULTY = "medium";

export function c4BotName(difficulty) {
  return `Bot ${C4_BOT_LABELS[difficulty] || C4_BOT_LABELS[C4_DEFAULT_BOT_DIFFICULTY]}`;
}

export function emptyBoard() {
  return Array(ROWS * COLS).fill(0);
}

export function cellIndex(row, col) {
  return row * COLS + col;
}

export function validColumns(board) {
  const out = [];
  for (let c = 0; c < COLS; c++) {
    if (board[cellIndex(0, c)] === 0) out.push(c);
  }
  return out;
}

export function dropRow(board, col) {
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[cellIndex(r, col)] === 0) return r;
  }
  return -1;
}

const DIRECTIONS = [[0, 1], [1, 0], [1, 1], [1, -1]];

export function findWinningLine(board, row, col, disc) {
  if (!disc) return null;
  for (const [dr, dc] of DIRECTIONS) {
    const back = [];
    let r = row - dr;
    let c = col - dc;
    while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[cellIndex(r, c)] === disc) {
      back.unshift(cellIndex(r, c));
      r -= dr;
      c -= dc;
    }
    const forward = [];
    r = row + dr;
    c = col + dc;
    while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[cellIndex(r, c)] === disc) {
      forward.push(cellIndex(r, c));
      r += dr;
      c += dc;
    }
    const line = [...back, cellIndex(row, col), ...forward];
    if (line.length >= 4) return line;
  }
  return null;
}

function normalizeUsers(users) {
  const out = [];
  const seen = new Set();
  for (const user of Array.isArray(users) ? users : []) {
    if (!user || user.id == null) continue;
    const id = String(user.id);
    const isBot = !!user.isBot;
    if (!isBot && id === C4_BOT_ID) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const difficulty = isBot && C4_DIFFICULTIES.includes(user.difficulty)
      ? user.difficulty
      : C4_DEFAULT_BOT_DIFFICULTY;
    out.push({
      id,
      name: isBot ? c4BotName(difficulty) : String(user.name || "Player").slice(0, 32),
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
    disc: player.disc,
  };
}

export class Connect4Room {
  constructor(id = "local") {
    this.id = String(id || "local");
    this.touchedAt = Date.now();
    this.phase = "lobby";
    this.version = 0;
    this.board = emptyBoard();
    this.players = new Map();
    this.seats = [];
    this.turnId = null;
    this.winner = null;
    this.winners = [];
    this.draw = false;
    this.winningLine = [];
    this.moves = 0;
    this.lastMove = null;
    this.startedAt = null;
    this.finishedAt = null;
    this.durationMs = null;
    this.bot = null;
  }

  setBot(difficulty) {
    if (this.phase !== "lobby") return { ok: false, reason: "Bot hanya bisa diatur di lobby." };
    if (!C4_DIFFICULTIES.includes(difficulty)) return { ok: false, reason: "Kesulitan bot tidak dikenal." };
    const updated = !!this.bot;
    this.bot = {
      id: C4_BOT_ID,
      name: c4BotName(difficulty),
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

  selectSeats(users) {
    const all = normalizeUsers(users);
    const bot = all.find((u) => u.isBot) || (this.bot ? normalizeUsers([this.bot])[0] : null);
    const humans = all.filter((u) => !u.isBot);
    if (bot && humans.length >= 1) return [humans[0], bot];
    if (humans.length >= 2) return humans.slice(0, 2);
    if (!bot && all.length >= 2) return all.slice(0, 2);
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
    this.players = new Map();
    this.seats = [];
    for (const [i, user] of seats.entries()) {
      const player = { ...user, disc: i + 1 };
      this.players.set(user.id, player);
      this.seats.push(user.id);
      if (player.isBot) {
        this.bot = { id: player.id, name: player.name, isBot: true, difficulty: player.difficulty };
      }
    }
    this.phase = "playing";
    this.board = emptyBoard();
    this.turnId = this.seats[0];
    this.winner = null;
    this.winners = [];
    this.draw = false;
    this.winningLine = [];
    this.moves = 0;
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

  drop(userId, rawColumn, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    if (this.turnId !== String(userId)) return { ok: false, reason: "Bukan giliranmu." };
    const column = Number(rawColumn);
    if (!Number.isInteger(column) || column < 0 || column >= COLS) {
      return { ok: false, reason: "Kolom tidak valid." };
    }
    const row = dropRow(this.board, column);
    if (row < 0) return { ok: false, reason: "Kolom sudah penuh." };

    const player = this.currentPlayer();
    const disc = player.disc;
    const cell = cellIndex(row, column);
    this.board[cell] = disc;
    this.moves += 1;
    this.lastMove = { row, column, cell, disc, userId: player.id };

    const line = findWinningLine(this.board, row, column, disc);
    if (line) {
      this.finishGame(now, {
        winner: { ...publicPlayer(player), reason: "win", line: [...line] },
        line,
      });
    } else if (this.moves >= ROWS * COLS) {
      this.finishGame(now, { winner: null, line: [] });
    } else {
      this.turnId = this.otherSeatId(player.id);
      this.version += 1;
    }
    return {
      ok: true,
      column,
      row,
      cell,
      disc,
      line: line || [],
      winner: this.winner,
      draw: this.draw,
      finished: this.phase === "finished",
      snapshot: this.snapshot(now),
    };
  }

  forfeit(userId, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    const loserId = String(userId);
    if (!this.seats.includes(loserId)) return { ok: false, reason: "Bukan pemain." };
    const winnerId = this.otherSeatId(loserId);
    const winner = this.players.get(winnerId);
    if (!winner) return { ok: false, reason: "Pemain tidak ditemukan." };
    this.finishGame(now, {
      winner: { ...publicPlayer(winner), reason: "forfeit", line: [] },
      line: [],
    });
    return { ok: true, winner: this.winner, snapshot: this.snapshot(now) };
  }

  finishGame(now, { winner, line }) {
    this.phase = "finished";
    this.turnId = null;
    this.finishedAt = now;
    this.durationMs = this.startedAt != null ? Math.max(0, now - this.startedAt) : 0;
    this.winner = winner || null;
    this.winners = winner ? [{ id: winner.id, name: winner.name, disc: winner.disc }] : [];
    this.draw = !winner;
    this.winningLine = [...line];
    this.version += 1;
  }

  toLobby() {
    this.phase = "lobby";
    this.board = emptyBoard();
    this.players = new Map();
    this.seats = [];
    this.turnId = null;
    this.winner = null;
    this.winners = [];
    this.draw = false;
    this.winningLine = [];
    this.moves = 0;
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
      game: "connect4",
      version: this.version,
      phase: this.phase,
      rows: ROWS,
      cols: COLS,
      board: [...this.board],
      players,
      seats: [...this.seats],
      turnId: this.phase === "playing" ? this.turnId : null,
      winner: this.winner ? { ...this.winner, line: [...this.winner.line] } : null,
      winners: this.winners.map((w) => ({ ...w })),
      draw: this.draw,
      winningLine: [...this.winningLine],
      moves: this.moves,
      lastMove: this.lastMove ? { ...this.lastMove } : null,
      bots: this.botPlayers(),
      bot: this.bot ? { ...this.bot } : null,
      durationMs: this.durationMs != null
        ? this.durationMs
        : (this.phase === "playing" && this.startedAt != null ? Math.max(0, now - this.startedAt) : null),
    };
  }
}

export class Connect4Store {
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
      room = new Connect4Room(key);
      this.rooms.set(key, room);
    }
    room.touchedAt = Date.now();
    return room;
  }

  peek(id = "local") {
    return this.rooms.get(String(id || "local")) || null;
  }
}

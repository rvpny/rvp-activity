export const WORDCHAIN_TURNS = 5;
export const WORDCHAIN_MIN_LETTERS = 2;
export const WORDCHAIN_MAX_LETTERS = 24;

export function normalizeWord(value) {
  return String(value ?? "").trim().toUpperCase();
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

export class WordchainRoom {
  constructor(id = "local") {
    this.id = String(id);
    this.touchedAt = Date.now();
    this.phase = "lobby";
    this.version = 0;
    this.players = new Map();
    this.order = [];
    this.turnIndex = 0;
    this.words = [];
    this.winner = null;
    this.winners = [];
    this.startedAt = null;
    this.durationMs = null;
  }

  get turnId() {
    return this.phase === "playing" ? this.order[this.turnIndex] ?? null : null;
  }

  addPlayer(user) {
    if (!user?.id || this.phase !== "lobby") return null;
    const id = String(user.id);
    const name = String(user.name || "Player").slice(0, 32);
    if (this.players.has(id)) {
      this.players.get(id).name = name;
    } else {
      this.players.set(id, { id, name, score: 0 });
      this.order.push(id);
    }
    return this.players.get(id);
  }

  beginRound(users, now) {
    const list = normalizeUsers(users);
    if (list.length < 2) return { ok: false, reason: "Butuh minimal 2 pemain." };
    this.players = new Map(list.map((user) => [user.id, { ...user, score: 0 }]));
    this.order = list.map((user) => user.id);
    this.turnIndex = 0;
    this.words = [];
    this.winner = null;
    this.winners = [];
    this.phase = "playing";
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

  submit(userId, rawWord, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    if (this.order[this.turnIndex] !== String(userId)) return { ok: false, reason: "Bukan giliranmu." };
    const word = normalizeWord(rawWord);
    if (!/^[A-Z]+$/.test(word) || word.length < WORDCHAIN_MIN_LETTERS || word.length > WORDCHAIN_MAX_LETTERS) {
      return { ok: false, reason: "Kata harus 2-24 huruf A-Z." };
    }
    const last = this.words.at(-1);
    if (last && word[0] !== last.at(-1)) {
      return { ok: false, reason: `Kata harus dimulai dengan huruf ${last.at(-1)}.` };
    }
    if (this.words.includes(word)) return { ok: false, reason: "Kata itu sudah dipakai." };

    this.words.push(word);
    this.players.get(String(userId)).score += 1;
    this.version += 1;
    this.turnIndex = (this.turnIndex + 1) % this.order.length;
    if (this.words.length >= this.order.length * WORDCHAIN_TURNS) this.finish(now);
    return { ok: true, word, snapshot: this.snapshot(now) };
  }

  finish(now, { excludeId = null, reason = "score" } = {}) {
    const eligible = this.order
      .filter((id) => id !== excludeId)
      .map((id) => this.players.get(id))
      .filter(Boolean);
    const max = eligible.length ? Math.max(...eligible.map((player) => player.score)) : 0;
    this.winners = eligible
      .filter((player) => player.score === max)
      .map((player) => ({ ...player, reason }));
    this.winner = this.winners.length === 1
      ? this.winners[0]
      : { tied: true, score: max, reason };
    this.phase = "finished";
    this.turnIndex = 0;
    this.durationMs = this.startedAt == null ? 0 : Math.max(0, now - this.startedAt);
    this.version += 1;
  }

  forfeit(userId, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    const id = String(userId);
    if (!this.order.includes(id)) return { ok: false, reason: "Bukan pemain." };
    this.finish(now, { excludeId: id, reason: "forfeit" });
    return { ok: true, snapshot: this.snapshot(now) };
  }

  toLobby() {
    this.phase = "lobby";
    this.players = new Map();
    this.order = [];
    this.turnIndex = 0;
    this.words = [];
    this.winner = null;
    this.winners = [];
    this.startedAt = null;
    this.durationMs = null;
    this.version += 1;
    return { ok: true, snapshot: this.snapshot() };
  }

  snapshot(now = Date.now()) {
    return {
      game: "wordchain",
      version: this.version,
      phase: this.phase,
      players: this.order.map((id) => this.players.get(id)).filter(Boolean),
      order: [...this.order],
      turnId: this.phase === "playing" ? this.order[this.turnIndex] : null,
      words: [...this.words],
      lastLetter: this.words.at(-1)?.at(-1) || null,
      wordsPerPlayer: WORDCHAIN_TURNS,
      winner: this.winner,
      winners: this.winners,
      durationMs: this.durationMs ?? (this.startedAt ? Math.max(0, now - this.startedAt) : null),
    };
  }
}

export class WordchainStore {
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
      room = new WordchainRoom(key);
      this.rooms.set(key, room);
    }
    room.touchedAt = Date.now();
    return room;
  }

  peek(id = "local") {
    return this.rooms.get(String(id || "local")) || null;
  }
}

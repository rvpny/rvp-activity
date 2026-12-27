import { loadWordPack } from "./kata-words.js";

export const KATA_WRONG_LIMIT = 3;
export const KATA_POINTS = 10;

const DEFAULT_ROUND_MS = 60_000;
const DEFAULT_REVEAL_MS = 3_500;
const DEFAULT_ROUNDS = 5;

function envInt(env, name, fallback, min, max) {
  const raw = env?.[name];
  if (raw == null || String(raw).trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

export function kataConfigFromEnv(env = process.env) {
  return {
    roundMs: envInt(env, "KATA_ROUND_MS", DEFAULT_ROUND_MS, 50, 600_000),
    revealMs: envInt(env, "KATA_REVEAL_MS", DEFAULT_REVEAL_MS, 0, 60_000),
    rounds: envInt(env, "KATA_ROUNDS", DEFAULT_ROUNDS, 1, 20),
    words: loadWordPack(env?.KATA_WORDS_JSON),
  };
}

export function normalizeGuess(value) {
  return String(value ?? "").trim().toUpperCase();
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

function clampRng(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(0.999999, Math.max(0, n));
}

function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(clampRng(random()) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function patternFor(word) {
  return String(word || "").split("").map((ch, i) => (i === 0 ? ch : "_")).join(" ");
}

function publicPlayer(player, wrong, limit) {
  const used = wrong || 0;
  return {
    id: player.id,
    name: player.name,
    score: player.score,
    wrong: used,
    attemptsLeft: Math.max(0, limit - used),
  };
}

export class KataRoom {
  constructor(id = "local", options = {}) {
    this.id = String(id || "local");
    this.touchedAt = Date.now();
    this.roundMs = Number.isFinite(Number(options.roundMs)) ? Math.max(50, Math.floor(Number(options.roundMs))) : DEFAULT_ROUND_MS;
    this.revealMs = Number.isFinite(Number(options.revealMs)) ? Math.max(0, Math.floor(Number(options.revealMs))) : DEFAULT_REVEAL_MS;
    this.rounds = Number.isFinite(Number(options.rounds)) ? Math.min(20, Math.max(1, Math.floor(Number(options.rounds)))) : DEFAULT_ROUNDS;
    this.words = Array.isArray(options.words) && options.words.length
      ? options.words.map((entry) => ({ ...entry }))
      : loadWordPack();
    this.random = typeof options.random === "function" ? options.random : Math.random;
    this.wrongLimit = KATA_WRONG_LIMIT;

    this.phase = "lobby";
    this.version = 0;
    this.players = new Map();
    this.order = [];
    this.gameWords = [];
    this.roundIndex = 0;
    this.stage = null;
    this.answer = "";
    this.category = null;
    this.clue = null;
    this.roundStartedAt = null;
    this.roundDeadline = null;
    this.revealStartedAt = null;
    this.revealUntil = null;
    this.roundWinner = null;
    this.wrong = new Map();
    this.startedAt = null;
    this.finishedAt = null;
    this.durationMs = null;
    this.winner = null;
    this.winners = [];
    this.history = [];
  }

  selectGameWords() {
    const out = [];
    let pool = [];
    while (out.length < this.rounds) {
      if (!pool.length) pool = shuffled(this.words, this.random);
      out.push({ ...pool.shift() });
    }
    return out;
  }

  beginGame(users, now) {
    const list = normalizeUsers(users);
    if (!list.length) return { ok: false, reason: "Belum ada pemain." };
    this.players = new Map();
    this.order = [];
    for (const user of list) {
      this.players.set(user.id, { id: user.id, name: user.name, score: 0 });
      this.order.push(user.id);
    }
    this.gameWords = this.selectGameWords();
    this.phase = "playing";
    this.history = [];
    this.winner = null;
    this.winners = [];
    this.startedAt = now;
    this.finishedAt = null;
    this.durationMs = null;
    this.roundIndex = -1;
    this.beginRound(0, now);
    this.version += 1;
    return { ok: true, snapshot: this.snapshot(now) };
  }

  startGame(users, now = Date.now()) {
    if (this.phase !== "lobby") return { ok: false, reason: "Game sudah berjalan." };
    return this.beginGame(users, now);
  }

  again(users, now = Date.now()) {
    if (this.phase !== "finished") return { ok: false, reason: "Game belum selesai." };
    return this.beginGame(users, now);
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
    // Finished standings stay frozen; new arrivals play in the next game.
    if (this.phase === "finished") return null;
    const player = { id, name, score: 0 };
    this.players.set(id, player);
    this.order.push(id);
    return player;
  }

  beginRound(index, now) {
    const entry = this.gameWords[index];
    this.roundIndex = index;
    this.answer = entry.word;
    this.category = entry.category;
    this.clue = entry.clue;
    this.stage = "guess";
    this.roundStartedAt = now;
    this.roundDeadline = now + this.roundMs;
    this.revealStartedAt = null;
    this.revealUntil = null;
    this.roundWinner = null;
    this.wrong = new Map();
    this.version += 1;
  }

  currentPlayer(id) {
    return this.players.get(String(id)) || null;
  }

  guess(userId, rawGuess, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Game belum berjalan." };
    const player = this.currentPlayer(userId);
    if (!player) return { ok: false, reason: "Kamu belum bergabung sebagai pemain." };
    if (this.stage !== "guess") {
      return { ok: false, reason: "Sedang menampilkan jawaban. Tunggu ronde berikutnya." };
    }
    if (now >= this.roundDeadline) {
      this.advance(now);
      return { ok: false, expired: true, reason: "Waktu habis.", snapshot: this.snapshot(now) };
    }
    const guess = normalizeGuess(rawGuess);
    if (!guess || !/^[A-Z]+$/.test(guess)) {
      return { ok: false, reason: "Tebakan hanya boleh berisi huruf A-Z." };
    }
    if (guess.length > 24) return { ok: false, reason: "Tebakan terlalu panjang." };

    const used = this.wrong.get(player.id) || 0;
    if (used >= this.wrongLimit) {
      return { ok: false, reason: "Kesempatan salah habis untuk ronde ini." };
    }

    if (guess === this.answer) {
      player.score += KATA_POINTS;
      this.roundWinner = { id: player.id, name: player.name };
      this.revealRound(now, "correct");
      return {
        ok: true,
        correct: true,
        gained: KATA_POINTS,
        snapshot: this.snapshot(now),
      };
    }

    const wrong = used + 1;
    this.wrong.set(player.id, wrong);
    this.version += 1;
    return {
      ok: true,
      correct: false,
      wrong,
      remaining: Math.max(0, this.wrongLimit - wrong),
      snapshot: this.snapshot(now),
    };
  }

  revealRound(now, reason) {
    this.stage = "reveal";
    this.revealStartedAt = now;
    this.revealUntil = now + this.revealMs;
    this.history.unshift({
      round: this.roundIndex + 1,
      answer: this.answer,
      winner: this.roundWinner ? { ...this.roundWinner } : null,
      reason,
      at: now,
    });
    this.history.length = Math.min(this.history.length, 20);
    this.version += 1;
  }

  advance(now = Date.now()) {
    if (this.phase !== "playing") return false;
    let changed = false;
    for (let guard = 0; guard <= this.rounds + 1; guard++) {
      if (this.stage === "guess" && now >= this.roundDeadline) {
        this.revealRound(now, "timeout");
        changed = true;
        continue;
      }
      if (this.stage === "reveal" && now >= this.revealUntil) {
        if (this.roundIndex + 1 >= this.rounds) {
          this.finish(now);
        } else {
          this.beginRound(this.roundIndex + 1, now);
        }
        changed = true;
        continue;
      }
      break;
    }
    return changed;
  }

  finish(now) {
    this.phase = "finished";
    this.stage = null;
    this.roundDeadline = null;
    this.revealUntil = null;
    this.finishedAt = now;
    this.durationMs = this.startedAt != null ? Math.max(0, now - this.startedAt) : 0;
    const standings = this.standings();
    const top = standings.length ? standings[0].score : 0;
    const winners = standings
      .filter((p) => p.score === top)
      .map((p) => ({ id: p.id, name: p.name, score: p.score }));
    this.winners = winners;
    this.winner = winners.length
      ? { id: winners[0].id, name: winners[0].name, score: top, tied: winners.length > 1, winners }
      : null;
    this.version += 1;
  }

  standings() {
    return this.order
      .map((id) => this.players.get(id))
      .filter(Boolean)
      .map((player) => publicPlayer(player, this.wrong.get(player.id), this.wrongLimit))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  snapshot(now = Date.now()) {
    const players = this.order
      .map((id) => this.players.get(id))
      .filter(Boolean)
      .map((player) => publicPlayer(player, this.wrong.get(player.id), this.wrongLimit));
    let remainingMs = 0;
    if (this.phase === "playing") {
      if (this.stage === "guess") remainingMs = Math.max(0, this.roundDeadline - now);
      else if (this.stage === "reveal") remainingMs = Math.max(0, this.revealUntil - now);
    }
    return {
      game: "kata",
      version: this.version,
      phase: this.phase,
      stage: this.stage,
      players,
      order: [...this.order],
      standings: this.standings(),
      round: this.phase === "lobby" ? 0 : this.roundIndex + 1,
      totalRounds: this.rounds,
      category: this.phase === "lobby" ? null : this.category,
      clue: this.phase === "lobby" ? null : this.clue,
      pattern: this.phase === "lobby" ? "" : patternFor(this.answer),
      length: this.phase === "lobby" ? 0 : this.answer.length,
      answer: this.phase === "playing" && this.stage === "reveal" ? this.answer : null,
      roundWinner: this.roundWinner ? { ...this.roundWinner } : null,
      wrongLimit: this.wrongLimit,
      roundMs: this.roundMs,
      revealMs: this.revealMs,
      remainingMs,
      winner: this.winner
        ? { ...this.winner, winners: this.winner.winners.map((w) => ({ ...w })) }
        : null,
      winners: this.winners.map((w) => ({ ...w })),
      durationMs: this.durationMs != null
        ? this.durationMs
        : (this.phase === "playing" && this.startedAt != null ? Math.max(0, now - this.startedAt) : null),
    };
  }
}

export class KataStore {
  constructor({ max = 100, roundMs, revealMs, rounds, words } = {}) {
    const cfg = kataConfigFromEnv();
    this.max = max;
    this.roundMs = roundMs ?? cfg.roundMs;
    this.revealMs = revealMs ?? cfg.revealMs;
    this.rounds = rounds ?? cfg.rounds;
    this.words = words ?? cfg.words;
    this.rooms = new Map();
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
      room = new KataRoom(key, {
        roundMs: this.roundMs,
        revealMs: this.revealMs,
        rounds: this.rounds,
        words: this.words,
      });
      this.rooms.set(key, room);
    }
    room.touchedAt = Date.now();
    return room;
  }

  peek(id = "local") {
    return this.rooms.get(String(id || "local")) || null;
  }
}

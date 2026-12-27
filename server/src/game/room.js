import { isSet, hasSet, dealRound, refill, normalizeMode, MODES } from "./deck.js";

function emptyRoundStats() {
  return { fastestMs: null, fastestName: null, bestStreak: 0, bestStreakName: null };
}

function cleanRoundStats(raw) {
  const stats = emptyRoundStats();
  if (!raw || typeof raw !== "object") return stats;
  if (Number.isFinite(raw.fastestMs) && raw.fastestMs >= 0) {
    stats.fastestMs = Math.round(raw.fastestMs);
    stats.fastestName = String(raw.fastestName || "Player").slice(0, 32);
  }
  if (Number.isFinite(raw.bestStreak) && raw.bestStreak > 0) {
    stats.bestStreak = Math.round(raw.bestStreak);
    stats.bestStreakName = String(raw.bestStreakName || "Player").slice(0, 32);
  }
  return stats;
}

function isCard(value) {
  return value && Number.isInteger(value.id) && Number.isInteger(value.count)
    && typeof value.shape === "string" && typeof value.color === "string" && typeof value.fill === "string";
}

export class Room {
  constructor(id, mode = "medium", solo = false) {
    this.id = id;
    this.solo = solo === true;
    this.touchedAt = Date.now();
    this.mode = normalizeMode(mode);
    this.phase = "lobby";
    this.reset();
  }

  reset() {
    const dealt = dealRound(Math.random, this.mode);
    this.board = dealt.board;
    this.deck = dealt.deck;
    this.version = 0;
    this.boardSince = Date.now();
    this.players = new Map(); // id -> {id,name,points,streak,bestMs}
    this.winner = null;
    this.history = []; // last few round winners; in-memory only
    this.roundStartedAt = null;
    this.roundDurationMs = null;
    this.roundStats = emptyRoundStats();
  }

  toLobby() {
    this.phase = "lobby";
    this.board = [];
    this.deck = [];
    this.winner = null;
    this.history = [];
    this.roundStartedAt = null;
    this.roundDurationMs = null;
    this.roundStats = emptyRoundStats();
    this.version += 1;
  }

  get target() {
    return Number(process.env.SET_TARGET || MODES[this.mode].target);
  }

  start(mode = this.mode) {
    if (this.phase !== "lobby") return { ok: false, reason: "Match already started." };
    this.resetGame(mode);
    this.phase = "playing";
    return { ok: true };
  }

  resetGame(mode = this.mode) {
    this.mode = normalizeMode(mode);
    const dealt = dealRound(Math.random, this.mode);
    this.board = dealt.board;
    this.deck = dealt.deck;
    this.version += 1;
    this.boardSince = Date.now();
    this.roundStartedAt = Date.now();
    this.roundDurationMs = null;
    this.roundStats = emptyRoundStats();
    this.winner = null;
    for (const p of this.players.values()) {
      p.points = 0;
      p.streak = 0;
      p.bestMs = null;
    }
    return this.snapshot();
  }

  upsertPlayer(user, points = 0) {
    const id = String(user.id);
    const existing = this.players.get(id);
    const name = String(user.name || "Player").slice(0, 32);
    if (existing) {
      existing.name = name;
      return existing;
    }
    const p = { id, name, points: Number(points) || 0, streak: 0, bestMs: null };
    this.players.set(id, p);
    return p;
  }

  playerRow(id) {
    const p = this.players.get(String(id));
    if (!p) return null;
    return { id: p.id, name: p.name, points: p.points, streak: p.streak || 0, bestMs: p.bestMs || null };
  }

  snapshot() {
    return {
      type: "state",
      version: this.version,
      board: this.phase === "playing" ? this.board : [],
      deckCount: this.phase === "playing" ? this.deck.length : 0,
      target: this.target,
      mode: this.mode,
      phase: this.phase,
      winner: this.winner,
      solo: this.solo,
      history: this.history,
      roundStats: this.winner && this.roundStartedAt
        ? {
            ...this.roundStats,
            durationMs: this.roundDurationMs ?? Math.max(0, Date.now() - this.roundStartedAt),
          }
        : null,
      players: [...this.players.values()]
        .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
        .slice(0, 10)
        .map((p) => this.playerRow(p.id)),
    };
  }

  persistable() {
    return {
      phase: this.phase,
      mode: this.mode,
      version: this.version,
      board: this.board,
      deck: this.deck,
      winner: this.winner,
      boardSince: this.boardSince,
      roundStartedAt: this.roundStartedAt,
      roundDurationMs: this.roundDurationMs,
      roundStats: this.roundStats,
      solo: this.solo,
      players: [...this.players.entries()].map(([id, p]) => ({ id, ...p })),
    };
  }

  restore(state) {
    if (!state || typeof state !== "object") return false;
    const phase = state.phase === "playing" ? "playing" : "lobby";
    const mode = normalizeMode(state.mode);
    const board = Array.isArray(state.board) && state.board.every(isCard) ? state.board : null;
    const deck = Array.isArray(state.deck) && state.deck.every(isCard) ? state.deck : null;
    if (!board || !deck) return false;
    const ids = new Set();
    for (const c of [...board, ...deck]) {
      if (ids.has(c.id)) return false;
      ids.add(c.id);
    }
    const expected = mode === "easy" ? 27 : 81;
    // Each correct claim permanently removes 3 cards, so a live round can hold
    // fewer than a full deck; counts still stay a multiple of 3.
    if (ids.size > expected || ids.size % 3 !== 0) return false;
    if (phase === "playing" && board.length === 0) return false;
    this.phase = phase;
    this.mode = mode;
    if (typeof state.solo === "boolean") this.solo = state.solo;
    this.version = Number.isInteger(state.version) && state.version >= 0 ? state.version : 0;
    this.board = board;
    this.deck = deck;
    this.roundStats = cleanRoundStats(state.roundStats);
    this.winner = state.winner && typeof state.winner === "object"
      ? { id: String(state.winner.id || ""), name: String(state.winner.name || "Player").slice(0, 32), points: Number(state.winner.points) || 0 }
      : null;
    this.roundDurationMs = this.winner
      ? (Number.isFinite(state.roundDurationMs) && state.roundDurationMs >= 0 ? Math.round(state.roundDurationMs) : 0)
      : null;
    // Active (unfinished) rounds restart their clock after restore so downtime
    // doesn't count as solve time; finished rounds keep their stored duration.
    this.boardSince = Date.now();
    this.roundStartedAt = phase === "playing" ? Date.now() : null;
    // Restore player streak/bestMs from persisted state
    if (Array.isArray(state.players)) {
      for (const p of state.players) {
        if (!p || typeof p !== "object" || !p.id) continue;
        const existing = this.players.get(String(p.id));
        if (existing) {
          existing.streak = Number(p.streak) || 0;
          existing.bestMs = p.bestMs != null ? Number(p.bestMs) : null;
        }
      }
    }
    if (this.phase === "lobby") {
      this.board = [];
      this.deck = [];
      this.winner = null;
      this.roundStartedAt = null;
      this.roundDurationMs = null;
      this.roundStats = emptyRoundStats();
      this.version = 0;
    }
    return true;
  }

  // Finds a real SET on the current board. The once-per-day limit lives in db.hint_usage.
  hint() {
    if (this.phase !== "playing") return { ok: false, reason: "Lobby. Start a game first." };
    if (this.winner) return { ok: false, reason: "Round finished. Start a new one." };
    const set = hasSet(this.board);
    if (!set) return { ok: false, reason: "No SET on the board. Reshuffle." };
    return { ok: true, ids: set.map((c) => c.id), version: this.version };
  }

  claim(user, version, ids, now = Date.now()) {
    if (this.phase !== "playing") return { ok: false, reason: "Lobby. Start a game first." };
    if (this.winner) return { ok: false, reason: "Round finished. Start a new one.", finished: true };
    if (!Array.isArray(ids) || ids.length !== 3) return { ok: false, reason: "Pick exactly 3 cards." };
    if (version !== this.version) return { ok: false, reason: "Board changed. Try again.", stale: true };
    const uniq = [...new Set(ids.map(Number))];
    if (uniq.length !== 3 || uniq.some((n) => !Number.isInteger(n))) return { ok: false, reason: "Bad selection." };

    const picked = uniq.map((id) => this.board.find((c) => c.id === id));
    if (picked.some((c) => !c)) return { ok: false, reason: "Those cards are gone.", stale: true };
    if (!isSet(picked[0], picked[1], picked[2])) {
      const loser = this.players.get(String(user.id));
      if (loser) loser.streak = 0; // a wrong pick ends the run
      return { ok: false, reason: "Not a set. Check shape, color, fill, count: each must match all or differ." };
    }

    const ms = Math.max(0, now - this.boardSince);
    const player = this.upsertPlayer(user);
    player.points += 1;
    player.streak = (player.streak || 0) + 1;
    player.bestMs = player.bestMs == null ? ms : Math.min(player.bestMs, ms);
    if (this.roundStats.fastestMs == null || ms < this.roundStats.fastestMs) {
      this.roundStats.fastestMs = ms;
      this.roundStats.fastestName = player.name;
    }
    if (player.streak > this.roundStats.bestStreak) {
      this.roundStats.bestStreak = player.streak;
      this.roundStats.bestStreakName = player.name;
    }

    if (player.points >= this.target) {
      // Round over: keep the board as it is so everyone can see the last claim.
      this.winner = { id: player.id, name: player.name, points: player.points };
      this.roundDurationMs = this.roundStartedAt != null ? Math.max(0, now - this.roundStartedAt) : 0;
      this.history.unshift({ id: player.id, name: player.name, mode: this.mode, target: this.target, at: Date.now() });
      this.history.length = Math.min(this.history.length, 5);
      this.version += 1;
      this.boardSince = now;
      return { ok: true, player, ids: uniq, version: this.version, ms, streak: player.streak, bestMs: player.bestMs, won: true };
    }

    const next = refill(this.board, this.deck, uniq);
    this.board = next.board;
    this.deck = next.deck;
    this.version += 1;

    // Deck exhausted leaves a dead board; start a fresh round but keep scores.
    if (this.deck.length === 0 && !hasSet(this.board)) {
      const dealt = dealRound(Math.random, this.mode);
      this.board = dealt.board;
      this.deck = dealt.deck;
      this.version += 1;
    }
    this.boardSince = now;

    return { ok: true, player, ids: uniq, version: this.version, ms, streak: player.streak, bestMs: player.bestMs };
  }

  reshuffle() {
    if (this.phase !== "playing" || this.winner) return this.snapshot();
    // Only reshuffle board+deck when truly stuck would be nicer, but MVP keeps it simple.
    const keep = this.board.concat(this.deck);
    // Fisher-Yates in-place copy
    for (let i = keep.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [keep[i], keep[j]] = [keep[j], keep[i]];
    }
    this.board = keep.slice(0, Math.min(12, keep.length));
    this.deck = keep.slice(this.board.length);
    // ensure a set exists
    let guard = 0;
    while (!hasSet(this.board) && this.deck.length > 0 && guard++ < 200) {
      this.deck.push(this.board.pop());
      this.board.unshift(this.deck.shift());
    }
    this.version += 1;
    this.boardSince = Date.now();
    return this.snapshot();
  }
}

export class RoomStore {
  constructor({ max = 100, load = () => [], loadState = () => null, isSolo = () => false } = {}) {
    this.rooms = new Map();
    this.max = max;
    this.load = load;
    this.loadState = loadState;
    this.isSolo = isSolo;
  }
  get(id) {
    const key = String(id || "local");
    let room = this.rooms.get(key);
    if (!room) {
      if (this.rooms.size >= this.max) {
        // Evict the least recently used room; scores/state already live in SQLite.
        let oldestKey = null;
        let oldest = Infinity;
        for (const [k, r] of this.rooms) if (r.touchedAt < oldest) { oldest = r.touchedAt; oldestKey = k; }
        if (oldestKey) this.rooms.delete(oldestKey);
      }
      room = new Room(key, "medium", this.isSolo(key));
      let restored = false;
      try {
        const state = this.loadState(key);
        if (state) restored = room.restore(state);
      } catch (err) {
        console.error("room state load failed:", err.message);
      }
      // Scores survive server restarts: seed from SQLite on first touch of a room.
      try {
        for (const row of this.load(key) || []) room.upsertPlayer({ id: row.id, name: row.name }, row.points);
        // A stored score that already reached the target means the round ended before the restart.
        if (!restored) {
          const top = [...room.players.values()].sort((a, b) => b.points - a.points)[0];
          if (top && top.points >= room.target) {
            room.phase = "playing";
            room.winner = { id: top.id, name: top.name, points: top.points };
          }
        }
      } catch (err) {
        console.error("score load failed:", err.message);
      }
      this.rooms.set(key, room);
    }
    room.touchedAt = Date.now();
    return room;
  }
}

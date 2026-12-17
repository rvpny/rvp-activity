import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

function localDate() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS scores (
      room_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (room_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS hint_usage (
      user_id TEXT PRIMARY KEY,
      last_date TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS all_time_scores (
      user_id TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'medium',
      name TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, mode)
    );
    CREATE TABLE IF NOT EXISTS room_state (
      room_id TEXT PRIMARY KEY,
      state_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS player_records (
      user_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      name TEXT NOT NULL,
      best_ms INTEGER NOT NULL,
      max_streak INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, mode)
    );
  `);
  // Older builds kept one all-time total per user; split it per mode instead.
  const allTimeCols = db.prepare("PRAGMA table_info(all_time_scores)").all();
  if (allTimeCols.length && !allTimeCols.some((col) => col.name === "mode")) {
    db.exec(`
      ALTER TABLE all_time_scores RENAME TO all_time_scores_old;
      CREATE TABLE all_time_scores (
        user_id TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'medium',
        name TEXT NOT NULL,
        points INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, mode)
      );
      INSERT INTO all_time_scores(user_id, mode, name, points, updated_at)
        SELECT user_id, 'medium', name, points, updated_at FROM all_time_scores_old;
      DROP TABLE all_time_scores_old;
    `);
  }
  return {
    addPoint(roomId, user, mode = "medium") {
      const now = Date.now();
      const id = String(user.id);
      const name = String(user.name).slice(0, 32);
      const gameMode = String(mode).slice(0, 16);
      db.prepare(`
        INSERT INTO scores(room_id,user_id,name,points,updated_at)
        VALUES(?,?,?,?,?)
        ON CONFLICT(room_id,user_id) DO UPDATE SET
          name=excluded.name,
          points=points+1,
          updated_at=excluded.updated_at
      `).run(String(roomId), id, name, 1, now);
      db.prepare(`
        INSERT INTO all_time_scores(user_id,mode,name,points,updated_at)
        VALUES(?,?,?,?,?)
        ON CONFLICT(user_id,mode) DO UPDATE SET
          name=excluded.name,
          points=points+1,
          updated_at=excluded.updated_at
      `).run(id, gameMode, name, 1, now);
    },
    top(roomId, limit = 10) {
      return db.prepare(
        `SELECT user_id as id, name, points FROM scores WHERE room_id=? ORDER BY points DESC, updated_at DESC LIMIT ?`
      ).all(String(roomId), limit);
    },
    topAll(mode = "medium", limit = 20) {
      return db.prepare(`
        SELECT s.user_id as id, s.name, s.points, r.best_ms as bestMs, r.max_streak as maxStreak
        FROM all_time_scores s
        LEFT JOIN player_records r ON r.user_id = s.user_id AND r.mode = s.mode
        WHERE s.mode=?
        ORDER BY s.points DESC, s.updated_at DESC
        LIMIT ?
      `).all(String(mode), limit);
    },
    // Personal bests are all-time and per mode: they survive room resets.
    recordBest(userId, mode, name, ms, streak) {
      const id = String(userId);
      const gameMode = String(mode).slice(0, 16);
      const safeMs = Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
      const safeStreak = Number.isFinite(streak) ? Math.max(0, Math.round(streak)) : 0;
      db.prepare(`
        INSERT INTO player_records(user_id,mode,name,best_ms,max_streak,updated_at)
        VALUES(?,?,?,?,?,?)
        ON CONFLICT(user_id,mode) DO UPDATE SET
          name=excluded.name,
          best_ms=MIN(player_records.best_ms, excluded.best_ms),
          max_streak=MAX(player_records.max_streak, excluded.max_streak),
          updated_at=excluded.updated_at
      `).run(id, gameMode, String(name).slice(0, 32), safeMs, safeStreak, Date.now());
    },
    resetRoom(roomId) {
      db.prepare(`DELETE FROM scores WHERE room_id=?`).run(String(roomId));
    },
    // Solo rooms are keyed per Activity launch, so abandoned rounds pile up forever.
    pruneRooms(olderThanMs, now = Date.now()) {
      const cutoff = now - olderThanMs;
      const state = db.prepare(`DELETE FROM room_state WHERE updated_at < ?`).run(cutoff).changes;
      const scores = db.prepare(`DELETE FROM scores WHERE updated_at < ?`).run(cutoff).changes;
      return { state, scores };
    },
    saveRoomState(roomId, state) {
      db.prepare(`
        INSERT INTO room_state(room_id,state_json,updated_at) VALUES(?,?,?)
        ON CONFLICT(room_id) DO UPDATE SET state_json=excluded.state_json, updated_at=excluded.updated_at
      `).run(String(roomId), JSON.stringify(state), Date.now());
    },
    loadRoomState(roomId) {
      const row = db.prepare(`SELECT state_json FROM room_state WHERE room_id=?`).get(String(roomId));
      if (!row || typeof row.state_json !== "string") return null;
      try { return JSON.parse(row.state_json); } catch { return null; }
    },
    clearRoomState(roomId) {
      db.prepare(`DELETE FROM room_state WHERE room_id=?`).run(String(roomId));
    },
    useHintToday(userId) {
      const id = String(userId);
      const date = localDate();
      const row = db.prepare(`SELECT last_date FROM hint_usage WHERE user_id=?`).get(id);
      if (row && row.last_date === date) return false;
      db.prepare(`
        INSERT INTO hint_usage(user_id,last_date) VALUES(?,?)
        ON CONFLICT(user_id) DO UPDATE SET last_date=excluded.last_date
      `).run(id, date);
      return true;
    },
    close() { db.close(); },
  };
}

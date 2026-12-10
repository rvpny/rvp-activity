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
  `);
  return {
    addPoint(roomId, user) {
      const now = Date.now();
      db.prepare(`
        INSERT INTO scores(room_id,user_id,name,points,updated_at)
        VALUES(?,?,?,?,?)
        ON CONFLICT(room_id,user_id) DO UPDATE SET
          name=excluded.name,
          points=points+1,
          updated_at=excluded.updated_at
      `).run(String(roomId), String(user.id), String(user.name).slice(0, 32), 1, now);
    },
    top(roomId, limit = 10) {
      return db.prepare(
        `SELECT user_id as id, name, points FROM scores WHERE room_id=? ORDER BY points DESC, updated_at DESC LIMIT ?`
      ).all(String(roomId), limit);
    },
    resetRoom(roomId) {
      db.prepare(`DELETE FROM scores WHERE room_id=?`).run(String(roomId));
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

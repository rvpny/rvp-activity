import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDb } from "../src/db.js";

test("all-time leaderboard accumulates per mode and resets", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rvp-db-"));
  const file = path.join(dir, "test.db");
  const db = openDb(file);
  try {
    db.addPoint("room-a", { id: "u1", name: "Ana" }, "easy");
    db.addPoint("room-a", { id: "u1", name: "Ana" }, "easy");
    db.addPoint("room-b", { id: "u1", name: "Ana" }, "easy");
    db.addPoint("room-a", { id: "u2", name: "Budi" }, "hard");
    db.resetRoom("room-a");

    const plain = (rows) => JSON.parse(JSON.stringify(rows));
    assert.deepEqual(plain(db.top("room-a", 10)), []);
    assert.deepEqual(plain(db.top("room-b", 10)), [{ id: "u1", name: "Ana", points: 1 }]);
    assert.deepEqual(plain(db.topAll("easy", 10)), [{ id: "u1", name: "Ana", points: 3, bestMs: null, maxStreak: null }]);
    assert.deepEqual(plain(db.topAll("hard", 10)), [{ id: "u2", name: "Budi", points: 1, bestMs: null, maxStreak: null }]);
    assert.deepEqual(plain(db.topAll("medium", 10)), []);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("personal bests per mode only improve and survive room reset", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rvp-db-rec-"));
  const file = path.join(dir, "test.db");
  const db = openDb(file);
  try {
    db.addPoint("room-a", { id: "u1", name: "Ana" }, "hard");
    db.recordBest("u1", "hard", "Ana", 4200, 2);
    db.recordBest("u1", "hard", "Ana", 3100, 3);
    db.recordBest("u1", "hard", "Ana", 9000, 1); // slower and shorter: must not win

    const plain = (rows) => JSON.parse(JSON.stringify(rows));
    assert.deepEqual(plain(db.topAll("hard", 10)), [
      { id: "u1", name: "Ana", points: 1, bestMs: 3100, maxStreak: 3 },
    ]);

    db.resetRoom("room-a");
    db.addPoint("room-a", { id: "u1", name: "Ana" }, "hard");
    assert.equal(plain(db.topAll("hard", 10))[0].bestMs, 3100, "records are all-time, not per room");
    assert.equal(plain(db.topAll("easy", 10)).length, 0, "records are per mode");
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("stale rooms are pruned but fresh ones survive", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rvp-db-prune-"));
  const file = path.join(dir, "test.db");
  const db = openDb(file);
  try {
    const old = Date.now() - 30 * 24 * 60 * 60 * 1000;
    db.saveRoomState("old-room", { phase: "playing" });
    db.addPoint("old-room", { id: "u1", name: "Ana" }, "easy");
    db.saveRoomState("fresh-room", { phase: "playing" });
    db.addPoint("fresh-room", { id: "u1", name: "Ana" }, "easy");

    // Backdate only the stale room's rows.
    const sqlite = new DatabaseSync(file);
    sqlite.prepare("UPDATE room_state SET updated_at=? WHERE room_id='old-room'").run(old);
    sqlite.prepare("UPDATE scores SET updated_at=? WHERE room_id='old-room'").run(old);
    sqlite.close();

    const removed = db.pruneRooms(7 * 24 * 60 * 60 * 1000);
    assert.deepEqual({ ...removed }, { state: 1, scores: 1 });
    assert.equal(db.loadRoomState("old-room"), null);
    assert.deepEqual(JSON.parse(JSON.stringify(db.top("old-room", 10))), []);
    assert.ok(db.loadRoomState("fresh-room"), "fresh room state must survive");
    assert.equal(db.top("fresh-room", 10).length, 1);
    // All-time scores are personal records, never pruned.
    assert.equal(db.topAll("easy", 10).length, 1);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("old single-total all_time_scores table migrates into medium", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rvp-db-old-"));
  const file = path.join(dir, "test.db");
  const legacy = new DatabaseSync(file);
  legacy.exec(`
    CREATE TABLE all_time_scores (
      user_id TEXT PRIMARY KEY, name TEXT NOT NULL,
      points INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL
    );
    INSERT INTO all_time_scores(user_id,name,points,updated_at) VALUES('u1','Ana',7,1);
  `);
  legacy.close();

  const db = openDb(file);
  try {
    const plain = (rows) => JSON.parse(JSON.stringify(rows));
    assert.deepEqual(plain(db.topAll("medium", 10)), [{ id: "u1", name: "Ana", points: 7, bestMs: null, maxStreak: null }]);
    assert.deepEqual(plain(db.topAll("easy", 10)), []);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

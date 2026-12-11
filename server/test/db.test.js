import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb } from "../src/db.js";

test("all-time leaderboard accumulates across rooms and resets", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rvp-db-"));
  const file = path.join(dir, "test.db");
  const db = openDb(file);
  try {
    db.addPoint("room-a", { id: "u1", name: "Ana" });
    db.addPoint("room-a", { id: "u1", name: "Ana" });
    db.addPoint("room-b", { id: "u1", name: "Ana" });
    db.addPoint("room-a", { id: "u2", name: "Budi" });
    db.resetRoom("room-a");

    const plain = (rows) => JSON.parse(JSON.stringify(rows));
    assert.deepEqual(plain(db.top("room-a", 10)), []);
    assert.deepEqual(plain(db.top("room-b", 10)), [{ id: "u1", name: "Ana", points: 1 }]);
    assert.deepEqual(plain(db.topAll(10)), [
      { id: "u1", name: "Ana", points: 3 },
      { id: "u2", name: "Budi", points: 1 },
    ]);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

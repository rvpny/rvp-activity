import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb } from "../src/db.js";
import { Room, RoomStore } from "../src/game/room.js";

test("room state survives restart (board/phase/winner)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rvp-room-"));
  const file = path.join(dir, "set.db");
  const db1 = openDb(file);
  const store1 = new RoomStore({ load: (id) => db1.top(id, 50), loadState: (id) => db1.loadRoomState(id) });
  const room = store1.get("r1");
  room.start("hard");
  const board = room.board.map((c) => c.id);
  const version = room.version;
  db1.saveRoomState(room.id, room.persistable());
  db1.close();

  const db2 = openDb(file);
  const store2 = new RoomStore({ load: (id) => db2.top(id, 50), loadState: (id) => db2.loadRoomState(id) });
  const restored = store2.get("r1");
  assert.equal(restored.phase, "playing");
  assert.equal(restored.mode, "hard");
  assert.equal(restored.version, version);
  assert.deepEqual(restored.board.map((c) => c.id), board);
  db2.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

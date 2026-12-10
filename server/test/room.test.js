import test from "node:test";
import assert from "node:assert/strict";
import { Room, RoomStore } from "../src/game/room.js";
import { hasSet } from "../src/game/deck.js";

const user = { id: "u1", name: "Tester" };

test("claim on a real set scores a point and refills", () => {
  const room = new Room("t1");
  const set = hasSet(room.board);
  assert.ok(set, "board must contain a set");
  const before = room.board.length;
  const res = room.claim(user, room.version, set.map((c) => c.id));
  assert.equal(res.ok, true);
  assert.equal(res.player.points, 1);
  assert.equal(room.board.length, before);
  assert.equal(room.version, 1);
});

test("claim on a non-set is rejected and scores nothing", () => {
  const room = new Room("t2");
  const set = new Set(hasSet(room.board).map((c) => c.id));
  const notSet = room.board.filter((c) => !set.has(c.id)).slice(0, 3);
  const res = room.claim(user, room.version, notSet.map((c) => c.id));
  assert.equal(res.ok, false);
  assert.equal(room.players.size, 0);
  assert.equal(room.version, 0);
});

test("stale board version is rejected", () => {
  const room = new Room("t3");
  const set = hasSet(room.board);
  const ids = set.map((c) => c.id);
  assert.equal(room.claim(user, room.version, ids).ok, true);
  assert.equal(room.claim(user, 0, ids).stale, true);
});

test("board always has a set after every claim (deck not exhausted)", () => {
  const room = new Room("t4");
  for (let i = 0; i < 20 && room.deck.length > 3; i++) {
    const set = hasSet(room.board);
    assert.ok(set, `no set on iteration ${i}`);
    room.claim(user, room.version, set.map((c) => c.id));
  }
});

test("claim reports speed and builds a streak, best stays the fastest", () => {
  const room = new Room("t6");
  const start = room.boardSince;
  const set1 = hasSet(room.board);
  const r1 = room.claim(user, room.version, set1.map((c) => c.id), start + 3000);
  assert.equal(r1.ok, true);
  assert.equal(r1.ms, 3000);
  assert.equal(r1.streak, 1);
  assert.equal(r1.bestMs, 3000);

  const set2 = hasSet(room.board);
  const r2 = room.claim(user, room.version, set2.map((c) => c.id), start + 5000);
  assert.equal(r2.streak, 2);
  assert.equal(r2.ms, 2000);
  assert.equal(r2.bestMs, 2000, "best time must be the fastest one");
});

test("a wrong pick resets the streak", () => {
  const room = new Room("t7");
  const set = hasSet(room.board);
  room.claim(user, room.version, set.map((c) => c.id));
  assert.equal(room.players.get("u1").streak, 1);

  const ids = new Set(set.map((c) => c.id));
  const notSet = room.board.filter((c) => !ids.has(c.id)).slice(0, 3);
  room.claim(user, room.version, notSet.map((c) => c.id));
  assert.equal(room.players.get("u1").streak, 0);
  assert.equal(room.players.get("u1").points, 1, "a wrong pick must not cost a point");
});

test("speed is measured from the moment the board became available", () => {
  const room = new Room("t8");
  const set = hasSet(room.board);
  const start = room.boardSince;
  const r = room.claim(user, room.version, set.map((c) => c.id), start + 2500);
  assert.equal(r.ms, 2500);
  const set2 = hasSet(room.board);
  const r2 = room.claim(user, room.version, set2.map((c) => c.id), start + 4000);
  assert.equal(r2.ms, 1500, "the clock restarts after each claim");
});

test("player list in a snapshot is capped at 10, but your own row is always available", () => {
  const room = new Room("t5");
  for (let i = 0; i < 15; i++) room.upsertPlayer({ id: `p${i}`, name: `P${i}` });
  assert.equal(room.snapshot().players.length, 10);
  assert.equal(room.playerRow("p14").name, "P14", "a player outside the top 10 still gets a row");
  assert.equal(room.playerRow("nobody"), null);
});

test("modes set the winning target and which cards are in play", () => {
  delete process.env.SET_TARGET;
  const easy = new Room("m1", "easy");
  assert.equal(easy.snapshot().mode, "easy");
  assert.equal(easy.target, 7);
  assert.ok([...easy.board, ...easy.deck].every((c) => c.count === 1));
  const hard = new Room("m2", "hard");
  assert.equal(hard.target, 15);
  assert.equal([...hard.board, ...hard.deck].length, 81);

  easy.resetGame("hard"); // mode chosen at start / Play again, not mid-round
  assert.equal(easy.snapshot().mode, "hard");
  assert.equal(easy.target, 15);
  assert.equal([...easy.board, ...easy.deck].length, 81);
  easy.resetGame("nonsense");
  assert.equal(easy.snapshot().mode, "medium");
});

test("hint reveals a real set on the current board", () => {
  const room = new Room("hint1");
  const hint = room.hint();
  assert.equal(hint.ok, true);
  assert.equal(hint.ids.length, 3);
  const revealed = room.board.filter((c) => hint.ids.includes(c.id));
  assert.equal(revealed.length, 3);
  assert.equal(hasSet(revealed).length, 3, "hinted cards must really be a SET");
  // Single-use-per-day is enforced at the server/db layer, not in the room.
  assert.equal(room.hint().ok, true);
});

test("reaching the target ends the round and blocks further claims", () => {
  process.env.SET_TARGET = "2";
  try {
    const room = new Room("t9");
    for (let i = 0; i < 2; i++) {
      const set = hasSet(room.board);
      const r = room.claim(user, room.version, set.map((c) => c.id));
      assert.equal(r.ok, true);
      assert.equal(!!r.won, i === 1, "only the target-reaching claim wins");
    }
    assert.equal(room.snapshot().winner.id, "u1");
    assert.equal(room.snapshot().target, 2);

    const set = hasSet(room.board);
    const after = room.claim(user, room.version, set.map((c) => c.id));
    assert.equal(after.ok, false);
    assert.equal(after.finished, true);
  } finally {
    delete process.env.SET_TARGET;
  }
});

test("resetGame clears points and the winner but keeps players", () => {
  process.env.SET_TARGET = "1";
  try {
    const room = new Room("t10");
    const set = hasSet(room.board);
    room.claim(user, room.version, set.map((c) => c.id));
    assert.ok(room.winner);
    const snap = room.resetGame();
    assert.equal(snap.winner, null);
    assert.equal(snap.players[0].points, 0);
    assert.equal(snap.players[0].id, "u1");
    assert.equal(room.claim(user, room.version, hasSet(room.board).map((c) => c.id)).ok, true);
  } finally {
    delete process.env.SET_TARGET;
  }
});

test("a stored score at or past the target restores a finished round", () => {
  process.env.SET_TARGET = "5";
  try {
    const store = new RoomStore({ load: () => [{ id: "u9", name: "Veteran", points: 7 }] });
    const room = store.get("finished");
    assert.equal(room.winner.id, "u9");
    assert.equal(room.claim(user, room.version, hasSet(room.board).map((c) => c.id)).finished, true);
  } finally {
    delete process.env.SET_TARGET;
  }
});

test("room store evicts the least recently used room", () => {
  const store = new RoomStore({ max: 2 });
  store.get("a").touchedAt = 1;
  store.get("b").touchedAt = 2;
  store.get("c");
  assert.equal(store.rooms.size, 2);
  assert.equal(store.rooms.has("a"), false);
});

test("room store seeds scores from storage", () => {
  const store = new RoomStore({ load: (id) => (id === "seeded" ? [{ id: "u9", name: "Veteran", points: 7 }] : []) });
  const room = store.get("seeded");
  assert.equal(room.players.get("u9").points, 7);
  assert.equal(room.snapshot().players[0].name, "Veteran");
});

test("hint quota is once per calendar day per user", async () => {
  const { openDb } = await import("../src/db.js");
  const os = await import("node:os");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "set-hint-"));
  const db = openDb(path.join(dir, "set.db"));

  assert.equal(db.useHintToday("u1"), true, "first hint today is allowed");
  assert.equal(db.useHintToday("u1"), false, "second hint today is refused");
  assert.equal(db.useHintToday("u2"), true, "quota is per user");
  db.close();
  // quota survives restart because it lives in SQLite
  const db2 = openDb(path.join(dir, "set.db"));
  assert.equal(db2.useHintToday("u1"), false);
  db2.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("score survives a real server restart (SQLite round trip)", async () => {
  const { openDb } = await import("../src/db.js");
  const os = await import("node:os");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "set-db-"));
  const file = path.join(dir, "set.db");

  const db1 = openDb(file);
  const first = new RoomStore({ load: (id) => db1.top(id, 50) }).get("live");
  const set = hasSet(first.board);
  const res = first.claim(user, first.version, set.map((c) => c.id));
  assert.equal(res.ok, true);
  db1.addPoint("live", res.player);

  // New process, same file: the seeded room must remember the point.
  const db2 = openDb(file);
  const second = new RoomStore({ load: (id) => db2.top(id, 50) }).get("live");
  assert.equal(second.players.get("u1").points, 1);
  db1.close();
  db2.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

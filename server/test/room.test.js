import test from "node:test";
import assert from "node:assert/strict";
import { Room, RoomStore } from "../src/game/room.js";
import { hasSet } from "../src/game/deck.js";

const user = { id: "u1", name: "Tester" };

function start(room, mode = "medium") {
  assert.equal(room.start(mode).ok, true);
}

test("fresh room starts in lobby without exposing cards", () => {
  const room = new Room("lobby-fresh");
  const snap = room.snapshot();
  assert.equal(snap.phase, "lobby");
  assert.deepEqual(snap.board, []);
  assert.equal(snap.deckCount, 0);
  assert.equal(room.claim(user, room.version, [1, 2, 3]).ok, false);
  assert.equal(room.hint().ok, false);
});

test("start resets match and enters playing", () => {
  const room = new Room("lobby-start");
  assert.equal(room.start("hard").ok, true);
  assert.equal(room.phase, "playing");
  assert.equal(room.mode, "hard");
  assert.equal(room.winner, null);
  assert.ok(room.board.length > 0);
  assert.equal(room.start("easy").ok, false); // no resetting an active match
});

test("claim on a real set scores a point and refills", () => {
  const room = new Room("t1");
  start(room);
  const set = hasSet(room.board);
  assert.ok(set, "board must contain a set");
  const before = room.board.length;
  const versionBefore = room.version;
  const res = room.claim(user, room.version, set.map((c) => c.id));
  assert.equal(res.ok, true);
  assert.equal(res.player.points, 1);
  assert.equal(room.board.length, before);
  assert.equal(room.version, versionBefore + 1);
});

test("claim on a non-set is rejected and scores nothing", () => {
  const room = new Room("t2");
  start(room);
  const set = new Set(hasSet(room.board).map((c) => c.id));
  const notSet = room.board.filter((c) => !set.has(c.id)).slice(0, 3);
  const versionBefore = room.version;
  const res = room.claim(user, room.version, notSet.map((c) => c.id));
  assert.equal(res.ok, false);
  assert.equal(room.players.size, 0);
  assert.equal(room.version, versionBefore);
});

test("stale board version is rejected", () => {
  const room = new Room("t3");
  start(room);
  const set = hasSet(room.board);
  const ids = set.map((c) => c.id);
  assert.equal(room.claim(user, room.version, ids).ok, true);
  assert.equal(room.claim(user, 0, ids).stale, true);
});

test("board always has a set after every claim (deck not exhausted)", () => {
  const room = new Room("t4");
  start(room);
  for (let i = 0; i < 20 && room.deck.length > 3; i++) {
    const set = hasSet(room.board);
    assert.ok(set, `no set on iteration ${i}`);
    room.claim(user, room.version, set.map((c) => c.id));
  }
});

test("claim reports speed and builds a streak, best stays the fastest", () => {
  const room = new Room("t6");
  start(room);
  const startedAt = room.boardSince;
  const set1 = hasSet(room.board);
  const r1 = room.claim(user, room.version, set1.map((c) => c.id), startedAt + 3000);
  assert.equal(r1.ok, true);
  assert.equal(r1.ms, 3000);
  assert.equal(r1.streak, 1);
  assert.equal(r1.bestMs, 3000);

  const set2 = hasSet(room.board);
  const r2 = room.claim(user, room.version, set2.map((c) => c.id), startedAt + 5000);
  assert.equal(r2.streak, 2);
  assert.equal(r2.ms, 2000);
  assert.equal(r2.bestMs, 2000, "best time must be the fastest one");
});

test("a wrong pick resets the streak", () => {
  const room = new Room("t7");
  start(room);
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
  start(room);
  const set = hasSet(room.board);
  const startedAt = room.boardSince;
  const r = room.claim(user, room.version, set.map((c) => c.id), startedAt + 2500);
  assert.equal(r.ms, 2500);
  const set2 = hasSet(room.board);
  const r2 = room.claim(user, room.version, set2.map((c) => c.id), startedAt + 4000);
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
  start(room);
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
    start(room);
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

test("late joiner does not reset active match or existing scores", () => {
  const room = new Room("late-join");
  start(room);
  const set = hasSet(room.board);
  room.claim(user, room.version, set.map((c) => c.id));
  const before = {
    version: room.version,
    board: room.board.map((c) => c.id),
    deck: room.deck.map((c) => c.id),
    boardSince: room.boardSince,
    mode: room.mode,
    winner: room.winner,
  };
  const existingPoints = room.playerRow(user.id).points;

  const joiner = room.upsertPlayer({ id: "u2", name: "Late" });
  assert.equal(joiner.points, 0);
  assert.equal(room.playerRow(user.id).points, existingPoints);
  assert.equal(room.version, before.version);
  assert.deepEqual(room.board.map((c) => c.id), before.board);
  assert.deepEqual(room.deck.map((c) => c.id), before.deck);
  assert.equal(room.boardSince, before.boardSince);
  assert.equal(room.mode, before.mode);
  assert.equal(room.winner, before.winner);
});

test("round winners are kept in history (max 5) and cleared on lobby", () => {
  process.env.SET_TARGET = "1";
  try {
    const room = new Room("hist1");
    assert.deepEqual(room.snapshot().history, []);
    for (let i = 0; i < 6; i++) {
      if (room.phase !== "playing") start(room, "hard");
      room.claim(user, room.version, hasSet(room.board).map((c) => c.id));
      room.resetGame("hard");
    }
    const history = room.snapshot().history;
    assert.equal(history.length, 5, "history is capped at 5 rounds");
    assert.equal(history[0].name, "Tester");
    assert.equal(history[0].mode, "hard");
    assert.equal(history[0].target, 1);
    room.toLobby();
    assert.deepEqual(room.snapshot().history, []);
  } finally {
    delete process.env.SET_TARGET;
  }
});

test("resetGame clears points and the winner but keeps players", () => {
  process.env.SET_TARGET = "1";
  try {
    const room = new Room("t10");
    start(room);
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
  start(first);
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

test("winning snapshot includes round stats and they reset per round", async () => {
  process.env.SET_TARGET = "2";
  try {
    const room = new Room("stats-round");
    start(room, "hard");
    const firstBase = room.boardSince;
    const set1 = hasSet(room.board);
    room.claim(user, room.version, set1.map((c) => c.id), firstBase + 4000);
    assert.equal(room.snapshot().roundStats, null, "stats only shown when the round is finished");

    const secondBase = room.boardSince;
    const set2 = hasSet(room.board);
    const win = room.claim(user, room.version, set2.map((c) => c.id), secondBase + 1500);
    assert.equal(win.won, true);

    const stats = room.snapshot().roundStats;
    assert.equal(stats.fastestMs, 1500);
    assert.equal(stats.fastestName, "Tester");
    assert.equal(stats.bestStreak, 2);
    assert.equal(stats.bestStreakName, "Tester");
    assert.ok(Number.isFinite(stats.durationMs) && stats.durationMs >= 0);

    const saved = room.persistable();
    assert.equal(saved.roundStats.fastestMs, 1500);
    assert.ok(Number.isFinite(saved.roundDurationMs));
    const restored = new Room("stats-round");
    assert.equal(restored.restore(saved), true);
    assert.equal(restored.snapshot().roundStats.fastestMs, 1500);
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(restored.snapshot().roundStats.durationMs, saved.roundDurationMs, "finished round keeps duration after restore");

    const next = room.resetGame("medium");
    assert.equal(next.roundStats, null);
    assert.equal(room.roundStats.fastestMs, null);
  } finally {
    delete process.env.SET_TARGET;
  }
});

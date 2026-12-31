import test from "node:test";
import assert from "node:assert/strict";
import {
  WORDCHAIN_TURNS,
  WordchainRoom,
  WordchainStore,
  normalizeWord,
} from "../src/game/wordchain.js";

const p1 = { id: "u1", name: "Ana" };
const p2 = { id: "u2", name: "Budi" };
const p3 = { id: "u3", name: "Cici" };

function playingRoom(users = [p1, p2], id = "wc-unit") {
  const room = new WordchainRoom(id);
  assert.equal(room.start(users, 1000).ok, true);
  return room;
}

test("wordchain normalizes words and validates the chain", () => {
  assert.equal(normalizeWord("  apel "), "APEL");
  const room = playingRoom();
  assert.equal(room.submit("u2", "APEL").ok, false, "out of turn");
  assert.equal(room.submit("u1", "A").ok, false, "too short");
  assert.equal(room.submit("u1", "API24").ok, false, "digits are not letters");
  assert.equal(room.submit("u1", "  apel ", 1100).ok, true);
  assert.equal(room.turnId, "u2");
  assert.equal(room.submit("u2", "BUKU").ok, false, "must start with the last letter");
  assert.equal(room.submit("u2", "LADA", 1200).ok, true);
  assert.equal(room.turnId, "u1");
  assert.equal(room.submit("u1", "APEL").ok, false, "duplicate word");
  assert.equal(room.snapshot(1200).lastLetter, "A");
  assert.deepEqual(room.snapshot(1200).players.map((player) => player.score), [1, 1]);
});

test("wordchain rotates turns and finishes after every player has 5 turns", () => {
  const room = playingRoom([p1, p2]);
  const words = ["APEL", "LAGI", "IKAN", "NASI", "ITIK", "KOTA", "AYAM", "MEJA", "ARUS", "SAPI"];
  for (const [index, word] of words.entries()) {
    const res = room.submit(index % 2 === 0 ? "u1" : "u2", word, 1000 + index * 10);
    assert.equal(res.ok, true, `${word}: ${res.reason}`);
  }
  const snap = room.snapshot(2000);
  assert.equal(snap.phase, "finished");
  assert.equal(snap.words.length, words.length);
  assert.equal(snap.words.length, 2 * WORDCHAIN_TURNS);
  assert.equal(snap.turnId, null);
  assert.equal(snap.winner.tied, true);
  assert.equal(snap.winner.score, 5);
  assert.equal(snap.players.every((player) => player.score === 5), true);
  assert.equal(room.submit("u1", "SAPI").ok, false, "no submissions after finish");

  const again = room.again([p1, p2], 3000);
  assert.equal(again.ok, true);
  assert.equal(again.snapshot.phase, "playing");
  assert.deepEqual(again.snapshot.words, []);
  assert.equal(again.snapshot.turnId, "u1");
});

test("wordchain forfeit keeps the highest-scoring remaining player", () => {
  const room = playingRoom([p1, p2, p3], "wc-forfeit");
  assert.equal(room.submit("u1", "APEL", 1100).ok, true);
  const res = room.forfeit("u2", 1200);
  assert.equal(res.ok, true);
  const snap = room.snapshot(1200);
  assert.equal(snap.phase, "finished");
  assert.equal(snap.winner.id, "u1");
  assert.equal(snap.winner.reason, "forfeit");
  assert.equal(snap.winner.score, 1);
  assert.equal(snap.durationMs, 200);
});

test("wordchain start needs two players and store isolates rooms", () => {
  const room = new WordchainRoom("wc-start");
  assert.equal(room.start([p1], 1000).ok, false);
  assert.equal(room.start([p1, p1, p2], 1000).ok, true, "duplicate ids are ignored");
  assert.deepEqual(room.order, ["u1", "u2"]);

  const store = new WordchainStore({ max: 2 });
  const a = store.get("room-a");
  const b = store.get("room-b");
  assert.notEqual(a, b);
  a.touchedAt = Date.now() + 1000;
  store.get("room-c");
  assert.equal(store.peek("room-b"), null, "least recently used room is evicted");
  assert.equal(store.peek("room-a"), a);
  assert.equal(store.peek("missing"), null);
});

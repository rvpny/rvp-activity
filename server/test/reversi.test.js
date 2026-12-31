import test from "node:test";
import assert from "node:assert/strict";
import {
  REVERSI_SIZE,
  ReversiRoom,
  ReversiStore,
  cellIndex,
  flipsFor,
  initialBoard,
  legalMoves,
} from "../src/game/reversi.js";

const p1 = { id: "u1", name: "Ana" };
const p2 = { id: "u2", name: "Budi" };

function playingRoom(id = "rv-unit") {
  const room = new ReversiRoom(id);
  assert.equal(room.start([p1, p2], 1000).ok, true);
  return room;
}

test("reversi initial board and legal opening moves", () => {
  const board = initialBoard();
  assert.equal(board.length, REVERSI_SIZE * REVERSI_SIZE);
  assert.equal(board.filter((value) => value === 1).length, 2);
  assert.equal(board.filter((value) => value === 2).length, 2);
  const opening = legalMoves(board, 1).sort((a, b) => a - b);
  assert.deepEqual(opening, [19, 26, 37, 44]);
  assert.deepEqual(flipsFor(board, 1, 19), [cellIndex(3, 3)]);
  assert.deepEqual(flipsFor(board, 1, 27), [], "occupied cell cannot be played");
});

test("reversi enforces turns, flips discs, and supports rematch", () => {
  const room = playingRoom();
  assert.equal(room.place("u2", 19).ok, false, "out of turn");
  assert.equal(room.place("u1", 0).ok, false, "illegal opening square");
  assert.equal(room.place("u1", 99).ok, false, "out of range");
  assert.equal(room.place("u1", "x").ok, false, "non-numeric");

  const placed = room.place("u1", 19, 1100);
  assert.equal(placed.ok, true);
  assert.equal(room.board[19], 1);
  assert.equal(room.board[cellIndex(3, 3)], 1);
  assert.equal(room.turnId, "u2");
  assert.equal(room.snapshot(1100).legalMoves.length > 0, true);
  assert.equal(room.place("u1", 20).ok, false, "turn passed to the other player");

  room.phase = "finished";
  const again = room.again([p1, p2], 2000);
  assert.equal(again.ok, true, "rematch starts from a finished room");
  assert.equal(again.snapshot.phase, "playing");
  assert.deepEqual(again.snapshot.board, initialBoard());
  assert.equal(again.snapshot.turnId, "u1");
});

test("reversi finishes by score when neither player can move", () => {
  const room = playingRoom("rv-score");
  room.board.fill(1);
  room.advanceTurn(1500);
  const snap = room.snapshot(1500);
  assert.equal(snap.phase, "finished");
  assert.equal(snap.turnId, null);
  assert.equal(snap.legalMoves.length, 0);
  assert.equal(snap.winner.id, "u1");
  assert.equal(snap.winner.discs, 64);
  assert.equal(snap.winners.length, 1);
  assert.equal(room.place("u1", 0).ok, false);
});

test("reversi ties are reported with tied winners", () => {
  const room = playingRoom("rv-tie");
  for (let i = 0; i < room.board.length; i++) room.board[i] = i % 2 === 0 ? 1 : 2;
  room.advanceTurn(1500);
  const snap = room.snapshot(1500);
  assert.equal(snap.phase, "finished");
  assert.equal(snap.winner.tied, true);
  assert.equal(snap.winner.discs, 32);
  assert.equal(snap.winners.length, 2);
});

test("reversi forfeit awards the opponent and store isolates rooms", () => {
  const store = new ReversiStore({ max: 2 });
  const a = store.get("room-a");
  a.start([p1, p2], 1000);
  const res = a.forfeit("u1", 1200);
  assert.equal(res.ok, true);
  assert.equal(a.phase, "finished");
  assert.equal(a.winner.id, "u2");
  assert.equal(a.winner.reason, "forfeit");
  assert.equal(a.durationMs, 200);
  assert.equal(a.forfeit("u1").ok, false, "cannot forfeit twice");

  const b = store.get("room-b");
  assert.notEqual(a, b);
  assert.equal(b.phase, "lobby");
  a.touchedAt = Date.now() + 1000;
  const c = store.get("room-c");
  assert.equal(store.peek("room-b"), null, "least recently used room is evicted");
  assert.equal(store.peek("room-a"), a);
  assert.notEqual(c, a);
  assert.equal(store.peek("missing"), null);
});

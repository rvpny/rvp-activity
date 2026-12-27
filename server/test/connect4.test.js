import test from "node:test";
import assert from "node:assert/strict";
import {
  COLS,
  ROWS,
  C4_BOT_ID,
  Connect4Room,
  Connect4Store,
  c4BotName,
  cellIndex,
  emptyBoard,
  findWinningLine,
  dropRow,
  validColumns,
} from "../src/game/connect4.js";

const p1 = { id: "u1", name: "Ana" };
const p2 = { id: "u2", name: "Budi" };
const p3 = { id: "u3", name: "Cici" };
const bot = (difficulty = "medium") => ({ id: C4_BOT_ID, name: c4BotName(difficulty), isBot: true, difficulty });

function playingRoom(users = [p1, p2], id = "c4-unit") {
  const room = new Connect4Room(id);
  assert.equal(room.startGame(users, 1000).ok, true);
  return room;
}

test("connect4 board helpers drop, win directions, and full columns", () => {
  const board = emptyBoard();
  assert.equal(validColumns(board).length, COLS);
  assert.equal(dropRow(board, 3), ROWS - 1);
  for (let i = 0; i < ROWS; i++) {
    const row = dropRow(board, 3);
    board[cellIndex(row, 3)] = 1;
  }
  assert.equal(dropRow(board, 3), -1);
  assert.equal(validColumns(board).includes(3), false);

  // Horizontal.
  const h = emptyBoard();
  for (let c = 2; c <= 5; c++) h[cellIndex(5, c)] = c % 2 ? 1 : 2;
  h[cellIndex(5, 2)] = 1;
  h[cellIndex(5, 4)] = 1;
  h[cellIndex(5, 5)] = 1;
  assert.deepEqual(findWinningLine(h, 5, 3, 1).sort((a, b) => a - b), [37, 38, 39, 40]);

  // Vertical.
  const v = emptyBoard();
  for (let r = 2; r <= 5; r++) v[cellIndex(r, 0)] = 2;
  assert.equal(findWinningLine(v, 4, 0, 2).length, 4);
  assert.equal(findWinningLine(v, 3, 0, 1), null);

  // Diagonal down-right.
  const d1 = emptyBoard();
  for (let i = 0; i < 4; i++) d1[cellIndex(i, i + 1)] = 1;
  assert.equal(findWinningLine(d1, 2, 3, 1).length, 4);

  // Diagonal down-left.
  const d2 = emptyBoard();
  for (let i = 0; i < 4; i++) d2[cellIndex(2 + i, 6 - i)] = 2;
  assert.equal(findWinningLine(d2, 3, 5, 2).length, 4);
});

test("connect4 room enforces turns, stacks discs, and detects a horizontal win", () => {
  const room = new Connect4Room("c4-win");
  assert.equal(room.startGame([p1], 1000).ok, false, "needs two players");
  const started = room.startGame([p1, p2], 1000);
  assert.equal(started.ok, true);
  assert.equal(room.phase, "playing");
  assert.deepEqual(room.seats, ["u1", "u2"]);
  assert.equal(room.turnId, "u1");

  // Out of turn, bad column, non-integer column.
  assert.equal(room.drop("u2", 0).ok, false);
  assert.equal(room.drop("u1", -1).ok, false);
  assert.equal(room.drop("u1", 7).ok, false);
  assert.equal(room.drop("u1", 1.5).ok, false);

  // u1 builds four on the bottom row; u2 stacks in column 0 (which u1 ignores).
  for (let c = 1; c <= 4; c++) {
    const a = room.drop("u1", c, 1000 + c * 10);
    assert.equal(a.ok, true, a.reason);
    if (c < 4) {
      const b = room.drop("u2", 0, 1000 + c * 10 + 1);
      assert.equal(b.ok, true, b.reason);
    }
  }
  const snap = room.snapshot(2000);
  assert.equal(snap.phase, "finished");
  assert.equal(snap.turnId, null);
  assert.equal(snap.winner.id, "u1");
  assert.equal(snap.winner.disc, 1);
  assert.equal(snap.winner.reason, "win");
  assert.equal(snap.winningLine.length, 4);
  assert.equal(snap.players.length, 2);
  assert.equal(snap.durationMs, 40);
  assert.equal(room.drop("u1", 6).ok, false, "no moves after finish");
});

test("connect4 full column is rejected and vertical win works", () => {
  const room = playingRoom();
  // u1 keeps dropping col 0; u2 alternates elsewhere -> u1 wins vertically after 4 drops.
  for (let i = 0; i < 4; i++) {
    assert.equal(room.drop("u1", 0).ok, true);
    if (i < 3) assert.equal(room.drop("u2", 1).ok, true);
  }
  assert.equal(room.phase, "finished");
  assert.equal(room.winner.id, "u1");
  assert.equal(room.winner.line.length, 4);

  // Fill a column without winning then attempt a seventh disc.
  const fill = playingRoom([p1, p2], "c4-full");
  for (let i = 0; i < 6; i++) {
    const actor = i % 2 === 0 ? "u1" : "u2";
    assert.equal(fill.drop(actor, 6).ok, true);
  }
  assert.equal(fill.phase, "playing");
  assert.equal(fill.drop(fill.turnId, 6).ok, false);
});

test("connect4 detects a draw when the board fills without four in a row", () => {
  const draws = [0, 5, 2, 5, 0, 1, 4, 2, 6, 1, 4, 2, 2, 6, 0, 2, 2, 3, 1, 0, 0, 3, 3, 1, 3, 0, 5, 1, 6, 5, 1, 6, 5, 3, 3, 4, 5, 4, 4, 4, 6, 6];
  const room = playingRoom([p1, p2], "c4-draw");
  let last = null;
  for (const col of draws) last = room.drop(room.turnId, col);
  assert.equal(last.ok, true);
  assert.equal(last.finished, true);
  assert.equal(room.phase, "finished");
  assert.equal(room.draw, true);
  assert.equal(room.winner, null);
  assert.equal(room.winningLine.length, 0);
  assert.equal(room.moves, ROWS * COLS);
});

test("connect4 bot lobby controls, host+bot seating, and spectators", () => {
  const room = new Connect4Room("c4-bot");
  assert.equal(room.setBot("hard").ok, true);
  assert.equal(room.setBot("galaxy").ok, false);
  const swapped = room.setBot("easy");
  assert.equal(swapped.ok, true);
  assert.equal(swapped.updated, true);
  assert.equal(room.botPlayers().length, 1);
  assert.equal(room.botPlayers()[0].difficulty, "easy");
  assert.equal(room.removeBot().ok, true);
  assert.equal(room.removeBot().ok, false);
  assert.equal(room.setBot("hard").ok, true);

  // Host id is preserved; bot gets the second seat; extra humans are spectators.
  const res = room.startGame([p1, p2, p3, bot("hard")], 1000);
  assert.equal(res.ok, true);
  assert.deepEqual(room.seats, ["u1", C4_BOT_ID]);
  assert.equal(room.snapshot().players.find((p) => p.id === C4_BOT_ID).isBot, true);
  assert.equal(room.snapshot().players.find((p) => p.id === C4_BOT_ID).disc, 2);
  assert.equal(room.drop("u2", 0).ok, false, "spectator cannot move");

  // Lobby controls are locked during a game.
  assert.equal(room.setBot("easy").ok, false);
  assert.equal(room.removeBot().ok, false);

  // A human cannot take the reserved bot id.
  const reserved = new Connect4Room("c4-reserved");
  assert.equal(reserved.startGame([p1, { id: C4_BOT_ID, name: "Fake" }]).ok, false);
});

test("connect4 disconnect forfeits an active seat, again keeps the bot, and toLobby resets", () => {
  const room = new Connect4Room("c4-forfeit");
  room.setBot("medium");
  room.startGame([p1, p2, bot("medium")], 1000);
  assert.equal(room.forfeit("u2").ok, false, "spectator has nothing to forfeit");

  assert.equal(room.drop("u1", 3, 1100).ok, true);
  const forfeited = room.forfeit("u1", 1500);
  assert.equal(forfeited.ok, true);
  assert.equal(room.phase, "finished");
  assert.equal(room.winner.id, C4_BOT_ID);
  assert.equal(room.winner.reason, "forfeit");
  assert.equal(room.snapshot(2000).durationMs, 500);
  assert.equal(room.forfeit("u1").ok, false, "already finished");

  const again = room.again([p2, p1, bot("medium")], 3000);
  assert.equal(again.ok, true);
  assert.equal(room.phase, "playing");
  // New host is first in the supplied list; bot is still seated.
  assert.deepEqual(room.seats, ["u2", C4_BOT_ID]);
  assert.equal(room.snapshot().moves, 0);
  assert.equal(room.snapshot().players.find((p) => p.id === C4_BOT_ID).difficulty, "medium");

  assert.equal(room.toLobby().ok, true);
  assert.equal(room.phase, "lobby");
  assert.equal(room.snapshot().players.length, 0);
  assert.equal(room.botPlayers().length, 1, "bot configuration survives toLobby");
  assert.equal(room.setBot("easy").ok, true);
});

test("connect4 store evicts least recently used room", () => {
  const store = new Connect4Store({ max: 2 });
  const a = store.get("a");
  const b = store.get("b");
  a.touchedAt = 1;
  b.touchedAt = 2;
  store.get("c");
  assert.equal(store.peek("a"), null);
  assert.ok(store.peek("b"));
  assert.ok(store.peek("c"));
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  Connect4Room,
  cellIndex,
  emptyBoard,
  validColumns,
} from "../src/game/connect4.js";
import { chooseBotMove } from "../src/game/connect4-bot.js";

function lcg(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test("connect4 bot easy picks valid columns and null when full", () => {
  const board = emptyBoard();
  for (const r of [0, 1]) board[cellIndex(r, 0)] = 1;
  const seen = new Set();
  for (let i = 0; i < 30; i++) {
    const col = chooseBotMove("easy", board, 1, () => i / 30);
    assert.ok(validColumns(board).includes(col));
    seen.add(col);
  }
  assert.ok(seen.size > 1, "easy should not always pick one column");

  const full = emptyBoard().fill(1);
  assert.equal(chooseBotMove("hard", full, 1), null);
});

test("connect4 bot medium takes a win, blocks a loss, and prefers center", () => {
  const win = emptyBoard();
  for (const c of [1, 2, 3]) win[cellIndex(5, c)] = 1;
  const winCol = chooseBotMove("medium", win, 1, () => 0);
  assert.ok([0, 4].includes(winCol), `expected winning column, got ${winCol}`);

  const block = emptyBoard();
  for (const c of [1, 2, 3]) block[cellIndex(5, c)] = 2;
  const blockCol = chooseBotMove("medium", block, 1, () => 0);
  assert.ok([0, 4].includes(blockCol), `expected blocking column, got ${blockCol}`);

  assert.equal(chooseBotMove("medium", emptyBoard(), 1, () => 0.99), 3);
});

test("connect4 bot hard wins and blocks immediately", () => {
  const win = emptyBoard();
  for (const c of [2, 3, 4]) win[cellIndex(5, c)] = 2;
  assert.equal(chooseBotMove("hard", win, 2, () => 0), 1);

  const block = emptyBoard();
  for (const c of [2, 3, 4]) block[cellIndex(5, c)] = 1;
  assert.equal(chooseBotMove("hard", block, 2, () => 0), 1);
});

function playGame(difficultyBot, difficultyOpp, seed, botStarts) {
  const rng = lcg(seed);
  const room = new Connect4Room("sim");
  room.startGame([{ id: "u1", name: "Satu" }, { id: "u2", name: "Dua" }]);
  const botId = botStarts ? "u1" : "u2";
  let guard = 0;
  while (room.phase === "playing") {
    if (++guard > 50) throw new Error("simulation stuck");
    const current = room.currentPlayer();
    const difficulty = current.id === botId ? difficultyBot : difficultyOpp;
    const col = chooseBotMove(difficulty, room.board, current.disc, rng);
    const res = room.drop(current.id, col);
    assert.equal(res.ok, true, res.reason);
  }
  return { room, botId };
}

test("connect4 bot difficulty ordering: hard beats easy and medium clearly", () => {
  for (const opponent of ["easy", "medium"]) {
    let wins = 0;
    let losses = 0;
    let draws = 0;
    const games = 12;
    for (let i = 0; i < games; i++) {
      const { room, botId } = playGame("hard", opponent, 1000 + i * 97, i % 2 === 0);
      if (room.draw) draws += 1;
      else if (room.winner?.id === botId) wins += 1;
      else losses += 1;
    }
    assert.ok(wins >= games - 2, `hard vs ${opponent}: ${wins}W/${losses}L/${draws}D`);
    assert.ok(losses <= 1, `hard vs ${opponent} lost too often: ${wins}W/${losses}L/${draws}D`);
  }
});

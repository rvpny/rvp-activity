import test from "node:test";
import assert from "node:assert/strict";
import { Board, CARD_KEYS } from "../src/board.js";

function makeBoard() {
  const board = new Board({ querySelectorAll: () => [] }, () => {});
  board.render = () => {};
  return board;
}

test("shared renders preserve valid picks, prune removed ids, and clear only explicitly", () => {
  const board = makeBoard();
  board.cards = [{ id: 1 }, { id: 2 }];
  board.selected.add(1);
  board.selected.add(2);
  board.selected.add(99);

  board.setState({ version: 1, board: [{ id: 1 }, { id: 2 }] });
  assert.deepEqual([...board.selected].sort((a, b) => a - b), [1, 2]);

  board.setState({ version: 2, board: [{ id: 1 }] });
  assert.deepEqual([...board.selected], [1]);

  // Another player's render must not implicitly clear; only clearSelection does.
  board.setState({ version: 3, board: [{ id: 1 }] });
  assert.deepEqual([...board.selected], [1]);
  board.clearSelection();
  assert.equal(board.selected.size, 0);
});

test("clearSelection syncs transient state through refresh without changing locked", () => {
  const board = makeBoard();
  board.selected.add(1);
  board.locked = true;
  let refreshed = false;
  board.refresh = () => { refreshed = true; };

  board.clearSelection();

  assert.equal(refreshed, true);
  assert.equal(board.locked, true);
});

test("all 12 rendered cards have unique keyboard shortcuts", () => {
  assert.equal(CARD_KEYS.length, 12);
  assert.equal(new Set(CARD_KEYS).size, 12);
  assert.ok(CARD_KEYS.every((key) => key.length === 1));
});

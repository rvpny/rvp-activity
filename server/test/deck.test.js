import test from "node:test";
import assert from "node:assert/strict";
import { makeDeck, isSet, hasSet, dealRound, refill } from "../src/game/deck.js";

test("deck has 81 unique cards", () => {
  const deck = makeDeck();
  assert.equal(deck.length, 81);
  const keys = new Set(deck.map((c) => `${c.count}|${c.color}|${c.shape}|${c.fill}`));
  assert.equal(keys.size, 81);
});

test("isSet: all same", () => {
  const a = { count: 1, color: "red", shape: "diamond", fill: "solid" };
  const b = { count: 1, color: "red", shape: "diamond", fill: "striped" }; // only fill differs -> all-diff on fill? no
  // make a real all-same-except-one-feature-all-diff
  const c = { count: 1, color: "red", shape: "diamond", fill: "open" };
  assert.equal(isSet(a, b, c), true); // count same, color same, shape same, fill all-diff
});

test("isSet: all different", () => {
  const a = { count: 1, color: "red", shape: "diamond", fill: "solid" };
  const b = { count: 2, color: "green", shape: "oval", fill: "striped" };
  const c = { count: 3, color: "purple", shape: "squiggle", fill: "open" };
  assert.equal(isSet(a, b, c), true);
});

test("isSet: two-same-one-different fails", () => {
  const a = { count: 1, color: "red", shape: "diamond", fill: "solid" };
  const b = { count: 2, color: "red", shape: "diamond", fill: "solid" };
  const c = { count: 2, color: "red", shape: "diamond", fill: "solid" }; // count is 1,2,2 -> bad
  assert.equal(isSet(a, b, c), false);
});

test("dealRound gives 12 cards and contains a set", () => {
  for (let i = 0; i < 50; i++) {
    const { board, deck } = dealRound();
    assert.equal(board.length, 12);
    assert.equal(deck.length, 69);
    assert.ok(hasSet(board), "board should contain a set");
  }
});

test("modes: easy uses a reduced 27-card deck, medium/hard use all 81", () => {
  const easy = makeDeck("easy");
  assert.equal(easy.length, 27);
  assert.ok(easy.every((c) => c.count === 1));
  assert.equal(makeDeck("medium").length, 81);
  assert.equal(makeDeck("hard").length, 81);
  assert.equal(makeDeck("nonsense").length, 81, "unknown modes fall back to medium");

  const { board, deck } = dealRound(Math.random, "easy");
  assert.equal(board.length + deck.length, 27);
  assert.ok(board.concat(deck).every((c) => c.count === 1));
  assert.ok(hasSet(board));
});
test("refill replaces claimed cards", () => {
  const { board, deck } = dealRound();
  const set = hasSet(board);
  assert.ok(set);
  const ids = set.map((c) => c.id);
  const { board: next, deck: nextDeck } = refill(board.slice(), deck.slice(), ids);
  assert.equal(next.length, 12);
  assert.equal(nextDeck.length, 66);
  for (const id of ids) assert.ok(!next.find((c) => c.id === id));
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  CATEGORIES,
  YahtzeeRoom,
  YahtzeeStore,
  rollDie,
  scoreCategory,
} from "../src/game/yahtzee.js";

const p1 = { id: "u1", name: "Ana" };
const p2 = { id: "u2", name: "Budi" };
const p3 = { id: "u3", name: "Cici" };

// Build a Math.random stand-in that yields the wanted dice in order.
function diceSeq(...values) {
  let i = 0;
  return () => {
    const v = values[i++ % values.length];
    return (v - 1) / 6 + 0.01;
  };
}

test("yahtzee scoring covers upper, lower, straights, yahtzee, chance", () => {
  assert.equal(scoreCategory("ones", [1, 1, 1, 2, 3]), 3);
  assert.equal(scoreCategory("twos", [1, 1, 1, 2, 3]), 2);
  assert.equal(scoreCategory("threes", [1, 1, 1, 2, 3]), 3);
  assert.equal(scoreCategory("chance", [1, 1, 1, 2, 3]), 8);
  assert.equal(scoreCategory("threeKind", [1, 1, 1, 2, 3]), 8);
  assert.equal(scoreCategory("fourKind", [1, 1, 1, 2, 3]), 0);
  assert.equal(scoreCategory("fullHouse", [1, 1, 1, 2, 3]), 0);

  assert.equal(scoreCategory("fullHouse", [2, 2, 3, 3, 3]), 25);
  assert.equal(scoreCategory("fullHouse", [4, 4, 4, 4, 4]), 25);
  assert.equal(scoreCategory("yahtzee", [4, 4, 4, 4, 4]), 50);
  assert.equal(scoreCategory("fourKind", [4, 4, 4, 4, 4]), 20);
  assert.equal(scoreCategory("threeKind", [4, 4, 4, 4, 4]), 20);
  assert.equal(scoreCategory("fours", [4, 4, 4, 4, 4]), 20);

  assert.equal(scoreCategory("smallStraight", [1, 2, 3, 4, 6]), 30);
  assert.equal(scoreCategory("smallStraight", [2, 3, 4, 5, 5]), 30);
  assert.equal(scoreCategory("smallStraight", [1, 2, 3, 5, 6]), 0);
  assert.equal(scoreCategory("largeStraight", [2, 3, 4, 5, 6]), 40);
  assert.equal(scoreCategory("largeStraight", [1, 2, 3, 4, 5]), 40);
  assert.equal(scoreCategory("largeStraight", [1, 2, 3, 4, 5, 5].slice(0, 5)), 40);
  assert.equal(scoreCategory("largeStraight", [1, 2, 3, 4, 6]), 0);
  assert.equal(scoreCategory("unknown", [1, 2, 3, 4, 5]), 0);
  assert.equal(rollDie(() => 0), 1);
  assert.equal(rollDie(() => 0.999), 6);
});

test("yahtzee room supports 3+ players, turn order, holds, scoring, and upper bonus", () => {
  const room = new YahtzeeRoom("yz-unit");
  room.addPlayer(p1);
  room.addPlayer(p2);
  room.addPlayer(p3);
  assert.equal(room.phase, "lobby");

  const started = room.startGame([p1, p2, p3]);
  assert.equal(started.ok, true);
  assert.equal(room.phase, "playing");
  assert.equal(room.order.length, 3);
  assert.equal(room.turnId, "u1");
  assert.equal(room.snapshot().players.length, 3);

  // Out of turn is rejected.
  assert.equal(room.roll("u2").ok, false);
  assert.equal(room.score("u2", "ones").ok, false);

  // First roll: 6,6,6,2,1
  const r1 = room.roll("u1", diceSeq(6, 6, 6, 2, 1));
  assert.equal(r1.ok, true);
  assert.deepEqual(room.dice, [6, 6, 6, 2, 1]);
  assert.equal(room.rollsLeft, 2);
  assert.equal(room.snapshot().preview.threeKind, 21);

  // Hold first die, reroll the other four -> 5,5,5,5
  assert.equal(room.toggleHold("u1", 0).ok, true);
  const r2 = room.roll("u1", diceSeq(5, 5, 5, 5));
  assert.deepEqual(room.dice, [6, 5, 5, 5, 5]);
  assert.equal(room.rollsLeft, 1);
  // Hold the four fives, reroll only the six -> 6 stays, no change if all held
  assert.equal(room.toggleHold("u1", 1).ok, true);
  assert.equal(room.toggleHold("u1", 2).ok, true);
  assert.equal(room.toggleHold("u1", 3).ok, true);
  assert.equal(room.toggleHold("u1", 4).ok, true);
  const r3 = room.roll("u1", diceSeq(1));
  assert.deepEqual(room.dice, [6, 5, 5, 5, 5]);
  assert.equal(room.rollsLeft, 0);
  assert.equal(room.toggleHold("u1", 0).ok, false, "no holding after last roll");
  assert.equal(room.roll("u1").ok, false, "no fourth roll");

  // Score chance 26 -> turn moves to next player, dice reset.
  const sc = room.score("u1", "chance");
  assert.equal(sc.ok, true);
  assert.equal(sc.scored, 26);
  assert.equal(room.turnId, "u2");
  assert.equal(room.rollsLeft, 3);
  assert.deepEqual(room.dice, [0, 0, 0, 0, 0]);
  assert.equal(room.snapshot().preview, null);
  assert.equal(room.score("u2", "chance").ok, false, "must roll first");
  assert.equal(room.roll("u2", diceSeq(4, 4, 4, 4, 4)).ok, true);
  const u2Score = room.score("u2", "chance");
  assert.equal(u2Score.ok, true);
  assert.equal(u2Score.scored, 20);
  assert.equal(room.turnId, "u3");
});

test("yahtzee rejects reused category and computes bonus/total", () => {
  const room = new YahtzeeRoom("yz-score");
  room.addPlayer(p1);
  room.startGame([p1]);

  // Fill upper categories with 3-of-each to reach 63 exactly -> +35 bonus.
  const rolls = [2, 3, 4, 5, 6];
  const cats = ["twos", "threes", "fours", "fives", "sixes"];
  for (let i = 0; i < cats.length; i++) {
    const d = rolls[i];
    // Roll three dice of face d, then two zeros? Use dice values d,d,d,1,1.
    room.roll("u1", diceSeq(d, d, d, 1, 1));
    assert.equal(room.score("u1", cats[i]).scored, d * 3);
  }
  // Total so far: 6+9+12+15+18 = 60; add ones triple = 3 => 63 bonus 35.
  room.roll("u1", diceSeq(1, 1, 1, 6, 6));
  const ones = room.score("u1", "ones");
  assert.equal(ones.scored, 3);
  // Reuse category is rejected.
  assert.equal(room.score("u1", "ones").ok, false);
  const me = room.snapshot().players[0];
  assert.equal(me.upperSubtotal, 63);
  assert.equal(me.upperBonus, 35);
  assert.equal(me.total, 98);

  // Six of 13 done; play remaining lower categories to finish.
  for (const cat of CATEGORIES.filter((c) => me.scores[c] == null)) {
    room.roll("u1", diceSeq(1, 2, 3, 4, 5));
    assert.equal(room.score("u1", cat).ok, true);
  }
  const snap = room.snapshot();
  assert.equal(snap.phase, "finished");
  assert.equal(snap.players[0].filled, 13);
  assert.equal(snap.winners.length, 1);
  assert.equal(snap.winner.id, "u1");
  assert.equal(snap.durationMs >= 0, true);
});

test("yahtzee multi-player game finishes with winner/tie and host can again", () => {
  let now = 1000;
  const room = new YahtzeeRoom("yz-finish");
  room.startGame([p1, p2, p3], now);
  for (let i = 0; i < CATEGORIES.length; i++) {
    for (const p of [p1, p2, p3]) {
      now += 100;
      // Everyone rolls 3,3,3,3,3 for 13 rounds -> identical totals => 3-way tie.
      room.roll(p.id, () => 0.5, now);
      const res = room.score(p.id, CATEGORIES[i], now);
      assert.equal(res.ok, true, res.reason);
    }
  }
  const snap = room.snapshot(now);
  assert.equal(snap.phase, "finished");
  assert.equal(snap.standings.length, 3);
  assert.ok(snap.standings.every((p) => p.filled === 13));
  assert.equal(snap.winner.tied, true);
  assert.equal(snap.winners.length, 3);
  assert.equal(snap.history.length, 1);
  assert.equal(snap.durationMs, 3900);

  // New join is not stuffed into frozen finished standings.
  assert.equal(room.addPlayer({ id: "u4", name: "Dewi" }), null);
  assert.equal(room.snapshot().players.length, 3);

  // Again uses currently connected players and resets scores.
  const again = room.again([p2, p1, p3], now + 50);
  assert.equal(again.ok, true);
  assert.equal(room.phase, "playing");
  assert.deepEqual(room.order, ["u2", "u1", "u3"]);
  assert.equal(room.snapshot().players.every((p) => p.filled === 0 && p.total === 0), true);
  assert.equal(room.snapshot().winners.length, 0);
});

test("yahtzee skips a disconnected player's turn and joins mid-round", () => {
  const room = new YahtzeeRoom("yz-drop");
  room.startGame([p1, p2, p3]);
  assert.equal(room.turnId, "u1");
  assert.equal(room.skipDisconnected(new Set(["u1", "u2", "u3"])), false);
  // u1 drops -> turn goes to u2.
  assert.equal(room.skipDisconnected(new Set(["u2", "u3"])), true);
  assert.equal(room.turnId, "u2");
  assert.equal(room.rollsLeft, 3);
  // u2 drops too -> turn goes to u3.
  assert.equal(room.skipDisconnected(new Set(["u3"])), true);
  assert.equal(room.turnId, "u3");
  // Nobody connected -> stays, room not frozen permanently.
  assert.equal(room.skipDisconnected(new Set()), false);
  assert.equal(room.turnId, "u3");

  // New player joins mid-round with a fresh card, appended to order.
  room.addPlayer({ id: "u4", name: "Dewi" });
  assert.deepEqual(room.order, ["u1", "u2", "u3", "u4"]);
  assert.equal(room.snapshot().players.length, 4);
  assert.equal(room.snapshot().players.find((p) => p.id === "u4").filled, 0);
});

test("yahtzee store evicts least recently used room", () => {
  const store = new YahtzeeStore({ max: 2 });
  const a = store.get("a");
  const b = store.get("b");
  a.touchedAt = 1;
  b.touchedAt = 2;
  store.get("c");
  assert.equal(store.peek("a"), null);
  assert.ok(store.peek("b"));
  assert.ok(store.peek("c"));
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  BOT_DIFFICULTIES,
  BOT_ID,
  BOT_LABELS,
  CATEGORIES,
  YahtzeeRoom,
  botName,
  scoreCategory,
} from "../src/game/yahtzee.js";
import {
  chooseBotAction,
  chooseBotCategory,
  chooseBotHolds,
} from "../src/game/yahtzee-bot.js";

function player(scores = {}) {
  return { id: "bot", name: "Bot", isBot: true, scores: { ...scores } };
}

function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function playSoloBotGame(level, rand) {
  const room = new YahtzeeRoom("bot-sim");
  room.startGame([{ id: BOT_ID, name: "Bot", isBot: true, difficulty: level }], 0);
  let guard = 0;
  while (room.phase === "playing") {
    if (++guard > 100) throw new Error("bot stuck");
    const bot = room.currentPlayer();
    const action = chooseBotAction(bot.difficulty, room.dice, room.rollsLeft, bot, rand);
    if (action.type === "score") {
      const res = room.score(bot.id, action.category);
      if (!res.ok) throw new Error(res.reason);
    } else {
      if (action.holds.length) room.setHolds(bot.id, action.holds);
      const res = room.roll(bot.id, rand);
      if (!res.ok) throw new Error(res.reason);
    }
  }
  return room.snapshot(1).players[0].total;
}

test("bot metadata exposes three difficulty levels", () => {
  assert.deepEqual(BOT_DIFFICULTIES, ["easy", "medium", "hard"]);
  assert.equal(BOT_LABELS.easy, "Mudah");
  assert.equal(BOT_LABELS.medium, "Sedang");
  assert.equal(BOT_LABELS.hard, "Sulit");
  assert.equal(botName("easy"), "Bot Mudah");
  assert.equal(botName("hard"), "Bot Sulit");
  assert.equal(botName("unknown"), "Bot Sedang");
});

test("easy bot never holds and picks a random open category", () => {
  const p = player({ ones: 3, chance: 12 });
  assert.deepEqual(chooseBotHolds("easy", [6, 6, 6, 2, 1], 2, p), []);
  assert.deepEqual(chooseBotAction("easy", [6, 6, 6, 2, 1], 3, p), { type: "roll", holds: [] });
  assert.deepEqual(chooseBotAction("easy", [6, 6, 6, 2, 1], 2, p), { type: "roll", holds: [] });
  assert.deepEqual(chooseBotAction("easy", [6, 6, 6, 2, 1], 1, p), { type: "roll", holds: [] });

  const open = CATEGORIES.filter((c) => c !== "ones" && c !== "chance");
  assert.equal(chooseBotCategory("easy", [6, 6, 6, 2, 1], p, () => 0), open[0]);
  assert.equal(chooseBotCategory("easy", [6, 6, 6, 2, 1], p, () => 0.999999), open.at(-1));
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const cat = chooseBotCategory("easy", [6, 6, 6, 2, 1], p, () => i / 40);
    assert.ok(open.includes(cat));
    assert.equal(p.scores[cat] ?? null, null);
    seen.add(cat);
  }
  assert.ok(seen.size > 4);
  const scoreAction = chooseBotAction("easy", [6, 6, 6, 2, 1], 0, p, () => 0);
  assert.equal(scoreAction.type, "score");
  assert.ok(open.includes(scoreAction.category));
});

test("medium bot holds its most common face and greedily scores", () => {
  const p = player();
  assert.deepEqual(chooseBotHolds("medium", [6, 6, 2, 3, 4], 2, p), [0, 1]);
  assert.deepEqual(chooseBotHolds("medium", [3, 2, 2, 3, 6], 2, p), [0, 3]);
  assert.deepEqual(chooseBotHolds("medium", [1, 2, 3, 4, 5], 2, p), []);

  const dice = [6, 6, 6, 2, 1];
  const expectedBest = Math.max(...CATEGORIES.map((cat) => scoreCategory(cat, dice)));
  assert.equal(expectedBest, 21);
  assert.equal(chooseBotCategory("medium", dice, p), "threeKind");

  // Five of a kind: hold all five and score immediately.
  const action = chooseBotAction("medium", [4, 4, 4, 4, 4], 2, p);
  assert.deepEqual(action, { type: "score", category: "yahtzee" });
  // 0 for chases with only a first roll: always roll.
  assert.deepEqual(chooseBotAction("medium", [1, 1, 1, 2, 3], 3, p), { type: "roll", holds: [] });
});

test("hard bot targets straights/full house and stops when all dice are held", () => {
  const p = player();
  // 1-2-3-4 is already a small straight; hold all and score it now.
  assert.deepEqual(chooseBotHolds("hard", [1, 2, 3, 4, 6], 2, p), [0, 1, 2, 3, 4]);
  assert.deepEqual(chooseBotAction("hard", [1, 2, 3, 4, 6], 2, p), { type: "score", category: "smallStraight" });
  // 2-3-4-5-6 large straight.
  assert.deepEqual(chooseBotAction("hard", [2, 3, 4, 5, 6], 2, p), { type: "score", category: "largeStraight" });
  // Full house holds all five and scores it over chasing a higher face.
  assert.deepEqual(chooseBotAction("hard", [2, 2, 4, 4, 4], 2, p), { type: "score", category: "fullHouse" });
  // Four of a kind: keep the four matching dice.
  assert.deepEqual(chooseBotHolds("hard", [4, 4, 4, 4, 2], 2, p), [0, 1, 2, 3]);
  // No pair, mixed dice: falls back to a value plan rather than holding nothing.
  assert.ok(chooseBotHolds("hard", [1, 2, 4, 5, 6], 2, p).length > 0);
});

test("hard bot chases reachable upper bonus and ignores unreachable bonus", () => {
  const reachable = player({
    ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, // upper subtotal 45, need 18 sixes
  });
  const dice = [6, 6, 6, 2, 1];
  assert.equal(chooseBotCategory("hard", dice, reachable), "sixes");
  assert.equal(chooseBotCategory("medium", dice, reachable), "threeKind");

  // With the bonus possible, hard prefers a real score in chance over zeroing sixes.
  assert.equal(chooseBotCategory("hard", [1, 1, 2, 2, 3], reachable), "chance");

  // Upper max remaining is only 30 < 63: bonus impossible, do not force sixes.
  const unreachable = player({ ones: 0, twos: 0, threes: 0, fours: 0, fives: 0 });
  assert.notEqual(chooseBotCategory("hard", dice, unreachable), "sixes");
});

test("three bot difficulties produce clearly different scores", () => {
  const avg = {};
  for (const level of BOT_DIFFICULTIES) {
    const totals = [];
    for (let g = 0; g < 60; g++) totals.push(playSoloBotGame(level, rngFrom(1000 + g)));
    avg[level] = totals.reduce((a, b) => a + b, 0) / totals.length;
  }
  assert.ok(avg.easy < 90, `easy avg too high: ${avg.easy}`);
  assert.ok(avg.medium > avg.easy + 30, `medium should beat easy: ${JSON.stringify(avg)}`);
  assert.ok(avg.hard > avg.medium + 20, `hard should beat medium: ${JSON.stringify(avg)}`);
  assert.ok(avg.hard > 160, `hard avg too low: ${avg.hard}`);
});

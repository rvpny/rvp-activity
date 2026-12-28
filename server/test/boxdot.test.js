import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BdRoom,
  BdStore,
  BD_MODES,
  BD_DEFAULT_MODE,
  BD_BOT_ID,
  adjacentBoxes,
  boxCompleted,
  edgeIndex,
} from "../src/game/boxdot.js";
import { chooseBotAction } from "../src/game/boxdot-bot.js";

const users2 = [
  { id: "a", name: "A", isBot: false },
  { id: "b", name: "B", isBot: false },
];
const users3 = [
  { id: "a", name: "A", isBot: false },
  { id: "b", name: "B", isBot: false },
  { id: "c", name: "C", isBot: false },
];
const users4 = [...users3, { id: "d", name: "D", isBot: false }];

function seat(room, users = users2) {
  room.startGame(users);
  return users;
}

// Draw the three non-closing edges of box (0,0), keeping "a" on turn.
function setAlmostClosed(room) {
  room.hEdges[edgeIndex(room.size, "h", 0, 0)] = 1;
  room.hEdges[edgeIndex(room.size, "h", 1, 0)] = 1;
  room.vEdges[edgeIndex(room.size, "v", 0, 0)] = 1;
}

describe("BdRoom (Dots and Boxes)", () => {
  it("starts 2 players with host first and default Sedang 4x4 boxes", () => {
    const room = new BdRoom("test");
    seat(room);
    assert.equal(room.phase, "playing");
    assert.equal(room.turnId, "a");
    assert.equal(room.mode, "sedang");
    assert.equal(room.size, 5, "5x5 dots");
    assert.equal(room.hEdges.length, 5 * 4);
    assert.equal(room.vEdges.length, 4 * 5);
    assert.equal(room.boxes.length, 4 * 4);
    assert.deepEqual(room.snapshot().scores, { a: 0, b: 0 });
  });

  it("rejects out-of-bounds, already-drawn, and wrong-turn edges", () => {
    const room = new BdRoom("test");
    seat(room);
    assert.equal(room.drawEdge("a", "h", 99, 0).ok, false);
    assert.equal(room.drawEdge("a", "x", 0, 0).ok, false);
    assert.equal(room.drawEdge("b", "h", 0, 0).ok, false, "not b's turn");
    assert.equal(room.drawEdge("a", "h", 0, 0).ok, true);
    assert.equal(room.drawEdge("b", "h", 0, 0).ok, false, "edge already drawn");
  });

  it("drawing an edge without closing a box passes the turn", () => {
    const room = new BdRoom("test");
    seat(room);
    const res = room.drawEdge("a", "h", 0, 0);
    assert.equal(res.ok, true);
    assert.equal(res.gained, 0);
    assert.equal(res.finished, false);
    assert.equal(room.turnId, "b");
  });

  it("closing a box scores it and keeps the turn", () => {
    const room = new BdRoom("test");
    seat(room);
    room.drawEdge("a", "h", 0, 0);
    room.drawEdge("b", "v", 0, 4);
    setAlmostClosed(room);
    room.turnId = "a";
    assert.equal(boxCompleted(room, 0, 0), false);
    const before = room.turnCount;
    const res = room.drawEdge("a", "v", 0, 1);
    assert.equal(res.ok, true);
    assert.equal(res.gained, 1);
    assert.equal(room.scores.a, 1);
    assert.equal(room.boxes[0], 1);
    assert.equal(room.turnId, "a", "turn is kept after scoring");
    assert.equal(room.turnCount, before + 1);
    assert.deepEqual(res.boxes, [[0, 0]]);
  });

  it("one edge can close two boxes at once", () => {
    const room = new BdRoom("test");
    room.setMode("kecil"); // 3x3 boxes, 4x4 dots
    seat(room);
    // Boxes (0,0) and (0,1) share vertical edge v(0,1): fill their other 6 edges.
    for (const [r, c] of [[0, 0], [1, 0], [0, 1], [1, 1]]) room.hEdges[edgeIndex(4, "h", r, c)] = 1;
    room.vEdges[edgeIndex(4, "v", 0, 0)] = 1;
    room.vEdges[edgeIndex(4, "v", 0, 2)] = 1;
    room.turnId = "a";
    const res = room.drawEdge("a", "v", 0, 1);
    assert.equal(res.ok, true);
    assert.equal(res.gained, 2);
    assert.equal(room.scores.a, 2);
    assert.equal(room.boxes[0], 1);
    assert.equal(room.boxes[1], 1);
    assert.equal(room.turnId, "a");
  });

  it("finishes when all edges are drawn and declares the top score winner", () => {
    const room = new BdRoom("test");
    room.setMode("kecil"); // 3x3 boxes, 4x4 dots
    seat(room);
    // Every edge drawn except v(2,3), which closes only box (2,2).
    room.hEdges.fill(1);
    room.vEdges.fill(1);
    room.vEdges[edgeIndex(4, "v", 2, 3)] = 0;
    room.boxes.fill(1);
    room.boxes[8] = 0;
    room.scores = { a: 8, b: 0 };
    room.turnId = "a";
    const res = room.drawEdge("a", "v", 2, 3);
    assert.equal(res.ok, true);
    assert.equal(res.gained, 1);
    assert.equal(res.finished, true);
    assert.equal(room.phase, "finished");
    assert.equal(room.draw, false);
    assert.equal(room.winner.id, "a");
    assert.equal(room.winner.score, 9);
    assert.equal(room.winner.reason, "boxes");
  });

  it("declares a draw when top scores tie on a full board", () => {
    const room = new BdRoom("test");
    room.setMode("sedang"); // 4x4 boxes, 5x5 dots (16 boxes, tie possible)
    seat(room);
    // Every edge drawn except v(3,4), which closes only box (3,3).
    room.hEdges.fill(1);
    room.vEdges.fill(1);
    room.vEdges[edgeIndex(5, "v", 3, 4)] = 0;
    room.boxes.fill(1);
    room.boxes[15] = 0;
    room.scores = { a: 7, b: 8 };
    room.turnId = "a";
    const res = room.drawEdge("a", "v", 3, 4);
    assert.equal(res.ok, true);
    assert.equal(res.finished, true);
    assert.equal(room.phase, "finished");
    assert.equal(room.draw, true);
    assert.equal(room.winner, null);
    assert.deepEqual(room.scores, { a: 8, b: 8 });
  });

  it("Trio mode needs 3 humans; Pesta accepts 3-4 and seats up to 4", () => {
    const room = new BdRoom("test");
    assert.equal(room.setMode("trio").ok, true);
    assert.equal(room.startGame(users2).ok, false, "trio needs 3 players");
    assert.equal(room.startGame([users2[0], { id: BD_BOT_ID, name: "Bot", isBot: true }]).ok, false);
    const start3 = room.startGame(users3);
    assert.equal(start3.ok, true);
    assert.deepEqual(room.seats, ["a", "b", "c"]);
    assert.equal(room.size, 7, "6x6 boxes = 7x7 dots");
    assert.equal(room.boxes.length, 36);
    room.toLobby();
    room.setBot("hard");
    assert.equal(room.setMode("pesta").ok, true);
    assert.equal(room.bot, null, "leaving 2-player modes drops the bot");
    assert.equal(room.startGame(users3).ok, true, "pesta accepts 3 players");
    room.toLobby();
    assert.equal(room.startGame(users4).ok, true, "pesta accepts 4 players");
    assert.deepEqual(room.seats, ["a", "b", "c", "d"]);
    assert.equal(room.boxes.length, 64);
  });

  it("cycles turns through 3 players when nobody scores", () => {
    const room = new BdRoom("test");
    room.setMode("trio");
    seat(room, users3);
    assert.equal(room.drawEdge("a", "h", 0, 0).ok, true);
    assert.equal(room.turnId, "b");
    assert.equal(room.drawEdge("b", "h", 0, 1).ok, true);
    assert.equal(room.turnId, "c");
    assert.equal(room.drawEdge("c", "h", 0, 2).ok, true);
    assert.equal(room.turnId, "a");
  });

  it("bot fills the second seat only when solo in a 2-player mode", () => {
    const room = new BdRoom("test");
    assert.equal(room.setBot("medium").ok, true);
    const solo = [{ id: "a", name: "A", isBot: false }, { id: BD_BOT_ID, name: "Bot Sedang", isBot: true }];
    assert.equal(room.startGame(solo).ok, true);
    assert.deepEqual(room.seats, ["a", BD_BOT_ID]);
    room.toLobby();
    assert.equal(room.startGame(users2).ok, true, "humans replace the bot when two are present");
    assert.deepEqual(room.seats, ["a", "b"]);
  });

  it("forfeit in 2-player gives the win; in 4-player ranks the remaining players", () => {
    const two = new BdRoom("test2");
    seat(two);
    assert.equal(two.forfeit("a").ok, true);
    assert.equal(two.phase, "finished");
    assert.equal(two.winner.id, "b");
    assert.equal(two.winner.reason, "forfeit");

    const four = new BdRoom("test4");
    four.setMode("pesta");
    seat(four, users4);
    four.scores = { a: 1, b: 3, c: 2, d: 4 };
    assert.equal(four.forfeit("d").ok, true);
    assert.equal(four.winner.id, "b", "highest remaining score wins");
    assert.equal(four.winner.reason, "forfeit");
  });

  it("bot chooses a legal edge on every difficulty and captures free boxes", () => {
    const room = new BdRoom("test");
    seat(room, [users2[0], { id: BD_BOT_ID, name: "Bot", isBot: true }]);
    setAlmostClosed(room);
    room.turnId = BD_BOT_ID;
    const state = {
      size: room.size,
      seats: room.seats,
      hEdges: [...room.hEdges],
      vEdges: [...room.vEdges],
      boxes: [...room.boxes],
      scores: { ...room.scores },
    };
    for (const difficulty of ["easy", "medium", "hard"]) {
      const action = chooseBotAction(difficulty, state, BD_BOT_ID, () => 0.5);
      assert.equal(action.type, "edge");
      assert.ok(["h", "v"].includes(action.orient));
    }
    const hard = chooseBotAction("hard", state, BD_BOT_ID, () => 0.5);
    assert.deepEqual([hard.orient, hard.r, hard.c], ["v", 0, 1], "hard bot takes the free box");
    const medium = chooseBotAction("medium", state, BD_BOT_ID, () => 0.5);
    assert.deepEqual([medium.orient, medium.r, medium.c], ["v", 0, 1], "medium bot takes the free box");
  });

  it("adjacentBoxes lists only real neighbouring boxes", () => {
    const room = new BdRoom("test");
    assert.deepEqual(adjacentBoxes(room, "h", 0, 0), [[0, 0]]);
    assert.deepEqual(adjacentBoxes(room, "h", 2, 1), [[1, 1], [2, 1]]);
    assert.deepEqual(adjacentBoxes(room, "v", 0, 0), [[0, 0]]);
    assert.deepEqual(adjacentBoxes(room, "v", 1, 4), [[1, 3]]);
  });
});

describe("BdStore", () => {
  it("creates and retrieves rooms", () => {
    const store = new BdStore({ max: 10 });
    const room1 = store.get("room1");
    assert.ok(room1 instanceof BdRoom);
    const room2 = store.get("room2");
    assert.notEqual(room1, room2);
  });

  it("peeks without creating", () => {
    const store = new BdStore({ max: 10 });
    const room = store.get("room1");
    assert.equal(store.peek("room1"), room);
    assert.equal(store.peek("room2"), null);
  });
});

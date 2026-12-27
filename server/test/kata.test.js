import test from "node:test";
import assert from "node:assert/strict";
import {
  KataRoom,
  KataStore,
  KATA_WRONG_LIMIT,
  kataConfigFromEnv,
  normalizeGuess,
} from "../src/game/kata.js";
import { DEFAULT_WORDS, loadWordPack, parseWordPack } from "../src/game/kata-words.js";

const p1 = { id: "u1", name: "Ana" };
const p2 = { id: "u2", name: "Budi" };
const p3 = { id: "u3", name: "Cici" };

const WORDS = [
  { word: "KUCING", category: "Hewan", clue: "Peliharaan yang mengeong" },
  { word: "APEL", category: "Buah", clue: "Buah berwarna merah atau hijau" },
];

function roomWith(options = {}) {
  return new KataRoom("kata-unit", {
    words: WORDS,
    rounds: 2,
    roundMs: 1000,
    revealMs: 200,
    random: () => 0.5,
    ...options,
  });
}

test("kata word pack has at least 40 unique A-Z words with category and clue", () => {
  assert.ok(DEFAULT_WORDS.length >= 40);
  const words = DEFAULT_WORDS.map((w) => w.word);
  assert.equal(new Set(words).size, words.length);
  for (const entry of DEFAULT_WORDS) {
    assert.match(entry.word, /^[A-Z]{2,}$/);
    assert.ok(entry.category && entry.clue, entry.word);
    assert.ok(!entry.clue.toUpperCase().includes(entry.word), `clue leaks ${entry.word}`);
  }
  assert.deepEqual(parseWordPack(JSON.stringify([
    { word: "kucing", category: "Hewan", clue: "x" },
    { word: "KUCING", category: "Hewan", clue: "dup" },
    { word: "BAD WORD", category: "x", clue: "y" },
    "apel",
  ])), [
    { word: "KUCING", category: "Hewan", clue: "x" },
    { word: "APEL", category: "Umum", clue: "Tebak kata rahasia." },
  ]);
  assert.equal(parseWordPack("not json").length, 0);
  assert.ok(loadWordPack("").length >= 40);
  assert.equal(loadWordPack(JSON.stringify([{ word: "apel", category: "Buah", clue: "x" }]))[0].word, "APEL");
});

test("kata config clamps env values and loads override words", () => {
  const cfg = kataConfigFromEnv({
    KATA_ROUND_MS: "500",
    KATA_REVEAL_MS: "0",
    KATA_ROUNDS: "99",
    KATA_WORDS_JSON: JSON.stringify([{ word: "apel", category: "Buah", clue: "x" }]),
  });
  assert.equal(cfg.roundMs, 500);
  assert.equal(cfg.revealMs, 0);
  assert.equal(cfg.rounds, 20);
  assert.deepEqual(cfg.words.map((w) => w.word), ["APEL"]);

  const fallback = kataConfigFromEnv({ KATA_ROUND_MS: "abc", KATA_REVEAL_MS: "-1", KATA_ROUNDS: "0" });
  assert.equal(fallback.roundMs, 60_000);
  assert.equal(fallback.revealMs, 0);
  assert.equal(fallback.rounds, 1);
});

test("kata round hides the answer and shows only category, clue, and first-letter pattern", () => {
  const room = roomWith();
  assert.equal(room.startGame([], 0).ok, false);
  assert.equal(room.startGame([p1, p2], 0).ok, true);
  const answer = room.answer;
  const snap = room.snapshot(100);
  assert.equal(snap.game, "kata");
  assert.equal(snap.phase, "playing");
  assert.equal(snap.stage, "guess");
  assert.equal(snap.round, 1);
  assert.equal(snap.totalRounds, 2);
  assert.equal(snap.roundMs, 1000);
  assert.equal(snap.revealMs, 200);
  assert.equal(snap.remainingMs, 900);
  assert.equal(snap.answer, null);
  assert.equal(snap.pattern.split(" ").length, answer.length);
  assert.equal(snap.pattern[0], answer[0]);
  assert.ok(snap.pattern.split(" ").slice(1).every((ch) => ch === "_"));
  assert.equal(snap.category, room.category);
  assert.equal(snap.clue, room.clue);
  assert.equal(JSON.stringify(snap).includes(answer), false, "guess snapshot must not leak answer");
  assert.equal(JSON.stringify(snap).includes(room.clue) && room.clue.includes(answer), false);
});

test("kata wrong guesses limit per player and a correct guess reveals +10", () => {
  const room = roomWith();
  room.startGame([p1, p2], 0);
  const answer = room.answer;
  const wrongWord = answer === "KUCING" ? "ANJING" : "KUCING";

  assert.equal(room.guess("u1", "", 10).ok, false);
  assert.equal(room.guess("u1", "123", 10).ok, false);
  assert.equal(room.guess("u3", answer, 10).ok, false, "non-player cannot guess");
  assert.equal(normalizeGuess(" kucing "), "KUCING");

  for (let i = 1; i <= KATA_WRONG_LIMIT; i++) {
    const res = room.guess("u1", wrongWord.toLowerCase(), 20 + i);
    assert.equal(res.ok, true);
    assert.equal(res.correct, false);
    assert.equal(res.wrong, i);
    assert.equal(res.remaining, KATA_WRONG_LIMIT - i);
  }
  const p1Snap = room.snapshot(30).players.find((p) => p.id === "u1");
  assert.equal(p1Snap.wrong, 3);
  assert.equal(p1Snap.attemptsLeft, 0);
  assert.equal(room.guess("u1", answer, 40).ok, false, "no fourth attempt for u1");
  assert.equal(room.phase, "playing");
  assert.equal(room.stage, "guess");

  // The other player is not locked out and can still win the round.
  const p2Before = room.snapshot(50).players.find((p) => p.id === "u2");
  assert.equal(p2Before.wrong, 0);
  const correct = room.guess("u2", ` ${answer.toLowerCase()} `, 60);
  assert.equal(correct.ok, true);
  assert.equal(correct.correct, true);
  assert.equal(correct.gained, 10);
  const snap = room.snapshot(100);
  assert.equal(snap.stage, "reveal");
  assert.equal(snap.answer, answer);
  assert.equal(snap.roundWinner.id, "u2");
  assert.equal(snap.remainingMs, 160);
  assert.equal(snap.players.find((p) => p.id === "u2").score, 10);
  assert.equal(snap.players.find((p) => p.id === "u1").score, 0);
  assert.equal(snap.standings[0].id, "u2");

  // Guesses are rejected during reveal.
  assert.equal(room.guess("u1", answer, 120).ok, false);

  // Reveal timer moves to round 2 with cleared per-round wrong counts and hidden answer.
  assert.equal(room.advance(259), false);
  assert.equal(room.advance(260), true);
  const round2 = room.snapshot(260);
  assert.equal(round2.stage, "guess");
  assert.equal(round2.round, 2);
  assert.equal(round2.answer, null);
  assert.equal(round2.players.every((p) => p.wrong === 0), true);
  assert.equal(round2.players.find((p) => p.id === "u2").score, 10);
  assert.equal(JSON.stringify(round2).includes(room.answer), false);
});

test("kata timeout reveals with no points, advances rounds, and finishes with ties", () => {
  const room = roomWith({ revealMs: 200 });
  room.startGame([p1, p2], 0);

  // At deadline the guess round times out and reveals the answer without scoring.
  assert.equal(room.advance(999), false);
  assert.equal(room.advance(1000), true);
  let snap = room.snapshot(1000);
  assert.equal(snap.stage, "reveal");
  assert.equal(snap.answer, room.answer);
  assert.equal(snap.roundWinner, null);
  assert.equal(snap.players.every((p) => p.score === 0), true);

  // Guesses during the reveal are refused and never score.
  const late = room.guess("u1", room.answer, 1000);
  assert.equal(late.ok, false);
  assert.equal(room.snapshot(1000).stage, "reveal");
  assert.equal(room.snapshot(1000).players.every((p) => p.score === 0), true);

  assert.equal(room.advance(1200), true);
  snap = room.snapshot(1200);
  assert.equal(snap.stage, "guess");
  assert.equal(snap.round, 2);

  assert.equal(room.advance(2200), true);
  assert.equal(room.snapshot(2200).stage, "reveal");
  assert.equal(room.advance(2400), true);
  snap = room.snapshot(2400);
  assert.equal(snap.phase, "finished");
  assert.equal(snap.stage, null);
  assert.equal(snap.answer, null);
  assert.equal(snap.remainingMs, 0);
  assert.equal(snap.winner.tied, true);
  assert.equal(snap.winners.length, 2);
  assert.equal(snap.winner.score, 0);
  assert.equal(snap.durationMs, 2400);
  assert.equal(room.advance(3000), false);
  assert.equal(room.guess("u1", "APEL", 3000).ok, false);
});

test("kata winner/tie standings, again reset, and mid-game join score 0", () => {
  const room = roomWith({ rounds: 1, revealMs: 100 });
  room.startGame([p1], 0);
  assert.equal(room.answer, "KUCING");
  assert.equal(room.guess("u1", "KUCING", 10).correct, true);
  assert.equal(room.advance(110), true);
  let snap = room.snapshot(110);
  assert.equal(snap.phase, "finished");
  assert.equal(snap.winner.id, "u1");
  assert.equal(snap.winner.tied, false);
  assert.equal(snap.winner.score, 10);
  assert.equal(snap.durationMs, 110);

  // New players cannot enter frozen finished standings.
  assert.equal(room.addPlayer(p2), null);
  assert.equal(room.snapshot(110).players.length, 1);

  // Again resets scores and lets the joined players play.
  const again = room.again([p1, p2, p3], 500);
  assert.equal(again.ok, true);
  snap = room.snapshot(500);
  assert.equal(snap.phase, "playing");
  assert.equal(snap.round, 1);
  assert.equal(snap.players.length, 3);
  assert.equal(snap.players.every((p) => p.score === 0), true);
  assert.equal(snap.stage, "guess");

  // Mid-round joiner starts at 0 and can win.
  const fourth = { id: "u4", name: "Dewi" };
  const added = room.addPlayer(fourth);
  assert.equal(added.score, 0);
  assert.equal(room.snapshot(500).players.find((p) => p.id === "u4").score, 0);
  assert.equal(room.guess("u4", room.answer, 600).correct, true);
  assert.equal(room.snapshot(600).players.find((p) => p.id === "u4").score, 10);
});

test("kata late guess at deadline advances state and rejects", () => {
  const room = roomWith({ rounds: 1 });
  room.startGame([p1], 0);
  const answer = room.answer;
  const res = room.guess("u1", answer, 1000);
  assert.equal(res.ok, false);
  assert.equal(res.expired, true);
  const snap = room.snapshot(1000);
  assert.equal(snap.stage, "reveal");
  assert.equal(snap.answer, answer);
  assert.equal(snap.players[0].score, 0);
});

test("kata store uses options and evicts least recently used room", () => {
  const store = new KataStore({ max: 2, words: WORDS, rounds: 1, roundMs: 500, revealMs: 100 });
  const a = store.get("a");
  const b = store.get("b");
  assert.equal(a.roundMs, 500);
  assert.equal(a.rounds, 1);
  a.touchedAt = 1;
  b.touchedAt = 2;
  store.get("c");
  assert.equal(store.peek("a"), null);
  assert.ok(store.peek("b"));
  assert.ok(store.peek("c"));
});

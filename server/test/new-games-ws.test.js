import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { C4_BOT_ID } from "../src/game/connect4.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, timeout = 10000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error("Timed out waiting for condition");
    await sleep(20);
  }
}

async function freePort() {
  const server = http.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
}

async function startServer(extraEnv) {
  const port = await freePort();
  const child = spawn(process.execPath, ["server/src/index.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(port),
      SET_DB: ":memory:",
      DISCORD_CLIENT_ID: "",
      DISCORD_CLIENT_SECRET: "",
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverOutput = "";
  child.stdout.on("data", (chunk) => { serverOutput += chunk; });
  child.stderr.on("data", (chunk) => { serverOutput += chunk; });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Server startup timeout\n${serverOutput}`)), 5000);
      child.stdout.on("data", () => {
        if (!serverOutput.includes("set-activity server on")) return;
        clearTimeout(timer);
        resolve();
      });
      child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`Server exited ${code}\n${serverOutput}`)); });
    });
  } catch (err) {
    child.kill();
    throw err;
  }
  const sockets = [];
  const clients = [];
  async function join(room, game, id, name) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(ws);
    const client = { ws, id, name, messages: [] };
    ws.on("message", (raw) => { client.messages.push(JSON.parse(String(raw))); });
    await once(ws, "open");
    ws.send(JSON.stringify({ type: "hello", room, game, user: { id, name } }));
    await waitFor(() => client.messages.some((m) => m.game === game));
    client.send = (msg) => ws.send(JSON.stringify(msg));
    clients.push(client);
    return client;
  }
  async function stop() {
    for (const ws of sockets) ws.close();
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit").catch(() => {});
  }
  return { port, join, stop, output: () => serverOutput };
}

const latest = (client, game) => client.messages.findLast((m) => m.game === game);
const errors = (client, type) => client.messages.filter((m) => m.type === type);

test("connect4 WS: host manages bot, plays a full automated game, rematch, lobby, and human forfeit", async () => {
  const server = await startServer({ C4_BOT_DELAY_MS: "2" });
  try {
    const room = `test-c4-${Date.now()}`;
    const host = await server.join(room, "connect4", "host", "Host");
    const guest = await server.join(room, "connect4", "guest", "Tamu");
    const c4 = (client) => latest(client, "connect4");

    assert.equal(c4(host).phase, "lobby");
    assert.equal(c4(host).hostId, "host");
    assert.equal(c4(host).connected.some((p) => p.isBot), false);

    guest.send({ type: "c4_add_bot", difficulty: "hard" });
    await waitFor(() => errors(guest, "c4_error").some((m) => /host/i.test(m.message)));
    assert.equal(c4(host).connected.some((p) => p.isBot), false, "non-host cannot add a bot");

    host.send({ type: "c4_add_bot", difficulty: "galaxy" });
    await waitFor(() => errors(host, "c4_error").some((m) => /kesulitan/i.test(m.message)));
    await sleep(320);
    host.send({ type: "c4_add_bot", difficulty: "hard" });
    await waitFor(() => c4(host).bot?.difficulty === "hard" && c4(host).connected.some((p) => p.isBot && p.difficulty === "hard"));
    assert.equal(c4(host).bot.name, "Bot Sulit");

    await sleep(320);
    host.send({ type: "c4_add_bot", difficulty: "easy" });
    await waitFor(() => c4(host).bot?.difficulty === "easy");
    assert.equal(c4(host).connected.filter((p) => p.isBot).length, 1, "swapping difficulty keeps one bot");
    await sleep(320);
    host.send({ type: "c4_add_bot", difficulty: "hard" });
    await waitFor(() => c4(host).bot?.difficulty === "hard");

    host.send({ type: "c4_start" });
    await waitFor(() => c4(host).phase === "playing");
    let snap = c4(host);
    assert.deepEqual(snap.seats, ["host", C4_BOT_ID]);
    assert.equal(snap.turnId, "host");
    assert.equal(snap.players.length, 2);
    assert.deepEqual(snap.players.map((p) => p.disc), [1, 2]);
    assert.equal(snap.players[1].isBot, true);
    assert.equal(snap.players[1].difficulty, "hard");

    // Spectator cannot move; host cannot change bot mid-game.
    guest.send({ type: "c4_drop", column: 0 });
    await waitFor(() => errors(guest, "c4_error").some((m) => /giliran/i.test(m.message)));
    host.send({ type: "c4_add_bot", difficulty: "easy" });
    await waitFor(() => errors(host, "c4_error").some((m) => /lobby/i.test(m.message)));

    // Host plays the leftmost open column until someone wins; the hard bot answers automatically.
    let lastMoves = -1;
    let guard = 0;
    while (c4(host).phase === "playing") {
      if (++guard > 40) throw new Error(`connect4 game did not progress\n${server.output()}`);
      await waitFor(() => {
        const s = c4(host);
        return s.phase === "finished" || (s.turnId === "host" && s.moves > lastMoves);
      });
      snap = c4(host);
      if (snap.phase === "finished") break;
      lastMoves = snap.moves;
      const col = [0, 1, 2, 3, 4, 5, 6].find((c) => snap.board[c] === 0);
      await sleep(160); // c4_drop cooldown
      host.send({ type: "c4_drop", column: col });
    }

    const finished = c4(host);
    assert.equal(finished.phase, "finished");
    assert.equal(finished.turnId, null);
    assert.equal(finished.players.length, 2);
    assert.equal(finished.players.find((p) => p.id === C4_BOT_ID).difficulty, "hard");
    assert.ok(finished.winner || finished.draw, "game ends with a winner or a draw");
    assert.equal(finished.winners.length, finished.draw ? 0 : 1);
    assert.ok(finished.durationMs != null);
    if (finished.winner?.reason === "win") {
      assert.equal(finished.winner.line.length, 4);
      assert.ok(finished.winningLine.length >= 4);
    }
    assert.equal(c4(guest).phase, "finished", "spectator sees the same result");

    guest.send({ type: "c4_again" });
    await waitFor(() => errors(guest, "c4_error").some((m) => /host/i.test(m.message)));

    host.send({ type: "c4_again" });
    await waitFor(() => c4(host).phase === "playing" && c4(host).moves === 0);
    snap = c4(host);
    assert.deepEqual(snap.seats, ["host", C4_BOT_ID]);
    assert.equal(snap.players.find((p) => p.id === C4_BOT_ID).difficulty, "hard");
    assert.equal(snap.board.every((cell) => cell === 0), true);

    // Host can abandon the rematch back to the lobby; bot config survives.
    host.send({ type: "c4_lobby" });
    await waitFor(() => c4(host).phase === "lobby");
    assert.equal(c4(host).players.length, 0);
    assert.equal(c4(host).connected.some((p) => p.isBot), true);
    assert.equal(c4(guest).phase, "lobby");

    // Removing the bot lets the two humans play; guest disconnecting forfeits.
    host.send({ type: "c4_remove_bot" });
    await waitFor(() => !c4(host).connected.some((p) => p.isBot));
    host.send({ type: "c4_start" });
    await waitFor(() => c4(host).phase === "playing" && c4(host).seats.length === 2);
    assert.deepEqual(c4(host).seats, ["host", "guest"]);
    guest.ws.close();
    await waitFor(() => c4(host).phase === "finished" && c4(host).winner?.reason === "forfeit");
    assert.equal(c4(host).winner.id, "host");
    assert.equal(c4(host).winner.name, "Host");
    assert.ok(c4(host).durationMs != null);

    // A client cannot claim the reserved bot id.
    const imposter = await server.join(`${room}-reserved`, "connect4", C4_BOT_ID, "Penyusup");
    const reserved = c4(imposter);
    assert.notEqual(reserved.hostId, C4_BOT_ID);
    assert.equal(reserved.connected.some((p) => p.id === C4_BOT_ID), false);
  } finally {
    await server.stop();
  }
});

test("kata WS: two players guess, wrong limit, reveal, timeout, finish, again, and mid-game join", async () => {
  const word = JSON.stringify([{ word: "APEL", category: "Buah", clue: "Buah bulat berwarna merah atau hijau" }]);
  const server = await startServer({
    KATA_ROUND_MS: "1000",
    KATA_REVEAL_MS: "60",
    KATA_ROUNDS: "2",
    KATA_WORDS_JSON: word,
  });
  try {
    const room = `test-kata-${Date.now()}`;
    const host = await server.join(room, "kata", "host", "Host");
    const guest = await server.join(room, "kata", "guest", "Tamu");
    const outsider = await server.join(`${room}-other`, "kata", "outsider", "Asing");
    const kata = (client) => latest(client, "kata");

    assert.equal(kata(host).phase, "lobby");
    assert.equal(kata(host).hostId, "host");

    guest.send({ type: "kata_start" });
    await waitFor(() => errors(guest, "kata_error").some((m) => /host/i.test(m.message)));

    host.send({ type: "kata_start" });
    await waitFor(() => kata(host).phase === "playing");
    let snap = kata(host);
    assert.equal(snap.round, 1);
    assert.equal(snap.totalRounds, 2);
    assert.equal(snap.stage, "guess");
    assert.equal(snap.category, "Buah");
    assert.match(snap.clue, /Buah bulat/);
    assert.equal(snap.pattern, "A _ _ _");
    assert.equal(snap.answer, null);
    assert.equal(kata(guest).pattern, "A _ _ _");
    assert.equal(
      guest.messages.filter((m) => m.game === "kata").some((m) => JSON.stringify(m).includes("APEL")),
      false,
      "secret answer must not leak while guessing",
    );

    guest.send({ type: "kata_guess", guess: "SALAH" });
    await waitFor(() => {
      const s = kata(guest);
      const me = s.players.find((p) => p.id === "guest");
      return me.wrong === 1 && me.attemptsLeft === 2;
    });
    snap = kata(guest);
    assert.equal(snap.stage, "guess");
    assert.equal(snap.answer, null);
    assert.equal(snap.roundWinner, null);
    assert.equal(snap.players.find((p) => p.id === "guest").score, 0);
    assert.equal(JSON.stringify(snap).includes("APEL"), false);
    assert.match(String(snap.notice || ""), /salah/i);

    await sleep(160); // kata_guess cooldown
    guest.send({ type: "kata_guess", guess: " apel " });
    await waitFor(() => {
      const s = kata(guest);
      return s.stage === "reveal" && s.roundWinner?.id === "guest";
    });
    snap = kata(host);
    assert.equal(snap.answer, "APEL");
    assert.equal(snap.roundWinner.id, "guest");
    assert.equal(snap.players.find((p) => p.id === "guest").score, 10);
    assert.equal(snap.players.find((p) => p.id === "host").score, 0);
    assert.equal(snap.standings[0].id, "guest");

    // Reveal timer starts round 2 with scores kept and per-round wrong counts reset.
    await waitFor(() => kata(host).round === 2 && kata(host).stage === "guess");
    snap = kata(host);
    assert.equal(snap.answer, null);
    assert.equal(snap.players.find((p) => p.id === "guest").wrong, 0);
    assert.equal(snap.players.find((p) => p.id === "guest").score, 10);
    assert.equal(
      host.messages.filter((m) => m.game === "kata" && m.round === 2).some((m) => JSON.stringify(m).includes("APEL")),
      false,
      "round 2 must hide the answer while guessing",
    );

    // A player joining mid-game starts at 0 and sees the hidden round.
    const late = await server.join(room, "kata", "late", "Telat");
    await waitFor(() => kata(late).phase === "playing");
    snap = kata(late);
    assert.equal(snap.round, 2);
    assert.equal(snap.answer, null);
    assert.equal(snap.players.find((p) => p.id === "late").score, 0);
    assert.equal(JSON.stringify(snap).includes("APEL"), false);
    await waitFor(() => kata(host).connected.some((p) => p.id === "late"));

    // Round 2 times out: reveal with the answer and no points, then finish.
    await waitFor(() => host.messages.some((m) => m.game === "kata" && m.phase === "playing" && m.stage === "reveal"
      && m.round === 2 && m.answer === "APEL" && m.roundWinner === null), 4000);
    await waitFor(() => kata(host).phase === "finished", 4000);
    snap = kata(host);
    assert.equal(snap.stage, null);
    assert.equal(snap.answer, null);
    assert.equal(snap.remainingMs, 0);
    assert.equal(snap.winners.length, 1);
    assert.equal(snap.winner.id, "guest");
    assert.equal(snap.winner.tied, false);
    assert.equal(snap.winner.score, 10);
    assert.equal(snap.standings.find((p) => p.id === "late").score, 0);
    assert.ok(snap.durationMs != null);
    assert.match(String(snap.notice || ""), /menang|selesai/i);

    guest.send({ type: "kata_again" });
    await waitFor(() => errors(guest, "kata_error").some((m) => /host/i.test(m.message)));

    host.send({ type: "kata_again" });
    await waitFor(() => kata(host).phase === "playing" && kata(host).round === 1 && kata(host).stage === "guess");
    snap = kata(late);
    assert.equal(snap.players.length, 3);
    assert.equal(snap.players.every((p) => p.score === 0), true);
    assert.equal(snap.answer, null);

    // Room isolation: another kata room stays in its own lobby, unaware of this game.
    assert.equal(kata(outsider).phase, "lobby");
    assert.equal(kata(outsider).round, 0);
    assert.deepEqual(kata(outsider).players.map((p) => p.id), ["outsider"]);
  } finally {
    await server.stop();
  }
});

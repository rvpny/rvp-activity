import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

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

async function startServer() {
  const port = await freePort();
  const child = spawn(process.execPath, ["server/src/index.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(port),
      SET_DB: ":memory:",
      DISCORD_CLIENT_ID: "",
      DISCORD_CLIENT_SECRET: "",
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
        if (!serverOutput.includes("rvp-activity server on")) return;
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
  async function join(room, game, id, name) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(ws);
    const client = { ws, id, messages: [] };
    ws.on("message", (raw) => { client.messages.push(JSON.parse(String(raw))); });
    await once(ws, "open");
    ws.send(JSON.stringify({ type: "hello", room, game, user: { id, name } }));
    await waitFor(() => client.messages.some((m) => m.game === game));
    client.send = (msg) => ws.send(JSON.stringify(msg));
    return client;
  }
  async function stop() {
    for (const ws of sockets) ws.close();
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit").catch(() => {});
  }
  return { join, stop, output: () => serverOutput };
}

const latest = (client, game) => client.messages.findLast((m) => m.game === game);
const errors = (client, type) => client.messages.filter((m) => m.type === type);

test("reversi WS: start, turn checks, replay to a finish, rematch, and lobby", async () => {
  const server = await startServer();
  try {
    const room = `test-rv-${Date.now()}`;
    const host = await server.join(room, "reversi", "host", "Host");
    const guest = await server.join(room, "reversi", "guest", "Tamu");
    const rv = (client) => latest(client, "reversi");

    assert.equal(rv(host).phase, "lobby");
    assert.equal(rv(host).hostId, "host");

    guest.send({ type: "rv_start" });
    await waitFor(() => errors(guest, "rv_error").some((m) => /host/i.test(m.message)));

    host.send({ type: "rv_start" });
    await waitFor(() => rv(host).phase === "playing");
    let snap = rv(host);
    assert.deepEqual(snap.seats, ["host", "guest"]);
    assert.equal(snap.turnId, "host");
    assert.equal(snap.board.length, 64);
    assert.equal(snap.board.filter((value) => value !== 0).length, 4);
    assert.deepEqual([...snap.legalMoves].sort((a, b) => a - b), [19, 26, 37, 44]);

    guest.send({ type: "rv_place", cell: 19 });
    await waitFor(() => errors(guest, "rv_error").some((m) => /giliran/i.test(m.message)));
    host.send({ type: "rv_place", cell: 27 });
    await waitFor(() => errors(host, "rv_error").some((m) => /tidak sah/i.test(m.message)));

    await sleep(120);
    host.send({ type: "rv_place", cell: 19 });
    await waitFor(() => rv(host).turnId === "guest");
    snap = rv(host);
    assert.equal(snap.board[19], 1);
    assert.equal(snap.board[27], 1, "trapped disc flipped to player 1");
    assert.equal(snap.lastMove.cell, 19);
    assert.equal(rv(guest).turnId, "guest");

    let guard = 0;
    while (rv(host).phase === "playing") {
      if (++guard > 70) throw new Error(`reversi game did not progress\n${server.output()}`);
      snap = rv(host);
      const mover = snap.turnId;
      const cell = snap.legalMoves[0];
      assert.ok(Number.isInteger(cell), `legal move available for ${mover}`);
      await sleep(120);
      (mover === "host" ? host : guest).send({ type: "rv_place", cell });
      await waitFor(() => {
        const s = rv(host);
        return s.phase === "finished" || s.lastMove?.cell === cell;
      });
    }

    const finished = rv(host);
    assert.equal(finished.phase, "finished");
    assert.equal(finished.turnId, null);
    assert.equal(finished.legalMoves.length, 0);
    assert.ok(finished.winner);
    assert.ok(finished.winners.length >= 1);
    assert.ok(finished.durationMs != null);
    assert.equal(rv(guest).phase, "finished", "both players see the same result");

    guest.send({ type: "rv_lobby" });
    await waitFor(() => errors(guest, "rv_error").some((m) => /host/i.test(m.message)));

    host.send({ type: "rv_again" });
    await waitFor(() => rv(host).phase === "playing" && rv(host).lastMove === null);
    snap = rv(guest);
    assert.equal(snap.turnId, "host");
    assert.equal(snap.board.filter((value) => value !== 0).length, 4);

    host.send({ type: "rv_lobby" });
    await waitFor(() => rv(host).phase === "lobby");
    assert.deepEqual(rv(host).players, []);
    assert.equal(rv(guest).phase, "lobby");
  } finally {
    await server.stop();
  }
});

test("wordchain WS: start, turn checks, chaining rules, forfeit, and rematch", async () => {
  const server = await startServer();
  try {
    const room = `test-wc-${Date.now()}`;
    const host = await server.join(room, "wordchain", "host", "Host");
    const guest = await server.join(room, "wordchain", "guest", "Tamu");
    const wc = (client) => latest(client, "wordchain");

    assert.equal(wc(host).phase, "lobby");
    assert.equal(wc(host).hostId, "host");

    guest.send({ type: "wc_start" });
    await waitFor(() => errors(guest, "wc_error").some((m) => /host/i.test(m.message)));

    host.send({ type: "wc_start" });
    await waitFor(() => wc(host).phase === "playing");
    let snap = wc(host);
    assert.deepEqual(snap.order, ["host", "guest"]);
    assert.equal(snap.turnId, "host");
    assert.deepEqual(snap.words, []);
    assert.equal(snap.wordsPerPlayer, 5);

    guest.send({ type: "wc_word", word: "APEL" });
    await waitFor(() => errors(guest, "wc_error").some((m) => /giliran/i.test(m.message)));

    host.send({ type: "wc_word", word: "API24" });
    await waitFor(() => errors(host, "wc_error").some((m) => /huruf/i.test(m.message)));

    await sleep(200);
    host.send({ type: "wc_word", word: "  apel " });
    await waitFor(() => wc(host).words.length === 1);
    snap = wc(guest);
    assert.deepEqual(snap.words, ["APEL"]);
    assert.equal(snap.lastLetter, "L");
    assert.equal(snap.turnId, "guest");
    assert.equal(snap.players.find((p) => p.id === "host").score, 1);

    guest.send({ type: "wc_word", word: "BUKU" });
    await waitFor(() => errors(guest, "wc_error").some((m) => /huruf L/i.test(m.message)));

    await sleep(160);
    guest.send({ type: "wc_word", word: "LADA" });
    await waitFor(() => wc(host).words.length === 2);
    snap = wc(host);
    assert.deepEqual(snap.words, ["APEL", "LADA"]);
    assert.equal(snap.turnId, "host");

    await sleep(160);
    host.send({ type: "wc_word", word: "APEL" });
    await waitFor(() => errors(host, "wc_error").some((m) => /sudah dipakai/i.test(m.message)));

    guest.ws.close();
    await waitFor(() => wc(host).phase === "finished");
    snap = wc(host);
    assert.equal(snap.turnId, null);
    assert.equal(snap.winner.id, "host");
    assert.equal(snap.winner.reason, "forfeit");
    assert.equal(snap.winner.score, 1);
    assert.ok(snap.durationMs != null);

    host.send({ type: "wc_again" });
    await waitFor(() => errors(host, "wc_error").some((m) => /2 pemain/i.test(m.message)),
      "a rematch needs two connected players");
    assert.equal(wc(host).phase, "finished");
  } finally {
    await server.stop();
  }
});

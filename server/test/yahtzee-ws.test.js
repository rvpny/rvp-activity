import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function waitFor(check, timeout = 8000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) throw new Error("Timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 20));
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

test("yahtzee WS supports 3 players, rejects out-of-turn, and stays isolated from SET", async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ["server/src/index.js"], {
    cwd: repoRoot,
    env: { ...process.env, PORT: String(port), SET_DB: ":memory:", DISCORD_CLIENT_ID: "", DISCORD_CLIENT_SECRET: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverOutput = "";
  child.stdout.on("data", (chunk) => { serverOutput += chunk; });
  child.stderr.on("data", (chunk) => { serverOutput += chunk; });

  const sockets = [];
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

    const room = `test-yz-${Date.now()}`;
    async function join(id, name, game) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      sockets.push(ws);
      const client = { ws, messages: [], id, name };
      ws.on("message", (raw) => { client.messages.push(JSON.parse(String(raw))); });
      await once(ws, "open");
      ws.send(JSON.stringify({ type: "hello", room, game, user: { id, name } }));
      if (game === "yahtzee") {
        await waitFor(() => client.messages.some((m) => m.type === "yahtzee" || (m.game === "yahtzee" && m.phase === "lobby")));
      } else {
        await waitFor(() => client.messages.some((m) => m.type === "state" && m.phase === "lobby"));
      }
      client.send = (msg) => ws.send(JSON.stringify(msg));
      return client;
    }
    const latestYz = (client) => client.messages.findLast((m) => m.game === "yahtzee");

    const setClient = await join("setter", "Setter", "set");
    const host = await join("host", "Host", "yahtzee");
    const b = await join("b", "Budi", "yahtzee");
    const c = await join("c", "Cici", "yahtzee");
    const players = [host, b, c];

    const lobby = latestYz(host);
    assert.equal(lobby.phase, "lobby");
    assert.equal(lobby.hostId, "host");
    assert.equal(lobby.players.length, 3);

    // Non-host cannot start. SET client must not receive Yahtzee broadcasts.
    b.send({ type: "yz_start" });
    await waitFor(() => b.messages.some((m) => m.type === "yz_error" && /host/i.test(m.message)));

    host.send({ type: "yz_start" });
    await waitFor(() => latestYz(c)?.phase === "playing");
    const started = latestYz(host);
    assert.deepEqual(started.order, ["host", "b", "c"], "host starts first, then alphabetical");

    // Out-of-turn roll rejected.
    b.send({ type: "yz_roll" });
    await waitFor(() => b.messages.some((m) => m.type === "yz_error" && /giliran/i.test(m.message)));

    async function playTurn(actor, category) {
      const before = latestYz(host);
      actor.send({ type: "yz_roll" });
      await waitFor(() => latestYz(actor).version > before.version);
      const rolled = latestYz(actor);
      assert.equal(rolled.dice.length, 5);
      assert.ok(rolled.dice.every((d) => d >= 1 && d <= 6));
      assert.equal(rolled.rollsLeft, 2);
      actor.send({ type: "yz_hold", index: 0 });
      await waitFor(() => latestYz(actor).held[0] === true);
      await new Promise((resolve) => setTimeout(resolve, 160)); // roll cooldown
      actor.send({ type: "yz_roll" });
      await waitFor(() => latestYz(actor).rollsLeft === 1);
      assert.equal(latestYz(actor).dice[0], rolled.dice[0], "held die stays");
      const beforeScore = latestYz(host).version;
      actor.send({ type: "yz_score", category });
      await waitFor(() => latestYz(host).version > beforeScore && latestYz(host).turnId !== actor.id);
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    await playTurn(host, "chance");
    assert.equal(latestYz(host).turnId, "b");
    await playTurn(b, "ones");
    assert.equal(latestYz(host).turnId, "c");
    await playTurn(c, "twos");

    const afterCycle = latestYz(host);
    assert.equal(afterCycle.turnId, "host");
    assert.equal(afterCycle.rollsLeft, 3);
    assert.deepEqual(afterCycle.dice, [0, 0, 0, 0, 0]);
    assert.equal(afterCycle.players.find((p) => p.id === "host").scores.chance != null, true);
    assert.equal(afterCycle.players.find((p) => p.id === "b").scores.ones != null, true);
    assert.equal(afterCycle.players.find((p) => p.id === "c").scores.twos != null, true);

    // Same room id on SET stays separate.
    const setMessages = setClient.messages.filter((m) => m.game === "yahtzee");
    assert.equal(setMessages.length, 0);
  } finally {
    for (const ws of sockets) ws.close();
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit").catch(() => {});
  }
});

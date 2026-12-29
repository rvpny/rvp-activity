import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { BOT_ID, CATEGORIES } from "../src/game/yahtzee.js";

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

test("yahtzee WS host manages a bot and plays a full automated round against it", async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ["server/src/index.js"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(port),
      SET_DB: ":memory:",
      DISCORD_CLIENT_ID: "",
      DISCORD_CLIENT_SECRET: "",
      YZ_BOT_DELAY_MS: "2",
    },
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
        if (!serverOutput.includes("rvp-activity server on")) return;
        clearTimeout(timer);
        resolve();
      });
      child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`Server exited ${code}\n${serverOutput}`)); });
    });

    const room = `test-yz-bot-${Date.now()}`;
    async function join(id, name) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      sockets.push(ws);
      const client = { ws, messages: [], id, name };
      ws.on("message", (raw) => { client.messages.push(JSON.parse(String(raw))); });
      await once(ws, "open");
      ws.send(JSON.stringify({ type: "hello", room, game: "yahtzee", user: { id, name } }));
      await waitFor(() => client.messages.some((m) => m.game === "yahtzee" && m.phase === "lobby"));
      client.send = (msg) => ws.send(JSON.stringify(msg));
      return client;
    }
    const latestYz = (client) => client.messages.findLast((m) => m.game === "yahtzee");
    const botOf = (client) => (latestYz(client).players || []).find((p) => p.id === BOT_ID);

    const host = await join("host", "Host");
    const guest = await join("guest", "Tamu");
    assert.equal(latestYz(host).hostId, "host");
    assert.equal(latestYz(host).players.some((p) => p.isBot), false);

    // Non-host cannot manage the bot.
    guest.send({ type: "yz_add_bot", difficulty: "hard" });
    await waitFor(() => guest.messages.some((m) => m.type === "yz_error" && /host/i.test(m.message)));

    // Invalid difficulty is rejected.
    host.send({ type: "yz_add_bot", difficulty: "galaxy" });
    await waitFor(() => host.messages.some((m) => m.type === "yz_error" && /kesulitan/i.test(m.message)));
    await sleep(320);

    host.send({ type: "yz_add_bot", difficulty: "hard" });
    await waitFor(() => botOf(host)?.difficulty === "hard" && botOf(host)?.isBot === true);
    assert.equal(botOf(host).name, "Bot Sulit");
    assert.deepEqual(latestYz(host).connected.filter((p) => p.isBot).map((p) => p.difficulty), ["hard"]);

    // Host can swap difficulty without duplicating the bot, then remove and re-add.
    await sleep(320);
    host.send({ type: "yz_add_bot", difficulty: "easy" });
    await waitFor(() => botOf(host)?.difficulty === "easy");
    assert.equal(latestYz(host).players.filter((p) => p.id === BOT_ID).length, 1);
    await sleep(320);
    host.send({ type: "yz_remove_bot" });
    await waitFor(() => !botOf(host));
    await sleep(320);
    host.send({ type: "yz_add_bot", difficulty: "hard" });
    await waitFor(() => botOf(host)?.difficulty === "hard");

    // Guest leaves; only host + bot should play.
    guest.ws.close();
    await waitFor(() => latestYz(host).connected.filter((p) => !p.isBot).length === 1);

    host.send({ type: "yz_start" });
    await waitFor(() => latestYz(host).phase === "playing");
    assert.deepEqual(latestYz(host).order, ["host", BOT_ID]);
    assert.equal(latestYz(host).turnId, "host");

    const hostOpen = () => CATEGORIES.filter((cat) => {
      const me = latestYz(host).players.find((p) => p.id === "host");
      return me.scores[cat] == null;
    });

    let scored = 0;
    let guard = 0;
    while (latestYz(host).phase === "playing") {
      if (++guard > 40) throw new Error("host/bot game did not progress");
      await waitFor(() => {
        const s = latestYz(host);
        return s.phase === "finished" || (s.phase === "playing" && s.turnId === "host" && s.rollsLeft === 3);
      });
      if (latestYz(host).phase === "finished") break;

      host.send({ type: "yz_roll" });
      await waitFor(() => {
        const s = latestYz(host);
        return s.phase === "playing" && s.turnId === "host" && s.rollsLeft === 2;
      });
      const category = hostOpen()[0];
      assert.ok(category, "host should have an open category");
      host.send({ type: "yz_score", category });
      await waitFor(() => {
        const s = latestYz(host);
        const me = s.players.find((p) => p.id === "host");
        return s.phase === "finished" || me.scores[category] != null;
      });
      scored += 1;
      assert.equal(latestYz(host).players.find((p) => p.id === "host").filled, scored);
      await sleep(260); // score cooldown before next host turn
    }

    const finished = latestYz(host);
    assert.equal(finished.phase, "finished");
    assert.equal(finished.turnId, null);
    assert.equal(finished.players.length, 2);
    const bot = finished.players.find((p) => p.id === BOT_ID);
    assert.equal(bot.isBot, true);
    assert.equal(bot.difficulty, "hard");
    assert.equal(bot.filled, 13);
    assert.ok(bot.total > 0, `bot total should be > 0, got ${bot.total}`);
    assert.equal(finished.players.find((p) => p.id === "host").filled, 13);
    assert.ok(finished.winner && finished.winners.length >= 1);
    assert.ok(finished.durationMs != null);

    // Again keeps the bot and resets scores.
    host.send({ type: "yz_again" });
    await waitFor(() => latestYz(host).phase === "playing");
    const rematch = latestYz(host);
    assert.deepEqual(rematch.order, ["host", BOT_ID]);
    assert.equal(rematch.players.every((p) => p.filled === 0), true);
    const rematchBot = rematch.players.find((p) => p.id === BOT_ID);
    assert.equal(rematchBot.isBot, true);
    assert.equal(rematchBot.difficulty, "hard");
  } finally {
    for (const ws of sockets) ws.close();
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit").catch(() => {});
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { hasSet } from "../src/game/deck.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function waitFor(check, timeout = 5000) {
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

test("only host can start the next round after a win", async () => {
  const port = await freePort();
  const child = spawn(process.execPath, ["server/src/index.js"], {
    cwd: repoRoot,
    env: { ...process.env, PORT: String(port), SET_TARGET: "1", SET_DB: ":memory:", DISCORD_CLIENT_ID: "", DISCORD_CLIENT_SECRET: "" },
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

    const room = `test-restart-${Date.now()}`;
    async function join(id, name) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      sockets.push(ws);
      const client = { ws, messages: [] };
      ws.on("message", (raw) => { client.messages.push(JSON.parse(String(raw))); });
      await once(ws, "open");
      client.send = (msg) => ws.send(JSON.stringify(msg));
      client.send({ type: "hello", room, user: { id, name } });
      await waitFor(() => client.messages.some((m) => m.type === "state" && m.connected?.some((p) => p.id === id)));
      return client;
    }

    const host = await join("host", "Host");
    const guest = await join("guest", "Guest");
    await waitFor(() => host.messages.some((m) => m.hostId === "host" && m.connected?.length === 2));

    host.send({ type: "start", multiplayer: true, mode: "easy" });
    await waitFor(() => host.messages.some((m) => m.phase === "playing"));
    const playing = host.messages.filter((m) => m.phase === "playing").at(-1);
    const set = hasSet(playing.board);
    assert.ok(set, "board must contain a SET");
    host.send({ type: "claim", version: playing.version, ids: set.map((c) => c.id) });
    await waitFor(() => host.messages.some((m) => m.winner && m.winner.id === "host"));

    const guestStart = guest.messages.length;
    guest.send({ type: "again", mode: "easy" });
    await waitFor(() => guest.messages.slice(guestStart).some((m) =>
      m.type === "error" && m.message === "Only host can restart."));

    const hostStart = host.messages.length;
    host.send({ type: "again", mode: "easy" });
    await waitFor(() => host.messages.slice(hostStart).some((m) =>
      m.type === "state" && m.phase === "playing" && m.winner === null));
  } finally {
    for (const ws of sockets) ws.close();
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit").catch(() => {});
  }
});

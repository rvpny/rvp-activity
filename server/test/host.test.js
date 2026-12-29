import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function waitFor(check, timeout = 15000) {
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

function latestHost(client) {
  for (let i = client.messages.length - 1; i >= 0; i--) {
    if (client.messages[i].hostId) return client.messages[i].hostId;
  }
  return null;
}

test("only host can start/reshuffle; host transfers on disconnect", async () => {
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
        if (!serverOutput.includes("rvp-activity server on")) return;
        clearTimeout(timer);
        resolve();
      });
      child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`Server exited ${code}\n${serverOutput}`)); });
    });

    const room = `test-host-${Date.now()}`;
    async function join(id, name) {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      sockets.push(ws);
      const client = { ws, messages: [], id, name };
      ws.on("message", (raw) => { client.messages.push(JSON.parse(String(raw))); });
      await once(ws, "open");
      ws.send(JSON.stringify({ type: "hello", room, user: { id, name } }));
      await waitFor(() => client.messages.some((m) => m.type === "state" && m.connected?.some((p) => p.id === id)));
      client.send = (msg) => ws.send(JSON.stringify(msg));
      return client;
    }

    async function expectMessage(client, msg, match) {
      const start = client.messages.length;
      client.send(msg);
      await waitFor(() => client.messages.slice(start).some(match));
      return client.messages.slice(start);
    }

    const host = await join("host", "Host");
    const guest = await join("guest", "Guest");
    await waitFor(() => latestHost(guest) === "host");
    assert.equal(latestHost(host), "host");

    await expectMessage(guest, { type: "start", multiplayer: true, mode: "easy" }, (m) =>
      m.type === "error" && m.message === "Only host can start.");

    await expectMessage(host, { type: "start", multiplayer: true, mode: "easy" }, (m) =>
      m.type === "state" && m.phase === "playing");
    await expectMessage(guest, { type: "reshuffle" }, (m) =>
      m.type === "error" && m.message === "Only host can reshuffle.");
    await expectMessage(host, { type: "reshuffle" }, (m) =>
      m.type === "state" && m.notice === "Host reshuffled the board.");

    host.ws.close();
    await once(host.ws, "close");
    await waitFor(() => latestHost(guest) === "guest");
    await expectMessage(guest, { type: "reshuffle" }, (m) =>
      m.type === "state" && m.notice === "Guest reshuffled the board.");
  } finally {
    for (const ws of sockets) ws.close();
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit").catch(() => {});
  }
});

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

test("quick reactions broadcast to room, reject unknown emoji, and rate limit", async () => {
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

    const room = `test-react-${Date.now()}`;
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

    const host = await join("host", "Host");
    const guest = await join("guest", "Guest");

    // Reactions are ignored outside an active (unfinished) round.
    host.send({ type: "react", emoji: "🔥" });
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(guest.messages.filter((m) => m.type === "reaction").length, 0);

    host.send({ type: "start", mode: "medium", multiplayer: true });
    await waitFor(() => guest.messages.some((m) => m.type === "state" && m.phase === "playing"));

    host.send({ type: "react", emoji: "🔥" });
    await waitFor(() => guest.messages.some((m) => m.type === "reaction" && m.emoji === "🔥" && m.user.id === "host"));
    assert.equal(host.messages.filter((m) => m.type === "reaction").length, 1);

    // Unknown emoji is ignored and does not broadcast.
    const beforeInvalid = guest.messages.filter((m) => m.type === "reaction").length;
    host.send({ type: "react", emoji: "💩" });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(guest.messages.filter((m) => m.type === "reaction").length, beforeInvalid);

    // Immediate second valid emoji is dropped by the per-socket rate limit.
    host.send({ type: "react", emoji: "👏" });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(guest.messages.filter((m) => m.type === "reaction").length, beforeInvalid);

    // After the cooldown another reaction goes through.
    await new Promise((resolve) => setTimeout(resolve, 250));
    host.send({ type: "react", emoji: "🧠" });
    await waitFor(() => guest.messages.some((m) => m.type === "reaction" && m.emoji === "🧠"));
  } finally {
    for (const ws of sockets) ws.close();
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit").catch(() => {});
  }
});

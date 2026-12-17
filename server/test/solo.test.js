import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { Room, RoomStore } from "../src/game/room.js";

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

// A Discord-less user id contains a hyphen ("local-ab12cd"), which the old
// /-solo-[^-]+$/ regex could not match.
test("solo flag survives a hyphenated room key and persistence", () => {
  const soloIds = new Set(["local-solo-local-ab12cd"]);
  const store = new RoomStore({ isSolo: (id) => soloIds.has(id) });
  const room = store.get("local-solo-local-ab12cd");
  assert.equal(room.solo, true);
  assert.equal(room.snapshot().solo, true);
  room.start("easy");
  const state = room.persistable();
  assert.equal(state.solo, true);

  const restored = new Room("local-solo-local-ab12cd");
  assert.equal(restored.solo, false);
  assert.equal(restored.restore(state), true);
  assert.equal(restored.solo, true);
  assert.equal(restored.snapshot().solo, true);
  // A shared room whose key merely contains "-solo-" is not a solo room.
  assert.equal(new Room("dev-solo-room").snapshot().solo, false);
});

test("solo start reports solo, leave returns to lobby, restart resets stale solo round", async () => {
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

    const room = `test-solo-${Date.now()}`;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(ws);
    const messages = [];
    ws.on("message", (raw) => messages.push(JSON.parse(String(raw))));
    await once(ws, "open");
    const send = (msg) => ws.send(JSON.stringify(msg));
    send({ type: "hello", room, user: { id: "local-ab12cd", name: "Solo" } });
    await waitFor(() => messages.some((m) => m.type === "state"));

    const seen = (match) => waitFor(() => messages.some(match));
    send({ type: "start", multiplayer: false, mode: "easy" });
    await seen((m) => m.type === "state" && m.phase === "playing" && m.solo === true);

    send({ type: "leave" });
    await seen((m) => m.type === "state" && m.phase === "lobby" && m.solo === false);

    // Drop the socket mid-solo, reconnect, and start solo again: the leftover
    // playing solo room must not block the fresh start.
    ws.close();
    await once(ws, "close");
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(ws2);
    const messages2 = [];
    ws2.on("message", (raw) => messages2.push(JSON.parse(String(raw))));
    await once(ws2, "open");
    const send2 = (msg) => ws2.send(JSON.stringify(msg));
    send2({ type: "hello", room, user: { id: "local-ab12cd", name: "Solo" } });
    await waitFor(() => messages2.some((m) => m.type === "state" && m.phase === "lobby"));
    send2({ type: "start", multiplayer: false, mode: "easy" });
    await waitFor(() => messages2.some((m) => m.type === "state" && m.phase === "playing" && m.solo === true));
    const playing = messages2.filter((m) => m.type === "state" && m.phase === "playing" && m.solo === true);
    assert.equal(playing.at(-1).players[0].points, 0);
  } finally {
    for (const ws of sockets) ws.close();
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit").catch(() => {});
  }
});

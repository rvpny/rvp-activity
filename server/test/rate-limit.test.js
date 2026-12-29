import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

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

test("ws claim is rate-limited per socket", async () => {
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

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(ws);
    const messages = [];
    ws.on("message", (raw) => messages.push(JSON.parse(String(raw))));
    await once(ws, "open");
    ws.send(JSON.stringify({ type: "hello", room: `test-rate-${Date.now()}`, user: { id: "u1", name: "U1" } }));
    await waitFor(() => messages.some((m) => m.type === "state"));
    ws.send(JSON.stringify({ type: "start", multiplayer: true, mode: "easy" }));
    await waitFor(() => messages.some((m) => m.type === "state" && m.phase === "playing"));

    const start = messages.length;
    ws.send(JSON.stringify({ type: "claim", version: 999, ids: [1, 2, 3] }));
    ws.send(JSON.stringify({ type: "claim", version: 999, ids: [1, 2, 3] }));
    await waitFor(() => messages.slice(start).some((m) => m.type === "error" && m.message === "Too fast. Try again."));
    const replies = messages.slice(start);
    assert.ok(replies.some((m) => m.type === "claim_bad"));
    assert.ok(replies.some((m) => m.type === "error" && m.message === "Too fast. Try again."));
  } finally {
    for (const ws of sockets) ws.close();
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, "exit").catch(() => {});
  }
});

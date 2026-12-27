import test from "node:test";
import assert from "node:assert/strict";
import { __resetAudioForTest, setMuted } from "../src/sfx.js";
import { __resetBgmForTest, initBgm, startBgm, stopBgm, unlockBgm } from "../src/bgm.js";

function makeFakeAudioContext(created) {
  return class FakeAudioContext {
    constructor() {
      created.count += 1;
      this._t0 = Date.now();
      this.currentTime = 0;
      this.destination = {};
      this.state = "suspended";
      this.sampleRate = 44100;
      this.oscCount = 0;
      this.noiseCount = 0;
      created.last = this;
      Object.defineProperty(this, "currentTime", { get: () => (Date.now() - this._t0) / 1000 });
    }
    resume() { this.state = "running"; return Promise.resolve(); }
    createOscillator() {
      const ctx = this;
      return {
        type: "sine",
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        disconnect() {},
        start() { ctx.oscCount += 1; },
        stop() {},
        onended: null,
      };
    }
    createGain() {
      return {
        gain: { value: 0.0001, setValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} },
        connect() {},
        disconnect() {},
      };
    }
    createBuffer(channels, length, sampleRate) {
      return { length, sampleRate, getChannelData: () => new Float32Array(length) };
    }
    createBufferSource() {
      const ctx = this;
      return { buffer: null, connect() {}, disconnect() {}, start() { ctx.noiseCount += 1; }, stop() {}, onended: null };
    }
    createBiquadFilter() {
      return { type: "", frequency: { setValueAtTime() {} }, Q: { setValueAtTime() {} }, connect() {}, disconnect() {} };
    }
  };
}

test("bgm no-ops without browser audio", () => {
  const originalWindow = globalThis.window;
  try {
    __resetBgmForTest();
    globalThis.window = undefined;
    assert.doesNotThrow(() => initBgm());
    assert.doesNotThrow(() => startBgm());
    assert.doesNotThrow(() => unlockBgm());
    assert.doesNotThrow(() => stopBgm());
  } finally {
    globalThis.window = originalWindow;
  }
});

test("bgm waits for unlock, respects mute, and stops cleanly", async () => {
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const created = { count: 0, last: null };
  let listeners = 0;
  try {
    __resetAudioForTest();
    __resetBgmForTest();
    setMuted(false);
    globalThis.window = {
      AudioContext: makeFakeAudioContext(created),
      addEventListener() { listeners += 1; },
    };

    initBgm();
    assert.equal(listeners, 2, "pointerdown + keydown listeners registered");

    startBgm();
    assert.equal(created.count, 0, "bgm does not create audio before a user gesture");

    unlockBgm();
    assert.equal(created.count, 1, "bgm creates the shared audio context on unlock");
    assert.ok(created.last.oscCount >= 5, `schedules the first bar steps (${created.last.oscCount})`);

    const scheduled = created.last.oscCount;
    await new Promise((resolve) => setTimeout(resolve, 260));
    assert.ok(created.last.oscCount > scheduled, "scheduler keeps scheduling while playing");

    stopBgm();
    const stoppedAt = created.last.oscCount;
    await new Promise((resolve) => setTimeout(resolve, 260));
    assert.equal(created.last.oscCount, stoppedAt, "no notes scheduled after stop");

    setMuted(true);
    startBgm();
    assert.equal(created.last.oscCount, stoppedAt, "muted bgm stays silent");
  } finally {
    __resetBgmForTest();
    __resetAudioForTest();
    setMuted(false);
    globalThis.window = originalWindow;
    if (originalLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalLocalStorage;
  }
});

test("bgm stays off when the page loads muted, then starts after unmute", () => {
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const created = { count: 0, last: null };
  try {
    __resetBgmForTest();
    __resetAudioForTest();
    setMuted(true);
    globalThis.window = { AudioContext: makeFakeAudioContext(created), addEventListener() {} };
    initBgm();
    unlockBgm();
    assert.equal(created.count, 0, "muted load does not create audio");
    setMuted(false);
    startBgm();
    assert.equal(created.count, 1);
    assert.ok(created.last.oscCount > 0);
  } finally {
    __resetBgmForTest();
    __resetAudioForTest();
    setMuted(false);
    globalThis.window = originalWindow;
    if (originalLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalLocalStorage;
  }
});

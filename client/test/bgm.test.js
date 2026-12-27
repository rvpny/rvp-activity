import test from "node:test";
import assert from "node:assert/strict";
import { __resetAudioForTest, setMuted } from "../src/sfx.js";
import {
  BGM_TRACKS, DEFAULT_BGM_VOLUME, __resetBgmForTest, getBgmTrack, getBgmVolume,
  initBgm, nextBgmTrack, nextPlaylistStep, setBgmVolume, startBgm, stopBgm, unlockBgm,
} from "../src/bgm.js";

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
      this.gains = [];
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
      const gain = {
        value: 0.0001,
        lastSet: null,
        targets: [],
        setValueAtTime(v) { this.lastSet = v; },
        exponentialRampToValueAtTime(v) { this.lastSet = v; },
        cancelScheduledValues() {},
        setTargetAtTime(v) { this.targets.push(v); this.lastSet = v; },
      };
      this.gains.push({ gain });
      return { gain, connect() {}, disconnect() {} };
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

test("bgm playlist plays each track once then switches to the next", () => {
  assert.equal(nextBgmTrack("santai"), "ceria");
  assert.equal(nextBgmTrack("ceria"), "santai");
  assert.equal(nextBgmTrack("unknown"), "santai", "unknown track falls back to first track");

  // Every track is an 8-bar loop of 16 steps: 127 -> next bar step, last step -> next track step 0.
  for (const id of ["santai", "ceria"]) {
    const mid = nextPlaylistStep(id, 126);
    assert.deepEqual(mid, { trackId: id, step: 127 });
    const wrapped = nextPlaylistStep(id, 127);
    assert.deepEqual(wrapped, { trackId: nextBgmTrack(id), step: 0 });
  }
  assert.equal(nextPlaylistStep("santai", 127).trackId, "ceria");
  assert.equal(nextPlaylistStep("ceria", 127).trackId, "santai");

  // Walking a whole santai loop lands on ceria without skipping any step.
  let cursor = { trackId: "santai", step: 0 };
  let steps = 0;
  do {
    cursor = nextPlaylistStep(cursor.trackId, cursor.step);
    steps += 1;
  } while (cursor.trackId === "santai");
  assert.equal(steps, 8 * 16, "santai plays its full 8-bar loop before switching");
  assert.deepEqual(cursor, { trackId: "ceria", step: 0 });
});

test("bgm volume control persists and updates the live master gain", async () => {
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const created = { count: 0, last: null };
  try {
    __resetAudioForTest();
    __resetBgmForTest();
    setMuted(false);
    globalThis.window = { AudioContext: makeFakeAudioContext(created), addEventListener() {} };

    assert.deepEqual(BGM_TRACKS.map((t) => t.id), ["santai", "ceria"]);
    assert.equal(getBgmTrack(), "santai", "playlist starts on the first track");
    assert.equal(getBgmVolume(), DEFAULT_BGM_VOLUME);
    assert.equal(DEFAULT_BGM_VOLUME, 70);

    initBgm();
    unlockBgm();
    const ctx = created.last;
    const masterGain = ctx.gains[0].gain;
    assert.ok(Math.abs(masterGain.lastSet - 0.8 * 0.7) < 1e-9, "default volume maps to 70% of max gain");

    assert.equal(setBgmVolume(25), 25);
    assert.equal(store.get("rvp-bgm-volume"), "25");
    assert.deepEqual(masterGain.targets, [0.2]);
    assert.equal(setBgmVolume(250), 100);
    assert.equal(setBgmVolume(-10), 0);
    assert.ok(Math.abs(masterGain.targets.at(-1) - 0.0001) < 1e-9, "zero volume clamps to a silent gain");
    assert.equal(setBgmVolume("abc"), DEFAULT_BGM_VOLUME, "invalid volume falls back to default");
    assert.equal(setBgmVolume(60), 60);
    assert.equal(store.get("rvp-bgm-volume"), "60");

    const before = ctx.oscCount;
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.ok(ctx.oscCount > before, "scheduler keeps running");

    __resetBgmForTest();
    assert.equal(getBgmTrack(), "santai", "playlist restarts on the first track");
    assert.equal(getBgmVolume(), 60, "volume reloads from storage");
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

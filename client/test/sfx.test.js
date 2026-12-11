import test from "node:test";
import assert from "node:assert/strict";
import { __resetAudioForTest, isMuted, playSfx, setMuted, toggleMuted } from "../src/sfx.js";

test("playSfx no-ops without browser audio", () => {
  const originalWindow = globalThis.window;
  try {
    globalThis.window = {};
    assert.doesNotThrow(() => playSfx("click"));
  } finally {
    globalThis.window = originalWindow;
  }
});

test("playSfx schedules all six minimal sounds", () => {
  const originalWindow = globalThis.window;
  let created = null;

  class FakeAudioContext {
    constructor() {
      created = this;
      this.currentTime = 0;
      this.destination = {};
      this.state = "suspended";
      this.oscillators = [];
      this.resumed = false;
    }

    resume() {
      this.resumed = true;
      return Promise.resolve();
    }

    createOscillator() {
      const oscillator = {
        type: "sine",
        frequency: { setValueAtTime() {} },
        connect(target) { return target; },
        disconnect() {},
        start() {},
        stop() {},
        onended: null,
      };
      this.oscillators.push(oscillator);
      return oscillator;
    }

    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect(target) { return target; },
        disconnect() {},
      };
    }
  }

  try {
    globalThis.window = { AudioContext: FakeAudioContext };
    for (const name of ["click", "pick", "correct", "wrong", "win", "lose"]) {
      const before = created ? created.oscillators.length : 0;
      playSfx(name);
      assert.ok(created.oscillators.length > before, `${name} schedules audio`);
    }
    assert.equal(created.resumed, true);
  } finally {
    globalThis.window = originalWindow;
  }
});

test("mute suppresses audio and toggles", () => {
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  let created = null;
  class FakeAudioContext {
    constructor() { created = this; this.currentTime = 0; this.destination = {}; this.state = "running"; this.oscillators = []; }
    resume() { return Promise.resolve(); }
    createOscillator() { const o = { type: "sine", frequency: { setValueAtTime() {} }, connect() {}, disconnect() {}, start() {}, stop() {}, onended: null }; this.oscillators.push(o); return o; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
  }
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) };
  try {
    __resetAudioForTest();
    globalThis.window = { AudioContext: FakeAudioContext };
    setMuted(false);
    assert.equal(isMuted(), false);
    assert.equal(toggleMuted(), true);
    assert.equal(isMuted(), true);
    playSfx("click");
    assert.equal(created, null); // no audio context created while muted
    setMuted(false);
    playSfx("click");
    assert.ok(created.oscillators.length > 0);
  } finally {
    __resetAudioForTest();
    globalThis.window = originalWindow;
    if (originalLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalLocalStorage;
  }
});

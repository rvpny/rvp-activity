import test from "node:test";
import assert from "node:assert/strict";
import { playSfx } from "../src/sfx.js";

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

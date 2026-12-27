import { getAudioContext, isMuted } from "./sfx.js";

// Chill-fun looping BGM, synthesized with Web Audio (no audio files).
export const BGM_BPM = 86;
const STEP_SECONDS = 60 / BGM_BPM / 4; // one sixteenth note
const BAR_STEPS = 16;
const LOOKAHEAD = 0.28;
const MASTER_GAIN = 0.55;

// 8-bar loop: Cmaj7 | Am7 | Fmaj7 | G7 | Cmaj7 | Em7 | Fmaj7 | G7
const BARS = [
  { bass: 130.81, tones: [261.63, 329.63, 392.0, 493.88] },
  { bass: 110.0, tones: [220.0, 261.63, 329.63, 392.0] },
  { bass: 87.31, tones: [174.61, 220.0, 261.63, 329.63] },
  { bass: 98.0, tones: [196.0, 246.94, 293.66, 349.23] },
  { bass: 130.81, tones: [261.63, 329.63, 392.0, 493.88] },
  { bass: 82.41, tones: [164.81, 196.0, 246.94, 293.66] },
  { bass: 87.31, tones: [174.61, 220.0, 261.63, 329.63] },
  { bass: 98.0, tones: [196.0, 246.94, 293.66, 349.23] },
];

const NOTE = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.0, C6: 1046.5 };
const MELODY = [
  [[0, "E5"], [2, "G5"], [4, "A5"], [6, "G5"], [8, "E5"], [10, "D5"], [12, "E5"]],
  [[0, "C5"], [2, "E5"], [4, "G5"], [6, "E5"], [8, "A5"], [10, "G5"], [12, "E5"]],
  [[0, "A5"], [2, "G5"], [4, "E5"], [6, "C5"], [8, "D5"], [10, "E5"], [12, "G5"], [14, "E5"]],
  [[0, "D5"], [2, "E5"], [4, "G5"], [6, "A5"], [8, "G5"], [10, "E5"], [12, "D5"]],
  [[0, "E5"], [2, "G5"], [4, "C6"], [6, "A5"], [8, "G5"], [10, "E5"], [12, "G5"]],
  [[0, "G5"], [2, "E5"], [4, "D5"], [6, "E5"], [8, "G5"], [10, "A5"], [12, "G5"], [14, "E5"]],
  [[0, "A5"], [2, "C6"], [4, "A5"], [6, "G5"], [8, "E5"], [10, "D5"], [12, "C5"], [14, "D5"]],
  [[0, "D5"], [2, "E5"], [4, "G5"], [6, "E5"], [8, "D5"], [10, "C5"], [12, "D5"]],
].map((notes) => new Map(notes.map(([s, name]) => [s, NOTE[name]])));

const BASS_STEPS = { 0: [1, 0.5], 6: [1, 0.28], 10: [1.5, 0.32] };
const KICK_STEPS = new Set([0, 8, 10]);
const CLAP_STEPS = new Set([4, 12]);
const HAT_STEPS = new Set([2, 6, 10, 14]);
const TOTAL_STEPS = BARS.length * BAR_STEPS;
const BAR_SECONDS = BAR_STEPS * STEP_SECONDS;

let ctx = null;
let master = null;
let timer = null;
let nextTime = 0;
let step = 0;
let running = false;
let unlocked = false;
let noiseCtx = null;
let noiseBuffer = null;

function mark(value) {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.bgm = value;
  }
}

function blip(dest, { type = "triangle", freq, toFreq = null, start, dur, peak, attack = 0.01 }) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (toFreq) osc.frequency.exponentialRampToValueAtTime(toFreq, start + dur);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(start);
  osc.stop(start + dur + 0.02);
  osc.onended = () => { osc.disconnect(); gain.disconnect(); };
}

function getNoise(context) {
  if (noiseBuffer && noiseCtx === context) return noiseBuffer;
  if (typeof context.createBuffer !== "function") return null;
  const rate = context.sampleRate || 44100;
  const buffer = context.createBuffer(1, Math.floor(rate * 0.25), rate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noiseCtx = context;
  noiseBuffer = buffer;
  return buffer;
}

function noiseHit(dest, { start, dur, peak, freq, type = "highpass" }) {
  const buffer = getNoise(ctx);
  if (!buffer || typeof ctx.createBufferSource !== "function" || typeof ctx.createBiquadFilter !== "function") return;
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  src.buffer = buffer;
  filter.type = type;
  filter.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(peak, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  src.start(start);
  src.stop(start + dur + 0.02);
  src.onended = () => { src.disconnect(); filter.disconnect(); gain.disconnect(); };
}

function playStep(index, t) {
  const barIndex = Math.floor(index / BAR_STEPS);
  const s = index % BAR_STEPS;
  const bar = BARS[barIndex];

  if (s === 0) {
    for (const freq of bar.tones) {
      blip(master, { type: "triangle", freq, start: t, dur: BAR_SECONDS + 0.25, peak: 0.018, attack: 0.3 });
    }
  }

  const bass = BASS_STEPS[s];
  if (bass) {
    blip(master, { type: "triangle", freq: bar.bass * bass[0], start: t, dur: bass[1], peak: 0.065, attack: 0.02 });
  }

  const melody = MELODY[barIndex].get(s);
  if (melody) {
    blip(master, { type: "triangle", freq: melody, start: t, dur: 0.38, peak: 0.05, attack: 0.008 });
  }

  if (KICK_STEPS.has(s)) {
    blip(master, { type: "sine", freq: 130, toFreq: 46, start: t, dur: 0.16, peak: 0.12, attack: 0.004 });
  }
  if (CLAP_STEPS.has(s)) {
    noiseHit(master, { start: t, dur: 0.09, peak: 0.032, freq: 1800, type: "bandpass" });
  }
  if (HAT_STEPS.has(s)) {
    noiseHit(master, { start: t, dur: 0.045, peak: 0.014, freq: 7000 });
  }
}

function schedule() {
  if (!running || !ctx || !master) return;
  if (isMuted()) { stopBgm(); return; }
  const now = ctx.currentTime;
  // Timers throttle in background tabs; jump forward instead of bursting old notes.
  if (nextTime < now - 0.5) nextTime = now + 0.06;
  while (nextTime < now + LOOKAHEAD) {
    try { playStep(step, nextTime); } catch { /* keep the beat alive */ }
    step = (step + 1) % TOTAL_STEPS;
    nextTime += STEP_SECONDS;
  }
}

export function startBgm() {
  if (running || !unlocked || isMuted()) return;
  try {
    const context = getAudioContext();
    if (!context) return;
    ctx = context;
    master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(MASTER_GAIN, ctx.currentTime + 0.6);
    master.connect(ctx.destination);
    step = 0;
    nextTime = ctx.currentTime + 0.08;
    running = true;
    schedule();
    timer = setInterval(schedule, 110);
    mark("on");
  } catch {
    running = false;
    if (timer) { clearInterval(timer); timer = null; }
    try { master?.disconnect(); } catch { /* ignore */ }
    master = null;
    ctx = null;
  }
}

export function stopBgm() {
  if (timer) { clearInterval(timer); timer = null; }
  if (!running) return;
  running = false;
  const m = master;
  const c = ctx;
  master = null;
  if (m && c) {
    try {
      const now = c.currentTime;
      if (typeof m.gain.cancelScheduledValues === "function") m.gain.cancelScheduledValues(now);
      m.gain.setValueAtTime(Math.max(0.0001, Number(m.gain.value) || 0.0001), now);
      m.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
      setTimeout(() => { try { m.disconnect(); } catch { /* ignore */ } }, 240);
    } catch {
      try { m.disconnect(); } catch { /* ignore */ }
    }
  }
  mark("off");
}

export function unlockBgm() {
  unlocked = true;
  startBgm();
}

export function initBgm() {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  window.addEventListener("pointerdown", unlockBgm, { passive: true });
  window.addEventListener("keydown", unlockBgm);
}

export function __resetBgmForTest() {
  stopBgm();
  unlocked = false;
  noiseCtx = null;
  noiseBuffer = null;
}

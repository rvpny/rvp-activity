import { getAudioContext, isMuted } from "./sfx.js";

// Chill-fun looping BGM playlist, synthesized with Web Audio (no audio files).
export const BGM_TRACKS = [
  { id: "santai", label: "Santai" },
  { id: "ceria", label: "Ceria" },
];
export const DEFAULT_BGM_VOLUME = 70;
// Both tracks share one tempo so transitions are seamless (opt B: sama rata, tanpa ramp).
export const BGM_BPM = 96;
const MAX_MASTER_GAIN = 1.2; // +50% loudness over the old 0.8 ceiling
const STORAGE_VOLUME = "rvp-bgm-volume";
const BAR_STEPS = 16;
const LOOKAHEAD = 0.28;

const NOTE = {
  C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, Bb3: 233.08,
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, Bb4: 466.16, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0, Bb5: 932.33, C6: 1046.5, D6: 1174.66,
};

const RAW_TRACKS = {
  // Original warm lo-fi loop: Cmaj7 | Am7 | Fmaj7 | G7 | Cmaj7 | Em7 | Fmaj7 | G7
  santai: {
    id: "santai",
    label: "Santai",
    bpm: BGM_BPM,
    bars: [
      { bass: 130.81, tones: [261.63, 329.63, 392.0, 493.88] },
      { bass: 110.0, tones: [220.0, 261.63, 329.63, 392.0] },
      { bass: 87.31, tones: [174.61, 220.0, 261.63, 329.63] },
      { bass: 98.0, tones: [196.0, 246.94, 293.66, 349.23] },
      { bass: 130.81, tones: [261.63, 329.63, 392.0, 493.88] },
      { bass: 82.41, tones: [164.81, 196.0, 246.94, 293.66] },
      { bass: 87.31, tones: [174.61, 220.0, 261.63, 329.63] },
      { bass: 98.0, tones: [196.0, 246.94, 293.66, 349.23] },
    ],
    melody: [
      [[0, "E5"], [2, "G5"], [4, "A5"], [6, "G5"], [8, "E5"], [10, "D5"], [12, "E5"]],
      [[0, "C5"], [2, "E5"], [4, "G5"], [6, "E5"], [8, "A5"], [10, "G5"], [12, "E5"]],
      [[0, "A5"], [2, "G5"], [4, "E5"], [6, "C5"], [8, "D5"], [10, "E5"], [12, "G5"], [14, "E5"]],
      [[0, "D5"], [2, "E5"], [4, "G5"], [6, "A5"], [8, "G5"], [10, "E5"], [12, "D5"]],
      [[0, "E5"], [2, "G5"], [4, "C6"], [6, "A5"], [8, "G5"], [10, "E5"], [12, "G5"]],
      [[0, "G5"], [2, "E5"], [4, "D5"], [6, "E5"], [8, "G5"], [10, "A5"], [12, "G5"], [14, "E5"]],
      [[0, "A5"], [2, "C6"], [4, "A5"], [6, "G5"], [8, "E5"], [10, "D5"], [12, "C5"], [14, "D5"]],
      [[0, "D5"], [2, "E5"], [4, "G5"], [6, "E5"], [8, "D5"], [10, "C5"], [12, "D5"]],
    ],
    bassSteps: { 0: [1, 0.5], 6: [1, 0.28], 10: [1.5, 0.32] },
    kick: [0, 8, 10],
    clap: [4, 12],
    hat: [2, 6, 10, 14],
    layers: { pad: 0.018, bass: 0.065, melody: 0.05, kick: 0.12, clap: 0.032, hat: 0.014, melodyDur: 0.38 },
  },
  // Original bouncy shop-loop: Fmaj7 | Dm7 | Gm7 | C7 | Fmaj7 | Dm7 | Bbmaj7 | C7
  ceria: {
    id: "ceria",
    label: "Ceria",
    bpm: BGM_BPM,
    bars: [
      { bass: 87.31, tones: [349.23, 440.0, 523.25, 659.25] },
      { bass: 146.83, tones: [293.66, 349.23, 440.0, 523.25] },
      { bass: 98.0, tones: [196.0, 233.08, 293.66, 349.23] },
      { bass: 130.81, tones: [261.63, 329.63, 392.0, 466.16] },
      { bass: 87.31, tones: [349.23, 440.0, 523.25, 659.25] },
      { bass: 146.83, tones: [293.66, 349.23, 440.0, 523.25] },
      { bass: 116.54, tones: [233.08, 293.66, 349.23, 440.0] },
      { bass: 130.81, tones: [261.63, 329.63, 392.0, 466.16] },
    ],
    melody: [
      [[0, "A5"], [2, "C6"], [4, "A5"], [6, "F5"], [8, "G5"], [10, "A5"], [12, "F5"]],
      [[0, "D5"], [2, "F5"], [4, "A5"], [6, "F5"], [8, "G5"], [10, "E5"], [12, "F5"]],
      [[0, "Bb5"], [2, "A5"], [4, "G5"], [6, "D5"], [8, "F5"], [10, "G5"], [12, "A5"]],
      [[0, "G5"], [2, "E5"], [4, "G5"], [6, "Bb5"], [8, "A5"], [10, "G5"], [12, "E5"]],
      [[0, "A5"], [2, "C6"], [4, "D6"], [6, "C6"], [8, "A5"], [10, "G5"], [12, "F5"]],
      [[0, "F5"], [2, "A5"], [4, "D6"], [6, "A5"], [8, "G5"], [10, "F5"], [12, "D5"]],
      [[0, "Bb5"], [2, "A5"], [4, "G5"], [6, "F5"], [8, "D5"], [10, "F5"], [12, "G5"]],
      [[0, "E5"], [2, "G5"], [4, "A5"], [6, "G5"], [8, "E5"], [10, "D5"], [12, "E5"], [14, "G5"]],
    ],
    bassSteps: { 0: [1, 0.32], 4: [1.5, 0.2], 8: [1, 0.32], 12: [1.5, 0.2], 14: [1, 0.16] },
    kick: [0, 8, 10],
    clap: [4, 12],
    hat: [2, 4, 6, 10, 12, 14],
    layers: { pad: 0.014, bass: 0.06, melody: 0.06, kick: 0.11, clap: 0.028, hat: 0.011, melodyDur: 0.26 },
  },
  // Original tense in-game drive: Am | Am | F | G | Am | F | Dm | Em
  fokus: {
    id: "fokus",
    label: "Fokus",
    bpm: BGM_BPM,
    bars: [
      { bass: 110.0, tones: [220.0, 261.63, 329.63, 440.0] },
      { bass: 110.0, tones: [220.0, 261.63, 329.63, 440.0] },
      { bass: 87.31, tones: [174.61, 220.0, 261.63, 349.23] },
      { bass: 98.0, tones: [196.0, 246.94, 293.66, 392.0] },
      { bass: 110.0, tones: [220.0, 261.63, 329.63, 440.0] },
      { bass: 87.31, tones: [174.61, 220.0, 261.63, 349.23] },
      { bass: 73.42, tones: [146.83, 174.61, 220.0, 293.66] },
      { bass: 82.41, tones: [164.81, 196.0, 246.94, 329.63] },
    ],
    melody: [
      [[0, "E5"], [2, "A5"], [4, "G5"], [6, "E5"], [8, "C5"], [10, "E5"], [12, "D5"], [14, "E5"]],
      [[0, "A5"], [2, "C6"], [4, "A5"], [6, "E5"], [8, "A5"], [10, "G5"], [12, "E5"]],
      [[0, "F5"], [2, "A5"], [4, "G5"], [6, "F5"], [8, "C5"], [10, "F5"], [12, "E5"]],
      [[0, "D5"], [2, "G5"], [4, "F5"], [6, "D5"], [8, "B4"], [10, "D5"], [12, "G5"]],
      [[0, "E5"], [2, "A5"], [4, "C6"], [6, "A5"], [8, "G5"], [10, "E5"], [12, "A5"]],
      [[0, "A5"], [2, "G5"], [4, "F5"], [6, "C5"], [8, "F5"], [10, "G5"], [12, "A5"]],
      [[0, "D5"], [2, "F5"], [4, "A5"], [6, "F5"], [8, "D5"], [10, "E5"], [12, "F5"]],
      [[0, "E5"], [2, "G5"], [4, "B4"], [6, "G5"], [8, "E5"], [10, "D5"], [12, "E5"], [14, "G5"]],
    ],
    bassSteps: { 0: [1, 0.28], 3: [0.5, 0.2], 6: [1, 0.28], 8: [1, 0.28], 11: [0.5, 0.2], 14: [1, 0.24] },
    kick: [0, 3, 8, 10, 12],
    clap: [4, 12],
    hat: [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15],
    layers: { pad: 0.015, bass: 0.07, melody: 0.06, kick: 0.13, clap: 0.032, hat: 0.016, melodyDur: 0.22 },
  },
  // Original warm resolved end-of-game loop (winner and loser share it): C | Am | F | G | C | Em | F | G
  akhir: {
    id: "akhir",
    label: "Penutup",
    bpm: BGM_BPM,
    bars: [
      { bass: 130.81, tones: [261.63, 329.63, 392.0, 523.25] },
      { bass: 110.0, tones: [220.0, 261.63, 329.63, 392.0] },
      { bass: 87.31, tones: [174.61, 220.0, 261.63, 349.23] },
      { bass: 98.0, tones: [196.0, 246.94, 293.66, 392.0] },
      { bass: 130.81, tones: [261.63, 329.63, 392.0, 523.25] },
      { bass: 82.41, tones: [164.81, 196.0, 246.94, 329.63] },
      { bass: 87.31, tones: [174.61, 220.0, 261.63, 349.23] },
      { bass: 98.0, tones: [196.0, 246.94, 293.66, 392.0] },
    ],
    melody: [
      [[0, "C5"], [2, "E5"], [4, "G5"], [6, "E5"], [8, "G5"], [10, "A5"], [12, "G5"]],
      [[0, "E5"], [2, "A5"], [4, "G5"], [6, "E5"], [8, "C5"], [10, "E5"], [12, "D5"]],
      [[0, "F5"], [2, "A5"], [4, "G5"], [6, "F5"], [8, "A5"], [10, "C6"], [12, "A5"]],
      [[0, "G5"], [2, "B4"], [4, "D5"], [6, "G5"], [8, "F5"], [10, "E5"], [12, "D5"]],
      [[0, "C5"], [2, "E5"], [4, "G5"], [6, "C6"], [8, "B4"], [10, "A5"], [12, "G5"]],
      [[0, "E5"], [2, "G5"], [4, "B4"], [6, "G5"], [8, "E5"], [10, "D5"], [12, "E5"]],
      [[0, "F5"], [2, "A5"], [4, "C6"], [6, "A5"], [8, "G5"], [10, "F5"], [12, "A5"]],
      [[0, "G5"], [2, "B4"], [4, "D5"], [6, "G5"], [8, "C5"], [10, "E5"], [12, "C5"], [14, "E5"]],
    ],
    bassSteps: { 0: [1, 0.4], 6: [1, 0.28], 12: [1.5, 0.26] },
    kick: [0, 8],
    clap: [4, 12],
    hat: [2, 6, 10, 14],
    layers: { pad: 0.018, bass: 0.06, melody: 0.055, kick: 0.09, clap: 0.022, hat: 0.01, melodyDur: 0.34 },
  },
};

function buildTrack(raw) {
  const stepSeconds = 60 / raw.bpm / 4;
  return {
    ...raw,
    stepSeconds,
    barSeconds: stepSeconds * BAR_STEPS,
    totalSteps: raw.bars.length * BAR_STEPS,
    melodyMaps: raw.melody.map((notes) => new Map(notes.map(([s, name]) => [s, NOTE[name]]))),
    kickSet: new Set(raw.kick),
    clapSet: new Set(raw.clap),
    hatSet: new Set(raw.hat),
  };
}

const TRACKS = Object.fromEntries(Object.entries(RAW_TRACKS).map(([id, raw]) => [id, buildTrack(raw)]));
const TRACK_IDS = BGM_TRACKS.map((track) => track.id);
// lobby = the Santai/Ceria playlist; game = one shared in-game loop; finish = one end loop.
export const BGM_SCENES = { lobby: TRACK_IDS[0], ingame: "fokus", finish: "akhir" };

// Playlist order: each track plays its full loop once, then the next one takes over.
export function nextBgmTrack(id) {
  const index = TRACK_IDS.indexOf(id);
  return index === -1 ? TRACK_IDS[0] : TRACK_IDS[(index + 1) % TRACK_IDS.length];
}

function getTrack(id) {
  return TRACKS[id] || TRACKS[TRACK_IDS[0]];
}

// Opt B: constant tempo for every bar of every track; only arrangement changes.
export function bpmForBar() {
  return BGM_BPM;
}

export function stepSecondsAt() {
  return 60 / BGM_BPM / 4;
}

export function nextPlaylistStep(trackId, step) {
  const track = getTrack(trackId);
  if (step + 1 < track.totalSteps) return { trackId: track.id, step: step + 1 };
  return { trackId: nextBgmTrack(track.id), step: 0 };
}

function readStorage(key) {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, String(value));
  } catch {
    /* ignore */
  }
}

function clampVolume(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_BGM_VOLUME;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function loadVolume() {
  const saved = readStorage(STORAGE_VOLUME);
  if (saved === null || saved === "") return DEFAULT_BGM_VOLUME;
  return clampVolume(saved);
}

function masterGain(volume) {
  return Math.max(0.0001, (MAX_MASTER_GAIN * volume) / 100);
}

let ctx = null;
let master = null;
let timer = null;
let nextTime = 0;
let step = 0;
let running = false;
let unlocked = false;
let noiseCtx = null;
let noiseBuffer = null;
let trackId = TRACK_IDS[0];
let scene = "lobby";
let volume = loadVolume();

function sceneTrack(name) {
  return BGM_SCENES[name] || BGM_SCENES.lobby;
}

export function getBgmScene() {
  return scene;
}

// Switch music context: lobby playlist, shared in-game loop, or end-of-game loop.
export function setBgmScene(name) {
  if (!BGM_SCENES[name] || name === scene) return scene;
  scene = name;
  trackId = sceneTrack(scene);
  step = 0;
  mark();
  return scene;
}

function mark() {
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.bgm = running ? "on" : "off";
    document.documentElement.dataset.bgmTrack = trackId;
    document.documentElement.dataset.bgmScene = scene;
    document.documentElement.dataset.bgmBpm = String(BGM_BPM);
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

function playStep(track, index, t) {
  const barIndex = Math.floor(index / BAR_STEPS);
  const s = index % BAR_STEPS;
  const bar = track.bars[barIndex];
  const layers = track.layers;
  const barDur = stepSecondsAt() * BAR_STEPS;

  if (s === 0) {
    for (const freq of bar.tones) {
      blip(master, { type: "triangle", freq, start: t, dur: barDur + 0.25, peak: layers.pad, attack: 0.3 });
    }
  }

  const bass = track.bassSteps[s];
  if (bass) {
    blip(master, { type: "triangle", freq: bar.bass * bass[0], start: t, dur: bass[1], peak: layers.bass, attack: 0.02 });
  }

  const melody = track.melodyMaps[barIndex].get(s);
  if (melody) {
    blip(master, { type: "triangle", freq: melody, start: t, dur: layers.melodyDur, peak: layers.melody, attack: 0.008 });
  }

  if (track.kickSet.has(s)) {
    blip(master, { type: "sine", freq: 130, toFreq: 46, start: t, dur: 0.16, peak: layers.kick, attack: 0.004 });
  }
  if (track.clapSet.has(s)) {
    noiseHit(master, { start: t, dur: 0.09, peak: layers.clap, freq: 1800, type: "bandpass" });
  }
  if (track.hatSet.has(s)) {
    noiseHit(master, { start: t, dur: 0.045, peak: layers.hat, freq: 7000 });
  }
}

function schedule() {
  if (!running || !ctx || !master) return;
  if (isMuted()) { stopBgm(); return; }
  const now = ctx.currentTime;
  // Timers throttle in background tabs; jump forward instead of bursting old notes.
  if (nextTime < now - 0.5) nextTime = now + 0.06;
  while (nextTime < now + LOOKAHEAD) {
    const track = getTrack(trackId);
    try { playStep(track, step, nextTime); } catch { /* keep the beat alive */ }
    const next = nextPlaylistStep(trackId, step);
    if (next.trackId !== trackId) {
      // Lobby walks the playlist; in-game and finish loops repeat their own track.
      trackId = scene === "lobby" ? next.trackId : trackId;
      step = scene === "lobby" ? next.step : 0;
      mark();
    } else {
      step = next.step;
    }
    nextTime += stepSecondsAt();
  }
}

export function getBgmTrack() {
  return trackId;
}

export function getBgmVolume() {
  return volume;
}

export function setBgmVolume(value) {
  volume = clampVolume(value);
  writeStorage(STORAGE_VOLUME, volume);
  if (running && master && ctx) {
    try {
      const now = ctx.currentTime;
      const target = masterGain(volume);
      if (typeof master.gain.cancelScheduledValues === "function") master.gain.cancelScheduledValues(now);
      if (typeof master.gain.setTargetAtTime === "function") master.gain.setTargetAtTime(target, now, 0.04);
      else master.gain.setValueAtTime(target, now);
    } catch { /* ignore */ }
    mark();
  }
  return volume;
}

export function startBgm() {
  if (running || !unlocked || isMuted()) return;
  try {
    const context = getAudioContext();
    if (!context) return;
    ctx = context;
    master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(masterGain(volume), ctx.currentTime + 0.6);
    master.connect(ctx.destination);
    trackId = sceneTrack(scene);
    step = 0;
    nextTime = ctx.currentTime + 0.08;
    running = true;
    schedule();
    timer = setInterval(schedule, 110);
    mark();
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
  mark();
}

// Winner-only cheer ("horee"): crowd noise swell + short rising fanfare.
export function playCheer() {
  if (isMuted()) return;
  try {
    const context = getAudioContext();
    if (!context) return;
    const start = context.currentTime + 0.02;
    const buffer = getNoise(context);
    if (buffer && typeof context.createBufferSource === "function" && typeof context.createBiquadFilter === "function") {
      const layers = [
        { from: 700, to: 1400, peak: 0.1, dur: 1.15, at: 0 },
        { from: 1000, to: 1900, peak: 0.07, dur: 1.35, at: 0.12 },
      ];
      for (const l of layers) {
        const t = start + l.at;
        const src = context.createBufferSource();
        const filter = context.createBiquadFilter();
        const gain = context.createGain();
        src.buffer = buffer;
        try { src.loop = true; } catch { /* mock context */ }
        filter.type = "bandpass";
        try { filter.Q.setValueAtTime(1.1, t); } catch { /* ignore */ }
        const riseEnd = l.dur * 0.45;
        for (let k = 0; k <= 4; k += 1) {
          filter.frequency.setValueAtTime(l.from + ((l.to - l.from) * k) / 4, t + (riseEnd * k) / 4);
        }
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(l.peak, t + 0.14);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + l.dur);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(context.destination);
        src.start(t);
        src.stop(t + l.dur + 0.05);
        src.onended = () => { src.disconnect(); filter.disconnect(); gain.disconnect(); };
      }
    }
    const fanfare = [
      [0, 523.25, 0.12], [0.12, 659.25, 0.12], [0.24, 783.99, 0.12],
      [0.36, 1046.5, 0.42], [0.36, 1318.51, 0.42],
    ];
    for (const [offset, freq, dur] of fanfare) {
      const t = start + offset;
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.085, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(context.destination);
      osc.start(t);
      osc.stop(t + dur + 0.03);
      osc.onended = () => { osc.disconnect(); gain.disconnect(); };
    }
  } catch { /* cheer is optional */ }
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
  scene = "lobby";
  trackId = TRACK_IDS[0];
  step = 0;
  volume = loadVolume();
}

let audioContext = null;
let muted = false;

try {
  muted = typeof localStorage !== "undefined" && localStorage.getItem("rvp-muted") === "1";
} catch {
  muted = false;
}

export function isMuted() {
  return muted;
}

export function setMuted(value) {
  muted = !!value;
  try { localStorage.setItem("rvp-muted", muted ? "1" : "0"); } catch { /* ignore */ }
}

export function toggleMuted() {
  setMuted(!muted);
  return muted;
}

export function __resetAudioForTest() {
  audioContext = null;
  muted = false;
}

export function getAudioContext() {
  if (typeof window === "undefined" || !window.AudioContext) return null;
  if (!audioContext) audioContext = new window.AudioContext();
  if (audioContext.state === "suspended") {
    Promise.resolve(audioContext.resume()).catch(() => {});
  }
  return audioContext;
}

function playTone(context, frequency, duration, offset = 0, type = "sine", volume = 0.035) {
  const start = context.currentTime + offset;
  const end = start + duration;
  const oscillator = context.createOscillator();
  const gain = context.createGain();

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(start);
  oscillator.stop(end);
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
}

export function playSfx(name) {
  if (muted) return;
  try {
    const context = getAudioContext();
    if (!context) return;

    if (name === "click") {
      playTone(context, 440, 0.035, 0, "sine", 0.06);
    } else if (name === "pick") {
      playTone(context, 560, 0.05, 0, "sine", 0.075);
    } else if (name === "correct") {
      playTone(context, 523.25, 0.09, 0, "sine", 0.07);
      playTone(context, 783.99, 0.12, 0.07, "sine", 0.085);
    } else if (name === "wrong") {
      playTone(context, 140, 0.16, 0, "triangle", 0.09);
    } else if (name === "win") {
      [523.25, 659.25, 783.99, 1046.5].forEach((frequency, i) => {
        playTone(context, frequency, 0.1, i * 0.075, "sine", 0.08);
      });
    } else if (name === "lose") {
      playTone(context, 392, 0.12, 0, "sine", 0.08);
      playTone(context, 311.13, 0.18, 0.09, "sine", 0.085);
    }
  } catch {
    // Sound must never block gameplay.
  }
}

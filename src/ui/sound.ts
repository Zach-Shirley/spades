// Every sound is synthesised with the Web Audio API: there are no audio files.
// All sounds run through one master gain (the volume setting) and a gentle compressor,
// so stacked sounds (a deal, a fanfare) never clip.
const KEY = "spades";
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = readMuted();
let volume = readVolume();

function readMuted() {
  try {
    return localStorage.getItem(`${KEY}.muted`) === "1";
  } catch {
    return false;
  }
}

function readVolume() {
  try {
    const v = Number(localStorage.getItem(`${KEY}.volume`));
    return localStorage.getItem(`${KEY}.volume`) !== null && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.8;
  } catch {
    return 0.8;
  }
}

export function isMuted() {
  return muted;
}

const listeners = new Set<() => void>();
/** Lets the mute button follow volume changes made in the menu. */
export function onSoundChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setMuted(value: boolean) {
  muted = value;
  try {
    localStorage.setItem(`${KEY}.muted`, value ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
  // Unmuting with the volume at zero would stay silent: bring it back up.
  if (!value && volume === 0) setVolume(0.8);
  listeners.forEach((l) => l());
}

export function getVolume() {
  return volume;
}

/** 0 to 1. Setting a volume above zero also unmutes. */
export function setVolume(value: number) {
  volume = Math.min(1, Math.max(0, value));
  if (master && ctx) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
  try {
    localStorage.setItem(`${KEY}.volume`, String(volume));
  } catch {
    /* storage unavailable */
  }
  if (volume > 0 && muted) setMuted(false);
  listeners.forEach((l) => l());
}

function audio(): AudioContext | null {
  if (muted || volume === 0 || typeof window === "undefined" || !("AudioContext" in window)) return null;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** A little randomness so repeated sounds (cards, ticks) don't sound machine-made. */
const vary = (value: number, amount: number) => value * (1 + (Math.random() * 2 - 1) * amount);

function out(a: AudioContext, node: AudioNode, pan: number) {
  if (pan !== 0 && "createStereoPanner" in a) {
    const p = a.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(p).connect(master!);
  } else {
    node.connect(master!);
  }
}

function noiseBurst(duration: number, freq: number, gain: number, delay = 0, pan = 0) {
  const a = audio();
  if (!a) return;
  const length = Math.max(1, Math.floor(a.sampleRate * duration));
  const buffer = a.createBuffer(1, length, a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
  const src = a.createBufferSource();
  src.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = freq;
  filter.Q.value = 0.9;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g);
  out(a, g, pan);
  src.start(a.currentTime + delay);
}

function tone(freq: number, duration: number, gain: number, delay = 0, type: OscillatorType = "sine", pan = 0) {
  const a = audio();
  if (!a) return;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const t0 = a.currentTime + delay;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(g);
  out(a, g, pan);
  osc.start(t0);
  osc.stop(t0 + duration + 0.05);
}

/** A soft bell: a sine with a quiet octave partial, for chimes and fanfares. */
function bell(freq: number, duration: number, gain: number, delay = 0) {
  tone(freq, duration, gain, delay, "triangle");
  tone(freq * 2, duration * 0.6, gain * 0.25, delay, "sine");
}

export const sfx = {
  /** pan: −1 (left of the table) to 1 (right), so you hear where a card came from. */
  card: (pan = 0) => {
    noiseBurst(vary(0.07, 0.15), vary(2400, 0.12), vary(0.5, 0.1), 0, pan);
    noiseBurst(0.03, vary(5200, 0.1), 0.12, 0.012, pan);
  },
  deal: (count = 13) => {
    for (let i = 0; i < count; i++) noiseBurst(0.045, vary(2800, 0.15), vary(0.2, 0.15), i * vary(0.04, 0.1), ((i % 4) - 1.5) * 0.35);
  },
  collect: (pan = 0) => {
    noiseBurst(0.22, 900, 0.35, 0, pan);
    noiseBurst(0.18, 1400, 0.2, 0.05, pan);
  },
  broken: () => {
    bell(784, 0.5, 0.11);
    bell(1046, 0.6, 0.08, 0.08);
  },
  nilBroken: () => {
    tone(110, 0.7, 0.14, 0, "sawtooth");
    tone(82, 0.9, 0.18, 0.05, "sine");
  },
  turn: () => {
    bell(660, 0.16, 0.06);
    bell(880, 0.2, 0.045, 0.07);
  },
  select: () => tone(vary(520, 0.03), 0.06, 0.05, 0, "triangle"),
  tick: () => noiseBurst(0.03, vary(3600, 0.1), 0.16),
  /** A side just reached its bid. */
  made: () => {
    bell(880, 0.22, 0.08);
    bell(1318, 0.4, 0.07, 0.07);
  },
  /** A side can no longer make its bid. */
  set: () => {
    tone(330, 0.25, 0.09, 0, "triangle");
    tone(247, 0.45, 0.09, 0.1, "triangle");
  },
  error: () => tone(180, 0.18, 0.07, 0, "square"),
  nilMade: () => [523, 659, 784, 1046, 1318].forEach((f, i) => bell(f, 0.5, 0.08, i * 0.09)),
  win: () => {
    [392, 523, 659, 784].forEach((f, i) => bell(f, 0.7, 0.09, i * 0.14));
    [523, 659, 784].forEach((f) => tone(f, 1.3, 0.05, 0.6, "sine"));
  },
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.6, 0.08, i * 0.18, "sine")),
  /** A short preview for the volume slider. */
  preview: () => bell(784, 0.25, 0.08)
};

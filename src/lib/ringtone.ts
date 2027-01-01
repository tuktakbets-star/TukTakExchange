// Lightweight Web Audio API ringtone synthesizer with autoplay gesture unlock

let sharedCtx: AudioContext | null = null;
let ringInterval: ReturnType<typeof setInterval> | null = null;
let isUnlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  return sharedCtx;
}

export function bindAudioUnlockOnce() {
  if (typeof window === "undefined" || isUnlockBound) return;
  isUnlockBound = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
}

function playSingleRingBurst() {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  if (ctx.state !== "running") return;

  const now = ctx.currentTime;
  const notes = [
    { freq: 659.25, start: 0, dur: 0.14 },
    { freq: 880.0, start: 0.16, dur: 0.18 },
    { freq: 659.25, start: 0.42, dur: 0.14 },
    { freq: 987.77, start: 0.58, dur: 0.24 },
  ];

  notes.forEach(({ freq, start, dur }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now + start);

    gain.gain.setValueAtTime(0.0001, now + start);
    gain.gain.exponentialRampToValueAtTime(0.14, now + start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + start);
    osc.stop(now + start + dur + 0.02);
  });
}

export function startSupportRingtone() {
  bindAudioUnlockOnce();
  if (ringInterval) return;
  playSingleRingBurst();
  ringInterval = setInterval(() => {
    playSingleRingBurst();
  }, 2400);
}

export function stopSupportRingtone() {
  if (ringInterval) {
    clearInterval(ringInterval);
    ringInterval = null;
  }
}

export function playNewOrderChime() {
  bindAudioUnlockOnce();
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  if (ctx.state !== "running") return;

  const now = ctx.currentTime;
  const tones = [
    { freq: 587.33, start: 0, dur: 0.14 },
    { freq: 880.0, start: 0.14, dur: 0.22 },
    { freq: 1174.66, start: 0.32, dur: 0.28 },
  ];

  tones.forEach(({ freq, start, dur }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now + start);

    gain.gain.setValueAtTime(0.0001, now + start);
    gain.gain.exponentialRampToValueAtTime(0.16, now + start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + start);
    osc.stop(now + start + dur + 0.03);
  });
}

let emergencyInterval: ReturnType<typeof setInterval> | null = null;

function playEmergencySirenBurst() {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  if (ctx.state !== "running") return;

  const now = ctx.currentTime;
  const pulses = [
    { freq: 920, start: 0, dur: 0.22 },
    { freq: 640, start: 0.22, dur: 0.22 },
    { freq: 960, start: 0.44, dur: 0.22 },
    { freq: 640, start: 0.66, dur: 0.22 },
  ];

  pulses.forEach(({ freq, start, dur }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, now + start);

    gain.gain.setValueAtTime(0.0001, now + start);
    gain.gain.exponentialRampToValueAtTime(0.18, now + start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + start);
    osc.stop(now + start + dur + 0.02);
  });
}

export function startEmergencySiren() {
  bindAudioUnlockOnce();
  if (emergencyInterval) return;
  playEmergencySirenBurst();
  emergencyInterval = setInterval(() => {
    playEmergencySirenBurst();
  }, 1500);
}

export function stopEmergencySiren() {
  if (emergencyInterval) {
    clearInterval(emergencyInterval);
    emergencyInterval = null;
  }
}

export function playWarningBeep() {
  bindAudioUnlockOnce();
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  if (ctx.state !== "running") return;

  const now = ctx.currentTime;
  [
    { freq: 720, start: 0, dur: 0.12 },
    { freq: 720, start: 0.18, dur: 0.12 },
  ].forEach(({ freq, start, dur }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, now + start);
    gain.gain.setValueAtTime(0.0001, now + start);
    gain.gain.exponentialRampToValueAtTime(0.12, now + start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + start);
    osc.stop(now + start + dur + 0.02);
  });
}

export function isAudioUnlocked(): boolean {
  const ctx = getAudioContext();
  return Boolean(ctx && ctx.state === "running");
}


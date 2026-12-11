import { useSyncExternalStore } from 'react';

const MUTE_KEY = 'pg:muted';
let muted = localStorage.getItem(MUTE_KEY) === '1';
const listeners = new Set<() => void>();

export function useMuted() {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb); }, () => muted);
}

export function toggleMuted() {
  muted = !muted;
  localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  listeners.forEach(l => l());
}

const fanfare = new Audio('/sounds/fanfare.mp3');
fanfare.volume = 0.6;

let ctx: AudioContext | null = null;
function tone(freqs: number[], step = 0.09, type: OscillatorType = 'sine', gain = 0.12) {
  if (muted) return;
  ctx ??= new AudioContext();
  const start = ctx.currentTime;
  freqs.forEach((f, i) => {
    const osc = ctx!.createOscillator();
    const g = ctx!.createGain();
    osc.type = type;
    osc.frequency.value = f;
    const t = start + i * step;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + step * 1.8);
    osc.connect(g).connect(ctx!.destination);
    osc.start(t);
    osc.stop(t + step * 2);
  });
}

export const sound = {
  fanfare() {
    if (muted) return;
    fanfare.currentTime = 0;
    fanfare.play().catch(() => {});
  },
  /** 他の人が当てた */
  ding: () => tone([880, 1320], 0.08),
  wrong: () => tone([220, 180], 0.08, 'square', 0.05),
  close: () => tone([523, 659], 0.07, 'triangle'),
  start: () => tone([523, 659, 784], 0.1, 'triangle'),
  tick: () => tone([1000], 0.05, 'square', 0.03),
  timeUp: () => tone([660, 440, 330], 0.14, 'sawtooth', 0.06),
};

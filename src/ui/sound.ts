/** Tiny synthesised sounds, so the app ships no audio files. */
let ctx: AudioContext | undefined;
let enabled = true;

/** Set by vite.config from REPMASTER_QUIET=1: the dev server that tests and scripts/real-app start. */
declare const __REPMASTER_QUIET__: boolean;

export function setSoundEnabled(on: boolean) {
  enabled = on;
}

/**
 * True under automatic tests and test runs: then no sound is made and no AudioContext is created. Any one of three
 * signs is enough: the quiet dev server, the test marker of the Playwright tests, or a browser driven by automation.
 * The user's own sound setting is not touched.
 */
export function soundsSilenced(): boolean {
  if (typeof __REPMASTER_QUIET__ !== 'undefined' && __REPMASTER_QUIET__) return true;
  if (typeof window === 'undefined') return false;
  return (window as unknown as { __REPMASTER_TEST__?: unknown }).__REPMASTER_TEST__ !== undefined || navigator.webdriver === true;
}

function tone(freq: number, ms: number, type: OscillatorType = 'sine', gain = 0.06, delay = 0) {
  if (!enabled || soundsSilenced()) return;
  try {
    ctx ??= new AudioContext();
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + ms / 1000);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + ms / 1000 + 0.02);
  } catch {
    /* audio unavailable */
  }
}

export const sounds = {
  move: () => tone(220, 70, 'triangle', 0.08),
  capture: () => tone(160, 90, 'triangle', 0.1),
  correct: () => {
    tone(660, 90, 'sine', 0.05);
    tone(880, 120, 'sine', 0.05, 0.07);
  },
  wrong: () => tone(150, 220, 'sawtooth', 0.04),
  done: () => {
    tone(523, 120, 'sine', 0.06);
    tone(659, 120, 'sine', 0.06, 0.12);
    tone(784, 200, 'sine', 0.06, 0.24);
  },
};

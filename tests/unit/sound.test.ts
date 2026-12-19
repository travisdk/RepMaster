import { afterEach, describe, expect, it, vi } from 'vitest';

/** A stand-in for the Web Audio nodes sound.ts uses, so a sound can be "played" without an audio device. */
function fakeContext() {
  const node = {
    connect() {
      return node;
    },
    start() {},
    stop() {},
    frequency: { value: 0 },
    gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
  };
  return { currentTime: 0, destination: {}, createOscillator: () => node, createGain: () => node };
}

/** Loads a fresh copy of the sound module with the given page globals, and counts the AudioContexts it creates. */
async function loadSoundWith(page: { window?: object; navigator?: object }) {
  vi.resetModules();
  const ctor = vi.fn(function () {
    return fakeContext();
  });
  vi.stubGlobal('AudioContext', ctor);
  vi.stubGlobal('window', page.window);
  vi.stubGlobal('navigator', page.navigator ?? {});
  const mod = await import('../../src/ui/sound');
  return { mod, ctor };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('sounds under automatic tests', () => {
  it('creates no AudioContext and makes no sound when the test marker is set', async () => {
    const { mod, ctor } = await loadSoundWith({ window: { __REPMASTER_TEST__: { learnAutoMs: 20 } } });
    expect(mod.soundsSilenced()).toBe(true);
    mod.sounds.move();
    mod.sounds.capture();
    mod.sounds.correct();
    mod.sounds.wrong();
    mod.sounds.done();
    expect(ctor).not.toHaveBeenCalled();
  });

  it('creates no AudioContext when the browser is driven by automation', async () => {
    const { mod, ctor } = await loadSoundWith({ window: {}, navigator: { webdriver: true } });
    expect(mod.soundsSilenced()).toBe(true);
    mod.sounds.done();
    expect(ctor).not.toHaveBeenCalled();
  });

  it('outside tests a sound that is on is made as before (control)', async () => {
    const { mod, ctor } = await loadSoundWith({ window: {}, navigator: {} });
    expect(mod.soundsSilenced()).toBe(false);
    mod.setSoundEnabled(true);
    mod.sounds.move();
    expect(ctor).toHaveBeenCalledTimes(1);
  });

  it('a sound the user has turned off stays off, and creates no AudioContext either', async () => {
    const { mod, ctor } = await loadSoundWith({ window: {}, navigator: {} });
    mod.setSoundEnabled(false);
    mod.sounds.move();
    expect(ctor).not.toHaveBeenCalled();
  });
});

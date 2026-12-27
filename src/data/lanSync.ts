/**
 * What the sync between the user's own devices needs of the app it runs in: the network (Rust, see
 * src-tauri/src/lansync.rs), the safe store for the pairs' keys, and what is remembered about the pairs. The web demo
 * and the browser version have no network side, and so no sync.
 */
import type { Pake } from '../core/sync/crypto';
import type { KeyStore } from '../core/sync/protocol';
import { isTauri } from './drivers';
import { isAndroidApp } from './platform';
import { appSecrets } from './secrets';
import type { Repos } from './repositories';

export const SYNC_PORT = 47615;

export interface LanPlatform {
  /** Only a desktop app answers other devices. */
  canAnswer: boolean;
  /** Start answering (again is harmless). `address` is null when the computer is on no local network. */
  listen(answer: (message: string) => Promise<string>): Promise<{ port: number; address: string | null }>;
  unlisten(): Promise<void>;
  send(address: string, port: number, message: string): Promise<string>;
  deviceName(): Promise<string>;
  /** Pairing's key exchange, in Rust. */
  pake: Pake;
}

/** What the Playwright tests give in place of the network: "the other device" runs in the test itself. */
export interface TestLan {
  role: 'desktop' | 'phone';
}
interface TestWindow {
  __lanSend?: (address: string, port: number, message: string) => Promise<string>;
  __lanAnswer?: (message: string) => Promise<string>;
  __pakeStart?: Pake['start'];
  __pakeFinish?: Pake['finish'];
}

function testPlatform(test: TestLan): LanPlatform {
  const w = window as unknown as TestWindow;
  return {
    canAnswer: test.role === 'desktop',
    async listen(answer) {
      w.__lanAnswer = answer;
      return { port: SYNC_PORT, address: '192.168.1.20' };
    },
    async unlisten() {
      delete w.__lanAnswer;
    },
    send: (address, port, message) => w.__lanSend!(address, port, message),
    deviceName: async () => (test.role === 'desktop' ? 'Test computer' : 'Test phone'),
    pake: { start: (...args) => w.__pakeStart!(...args), finish: (...args) => w.__pakeFinish!(...args) },
  };
}

function tauriPlatform(): LanPlatform {
  const invoke = async <T>(cmd: string, args?: Record<string, unknown>) => (await import('@tauri-apps/api/core')).invoke<T>(cmd, args);
  let unlisten: (() => void) | undefined;
  let answerNow: (message: string) => Promise<string> = async () => '';
  let subscribed: Promise<void> | undefined;
  return {
    pake: {
      start: (side, code, askId, answerId) => invoke('pake_start', { asking: side === 'ask', code, askId, answerId }),
      finish: (id, theirs) => invoke('pake_finish', { id, theirs }),
    },
    canAnswer: !isAndroidApp(),
    async listen(answer) {
      answerNow = answer;
      subscribed ??= (async () => {
        const { listen } = await import('@tauri-apps/api/event');
        unlisten = await listen<{ id: number; text: string }>('sync-request', (e) => {
          void answerNow(e.payload.text).then((text) => invoke('sync_reply', { id: e.payload.id, text }));
        });
      })();
      await subscribed;
      return invoke<{ port: number; address: string | null }>('sync_listen');
    },
    async unlisten() {
      await subscribed;
      unlisten?.();
      unlisten = undefined;
      subscribed = undefined;
      await invoke('sync_unlisten');
    },
    send: (address, port, message) => invoke<string>('sync_request', { address, port, text: message }),
    async deviceName() {
      if (isAndroidApp()) {
        // "… (Linux; Android 14; Pixel 7) …"; newer web views give only "K"
        const model = /Android [^;)]*; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(navigator.userAgent)?.[1];
        return model && model.length > 1 && model !== 'wv' ? model : 'Android';
      }
      return (await invoke<string>('sync_device_name')) || 'Computer';
    },
  };
}

export function lanPlatform(test: TestLan | undefined): LanPlatform | undefined {
  if (test) return testPlatform(test);
  return isTauri() ? tauriPlatform() : undefined;
}

/** The pairs' keys, with the app's other secrets. */
export const syncKeys = (repos: Repos): KeyStore => appSecrets(repos);

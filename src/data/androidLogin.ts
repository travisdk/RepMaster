import type { CallbackResult, Loopback } from '../core/auth';
import { APP_REDIRECT_URI, parseCallback } from '../core/deepLink';

/**
 * The sign-in's way back on Android, in place of the desktop's loopback server: the browser opens the app again with a
 * link of the app's own scheme. The errors carry the same words as the desktop side ('timeout', 'cancelled').
 */
export function deepLinkLoopback(): Loopback {
  let stop: ((reason: string) => void) | undefined;
  let answer: Promise<CallbackResult> | undefined;
  let expire: ((seconds: number) => void) | undefined;
  return {
    prepare: async () => {
      stop?.('cancelled');
      const { onOpenUrl } = await import('@tauri-apps/plugin-deep-link');
      let resolve!: (cb: CallbackResult) => void;
      let reject!: (e: Error) => void;
      answer = new Promise<CallbackResult>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      answer.catch(() => undefined);
      // listening before the browser opens, so the answer cannot be missed
      const unlisten = await onOpenUrl((urls) => {
        for (const url of urls) {
          const cb = parseCallback(url);
          if (cb) {
            end();
            resolve(cb);
          }
        }
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const end = () => {
        clearTimeout(timer);
        unlisten();
        stop = undefined;
      };
      stop = (reason) => {
        end();
        reject(new Error(reason));
      };
      expire = (seconds) => (timer = setTimeout(() => stop?.('timeout'), seconds * 1000));
      return APP_REDIRECT_URI;
    },
    wait: (timeoutSeconds) => {
      if (!answer) return Promise.reject(new Error('no sign-in in progress'));
      expire?.(timeoutSeconds);
      return answer;
    },
    cancel: async () => stop?.('cancelled'),
  };
}

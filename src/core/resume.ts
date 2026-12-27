/**
 * Long work and an app that is not always awake: Android stops it when the screen is off or another app is in front, a
 * computer goes to sleep. Work keeps its place in the storage as it goes; this is what tells it that it was away, waits
 * until it is back, and runs it again from that place.
 */
import { isOffline, OfflineError } from './lichess';
import type { HttpClient, HttpResponse } from './lichess';

/** Before an interrupted request (or work) is tried again: the network needs a moment after waking. */
export const RETRY_PAUSE_MS = 2_000;
/** A request that was under way when the app went away, and still has no answer this long after it came back, is given up. */
export const STALE_REQUEST_MS = 30_000;
/** A sync the user started is tried again by itself only when the app is back within this time. */
export const SYNC_RETRY_MS = 2 * 60_000;

export type Signal = { aborted: boolean };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class AppLife {
  /** Grows every time the work may have been cut off: the app was hidden or asleep, or the network was lost. */
  interruptions = 0;
  private hidden = false;
  private offline = false;
  private listeners = new Set<(e: 'pause' | 'resume') => void>();

  get away(): boolean {
    return this.hidden || this.offline;
  }

  on(fn: (e: 'pause' | 'resume') => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private emit(e: 'pause' | 'resume') {
    for (const fn of [...this.listeners]) fn(e);
  }

  /** The screen went off or the app to the background (again is harmless). */
  hide(): void {
    if (this.hidden) return;
    this.hidden = true;
    this.interruptions++;
    this.emit('pause');
  }

  show(): void {
    if (!this.hidden) return;
    this.hidden = false;
    if (!this.away) this.emit('resume');
  }

  lostNetwork(): void {
    if (this.offline) return;
    this.offline = true;
    this.interruptions++;
    this.emit('pause');
  }

  foundNetwork(): void {
    this.offline = false;
    if (!this.hidden) this.emit('resume');
  }

  /** The clock jumped: the computer has been asleep. */
  woke(): void {
    this.interruptions++;
    if (!this.away) this.emit('resume');
  }

  /** Resolves when the app is in front with a network, or when `signal` turns true. */
  back(signal?: Signal): Promise<void> {
    if (!this.away || signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        off();
        clearInterval(check);
        resolve();
      };
      const off = this.on((e) => e === 'resume' && done());
      // "Cancel" must not wait for the app to come back
      const check = setInterval(() => signal?.aborted && done(), 250);
    });
  }
}

/** Was work that started at `before` interruptions, and failed with `e`, cut off by the app being away? */
export const cutOff = (life: AppLife, before: number, e: unknown): boolean => isOffline(e) && (life.away || life.interruptions !== before);

/**
 * Run `work`; each time it is cut off, wait for the app to be back and run it again. `work` reads its own place from the
 * storage, so it goes on from there. `onPause` says when it is waiting.
 */
export async function resumably(
  life: AppLife,
  signal: Signal,
  work: () => Promise<void>,
  onPause: (paused: boolean) => void,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<void> {
  for (;;) {
    const before = life.interruptions;
    try {
      return await work();
    } catch (e) {
      if (signal.aborted || !cutOff(life, before, e)) throw e;
      onPause(true);
      await life.back(signal);
      if (!signal.aborted) await wait(RETRY_PAUSE_MS);
      if (signal.aborted) return;
      onPause(false);
    }
  }
}

/** Thrown when a sync was cut off and it is too late (or no use) to try again by itself. */
export class Interrupted extends Error {}

/**
 * A sync the user started. Cut off, it is tried once more if the app is back within two minutes of the start; a sync
 * that is cut off changes nothing, so trying again is safe.
 */
export async function retriedSync(
  life: AppLife,
  sync: () => Promise<void>,
  onPause: (paused: boolean) => void,
  now: () => number = Date.now,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<void> {
  const startedAt = now();
  for (let attempt = 1; ; attempt++) {
    const before = life.interruptions;
    try {
      return await sync();
    } catch (e) {
      // the protocol gives many kinds of error for a connection that is gone, so any of them counts
      if (!life.away && life.interruptions === before) throw e;
      onPause(true);
      await life.back();
      onPause(false);
      if (attempt > 1 || now() - startedAt > SYNC_RETRY_MS) throw new Interrupted(String(e));
      await wait(RETRY_PAUSE_MS);
    }
  }
}

/**
 * Requests that survive the app being away: one cut off in the middle is made once more after a short pause. The caller
 * waits for it as before, so there is never more than one request where there was one.
 */
export function resumableHttp(http: HttpClient, life: AppLife, wait: (ms: number) => Promise<void> = sleep, staleMs = STALE_REQUEST_MS): HttpClient {
  /** The whole answer, body included, or given up if it hangs after the app came back. */
  async function once(...[method, url, headers, body]: Parameters<HttpClient['request']>): Promise<HttpResponse> {
    const abort = new AbortController();
    const before = life.interruptions;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let giveUp: (e: unknown) => void = () => undefined;
    const stale = new Promise<never>((_, reject) => (giveUp = reject));
    const watch = () => {
      if (timer || life.interruptions === before) return;
      timer = setTimeout(() => {
        abort.abort();
        giveUp(new OfflineError('no answer after the app came back'));
      }, staleMs);
    };
    const off = life.on((e) => e === 'resume' && watch());
    try {
      const answer = async () => {
        const r = await http.request(method, url, headers, body, abort.signal);
        const text = await r.text().catch((e: unknown) => {
          throw new OfflineError(e);
        });
        return { status: r.status, headers: r.headers, text: async () => text };
      };
      return await Promise.race([answer(), stale]);
    } finally {
      off();
      clearTimeout(timer);
    }
  }

  return {
    async request(method, url, headers, body) {
      const before = life.interruptions;
      try {
        return await once(method, url, headers, body);
      } catch (e) {
        // only what is safe to ask twice
        if ((method !== 'GET' && method !== 'HEAD') || !cutOff(life, before, e)) throw e;
        await life.back();
        await wait(RETRY_PAUSE_MS);
        return once(method, url, headers, body);
      }
    },
  };
}

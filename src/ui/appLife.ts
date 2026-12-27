/** Listens for the app going away and coming back (see core/resume.ts). */
import { useEffect, useState } from 'react';
import { AppLife } from '../core/resume';
import { isTauri } from '../data/drivers';

const TICK_MS = 5_000;
/** A tick this late means the computer slept (a hidden page's timers may be late too, but it counts as away anyway). */
const SLEPT_MS = 20_000;

export function watchApp(life: AppLife): () => void {
  const visibility = () => (document.visibilityState === 'hidden' ? life.hide() : life.show());
  const offline = () => life.lostNetwork();
  const online = () => life.foundNetwork();
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('offline', offline);
  window.addEventListener('online', online);
  let last = Date.now();
  const tick = setInterval(() => {
    const now = Date.now();
    if (now - last > SLEPT_MS) life.woke();
    last = now;
  }, TICK_MS);
  // Android says when the activity stops and comes back, also where the web view says nothing
  let gone = false;
  const native: (() => void)[] = [];
  if (isTauri()) {
    void import('@tauri-apps/api/event').then(async ({ listen, TauriEvent }) => {
      for (const [event, fn] of [
        [TauriEvent.WINDOW_SUSPENDED, () => life.hide()],
        [TauriEvent.WINDOW_RESUMED, () => life.show()],
      ] as const) {
        const un = await listen(event, fn);
        if (gone) un();
        else native.push(un);
      }
    });
  }
  return () => {
    gone = true;
    for (const un of native) un();
    clearInterval(tick);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('offline', offline);
    window.removeEventListener('online', online);
  };
}

export function useAppLife(): AppLife {
  const [life] = useState(() => new AppLife());
  useEffect(() => watchApp(life), [life]);
  return life;
}

/** Is the app away now? Follows the changes. */
export function useAway(life: AppLife): boolean {
  const [away, setAway] = useState(life.away);
  useEffect(() => {
    setAway(life.away);
    return life.on(() => setAway(life.away));
  }, [life]);
  return away;
}

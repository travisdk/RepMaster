import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useApp } from './app';
import { tip } from './tip';
import { isAndroidApp } from '../data/platform';

interface Screen {
  isFull(): Promise<boolean>;
  set(full: boolean): Promise<void>;
  /** Calls `changed` when full screen may have been switched by others (the system, Escape). */
  watch(changed: () => void): () => void;
}

/** The window in the desktop app, the page in a browser; undefined where neither can fill the screen. */
function screenOfApp(): Screen | undefined {
  // an Android app fills the screen as it is
  if (isAndroidApp()) return undefined;
  if ('__TAURI_INTERNALS__' in window) {
    return {
      isFull: () => getCurrentWindow().isFullscreen(),
      set: (full) => getCurrentWindow().setFullscreen(full),
      watch: (changed) => {
        window.addEventListener('resize', changed);
        return () => window.removeEventListener('resize', changed);
      },
    };
  }
  if (!document.fullscreenEnabled) return undefined;
  return {
    isFull: () => Promise.resolve(document.fullscreenElement !== null),
    set: (full) => (full ? document.documentElement.requestFullscreen() : document.exitFullscreen()),
    watch: (changed) => {
      document.addEventListener('fullscreenchange', changed);
      return () => document.removeEventListener('fullscreenchange', changed);
    },
  };
}

/** Switches between full screen and a normal window. F11 does the same. */
export function FullscreenButton() {
  const { t } = useApp();
  const [screen] = useState(screenOfApp);
  const [full, setFull] = useState(false);

  useEffect(() => {
    if (!screen) return;
    let alive = true;
    const read = () => void screen.isFull().then((f) => alive && setFull(f));
    read();
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'F11') return;
      e.preventDefault();
      void screen.isFull().then((f) => screen.set(!f)).then(read);
    };
    window.addEventListener('keydown', key);
    const unwatch = screen.watch(read);
    return () => {
      alive = false;
      window.removeEventListener('keydown', key);
      unwatch();
    };
  }, [screen]);

  if (!screen) return null;
  const label = full ? t('leaveFullscreen') : t('enterFullscreen');
  const toggle = async () => {
    await screen.set(!(await screen.isFull()));
    setFull(await screen.isFull());
  };
  return (
    <button className="btn ghost icon-btn" onClick={() => void toggle()} aria-label={label} {...tip(`${label} (F11)`)} aria-pressed={full} data-testid="toggle-fullscreen">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {full ? <path d="M9 3v4a2 2 0 0 1-2 2H3M15 3v4a2 2 0 0 0 2 2h4M9 21v-4a2 2 0 0 0-2-2H3M15 21v-4a2 2 0 0 1 2-2h4" /> : <path d="M3 9V5a2 2 0 0 1 2-2h4M21 9V5a2 2 0 0 0-2-2h-4M3 15v4a2 2 0 0 0 2 2h4M21 15v4a2 2 0 0 1-2 2h-4" />}
      </svg>
    </button>
  );
}

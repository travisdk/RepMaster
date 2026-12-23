import { APPEARANCE_KEY, resolveTheme } from '../core/appearance';
import type { Appearance } from '../core/appearance';

const DARK = '(prefers-color-scheme: dark)';
const media = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(DARK) : undefined);

/**
 * Puts the chosen look on the root element, and keeps it for the next start. Returns a function that stops following the
 * system (only "Follow the system" follows it).
 */
export function applyAppearance({ theme, accent, boardColors }: Appearance): () => void {
  const root = document.documentElement;
  const system = media();
  const set = () => {
    root.dataset.theme = resolveTheme(theme, !!system?.matches);
    window.RepMasterAndroid?.setDark(root.dataset.theme === 'dark');
    root.dataset.accent = accent;
    root.dataset.board = boardColors;
    // what theme-init.js set for the moment before the style sheet was there
    root.style.backgroundColor = '';
  };
  set();
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ theme, accent, boardColors }));
  } catch {
    /* no storage: the choice is still applied once the settings have been read */
  }
  if (theme !== 'system' || !system) return () => undefined;
  system.addEventListener('change', set);
  return () => system.removeEventListener('change', set);
}

import { useEffect, useState } from 'react';
import { usePageShown } from './keepAlive';

/** Run an async loader whenever deps change; returns undefined while loading. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | undefined; error: unknown } {
  const [state, setState] = useState<{ data: T | undefined; error: unknown }>({ data: undefined, error: undefined });
  useEffect(() => {
    let alive = true;
    fn().then(
      (data) => alive && setState({ data, error: undefined }),
      (error) => alive && setState({ data: undefined, error }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

/** Keyboard shortcuts; ignores typing in inputs. */
export function useKeys(handlers: Record<string, (e: KeyboardEvent) => void>, deps: unknown[] = []) {
  const shown = usePageShown();
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (el && el.tagName === 'INPUT') {
        // typing into a field is never a shortcut; a tick box or slider that has the focus only keeps the keys it uses itself
        const type = (el as HTMLInputElement).type;
        const own = type === 'checkbox' || type === 'radio' || type === 'range' ? [' ', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] : undefined;
        if (!own || own.includes(e.key)) return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const h = handlers[e.key] ?? handlers[e.key.toLowerCase()];
      if (h) {
        e.preventDefault();
        h(e);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, shown]);
}

/** Does a CSS media query match now (and when the window changes)? */
export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

/** A window wide enough for a third column beside the board and the main panel (styles.css has the same width). */
export const useThreeColumns = () => useMedia('(min-width: 1501px)');

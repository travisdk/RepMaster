import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem {
  label: string;
  testId: string;
  run: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** A line above this item: the start of another group. */
  separated?: boolean;
}

const GAP = 4;
const EDGE = 8;

/**
 * A small menu at an element (ARIA menu pattern): arrows move, Enter chooses, Escape or a click outside closes. It is
 * drawn on the page itself, so no scrolling box cuts it off, and it stays inside the window: above the element or to
 * the left of it when there is no room below or to the right.
 */
export function TreeMenu({
  anchor,
  items,
  label,
  onClose,
  heading,
  testId = 'tree-menu',
}: {
  anchor: () => Element | null;
  items: MenuItem[];
  label: string;
  onClose: (refocus: boolean) => void;
  /** A question above the items, for a small choice at a button. */
  heading?: string;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; maxHeight: number }>();
  const close = useRef(onClose);
  close.current = onClose;
  const find = useRef(anchor);
  find.current = anchor;

  useLayoutEffect(() => {
    const place = () => {
      const menu = ref.current;
      const el = find.current();
      if (!menu || !el) return;
      const a = el.getBoundingClientRect();
      const width = menu.offsetWidth;
      const height = menu.scrollHeight;
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const below = vh - a.bottom - GAP - EDGE;
      const above = a.top - GAP - EDGE;
      const up = height > below && above > below;
      const maxHeight = Math.max(80, up ? above : below);
      const left = a.left + width > vw - EDGE ? a.right - width : a.left;
      const next = {
        left: Math.max(EDGE, Math.min(left, vw - width - EDGE)),
        top: up ? a.top - GAP - Math.min(height, maxHeight) : a.bottom + GAP,
        maxHeight,
      };
      setAt((prev) => (prev && prev.left === next.left && prev.top === next.top && prev.maxHeight === next.maxHeight ? prev : next));
    };
    place();
    // the tree scrolls the selected move into view just as the menu opens: the menu goes along
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  });

  const enabled = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
  const placed = at !== undefined;
  useEffect(() => {
    if (placed) enabled()[0]?.focus({ preventScroll: true });
  }, [placed]);

  useEffect(() => {
    const outside = (e: Event) => {
      const t = e.target as Element;
      if (!ref.current?.contains(t) && !t.closest('[data-menu-trigger]')) close.current(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, []);

  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation(); // the keys are the menu's, not the page's shortcuts
    const list = enabled();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: (i + 1) % list.length, ArrowUp: (i - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      list[to]?.focus({ preventScroll: true });
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      close.current(true);
    }
  };

  return createPortal(
    <div
      ref={ref}
      className="tree-menu"
      role="menu"
      aria-label={label}
      style={at ?? { left: 0, top: 0, visibility: 'hidden' }}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
      data-testid={testId}
    >
      {heading && (
        <p className="menu-heading" role="none">
          {heading}
        </p>
      )}
      {items.map((item) => (
        <div key={item.testId} role="none" className={item.separated ? 'separated' : undefined}>
          <button type="button" role="menuitem" tabIndex={-1} className={item.danger ? 'danger' : undefined} disabled={item.disabled} onClick={item.run} data-testid={item.testId}>
            {item.label}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

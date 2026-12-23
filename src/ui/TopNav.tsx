import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { placeMenu } from '../core/menuPlacement';
import { NAV_ORDER, fitNav, navFor } from '../core/navLayout';
import type { NavFit, NavName } from '../core/navLayout';
import type { Route } from './routes';
import { useApp } from './app';
import { tip } from './tip';

const LABEL: Record<NavName, 'navHome' | 'navRepertoire' | 'navAnalysis' | 'navPlay' | 'navGames' | 'navAdd' | 'navProblems'> = {
  home: 'navHome',
  repertoire: 'navRepertoire',
  analysis: 'navAnalysis',
  play: 'navPlay',
  games: 'navGames',
  add: 'navAdd',
  problems: 'navProblems',
};

/**
 * The menu of the top bar: one line, always. The items that do not fit move into a "More" menu, the least used first.
 * The natural width of each item is measured in a hidden copy, so the choice does not depend on what is drawn.
 * The Back button (there when `onBack` is) belongs to the same choice: it becomes an icon before any item moves.
 */
export function TopNav({ onBack }: { onBack?: () => void }) {
  const { t, route, go } = useApp();
  const navRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<NavFit | undefined>();
  // the width the choice was made for: when it is the width the menu has now, the choice is up to date
  const [fitWidth, setFitWidth] = useState<number | undefined>();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const hasBack = !!onBack;
  const labels = NAV_ORDER.map((n) => t(LABEL[n])).join('|');

  useLayoutEffect(() => {
    const nav = navRef.current;
    const measure = measureRef.current;
    if (!nav || !measure) return;
    const compute = () => {
      const widths: Partial<Record<NavName, number>> = {};
      for (const el of Array.from(measure.querySelectorAll<HTMLElement>('[data-nav]'))) widths[el.dataset.nav as NavName] = el.offsetWidth;
      const more = measure.querySelector<HTMLElement>('[data-nav-more]')?.offsetWidth ?? 0;
      const gap = parseFloat(getComputedStyle(nav).columnGap || '0') || 0;
      // what "Back" gives back as an icon; the room is counted as beside its full form, so the choice does not
      // depend on the form it has now
      const size = (form: string) => measure.querySelector<HTMLElement>(`[data-back-measure="${form}"]`)?.offsetWidth ?? 0;
      const back = backRef.current;
      const saving = back ? size('full') - size('icon') : 0;
      const available = nav.clientWidth - (back?.classList.contains('compact') ? saving : 0);
      const next = fitNav(widths, available, more, gap, NAV_ORDER, saving);
      setFit((prev) => (prev && prev.visible.join() === next.visible.join() && prev.compactBack === next.compactBack ? prev : next));
      setFitWidth(nav.clientWidth);
    };
    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(nav);
    void document.fonts?.ready.then(compute);
    return () => observer.disconnect();
  }, [labels, hasBack]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('click', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  // the menu is measured as it is, and placed so that all of it is inside the window (see placeMenu)
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    const place = () => {
      const more = menu.parentElement!.getBoundingClientRect();
      menu.style.maxWidth = '';
      const { left, maxWidth } = placeMenu(more.right, menu.offsetWidth, document.documentElement.clientWidth);
      menu.style.maxWidth = `${maxWidth}px`;
      menu.style.left = `${left - more.left}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, fit]);

  const current = navFor(route.name);
  // the label keeps room for its bold form, so no item changes width when it becomes the current one
  const label = (text: string) => (
    <span className="nav-label" data-label={text}>
      {text}
    </span>
  );
  const item = (name: NavName, role?: 'menuitem') => (
    <button key={name} role={role} className={`nav-item ${current === name ? 'active' : ''}`} aria-current={current === name ? 'page' : undefined} onClick={() => go({ name } as Route)} data-testid={`nav-${name}`}>
      {label(t(LABEL[name]))}
    </button>
  );
  const visible = fit?.visible ?? [...NAV_ORDER];
  const overflow = fit?.overflow ?? [];
  const moreActive = overflow.some((n) => n === current);

  const compact = !!fit?.compactBack;
  const backContent = (
    <>
      <span aria-hidden="true">←</span>
      <span className="back-text"> {t('back')}</span>
    </>
  );

  return (
    <>
      <nav ref={navRef} className={fit ? '' : 'measuring'} data-fit={fit ? 'ready' : 'measuring'} data-fit-width={fitWidth} data-overflow={overflow.length}>
        {visible.map((n) => item(n))}
        {overflow.length > 0 && (
          <div className="more">
            <button
              className={`nav-item ${moreActive ? 'active' : ''}`}
              aria-haspopup="menu"
              // not "page": the current item itself is inside the menu
              aria-current={moreActive ? 'true' : undefined}
              aria-expanded={open}
              onClick={(e) => {
                e.stopPropagation();
                setOpen((v) => !v);
              }}
              data-testid="nav-more"
            >
              {label(`${t('navMore')} ▾`)}
            </button>
            {open && (
              <div ref={menuRef} className="more-menu" role="menu" data-testid="nav-more-menu">
                {overflow.map((n) => item(n, 'menuitem'))}
              </div>
            )}
          </div>
        )}
        <div className="nav-measure" ref={measureRef} aria-hidden="true" {...{ inert: true }}>
          {NAV_ORDER.map((n) => (
            <span key={n} className="nav-item" data-nav={n}>
              {label(t(LABEL[n]))}
            </span>
          ))}
          <span className="nav-item" data-nav-more>
            {label(`${t('navMore')} ▾`)}
          </span>
          <span className="btn ghost back" data-back-measure="full">
            {backContent}
          </span>
          <span className="btn ghost back compact" data-back-measure="icon">
            {backContent}
          </span>
        </div>
      </nav>
      {onBack && (
        <button ref={backRef} className={`btn ghost back ${compact ? 'compact' : ''}`} onClick={onBack} aria-label={t('back')} {...tip(t(compact ? 'back' : 'tipBack'))} data-testid="back">
          {backContent}
        </button>
      )}
    </>
  );
}

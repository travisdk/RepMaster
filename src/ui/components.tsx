import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { TreeMenu } from './TreeMenu';
import { whereAmI } from '../core/catalog';
import type { WhereAmI } from '../core/catalog';
import type { CatalogOpening } from '../core/types';
import { openExternal } from '../data/http';
import { useApp } from './app';
import { SanText } from './SanText';
import { Board } from './Board';

/** The wastebasket on the buttons that delete something. The button names itself with aria-label and title. */
export function TrashIcon() {
  return (
    <svg className="trash-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 5v6m4-6v6" />
    </svg>
  );
}

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      className={className ?? 'link'}
      onClick={(e) => {
        e.preventDefault();
        void openExternal(href);
      }}
    >
      {children}
    </a>
  );
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const pct = Math.max(0, Math.min(1, value));
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="progress-fill" style={{ width: `${pct * 100}%` }} />
    </div>
  );
}

/**
 * "You are in: Caro-Kann Defense: Advance Variation (B12)" for the current position(s). Before the first move it says
 * "Starting position"; in a position without a name of its own it keeps the last known opening and says after which
 * move the name belongs ("after 2.Bf4"); with no known opening on the way it says "Not a named opening".
 */
export function YouAreIn({ fens, opening }: { fens?: string[]; opening?: CatalogOpening }) {
  const { catalog, t, settings } = useApp();
  const where: WhereAmI = opening ? { kind: 'known', opening, earlier: false } : whereAmI(catalog, fens ?? []);
  return (
    <div className="you-are-in" data-testid="you-are-in" data-where={where.kind === 'known' && where.earlier ? 'earlier' : where.kind}>
      <span className="label">{t('youAreIn')}</span>
      <span className="name">{where.kind === 'start' ? t('startingPosition') : where.kind === 'none' ? t('notNamedOpening') : where.opening.name}</span>
      {where.kind === 'known' && <span className="eco">{where.opening.eco}</span>}
      {where.kind === 'known' && where.after && (
        <span className="after-move" data-testid="named-after">
          · {t('namedAfter')} {where.after.number}
          <SanText san={where.after.san} notation={settings.moveNotation} />
        </span>
      )}
    </div>
  );
}

export function MiniBoard({ fen, orientation }: { fen: string; orientation: 'white' | 'black' }) {
  return <Board fen={fen} orientation={orientation} mini className="mini" />;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

/** A button in the page head. When they do not all fit beside the title, they move into a "More" menu. */
export interface PageAction {
  label: string;
  testId: string;
  run: () => void;
  disabled?: boolean;
  pressed?: boolean;
  className?: string;
}

/** Where the page was come from, when that belongs to what is shown ("Back to the master games"). */
export interface PageBack {
  label: string;
  testId: string;
  run: () => void;
}

/** The line under the title: one line, cut off with "…" and given in full as its tooltip when it does not fit. */
function Subtitle({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth) el.title = el.textContent ?? '';
    else el.removeAttribute('title');
  };
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    if (!ref.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(fit);
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="subtitle">
      {children}
    </div>
  );
}

/**
 * The buttons beside the title. A hidden row holds their texts, to see whether they fit; it is drawn from attributes, so
 * that no text is on the page twice.
 */
function PageActions({ title, items, before }: { title: string; items: PageAction[]; before?: ReactNode }) {
  const { t } = useApp();
  const box = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const extra = useRef<HTMLSpanElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const fit = () => {
    const head = box.current?.parentElement;
    const row = measure.current;
    if (!head || !row || head.clientWidth === 0) return;
    const [name, ...buttons] = Array.from(row.children) as HTMLElement[];
    const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
    const need = buttons.reduce((w, b) => w + b.offsetWidth + gap, extra.current?.offsetWidth ?? 0);
    // the title keeps its own width, up to half of the head; then it may wrap
    setCollapsed(need > head.clientWidth - Math.min(name?.offsetWidth ?? 0, head.clientWidth / 2) - 16);
  };
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const head = box.current?.parentElement;
    if (!head || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(fit);
    ro.observe(head);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="page-actions" ref={box}>
      <div className="page-measure" ref={measure} aria-hidden="true">
        <span className="page-measure-title" data-label={title} />
        {items.map((a) => (
          <span key={a.testId} className={`btn ghost small ${a.className ?? ''}`} data-label={a.label} />
        ))}
      </div>
      {before && <span ref={extra}>{before}</span>}
      {!collapsed ? (
        items.map((a) => (
          <button key={a.testId} type="button" className={`btn ghost small ${a.className ?? ''}`} onClick={a.run} disabled={a.disabled} aria-pressed={a.pressed} data-testid={a.testId}>
            {a.label}
          </button>
        ))
      ) : (
        <button type="button" className="btn ghost small" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} data-menu-trigger data-testid="page-more">
          {t('navMore')} ▾
        </button>
      )}
      {collapsed && open && (
        <TreeMenu
          anchor={() => box.current?.querySelector('[data-testid="page-more"]') ?? null}
          label={t('navMore')}
          items={items.map((a) => ({ label: a.label, testId: a.testId, disabled: a.disabled, run: () => { setOpen(false); a.run(); } }))}
          onClose={(refocus) => {
            setOpen(false);
            if (refocus) box.current?.querySelector<HTMLElement>('[data-testid="page-more"]')?.focus();
          }}
        />
      )}
    </div>
  );
}

/**
 * The head and body of a page. `actions` stand beside the title as they are; `menu` are buttons that may move into
 * "More"; `back` is a small link above the title.
 */
export function Page({ title, subtitle, children, actions, menu, back }: { title: string; subtitle?: ReactNode; children: ReactNode; actions?: ReactNode; menu?: PageAction[]; back?: PageBack }) {
  return (
    <main className="page">
      <header className="page-head">
        <div className="page-title">
          {back && (
            <button type="button" className="link-button page-back" onClick={back.run} data-testid={back.testId}>
              ← {back.label}
            </button>
          )}
          <h1>{title}</h1>
          {subtitle && <Subtitle>{subtitle}</Subtitle>}
        </div>
        {menu ? <PageActions title={title} items={menu} before={actions} /> : actions && <div className="page-actions">{actions}</div>}
      </header>
      {children}
    </main>
  );
}

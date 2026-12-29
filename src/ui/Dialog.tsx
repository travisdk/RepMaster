import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from './app';
import { usePageShown } from './keepAlive';

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/**
 * The control that was last pressed with the mouse, a finger or a key: focus goes back to it. WebKit does not focus a
 * button on click, so the focused element alone does not tell. Presses in a menu or a dialog do not count, so that the
 * button that opened the menu is the one gone back to.
 */
let pressed: HTMLElement | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener(
    'click',
    (e) => {
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>('button, a[href], input, select, summary') : null;
      if (el && !el.closest('[role="dialog"], [role="menu"]')) pressed = el;
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (!(e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]'))) pressed = null;
    },
    true,
  );
}

/** The open dialogs, the topmost last: only it answers the keys. */
const open: HTMLElement[] = [];

export interface DialogProps {
  title: string;
  /** Closes the dialog; nothing it holds is saved. */
  onClose: () => void;
  children: ReactNode;
  testId: string;
  /** The buttons after Cancel, the main one last (it ends up on the right). */
  actions?: ReactNode;
  /** The Cancel button: its test id and words, or false for a dialog whose content has its own. */
  cancel?: false | { testId?: string; label?: string };
  /** Something is typed or chosen that would be lost: Escape, ✕ and a press outside ask first. */
  dirty?: boolean;
  /** Work is under way: the dialog cannot be closed. */
  locked?: boolean;
  /** Makes the dialog a form: Enter in a field does what the main button does. */
  onSubmit?: () => void;
  /** Where the focus goes when the button that opened the dialog is gone. */
  returnTo?: () => HTMLElement | null;
  wide?: boolean;
}

/** A modal dialog over the page; a sheet from the bottom on a narrow window. It goes when its page is left. */
export function Dialog(props: DialogProps) {
  const shown = usePageShown();
  const close = useRef(props.onClose);
  close.current = props.onClose;
  // a page that is kept while another is shown must not leave its dialog over that one
  useEffect(() => {
    if (!shown) close.current();
  }, [shown]);
  return shown ? <Modal {...props} /> : null;
}

function Modal({ title, onClose, children, testId, actions, cancel, dirty, locked, onSubmit, returnTo, wide }: DialogProps) {
  const { t } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [asking, setAsking] = useState(false);
  const downOutside = useRef(false);
  const [opener] = useState(() => pressed ?? (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null));

  const request = () => {
    if (locked) return;
    if (dirty && !asking) setAsking(true);
    else if (!dirty) onClose();
  };
  const onEscape = useRef(request);
  onEscape.current = () => (asking ? setAsking(false) : request());
  const back = useRef(returnTo);
  back.current = returnTo;

  useEffect(() => {
    const el = ref.current!;
    open.push(el);
    document.documentElement.classList.add('dialog-open');
    const first =
      el.querySelector<HTMLElement>('[data-autofocus]') ??
      el.querySelector<HTMLElement>('.dialog-body :is(input, textarea, select):not(:disabled)') ??
      el.querySelector<HTMLElement>('[data-dialog-cancel]') ??
      el.querySelector<HTMLElement>(`.dialog-body :is(${FOCUSABLE})`) ??
      el;
    first.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (open.at(-1) !== el) return;
      e.stopPropagation(); // the keys are the dialog's, not the page's shortcuts
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        onEscape.current();
      } else if (e.key === 'Tab') {
        const list = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.getClientRects().length > 0);
        const i = list.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        list[i < 0 ? 0 : (i + (e.shiftKey ? -1 : 1) + list.length) % list.length]?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      open.splice(open.indexOf(el), 1);
      if (open.length === 0) document.documentElement.classList.remove('dialog-open');
      const target = opener?.isConnected ? opener : back.current?.();
      target?.focus({ preventScroll: true });
    };
  }, [opener]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onSubmit?.();
  };

  const content = (
    <>
      <div className="dialog-body">{children}</div>
      {asking ? (
        <div className="dialog-actions" role="alert" data-testid="dialog-discard-ask">
          <span>{t('discardAsk')}</span>
          <button type="button" className="btn ghost" onClick={() => setAsking(false)} data-testid="dialog-keep" autoFocus>
            {t('keepEditing')}
          </button>
          <button type="button" className="btn danger" onClick={onClose} data-testid="dialog-discard">
            {t('discard')}
          </button>
        </div>
      ) : (
        (cancel !== false || actions) && (
          <div className="dialog-actions">
            {cancel !== false && (
              <button type="button" className="btn ghost" onClick={onClose} disabled={locked} data-testid={cancel?.testId ?? 'dialog-cancel'} data-dialog-cancel>
                {cancel?.label ?? t('cancel')}
              </button>
            )}
            {actions}
          </div>
        )
      )}
    </>
  );

  return createPortal(
    <div
      className="dialog-backdrop"
      data-testid="dialog-backdrop"
      onPointerDown={(e) => (downOutside.current = e.target === e.currentTarget)}
      // a portal's events still travel up the React tree: nothing around the button that opened it must take them
      onClick={(e) => {
        e.stopPropagation();
        if (downOutside.current && e.target === e.currentTarget) request();
      }}
    >
      <div ref={ref} className={`dialog${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-testid={testId}>
        <div className="dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="dialog-close" onClick={request} disabled={locked} aria-label={t('close')} data-testid="dialog-x">
            ✕
          </button>
        </div>
        {onSubmit ? <form onSubmit={submit}>{content}</form> : content}
      </div>
    </div>,
    document.body,
  );
}

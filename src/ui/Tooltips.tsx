import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { placeTooltip } from '../core/tooltipPlacement';
import type { Placement } from '../core/tooltipPlacement';

export const TIP_DELAY_MS = 500;
const ID = 'app-tooltip';

/**
 * The one tooltip of the app, for every element with `data-tip` (see tip.ts). It shows after a moment's hover and at once
 * on keyboard focus, and goes away when the pointer or the focus leaves, on Escape or any key, on a click and on scroll.
 * Not on touch screens. It also stops clicks on buttons that are off with `aria-disabled`, with tooltips on or off.
 */
export function Tooltips({ enabled }: { enabled: boolean }) {
  const [shown, setShown] = useState<{ target: HTMLElement; text: string } | undefined>();
  const [place, setPlace] = useState<Placement | undefined>();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const block = (e: MouseEvent) => {
      if (!(e.target as Element | null)?.closest?.('[aria-disabled="true"]')) return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('click', block, true);
    return () => document.removeEventListener('click', block, true);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let over: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      clearTimeout(timer);
      setShown(undefined);
    };
    const show = (target: HTMLElement) => {
      const text = target.dataset.tip;
      if (text && target.isConnected) setShown({ target, text });
    };
    const tipped = (node: EventTarget | null) => (node as Element | null)?.closest?.<HTMLElement>('[data-tip]') ?? null;
    const touch = () => window.matchMedia('(pointer: coarse)').matches;

    const onOver = (e: PointerEvent) => {
      const target = tipped(e.target);
      if (target === over) return;
      over = target;
      hide();
      if (target && e.pointerType !== 'touch' && !touch()) timer = setTimeout(() => show(target), TIP_DELAY_MS);
    };
    const onLeaveWindow = (e: PointerEvent) => {
      if (e.relatedTarget) return;
      over = null;
      hide();
    };
    const onFocus = (e: FocusEvent) => {
      const target = tipped(e.target);
      hide();
      // only the focus the keyboard gave: a click focuses too
      if (target && !touch() && (e.target as Element).matches(':focus-visible')) show(target);
    };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onLeaveWindow);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('click', hide, true);
    document.addEventListener('keydown', hide, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onLeaveWindow);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('click', hide, true);
      document.removeEventListener('keydown', hide, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [enabled]);

  useLayoutEffect(() => {
    if (!shown || !box.current) return setPlace(undefined);
    const { target } = shown;
    const tipBox = box.current.getBoundingClientRect();
    setPlace(placeTooltip(target.getBoundingClientRect(), tipBox, { width: document.documentElement.clientWidth, height: window.innerHeight }));
    const before = target.getAttribute('aria-describedby');
    target.setAttribute('aria-describedby', before ? `${before} ${ID}` : ID);
    return () => {
      if (before) target.setAttribute('aria-describedby', before);
      else target.removeAttribute('aria-describedby');
    };
  }, [shown]);

  if (!shown) return null;
  return (
    <div ref={box} id={ID} role="tooltip" className="tooltip" data-side={place?.side} style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: 'hidden' }}>
      {shown.text}
    </div>
  );
}

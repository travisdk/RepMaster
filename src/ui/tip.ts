/** Spread on an element to give it a tooltip. The tooltip itself is drawn by <Tooltips/>. */
export const tip = (text: string) => ({ 'data-tip': text });

/**
 * For a button that can be off: when it is, the tooltip says why and what it takes. It is marked with aria-disabled and
 * not `disabled`, so that it can still be hovered and focused; <Tooltips/> stops its clicks.
 */
export const tipOff = (off: boolean, why: string, text?: string) =>
  off ? { 'aria-disabled': true, 'data-tip': why } : text ? { 'data-tip': text } : {};

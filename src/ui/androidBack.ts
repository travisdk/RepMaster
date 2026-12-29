/** A menu or a question that lies over the page. */
const LAYERS = '[role="menu"], [role="alertdialog"], [role="dialog"]';

const openLayer = (): HTMLElement | undefined => Array.from(document.querySelectorAll<HTMLElement>(LAYERS)).find((el) => el.getClientRects().length > 0);

// the menu or question the last press sent Escape to
let escaped: HTMLElement | undefined;

/**
 * Android's back button or gesture: first closes an open menu or question (as Escape does), then goes back a page.
 * False: there was nothing to go back from, and the app is put away. The Android side calls it (MainActivity.kt).
 */
export function handleBack(canGoBack: boolean, back: () => void): boolean {
  const layer = openLayer();
  // some questions have no Escape of their own: still there at the next press, the page goes back instead
  // a dialog that asks before it discards stays: the next press answers it, the page behind is never left
  if (layer && (layer !== escaped || layer.getAttribute('aria-modal') === 'true')) {
    escaped = layer;
    const focused = document.activeElement;
    const target = focused instanceof HTMLElement && layer.contains(focused) ? focused : layer;
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return true;
  }
  escaped = undefined;
  if (!canGoBack) return false;
  back();
  return true;
}

declare global {
  interface Window {
    __repmasterBack?: () => boolean;
    /** Given to the page by the Android app: the colour of the system's bars follows the app's theme. */
    RepMasterAndroid?: { setDark(dark: boolean): void; keepScreenOn?(on: boolean): void };
  }
}

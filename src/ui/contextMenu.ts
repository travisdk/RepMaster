/**
 * The browser's own right-click menu (Reload, Inspect Element and so on) has no place in the app. One handler on the
 * document takes it away everywhere, except where it is how the user copies and pastes: in text fields, in editable
 * text, and on text that is marked. Places with a menu of their own (the repertoire tree) open theirs.
 */
const TEXT_FIELD = 'textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"], [type="reset"], [type="file"], [type="color"]), [contenteditable]:not([contenteditable="false"])';

export function keepsNativeMenu(target: EventTarget | null, selection: string): boolean {
  if (selection.trim() !== '') return true;
  return target instanceof Element && target.closest(TEXT_FIELD) !== null;
}

/** Whether the point is on the marked text (on one of the boxes it covers). */
function onMarking(selection: Selection, x: number, y: number): boolean {
  for (let i = 0; i < selection.rangeCount; i++) {
    for (const r of Array.from(selection.getRangeAt(i).getClientRects())) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
    }
  }
  return false;
}

export function installContextMenuGuard(doc: Document = document): void {
  /**
   * The text that was marked under the pointer when the right button went down. WebKit can drop the marking with that
   * press, before "contextmenu" arrives, so it has to be read here. Undefined: no press (the menu key, say).
   */
  let pressed: string | undefined;
  doc.addEventListener(
    'pointerdown',
    (e) => {
      const selection = e.button === 2 ? doc.getSelection() : null;
      pressed = e.button !== 2 ? undefined : selection && onMarking(selection, e.clientX, e.clientY) ? selection.toString() : '';
    },
    true,
  );
  doc.addEventListener('contextmenu', (e) => {
    const marked = pressed ?? doc.getSelection()?.toString() ?? '';
    pressed = undefined;
    if (!keepsNativeMenu(e.target, marked)) e.preventDefault();
  });
}

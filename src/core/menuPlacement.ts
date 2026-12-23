/** The least room between a menu and the window's left and right edge (px). */
export const MENU_MARGIN = 8;

/**
 * Where a menu under a button goes, sideways, in the window's coordinates: its right edge at the button's right edge,
 * then moved as far as it takes to stay inside the window. A menu wider than the window allows gets `maxWidth` (and
 * its texts break into lines).
 */
export function placeMenu(buttonRight: number, menuWidth: number, windowWidth: number, margin = MENU_MARGIN): { left: number; maxWidth: number } {
  const maxWidth = Math.max(0, windowWidth - 2 * margin);
  const width = Math.min(menuWidth, maxWidth);
  const left = Math.min(Math.max(buttonRight - width, margin), windowWidth - margin - width);
  return { left, maxWidth };
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Placement {
  left: number;
  top: number;
  side: 'above' | 'below';
}

/** Between the element and its tooltip, and the least distance from the tooltip to the edge of the window. */
export const TIP_GAP = 8;
export const TIP_MARGIN = 6;

/**
 * Where a tooltip goes: centred above its element, or below it when there is no room above, and always inside the window.
 * When neither side has room it takes the larger one and is pushed into the window.
 */
export function placeTooltip(anchor: Box, tip: Size, view: Size): Placement {
  const clamp = (value: number, size: number, room: number) => Math.max(TIP_MARGIN, Math.min(value, room - size - TIP_MARGIN));
  const roomAbove = anchor.top - TIP_GAP - TIP_MARGIN;
  const roomBelow = view.height - (anchor.top + anchor.height) - TIP_GAP - TIP_MARGIN;
  const side = tip.height <= roomAbove || (tip.height > roomBelow && roomAbove >= roomBelow) ? 'above' : 'below';
  const top = side === 'above' ? anchor.top - TIP_GAP - tip.height : anchor.top + anchor.height + TIP_GAP;
  return {
    left: clamp(anchor.left + anchor.width / 2 - tip.width / 2, tip.width, view.width),
    top: clamp(top, tip.height, view.height),
    side,
  };
}

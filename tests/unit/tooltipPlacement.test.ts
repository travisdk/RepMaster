import { describe, expect, it } from 'vitest';
import { TIP_GAP, TIP_MARGIN, placeTooltip } from '../../src/core/tooltipPlacement';

const view = { width: 1000, height: 700 };
const tip = { width: 200, height: 30 };
const button = (left: number, top: number) => ({ left, top, width: 40, height: 40 });

describe('placeTooltip', () => {
  it('stands centred above the element', () => {
    expect(placeTooltip(button(480, 300), tip, view)).toEqual({ left: 400, top: 300 - TIP_GAP - 30, side: 'above' });
  });
  it('goes below when there is no room above, as in the top bar', () => {
    expect(placeTooltip(button(480, 10), tip, view)).toEqual({ left: 400, top: 50 + TIP_GAP, side: 'below' });
  });
  it('stays inside the window at the left and right edges', () => {
    expect(placeTooltip(button(0, 300), tip, view).left).toBe(TIP_MARGIN);
    expect(placeTooltip(button(960, 300), tip, view).left).toBe(1000 - 200 - TIP_MARGIN);
  });
  it('takes the larger side and stays inside when neither has room', () => {
    const p = placeTooltip(button(480, 20), { width: 200, height: 80 }, { width: 1000, height: 90 });
    expect(p.side).toBe('below');
    expect(p.top).toBeGreaterThanOrEqual(0);
    expect(p.top + 80).toBeLessThanOrEqual(90);
  });
});

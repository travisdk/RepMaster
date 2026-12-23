import { describe, expect, it } from 'vitest';
import { placeMenu } from '../../src/core/menuPlacement';

describe('placing the "More" menu', () => {
  for (const width of [320, 360, 390, 600, 1280]) {
    it(`stays 8 px inside a window of ${width} px wherever the button is`, () => {
      for (const menu of [176, 220, width]) {
        for (let right = 0; right <= width; right += 10) {
          const { left, maxWidth } = placeMenu(right, menu, width);
          const shown = Math.min(menu, maxWidth);
          expect(left).toBeGreaterThanOrEqual(8);
          expect(left + shown).toBeLessThanOrEqual(width - 8);
        }
      }
    });
  }

  it('ends where the button ends when there is room', () => {
    expect(placeMenu(600, 176, 1280).left).toBe(424);
    expect(placeMenu(330, 176, 390).left).toBe(154);
  });

  it('is moved in from the left edge and from the right edge', () => {
    expect(placeMenu(132, 176, 320).left).toBe(8);
    expect(placeMenu(390, 176, 390).left).toBe(206);
  });

  it('is narrowed when it is wider than the window allows', () => {
    expect(placeMenu(200, 500, 320)).toEqual({ left: 8, maxWidth: 304 });
  });
});

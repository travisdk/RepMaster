import { describe, expect, it } from 'vitest';
import { MIN_SEGMENT_PX, compactCount, showsShare } from '../../src/core/outcomeBar';

describe('the number inside a segment of an outcome bar', () => {
  it('is shown only when the segment is wide enough for it', () => {
    expect(showsShare(12, 300)).toBe(true); // exactly 36 px
    expect((300 * 12) / 100).toBe(MIN_SEGMENT_PX);
    expect(showsShare(11, 300)).toBe(false);
    expect(showsShare(5, 400)).toBe(false);
    expect(showsShare(51, 400)).toBe(true);
  });
  it('depends on the width of the bar, not only on the share', () => {
    expect(showsShare(20, 100)).toBe(false);
    expect(showsShare(20, 200)).toBe(true);
  });
  it('is not shown before the bar has a width, or for a result that never happened', () => {
    expect(showsShare(100, 0)).toBe(false);
    expect(showsShare(0, 1000)).toBe(false);
  });
});

it('a number of games is written in a few characters', () => {
  expect(compactCount(940, 'en')).toBe('940');
  expect(compactCount(12_432, 'en')).toBe('12.4k');
  expect(compactCount(12_432, 'da')).toBe('12,4k');
  expect(compactCount(2000, 'en')).toBe('2k');
  expect(compactCount(999_999, 'en')).toBe('1M');
  expect(compactCount(3_250_000, 'en')).toBe('3.3M');
});

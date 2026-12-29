import { describe, expect, it } from 'vitest';
import { RANK_OPACITY, RANK_WIDTH, SPREAD, arrowEnds, arrowsSvg, engineArrows } from '../../src/core/engineArrows';

const m = (s: string) => ({ orig: s.slice(0, 2), dest: s.slice(2, 4) });
const byRank = (moves: string[], focus?: number) => engineArrows(moves.map(m), 'all', focus).sort((a, b) => a.rank - b.rank);

describe('the arrows of the suggestions', () => {
  it('get thinner and fainter with the rank, the best drawn on top', () => {
    const arrows = engineArrows(['e2e4', 'd2d4', 'g1f3'].map(m), 'all');
    expect(arrows.map((a) => a.rank)).toEqual([2, 1, 0]);
    expect(byRank(['e2e4', 'd2d4', 'g1f3']).map((a) => [a.width, a.opacity, a.offset])).toEqual([0, 1, 2].map((i) => [RANK_WIDTH[i], RANK_OPACITY[i], 0]));
  });

  it('are moved apart when they start in the same square, clear of each other', () => {
    const [a, b] = byRank(['e7e5', 'e7e6']);
    expect(Math.abs(a!.offset - b!.offset)).toBeCloseTo(SPREAD);
    expect(SPREAD).toBeGreaterThan((a!.width + b!.width) / 2);
    for (const side of ['white', 'black'] as const) expect(Math.abs(arrowEnds(a!, side).from[0] - arrowEnds(b!, side).from[0])).toBeCloseTo(SPREAD);
  });

  it('are moved apart when one lies along another, also when they point opposite ways', () => {
    for (const moves of [['d1d5', 'd3d7'], ['a1a5', 'a5a2']]) {
      const [a, b] = byRank(moves);
      const gap = arrowEnds(a!, 'white').from[0] - (moves[1] === 'a5a2' ? arrowEnds(b!, 'white').to[0] : arrowEnds(b!, 'white').from[0]);
      expect(Math.abs(gap), moves.join()).toBeCloseTo(SPREAD);
    }
  });

  it('stay where they are when they only cross or share a destination', () => {
    for (const moves of [['b1c3', 'c2c4'], ['g1f3', 'f2f3'], ['e2e4', 'e7e5']]) expect(byRank(moves).map((a) => a.offset), moves.join()).toEqual([0, 0]);
  });

  it('draw the same move once, and as many as the choice says', () => {
    expect(byRank(['e2e4', 'e2e4', 'd2d4']).map((a) => a.rank)).toEqual([0, 2]);
    expect(engineArrows(['e2e4', 'd2d4'].map(m), 'best').map((a) => a.rank)).toEqual([0]);
    expect(engineArrows(['e2e4'].map(m), 'none')).toEqual([]);
  });

  it('bring the one pointed at to full strength, wider and on top, and dim the others', () => {
    const arrows = engineArrows(['e2e4', 'd2d4', 'g1f3'].map(m), 'all', 1);
    const [best, second] = byRank(['e2e4', 'd2d4', 'g1f3'], 1);
    expect(arrows.at(-1)!.rank).toBe(1);
    expect(second!.opacity).toBe(1);
    expect(second!.width).toBeGreaterThan(RANK_WIDTH[1]);
    expect(best!.opacity).toBeLessThan(RANK_OPACITY[0]);
  });

  it('are written from the a1 square, with the board turned too', () => {
    const [a] = engineArrows([m('a1a2')], 'all');
    expect(arrowsSvg([a!], 'white')).toContain('data-mid="0.5,7.5 0.5,6.5"');
    expect(arrowsSvg([a!], 'black')).toContain('data-mid="7.5,0.5 7.5,1.5"');
    expect(arrowsSvg([a!], 'white')).toMatch(/d="M[\d.]+,50L/);
  });
});

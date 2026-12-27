import { describe, expect, it } from 'vitest';
import { parseChapters } from '../../src/core/pgn';
import { applySideForAll, canImport, commonSide, includeAll, isMixed, isPlayable, prepareCandidates } from '../../src/data/importer';
import { realCatalog } from './helpers';

const chapter = (name: string, moves: string, orientation?: string) => `[Event "${name}"]\n${orientation ? `[Orientation "${orientation}"]\n` : ''}\n${moves} *\n`;
const candidates = () =>
  prepareCandidates(
    realCatalog(),
    parseChapters([chapter('a', '1. e4 e5 2. Nf3', 'black'), chapter('b', '1. d4 d5 2. c4', 'white'), chapter('c', '1. e4 c6 2. d4 d5'), chapter('empty', '')].join('\n')),
  );

describe('one choice of side for all chapters', () => {
  it('sets every chapter, and is then enough to import', () => {
    const cands = candidates();
    expect(canImport(cands)).toBe(false);
    const black = applySideForAll(cands, 'black');
    expect(black.map((c) => c.color)).toEqual(['black', 'black', 'black', 'black']);
    expect(canImport(black)).toBe(true);
    expect(commonSide(black)).toBe('black');
    expect(isMixed(black, 'black')).toBe(false);
  });

  it('"as the author wrote them" takes the study side, else the suggestion, else White', () => {
    const cands = candidates();
    const mine = applySideForAll(cands, 'author');
    expect(mine.slice(0, 2).map((c) => c.color)).toEqual(['black', 'white']);
    expect(mine[2]!.color).toBe(cands[2]!.suggested); // the Caro-Kann: Black
    expect(mine[2]!.color).toBe('black');
    expect(mine[3]!.color).toBe('white');
    expect(isMixed(mine, 'author')).toBe(false);
    expect(commonSide(mine)).toBeNull();
    expect(canImport(mine)).toBe(true);
  });

  it('is mixed when a picked chapter is changed, not when a left out one is', () => {
    const black = applySideForAll(candidates(), 'black');
    const changed = black.map((c, i) => (i === 0 ? { ...c, color: 'white' as const } : c));
    expect(isMixed(changed, 'black')).toBe(true);
    expect(isMixed(changed.map((c, i) => (i === 0 ? { ...c, include: false } : c)), 'black')).toBe(false);
    expect(isMixed(changed, null)).toBe(false);
  });

  it('picks all chapters with moves, or none', () => {
    const cands = candidates();
    expect(cands.map(isPlayable)).toEqual([true, true, true, false]);
    const none = includeAll(applySideForAll(cands, 'white'), false);
    expect(none.every((c) => !c.include)).toBe(true);
    expect(canImport(none)).toBe(false);
    expect(includeAll(none, true).map((c) => c.include)).toEqual([true, true, true, false]);
  });
});

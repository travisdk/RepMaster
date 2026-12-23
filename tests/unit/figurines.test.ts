import { describe, expect, it } from 'vitest';
import { moveTokens, sanSegments } from '../../src/core/figurines';

const text = (san: string, notation: 'letters' | 'symbols') =>
  sanSegments(san, notation)
    .map((s) => ('symbol' in s ? s.symbol : s.text))
    .join('');

describe('sanSegments', () => {
  it('letters: the move is one plain text segment', () => {
    expect(sanSegments('Nf3', 'letters')).toEqual([{ text: 'Nf3' }]);
    expect(text('Qxd5+', 'letters')).toBe('Qxd5+');
  });
  it('symbols: the leading piece letter becomes a symbol, the rest stays text', () => {
    expect(sanSegments('Nf3', 'symbols')).toEqual([{ symbol: '♞︎' }, { text: 'f3' }]);
    expect(sanSegments('Qxd5+', 'symbols')).toEqual([{ symbol: '♛︎' }, { text: 'xd5+' }]);
    expect(sanSegments('Kg1', 'symbols')[0]).toEqual({ symbol: '♚︎' });
  });
  it('symbols: the same symbol for both sides (the move number tells who moves)', () => {
    expect(text('Bb5', 'symbols')).toBe('♝︎b5');
  });
  it('pawn moves and captures without a letter are unchanged', () => {
    expect(text('e4', 'symbols')).toBe('e4');
    expect(text('exd5', 'symbols')).toBe('exd5');
  });
  it('a promotion piece becomes a symbol too', () => {
    expect(text('e8=Q+', 'symbols')).toBe('e8=♛︎+');
  });
  it('castling is unchanged', () => {
    expect(text('O-O-O', 'symbols')).toBe('O-O-O');
  });
});

describe('moveTokens', () => {
  const sans = (line: string) => moveTokens(line).flatMap((t) => ('san' in t ? [t.san] : []));
  const whole = (line: string) => moveTokens(line).map((t) => ('san' in t ? t.san : t.text)).join('');
  it('finds the moves in a numbered line and keeps everything between them', () => {
    for (const line of ['1. e4 c5 2. Nf3 …', '2…Nf6', '2.dxe5', '3... O-O-O+, 4. e8=Q#']) expect(whole(line)).toBe(line);
    expect(sans('1. e4 c5 2. Nf3 …')).toEqual(['e4', 'c5', 'Nf3']);
    expect(sans('3... O-O-O+, 4. e8=Q#')).toEqual(['O-O-O', 'e8=Q']);
  });
});

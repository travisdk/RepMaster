import { describe, expect, it } from 'vitest';
import { capturedPieces, materialBalance } from '../../src/core/material';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('captured pieces and material', () => {
  it('has nothing captured and no difference in the start position', () => {
    expect(capturedPieces(START)).toEqual({ white: [], black: [] });
    expect(materialBalance(START, 'white')).toBe(0);
    expect(materialBalance(START, 'black')).toBe(0);
  });

  it('lists ordinary captures for the side that made them, by value, with the difference', () => {
    // White has taken a queen and a pawn, Black a knight
    const fen = 'rnb1kbnr/ppp1pppp/8/8/8/8/PPPPPPPP/R1BQKBNR w KQkq - 0 4';
    expect(capturedPieces(fen)).toEqual({ white: ['pawn', 'queen'], black: ['knight'] });
    expect(materialBalance(fen, 'white')).toBe(7);
    expect(materialBalance(fen, 'black')).toBe(-7);
  });

  it('counts a second queen as a promoted pawn, not as a captured queen', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPP1/RNBQKBQQ w - - 0 1';
    // White has two extra queens (from two pawns) and is a knight and a rook short
    expect(capturedPieces(fen).black).toEqual(['knight', 'rook']);
    expect(capturedPieces(fen).white).toEqual([]);
  });

  it('counts an underpromotion to a knight as a promoted pawn', () => {
    const fen = 'rnbqkbnr/1ppppppp/8/8/8/8/1PPPPPPP/RNBQKBNN w - - 0 1';
    // White has a third knight (from the a-pawn) and a rook less; Black has lost the a-pawn
    expect(capturedPieces(fen)).toEqual({ white: ['pawn'], black: ['rook'] });
    expect(materialBalance(fen, 'white')).toBe(-2);
  });

  it('uses the same rule for a position that did not start from the start position', () => {
    const fen = '4k3/8/8/8/8/8/4P3/4K2R w - - 0 1';
    const c = capturedPieces(fen);
    expect(c.white).toHaveLength(15);
    expect(c.black).toEqual([...Array(7).fill('pawn'), 'knight', 'knight', 'bishop', 'bishop', 'rook', 'queen']);
    expect(materialBalance(fen, 'white')).toBe(6);
  });
});

/** Material on the board and the pieces each side has captured, from the position (FEN) alone. */

import type { Color } from './types';

export type PieceRole = 'pawn' | 'knight' | 'bishop' | 'rook' | 'queen';

/** In the order captured pieces are shown: by value, pawns first. */
export const ROLES: readonly PieceRole[] = ['pawn', 'knight', 'bishop', 'rook', 'queen'];
const VALUE: Record<PieceRole, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9 };
const FULL_SET: Record<PieceRole, number> = { pawn: 8, knight: 2, bishop: 2, rook: 2, queen: 1 };
const LETTER: Record<string, PieceRole> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };

type Counts = Record<PieceRole, number>;

/** How many of each piece stand on the board. Kings are left out. */
function count(fen: string): Record<Color, Counts> {
  const none = (): Counts => ({ pawn: 0, knight: 0, bishop: 0, rook: 0, queen: 0 });
  const out = { white: none(), black: none() };
  // what follows "[" is a variant's pocket, not the board
  for (const ch of fen.split(' ')[0]!.split('[')[0]!) {
    const role = LETTER[ch.toLowerCase()];
    if (role) out[ch === ch.toLowerCase() ? 'black' : 'white'][role]++;
  }
  return out;
}

/** Material of `color` minus material of the other side, in pawns. */
export function materialBalance(fen: string, color: Color): number {
  const c = count(fen);
  const sum = (side: Counts) => ROLES.reduce((n, r) => n + side[r] * VALUE[r], 0);
  const white = sum(c.white) - sum(c.black);
  return color === 'white' ? white : 0 - white;
}

/**
 * The pieces missing from a side's normal set: what its opponent has captured. A piece beyond the normal number (a
 * second queen, a third knight) was promoted from a pawn, so that pawn is not counted as captured.
 */
function missing(side: Counts): PieceRole[] {
  const promoted = ROLES.reduce((n, r) => n + (r === 'pawn' ? 0 : Math.max(0, side[r] - FULL_SET[r])), 0);
  return ROLES.flatMap((r) => {
    const gone = FULL_SET[r] - side[r] - (r === 'pawn' ? promoted : 0);
    return Array<PieceRole>(Math.max(0, gone)).fill(r);
  });
}

/** What each side has captured (the other side's pieces), sorted by value. */
export function capturedPieces(fen: string): Record<Color, PieceRole[]> {
  const c = count(fen);
  return { white: missing(c.black), black: missing(c.white) };
}

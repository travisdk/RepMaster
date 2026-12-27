/**
 * The arrows and square marks on a board. An arrow the app draws says what it is (a role); a mark from a study keeps its
 * Lichess colour. Which shade each one has depends on the board colours and the theme: see the variables in styles.css.
 */

/** main: the move to play (or the best one). played: the move that was played instead. second, third: other suggestions. */
export type ArrowRole = 'main' | 'played' | 'second' | 'third';

export interface RoleShape {
  orig: string;
  dest?: string;
  role: ArrowRole;
}

export type StudyBrush = 'green' | 'red' | 'yellow' | 'blue';
export type BrushName = ArrowRole | StudyBrush;

/**
 * One brush for every role and every study colour. `color` only tells them apart: the style sheet finds the drawn shape by
 * it and gives it the shade of the chosen board (`--mark-<name>`). `lineWidth` is in 64ths of a square.
 */
export const BRUSHES: Record<BrushName, { key: string; color: string; opacity: number; lineWidth: number }> = {
  main: { key: 'main', color: '#010101', opacity: 1, lineWidth: 14 },
  played: { key: 'played', color: '#010102', opacity: 1, lineWidth: 11 },
  second: { key: 'second', color: '#010103', opacity: 1, lineWidth: 10 },
  third: { key: 'third', color: '#010104', opacity: 1, lineWidth: 8 },
  green: { key: 'sg', color: '#010105', opacity: 1, lineWidth: 11 },
  red: { key: 'sr', color: '#010106', opacity: 1, lineWidth: 11 },
  blue: { key: 'sb', color: '#010107', opacity: 1, lineWidth: 11 },
  yellow: { key: 'sy', color: '#010108', opacity: 1, lineWidth: 11 },
};

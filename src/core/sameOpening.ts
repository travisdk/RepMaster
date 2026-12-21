/**
 * How a new opening relates to one the user already has, and what a new opening is called. Pure code.
 *
 * - "same": the same opening. The new lines can be added to the one the user has.
 * - "related": only the same family in the catalog (e.g. London System and Colle System are both "Queen's Pawn Game").
 *   The user is asked, and a separate opening is the one recommended.
 */
import type { Color } from './types';
import { positionKey } from './repertoireChoice';

const STANDARD_START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export type Kinship = 'same' | 'related';

/** What is known about an opening (new or existing): its catalog placement, its start and the positions of its tree. */
export interface OpeningFacts {
  color: Color;
  /** The catalog opening it was matched to, if any. */
  catalogOpeningId: string | null;
  /** The catalog variant path (family, variant, sub-variant joined with " › "), if any. */
  variant: string | null;
  /** The catalog path as a list: family, then variant, then sub-variant. */
  path: readonly string[] | null;
  /** The catalog family (e.g. "Queen's Pawn Game") of that opening, if any. */
  family: string | null;
  /** The position the catalog opening is defined by: the end of its moves in the catalog (position key, no counters). */
  definingFen: string | null;
  /** Where its tree starts. */
  startFen: string;
  /** Position keys (no move counters) of every position in its tree, the start included. */
  positions: ReadonlySet<string>;
}

/** An opening the user already has. */
export type ExistingOpening = OpeningFacts;

/** Position keys (no move counters) of a tree's positions: the position before and after every move. */
export function treePositionKeys(nodes: readonly { fen: string; fenBefore: string }[]): Set<string> {
  const keys = new Set<string>();
  for (const n of nodes) {
    keys.add(positionKey(n.fen));
    keys.add(positionKey(n.fenBefore));
  }
  return keys;
}

/** `prefix` is a catalog path above `path`: the same first names, and shorter. */
function isStrictPrefix(prefix: readonly string[], path: readonly string[]): boolean {
  return prefix.length < path.length && prefix.every((p, i) => path[i] === p);
}

/**
 * `narrow` is a catalog variant placed inside the catalog opening `broad` (broad's path is above narrow's), and the
 * position that defines `narrow` is in `broad`'s tree.
 */
function definedWithin(narrow: OpeningFacts, broad: OpeningFacts): boolean {
  if (!narrow.path || !broad.path || narrow.definingFen === null) return false;
  return isStrictPrefix(broad.path, narrow.path) && broad.positions.has(narrow.definingFen);
}

/**
 * The kinship of the new opening to an existing one, or undefined when they are unrelated (or another colour).
 * "same": the same catalog opening, the same variant path, the new tree starts in a position the existing tree has
 * (the standard start does not count), or one catalog placement is above the other and the tree of the broader one
 * contains the position that defines the narrower one (either way round). "related": only the same family.
 */
export function kinshipOf(next: OpeningFacts, existing: ExistingOpening): Kinship | undefined {
  if (next.color !== existing.color) return undefined;
  if (next.catalogOpeningId !== null && next.catalogOpeningId === existing.catalogOpeningId) return 'same';
  if (next.variant !== null && next.variant === existing.variant) return 'same';
  const start = positionKey(next.startFen);
  if (start !== positionKey(STANDARD_START) && existing.positions.has(start)) return 'same';
  if (definedWithin(next, existing) || definedWithin(existing, next)) return 'same';
  if (next.family !== null && next.family === existing.family) return 'related';
  return undefined;
}

/**
 * The best match among the user's openings: a "same" one first, otherwise the first "related" one.
 */
export function findKin<T extends ExistingOpening>(next: OpeningFacts, existing: readonly T[]): { opening: T; kinship: Kinship } | undefined {
  let related: T | undefined;
  for (const e of existing) {
    const k = kinshipOf(next, e);
    if (k === 'same') return { opening: e, kinship: 'same' };
    if (k === 'related' && !related) related = e;
  }
  return related ? { opening: related, kinship: 'related' } : undefined;
}

/**
 * A name that no opening of the same colour has yet: the base name, or "base (2)", "base (3)" and so on. Two openings
 * never get exactly the same name and colour.
 */
export function uniqueOpeningName(base: string, takenNames: readonly string[]): string {
  const taken = new Set(takenNames);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!taken.has(candidate)) return candidate;
  }
}

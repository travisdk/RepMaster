/**
 * Openings and their sub-openings. A sub-opening is an ordinary opening (its own tree, cards and one chosen move per
 * position) that hangs under another one of the same colour. There is one level only. Pure code.
 */

export interface FamilyRow {
  id: number;
  parentId: number | null;
  createdAt: number;
}

/** The openings that are not sub-openings, in the order given. */
export const topLevel = <T extends FamilyRow>(rows: readonly T[]): T[] => rows.filter((r) => r.parentId === null);

/** The sub-openings of one opening, the oldest first. */
export const childrenOf = <T extends FamilyRow>(rows: readonly T[], id: number): T[] =>
  rows.filter((r) => r.parentId === id).sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);

/** The opening at the top of the family `id` belongs to (itself when it is not a sub-opening). */
export function headOf<T extends FamilyRow>(rows: readonly T[], id: number): T | undefined {
  const row = rows.find((r) => r.id === id);
  return row && row.parentId !== null ? rows.find((r) => r.id === row.parentId) : row;
}

/** The opening and its sub-openings: what "All" means. */
export const familyIds = (rows: readonly FamilyRow[], id: number): number[] => [id, ...childrenOf(rows, id).map((r) => r.id)];

export interface Counts {
  totalMoves: number;
  learned: number;
  memorised: number;
  dueToday: number;
  newCards: number;
}

/** The numbers of several openings added up (a parent counts its sub-openings). */
export function sumStats(stats: ReadonlyMap<number, Counts>, ids: readonly number[]): Counts {
  const out: Counts = { totalMoves: 0, learned: 0, memorised: 0, dueToday: 0, newCards: 0 };
  for (const id of ids) {
    const s = stats.get(id);
    if (!s) continue;
    for (const k of Object.keys(out) as (keyof Counts)[]) out[k] += s[k];
  }
  return out;
}

/** A sub-opening's name under its parent: "Accelerated Dragon" for "Sicilian Defense: Accelerated Dragon" under "Sicilian Defense". */
export function shortName(name: string, parent: string): string {
  for (const sep of [': ', ', ']) if (name.startsWith(parent + sep) && name.length > parent.length + sep.length) return name.slice(parent.length + sep.length);
  return name;
}

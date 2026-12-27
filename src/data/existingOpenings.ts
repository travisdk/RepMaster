/**
 * The user's openings as the "same opening" rule sees them, and merging a new tree into one of them. Saving a built
 * repertoire and importing lines both use this, so the user never gets two of the same opening in one colour by accident.
 */
import type { Catalog } from '../core/catalog';
import { pathKey, pathOf } from '../core/catalog';
import { findKin, treePositionKeys } from '../core/sameOpening';
import type { ExistingOpening, Kinship, OpeningFacts } from '../core/sameOpening';
import { mergeTree } from '../core/mergeLine';
import type { MergeConflict } from '../core/mergeConflicts';
import { chooseMoveIn } from './builtRepertoire';
import { positionKey, trainableNodeIds } from '../core/repertoireChoice';
import type { Color, OpeningTree } from '../core/types';
import type { Repos, UserOpeningRow } from './repositories';

/** A user's opening with its row and its tree. */
export interface StoredOpening extends ExistingOpening {
  row: UserOpeningRow;
  tree: OpeningTree;
}

/** The catalog placement of an opening: its path, family, and the position its moves define (no counters). */
export function catalogFacts(catalog: Catalog, catalogOpeningId: string | null): Pick<OpeningFacts, 'variant' | 'path' | 'family' | 'definingFen'> {
  const entry = catalogOpeningId ? catalog.byId.get(catalogOpeningId) : undefined;
  if (!entry) return { variant: null, path: null, family: null, definingFen: null };
  const path = pathOf(entry);
  return { variant: pathKey(path), path, family: entry.family, definingFen: positionKey(entry.fen) };
}

/** The facts of an opening, as the same-opening rule needs them. `positions`: the positions of its tree. */
export function factsOf(catalog: Catalog, color: Color, catalogOpeningId: string | null, startFen: string, positions: ReadonlySet<string>): OpeningFacts {
  return { color, catalogOpeningId, startFen, positions, ...catalogFacts(catalog, catalogOpeningId) };
}

/** Every opening of the user in one colour, with its tree. */
export async function storedOpenings(repos: Repos, catalog: Catalog, color: Color): Promise<StoredOpening[]> {
  const rows = (await repos.openings.list()).filter((r) => r.color === color);
  const out: StoredOpening[] = [];
  for (const row of rows) {
    const tree = await repos.openings.getTree(row.id, color);
    if (!tree) continue;
    out.push({ row, tree, ...factsOf(catalog, color, row.catalogOpeningId, row.startFen, treePositionKeys(tree.nodes)) });
  }
  return out;
}

/**
 * The user's opening that the new one is the same as or related to, in the same colour: "same" is preferred. The
 * kinship decides what the user is asked: the same opening (lines can be added) or a related one (separate recommended).
 */
export async function findTwin(repos: Repos, catalog: Catalog, next: OpeningFacts): Promise<{ opening: StoredOpening; kinship: Kinship } | undefined> {
  return findKin(next, await storedOpenings(repos, catalog, next.color));
}

/** Names of the user's openings in one colour (a new opening must not repeat one of them). */
export async function namesIn(repos: Repos, color: Color): Promise<string[]> {
  return (await repos.openings.list()).filter((r) => r.color === color).map((r) => r.name);
}

export interface MergeResult {
  /** User moves that are now learned (new, and trained). */
  added: number;
  /** User moves that were added but are set aside (the position already has the user's own move). */
  aside: number;
  /** Positions where the user chose the new move over their own, which is set aside. */
  switched: { ply: number; from: string; to: string }[];
}

/**
 * Add the moves of `incoming` to the user's opening `id`. What is already there keeps its cards and progress; the new
 * moves that are trained get cards. In the positions of `switchTo` the new move becomes the user's move and the old one
 * is set aside (kept, with its cards). Returns undefined when the opening cannot take the tree (it does not have its
 * start).
 */
export async function mergeIntoOpening(repos: Repos, id: number, incoming: OpeningTree, now: number, switchTo: readonly MergeConflict[] = []): Promise<MergeResult | undefined> {
  const row = await repos.openings.get(id);
  const base = row ? await repos.openings.getTree(id, row.color) : undefined;
  if (!row || !base) return undefined;
  const merged = mergeTree(base, incoming);
  if (!merged) return undefined;
  if (merged.added.length) await repos.openings.appendNodes(id, merged.added);
  const switched: MergeResult['switched'] = [];
  for (const c of switchTo) {
    const tree = await repos.openings.getTree(id, row.color);
    if (!tree) return undefined;
    await chooseMoveIn(repos, id, tree, c.key, c.theirs.uci, now);
    switched.push({ ply: c.ply, from: c.mine.san, to: c.theirs.san });
  }
  if (merged.added.length === 0) return { added: 0, aside: 0, switched };
  const after = await repos.openings.getTree(id, row.color);
  if (!after) return undefined;
  const newIds = new Set(merged.added.map((n) => n.id));
  const userNew = after.nodes.filter((n) => newIds.has(n.id) && n.isUserMove);
  const trained = trainableNodeIds(after);
  const learned = userNew.filter((n) => trained.has(n.id)).map((n) => n.id);
  await repos.cards.ensureCards(id, learned, now);
  return { added: learned.length, aside: userNew.length - learned.length, switched };
}

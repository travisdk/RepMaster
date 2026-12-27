/** Sub-openings: where a new one is put, what it is called, and moving a branch out into one. */
import { pathOf, recognizeAlong } from '../core/catalog';
import type { Catalog } from '../core/catalog';
import { matchByMoves } from '../core/matching';
import { restrictTree, throughNodes } from '../core/mergeConflicts';
import { uniqueOpeningName } from '../core/sameOpening';
import { pathTo } from '../core/tree';
import type { CatalogOpening, OpeningTree } from '../core/types';
import { namesIn } from './existingOpenings';
import type { Repos, UserOpeningInput, UserOpeningRow } from './repositories';

const titleOf = (catalog: Catalog, path: readonly string[]) => catalog.groups.get(path.join(' › '))?.title ?? path.join(': ');

/**
 * The catalog name for the lines through `node`: the deepest name reached up to that move (the move the sub-opening is
 * about), and only when there is none, one reached further down.
 */
export function catalogNameAt(catalog: Catalog, tree: OpeningTree, node: number): { title: string; opening: CatalogOpening } | undefined {
  const way = [tree.startFen, ...pathTo(tree, node).map((i) => tree.nodes[i]!.fen)];
  let found = recognizeAlong(catalog, way);
  if (!found) {
    for (let at = tree.nodes[node]!.children[0]; at !== undefined; at = tree.nodes[at]!.children[0]) way.push(tree.nodes[at]!.fen);
    found = recognizeAlong(catalog, way);
  }
  return found ? { title: titleOf(catalog, pathOf(found)), opening: found } : undefined;
}

/** What two openings have in common in the catalog ("Sicilian Defense" for two Sicilian variations), or undefined. */
function commonTitle(catalog: Catalog, a: CatalogOpening | undefined, b: CatalogOpening | undefined): string | undefined {
  if (!a || !b) return undefined;
  const [p, q] = [pathOf(a), pathOf(b)];
  let n = 0;
  while (n < p.length && n < q.length && p[n] === q[n]) n++;
  return n ? titleOf(catalog, p.slice(0, n)) : undefined;
}

async function placement(repos: Repos, catalog: Catalog, row: UserOpeningRow): Promise<CatalogOpening | undefined> {
  if (row.catalogOpeningId) return catalog.byId.get(row.catalogOpeningId);
  const tree = await repos.openings.getTree(row.id, row.color);
  return tree ? matchByMoves(catalog, tree) : undefined;
}

export interface NewSub {
  id: number;
  name: string;
  parentId: number;
  parentName: string;
}

/**
 * Save `tree` as a sub-opening next to `beside`, an opening of the user's in the same colour:
 * - `beside` is a sub-opening: the new one gets the same parent.
 * - `under` (or `beside` is a group or already has sub-openings): the new one goes under `beside`.
 * - otherwise the two are alternatives: a group is made for them, and both go into it.
 */
export async function saveAsSub(
  repos: Repos,
  catalog: Catalog,
  input: { beside: UserOpeningRow; under: boolean; tree: OpeningTree; opening: Omit<UserOpeningInput, 'parentId' | 'color'> },
  now: number,
): Promise<NewSub> {
  const { beside, tree } = input;
  const color = beside.color;
  const rows = await repos.openings.list();
  let parentId: number;
  if (beside.parentId !== null) parentId = beside.parentId;
  else if (input.under || beside.sourceKind === 'group' || rows.some((r) => r.parentId === beside.id)) parentId = beside.id;
  else {
    const mine = await placement(repos, catalog, beside);
    const theirs = input.opening.catalogOpeningId ? catalog.byId.get(input.opening.catalogOpeningId) : matchByMoves(catalog, tree);
    const title = commonTitle(catalog, mine, theirs) ?? beside.name;
    parentId = await repos.openings.createGroup(uniqueOpeningName(title, await namesIn(repos, color)), color, now);
    await repos.openings.setParent(beside.id, parentId);
  }
  const name = uniqueOpeningName(input.opening.name, await namesIn(repos, color));
  const id = await repos.openings.create({ ...input.opening, name, color, parentId }, tree, now);
  return { id, name, parentId, parentName: (await repos.openings.get(parentId))!.name };
}

/**
 * Move the branch at `nodeId` out of opening `id` into a sub-opening of its own. The new opening starts with the moves
 * that lead to the branch (with a copy of their cards), and the branch takes its cards, history and learned lines with
 * it. In the new opening the branch's move is the user's move.
 */
export async function moveBranchToSub(repos: Repos, catalog: Catalog, id: number, nodeId: number, name: string, now: number): Promise<NewSub | undefined> {
  const row = await repos.openings.get(id);
  const tree = row ? await repos.openings.getTree(id, row.color) : undefined;
  if (!row || !tree || nodeId === 0 || !tree.nodes[nodeId]) return undefined;
  const way = new Set(pathTo(tree, nodeId));
  const part = restrictTree(tree, throughNodes(tree, [nodeId]));
  const onWay = new Set([...way].map((i) => part.map.get(i)!));
  const nodes = part.tree.nodes.map((n) => (onWay.has(n.id) ? { ...n, parked: false, ...(n.isUserMove ? { main: true } : {}) } : n));
  const sub = await saveAsSub(
    repos,
    catalog,
    {
      beside: row,
      under: true,
      tree: { ...part.tree, nodes },
      opening: { name, sourceKind: row.sourceKind === 'built' ? 'built' : 'pgn', catalogOpeningId: catalogNameAt(catalog, tree, nodeId)?.opening.id ?? null, buildOpts: null },
    },
    now,
  );
  const shared = new Map([...part.map].filter(([from]) => from !== nodeId && way.has(from)));
  const moved = new Map([...part.map].filter(([from]) => from !== 0 && !shared.has(from)));
  await repos.openings.copyCards(id, sub.id, shared);
  await repos.openings.moveProgress(id, sub.id, moved);
  await repos.openings.deleteBranch(id, nodeId);
  return sub;
}

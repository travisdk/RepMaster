/** Move first moves that do not belong to an opening into openings of their own, with their cards and progress. */
import type { Catalog } from '../core/catalog';
import { pruneBranch } from '../core/branches';
import { nameFit } from '../core/nameFit';
import type { Branch } from '../core/nameFit';
import { uniqueOpeningName } from '../core/sameOpening';
import type { OpeningTree } from '../core/types';
import { parseBuildChoices } from './builtRepertoire';
import { namesIn } from './existingOpenings';
import type { Repos } from './repositories';

/** The tree without the other first moves, and where each node went. */
function only(tree: OpeningTree, top: number): { tree: OpeningTree; map: Map<number, number> } {
  let result = { tree, map: new Map(tree.nodes.map((n) => [n.id, n.id])) };
  for (const other of tree.nodes[0]!.children.filter((c) => c !== top)) {
    const next = pruneBranch(result.tree, result.map.get(other)!);
    result = { tree: next.tree, map: new Map([...result.map].flatMap(([from, to]) => (next.map.has(to) ? [[from, next.map.get(to)!] as const] : []))) };
  }
  return result;
}

/**
 * Split the opening `id`. The first moves that fit its name stay; each of the others becomes an opening of its own, named
 * after its moves. When none fits, the first one stays and the opening is renamed. Returns the ids of the new openings.
 * Every new opening is written, and has got its cards, before anything is taken out of the old one.
 */
export async function splitOpening(repos: Repos, catalog: Catalog, id: number, now: number): Promise<number[]> {
  const row = await repos.openings.get(id);
  const tree = row ? await repos.openings.getTree(id, row.color) : undefined;
  if (!row || !tree) return [];
  const fit = nameFit(catalog, tree, row.name);
  if (!fit) return [];
  const moving = fit.fitting.length ? fit.foreign : fit.foreign.slice(1);
  if (moving.length === 0) return [];
  const choices = parseBuildChoices(row.buildOpts);
  const nameOf = (b: Branch) => b.suggestion?.title ?? `${row.name} (1.${b.san})`;
  const created: number[] = [];
  for (const branch of moving) {
    const part = only(tree, branch.node);
    const name = uniqueOpeningName(nameOf(branch), await namesIn(repos, row.color));
    const newId = await repos.openings.create(
      {
        name,
        color: row.color,
        catalogOpeningId: branch.suggestion?.catalogId ?? null,
        // a study can be imported once per colour, so the new opening does not claim to be that study
        sourceKind: row.sourceKind === 'built' ? 'built' : 'pgn',
        buildOpts: choices ? JSON.stringify({ ...choices, path: branch.suggestion?.path ?? [], base: undefined }) : null,
      },
      part.tree,
      now,
    );
    await repos.openings.moveProgress(id, newId, part.map);
    created.push(newId);
  }
  for (const branch of moving) {
    // the ids change with every branch that is taken out, so each one is looked up again by its move
    const current = (await repos.openings.getTree(id, row.color))!;
    const top = current.nodes[0]!.children.find((c) => current.nodes[c]!.uci === branch.uci);
    if (top !== undefined) await repos.openings.deleteBranch(id, top);
  }
  if (!fit.fitting.length) {
    const kept = fit.foreign[0]!;
    await repos.openings.rename(id, uniqueOpeningName(nameOf(kept), await namesIn(repos, row.color)), kept.suggestion?.catalogId ?? null);
  }
  return created;
}

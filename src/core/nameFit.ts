/**
 * Does the name of an opening fit the moves in its tree? Only names taken from the catalog are judged: a name the user has
 * made up ("My black lines") says nothing about the moves. Pure code.
 *
 * Each first move under the root is judged on its own: it fits when some position below it belongs to the named opening.
 */
import { isUnder, pathOf, recognize, recognizeAlong } from './catalog';
import type { Catalog } from './catalog';
import type { MoveNodeData, OpeningTree } from './types';

export interface Branch {
  /** The first move of the branch (a child of the root). */
  node: number;
  uci: string;
  san: string;
  /** The catalog name where the branch first forks or ends, when it has one. */
  suggestion?: { title: string; catalogId: string; path: string[] };
}

export interface NameFit {
  /** The name without a " (2)" at the end. */
  name: string;
  /** First moves that lead somewhere else than the name says. */
  foreign: Branch[];
  /** First moves that do fit. None: the whole name is wrong. */
  fitting: Branch[];
}

/** The name without the number that keeps two openings of the same name apart. */
export const plainName = (name: string) => name.trim().replace(/ \(\d+\)$/, '');

/** The moves of the tree that are played from a node: a set-aside or parked one is not part of what the opening is. */
function live(tree: OpeningTree, node: MoveNodeData): MoveNodeData[] {
  return node.children.map((i) => tree.nodes[i]!).filter((c) => !c.parked && !(c.isUserMove && c.main === false));
}

/** The catalog opening where the line from `top` first forks or ends. */
export function branchOpening(catalog: Catalog, tree: OpeningTree, top: MoveNodeData): Branch['suggestion'] {
  const fens = [tree.startFen, top.fen];
  for (let next = live(tree, top); next.length === 1; next = live(tree, next[0]!)) fens.push(next[0]!.fen);
  const o = recognizeAlong(catalog, fens);
  if (!o) return undefined;
  const path = pathOf(o);
  return { title: catalog.groups.get(path.join(' › '))?.title ?? o.name, catalogId: o.id, path };
}

/** `undefined` when the name fits, or is not a catalog name. */
export function nameFit(catalog: Catalog, tree: OpeningTree, fullName: string): NameFit | undefined {
  const name = plainName(fullName);
  const named = [...catalog.groups.values()].filter((g) => g.title === name);
  if (named.length === 0) return undefined;
  const belongs = (fen: string) => {
    const o = recognize(catalog, fen);
    return !!o && named.some((g) => isUnder(pathOf(o), g.path));
  };
  const reaches = (n: MoveNodeData): boolean => belongs(n.fen) || live(tree, n).some(reaches);
  const root = tree.nodes[0];
  if (!root) return undefined;
  const fitting: Branch[] = [];
  const foreign: Branch[] = [];
  for (const top of live(tree, root)) {
    const branch = { node: top.id, uci: top.uci, san: top.san, suggestion: branchOpening(catalog, tree, top) };
    (reaches(top) ? fitting : foreign).push(branch);
  }
  return foreign.length ? { name, foreign, fitting } : undefined;
}

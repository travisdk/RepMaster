import { positionKey } from './repertoireChoice';
import { pathTo } from './tree';
import type { MoveNodeData, OpeningTree } from './types';

/**
 * Branches the user can take out of an opening, seen as a tree:
 * - "parked" ("set aside"): the move and everything below it stop counting. Nothing is deleted, so it can be restored.
 * - "pruned" ("deleted"): the moves are removed for good, with their cards, review log and learned lines.
 */

/** A node and everything below it, the node first. */
export function subtreeIds(tree: OpeningTree, id: number): number[] {
  const out: number[] = [];
  const walk = (i: number) => {
    out.push(i);
    tree.nodes[i]!.children.forEach(walk);
  };
  walk(id);
  return out;
}

/** The leaves (lines) below each node, counted over the whole tree (parked branches included). */
export function linesThrough(tree: OpeningTree): number[] {
  const counts: number[] = new Array<number>(tree.nodes.length).fill(0);
  const walk = (i: number): number => {
    const n = tree.nodes[i]!;
    const c = n.children.length === 0 ? 1 : n.children.reduce((sum, k) => sum + walk(k), 0);
    counts[i] = c;
    return c;
  };
  if (tree.nodes.length > 0) walk(0);
  return counts;
}

/**
 * Where a line's own moves begin: the first move on its path that no other line goes through. That is the move a
 * user parks to take the line out, without taking out the moves the other lines share with it.
 */
export function ownStart(tree: OpeningTree, leafId: number, counts: number[] = linesThrough(tree)): number | undefined {
  return pathTo(tree, leafId).find((i) => counts[i] === 1);
}

/** Whether a node is parked itself or hangs below a parked move. */
export function isParkedNode(tree: OpeningTree, id: number): boolean {
  for (let cur: number | null = id; cur !== null; cur = tree.nodes[cur]!.parent) {
    if (tree.nodes[cur]!.parked) return true;
  }
  return false;
}

/** The moves where a parked branch starts: parked moves whose move above is not parked (one per branch). */
export function parkedTops(tree: OpeningTree): number[] {
  return tree.nodes.filter((n) => n.parked && (n.parent === null || !tree.nodes[n.parent]!.parked)).map((n) => n.id);
}

/** The leaves below a node that are not in a parked branch (the lines that still count). */
export function activeLeaves(tree: OpeningTree, id: number): number[] {
  const out: number[] = [];
  const walk = (i: number) => {
    const n = tree.nodes[i]!;
    if (n.parked) return;
    if (n.children.length === 0) out.push(i);
    else n.children.forEach(walk);
  };
  walk(id);
  return out;
}

export type BranchStatus = 'parked' | 'learned' | 'new';

/**
 * The status a move shows in the tree: parked (the move or a move above it is set aside), learned (every line below
 * it is learned) or new. `learned` holds the leaves of the lines the user has learned.
 */
export function branchStatus(tree: OpeningTree, id: number, learned: ReadonlySet<number>): BranchStatus {
  if (isParkedNode(tree, id)) return 'parked';
  const leaves = activeLeaves(tree, id);
  return leaves.length > 0 && leaves.every((l) => learned.has(l)) ? 'learned' : 'new';
}

/**
 * Remove a node and everything below it, and renumber the rest (ids stay in order, parents point at the new ids).
 * `map` says where each surviving old node went. The user's chosen move in a position stays chosen: when the removed
 * branch held it, another of the user's moves in that position is chosen (one that is not parked, if there is one).
 */
export function pruneBranch(tree: OpeningTree, id: number): { tree: OpeningTree; map: Map<number, number> } {
  const drop = new Set(subtreeIds(tree, id));
  const map = new Map<number, number>();
  const nodes: MoveNodeData[] = [];
  for (const n of tree.nodes) {
    if (drop.has(n.id)) continue;
    map.set(n.id, nodes.length);
    nodes.push({ ...n, id: nodes.length, parent: n.parent === null ? null : (map.get(n.parent) ?? null), children: [] });
  }
  for (const n of nodes) if (n.parent !== null) nodes[n.parent]!.children.push(n.id);

  // a position that lost its chosen move gets another of the user's moves as the chosen one
  const lostKeys = new Set<string>();
  for (const i of drop) {
    const n = tree.nodes[i]!;
    if (n.isUserMove && n.main !== false) lostKeys.add(positionKey(n.fenBefore));
  }
  for (const key of lostKeys) {
    const own = nodes.filter((n) => n.isUserMove && n.parent !== null && positionKey(n.fenBefore) === key);
    if (own.length === 0 || own.some((n) => n.main !== false)) continue;
    const pick = own.find((n) => !n.parked) ?? own[0]!;
    pick.main = true;
  }
  return { tree: { ...tree, nodes }, map };
}

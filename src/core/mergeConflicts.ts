/**
 * Where new lines and the user's repertoire have each their own move in the same position, and how the new lines are
 * divided when some of them go into a sub-opening. Pure code.
 */
import { pruneBranch, subtreeIds } from './branches';
import { normalizeChoices, positionKey, trainableNodeIds } from './repertoireChoice';
import { pathTo } from './tree';
import type { OpeningTree } from './types';

/** What the user wants in one such position: their own move, the new one, or the new one in a sub-opening. */
export type ConflictChoice = 'keep' | 'switch' | 'sub';

export interface MergeConflict {
  /** The position (first four FEN fields). */
  key: string;
  fen: string;
  /** Plies played when the move is made (1 = White's first move). */
  ply: number;
  mine: { san: string; uci: string };
  theirs: { san: string; uci: string; node: number };
}

/**
 * The positions where `incoming` plays another move for the user than the move `base` trains there. A position is listed
 * once, however many ways lead to it. Positions below a conflict are only listed when `base` has them too.
 */
export function findMergeConflicts(base: OpeningTree, incoming: OpeningTree): MergeConflict[] {
  // a tree read from text has no choice made yet: both sides are judged by the rule of one chosen move per position
  base = normalizeChoices(base).tree;
  incoming = normalizeChoices(incoming).tree;
  const mine = new Map<string, { san: string; uci: string }>();
  const trained = trainableNodeIds(base);
  for (const n of base.nodes) {
    if (n.isUserMove && n.parent !== null && trained.has(n.id)) mine.set(positionKey(n.fenBefore), { san: n.san, uci: n.uci });
  }
  const out = new Map<string, MergeConflict>();
  const theirs = trainableNodeIds(incoming);
  for (const n of incoming.nodes) {
    if (!n.isUserMove || n.parent === null || !theirs.has(n.id)) continue;
    const key = positionKey(n.fenBefore);
    const have = mine.get(key);
    if (have && have.uci !== n.uci && !out.has(key)) {
      out.set(key, { key, fen: n.fenBefore, ply: n.ply, mine: have, theirs: { san: n.san, uci: n.uci, node: n.id } });
    }
  }
  return [...out.values()];
}

/** The tree with only the moves in `keep` (which holds the way to each of them), and where each of them went. */
export function restrictTree(tree: OpeningTree, keep: ReadonlySet<number>): { tree: OpeningTree; map: Map<number, number> } {
  let result = tree;
  let ids = new Map(tree.nodes.map((n) => [n.id, n.id])); // old id -> id now
  for (const n of tree.nodes) {
    if (n.parent === null || keep.has(n.id) || !keep.has(n.parent)) continue;
    const next = pruneBranch(result, ids.get(n.id)!);
    result = next.tree;
    ids = new Map([...ids].flatMap(([from, to]) => (next.map.has(to) ? [[from, next.map.get(to)!] as const] : [])));
  }
  return { tree: result, map: ids };
}

/** The nodes of the lines through the given moves: the way to each of them and everything below it. */
export function throughNodes(tree: OpeningTree, nodes: readonly number[]): Set<number> {
  const out = new Set<number>([0]);
  for (const node of nodes) {
    for (const i of pathTo(tree, node)) out.add(i);
    for (const i of subtreeIds(tree, node)) out.add(i);
  }
  return out;
}

/**
 * Divide new lines by the choices made. `sub` is what goes into the sub-opening, `rest` what is added to the opening the
 * user has. With every conflict going to the sub-opening, all the new lines go there; with none, all are added.
 */
export function divideIncoming(
  incoming: OpeningTree,
  conflicts: readonly MergeConflict[],
  choices: Readonly<Record<string, ConflictChoice | undefined>>,
): { sub?: OpeningTree; rest?: OpeningTree } {
  const away = conflicts.filter((c) => choices[c.key] === 'sub');
  if (away.length === 0) return { rest: incoming };
  if (away.length === conflicts.length) return { sub: incoming };
  const sub = restrictTree(incoming, throughNodes(incoming, away.map((c) => c.theirs.node))).tree;
  const gone = new Set(away.flatMap((c) => subtreeIds(incoming, c.theirs.node)));
  const rest = restrictTree(incoming, new Set(incoming.nodes.filter((n) => !gone.has(n.id)).map((n) => n.id))).tree;
  return { sub, rest };
}

import { playUci } from './engine';
import type { MoveNodeData, OpeningTree } from './types';
import { turnOf } from './chessutil';
import { positionKey } from './repertoireChoice';

/**
 * Put a line (UCI moves from the tree's start position, or from `from`) into a repertoire tree: moves that are
 * already there are followed, the rest become new nodes. Returns only the new nodes (ids continue the tree's
 * numbering, parents exist already or come earlier in the list) and the node where the line ends.
 */
export function mergeLine(tree: OpeningTree, ucis: readonly string[], from = 0): { added: MoveNodeData[]; end: number } | undefined {
  const added: MoveNodeData[] = [];
  let cur = from;
  const base = tree.nodes.map((n) => ({ ...n, children: [...n.children] })); // the caller's tree is not changed
  const get = (id: number) => base[id] ?? added[id - base.length]!;
  for (const u of ucis) {
    const node = get(cur);
    const same = node.children.map(get).find((c) => c.uci === u);
    if (same) {
      cur = same.id;
      continue;
    }
    const p = playUci(node.fen, u);
    if (!p) return undefined;
    const id = tree.nodes.length + added.length;
    added.push({
      id,
      parent: cur,
      ply: node.ply + 1,
      san: p.san,
      uci: p.uci,
      fen: p.fen,
      fenBefore: node.fen,
      comment: '',
      shapes: [],
      isUserMove: turnOf(node.fen) === tree.color,
      children: [],
      source: 'user',
    });
    node.children.push(id);
    cur = id;
  }
  return { added, end: cur };
}

/**
 * Put every move of `incoming` (an opening built or imported on its own) into `base`, the user's opening. Moves that
 * base already has are followed and keep everything they have (cards, progress, comments); the others become new
 * nodes with the incoming comment and shapes, and their roles are given by the caller (as for any new move). Returns
 * the new nodes only, in creation order, or undefined when `incoming` starts in a position base does not have.
 */
export function mergeTree(base: OpeningTree, incoming: OpeningTree): { added: MoveNodeData[] } | undefined {
  const start = base.nodes.findIndex((n) => positionKey(n.fen) === positionKey(incoming.startFen));
  if (start < 0) return undefined;
  let tree: OpeningTree = { ...base, nodes: base.nodes.map((n) => ({ ...n, children: [...n.children] })) };
  const added: MoveNodeData[] = [];
  const at = new Map<number, number>([[0, start]]);
  for (const n of incoming.nodes) {
    if (n.parent === null) continue;
    const from = at.get(n.parent);
    if (from === undefined) return undefined;
    const res = mergeLine(tree, [n.uci], from);
    if (!res) return undefined;
    const fresh = res.added[0];
    if (fresh) {
      const node: MoveNodeData = { ...fresh, comment: n.comment, shapes: n.shapes, source: n.source ?? fresh.source };
      added.push(node);
      tree = { ...tree, nodes: [...tree.nodes, node] };
      tree.nodes[from]!.children.push(node.id);
    }
    at.set(n.id, res.end);
  }
  return { added };
}

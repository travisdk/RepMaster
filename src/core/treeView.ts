/**
 * The repertoire tree as the opening page and Learn show it: which move is selected, which moves the main line has,
 * how a move is marked, and where the arrow keys go. Pure: the UI draws what these give.
 */
import { cardStatus } from './dailyPlan';
import type { DrillCard } from './drill';
import { isParkedNode } from './branches';
import type { Line } from './tree';
import type { OpeningTree } from './types';

/** How many moves the board shows when nothing is selected (the start of the main line). */
export const DEFAULT_SHOWN = 8;

/** The mark of a move the user plays: its status, or set aside. Moves of the opponent have no mark. */
export type MoveMark = 'new' | 'learning' | 'stuck' | 'known' | 'parked';

export function moveMark(tree: OpeningTree, id: number, cards: ReadonlyMap<number, DrillCard>): MoveMark | undefined {
  const n = tree.nodes[id];
  if (!n || id === 0 || !n.isUserMove) return undefined;
  if (isParkedNode(tree, id)) return 'parked';
  return cardStatus(cards.get(id));
}

/** The first move of the main line after `id` that is not set aside. */
function firstActiveChild(tree: OpeningTree, id: number): number | undefined {
  return tree.nodes[id]!.children.find((c) => !tree.nodes[c]!.parked);
}

/** The main line from the start, as far as `limit` moves; it never runs into a set-aside branch. */
export function mainLine(tree: OpeningTree, limit = Infinity): number[] {
  const out: number[] = [];
  for (let next = firstActiveChild(tree, 0); next !== undefined && out.length < limit; next = firstActiveChild(tree, next)) out.push(next);
  return out;
}

/** The move that is selected when nothing else is: the end of the main line, up to DEFAULT_SHOWN moves (0 = the start). */
export function defaultSelection(tree: OpeningTree): number {
  return mainLine(tree, DEFAULT_SHOWN).at(-1) ?? 0;
}

export type TreeKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/**
 * Where an arrow key takes the selection. Right: the move after (the first one below); Left: back to the move before;
 * Up and Down: the move beside it (another branch from the same move). Undefined where the key leads nowhere.
 */
export function nextSelection(tree: OpeningTree, id: number, key: TreeKey): number | undefined {
  const n = tree.nodes[id];
  if (!n) return undefined;
  switch (key) {
    case 'ArrowRight':
      return n.children[0];
    case 'ArrowLeft':
      return n.parent ?? undefined;
    case 'ArrowUp':
    case 'ArrowDown': {
      if (n.parent === null) return undefined;
      const siblings = tree.nodes[n.parent]!.children;
      const at = siblings.indexOf(id);
      return siblings[key === 'ArrowDown' ? at + 1 : at - 1];
    }
  }
}

/** The lines that go through a move; for the start of the tree, all lines. */
export function linesPassing(lines: readonly Line[], id: number): Line[] {
  return id === 0 ? [...lines] : lines.filter((l) => l.nodes.includes(id));
}

/** Every move of the given lines, the set Drill is given to train. */
export function nodesOf(lines: readonly Line[]): Set<number> {
  return new Set(lines.flatMap((l) => l.nodes));
}

// ---------------------------------------------------------------- focus view: what is folded

/** The first move of every branch beside a continuation: the moves a branch can be folded at. */
export function variationIds(tree: OpeningTree): number[] {
  const out: number[] = [];
  for (const n of tree.nodes) n.children.slice(1).forEach((c) => out.push(c));
  return out;
}

/** How many lines (ends of the tree) lie through a move; a move with nothing after it is one line. */
export function linesBelow(tree: OpeningTree, id: number): number {
  const kids = tree.nodes[id]!.children;
  return kids.length === 0 ? 1 : kids.reduce((sum, c) => sum + linesBelow(tree, c), 0);
}

/**
 * The status of a whole branch, for the mark on a folded branch. Set aside when everything the user plays in it is set
 * aside; otherwise the one that needs most attention (stuck, then in progress); new or known only when all of it is.
 * Undefined when the user plays no move in it.
 */
export function branchMark(tree: OpeningTree, id: number, mark: (id: number) => MoveMark | undefined): MoveMark | undefined {
  const found: MoveMark[] = [];
  const walk = (nid: number) => {
    const m = mark(nid);
    if (m) found.push(m);
    for (const c of tree.nodes[nid]!.children) walk(c);
  };
  walk(id);
  if (found.length === 0) return undefined;
  if (found.every((m) => m === 'parked')) return 'parked';
  const active = found.filter((m) => m !== 'parked');
  if (active.includes('stuck')) return 'stuck';
  if (active.includes('learning')) return 'learning';
  const hasNew = active.includes('new');
  const hasKnown = active.includes('known');
  if (hasNew && hasKnown) return 'learning';
  return hasNew ? 'new' : 'known';
}

/**
 * Is the branch that starts at `id` shown open? The way to the current move is always open, and so is a branch the
 * reader has opened. Everything else is folded.
 */
export const branchIsOpen = (id: number, way: ReadonlySet<number>, opened: ReadonlySet<number>) => way.has(id) || opened.has(id);

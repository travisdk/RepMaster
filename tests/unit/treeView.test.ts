import { describe, expect, it } from 'vitest';
import { buildTree, parseChapters } from '../../src/core/pgn';
import { DEFAULT_SHOWN, branchIsOpen, branchMark, defaultSelection, linesBelow, linesPassing, mainLine, moveMark, nextSelection, nodesOf, variationIds } from '../../src/core/treeView';
import type { MoveMark } from '../../src/core/treeView';
import { buildLines } from '../../src/core/tree';
import { trainableNodeIds } from '../../src/core/repertoireChoice';
import type { DrillCard } from '../../src/core/drill';
import type { OpeningTree } from '../../src/core/types';

// Black's repertoire: 3. Bb5 a6 (main), 3. Bc4 Bc5 (a variation of 3. Bb5) and 2. Bc4 Nf6 (a variation of 2. Nf3).
const LINES = '1. e4 e5 2. Nf3 (2. Bc4 Nf6) 2... Nc6 3. Bb5 (3. Bc4 Bc5) 3... a6';

function treeOf(pgn: string): OpeningTree {
  return buildTree(parseChapters(pgn)[0]!.game, 'black')!;
}

/** The node of a move, by its SAN and its half-move number (ply 1 = 1. e4). */
function at(tree: OpeningTree, san: string, ply: number): number {
  const n = tree.nodes.find((x) => x.san === san && x.ply === ply);
  if (!n) throw new Error(`no ${san} at ply ${ply}`);
  return n.id;
}

/** A card with the given fails and scheduling, for a move the user plays. */
function card(nodeId: number, fails = 0, scheduledDays = 1, state = 2): DrillCard {
  return { nodeId, fails, state: { state, due: 0, scheduledDays } as DrillCard['state'] };
}

describe('the arrow keys', () => {
  const tree = treeOf(LINES);
  const e5 = at(tree, 'e5', 2);
  const nf3 = at(tree, 'Nf3', 3);
  const bc4Early = at(tree, 'Bc4', 3); // 2. Bc4, the branch beside 2. Nf3

  it('Right goes to the first move below, Left back to the move before', () => {
    expect(nextSelection(tree, e5, 'ArrowRight')).toBe(nf3);
    expect(nextSelection(tree, nf3, 'ArrowLeft')).toBe(e5);
  });

  it('Up and Down go to the move beside it, another branch from the same move', () => {
    expect(nextSelection(tree, nf3, 'ArrowDown')).toBe(bc4Early);
    expect(nextSelection(tree, bc4Early, 'ArrowUp')).toBe(nf3);
    // Up from the first branch and Down from the last one lead nowhere
    expect(nextSelection(tree, nf3, 'ArrowUp')).toBeUndefined();
    expect(nextSelection(tree, bc4Early, 'ArrowDown')).toBeUndefined();
  });

  it('a move without moves below has nothing to the right', () => {
    expect(nextSelection(tree, at(tree, 'a6', 6), 'ArrowRight')).toBeUndefined();
  });

  it('Left from the first move is the start of the tree, which has nothing beside it', () => {
    expect(nextSelection(tree, at(tree, 'e4', 1), 'ArrowLeft')).toBe(0);
    expect(nextSelection(tree, 0, 'ArrowLeft')).toBeUndefined();
    expect(nextSelection(tree, 0, 'ArrowDown')).toBeUndefined();
  });
});

describe('the main line and the default selection', () => {
  it('follows the first move at every step, up to the limit', () => {
    const tree = treeOf(LINES);
    expect(mainLine(tree).map((i) => tree.nodes[i]!.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
    expect(mainLine(tree, 2).map((i) => tree.nodes[i]!.san)).toEqual(['e4', 'e5']);
  });

  it('skips a set-aside branch when it would run the main line', () => {
    const tree = treeOf(LINES);
    tree.nodes[at(tree, 'Bb5', 5)]!.parked = true;
    expect(mainLine(tree).map((i) => tree.nodes[i]!.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']);
  });

  it('the default selection is the end of the main line, at most DEFAULT_SHOWN moves in', () => {
    expect(DEFAULT_SHOWN).toBe(8);
    const short = treeOf(LINES);
    expect(defaultSelection(short)).toBe(at(short, 'a6', 6));
    const long = treeOf('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3');
    expect(long.nodes[defaultSelection(long)]!.ply).toBe(8);
  });
});

describe('the mark of a move', () => {
  const tree = treeOf(LINES);
  const e5 = at(tree, 'e5', 2);
  const a6 = at(tree, 'a6', 6);

  it("the opponent's moves and the start have no mark", () => {
    expect(moveMark(tree, at(tree, 'e4', 1), new Map())).toBeUndefined();
    expect(moveMark(tree, 0, new Map())).toBeUndefined();
  });

  it('a user move without a card is new', () => {
    expect(moveMark(tree, e5, new Map())).toBe('new');
  });

  it('a card that has failed often is stuck; a reviewed card is learning, or known when memorised', () => {
    expect(moveMark(tree, a6, new Map([[a6, card(a6, 9)]]))).toBe('stuck');
    expect(moveMark(tree, a6, new Map([[a6, card(a6, 0, 2)]]))).toBe('learning');
    expect(moveMark(tree, a6, new Map([[a6, card(a6, 0, 30)]]))).toBe('known');
  });

  it('a move set aside, or below one, is parked whatever its card says', () => {
    const t = treeOf(LINES);
    const nc6 = at(t, 'Nc6', 4); // Black's move: the lines below it, 3... a6 and 3... Bc5, are set aside with it
    t.nodes[nc6]!.parked = true;
    expect(moveMark(t, nc6, new Map([[nc6, card(nc6, 0, 30)]]))).toBe('parked');
    expect(moveMark(t, at(t, 'a6', 6), new Map())).toBe('parked');
    expect(moveMark(t, at(t, 'Bc5', 6), new Map())).toBe('parked');
    expect(moveMark(t, at(t, 'Nf6', 4), new Map())).toBe('new'); // Black's move in the other branch is not
  });
});

describe('the lines a move gets', () => {
  const tree = treeOf(LINES);
  const lines = buildLines(tree, trainableNodeIds(tree));

  it('the start gets every line', () => {
    expect(linesPassing(lines, 0)).toHaveLength(3);
  });

  it('a branch gets only its own line', () => {
    expect(linesPassing(lines, at(tree, 'Bc4', 3))).toHaveLength(1); // 2. Bc4 Nf6
    expect(linesPassing(lines, at(tree, 'Bc5', 6))).toHaveLength(1); // 3. Bc4 Bc5
  });

  it('the moves of the lines through Nc6 are the ones below it, not those of the other branch', () => {
    const moves = nodesOf(linesPassing(lines, at(tree, 'Nc6', 4)));
    expect(moves.has(at(tree, 'a6', 6))).toBe(true);
    expect(moves.has(at(tree, 'Bc5', 6))).toBe(true);
    expect(moves.has(at(tree, 'Nf6', 4))).toBe(false);
  });
});

describe('focus view: folding', () => {
  // 1.e4 e5 (1...c5 2.Nf3 (2.c3 d5) 2...d6) 2.Nf3 Nc6
  const t = treeOf('1. e4 e5 (1... c5 2. Nf3 (2. c3 d5) 2... d6) 2. Nf3 Nc6');
  it('knows the first move of every side branch', () => {
    const sans = variationIds(t).map((i) => t.nodes[i]!.san);
    expect(sans.sort()).toEqual(['c3', 'c5']);
  });
  it('counts the lines through a move', () => {
    expect(linesBelow(t, at(t, 'e4', 1))).toBe(3);
    const c5 = t.nodes.find((n) => n.san === 'c5')!.id;
    expect(linesBelow(t, c5)).toBe(2);
    expect(linesBelow(t, t.nodes.find((n) => n.san === 'Nc6')!.id)).toBe(1);
  });
  it('shows a branch open when it is on the way to the current move, or the reader opened it', () => {
    const c5 = t.nodes.find((n) => n.san === 'c5')!.id;
    expect(branchIsOpen(c5, new Set(), new Set())).toBe(false);
    expect(branchIsOpen(c5, new Set([c5]), new Set())).toBe(true);
    expect(branchIsOpen(c5, new Set(), new Set([c5]))).toBe(true);
  });
  it('gives a folded branch the status of what is in it', () => {
    const c5 = t.nodes.find((n) => n.san === 'c5')!.id;
    const mk = (m: MoveMark) => (id: number) => (t.nodes[id]!.isUserMove ? m : undefined);
    expect(branchMark(t, c5, mk('known'))).toBe('known');
    expect(branchMark(t, c5, mk('parked'))).toBe('parked');
    expect(branchMark(t, c5, (id) => (t.nodes[id]!.san === 'Nf3' ? 'stuck' : mk('known')(id)))).toBe('stuck');
    expect(branchMark(t, c5, (id) => (t.nodes[id]!.san === 'Nf3' ? 'new' : mk('known')(id)))).toBe('learning');
    expect(branchMark(t, c5, () => undefined)).toBeUndefined();
  });
});

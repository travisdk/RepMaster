import { describe, expect, it } from 'vitest';
import { RepertoireBuilder } from '../../src/core/repertoireBuilder';
import type { BuildParams, BuiltNode, BuiltTree } from '../../src/core/repertoireBuilder';
import { fenAfter, flatEngine, mockExplorer, stat } from './mockExplorer';
import type { ExplorerTable } from './mockExplorer';

// The user plays London-like moves of their own: 1.d4 d5 2.Bf4, and wants 2.Bf4 against 1...Nf6 too.
const LINE = 'd4 d5 Bf4';
const table: ExplorerTable = {
  tail: 0,
  lichess: {
    d4: [stat('d5', 600), stat('Nf6', 400)],
    [LINE]: [stat('Nf6', 500), stat('c5', 300)],
    'd4 Nf6 Bf4': [stat('d5', 500), stat('e6', 300)],
    'd4 Nf6': [stat('Bf4', 1)], // not used: the user's own moves come from the masters
  },
  masters: {
    [`${LINE} Nf6`]: [stat('e3', 400)],
    [`${LINE} c5`]: [stat('e3', 400)],
    'd4 Nf6 Bf4 d5': [stat('e3', 400)],
    'd4 Nf6 Bf4 e6': [stat('e3', 400)],
    'd4 Nf6': [stat('Nf3', 400), stat('c4', 100)],
    'd4 Nf6 Nf3': [stat('e6', 100)],
  },
};

const params = (over: Partial<BuildParams> = {}): BuildParams => ({
  color: 'white',
  startFen: fenAfter(LINE),
  prefix: LINE.split(' '),
  coverage: 0.85,
  ratings: [1600],
  maxUserMoves: 3,
  ...over,
});

const find = (tree: BuiltTree, path: string): BuiltNode | undefined => {
  let node: BuiltNode | undefined = tree.nodes[0];
  for (const san of path.split(' ').filter(Boolean)) node = node?.children.map((i) => tree.nodes[i]!).find((n) => n.san === san);
  return node;
};
const build = (over: Partial<BuildParams> = {}, bad: string[] = []) => new RepertoireBuilder({ explorer: mockExplorer(table).client, engine: flatEngine(bad) }).build(params(over));

describe('a line of the user\'s own moves, with the opponent\'s other answers covered', () => {
  it('adds 1...Nf6 and plays 2.Bf4 there again, with the chance of getting there', async () => {
    const tree = await build({ prefixDeviations: true });
    const nf6 = find(tree, 'd4 Nf6');
    expect(nf6).toBeDefined();
    expect(nf6!.isUserMove).toBe(false);
    expect(nf6!.prob).toBeCloseTo(0.4, 5);
    const bf4 = find(tree, 'd4 Nf6 Bf4');
    expect(bf4?.isUserMove).toBe(true);
    expect(bf4?.source).toBe('user');
    // the new branch goes on as usual
    expect(find(tree, 'd4 Nf6 Bf4 d5')).toBeDefined();
    expect(find(tree, 'd4 Nf6 Bf4 d5 e3')?.isUserMove).toBe(true);
  });

  it('never replaces the user\'s own moves: the line stays as it was, move for move', async () => {
    const tree = await build({ prefixDeviations: true });
    const own = ['d4', 'd5', 'Bf4'].map((_, i) => find(tree, LINE.split(' ').slice(0, i + 1).join(' '))!);
    expect(own.map((n) => [n.san, n.source])).toEqual([['d4', 'opening'], ['d5', 'opening'], ['Bf4', 'opening']]);
    expect(own[0]!.isUserMove).toBe(true);
    expect(own[0]!.children.map((i) => tree.nodes[i]!.san).sort()).toEqual(['Nf6', 'd5']);
    // below 1.d4 d5 the user still has exactly the one move of the line
    expect(tree.nodes[own[1]!.id]!.children.map((i) => tree.nodes[i]!.san)).toEqual(['Bf4']);
  });

  it('chooses the usual move when the move of the line loses too much in the new position', async () => {
    const tree = await build({ prefixDeviations: true }, ['d4 Nf6|Bf4']);
    expect(find(tree, 'd4 Nf6 Bf4')).toBeUndefined();
    const usual = find(tree, 'd4 Nf6 Nf3');
    expect(usual?.isUserMove).toBe(true);
    expect(usual?.source).not.toBe('user');
  });

  it('with the choice off, only what comes after 2.Bf4 is built', async () => {
    const tree = await build({ prefixDeviations: false });
    expect(find(tree, 'd4 Nf6')).toBeUndefined();
    expect(find(tree, `${LINE} Nf6 e3`)).toBeDefined();
    expect(find(tree, 'd4')!.children).toHaveLength(1);
  });
});

describe('the first moves the user plays on a board', () => {
  it('turns moves into SAN and positions, and stops at a move that cannot be played', async () => {
    const { ownLine, ownLineAfter, ownLineText } = await import('../../src/core/ownLine');
    const line = ownLine(['d2d4', 'd7d5', 'c1f4']);
    expect(line.sans).toEqual(['d4', 'd5', 'Bf4']);
    expect(line.fens).toHaveLength(4);
    expect(line.fens.at(-1)).toBe(fenAfter('d4 d5 Bf4'));
    expect(ownLineText(line)).toBe('1. d4 d5 2. Bf4');
    expect(ownLine(['d2d4', 'e7e3', 'c1f4']).sans).toEqual(['d4']); // e7-e3 is not a move
    expect(ownLineAfter(ownLine(['d2d4']), 'd7', 'd5')?.sans).toEqual(['d4', 'd5']);
    expect(ownLineAfter(ownLine(['d2d4']), 'd2', 'd5')).toBeUndefined();
  });
});

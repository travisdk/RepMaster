import { beforeEach, describe, expect, it } from 'vitest';
import { nameFit } from '../../src/core/nameFit';
import { RepertoireBuilder } from '../../src/core/repertoireBuilder';
import type { BuildParams } from '../../src/core/repertoireBuilder';
import { buildTree, parseChapters } from '../../src/core/pgn';
import { Repos } from '../../src/data/repositories';
import { splitOpening } from '../../src/data/splitOpening';
import { realCatalog } from './helpers';
import { fenAfter, flatEngine, mockExplorer, stat } from './mockExplorer';
import type { ExplorerTable } from './mockExplorer';
import { memoryDb } from './nodeDriver';

const catalog = realCatalog();

/** 1.d4 Nf6 as the user's own moves; White also plays 1.e4, and Black's answer to it is the Sicilian. */
const table: ExplorerTable = {
  tail: 0,
  lichess: {
    '': [stat('e4', 600), stat('d4', 400)],
    'd4 Nf6': [stat('c4', 500)],
    e4: [stat('c5', 100)],
    'e4 c5': [stat('Nf3', 500)],
  },
  masters: { 'd4 Nf6 c4': [stat('e6', 400)], e4: [stat('c5', 400)], 'e4 c5 Nf3': [stat('d6', 400)] },
};
const build = (over: Partial<BuildParams> = {}) =>
  new RepertoireBuilder({ explorer: mockExplorer(table).client, engine: flatEngine([]) }).build({
    color: 'black',
    startFen: fenAfter('d4 Nf6'),
    prefix: ['d4', 'Nf6'],
    prefixDeviations: true,
    coverage: 0.95,
    ratings: [1600],
    maxUserMoves: 2,
    ...over,
  });
const firstMoves = (tree: { nodes: { parent: number | null; san: string }[] }) => tree.nodes.filter((n) => n.parent === 0).map((n) => n.san);

describe('building from the user\'s own first moves as Black', () => {
  it('does not add White\'s other first moves unless asked', async () => {
    const tree = await build();
    expect(firstMoves(tree)).toEqual(['d4']);
    // and 1.d4 counts as given: what follows is not pruned or scored as if it were one choice among White's moves
    expect(tree.nodes[1]!.prob).toBe(1);
  });

  it('adds them when asked for separately', async () => {
    expect(firstMoves(await build({ otherFirstMoves: true }))).toEqual(['d4', 'e4']);
  });
});

const tree = (pgn: string) => buildTree(parseChapters(`[Event "x"]\n\n${pgn} *`)[0]!.game, 'black')!;
const MIXED = '1. d4 (1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6) 1... Nf6 2. c4 e6';

describe('the name against the moves', () => {
  it('says nothing about a name that fits, a numbered one, or one the user made up', () => {
    expect(nameFit(catalog, tree('1. d4 Nf6 2. c4 e6'), 'Indian Defense (2)')).toBeUndefined();
    expect(nameFit(catalog, tree(MIXED), 'My black lines')).toBeUndefined();
  });

  it('finds the first move that is another opening, and names it where it forks or ends', () => {
    const fit = nameFit(catalog, tree(MIXED), 'Indian Defense')!;
    expect(fit.fitting.map((b) => b.san)).toEqual(['d4']);
    expect(fit.foreign.map((b) => [b.san, b.suggestion?.title])).toEqual([['e4', 'Sicilian Defense: Najdorf Variation']]);
  });

  it('a name that fits nothing has no fitting move', () => {
    const fit = nameFit(catalog, tree('1. e4 c5 2. Nf3'), 'Indian Defense')!;
    expect(fit.fitting).toEqual([]);
    expect(fit.foreign[0]!.suggestion?.title).toBe('Sicilian Defense');
  });
});

describe('renaming and splitting', () => {
  let repos: Repos;
  beforeEach(async () => {
    repos = new Repos(await memoryDb());
  });
  const create = (pgn: string) => repos.openings.create({ name: 'Indian Defense', color: 'black', sourceKind: 'built', buildOpts: '{"path":["Indian Defense"],"coverage":0.85,"ratings":[1600],"speeds":["rapid"]}' }, tree(pgn), 1);
  const movesOf = async (id: number) => (await repos.openings.getTree(id, 'black'))!.nodes;

  it('renames, and places the opening there in the catalog', async () => {
    const id = await create('1. e4 c5');
    const s = nameFit(catalog, (await repos.openings.getTree(id, 'black'))!, 'Indian Defense')!.foreign[0]!.suggestion!;
    await repos.openings.rename(id, s.title, s.catalogId);
    expect(await repos.openings.get(id)).toMatchObject({ name: 'Sicilian Defense', catalogOpeningId: s.catalogId });
  });

  it('splits, and every card, review and learned line follows its move', async () => {
    const id = await create(MIXED);
    const before = await movesOf(id);
    const mine = before.filter((n) => n.isUserMove);
    await repos.cards.ensureCards(id, mine.map((n) => n.id), 100);
    for (const [i, n] of mine.entries()) {
      const after = { due: 1000 + i, stability: i + 1, difficulty: 5, scheduledDays: 1, learningSteps: 0, reps: 1, lapses: 0, state: 2, lastReview: 500 };
      await repos.cards.saveReview({ openingId: id, nodeId: n.id, after, fails: i, log: { ...after, rating: 'good', stateBefore: 0, reviewedAt: 500 }, durationMs: 1, wrongAttempts: 0, hintUsed: false, wasNew: true } as never);
    }
    for (const leaf of before.filter((n) => n.children.length === 0)) await repos.openings.markLineLearned(id, leaf.id, 7);
    // what each move has, told by its path so it can be found again after the ids change
    const snapshot = async (ids: number[]) => {
      const out: Record<string, unknown> = {};
      const db = (repos.openings as unknown as { db: { select(sql: string, args: unknown[]): Promise<Record<string, unknown>[]> } }).db;
      for (const openingId of ids) {
        const nodes = await movesOf(openingId);
        const path = (i: number): string => (i === 0 ? '' : `${path(nodes[i]!.parent!)} ${nodes[i]!.san}`);
        for (const table of ['review_card', 'review_log', 'learned_line']) {
          for (const r of await db.select(`SELECT * FROM ${table} WHERE user_opening_id = ?`, [openingId])) {
            const { user_opening_id: _o, node_idx, leaf_idx, id: _id, ...rest } = r;
            out[`${table} ${path(Number(node_idx ?? leaf_idx))}`] = rest;
          }
        }
      }
      return out;
    };
    const had = await snapshot([id]);
    expect(Object.keys(had).length).toBeGreaterThan(6);

    const [other] = await splitOpening(repos, catalog, id, 200);
    expect(await repos.openings.get(id)).toMatchObject({ name: 'Indian Defense' });
    expect(await repos.openings.get(other!)).toMatchObject({ name: 'Sicilian Defense: Najdorf Variation', color: 'black', sourceKind: 'built' });
    expect(firstMoves({ nodes: await movesOf(id) })).toEqual(['d4']);
    expect(firstMoves({ nodes: await movesOf(other!) })).toEqual(['e4']);
    expect((await movesOf(id)).length + (await movesOf(other!)).length).toBe(before.length + 1);
    expect(await snapshot([id, other!])).toEqual(had);
  });
});

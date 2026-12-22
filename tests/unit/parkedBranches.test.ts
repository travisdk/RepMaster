import { beforeEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { parsePgn } from 'chessops/pgn';
import { branchStatus, linesThrough, ownStart, parkedTops, pruneBranch, subtreeIds } from '../../src/core/branches';
import { computeCoverage } from '../../src/core/extend';
import { findGaps } from '../../src/core/gaps';
import { buildTree, parseChapters } from '../../src/core/pgn';
import { trainableNodeIds } from '../../src/core/repertoireChoice';
import { buildLines, leaves, userMoves } from '../../src/core/tree';
import type { OpeningTree } from '../../src/core/types';
import type { SqlDriver } from '../../src/data/driver';
import { Repos } from '../../src/data/repositories';
import { MIGRATIONS, migrate } from '../../src/data/schema';
import { fenAfter, mockExplorer, stat } from './mockExplorer';
import type { ExplorerTable } from './mockExplorer';
import { memoryDb } from './nodeDriver';

const NOW = new Date('2026-03-10T10:00:00').getTime();

// Black's repertoire with three lines: 3. Bb5 a6 (main), 3. Bc4 Bc5 (a variation of 3. Bb5) and 2. Bc4 Nf6.
const LINES = '1. e4 e5 2. Nf3 (2. Bc4 Nf6) 2... Nc6 3. Bb5 (3. Bc4 Bc5) 3... a6';

let repos: Repos;
beforeEach(async () => {
  repos = new Repos(await memoryDb());
});

/** Adds the three lines as Black's opening, with a card for every user move (as Learn gives them). */
async function addLines() {
  const tree = buildTree(parseChapters(LINES)[0]!.game, 'black')!;
  const id = await repos.openings.create({ name: 'Lines', color: 'black', sourceKind: 'pgn' }, tree, NOW);
  const loaded = (await repos.openings.getTree(id, 'black'))!;
  await repos.cards.ensureCards(
    id,
    userMoves(loaded).map((n) => n.id),
    NOW,
  );
  return { id, tree: loaded };
}

/** The last move of the line that ends with this move (the leaf of that line). */
const leafNamed = (tree: OpeningTree, san: string) => leaves(tree).find((l) => tree.nodes[l]!.san === san)!;

async function cardCount(id: number): Promise<number> {
  return (await repos.db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM review_card WHERE user_opening_id = ?`, [id]))[0]!.n;
}

describe('set aside: a branch is taken out of the training, and can be taken back', () => {
  it('the branch is not trained or in the lines, its cards and progress stay', async () => {
    const { id, tree } = await addLines();
    const bc5 = leafNamed(tree, 'Bc5');
    const branch = ownStart(tree, bc5)!;
    expect(tree.nodes[branch]!.san).toBe('Bc4'); // the move that sets the line apart
    const statsBefore = (await repos.openings.stats(NOW)).get(id)!;
    const cardsBefore = await cardCount(id);
    expect(buildLines(tree, trainableNodeIds(tree))).toHaveLength(3);

    await repos.openings.markLineLearned(id, bc5, NOW);
    await repos.openings.setParked(id, branch, true);

    const parked = (await repos.openings.getTree(id, 'black'))!;
    expect(parked.nodes[branch]!.parked).toBe(true);
    expect(parkedTops(parked)).toEqual([branch]);
    const trained = trainableNodeIds(parked);
    expect(trained.has(branch) || trained.has(bc5)).toBe(false);
    expect(buildLines(parked, trained)).toHaveLength(2); // Learn and the lines list leave the branch out
    // nothing is deleted: the cards, and the learned line of the branch, are still there
    expect(await cardCount(id)).toBe(cardsBefore);
    expect((await repos.openings.learnedLines(id)).has(bc5)).toBe(true);
    // Drill and today's plan do not count the branch
    const stats = (await repos.openings.stats(NOW)).get(id)!;
    expect(stats.totalMoves).toBe(statsBefore.totalMoves - 1); // Bc5 is no longer trained
    const row = (await repos.openings.get(id))!;
    const [drill] = await repos.cards.loadAll([row], new Map([[id, parked]]));
    expect([...drill!.cards.keys()]).not.toContain(bc5);
    expect(branchStatus(parked, branch, await repos.openings.learnedLines(id))).toBe('parked');
  });

  it('taking the branch back gives back exactly what was there before', async () => {
    const { id, tree } = await addLines();
    const bc5 = leafNamed(tree, 'Bc5');
    const branch = ownStart(tree, bc5)!;
    const statsBefore = (await repos.openings.stats(NOW)).get(id);
    const trainedBefore = [...trainableNodeIds(tree)].sort();

    await repos.openings.markLineLearned(id, bc5, NOW);
    await repos.openings.setParked(id, branch, true);
    await repos.openings.setParked(id, branch, false);

    const back = (await repos.openings.getTree(id, 'black'))!;
    expect(back.nodes[branch]!.parked).toBe(false);
    expect([...trainableNodeIds(back)].sort()).toEqual(trainedBefore);
    expect((await repos.openings.stats(NOW)).get(id)).toEqual(statsBefore);
    expect((await repos.openings.learnedLines(id)).has(bc5)).toBe(true);
  });

  it('a move set aside inside a parked branch is kept: taking back the top keeps it set aside', async () => {
    const { id, tree } = await addLines();
    const bc5 = leafNamed(tree, 'Bc5');
    const branch = ownStart(tree, bc5)!;
    await repos.openings.setParked(id, bc5, true);
    await repos.openings.setParked(id, branch, true);
    await repos.openings.setParked(id, branch, false);
    const back = (await repos.openings.getTree(id, 'black'))!;
    expect(back.nodes[bc5]!.parked).toBe(true);
    expect(trainableNodeIds(back).has(bc5)).toBe(false);
  });

  it('a parked branch is not searched for gaps; its moves count as covered for "build on"', async () => {
    // White's repertoire from the Italian: the black move Bc5 is the branch to park
    const table: ExplorerTable = {
      tail: 0,
      lichess: {
        'e4': [stat('e5', 1000)],
        'e4 e5 Nf3': [stat('Nc6', 1000)],
        'e4 e5 Nf3 Nc6 Bc4': [stat('Bc5', 600), stat('Nf6', 300), stat('Be7', 100)],
        'e4 e5 Nf3 Nc6 Bc4 Bc5 c3': [stat('Nf6', 500), stat('d6', 500)],
        'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4': [stat('exd4', 800), stat('Bb6', 200)],
      },
      masters: {},
    };
    const study = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4';
    const white = buildTree(parsePgn(`[Event "x"]\n\n${study} *`)[0]!, 'white')!;
    const bc5Node = white.nodes.find((n) => n.san === 'Bc5')!.id;

    const open = mockExplorer(table);
    const before = await findGaps(white, open.client, { ratings: [1600] });
    expect(before.some((g) => g.line.includes('Bc5'))).toBe(true);

    const parked: OpeningTree = { ...white, nodes: white.nodes.map((n) => (n.id === bc5Node ? { ...n, parked: true } : n)) };
    const x = mockExplorer(table);
    const after = await findGaps(parked, x.client, { ratings: [1600] });
    expect(after.some((g) => g.line.includes('Bc5'))).toBe(false);
    expect(after.some((g) => g.opponentMove?.san === 'Nf6' && g.line === '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6')).toBe(true);
    expect(x.requests.some((r) => r.fen === fenAfter('e4 e5 Nf3 Nc6 Bc4 Bc5'))).toBe(false);

    const cov = await computeCoverage(parked, mockExplorer(table).client, { ratings: [1600] });
    const covOpen = await computeCoverage(white, mockExplorer(table).client, { ratings: [1600] });
    expect(cov.coverage).toBeGreaterThanOrEqual(covOpen.coverage); // the games that go to Bc5 count as covered
  });
});

describe('delete: a branch is removed for good, with its cards, its log and its learned lines', () => {
  it('removes the moves, cards, log and learned lines of the branch, and leaves the rest as it was', async () => {
    const { id, tree } = await addLines();
    const bc5 = leafNamed(tree, 'Bc5');
    const a6 = leafNamed(tree, 'a6');
    const branch = ownStart(tree, bc5)!;
    await repos.openings.markLineLearned(id, bc5, NOW);
    await repos.openings.markLineLearned(id, a6, NOW);
    const log = await repos.db.execute(
      `INSERT INTO review_log (user_opening_id, node_idx, rating, state_before, due, stability, difficulty, scheduled_days, reviewed_at, duration_ms, wrong_attempts, hint_used, was_new)
       VALUES (?, ?, 'good', 0, ?, 1, 5, 1, ?, 1000, 0, 0, 1)`,
      [id, bc5, NOW, NOW],
    );
    expect(log.rowsAffected).toBe(1);
    const cardsBefore = await cardCount(id);
    const movesBefore = tree.nodes.length;

    const removed = await repos.openings.deleteBranch(id, branch);
    expect(removed).toEqual({ moves: 2, lines: 1 }); // Bc4 and Bc5, the one line through them

    const after = (await repos.openings.getTree(id, 'black'))!;
    expect(after.nodes).toHaveLength(movesBefore - 2);
    expect(after.nodes.some((n) => n.san === 'Bc5')).toBe(false);
    expect(buildLines(after, trainableNodeIds(after))).toHaveLength(2);
    expect(await cardCount(id)).toBe(cardsBefore - 1); // the card of Bc5 (Bc4 is the opponent's move)
    expect((await repos.db.select(`SELECT * FROM review_log WHERE user_opening_id = ?`, [id]))).toHaveLength(0);
    // the learned line of the one left (a6) is still learned, under its new number
    const learned = await repos.openings.learnedLines(id);
    expect(learned.size).toBe(1);
    expect(after.nodes[[...learned][0]!]!.san).toBe('a6');
  });

  it('the root of an opening cannot be deleted here', async () => {
    const { id } = await addLines();
    expect(await repos.openings.deleteBranch(id, 0)).toBeUndefined();
    expect((await repos.openings.getTree(id, 'black'))!.nodes.length).toBeGreaterThan(1);
  });

  it('deleting the chosen move of a position gives the position another of the user\'s moves as its choice', async () => {
    // Black has two moves after 3. Bb5: a6 and Nf6. One of them is chosen, the other set aside.
    const pgn = '1. e4 e5 2. Nf3 Nc6 3. Bb5 (3. Bc4) 3... a6 (3... Nf6)';
    const tree = buildTree(parseChapters(pgn)[0]!.game, 'black')!;
    const id = await repos.openings.create({ name: 'Choice', color: 'black', sourceKind: 'pgn' }, tree, NOW);
    const loaded = (await repos.openings.getTree(id, 'black'))!;
    const sameSpot = loaded.nodes.filter((n) => n.isUserMove && n.san !== 'e5' && n.san !== 'Nc6');
    const chosen = sameSpot.find((n) => n.main)!;
    const other = sameSpot.find((n) => !n.main)!;
    expect(chosen && other).toBeTruthy();
    expect(chosen.san === 'a6' || chosen.san === 'Nf6').toBe(true);

    await repos.openings.deleteBranch(id, chosen.id);
    const after = (await repos.openings.getTree(id, 'black'))!;
    const survivor = after.nodes.find((n) => n.san === other.san)!;
    expect(survivor.main).toBe(true);
    expect(survivor.trained).toBe(true);
  });
});

describe('the pruning helper keeps the tree sound', () => {
  it('renumbers so that parents point at the new ids, and lines keep their order', () => {
    const tree = { color: 'white', startFen: '', nodes: [] } as unknown as OpeningTree;
    const nodes = [
      { id: 0, parent: null, children: [1, 2] },
      { id: 1, parent: 0, children: [3] },
      { id: 2, parent: 0, children: [] },
      { id: 3, parent: 1, children: [] },
    ].map((n) => ({ ...n, ply: 1, san: 'x', uci: 'x', fen: '', fenBefore: '', comment: '', shapes: [], isUserMove: false }));
    const built = { ...tree, nodes } as OpeningTree;
    expect(subtreeIds(built, 1)).toEqual([1, 3]);
    expect(linesThrough(built)).toEqual([2, 1, 1, 1]);
    const { tree: out, map } = pruneBranch(built, 1);
    expect(out.nodes.map((n) => n.id)).toEqual([0, 1]); // the two dropped nodes are gone, the rest is numbered in order
    expect(out.nodes[0]!.children).toEqual([1]);
    expect(map.get(2)).toBe(1);
    expect(map.has(3)).toBe(false);
  });
});

describe('migration 14 on a database from version 13', () => {
  it('adds the parked column with every existing move not parked, and keeps roles and trained as they were', async () => {
    const db = new DatabaseSync(':memory:');
    const driver: SqlDriver = {
      async execute(sql, params = []) {
        const r = db.prepare(sql).run(...params);
        return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) };
      },
      async select<T>(sql: string, params = []) {
        return db.prepare(sql).all(...params) as T[];
      },
    };
    // the schema as it was before migration 14
    await driver.execute(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    for (const group of MIGRATIONS.slice(0, 13)) for (const sql of group) await driver.execute(sql);
    await driver.execute(`INSERT INTO meta (key, value) VALUES ('schema_version', '13')`);
    await driver.execute(
      `INSERT INTO user_opening (id, name, color, source_kind, start_fen, created_at) VALUES (1, 'Old', 'black', 'pgn', 'start', 0)`,
    );
    const moves: [number, number | null, number, string, number, number][] = [
      // idx, parent, is_user_move, san, main, trained
      [0, null, 0, '', 1, 1],
      [1, 0, 0, 'e4', 1, 1],
      [2, 1, 1, 'e5', 1, 1],
      [3, 2, 1, 'Nf6', 0, 0], // set aside, as version 13 stored it
      [4, 2, 1, 'Nc6', 1, 1],
    ];
    for (const [idx, parent, user, san, main, trained] of moves) {
      await driver.execute(
        `INSERT INTO move_node (user_opening_id, idx, parent_idx, ply, san, uci, fen_before, fen, is_user_move, main, trained, decided)
         VALUES (1, ?, ?, ?, ?, ?, 'f', 'f', ?, ?, ?, 1)`,
        [idx, parent, idx, san, san, user, main, trained],
      );
    }

    await migrate(driver);

    const rows = await driver.select<{ idx: number; parked: number; main: number; trained: number; san: string }>(
      `SELECT idx, parked, main, trained, san FROM move_node ORDER BY idx`,
    );
    expect(rows.map((r) => r.parked)).toEqual([0, 0, 0, 0, 0]);
    expect(rows.map((r) => [r.main, r.trained])).toEqual([
      [1, 1],
      [1, 1],
      [1, 1],
      [0, 0],
      [1, 1],
    ]);
    expect((await driver.select<{ value: string }>(`SELECT value FROM meta WHERE key='schema_version'`))[0]!.value).toBe('14');
    const tree = (await new Repos(driver).openings.getTree(1, 'black'))!;
    expect(tree.nodes.find((n) => n.san === 'Nf6')).toMatchObject({ main: false, trained: false, parked: false });
  });
});

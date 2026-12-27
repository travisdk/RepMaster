import { beforeEach, describe, expect, it } from 'vitest';
import { childrenOf, familyIds, sumStats, topLevel } from '../../src/core/family';
import { divideIncoming, findMergeConflicts } from '../../src/core/mergeConflicts';
import { parseChapters, treeFromPgn } from '../../src/core/pgn';
import { trainableNodeIds } from '../../src/core/repertoireChoice';
import { todayPlan } from '../../src/core/dailyPlan';
import { DrillSession, planDrill } from '../../src/core/drill';
import { chooseMoveIn } from '../../src/data/builtRepertoire';
import { commitImport, planImport, prepareCandidates } from '../../src/data/importer';
import type { Resolution } from '../../src/data/importer';
import { Repos } from '../../src/data/repositories';
import { moveBranchToSub } from '../../src/data/subOpenings';
import type { Color, OpeningTree } from '../../src/core/types';
import { realCatalog } from './helpers';
import { memoryDb } from './nodeDriver';
import { createOpening, nodeAt, send, syncBoth, world } from './syncHelpers';

const NOW = Date.parse('2026-05-01T10:00:00Z');
const catalog = realCatalog();
let repos: Repos;
beforeEach(async () => {
  repos = new Repos(await memoryDb());
});

const ACCELERATED = '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6 5. Nc3 Bg7 *';
const HYPER = '1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Bg7 5. Nc3 Nc6 *';

const planOf = (pgn: string, color: Color = 'black') => {
  const cands = prepareCandidates(catalog, parseChapters(pgn)).map((c) => ({ ...c, color }));
  return planImport(repos, catalog, cands, { kind: 'pgn' });
};

/** The Accelerated Dragon, learned: every move has a card, the first one reviewed. */
async function accelerated(): Promise<number> {
  const res = await commitImport(repos, await planOf(ACCELERATED), [], NOW);
  const id = res.ids[0]!;
  const tree = await treeOfId(id);
  await repos.cards.ensureCards(id, tree.nodes.filter((n) => n.isUserMove).map((n) => n.id), NOW);
  await repos.db.execute(`UPDATE review_card SET reps = 4, state = 2, scheduled_days = 12, last_review = ? WHERE user_opening_id = ?`, [NOW, id]);
  return id;
}

async function treeOfId(id: number): Promise<OpeningTree> {
  const row = (await repos.openings.get(id))!;
  return (await repos.openings.getTree(id, row.color))!;
}
const reps = async (id: number) => (await repos.db.select<{ n: number; reps: number }>(`SELECT COUNT(*) AS n, SUM(reps) AS reps FROM review_card WHERE user_opening_id = ?`, [id]))[0]!;
/** The move at Black's second turn (both Dragons play Nc6 and g6 again later). */
const move = async (id: number, san: string) => (await treeOfId(id)).nodes.find((n) => n.san === san && n.ply === 4)!;

async function mergeHyper(choice: 'keep' | 'switch' | 'sub') {
  const planned = await planOf(HYPER);
  const twin = planned[0]!.twin!;
  const resolution: Resolution = { conflicts: { [twin.conflicts[0]!.key]: choice }, subName: twin.subName };
  return commitImport(repos, planned, ['merge'], NOW, { catalog, resolutions: [resolution] });
}

describe('conflicts when new lines are added', () => {
  it('finds each position where the two play different moves, and nothing else', () => {
    const base = treeFromPgn(ACCELERATED, 'black')!;
    const found = findMergeConflicts(base, treeFromPgn(HYPER, 'black')!);
    expect(found.map((c) => [c.ply, c.mine.san, c.theirs.san])).toEqual([[4, 'Nc6', 'g6']]);
    expect(findMergeConflicts(base, base)).toEqual([]);
    // another move of the opponent's is no conflict
    expect(findMergeConflicts(base, treeFromPgn('1. e4 c5 2. c3 d5 *', 'black')!)).toEqual([]);
  });

  it('the import plan names the sub-opening after the catalog and offers the choice for a related opening', async () => {
    await accelerated();
    const twin = (await planOf(HYPER))[0]!.twin!;
    expect(twin.kinship).toBe('related');
    expect(twin.subName).toBe('Sicilian Defense: Hyperaccelerated Dragon');
    expect(twin.conflicts).toHaveLength(1);
  });

  it('keep mine: the new move is added set aside, and nothing of the old one changes', async () => {
    const id = await accelerated();
    const before = await reps(id);
    const res = await mergeHyper('keep');
    expect(res.merged[0]!.result).toMatchObject({ added: 0, switched: [] });
    expect(res.merged[0]!.result.aside).toBeGreaterThan(0);
    expect((await move(id, 'Nc6')).main).toBe(true);
    expect((await move(id, 'g6')).main).toBe(false);
    expect(await reps(id)).toEqual(before);
  });

  it('switch: the new move is chosen and gets cards; the old one is set aside with its progress', async () => {
    const id = await accelerated();
    const before = await reps(id);
    const res = await mergeHyper('switch');
    expect(res.merged[0]!.result.switched).toEqual([{ ply: 4, from: 'Nc6', to: 'g6' }]);
    const tree = await treeOfId(id);
    const second = tree.nodes.filter((n) => n.ply === 4);
    expect(second.map((n) => [n.san, n.main])).toEqual([['Nc6', false], ['g6', true]]);
    expect(trainableNodeIds(tree).has(second[1]!.id)).toBe(true);
    const after = await reps(id);
    expect(after.reps).toBe(before.reps);
    expect(after.n).toBeGreaterThan(before.n);
  });

  it('save as a sub-opening: a group holds the two, and both keep one move per position', async () => {
    const id = await accelerated();
    const before = await reps(id);
    const res = await mergeHyper('sub');
    expect(res.merged).toEqual([]);
    expect(res.subs).toHaveLength(1);
    const rows = await repos.openings.list();
    const [group] = topLevel(rows);
    expect(topLevel(rows)).toHaveLength(1);
    expect(group).toMatchObject({ name: 'Sicilian Defense', sourceKind: 'group', color: 'black' });
    expect(childrenOf(rows, group!.id).map((r) => r.name).sort()).toEqual(['Sicilian Defense: Accelerated Dragon, Modern Variation', 'Sicilian Defense: Hyperaccelerated Dragon']);
    const sub = await treeOfId(res.subs[0]!.id);
    expect(sub.nodes.find((n) => n.san === 'g6' && n.ply === 4)!.main).toBe(true);
    expect((await move(id, 'Nc6')).main).toBe(true);
    expect(await reps(id)).toEqual(before);
    expect(res.ids[0]).toBe(res.subs[0]!.id);
  });

  it('"sub-opening of …" for a related opening puts the new one under it', async () => {
    const id = await accelerated();
    const res = await commitImport(repos, await planOf(HYPER), ['sub'], NOW, { catalog });
    expect((await repos.openings.get(res.ids[0]!))!.parentId).toBe(id);
    expect((await repos.openings.get(id))!.parentId).toBeNull();
  });

  it('with only some conflicts going to the sub-opening, the rest is added to the opening', () => {
    const base = treeFromPgn('1. e4 e5 2. Nf3 ( 2. Bc4 Nf6 ) 2... Nc6 *', 'black')!;
    const incoming = treeFromPgn('1. e4 e5 2. Nf3 ( 2. Bc4 Bc5 ) 2... d6 *', 'black')!;
    const conflicts = findMergeConflicts(base, incoming);
    expect(conflicts.map((c) => c.theirs.san).sort()).toEqual(['Bc5', 'd6']);
    const away = conflicts.find((c) => c.theirs.san === 'd6')!;
    const { sub, rest } = divideIncoming(incoming, conflicts, { [away.key]: 'sub' });
    expect(sub!.nodes.map((n) => n.san)).toContain('d6');
    expect(sub!.nodes.map((n) => n.san)).not.toContain('Bc5');
    expect(rest!.nodes.map((n) => n.san)).not.toContain('d6');
    expect(rest!.nodes.map((n) => n.san)).toContain('Bc5');
  });
});

describe('changing the move in the tree', () => {
  it('"Play this move instead" trains the other branch and keeps every card', async () => {
    const id = await accelerated();
    await mergeHyper('keep');
    const g6 = await move(id, 'g6');
    const key = g6.fenBefore.split(' ').slice(0, 4).join(' ');
    await chooseMoveIn(repos, id, await treeOfId(id), key, g6.uci, NOW);
    expect((await move(id, 'Nc6')).main).toBe(false);
    const nc6 = await move(id, 'Nc6');
    // and back again: the old branch is trained with the progress it had
    await chooseMoveIn(repos, id, await treeOfId(id), key, nc6.uci, NOW);
    const cards = await repos.db.select<{ reps: number }>(`SELECT reps FROM review_card WHERE user_opening_id = ? AND node_idx = ?`, [id, nc6.id]);
    expect(cards).toEqual([{ reps: 4 }]);
  });

  it('"Move this branch to a sub-opening" takes the branch with its cards, and the shared moves get a copy', async () => {
    const id = await accelerated();
    await mergeHyper('keep');
    const g6 = await move(id, 'g6');
    // the branch has progress of its own (from a time it was played)
    await repos.db.execute(`INSERT INTO review_card (user_opening_id, node_idx, due, stability, difficulty, scheduled_days, learning_steps, reps, lapses, state, fails, created_at) VALUES (?, ?, ?, 1, 1, 3, 0, 7, 0, 2, 0, ?)`, [id, g6.id, NOW, NOW]);
    const made = (await moveBranchToSub(repos, catalog, id, g6.id, 'Hyper', NOW))!;
    expect((await treeOfId(id)).nodes.some((n) => n.san === 'g6' && n.ply === 4)).toBe(false);
    const sub = await treeOfId(made.id);
    const moved = sub.nodes.find((n) => n.ply === 4)!;
    expect([moved.san, moved.main]).toEqual(['g6', true]);
    const card = async (node: number) => (await repos.db.select<{ reps: number }>(`SELECT reps FROM review_card WHERE user_opening_id = ? AND node_idx = ?`, [made.id, node]))[0];
    expect(await card(moved.id)).toEqual({ reps: 7 });
    expect(await card(sub.nodes.find((n) => n.ply === 2)!.id)).toEqual({ reps: 4 }); // 1…c5, shared
    expect((await repos.openings.get(made.id))!.parentId).toBe(id);
    expect((await move(id, 'Nc6')).main).toBe(true);
  });
});

describe('sub-openings', () => {
  const make = (name: string, color: Color = 'black', pgn = ACCELERATED) =>
    repos.openings.create({ name, color, sourceKind: 'pgn' }, treeFromPgn(pgn, color)!, NOW);
  const parentOf = async (id: number) => (await repos.openings.get(id))!.parentId;

  it('are moved under a parent and out again, one level only and in one colour', async () => {
    const group = await repos.openings.createGroup('Sicilian', 'black', NOW);
    const [a, b] = [await make('A'), await make('B')];
    const white = await make('W', 'white');
    expect(await repos.openings.setParent(a, group)).toBe(true);
    expect(await parentOf(a)).toBe(group);
    expect(await repos.openings.setParent(white, group)).toBe(false);
    expect(await repos.openings.setParent(b, a)).toBe(false); // a is a sub-opening
    expect(await repos.openings.setParent(group, b)).toBe(false); // the group has sub-openings
    expect(await repos.openings.setParent(a, a)).toBe(false);
    expect(await repos.openings.setParent(a, null)).toBe(true);
    expect(await parentOf(a)).toBeNull();
  });

  it('switching the colour of one takes it out of the family', async () => {
    const group = await repos.openings.createGroup('G', 'black', NOW);
    const a = await make('A');
    await repos.openings.setParent(a, group);
    await repos.openings.switchColor(group, 'white');
    expect(await parentOf(a)).toBeNull();
  });

  it.each(['keep', 'delete'] as const)('removing the parent with "%s" sub-openings', async (how) => {
    const parent = await make('P');
    const child = await make('C', 'black', HYPER);
    await repos.openings.setParent(child, parent);
    await repos.openings.remove(parent, how);
    const rows = await repos.openings.list();
    expect(rows.map((r) => [r.name, r.parentId])).toEqual(how === 'keep' ? [['C', null]] : []);
    expect(await repos.db.select(`SELECT 1 FROM move_node WHERE user_opening_id = ?`, [parent])).toEqual([]);
  });

  it('are counted in their parent, in the numbers and in today’s plan', async () => {
    const parent = await make('P');
    const child = await make('C', 'black', HYPER);
    await repos.openings.setParent(child, parent);
    for (const id of [parent, child]) await repos.cards.ensureCards(id, (await treeOfId(id)).nodes.filter((n) => n.isUserMove).map((n) => n.id), NOW);
    const stats = await repos.openings.stats(NOW);
    const sum = sumStats(stats, familyIds(await repos.openings.list(), parent));
    expect(sum.totalMoves).toBe(stats.get(parent)!.totalMoves + stats.get(child)!.totalMoves);
    expect(todayPlan({ dueToday: sum.dueToday, newCards: sum.newCards, newPerDay: 100, newDoneToday: 0, tactics: 0 }).newMoves).toBe(sum.totalMoves);
  });

  it('training "All" asks every opening, although their move numbers are the same', async () => {
    const ids = [await make('A'), await make('B', 'black', HYPER)];
    const trees = new Map<number, OpeningTree>();
    for (const id of ids) {
      trees.set(id, await treeOfId(id));
      await repos.cards.ensureCards(id, trees.get(id)!.nodes.filter((n) => n.isUserMove).map((n) => n.id), NOW);
    }
    const openings = await repos.cards.loadAll((await repos.openings.list()), trees);
    const session = new DrillSession(planDrill(openings, { now: NOW, newPerDay: 100, newDoneToday: 0 }), new Map(openings.map((o) => [o.id, o])), 0.9);
    const asked = new Set<string>();
    for (let step = session.current(); step.kind !== 'done'; step = session.current()) {
      if (step.kind === 'ask') {
        asked.add(`${step.openingId}:${step.node.id}`);
        session.answer(step.node.san, 500, NOW);
      } else session.advanceAuto();
    }
    expect(asked.size).toBe(10);
    expect(session.summary().total).toBe(10);
  });
});

describe('synchronisation of sub-openings', () => {
  it('sends the parent by its global id, also where the local numbers differ, and moving out again', async () => {
    const w = world();
    const a = await w.device();
    const b = await w.device();
    await createOpening(b, 'Only on b', 'white', ['d2d4']);
    const parent = await a.repos.openings.createGroup('Group', 'black', NOW);
    const child = await createOpening(a, 'Child', 'black', ['e2e4 c7c5']);
    await a.repos.openings.setParent(child, parent);
    await syncBoth(a, b);
    const rows = await b.repos.openings.list();
    const group = rows.find((r) => r.name === 'Group')!;
    expect(rows.find((r) => r.name === 'Child')!.parentId).toBe(group.id);
    expect(await nodeAt(b, rows.find((r) => r.name === 'Child')!.id, 'e2e4 c7c5')).toBeDefined();

    await a.repos.openings.setParent(child, null);
    await send(a, b);
    expect((await b.repos.openings.list()).find((r) => r.name === 'Child')!.parentId).toBeNull();
    expect(await a.repos.sync.reconcile()).toBe(0);
    expect(await b.repos.sync.reconcile()).toBe(0);
  });

  it('two devices that put two openings under each other show both on their own', async () => {
    const w = world();
    const a = await w.device();
    const b = await w.device();
    const x = await createOpening(a, 'X', 'black', ['e2e4 c7c5']);
    await createOpening(a, 'Y', 'black', ['e2e4 e7e5']);
    await syncBoth(a, b);
    const idOn = async (d: typeof a, name: string) => (await d.repos.openings.list()).find((r) => r.name === name)!.id;
    await a.repos.openings.setParent(x, await idOn(a, 'Y'));
    await b.repos.openings.setParent(await idOn(b, 'Y'), await idOn(b, 'X'));
    await syncBoth(a, b);
    for (const d of [a, b]) expect((await d.repos.openings.list()).map((r) => r.parentId)).toEqual([null, null]);
  });

  it('takes a pack of format 1, from before sub-openings', async () => {
    const w = world();
    const a = await w.device();
    const b = await w.device();
    await createOpening(a, 'Old', 'white', ['d2d4']);
    const pack = await a.repos.sync.fullPack();
    const old = { ...pack, formatVersion: 1, records: pack.records.map((r) => (r.kind === 'opening' ? { ...r, data: Object.fromEntries(Object.entries(r.data!).filter(([k]) => k !== 'parent_uid')) } : r)) };
    await b.repos.sync.merge(JSON.stringify(old));
    expect((await b.repos.openings.list()).map((r) => [r.name, r.parentId])).toEqual([['Old', null]]);
  });
});

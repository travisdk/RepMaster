import { beforeEach, describe, expect, it } from 'vitest';
import { parseChapters, treeFromPgn } from '../../src/core/pgn';
import { mergeTree } from '../../src/core/mergeLine';
import { trainableNodeIds } from '../../src/core/repertoireChoice';
import { commitImport, planImport, prepareCandidates } from '../../src/data/importer';
import { mergeIntoOpening } from '../../src/data/existingOpenings';
import { Repos } from '../../src/data/repositories';
import type { SqlDriver } from '../../src/data/driver';
import { importCandidates, realCatalog } from './helpers';
import { memoryDb } from './nodeDriver';

const NOW = Date.now();
const catalog = realCatalog();
let db: SqlDriver;
let repos: Repos;
beforeEach(async () => {
  db = await memoryDb();
  repos = new Repos(db);
});

/** The user's Italian as white: 3.Bc4 and 4.c3 in the main line. */
const ITALIAN = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 *';
/** A study with the same start, a different 4th move in the same position (d3, the user's) and a new reply Nf6 with 4.d3. */
const WITH_D3 = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 ( 3... Nf6 4. d3 ) 4. d3 *';

const italianTree = () => treeFromPgn(ITALIAN, 'white')!;

describe('merging a tree into the tree of an opening', () => {
  it('moves that are already there are followed: nothing is added', () => {
    expect(mergeTree(italianTree(), treeFromPgn(ITALIAN, 'white')!)).toEqual({ added: [] });
  });

  it('a new reply becomes a new node below the node it follows, with its comment', () => {
    const base = italianTree();
    const incoming = treeFromPgn('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 *', 'white')!;
    const { added } = mergeTree(base, incoming)!;
    expect(added).toHaveLength(1);
    const c3 = base.nodes.find((n) => n.san === 'c3')!;
    expect(added[0]).toMatchObject({ san: 'Nf6', parent: c3.id, isUserMove: false, id: base.nodes.length });
  });

  it('is undefined when the new tree starts in a position the opening does not have', () => {
    const incoming = { ...treeFromPgn('1. e4 e5 *', 'white')!, startFen: 'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1' };
    expect(mergeTree(italianTree(), incoming)).toBeUndefined();
  });
});

describe('adding a study to an opening the user already has', () => {
  it('keeps the cards and progress of what is there, gives the new trained moves cards, and sets the other move aside', async () => {
    const id = (await importCandidates(repos, prepareCandidates(catalog, parseChapters(ITALIAN)).map((c) => ({ ...c, color: 'white' as const })), { kind: 'study', studyId: 'ITAL' }, NOW)).ids[0]!;
    const base = (await repos.openings.getTree(id, 'white'))!;
    const idx = (san: string) => base.nodes.find((n) => n.san === san)!.id;
    await repos.cards.ensureCards(id, [idx('Bc4'), idx('c3')], NOW);
    await db.execute('UPDATE review_card SET reps = 5, due = ? WHERE user_opening_id = ? AND node_idx = ?', [NOW + 999, id, idx('c3')]);
    await repos.openings.markLineLearned(id, idx('c3'), NOW);

    const result = await mergeIntoOpening(repos, id, treeFromPgn(WITH_D3, 'white')!, NOW);
    expect(result).toEqual({ added: 1, aside: 1, switched: [] });

    const after = (await repos.openings.getTree(id, 'white'))!;
    // what was there keeps its node and its card, untouched
    expect(after.nodes.find((n) => n.san === 'c3')).toMatchObject({ id: idx('c3'), main: true, trained: true });
    const card = await db.select<{ reps: number; due: number }>('SELECT reps, due FROM review_card WHERE user_opening_id = ? AND node_idx = ?', [id, idx('c3')]);
    expect(card).toEqual([{ reps: 5, due: NOW + 999 }]);
    // the user's d3 in the position after 3...Bc5 is set aside, the one after 3...Nf6 is trained and has a card
    const d3s = after.nodes.filter((n) => n.san === 'd3');
    const underBc5 = d3s.find((n) => after.nodes[n.parent!]!.san === 'Bc5')!;
    const underNf6 = d3s.find((n) => after.nodes[n.parent!]!.san === 'Nf6')!;
    expect(underBc5).toMatchObject({ main: false, trained: false });
    expect(underNf6.main).toBe(true);
    expect(trainableNodeIds(after).has(underNf6.id)).toBe(true);
    expect(await repos.openings.learnedLines(id)).toEqual(new Set([idx('c3')]));
    const newCards = await db.select<{ node_idx: number }>('SELECT node_idx FROM review_card WHERE user_opening_id = ?', [id]);
    expect(newCards.map((c) => c.node_idx)).toContain(underNf6.id);
    expect(newCards.map((c) => c.node_idx)).not.toContain(underBc5.id);
  });
});

describe('a same opening is found before saving, and the choice is kept', () => {
  const cands = (text: string) => prepareCandidates(catalog, parseChapters(text)).map((c) => ({ ...c, color: 'white' as const }));

  it('a second Italian as white is a twin: merged into the first when chosen', async () => {
    const first = await importCandidates(repos, cands(ITALIAN), { kind: 'study', studyId: 'ITAL' }, NOW);
    const planned = await planImport(repos, catalog, cands(WITH_D3), { kind: 'study', studyId: 'OTHER' });
    expect(planned).toHaveLength(1);
    expect(planned[0]!.twin).toMatchObject({ row: { id: first.ids[0] }, canMerge: true });

    const saved = await commitImport(repos, planned, ['merge'], NOW);
    expect(saved.ids).toEqual([first.ids[0]]);
    expect(saved.merged[0]!.result).toEqual({ added: 1, aside: 1, switched: [] });
    expect(await repos.openings.list()).toHaveLength(1);
  });

  it('a second Italian as white is saved as a separate opening with its own name when chosen', async () => {
    await importCandidates(repos, cands(ITALIAN), { kind: 'study', studyId: 'ITAL' }, NOW);
    const planned = await planImport(repos, catalog, cands(WITH_D3), { kind: 'study', studyId: 'OTHER' });
    const saved = await commitImport(repos, planned, ['separate'], NOW);
    expect(saved.created).toBe(1);
    const names = (await repos.openings.list()).map((r) => r.name).sort();
    expect(names).toHaveLength(2);
    expect(new Set(names).size).toBe(2);
  });

  it('nothing is saved without the user having chosen', async () => {
    await importCandidates(repos, cands(ITALIAN), { kind: 'study', studyId: 'ITAL' }, NOW);
    const planned = await planImport(repos, catalog, cands(WITH_D3), { kind: 'study', studyId: 'OTHER' });
    await expect(commitImport(repos, planned, [undefined], NOW)).rejects.toThrow(/exists/);
    expect(await repos.openings.list()).toHaveLength(1);
  });

  it('a study that was already added is reused, not compared', async () => {
    const a = await importCandidates(repos, cands(ITALIAN), { kind: 'study', studyId: 'ITAL' }, NOW);
    const planned = await planImport(repos, catalog, cands(ITALIAN), { kind: 'study', studyId: 'ITAL' });
    expect(planned[0]!.reuse?.id).toBe(a.ids[0]);
    expect(planned[0]!.twin).toBeUndefined();
  });
});

describe('the same opening or only a related one', () => {
  const cands = (text: string) => prepareCandidates(catalog, parseChapters(text)).map((c) => ({ ...c, color: 'white' as const }));
  const LONDON = '1. d4 d5 2. Bf4 Nf6 3. e3 g6 4. Nf3 Bg7 5. Be2 *';
  const LONDON_OTHER = '1. d4 d5 2. Bf4 Nf6 3. e3 e6 4. Nf3 ( 4. c4 ) 4... Bd6 *';
  const COLLE = '1. d4 d5 2. Nf3 Nf6 3. e3 g6 4. Bd3 Bg7 *';

  it('two London System lines are the same opening', async () => {
    await importCandidates(repos, cands(LONDON), { kind: 'study', studyId: 'LON1' }, NOW);
    const planned = await planImport(repos, catalog, cands(LONDON_OTHER), { kind: 'study', studyId: 'LON2' });
    expect(planned[0]!.twin).toMatchObject({ kinship: 'same', canMerge: true });
  });

  it('a Colle System line next to the London System the user has is related, not the same', async () => {
    await importCandidates(repos, cands(LONDON), { kind: 'study', studyId: 'LON1' }, NOW);
    const planned = await planImport(repos, catalog, cands(COLLE), { kind: 'study', studyId: 'COLLE' });
    expect(planned[0]!.twin).toMatchObject({ kinship: 'related' });
  });

  it('a related opening is only offered, never saved on its own: the choice is still needed', async () => {
    await importCandidates(repos, cands(LONDON), { kind: 'study', studyId: 'LON1' }, NOW);
    const planned = await planImport(repos, catalog, cands(COLLE), { kind: 'study', studyId: 'COLLE' });
    await expect(commitImport(repos, planned, [undefined], NOW)).rejects.toThrow(/exists/);
    const saved = await commitImport(repos, planned, ['separate'], NOW);
    expect(saved.created).toBe(1);
    expect(await repos.openings.list()).toHaveLength(2);
  });
});

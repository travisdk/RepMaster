import { beforeEach, describe, expect, it } from 'vitest';
import { playUci } from '../../src/core/engine';
import type { AnalyseOptions, Analysis, Engine } from '../../src/core/engine';
import { START_FEN } from '../../src/core/chessutil';
import { missingPositions, readGame } from '../../src/core/mistakes';
import { treeFromPgn } from '../../src/core/pgn';
import { positionKey, trainableNodeIds } from '../../src/core/repertoireChoice';
import { analyseMistakes, collectGames, evaluatePositions, fixMove, repertoireFor, trainPosition } from '../../src/data/mistakes';
import type { MistakeChoice, OpeningFindings } from '../../src/data/mistakes';
import { Repos } from '../../src/data/repositories';
import { realCatalog } from './helpers';
import { memoryDb } from './nodeDriver';

const NOW = Date.parse('2026-05-01T10:00:00Z');
const catalog = realCatalog();

/** A game's moves as PGN; `date` as in the header. */
const game = (moves: string, date = '2026.04.01') => `[Event "?"]\n[Date "${date}"]\n\n${moves} *`;

/** Position (four FEN fields) after moves in SAN, from the start. */
function after(sans: string): string {
  const t = treeFromPgn(`${sans} *`, 'black')!;
  return positionKey(t.nodes.at(-1)!.fen);
}

/** Level everywhere, except the listed positions (score for the side to move). Counts what it is asked. */
function engine(scores: Record<string, number> = {}, onAsk?: (n: number) => void) {
  const asked: string[] = [];
  const e: Engine = {
    async analyse(fen: string, _opts?: AnalyseOptions): Promise<Analysis> {
      asked.push(positionKey(fen));
      onAsk?.(asked.length);
      // any legal move will do as the best one
      const best = ['a7a6', 'a2a3', 'h7h6', 'h2h3'].find((u) => playUci(fen, u))!;
      return { lines: [{ move: best, pv: [best], score: { cp: scores[positionKey(fen)] ?? 0 }, depth: 12, rank: 1 }] };
    },
    stop() {},
    dispose() {},
  };
  return { e, asked };
}

let repos: Repos;
let accelerated: number;
let hyper: number;

beforeEach(async () => {
  repos = new Repos(await memoryDb());
  const make = (name: string, pgn: string) => repos.openings.create({ name, color: 'black', sourceKind: 'pgn' }, treeFromPgn(pgn, 'black')!, NOW);
  accelerated = await make('Accelerated', '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6 *');
  hyper = await make('Hyper', '1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Bg7 *');
});

async function addGames(pgns: string[], result = '1-0', collection = 'Lichess: me') {
  const id = await repos.library.startImport(collection, NOW);
  await repos.library.addGames(
    id,
    pgns.map((pgn) => ({ pgn, white: 'them', black: 'me', year: 2026, result, opening: '', positions: [] })),
  );
  await repos.library.finishImport(id);
}

const choice = (over: Partial<MistakeChoice> = {}): MistakeChoice => ({ sources: ['lichess', 'chesscom', 'played', 'pgn'], scope: { kind: 'all' }, color: 'black', maxUserMoves: 20, names: [], ...over });
const select = async (c: MistakeChoice) => (await collectGames(repos, catalog, c, await repertoireFor(repos, c.color), NOW))!;

describe('the games of a choice', () => {
  it('are picked by source, side, period and opening, the sub-opening a game follows longest', async () => {
    await addGames([game('1. e4 c5 2. Nf3 g6 3. d4'), game('1. e4 c5 2. Nf3 Nc6 3. d4'), game('1. e4 c5 2. Nf3 Nc6', '2025.01.05'), game('1. d4 d5')]);
    await addGames([game('1. e4 c5 2. c3')], '1-0', 'My file');
    expect(await select(choice())).toHaveLength(4); // the file's games have no side until the name is given
    expect(await select(choice({ names: ['ME'] }))).toHaveLength(5);
    expect(await select(choice({ color: 'white' }))).toHaveLength(0);
    expect(await select(choice({ sources: ['chesscom'] }))).toHaveLength(0);
    expect(await select(choice({ months: 12 }))).toHaveLength(3);
    expect(await select(choice({ scope: { kind: 'openings', ids: [hyper] } }))).toHaveLength(1);
    expect(await select(choice({ scope: { kind: 'openings', ids: [accelerated] } }))).toHaveLength(2);
    expect(await select(choice({ scope: { kind: 'family', path: ['Sicilian Defense'] } }))).toHaveLength(3);
  });

  it('includes games against the computer', async () => {
    await repos.games.add({ playedAt: NOW, level: 3, color: 'black', result: '1-0', reason: 'mate', opening: '', hints: 0, pgn: game('1. e4 c5') });
    expect(await select(choice())).toHaveLength(1);
  });

  it('reads the evaluations a game comes with', () => {
    const g = readGame(game('1. e4 { [%eval 0.3] } c5 { [%eval #-2] } 2. Nf3'), 40)!;
    expect(g.evals).toEqual([undefined, { cp: 30 }, { mate: -2 }, undefined]);
    expect(readGame('[SetUp "1"]\n[FEN "8/8/8/8/8/8/4k3/4K3 w - - 0 1"]\n\n*', 40)).toBeUndefined();
  });
});

describe('the analysis', () => {
  it('looks only at the user’s first moves, each position once', async () => {
    await addGames([game('1. e4 c5 2. Nf3 Nc6'), game('1. e4 c5 2. Nf3 Nc6')]);
    const games = await select(choice({ maxUserMoves: 1 }));
    // before and after 1…c5
    expect([...missingPositions(games, 1, () => undefined).keys()].sort()).toEqual([after('1. e4'), after('1. e4 c5')].sort());
  });

  it('takes the game’s own evaluations and keeps what it works out, for later runs', async () => {
    await addGames([game('1. e4 { [%eval 0.2] } c5 { [%eval 0.2] } 2. Nf3 { [%eval 0.2] } Nc6')]);
    const games = await select(choice());
    const first = engine();
    await evaluatePositions(repos, first.e, games, 20, { aborted: false });
    expect(first.asked).toEqual([after('1. e4 c5 2. Nf3 Nc6')]);
    const second = engine();
    await evaluatePositions(repos, second.e, games, 20, { aborted: false });
    expect(second.asked).toEqual([]);
  });

  it('can be stopped and goes on where it was', async () => {
    await addGames([game('1. e4 c5 2. Nf3 Nc6 3. d4 cxd4')]);
    const games = await select(choice());
    const signal = { aborted: false };
    const stopped = engine({}, (n) => n === 3 && (signal.aborted = true));
    expect(await evaluatePositions(repos, stopped.e, games, 20, signal)).toBeUndefined();
    expect((await repos.mistakes.evaluations()).size).toBe(2); // the search cut short is not kept
    const rest = engine();
    const progress: number[] = [];
    await evaluatePositions(repos, rest.e, games, 20, { aborted: false }, (p) => progress.push(p.total));
    expect(rest.asked).toHaveLength(4);
    expect(progress[0]).toBe(4);
  });
});

/** Games with one finding of each kind for Black. */
async function fiveKinds() {
  await addGames([
    // forgot: the Hyperaccelerated plays 4…Bg7
    game('1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Nf6'),
    game('1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Nf6'),
    // a hole: 2.c3 is not covered
    game('1. e4 c5 2. c3 d5'),
    game('1. e4 c5 2. c3 d5'),
    // the Accelerated ends after 4…g6, and 5…Nf6 goes wrong
    game('1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6 5. Nc3 Nf6'),
    // outside the repertoire altogether
    game('1. d4 f5 2. c4 g5'),
    game('1. d4 f5 2. c4 g5'),
  ]);
  return engine({
    [after('1. e4 c5 2. Nf3 g6 3. d4 cxd4 4. Nxd4 Nf6')]: 200,
    [after('1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 g6 5. Nc3 Nf6')]: 400,
    [after('1. d4 f5 2. c4 g5')]: 350,
    // the repertoire's 3…cxd4 is itself a mistake here
    [after('1. e4 c5 2. Nf3 Nc6 3. d4 cxd4')]: 150,
  });
}

describe('what is found', () => {
  it('is divided into the five kinds, in the right sub-opening, the most costly first', async () => {
    const { e } = await fiveKinds();
    const report = (await analyseMistakes(repos, catalog, e, choice(), NOW, { aborted: false }))!;
    const of = (kind: string) => report.findings.filter((f) => f.kind === kind);
    expect(of('forgot')).toMatchObject([{ openingId: hyper, count: 2, expected: { san: 'Bg7' }, played: [{ san: 'Nf6', count: 2 }], score: 0 }]);
    expect(of('weak')).toMatchObject([{ openingId: accelerated, expected: { san: 'cxd4' }, count: 1 }]);
    expect(of('gap')).toMatchObject([{ count: 2, opponent: { san: 'c3' }, played: [{ san: 'd5', count: 2 }] }]);
    expect(of('short')).toMatchObject([{ openingId: accelerated, played: [{ san: 'Nf6' }] }]);
    expect(of('other')).toMatchObject([{ count: 2, played: [{ san: 'g5', count: 2 }] }]);
    const losses = report.findings.map((f) => f.loss);
    expect(losses).toEqual([...losses].sort((a, b) => b - a));
    expect(report.top.map((f) => f.kind)).toEqual(['other', 'forgot']);
    expect(report).toMatchObject({ games: 7, left: 2, gaps: 2 });
    const acc = (await repos.mistakes.report<OpeningFindings>(accelerated))!;
    expect(acc.findings.map((f) => f.kind).sort()).toEqual(['short', 'weak']);
    expect(acc.stats[after('1. e4 c5 2. Nf3 Nc6')]).toMatchObject({ games: 1, left: 0 });
  });

  it('"Train this position" gives a card in the right sub-opening, and a repeated mistake elsewhere gets an opening', async () => {
    const { e } = await fiveKinds();
    const report = (await analyseMistakes(repos, catalog, e, choice(), NOW, { aborted: false }))!;
    const [opening, node] = (await trainPosition(repos, catalog, report.findings.find((f) => f.kind === 'forgot')!, 'black', NOW))!;
    expect(opening).toBe(hyper);
    expect(await repos.db.select(`SELECT user_opening_id, node_idx FROM review_card`)).toEqual([{ user_opening_id: hyper, node_idx: node }]);
    const made = (await trainPosition(repos, catalog, report.findings.find((f) => f.kind === 'other')!, 'black', NOW))!;
    expect((await repos.openings.list()).map((r) => r.id)).toContain(made[0]);
    expect([accelerated, hyper]).not.toContain(made[0]);
  });

  it('"Fix it in my repertoire" chooses the new move and sets the old one aside', async () => {
    const key = after('1. e4 c5 2. Nf3 Nc6 3. d4');
    const node = (await fixMove(repos, accelerated, key, 'e7e6', NOW))!;
    const tree = (await repos.openings.getTree(accelerated, 'black'))!;
    const moves = tree.nodes.filter((n) => n.fenBefore !== START_FEN && positionKey(n.fenBefore) === key);
    expect(moves.map((n) => [n.san, n.main])).toEqual([['cxd4', false], ['e6', true]]);
    expect(trainableNodeIds(tree).has(node)).toBe(true);
    expect(await repos.db.select(`SELECT node_idx FROM review_card WHERE user_opening_id = ${accelerated} AND node_idx = ${node}`)).toHaveLength(1);
  });
});

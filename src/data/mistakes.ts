/** "My mistakes": the games of a choice, the analysis of their positions, and what can be done about a finding. */
import { pathOf, recognizeAlong } from '../core/catalog';
import type { Catalog } from '../core/catalog';
import type { Engine } from '../core/engine';
import { gameSource, userColorIn } from '../core/gameSource';
import { mergeLine } from '../core/mergeLine';
import { buildReport, missingPositions, pliesFor, positionsWithoutBest, readGame, repertoireTree, walkGame } from '../core/mistakes';
import type { Evaluation, Finding, MistakeSource, PositionStat, Report, RepertoireTree, SourceGame } from '../core/mistakes';
import { playUci } from '../core/engine';
import { uniqueOpeningName } from '../core/sameOpening';
import { positionKey } from '../core/repertoireChoice';
import { START_FEN } from '../core/chessutil';
import type { Color, MoveNodeData, OpeningTree } from '../core/types';
import { chooseMoveIn } from './builtRepertoire';
import { mergeIntoOpening, namesIn } from './existingOpenings';
import type { Repos } from './repositories';
import { catalogNameAt } from './subOpenings';

/** The depth positions are searched to: quick, and enough to tell a mistake. */
export const MISTAKE_DEPTH = 12;

export type MistakeScope = { kind: 'all' } | { kind: 'openings'; ids: number[] } | { kind: 'family'; path: string[] };

export interface MistakeChoice {
  sources: MistakeSource[];
  scope: MistakeScope;
  color: Color;
  /** Only games from the last this many months; absent: all. */
  months?: 3 | 12;
  maxUserMoves: number;
  /** The user's names in imported PGN collections (lower or upper case). */
  names: string[];
}

export async function repertoireFor(repos: Repos, color: Color): Promise<RepertoireTree[]> {
  const out: RepertoireTree[] = [];
  for (const row of await repos.openings.list()) {
    if (row.color !== color || row.sourceKind === 'group') continue;
    const tree = await repos.openings.getTree(row.id, row.color);
    if (tree && tree.startFen === START_FEN) out.push(repertoireTree(row.id, row.name, tree));
  }
  return out;
}

const RESULT: Record<string, Record<Color, number>> = {
  '1-0': { white: 1, black: 0 },
  '0-1': { white: 0, black: 1 },
  '1/2-1/2': { white: 0.5, black: 0.5 },
};

const pause = () => new Promise<void>((r) => setTimeout(r, 0));
/** Games read between two pauses, so the app stays responsive. */
const CHUNK = 50;

/** The games the choice covers. Undefined when `signal` turned true. */
export async function collectGames(
  repos: Repos,
  catalog: Catalog,
  choice: MistakeChoice,
  repertoire: readonly RepertoireTree[],
  now: number,
  signal?: { aborted: boolean },
): Promise<SourceGame[] | undefined> {
  const since = choice.months === undefined ? undefined : new Date(now).setUTCMonth(new Date(now).getUTCMonth() - choice.months);
  const out: SourceGame[] = [];
  const names = choice.names.map((n) => n.trim().toLowerCase()).filter(Boolean);
  let read = 0;
  async function take(g: Omit<SourceGame, 'moves' | 'evals'>, pgn: string, date?: number): Promise<void> {
    if (++read % CHUNK === 0) await pause();
    const parsed = readGame(pgn, pliesFor(choice.maxUserMoves) + 2);
    if (!parsed || parsed.moves.length === 0) return;
    const when = date ?? parsed.date;
    if (since !== undefined && (when === undefined || when < since)) return;
    const game: SourceGame = { ...g, moves: parsed.moves, evals: parsed.evals };
    const scope = choice.scope;
    if (scope.kind === 'openings') {
      const at = walkGame(game, repertoire).openingId;
      if (at === undefined || !scope.ids.includes(at)) return;
    } else if (scope.kind === 'family') {
      const found = recognizeAlong(catalog, [START_FEN, ...parsed.moves.map((m) => m.fen)]);
      if (!found || !scope.path.every((p, i) => pathOf(found)[i] === p)) return;
    }
    out.push(game);
  }

  for (const imp of await repos.library.imports()) {
    const site = gameSource(imp.name);
    const source: MistakeSource = site === 'Lichess' ? 'lichess' : site === 'Chess.com' ? 'chesscom' : 'pgn';
    if (!choice.sources.includes(source)) continue;
    for (const g of await repos.library.gamesOf(imp.id)) {
      if (signal?.aborted) return undefined;
      const white = g.white.toLowerCase();
      const black = g.black.toLowerCase();
      const color = userColorIn(imp.name, g.white, g.black) ?? (names.includes(white) ? 'white' : names.includes(black) ? 'black' : undefined);
      if (color !== choice.color) continue;
      if (since !== undefined && g.year !== undefined && g.year < new Date(since).getUTCFullYear()) continue;
      await take({ ref: { kind: 'library', id: g.id, label: `${g.white} – ${g.black}${g.year ? `, ${g.year}` : ''}` }, source, color, points: RESULT[g.result]?.[color] }, g.pgn);
    }
  }
  if (choice.sources.includes('played')) {
    for (const g of await repos.games.list()) {
      if (signal?.aborted) return undefined;
      if (g.color !== choice.color || g.startFen !== START_FEN) continue;
      const day = new Date(g.playedAt).toISOString().slice(0, 10);
      await take({ ref: { kind: 'played', id: g.id, label: day }, source: 'played', color: g.color, points: RESULT[g.result]?.[g.color] }, g.pgn, g.playedAt);
    }
  }
  return out;
}

export interface Progress {
  done: number;
  total: number;
}

/**
 * Work out every evaluation the games still need, one position at a time, keeping each as soon as it is there: a stopped
 * analysis goes on where it was. Returns false when `signal` turned true.
 */
export async function evaluatePositions(
  repos: Repos,
  engine: Engine,
  games: readonly SourceGame[],
  maxUserMoves: number,
  signal: { aborted: boolean },
  onProgress?: (p: Progress) => void,
): Promise<Map<string, Evaluation> | undefined> {
  const known = await repos.mistakes.evaluations();
  const get = (key: string) => known.get(key);
  let done = 0;
  let total = 0;
  async function run(todo: Map<string, string>): Promise<boolean> {
    total += todo.size;
    for (const [key, fen] of todo) {
      if (signal.aborted) return false;
      onProgress?.({ done, total });
      const line = (await engine.analyse(fen, { depth: MISTAKE_DEPTH, multipv: 1, background: true })).lines[0];
      if (signal.aborted) return false; // a search cut short is not kept
      const e: Evaluation = line ? { score: line.score, best: line.move } : { score: { cp: 0 } };
      known.set(key, e);
      await repos.mistakes.putEvaluation(key, e);
      done++;
      onProgress?.({ done, total });
    }
    return true;
  }
  if (!(await run(missingPositions(games, maxUserMoves, get)))) return undefined;
  if (!(await run(positionsWithoutBest(games, maxUserMoves, get)))) return undefined;
  return known;
}

/** What an opening's page shows from the last analysis that covered it. */
export interface OpeningFindings {
  stats: Record<string, PositionStat>;
  findings: Finding[];
}

export interface StoredReport {
  choice: MistakeChoice;
  report: Report;
}

export async function analyseMistakes(
  repos: Repos,
  catalog: Catalog,
  engine: Engine,
  choice: MistakeChoice,
  now: number,
  signal: { aborted: boolean },
  onProgress?: (p: Progress) => void,
): Promise<Report | undefined> {
  const repertoire = await repertoireFor(repos, choice.color);
  const games = await collectGames(repos, catalog, choice, repertoire, now, signal);
  if (!games) return undefined;
  const known = await evaluatePositions(repos, engine, games, choice.maxUserMoves, signal, onProgress);
  if (!known) return undefined;
  const report = buildReport(games, repertoire, choice.maxUserMoves, (k) => known.get(k));
  await repos.mistakes.putReport(0, { choice, report } satisfies StoredReport, now);
  // every opening the analysis looked at gets its own findings; openings outside the choice keep theirs
  const covered = choice.scope.kind === 'openings' ? choice.scope.ids : repertoire.map((r) => r.id).filter((id) => choice.scope.kind === 'all' || report.stats[id]);
  for (const id of covered) {
    await repos.mistakes.putReport(id, { stats: report.stats[id] ?? {}, findings: report.findings.filter((f) => f.openingId === id) } satisfies OpeningFindings, now);
  }
  return report;
}

/** The node of an opening that holds the position (before the user's move there). */
const nodeAtPosition = (tree: OpeningTree, key: string): MoveNodeData | undefined => tree.nodes.find((n) => positionKey(n.fen) === key);

/**
 * "Fix it in my repertoire": `uci` becomes the user's move in the position `key` of the opening; the move played there
 * until now is set aside, with its cards. Returns the new move's node.
 */
export async function fixMove(repos: Repos, openingId: number, key: string, uci: string, now: number): Promise<number | undefined> {
  const row = await repos.openings.get(openingId);
  let tree = row ? await repos.openings.getTree(openingId, row.color) : undefined;
  if (!row || !tree) return undefined;
  const at = nodeAtPosition(tree, key);
  if (!at || !playUci(at.fen, uci)) return undefined;
  if (!at.children.some((c) => tree!.nodes[c]!.uci === uci)) {
    const res = mergeLine(tree, [uci], at.id);
    if (!res) return undefined;
    await repos.openings.appendNodes(openingId, res.added);
    tree = (await repos.openings.getTree(openingId, row.color))!;
  }
  await chooseMoveIn(repos, openingId, tree, key, uci, now);
  const after = (await repos.openings.getTree(openingId, row.color))!;
  return nodeAtPosition(after, key)?.children.find((c) => after.nodes[c]!.uci === uci);
}

/** The moves of a line as a tree for one side. */
function lineTree(ucis: readonly string[], color: Color): OpeningTree | undefined {
  const root: MoveNodeData = { id: 0, parent: null, ply: 0, san: '', uci: '', fen: START_FEN, fenBefore: START_FEN, comment: '', shapes: [], isUserMove: false, children: [] };
  const empty: OpeningTree = { startFen: START_FEN, color, nodes: [root] };
  const res = mergeLine(empty, ucis);
  if (!res) return undefined;
  const nodes = [root, ...res.added];
  for (const n of res.added) nodes[n.parent!]!.children.push(n.id);
  return { ...empty, nodes };
}

/**
 * "Train this position" for a finding. A move the repertoire has gets a card where it has none. A mistake outside the
 * repertoire first gets the way there and the better move: in the opening the game belongs to, or in a new one.
 */
export async function trainPosition(repos: Repos, catalog: Catalog, f: Finding, color: Color, now: number): Promise<[number, number] | undefined> {
  if (f.kind === 'forgot' || f.kind === 'weak') {
    if (f.openingId === undefined || f.nodeId === undefined) return undefined;
    await repos.cards.ensureCards(f.openingId, [f.nodeId], now);
    return [f.openingId, f.nodeId];
  }
  if (!f.best) return undefined;
  const tree = lineTree([...f.ucis, f.best.uci], color);
  if (!tree) return undefined;
  let id = f.openingId;
  if (id !== undefined) {
    if (!(await mergeIntoOpening(repos, id, tree, now))) return undefined;
  } else {
    const named = catalogNameAt(catalog, tree, tree.nodes.length - 1);
    const name = uniqueOpeningName(named?.title ?? f.best.san, await namesIn(repos, color));
    id = await repos.openings.create({ name, color, sourceKind: 'pgn', catalogOpeningId: named?.opening.id ?? null }, tree, now);
  }
  const after = (await repos.openings.getTree(id, color))!;
  const node = nodeAtPosition(after, f.key)?.children.find((c) => after.nodes[c]!.uci === f.best!.uci);
  if (node === undefined) return undefined;
  await repos.cards.ensureCards(id, [node], now);
  return [id, node];
}

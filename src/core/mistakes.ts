/**
 * "My mistakes": the user's own moves in their own games, held against the repertoire. Pure code: which games count,
 * which positions need an evaluation, and what was found. The evaluations come from the caller.
 */
import { parseComment, parsePgn, startingPosition } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import { makeFen } from 'chessops/fen';
import { makeUci } from 'chessops/util';
import { restrictTree } from './mergeConflicts';
import { MISTAKE_CP, moveLoss } from './gameReview';
import { playUci, whiteScore } from './engine';
import type { EngineScore } from './engine';
import { positionFromFen, START_FEN } from './chessutil';
import { positionKey, trainableNodeIds } from './repertoireChoice';
import type { Color, OpeningTree } from './types';

export type MistakeSource = 'lichess' | 'chesscom' | 'played' | 'pgn';

/** A game, to link to it. */
export interface GameRef {
  kind: 'library' | 'played';
  id: number;
  label: string;
}

export interface GameMove {
  san: string;
  uci: string;
  fenBefore: string;
  fen: string;
}

export interface SourceGame {
  ref: GameRef;
  source: MistakeSource;
  /** The side the user played. */
  color: Color;
  /** The user's result: 1, 0.5 or 0; absent for a game without one. */
  points?: number;
  moves: GameMove[];
  /** evals[i] is the evaluation after i moves, seen from White, when the game came with one. */
  evals: (EngineScore | undefined)[];
}

/** How many of the user's moves are looked at, unless the user says otherwise. */
export const DEFAULT_USER_MOVES = 20;
/** An opponent's move outside the repertoire is a hole from this many games. */
export const GAP_GAMES = 2;
/** A mistake outside the repertoire is repeated from this many games. */
export const REPEAT_GAMES = 2;
/** A repertoire move with this score or less, over at least SCORE_GAMES games, does badly. */
export const BAD_SCORE = 0.3;
export const SCORE_GAMES = 5;
/** A mistake within this many of the user's moves after the repertoire's end means it ends too early. */
export const SHORT_MOVES = 3;
/** "Met in N games" is shown from this many. */
export const MET_GAMES = 3;

/** The plies that can hold the user's first `userMoves` moves. */
export const pliesFor = (userMoves: number) => userMoves * 2;

/** The moves and evaluations ([%eval]) of one game from the standard start, at most `maxPlies` of them. */
export function readGame(pgn: string, maxPlies: number): { moves: GameMove[]; evals: (EngineScore | undefined)[]; date?: number } | undefined {
  const game = parsePgn(pgn)[0];
  if (!game) return undefined;
  const start = startingPosition(game.headers);
  if (start.isErr) return undefined;
  const pos = start.value;
  if (makeFen(pos.toSetup()) !== START_FEN) return undefined;
  const moves: GameMove[] = [];
  const evals: (EngineScore | undefined)[] = [undefined];
  for (let node = game.moves.children[0]; node && moves.length < maxPlies; node = node.children[0]) {
    const move = parseSan(pos, node.data.san);
    if (!move) break;
    const fenBefore = makeFen(pos.toSetup());
    const uci = makeUci(move);
    pos.play(move);
    moves.push({ san: node.data.san, uci, fenBefore, fen: makeFen(pos.toSetup()) });
    let score: EngineScore | undefined;
    for (const text of node.data.comments ?? []) {
      const e = parseComment(text).evaluation;
      if (e) score = 'mate' in e ? { mate: e.mate } : { cp: Math.round(e.pawns * 100) };
    }
    evals.push(score);
  }
  const d = /^(\d{4})\.(\d{2}|\?\?)\.(\d{2}|\?\?)$/.exec(game.headers.get('UTCDate') ?? game.headers.get('Date') ?? '');
  const date = d ? Date.UTC(Number(d[1]), d[2] === '??' ? 0 : Number(d[2]) - 1, d[3] === '??' ? 1 : Number(d[3])) : undefined;
  return { moves, evals, date };
}

/** One of the user's openings, as the games are held against it: only the moves that are trained. */
export interface RepertoireTree {
  id: number;
  name: string;
  tree: OpeningTree;
  /** Node id in `tree` -> node id in the opening. */
  original: Map<number, number>;
}

export function repertoireTree(id: number, name: string, tree: OpeningTree): RepertoireTree {
  const cut = restrictTree(tree, trainableNodeIds(tree));
  return { id, name, tree: cut.tree, original: new Map([...cut.map].map(([from, to]) => [to, from])) };
}

/** How one game goes through the repertoire. */
export interface Walk {
  openingId?: number;
  /** The nodes of `tree` passed, in order (without the start). */
  path: number[];
  /**
   * 'followed': to the end of a line, or the game ended first. 'user': the user played something else.
   * 'opponent': the opponent did. 'none': no opening starts like the game.
   */
  kind: 'followed' | 'user' | 'opponent' | 'none';
}

/** The opening (of the user's colour) the game follows longest: where there are sub-openings, this picks the right one. */
export function walkGame(game: SourceGame, repertoire: readonly RepertoireTree[]): Walk & { rep?: RepertoireTree } {
  let best: { rep: RepertoireTree; path: number[] } | undefined;
  for (const rep of repertoire) {
    if (rep.tree.color !== game.color) continue;
    const path: number[] = [];
    let node = 0;
    for (const m of game.moves) {
      const next = rep.tree.nodes[node]!.children.find((c) => rep.tree.nodes[c]!.uci === m.uci);
      if (next === undefined) break;
      path.push(next);
      node = next;
    }
    if (!best || path.length > best.path.length) best = { rep, path };
  }
  // the opening is known once both have moved as in it: White's first move alone says nothing about a defence
  const least = game.color === 'white' ? 1 : 2;
  if (!best || best.path.length < Math.min(least, game.moves.length) || best.path.length === 0) return { kind: 'none', path: [] };
  const at = best.rep.tree.nodes[best.path.at(-1)!]!;
  const next = game.moves[best.path.length];
  const kids = at.children.map((c) => best!.rep.tree.nodes[c]!);
  const kind = !next || kids.length === 0 ? 'followed' : kids[0]!.isUserMove ? 'user' : 'opponent';
  return { openingId: best.rep.id, rep: best.rep, path: best.path, kind };
}

const userToMove = (game: SourceGame, ply: number) => (ply % 2 === 0) === (game.color === 'white');

/** The indexes of the user's moves that are looked at. */
export function userPlies(game: SourceGame, maxUserMoves: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < game.moves.length && out.length < maxUserMoves; i++) if (userToMove(game, i)) out.push(i);
  return out;
}

/** A position's evaluation, for the side to move, and the best move when it is known. */
export interface Evaluation {
  score: EngineScore;
  best?: string;
}

/** The value of a position without legal moves. */
export function terminalEvaluation(fen: string): Evaluation | undefined {
  const pos = positionFromFen(fen);
  return pos.isEnd() ? { score: pos.isCheckmate() ? { mate: 0 } : { cp: 0 } } : undefined;
}

/** What the game itself says about the position after `ply` moves, for the side to move. */
function fromGame(game: SourceGame, ply: number): Evaluation | undefined {
  const e = game.evals[ply];
  const fen = ply === 0 ? game.moves[0]?.fenBefore : game.moves[ply - 1]?.fen;
  return e && fen ? { score: whiteScore(fen, e) } : undefined;
}

type Lookup = (key: string) => Evaluation | undefined;

const evaluationAt = (game: SourceGame, ply: number, fen: string, known: Lookup): Evaluation | undefined =>
  fromGame(game, ply) ?? known(positionKey(fen)) ?? terminalEvaluation(fen);

/** How much the user's move at `ply` lost, when both positions have an evaluation. */
export function lossAt(game: SourceGame, ply: number, known: Lookup): number | undefined {
  const m = game.moves[ply]!;
  if (known(positionKey(m.fenBefore))?.best === m.uci) return 0;
  const before = evaluationAt(game, ply, m.fenBefore, known);
  const after = evaluationAt(game, ply + 1, m.fen, known);
  return before && after ? moveLoss(before.score, after.score) : undefined;
}

/** The positions (key -> FEN) that have no evaluation yet, each once however many games reach it. */
export function missingPositions(games: readonly SourceGame[], maxUserMoves: number, known: Lookup): Map<string, string> {
  const out = new Map<string, string>();
  for (const g of games) {
    for (const i of userPlies(g, maxUserMoves)) {
      const m = g.moves[i]!;
      for (const [ply, fen] of [[i, m.fenBefore], [i + 1, m.fen]] as const) if (!evaluationAt(g, ply, fen, known)) out.set(positionKey(fen), fen);
    }
  }
  return out;
}

/** The positions before a mistake whose best move is not known yet (a game's own evaluations name none). */
export function positionsWithoutBest(games: readonly SourceGame[], maxUserMoves: number, known: Lookup): Map<string, string> {
  const out = new Map<string, string>();
  for (const g of games) {
    for (const i of userPlies(g, maxUserMoves)) {
      const m = g.moves[i]!;
      if ((lossAt(g, i, known) ?? 0) >= MISTAKE_CP && known(positionKey(m.fenBefore))?.best === undefined) out.set(positionKey(m.fenBefore), m.fenBefore);
    }
  }
  return out;
}

export type FindingKind = 'forgot' | 'weak' | 'gap' | 'short' | 'other';

export interface Finding {
  kind: FindingKind;
  /** The position (first four FEN fields): before the user's move, for a gap before the opponent's. */
  key: string;
  fen: string;
  openingId?: number;
  openingName?: string;
  /** In the opening: the repertoire's move (forgot, weak), or where its line stops (gap, short). */
  nodeId?: number;
  /** What the repertoire plays here. */
  expected?: { san: string; uci: string };
  /** What was played here (for a gap: what the user answered), with how often. */
  played: { san: string; uci: string; count: number }[];
  /** For a gap: the opponent's move. */
  opponent?: { san: string; uci: string };
  count: number;
  /** All the games' losses together (centipawns). */
  loss: number;
  /** The user's share of the points in these games, 0..1. */
  score?: number;
  best?: { uci: string; san: string };
  /** The moves from the start to the position, from one of the games. */
  ucis: string[];
  games: GameRef[];
}

export interface PositionStat {
  games: number;
  points: number;
  scored: number;
  /** Games where the user left the repertoire here. */
  left: number;
}

export interface Report {
  games: number;
  positions: number;
  followed: number;
  left: number;
  gaps: number;
  /** The most costly repeated mistakes first; then every finding, in the same order. */
  top: Finding[];
  findings: Finding[];
  /** Per opening and position (after a move of the repertoire): how the games went there. */
  stats: Record<number, Record<string, PositionStat>>;
}

interface Group {
  f: Finding;
  points: number;
  scored: number;
  seen: Set<string>;
}

export const byCost = (a: Finding, b: Finding) => b.loss - a.loss || b.count - a.count || a.key.localeCompare(b.key);

export function buildReport(games: readonly SourceGame[], repertoire: readonly RepertoireTree[], maxUserMoves: number, known: Lookup): Report {
  const groups = new Map<string, Group>();
  const stats: Report['stats'] = {};
  const analysed = new Set<string>();
  let followed = 0;
  let left = 0;
  let gaps = 0;

  /** One game's visit to a finding; a game counts once in each. */
  function add(id: string, g: SourceGame, ply: number, base: Omit<Finding, 'played' | 'count' | 'loss' | 'ucis' | 'games' | 'score' | 'best'>, move: GameMove | undefined, loss: number): void {
    let x = groups.get(id);
    if (!x) {
      const best = known(base.key)?.best;
      const san = best ? playUci(base.fen, best)?.san : undefined;
      x = { f: { ...base, played: [], count: 0, loss: 0, ucis: g.moves.slice(0, ply).map((m) => m.uci), games: [], best: best && san ? { uci: best, san } : undefined }, points: 0, scored: 0, seen: new Set() };
      groups.set(id, x);
    }
    const ref = `${g.ref.kind}:${g.ref.id}`;
    if (x.seen.has(ref)) return;
    x.seen.add(ref);
    x.f.count++;
    x.f.loss += loss;
    x.f.games.push(g.ref);
    if (g.points !== undefined) {
      x.points += g.points;
      x.scored++;
    }
    if (move) {
      const p = x.f.played.find((m) => m.uci === move.uci);
      if (p) p.count++;
      else x.f.played.push({ san: move.san, uci: move.uci, count: 1 });
    }
  }

  for (const g of games) {
    const walk = walkGame(g, repertoire);
    const rep = walk.rep;
    const looked = userPlies(g, maxUserMoves);
    for (const i of looked) analysed.add(positionKey(g.moves[i]!.fenBefore));
    const within = (ply: number) => looked.length > 0 && ply <= looked.at(-1)!;
    const depth = walk.path.length;
    if (walk.kind === 'followed') followed++;
    else if (walk.kind === 'user' && within(depth)) left++;
    else if (walk.kind === 'opponent') gaps++;

    if (rep) {
      const per = (stats[rep.id] ??= {});
      walk.path.forEach((n, i) => {
        const s = (per[positionKey(rep.tree.nodes[n]!.fen)] ??= { games: 0, points: 0, scored: 0, left: 0 });
        s.games++;
        if (g.points !== undefined) {
          s.points += g.points;
          s.scored++;
        }
        if (walk.kind === 'user' && i === depth - 1) s.left++;
      });
    }

    const covered = new Set<number>();
    const place = (ply: number) => ({ key: positionKey(g.moves[ply]!.fenBefore), fen: g.moves[ply]!.fenBefore });
    const named = rep ? { openingId: rep.id, openingName: rep.name } : {};
    if (rep) {
      // the repertoire's own moves that were followed
      walk.path.forEach((n, i) => {
        const node = rep.tree.nodes[n]!;
        if (!node.isUserMove || !within(i)) return;
        covered.add(i);
        add(`weak:${rep.id}:${place(i).key}`, g, i, { kind: 'weak', ...place(i), ...named, nodeId: rep.original.get(n), expected: { san: node.san, uci: node.uci } }, g.moves[i], lossAt(g, i, known) ?? 0);
      });
      const at = rep.tree.nodes[walk.path.at(-1) ?? 0]!;
      if (walk.kind === 'user' && within(depth)) {
        const own = at.children.map((c) => rep.tree.nodes[c]!)[0]!;
        covered.add(depth);
        add(`forgot:${rep.id}:${place(depth).key}`, g, depth, { kind: 'forgot', ...place(depth), ...named, nodeId: rep.original.get(own.id), expected: { san: own.san, uci: own.uci } }, g.moves[depth], lossAt(g, depth, known) ?? 0);
      }
      if (walk.kind === 'opponent' && within(depth + 1)) {
        const theirs = g.moves[depth]!;
        const reply = g.moves[depth + 1];
        add(`gap:${rep.id}:${place(depth).key}:${theirs.uci}`, g, depth, { kind: 'gap', ...place(depth), ...named, nodeId: rep.original.get(at.id) ?? 0, opponent: { san: theirs.san, uci: theirs.uci } }, reply, reply ? (lossAt(g, depth + 1, known) ?? 0) : 0);
      }
      if (walk.kind === 'followed' && at.children.length === 0) {
        const early = looked.filter((i) => i >= depth).slice(0, SHORT_MOVES);
        const i = early.find((x) => (lossAt(g, x, known) ?? 0) >= MISTAKE_CP);
        if (i !== undefined) {
          covered.add(i);
          add(`short:${rep.id}:${place(i).key}`, g, i, { kind: 'short', ...place(i), ...named, nodeId: rep.original.get(at.id) }, g.moves[i], lossAt(g, i, known)!);
        }
      }
    }
    for (const i of looked) {
      const loss = lossAt(g, i, known) ?? 0;
      if (covered.has(i) || loss < MISTAKE_CP) continue;
      add(`other:${place(i).key}`, g, i, { kind: 'other', ...place(i), ...named }, g.moves[i], loss);
    }
  }

  const all = [...groups.values()].map((x) => ({ ...x, f: { ...x.f, score: x.scored ? x.points / x.scored : undefined, played: [...x.f.played].sort((a, b) => b.count - a.count) } }));
  // a repertoire move does badly when it loses by itself, or the games that play it do
  const badScore = all.filter((x) => x.f.kind === 'weak' && x.scored >= SCORE_GAMES && x.f.score! <= BAD_SCORE);
  const findings = all
    .filter((x) => {
      const f = x.f;
      if (f.kind === 'gap') return f.count >= GAP_GAMES;
      if (f.kind === 'other') return f.count >= REPEAT_GAMES;
      if (f.kind !== 'weak') return true;
      if (f.loss / f.count >= MISTAKE_CP) return true;
      // of the positions on the way to the same bad games, the deepest says the most
      return badScore.includes(x) && !badScore.some((y) => y !== x && y.f.ucis.length > f.ucis.length && [...y.seen].filter((r) => x.seen.has(r)).length >= 0.8 * x.seen.size);
    })
    .map((x) => x.f)
    .sort(byCost);
  return {
    games: games.length,
    positions: analysed.size,
    followed,
    left,
    gaps,
    top: findings.filter((f) => f.kind !== 'gap' && f.count >= REPEAT_GAMES && f.loss > 0).slice(0, 3),
    findings,
    stats,
  };
}

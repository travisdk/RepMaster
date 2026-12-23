/**
 * Which study chapters the build guide offers as a starting point, and what it tells about each. Pure functions, so the
 * rules are tested without the UI.
 *
 * A chapter fits when its moves go through the position of the chosen opening (and on from there), and it is for the
 * user's colour. The opening named in a chapter's tags is not enough: reference studies have chapters that hold nothing
 * but the opening's own first moves, and Lichess gives every study an orientation ("white" unless its author turns it).
 */

import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { startingPosition } from 'chessops/pgn';
import type { Game, Node, PgnNodeData } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import type { Position } from 'chessops/chess';
import { chapterLineCount } from '../data/importer';
import type { Catalog } from './catalog';
import { getGroup, isUnder, pathKey, pathOf, recognize } from './catalog';
import { buildTree, parseChapters } from './pgn';
import { trainableNodeIds } from './repertoireChoice';
import { numberedMoves } from './repertoireBuilder';
import { epdOf } from './text';
import type { Color, OpeningTree } from './types';

/** What the user chose to build: the opening's group, or the first moves they played themselves. */
export interface StartPoint {
  /** Position of the chosen opening, or after the user's own moves. */
  fen: string;
  /** SAN moves from the standard start position to it. */
  moves: string[];
  /** Catalog path of the opening; empty when the user's own moves have no name. */
  path: string[];
  own: boolean;
}

export interface StartQuery {
  /** A chapter fits when it goes through one of these positions. */
  targets: ReadonlySet<string>;
  /** How deep in a chapter the positions are looked for, in plies. */
  maxPly: number;
  /** The catalog openings whose chapters are looked through. */
  candidateIds: string[];
  /** The openings of the chosen variant itself: their chapters are listed first. */
  variantIds: ReadonlySet<string>;
}

/** A position may be reached by a longer move order than the catalog's. */
const EXTRA_PLIES = 4;

export function startQuery(catalog: Catalog, start: StartPoint): StartQuery {
  const under = start.path.length === 0 ? [] : catalog.openings.filter((o) => isUnder(pathOf(o), start.path));
  const group = start.path.length === 0 ? undefined : getGroup(catalog, start.path);
  // a group without an opening of its own name stands for all the openings below it, not for one of them
  const named = group && pathKey(pathOf(group.opening)) === group.key;
  const targets = start.own || named || under.length === 0 ? [{ fen: start.fen, ply: start.moves.length }] : under.map((o) => ({ fen: o.fen, ply: o.moves.length }));

  // chapters tagged with a broader opening on the way (or another family on the way) may go on into this one
  const families = new Set(under.map((o) => o.family));
  const pos = Chess.default();
  for (const san of start.moves) {
    const move = parseSan(pos, san);
    if (!move) break;
    pos.play(move);
    const o = recognize(catalog, makeFen(pos.toSetup()));
    if (o) families.add(o.family);
  }

  return {
    targets: new Set(targets.map((x) => epdOf(x.fen))),
    maxPly: Math.max(...targets.map((x) => x.ply)) + EXTRA_PLIES,
    candidateIds: catalog.openings.filter((o) => families.has(o.family)).map((o) => o.id),
    variantIds: new Set(under.map((o) => o.id)),
  };
}

/** Does the game go through one of the positions and on from it? Only the first plies are played through. */
function goesThrough(game: Game<PgnNodeData>, query: StartQuery): boolean {
  const start = startingPosition(game.headers);
  if (start.isErr) return false;
  const visit = (node: Node<PgnNodeData>, pos: Position, ply: number): boolean => {
    if (node.children.length === 0) return false;
    if (query.targets.has(epdOf(makeFen(pos.toSetup())))) return true;
    if (ply >= query.maxPly) return false;
    return node.children.some((child) => {
      const move = parseSan(pos, child.data.san);
      if (!move) return false;
      const next = pos.clone();
      next.play(move);
      return visit(child, next, ply + 1);
    });
  };
  return visit(game.moves, start.value, 0);
}

/** How many moves of a chapter the list writes out. */
const SHOWN_PLIES = 6;

export interface ChapterOverview {
  /** The chapter's moves, from the user's side. */
  tree: OpeningTree;
  /** The move of `tree` that reaches the chosen opening (0 = the start). */
  node: number;
  /** The first moves after the chosen opening, along the chapter's main line; "…" when it goes on. */
  firstMoves: string;
  /** Lines and own moves as Learn counts them. */
  lines: number;
  ownMoves: number;
  commented: boolean;
}

export interface ChapterSource {
  id: string;
  studyId: string;
  pgn: string;
  orientation: Color | null;
  matchedOpeningId: string | null;
}

export interface FittingChapter<C extends ChapterSource = ChapterSource> {
  chapter: C;
  overview: ChapterOverview;
  sameVariant: boolean;
}

/** What the list shows of a chapter, or nothing when the chapter does not fit the opening and colour. */
export function chapterOverview(pgn: string, orientation: Color | null, color: Color, query: StartQuery): ChapterOverview | undefined {
  if (orientation && orientation !== color) return undefined;
  const parsed = parseChapters(pgn)[0];
  if (!parsed?.supported || !goesThrough(parsed.game, query)) return undefined;
  const tree = buildTree(parsed.game, color);
  if (!tree) return undefined;
  // a chapter that names no side counts only when the user's colour has a move in it
  if (!orientation && !tree.nodes.some((n) => n.isUserMove)) return undefined;
  const node = tree.nodes.find((n) => n.children.length > 0 && query.targets.has(epdOf(n.fen)));
  if (!node) return undefined;

  const sans: string[] = [];
  let next = node.children[0];
  while (next !== undefined && sans.length < SHOWN_PLIES) {
    sans.push(tree.nodes[next]!.san);
    next = tree.nodes[next]!.children[0];
  }
  const trainable = trainableNodeIds(tree);
  return {
    tree,
    node: node.id,
    firstMoves: numberedMoves(node.fen, sans) + (next === undefined ? '' : ' …'),
    lines: chapterLineCount({ chapter: parsed, color }),
    ownMoves: tree.nodes.filter((n) => n.isUserMove && trainable.has(n.id)).length,
    commented: tree.nodes.some((n) => n.comment !== ''),
  };
}

/** The chapters that fit, the best first: the chosen variant before others, then the most lines for the user. */
export function fittingChapters<C extends ChapterSource>(chapters: readonly C[], color: Color, query: StartQuery): FittingChapter<C>[] {
  const out: FittingChapter<C>[] = [];
  for (const chapter of chapters) {
    const overview = chapterOverview(chapter.pgn, chapter.orientation, color, query);
    if (!overview) continue;
    out.push({ chapter, overview, sameVariant: chapter.matchedOpeningId !== null && query.variantIds.has(chapter.matchedOpeningId) });
  }
  return out.sort((a, b) => Number(b.sameVariant) - Number(a.sameVariant) || b.overview.lines - a.overview.lines || b.overview.ownMoves - a.overview.ownMoves);
}

/** Chapters under their study. The studies stand in the order of their best chapter. */
export function byStudy<C extends ChapterSource>(chapters: readonly FittingChapter<C>[]): FittingChapter<C>[][] {
  const studies = new Map<string, FittingChapter<C>[]>();
  for (const c of chapters) {
    const list = studies.get(c.chapter.studyId);
    if (list) list.push(c);
    else studies.set(c.chapter.studyId, [c]);
  }
  return [...studies.values()];
}

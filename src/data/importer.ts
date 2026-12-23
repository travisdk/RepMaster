import type { Catalog } from '../core/catalog';
import { matchChapter, suggestChapterSide } from '../core/matching';
import { mergeTree } from '../core/mergeLine';
import { treePositionKeys, uniqueOpeningName } from '../core/sameOpening';
import type { SideWhy } from '../core/colors';
import { buildTree, mergeTrees } from '../core/pgn';
import type { ParsedChapter } from '../core/pgn';
import { buildLines, userMoves } from '../core/tree';
import type { CatalogOpening, Color, OpeningTree } from '../core/types';
import { studyUrl } from '../core/lichess';
import { findConflicts, trainableNodeIds } from '../core/repertoireChoice';
import type { Repos, UserOpeningRow } from './repositories';
import { factsOf, findTwin, mergeIntoOpening, namesIn } from './existingOpenings';
import type { MergeResult } from './existingOpenings';
import type { Kinship } from '../core/sameOpening';

export interface ImportCandidate {
  chapter: ParsedChapter;
  /** The side the user chose; null until they have (an import cannot be saved before). */
  color: Color | null;
  /** The side the app suggests, and why. Only a suggestion: nothing is chosen for the user. */
  suggested?: Color;
  why: SideWhy;
  include: boolean;
  matched?: CatalogOpening;
  via: 'tags' | 'moves' | 'none';
}

/** Parse chapters into import candidates with a suggested colour and catalog match. */
export function prepareCandidates(catalog: Catalog, chapters: ParsedChapter[]): ImportCandidate[] {
  return chapters.map((chapter) => {
    const tree = chapter.supported ? buildTree(chapter.game, chapter.meta.orientation ?? 'white') : undefined;
    const m = matchChapter(catalog, chapter.meta, tree);
    const playable = !!tree && tree.nodes.length > 1;
    const side = suggestChapterSide(chapter.meta, m.opening);
    return {
      chapter,
      color: null,
      suggested: side.color,
      why: side.why,
      include: playable,
      matched: m.opening,
      via: m.via,
    };
  });
}

/** The position at the end of a chapter's main line, for the little boards of the side question. */
export function chapterEndFen(c: ImportCandidate): string {
  const tree = c.chapter.supported ? buildTree(c.chapter.game, 'white') : undefined;
  if (!tree) return 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  let id = 0;
  while (tree.nodes[id]!.children[0] !== undefined) id = tree.nodes[id]!.children[0]!;
  return tree.nodes[id]!.fen;
}

/**
 * How many lines the chapter gives in Learn: the same count as Learn shows, from the side the user chose (or the
 * side the chapter is set to by default, before a choice is made).
 */
export function chapterLineCount(c: Pick<ImportCandidate, 'chapter' | 'color' | 'suggested'>): number {
  if (!c.chapter.supported) return 0;
  const tree = buildTree(c.chapter.game, c.color ?? c.suggested ?? c.chapter.meta.orientation ?? 'white');
  return tree ? buildLines(tree, trainableNodeIds(tree)).length : 0;
}

/** An import can be saved once something is picked and every picked chapter has a side the user chose. */
export function canImport(cands: readonly ImportCandidate[]): boolean {
  const picked = cands.filter((c) => c.include);
  return picked.length > 0 && picked.every((c) => c.color !== null);
}

/** The user chose the colour: every chapter is learned from that side, whatever the study's orientation. */
export function forceColor(cands: ImportCandidate[], color: Color): ImportCandidate[] {
  return cands.map((c) => ({ ...c, color }));
}

export interface ImportSource {
  kind: 'study' | 'chapter' | 'pgn';
  studyId?: string;
  studyTitle?: string;
  author?: string;
  /** Display name override (single chapters default to their catalog opening name). */
  name?: string;
}

/** An opening an import would create, or add to. Nothing is saved until the user has chosen (see commitImport). */
export interface PlannedOpening {
  color: Color;
  name: string;
  catalogOpeningId: string | null;
  kind: 'study' | 'chapter' | 'pgn';
  studyId: string | null;
  chapterId: string | null;
  sourceUrl: string | null;
  author: string | null;
  tree: OpeningTree;
  /** Positions where the study has several moves for the user: the first is chosen, the others are set aside. */
  alternatives: number;
  /** The same study or chapter is already here: it is used as it is. */
  reuse?: UserOpeningRow;
  /** The user already has the same opening (or a related one) in this colour. `canMerge`: its tree can take these moves. */
  twin?: { row: UserOpeningRow; canMerge: boolean; kinship: Kinship };
}

/** What the user chose for an opening that is already there: add the new lines to it, or save a separate one. */
export type ClashChoice = 'merge' | 'separate';

/**
 * Plan the openings for chosen chapters: one per colour, the chapters of that colour merged. Nothing is saved here.
 * Where the same study or chapter is already here it is reused; where the same opening is already here (see
 * kinshipOf) it is listed as a `twin` for the user to decide on.
 */
export async function planImport(repos: Repos, catalog: Catalog, candidates: ImportCandidate[], source: ImportSource): Promise<PlannedOpening[]> {
  const picked = candidates.filter((c) => c.include);
  if (picked.some((c) => c.color === null)) throw new Error('Choose a side for every chapter first');
  const out: PlannedOpening[] = [];
  const colors: Color[] = ['white', 'black'];
  const bothColors = colors.every((c) => picked.some((p) => p.color === c));

  for (const color of colors) {
    const group = picked.filter((p) => p.color === color);
    if (group.length === 0) continue;
    const trees = group.map((g) => buildTree(g.chapter.game, color)).filter((t): t is NonNullable<typeof t> => !!t);
    const merged = mergeTrees(trees);
    if (!merged || merged.nodes.length < 2) continue;

    const single = picked.length === 1 ? picked[0]! : undefined;
    const chapterId = single?.chapter.meta.chapterId ?? null;
    const studyId = source.studyId ?? single?.chapter.meta.studyId ?? null;
    const kind = single && source.kind !== 'pgn' ? 'chapter' : source.kind;

    let name = source.name?.trim();
    if (!name) {
      if (single) name = single.matched?.name ?? single.chapter.meta.name;
      else name = source.studyTitle ?? group[0]!.chapter.meta.studyName ?? group[0]!.chapter.meta.name;
    }
    if (!single && bothColors) name += color === 'white' ? ' · White' : ' · Black';

    const base = {
      color,
      name,
      catalogOpeningId: single?.matched?.id ?? null,
      kind,
      studyId,
      chapterId,
      sourceUrl: studyId ? studyUrl(studyId, chapterId ?? undefined) : null,
      author: source.author ?? group[0]!.chapter.meta.annotator ?? null,
      tree: merged,
      alternatives: findConflicts(merged).length,
    } satisfies PlannedOpening;

    // Same chapter or study again: reuse rather than duplicate. Pasted text has no source of its own, so it is never reused.
    const reuse = studyId || chapterId ? await repos.openings.findBySource(kind, studyId, chapterId, color) : undefined;
    if (reuse) {
      out.push({ ...base, reuse });
      continue;
    }
    const twin = await findTwin(repos, catalog, factsOf(catalog, color, base.catalogOpeningId, merged.startFen, treePositionKeys(merged.nodes)));
    out.push(twin ? { ...base, twin: { row: twin.opening.row, kinship: twin.kinship, canMerge: mergeTree(twin.opening.tree, merged) !== undefined } } : base);
  }
  return out;
}

/**
 * Save a plan. A `twin` is merged into the user's opening when the choice is 'merge', otherwise saved as a separate
 * opening with a name that no opening of that colour has. Every twin needs a choice.
 */
export async function commitImport(repos: Repos, planned: PlannedOpening[], choices: readonly (ClashChoice | undefined)[], now: number): Promise<ImportResult> {
  const result: ImportResult = { ids: [], created: 0, alternatives: 0, merged: [] };
  for (const [i, p] of planned.entries()) {
    if (p.reuse) {
      result.ids.push(p.reuse.id);
      continue;
    }
    if (p.twin) {
      const choice = choices[i];
      if (!choice) throw new Error('Choose what to do with an opening that already exists first');
      if (choice === 'merge' && p.twin.canMerge) {
        const merge = await mergeIntoOpening(repos, p.twin.row.id, p.tree, now);
        if (merge) {
          result.ids.push(p.twin.row.id);
          result.merged.push({ id: p.twin.row.id, name: p.twin.row.name, result: merge });
          continue;
        }
      }
    }
    const name = uniqueOpeningName(p.name, await namesIn(repos, p.color));
    const id = await repos.openings.create(
      {
        name,
        color: p.color,
        catalogOpeningId: p.catalogOpeningId,
        sourceKind: p.kind,
        sourceStudyId: p.studyId,
        sourceChapterId: p.chapterId,
        sourceUrl: p.sourceUrl,
        author: p.author,
      },
      p.tree,
      now,
    );
    result.ids.push(id);
    result.created++;
    result.alternatives += p.alternatives;
  }
  return result;
}

export interface ImportResult {
  ids: number[];
  created: number;
  /** Positions with several moves for the user, in the openings created here. */
  alternatives: number;
  /** Openings the new lines were added to, with what that added. */
  merged: { id: number; name: string; result: MergeResult }[];
}

/** Moves of a line that should become practice cards. */
export function userMoveIds(tree: Parameters<typeof userMoves>[0], lineNodes: number[]): number[] {
  const set = new Set(lineNodes);
  return userMoves(tree)
    .filter((n) => set.has(n.id))
    .map((n) => n.id);
}

import { describe, expect, it } from 'vitest';
import { byStudy, chapterOverview, fittingChapters, startQuery } from '../../src/core/startChapters';
import type { ChapterSource, StartPoint } from '../../src/core/startChapters';
import { getGroup } from '../../src/core/catalog';
import { ownLine } from '../../src/core/ownLine';
import type { Color } from '../../src/core/types';
import { realCatalog } from './helpers';

const catalog = realCatalog();

/** The starting point for an opening picked in the catalog. */
function picked(...path: string[]): StartPoint {
  const group = getGroup(catalog, path)!;
  return { fen: group.opening.fen, moves: group.opening.moves, path, own: false };
}

const ch = (id: string, moves: string, orientation: Color | null = 'white', over: Partial<ChapterSource> = {}): ChapterSource => ({
  id,
  studyId: 's1',
  pgn: `[Event "${id}"]\n\n${moves} *`,
  orientation,
  matchedOpeningId: null,
  ...over,
});

const italian = startQuery(catalog, picked('Italian Game'));
const ids = (list: ChapterSource[], color: Color = 'white', query = italian) => fittingChapters(list, color, query).map((f) => f.chapter.id);

describe('which chapters fit the chosen opening', () => {
  it('takes chapters whose moves go through the position, and no others', () => {
    expect(ids([ch('in', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5'), ch('spanish', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6')])).toEqual(['in']);
  });

  it('leaves out a chapter that holds nothing beyond the opening', () => {
    expect(ids([ch('stub', '1. e4 e5 2. Nf3 Nc6 3. Bc4')])).toEqual([]);
  });

  it('finds the position in a side branch and by another move order', () => {
    expect(ids([ch('branch', '1. e4 e5 2. Nf3 Nc6 3. Bb5 (3. Bc4 Bc5)'), ch('order', '1. e4 e5 2. Bc4 Nc6 3. Nf3 Bc5')])).toEqual(['branch', 'order']);
  });

  it('keeps to the chosen variant', () => {
    const exchange = startQuery(catalog, picked('Caro-Kann Defense', 'Exchange Variation'));
    const list = [ch('exchange', '1. e4 c6 2. d4 d5 3. exd5 cxd5 4. Bd3'), ch('advance', '1. e4 c6 2. d4 d5 3. e5 Bf5')];
    expect(ids(list, 'white', exchange)).toEqual(['exchange']);
  });

  it('goes by the position when the first moves were played by the user, not by the name of the opening', () => {
    const line = ownLine(['d2d4', 'e7e5', 'd4e5']);
    const start: StartPoint = { fen: line.fens.at(-1)!, moves: line.sans, path: ['Englund Gambit'], own: true };
    const list = [ch('taken', '1. d4 e5 2. dxe5 Nc6'), ch('declined', '1. d4 e5 2. d5 Bc5'), ch('stub', '1. d4 e5')];
    expect(ids(list, 'white', startQuery(catalog, start))).toEqual(['taken']);
  });

  it('looks through chapters tagged with a family on the way to the opening', () => {
    const london = startQuery(catalog, picked('Italian Game'));
    const kings = catalog.openings.find((o) => o.name === "King's Pawn Game")!;
    expect(london.candidateIds).toContain(kings.id);
  });
});

describe('which chapters fit the colour', () => {
  const moves = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5';

  it('takes the chapters of the colour and leaves out the other colour', () => {
    expect(ids([ch('w', moves, 'white'), ch('b', moves, 'black')])).toEqual(['w']);
    expect(ids([ch('w', moves, 'white'), ch('b', moves, 'black')], 'black')).toEqual(['b']);
  });

  it('takes a chapter without a side only when the colour has a move in it', () => {
    expect(ids([ch('both', moves, null)])).toEqual(['both']);
    // from the Italian position with Black to move, and only Black's move: nothing for White
    const fen = getGroup(catalog, ['Italian Game'])!.opening.fen;
    const onlyBlack: ChapterSource = { ...ch('x', '', null), pgn: `[FEN "${fen}"]\n[SetUp "1"]\n\n3... Bc5 *` };
    expect(ids([onlyBlack])).toEqual([]);
    expect(ids([onlyBlack], 'black')).toEqual(['x']);
  });
});

describe('what the list shows of a chapter', () => {
  it('writes the first moves after the opening, cut with "…", and counts lines and own moves', () => {
    const o = chapterOverview(ch('a', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 (3... Nf6 4. d3) 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3').pgn, 'white', 'white', italian)!;
    expect(o.firstMoves).toBe('3...Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 …');
    expect(o.lines).toBe(2);
    // e4, Nf3, Bc4, c3, d4, cxd4, Nc3, d3
    expect(o.ownMoves).toBe(8);
    expect(o.commented).toBe(false);
  });

  it('writes a short chapter whole and says it has explanations', () => {
    const o = chapterOverview(ch('a', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 { Calm. } 4. c3').pgn, 'white', 'white', italian)!;
    expect(o.firstMoves).toBe('3...Bc5 4. c3');
    expect(o.lines).toBe(1);
    expect(o.commented).toBe(true);
  });
});

describe('the order of the list', () => {
  it('puts the chosen variant first, then the most lines, and groups by study', () => {
    const variantId = [...italian.variantIds][0]!;
    const list = [
      ch('one', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5', 'white', { studyId: 'A' }),
      ch('two', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 (3... Nf6)', 'white', { studyId: 'B' }),
      ch('own', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Be7', 'white', { studyId: 'A', matchedOpeningId: variantId }),
    ];
    const found = fittingChapters(list, 'white', italian);
    expect(found.map((f) => f.chapter.id)).toEqual(['own', 'two', 'one']);
    expect(byStudy(found).map((s) => s.map((f) => f.chapter.id))).toEqual([['own', 'one'], ['two']]);
  });
});

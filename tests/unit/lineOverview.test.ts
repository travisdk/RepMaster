import { describe, expect, it } from 'vitest';
import { parsePgn } from 'chessops/pgn';
import { buildTree } from '../../src/core/pgn';
import { buildLines } from '../../src/core/tree';
import { distinctMoves, fullLine, lineNote, lineStatus, shortenText, summarizeLine } from '../../src/core/lineOverview';
import { chapterLineCount } from '../../src/data/importer';
import type { ImportCandidate } from '../../src/data/importer';
import type { ParsedChapter } from '../../src/core/pgn';

const treeOf = (pgn: string, color: 'white' | 'black' = 'black') => buildTree(parsePgn(`[Event "x"]\n\n${pgn} *`)[0]!, color)!;

describe('distinct moves of a line', () => {
  // main line first, then a variation that leaves it after 2. Nf3, then a second variation from move 4
  const tree = treeOf('1. e4 e5 2. Nf3 (2. Bc4 Nf6 3. d3 { Quiet move. }) 2... Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O');
  const lines = buildLines(tree);

  it('shows the moves from where the line leaves the line before it, with move numbers', () => {
    const texts = lines.map((l) => distinctMoves(tree, l));
    expect(texts[0]).toBe('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O');
    expect(texts[1]).toBe('2. Bc4 Nf6 3. d3');
  });

  it('numbers a black move at the start of a line with an ellipsis', () => {
    const black = treeOf('1. e4 e5 2. Nf3 Nc6 (2... Nf6) 3. Bb5');
    const second = buildLines(black)[1]!;
    expect(distinctMoves(black, second)).toBe('2...Nf6');
  });

  it('gives the whole line from the start when it is the first one', () => {
    expect(fullLine(tree, lines[0]!)).toBe('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O');
    expect(summarizeLine(tree, lines[0]!).full).toBe(fullLine(tree, lines[0]!));
  });
});

describe('shortening', () => {
  it('leaves a short text alone', () => {
    expect(shortenText('2. Bc4 Nf6')).toBe('2. Bc4 Nf6');
  });

  it('cuts a long text at a move boundary and marks the cut', () => {
    const cut = shortenText('4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O', 30);
    expect(cut.endsWith(' …')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(31 + 2);
    expect(cut.startsWith('4. Ba4 Nf6 5. O-O')).toBe(true);
  });

  it('drops a move number left dangling at the cut', () => {
    expect(shortenText('4. Ba4 Nf6 5. O-O Be7', 14)).toBe('4. Ba4 Nf6 …');
    expect(shortenText('4. Ba4 Nf6 5. O-O Be7', 18)).toBe('4. Ba4 Nf6 5. O-O …');
  });

  it('cuts one very long word without a space', () => {
    expect(shortenText('x'.repeat(50), 10)).toBe('x'.repeat(10) + '…');
  });
});

describe('comment in front of a line', () => {
  it('uses the first sentence of the first comment from where the line differs', () => {
    const tree = treeOf('1. e4 e5 2. Nf3 (2. Bc4 Nf6 { Short idea. More text here. }) 2... Nc6');
    const line = buildLines(tree)[1]!;
    expect(lineNote(tree, line)).toBe('Short idea.');
  });

  it('is absent when the moves have no comment', () => {
    const tree = treeOf('1. e4 e5 2. Nf3 (2. Bc4 Nf6) 2... Nc6');
    expect(lineNote(tree, buildLines(tree)[1]!)).toBeUndefined();
  });
});

describe('status of a line', () => {
  it('is learned first, then the open line, otherwise new', () => {
    expect(lineStatus(true, true)).toBe('learned');
    expect(lineStatus(true, false)).toBe('learned');
    expect(lineStatus(false, true)).toBe('current');
    expect(lineStatus(false, false)).toBe('new');
  });
});

describe('line count of a chapter', () => {
  const chapterOf = (pgn: string, color: 'white' | 'black' | null, suggested?: 'white' | 'black'): ImportCandidate => {
    const game = parsePgn(`[Event "x"]\n\n${pgn} *`)[0]!;
    const chapter: ParsedChapter = { meta: { name: 'Test' }, game, pgn, supported: true } as unknown as ParsedChapter;
    return { chapter, color, suggested, why: { text: '' } as never, include: true, via: 'none' };
  };

  it('counts the lines Learn would show, from the chosen side', () => {
    const c = chapterOf('1. e4 e5 2. Nf3 (2. Bc4 Nf6) 2... Nc6 3. Bb5 a6', 'black');
    expect(chapterLineCount(c)).toBe(2);
  });

  it('counts from the suggested side before a side is chosen', () => {
    const c = chapterOf('1. e4 e5 2. Nf3 (2. Bc4 Nf6) 2... Nc6 3. Bb5 a6', null, 'white');
    expect(chapterLineCount(c)).toBe(2);
  });

  it('is zero for a chapter that cannot be read as an opening', () => {
    const c = chapterOf('1. e4 e5', 'white');
    expect(chapterLineCount({ ...c, chapter: { ...c.chapter, supported: false } })).toBe(0);
  });
});

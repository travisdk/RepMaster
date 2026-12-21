import { numberedMoves } from './repertoireBuilder';
import type { Line } from './tree';
import type { OpeningTree } from './types';

/** A line's text in the overview is cut to about this many characters, at a move boundary. */
export const SHORT_LINE_CHARS = 40;
/** A comment shown in front of a line is cut to about this many characters. */
export const NOTE_CHARS = 60;

/** The FEN before the move at `at` in the line (the start position for the first move). */
function fenBeforeIndex(tree: OpeningTree, nodes: readonly number[], at: number): string {
  return at === 0 ? tree.startFen : tree.nodes[nodes[at - 1]!]!.fen;
}

/** The moves that make a line special: from the point where it leaves the line before it, numbered as in notation. */
export function distinctMoves(tree: OpeningTree, line: Line): string {
  const from = Math.min(line.newFrom, line.nodes.length - 1);
  const sans = line.nodes.slice(from).map((id) => tree.nodes[id]!.san);
  return numberedMoves(fenBeforeIndex(tree, line.nodes, from), sans);
}

/** The whole line, numbered from the start of the opening. */
export function fullLine(tree: OpeningTree, line: Line): string {
  return numberedMoves(tree.startFen, line.nodes.map((id) => tree.nodes[id]!.san));
}

/**
 * Cuts text to about `max` characters at a space, never in the middle of a move, and marks the cut with "…".
 * A move number left dangling at the cut is dropped.
 */
export function shortenText(text: string, max = SHORT_LINE_CHARS): string {
  if (text.length <= max) return text;
  const kept: string[] = [];
  for (const w of text.split(' ')) {
    if ([...kept, w].join(' ').length > max) break;
    kept.push(w);
  }
  while (kept.length > 1 && /^\d+\.(\.\.)?$/.test(kept[kept.length - 1]!)) kept.pop();
  if (kept.length === 0) return text.slice(0, max) + '…';
  return kept.join(' ') + ' …';
}

/** A short comment from the tree, for the moves that make the line special: the first one that has a comment. */
export function lineNote(tree: OpeningTree, line: Line, max = NOTE_CHARS): string | undefined {
  const from = Math.min(line.newFrom, line.nodes.length - 1);
  for (const id of line.nodes.slice(from)) {
    const c = tree.nodes[id]!.comment.replace(/\s+/g, ' ').trim();
    if (c) {
      const sentence = c.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? c;
      return shortenText(sentence, max);
    }
  }
  return undefined;
}

export interface LineSummary {
  /** The moves that make the line special, shortened. */
  short: string;
  /** The same moves, not shortened (tooltip). */
  distinct: string;
  /** The whole line, for the tooltip. */
  full: string;
  note?: string;
}

export function summarizeLine(tree: OpeningTree, line: Line): LineSummary {
  const distinct = distinctMoves(tree, line);
  return { short: shortenText(distinct), distinct, full: fullLine(tree, line), note: lineNote(tree, line) };
}

export type LineStatus = 'learned' | 'current' | 'new';

/** Learned wins over being the open line; a line that is neither is new. */
export function lineStatus(learned: boolean, current: boolean): LineStatus {
  return learned ? 'learned' : current ? 'current' : 'new';
}

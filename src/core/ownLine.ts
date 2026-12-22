import { START_FEN, playBoardMove } from './chessutil';
import { numberedMoves, playUciNode } from './repertoireBuilder';

/** The first moves the user played on a board themselves (both sides), as the build guide's starting line. */
export interface OwnLine {
  /** Moves in the notation the trees use. Stops at the first move that is not playable from the start. */
  ucis: string[];
  sans: string[];
  /** The start position, then the position after each move. */
  fens: string[];
}

export function ownLine(ucis: readonly string[]): OwnLine {
  const out: OwnLine = { ucis: [], sans: [], fens: [START_FEN] };
  for (const uci of ucis) {
    const mv = playUciNode(out.fens.at(-1)!, uci);
    if (!mv) break;
    out.ucis.push(mv.uci);
    out.sans.push(mv.san);
    out.fens.push(mv.fen);
  }
  return out;
}

/** The line with a move made on the board added (a pawn reaching the last rank becomes a queen). */
export function ownLineAfter(line: OwnLine, orig: string, dest: string): OwnLine | undefined {
  const played = playBoardMove(line.fens.at(-1)!, orig, dest);
  return played ? ownLine([...line.ucis, played.uci]) : undefined;
}

/** "1. d4 d5 2. Bf4": the line as text. */
export const ownLineText = (line: OwnLine) => numberedMoves(START_FEN, line.sans);

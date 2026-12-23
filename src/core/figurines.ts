/**
 * Piece letters in move notation: 'letters' (Nf3) or 'symbols' (figurine notation, ♞f3).
 * The symbols are Unicode characters, so no image files are needed. The same filled shape is used for both sides, in the
 * colour of the text: the move number and "…" tell who moves.
 */
export type MoveNotation = 'letters' | 'symbols';

const SYMBOLS: Record<string, string> = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞' };
/** U+FE0E: keeps the symbol a plain text glyph, not an emoji. */
const TEXT = '︎';

export type SanSegment = { text: string } | { symbol: string };

/** The move split into plain text and piece symbols. Only the leading piece letter and a promotion piece are symbols. */
export function sanSegments(san: string, notation: MoveNotation): SanSegment[] {
  if (notation === 'letters') return [{ text: san }];
  const out: SanSegment[] = [];
  let body = san;
  const lead = /^[KQRBN]/.exec(body);
  if (lead) {
    out.push({ symbol: SYMBOLS[lead[0]]! + TEXT });
    body = body.slice(1);
  }
  for (const part of body.split(/(=[QRBN])/)) {
    if (!part) continue;
    if (/^=[QRBN]$/.test(part)) {
      out.push({ text: '=' }, { symbol: SYMBOLS[part[1]!]! + TEXT });
    } else {
      out.push({ text: part });
    }
  }
  return out;
}

export type MoveToken = { text: string } | { san: string };

const NUMBER = /^(\d+(?:\.\.\.|…|\.))(.*)$/;
const SAN = /^(O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)([+#!?]*[,;.]?)$/;

/** A row of moves as text ("1. e4 c5 2. Nf3", "2…Nf6"), split into the moves and what stands between them. */
export function moveTokens(line: string): MoveToken[] {
  const out: MoveToken[] = [];
  const text = (t: string) => {
    const last = out[out.length - 1];
    if (last && 'text' in last) last.text += t;
    else if (t) out.push({ text: t });
  };
  for (let word of line.split(/(\s+)/)) {
    const number = NUMBER.exec(word);
    if (number) {
      text(number[1]!);
      word = number[2]!;
    }
    const move = SAN.exec(word);
    if (!move) {
      text(word);
      continue;
    }
    out.push({ san: move[1]! });
    text(move[2]!);
  }
  return out;
}

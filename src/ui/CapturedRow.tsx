import { ROLES, capturedPieces, materialBalance } from '../core/material';
import type { Color } from '../core/types';
import type { Key } from '../i18n';
import { useApp } from './app';

const PIECE_KEY: Record<(typeof ROLES)[number], Key> = { pawn: 'piecesPawn', knight: 'piecesKnight', bishop: 'piecesBishop', rook: 'piecesRook', queen: 'piecesQueen' };

/**
 * The pieces one side has captured, at that side of the board, and how far it is ahead in material. The row keeps its
 * height when it is empty, so the board never jumps.
 */
export function CapturedRow({ fen, side }: { fen: string; side: Color }) {
  const { t } = useApp();
  const pieces = capturedPieces(fen)[side];
  const ahead = materialBalance(fen, side);
  const name = t(side);
  const other: Color = side === 'white' ? 'black' : 'white';
  const list = ROLES.flatMap((role) => {
    const n = pieces.filter((p) => p === role).length;
    return n > 0 ? [t(PIECE_KEY[role], { n })] : [];
  });
  const text = [list.length > 0 ? t('capturedList', { side: name, list: list.join(', ') }) : t('capturedNothing', { side: name }), ahead > 0 ? t('capturedAhead', { side: name, ahead }) : ''].filter(Boolean).join(' ');
  return (
    <div className="captured cg-wrap" data-testid="captured-row" data-side={side}>
      <span className="sr-only">{text}</span>
      {ROLES.map((role) => {
        const group = pieces.filter((p) => p === role);
        return group.length === 0 ? null : (
          // Chessground's piece design hangs on its <piece> tag, which React does not know: written as markup.
          // The pieces captured are the other side's. Only the fixed role and colour names go into the string.
          <span key={role} className="captured-group" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<piece class="${role} ${other}"></piece>`.repeat(group.length) }} />
        );
      })}
      {ahead > 0 && (
        <span className="captured-ahead" aria-hidden="true" data-testid="captured-ahead">
          +{ahead}
        </span>
      )}
    </div>
  );
}

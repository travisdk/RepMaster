import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { moveTokens, sanSegments } from '../core/figurines';
import type { MoveNotation } from '../core/figurines';
import type { Key, TFunc } from '../i18n';
import { useApp } from './app';

/** A move as shown to the user. In 'symbols' notation the piece letter is a chess symbol, in the colour of the text around it. */
export function SanText({ san, notation }: { san: string; notation: MoveNotation }) {
  return (
    <>
      {sanSegments(san, notation).map((s, i) =>
        'symbol' in s ? (
          <span key={i} className="fig">
            {s.symbol}
          </span>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        ),
      )}
    </>
  );
}

/** One move in the user's notation. */
export function Move({ san }: { san: string }) {
  const { settings } = useApp();
  return <SanText san={san} notation={settings.moveNotation} />;
}

/** A row of moves ("1. e4 c5 2. Nf3") in the user's notation. */
export function Moves({ text }: { text: string }) {
  return (
    <>
      {moveTokens(text).map((t, i) => ('san' in t ? <Move key={i} san={t.san} /> : <Fragment key={i}>{t.text}</Fragment>))}
    </>
  );
}

/** A translated sentence in which some placeholders are moves: `moves` are shown in their places. */
export function withMoves(t: TFunc, key: Key, moves: Record<string, ReactNode>, vars: Record<string, string | number> = {}): ReactNode {
  const marks = Object.fromEntries(Object.keys(moves).map((name) => [name, `\u0000${name}\u0000`]));
  // the odd parts are the placeholder names
  return t(key, { ...vars, ...marks })
    .split('\u0000')
    .map((part, i) => <Fragment key={i}>{i % 2 ? moves[part] : part}</Fragment>);
}

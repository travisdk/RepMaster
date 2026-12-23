import { useMemo } from 'react';
import { recognizeAlong } from '../core/catalog';
import type { OwnLine } from '../core/ownLine';
import { ownLine, ownLineAfter, ownLineText } from '../core/ownLine';
import type { Color } from '../core/types';
import { useApp } from './app';
import { Board } from './Board';
import { ColorPicker, useFlip } from './color';
import { YouAreIn } from './components';
import { sounds } from './sound';
import { Moves } from './SanText';
import { tipOff } from './tip';

/** The name the guide suggests for a line: the last opening of the catalog that the line passes through. */
export function suggestedName(catalog: Parameters<typeof recognizeAlong>[0], line: OwnLine): string {
  return recognizeAlong(catalog, line.fens)?.name ?? '';
}

/** Step 1 when the user plays the first moves themselves: a board for both sides, the colour and the name. */
export function OwnStart({ ucis, onUcis, color, onColor, name, onName }: { ucis: string[]; onUcis: (u: string[]) => void; color: Color; onColor: (c: Color) => void; name: string | undefined; onName: (n: string) => void }) {
  const { catalog, t } = useApp();
  const line = useMemo(() => ownLine(ucis), [ucis]);
  const flip = useFlip(color);
  const fen = line.fens.at(-1)!;
  const last = line.ucis.at(-1);
  const found = useMemo(() => recognizeAlong(catalog, line.fens), [catalog, line]);
  return (
    <div className="two-col own-start" data-testid="own-start">
      <div className="col-board">
        <div className="board-bar">{flip.button}</div>
        <Board
          fen={fen}
          orientation={flip.orientation}
          lastMove={last ? [last.slice(0, 2), last.slice(2, 4)] : undefined}
          interactive={{
            color: 'both',
            onMove: (orig, dest) => {
              const next = ownLineAfter(line, orig, dest);
              if (!next) return;
              (next.sans.at(-1)!.includes('x') ? sounds.capture : sounds.move)();
              onUcis(next.ucis);
            },
          }}
          testId="own-board"
        />
        <YouAreIn fens={line.fens} />
      </div>
      <div className="col-side">
        <h2>{t('buildOwnTitle')}</h2>
        <p className="muted">{t('buildOwnHint')}</p>
        <p className="own-moves lead" data-testid="own-moves" data-count={line.sans.length}>
          {line.sans.length > 0 ? <Moves text={ownLineText(line)} /> : <span className="muted">{t('buildOwnNone')}</span>}
        </p>
        <div className="row-actions">
          <button className="btn" onClick={() => onUcis(line.ucis.slice(0, -1))} data-testid="own-undo" {...tipOff(line.ucis.length === 0, t('tipNoOwnMoves'))}>
            {t('buildOwnUndo')}
          </button>
          <button className="btn ghost" onClick={() => onUcis([])} data-testid="own-clear" {...tipOff(line.ucis.length === 0, t('tipNoOwnMoves'))}>
            {t('buildOwnClear')}
          </button>
        </div>
        <ColorPicker value={color} onChange={onColor} />
        <label className="field-row">
          <span>{t('buildOwnName')}</span>
          <input type="text" value={name ?? found?.name ?? ''} onChange={(e) => onName(e.target.value)} data-testid="own-name" />
        </label>
        <p className="muted small">{t('buildOwnNameHint')}</p>
      </div>
    </div>
  );
}

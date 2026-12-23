import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { pairMoves } from '../core/moveRows';
import type { PlayedGameRow } from '../data/repositories';
import { whiteScore, whiteShare } from '../core/engine';
import { mainLine, nextOf, nodeAtPly, parseViewGame, pathTo, prevOf, siblingsOf } from '../core/gameViewer';
import type { ViewGame } from '../core/gameViewer';
import { SanText } from './SanText';
import { useApp } from './app';
import { Board } from './Board';
import { copyText } from './clipboard';
import { BoardBar, useFlip } from './color';
import { Page, YouAreIn } from './components';
import type { PageAction, PageBack } from './components';
import { EvalBarView } from './EvalBar';
import { FoldText } from './FoldText';
import { useAsync, useKeys, useThreeColumns } from './hooks';
import { useLiveAnalysis } from './live';
import { MoveList, useBoardHeight } from './MoveList';
import { tipOff } from './tip';

/** A saved game, replayed: the board, the moves (with variations) and the notes that come with them. */
export function GameViewPage({ id }: { id: number }) {
  const { repos, t, version } = useApp();
  // null: there is no such game any more
  const row = useAsync(() => repos.games.get(id).then((r) => r ?? null), [id, version]);
  if (row.data === undefined) return <main className="page" />;
  if (row.data === null) {
    return (
      <Page title={t('gameViewTitle')}>
        <p className="muted" data-testid="game-missing">
          {t('gameNotFound')}
        </p>
      </Page>
    );
  }
  return <GameReplay row={row.data} />;
}

/** What the replay needs from a game: its PGN and the facts that go with it. */
export type ReplayRow = Pick<PlayedGameRow, 'pgn' | 'color' | 'result' | 'opening' | 'deviationPly'>;

interface ReplayProps {
  row: ReplayRow;
  startNode?: number;
  /** A line beside the title (where the game comes from). */
  extra?: ReactNode;
  /** A button of its own among those in the page head. */
  action?: PageAction;
  back?: PageBack;
  /** How the badge above the board names the colour: the user played it, it is their side of a line, or not at all. */
  badge?: 'you' | 'side' | 'none';
  leftNote?: string;
  side?: (moves: { san: string; uci: string }[]) => ReactNode;
}

/** A game replayed from its PGN. `startNode` is where the replay starts (a node of the game). */
export function GameReplay({ row, startNode = 0, ...rest }: ReplayProps) {
  const { t } = useApp();
  const game = useMemo(() => parseViewGame(row.pgn), [row.pgn]);
  if (!game) {
    return (
      <Page title={t('gameViewTitle')}>
        <p className="muted" data-testid="game-unreadable">
          {t('gameUnreadable')}
        </p>
      </Page>
    );
  }
  return <Replay game={game} row={row} startNode={startNode} {...rest} />;
}

function Replay({ game, row, startNode, extra, action, back: from, badge = 'you', leftNote, side }: ReplayProps & { game: ViewGame; startNode: number }) {
  const { t, go, settings } = useApp();
  const [cursor, setCursor] = useState(startNode);
  const colRef = useRef<HTMLDivElement>(null);
  const boardH = useBoardHeight(colRef);
  const flip = useFlip(row.color);
  const node = game.nodes[cursor]!;
  const three = useThreeColumns();
  const line = useMemo(() => mainLine(game), [game]);
  const last = line.at(-1) ?? 0;
  const onLine = cursor === 0 || line.includes(cursor);
  // the moves shown: the main line, or the way into the variation the cursor is in
  const path = pathTo(game, cursor);
  const shown = onLine ? line : path;
  const fens = useMemo(() => [game.startFen, ...path.map((n) => game.nodes[n]!.fen)], [game, path]);
  const alternatives = [...siblingsOf(game, cursor), ...game.nodes[cursor]!.children.slice(1)];
  // where the game left the user's repertoire, if it did (stored when the game was saved)
  const leftAt = row.deviationPly !== null ? nodeAtPly(game, row.deviationPly) : 0;
  const leftHere = leftAt !== 0 && cursor === leftAt;

  const live = useLiveAnalysis(node.fen, settings.showEvalBar);
  const best = live.lines[0];
  const share = settings.showEvalBar && best ? whiteShare(whiteScore(node.fen, best.score)) : undefined;

  const back = () => setCursor(prevOf(game, cursor));
  const forward = () => setCursor(nextOf(game, cursor));
  useKeys({ ArrowLeft: back, ArrowRight: forward, Home: () => setCursor(0), End: () => setCursor(last) }, [cursor, last]);

  const items = shown.map((id) => {
    const n = game.nodes[id]!;
    return (
      <button
        key={id}
        type="button"
        className={`mv plain ${id === cursor ? 'on' : ''} ${id === leftAt ? 'deviation' : ''}`}
        data-current={id === cursor ? 'true' : undefined}
        onClick={() => setCursor(id)}
        data-testid="view-move"
      >
        <SanText san={n.san} notation={settings.moveNotation} />
      </button>
    );
  });

  const h = game.headers;
  const players = `${h.White ?? '?'}${h.WhiteElo ? ` (${h.WhiteElo})` : ''} – ${h.Black ?? '?'}${h.BlackElo ? ` (${h.BlackElo})` : ''}`;
  const date = h.Date && !h.Date.includes('?') ? h.Date.replaceAll('.', '-') : undefined;
  const result = row.result !== '*' ? row.result : h.Result && h.Result !== '*' ? h.Result : undefined;
  const opening = row.opening || h.Opening;

  const headers = (
        <span data-testid="view-headers">
          {players}
          {date ? ` · ${date}` : ''}
          {result ? ` · ${result}` : ''}
          {opening ? ` · ${opening}` : ''}
        </span>
  );
  const actions: PageAction[] = [
    { label: t('gameAnalyseHere'), testId: 'view-analyse', run: () => go({ name: 'analysis', fen: node.fen }) },
    { label: t('mastersHere'), testId: 'view-masters', run: () => go({ name: 'masters', fen: node.fen }) },
    ...(action ? [action] : []),
    { label: t('copyPgn'), testId: 'view-copy', run: () => void copyText(row.pgn) },
  ];
  const check = side?.(line.map((id) => ({ san: game.nodes[id]!.san, uci: game.nodes[id]!.uci ?? '' })));

  // on a wide window what is known about the game, and its buttons, have a column of their own
  return (
    <Page
      title={t('gameViewTitle')}
      subtitle={three ? undefined : headers}
      back={from}
      actions={three ? undefined : extra}
      menu={three ? undefined : actions}
    >
      <div className={`two-col play game-view${three ? ' three' : ''}`} data-testid="game-view">
        <div className="col-board" ref={colRef}>
          <BoardBar color={badge === 'none' ? undefined : row.color} label={badge === 'side' ? 'side' : 'you'} flip={flip.button} />
          <Board
            fen={node.fen}
            orientation={flip.orientation}
            lastMove={node.uci ? [node.uci.slice(0, 2), node.uci.slice(2, 4)] : undefined}
            testId="view-board"
          />
          <nav className="row-actions view-nav" aria-label={t('gameNavigation')}>
            <button className="btn ghost" onClick={() => setCursor(0)} aria-label={t('gameFirst')} data-testid="view-first" {...tipOff(cursor === 0, t('tipAtStart'), `${t('gameFirst')} (Home)`)}>
              ⏮
            </button>
            <button className="btn ghost" onClick={back} aria-label={t('gamePrev')} data-testid="view-prev" {...tipOff(cursor === 0, t('tipAtStart'), `${t('gamePrev')} (←)`)}>
              ◀
            </button>
            <button className="btn ghost" onClick={forward} aria-label={t('gameNext')} data-testid="view-next" {...tipOff(cursor === last, t('tipAtEnd'), `${t('gameNext')} (→)`)}>
              ▶
            </button>
            <button className="btn ghost" onClick={() => setCursor(last)} aria-label={t('gameLast')} data-testid="view-last" {...tipOff(cursor === last, t('tipAtEnd'), `${t('gameLast')} (End)`)}>
              ⏭
            </button>
          </nav>
          <YouAreIn fens={fens} />
          {leftHere && (
            <p className="deviation-note" role="status" data-testid="left-repertoire-here">
              {leftNote ?? (node.by === row.color ? t('leftHereYou') : t('leftHereOpponent'))}
            </p>
          )}
          {node.comment && <FoldText key={cursor} text={node.comment} className="game-comment" testId="view-comment" toggleId="view-comment-more" />}
        </div>
        <div className="col-side">
          {alternatives.length > 0 && (
            <section className="variations" aria-labelledby="var-h" data-testid="view-variations">
              <h2 id="var-h">{t('gameAlternatives')}</h2>
              <div className="row-actions">
                {alternatives.map((id) => (
                  <button key={id} className="btn ghost small" onClick={() => setCursor(id)} data-testid="view-variation">
                    <SanText san={game.nodes[id]!.san} notation={settings.moveNotation} />
                  </button>
                ))}
              </div>
            </section>
          )}
          <MoveList
            testId="view-moves"
            label={t('moves')}
            height={boardH}
            rows={pairMoves(items, game.startFen)}
            empty={<span className="muted">{t('noMovesYet')}</span>}
          />
          {!three && check}
          {settings.showEvalBar && <EvalBarView share={share} orientation={flip.orientation} />}
        </div>
        {three && (
          <div className="col-extra">
            <section className="panel game-info" data-testid="game-info">
              {headers}
              {extra}
              <div className="game-info-actions">
                {actions.map((a) => (
                  <button key={a.testId} type="button" className={`btn ghost small ${a.className ?? ''}`} onClick={a.run} disabled={a.disabled} aria-pressed={a.pressed} data-testid={a.testId}>
                    {a.label}
                  </button>
                ))}
              </div>
            </section>
            {check}
          </div>
        )}
      </div>
    </Page>
  );
}

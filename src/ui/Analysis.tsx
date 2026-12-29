import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { addBoardMove, addLine, deleteNode, fensTo, isMainLine, mainLineFrom, newTree, promoteToMain, sansTo, treeFromPgn, treeToPgn, ucisTo, validateFen } from '../core/analysisTree';
import type { AnalysisTree } from '../core/analysisTree';
import { START_FEN, destsOf, turnOf } from '../core/chessutil';
import { whiteScore, whiteShare } from '../core/engine';
import { describeEval, scoreNumber } from '../core/evalText';
import { engineArrows } from '../core/engineArrows';
import type { ArrowMode } from '../core/engineArrows';
import { reviewGame } from '../core/gameReview';
import type { MoveKind, ReviewEntry } from '../core/gameReview';
import { mergeLine } from '../core/mergeLine';
import { pairMoves } from '../core/moveRows';
import { SanText, Move, Moves, withMoves } from './SanText';
import { MoveList, useBoardHeight } from './MoveList';
import { playUci } from '../core/engine';
import type { Color } from '../core/types';
import type { Key } from '../i18n';
import { Dialog } from './Dialog';
import { useApp } from './app';
import { Board } from './Board';
import { copyText } from './clipboard';
import { BoardBar, useFlip } from './color';
import { Page, TrashIcon, YouAreIn } from './components';
import { EvalBarView } from './EvalBar';
import { ExplorerSection } from './Group';
import { AboutPosition } from './AboutPosition';
import { useAsync, useKeys, useThreeColumns } from './hooks';
import { useLiveAnalysis } from './live';
import { OpeningCheckPanel } from './OpeningCheckPanel';
import { PositionActions } from './PositionActions';
import { OpeningSearch } from './OpeningSearch';
import { openingUcis, suggestColor } from '../core/catalog';
import type { CatalogGroup } from '../core/catalog';
import { OwnGamesHere } from './OwnGames';
import type { Route } from './routes';
import { sounds } from './sound';
import { tip, tipOff } from './tip';

type AnalysisRoute = Extract<Route, { name: 'analysis' }>;

const MARK: Record<MoveKind, string> = { good: '', inaccuracy: '?!', mistake: '?', blunder: '??' };
const KIND_KEY: Record<MoveKind, Key> = { good: 'kindGood', inaccuracy: 'kindInaccuracy', mistake: 'kindMistake', blunder: 'kindBlunder' };
/** How many moves of an engine line are put in when it is clicked. */
const LINE_PLIES = 8;
/** How long a finger rests on a line before its arrow is pointed out. */
const LONG_PRESS_MS = 400;

interface Where {
  tree: AnalysisTree;
  cur: number;
}

function initialOf(route: AnalysisRoute): Where {
  if (route.pgn) {
    const tree = treeFromPgn(route.pgn);
    if (tree) return { tree, cur: 0 };
  }
  const base = newTree(route.fen && validateFen(route.fen).ok ? (validateFen(route.fen) as { fen: string }).fen : START_FEN);
  if (route.ucis?.length) {
    const r = addLine(base, 0, route.ucis);
    return { tree: r.tree, cur: r.id };
  }
  return { tree: base, cur: 0 };
}

export function AnalysisPage({ route }: { route: AnalysisRoute }) {
  const { t, go, repos, engine, version, bump, settings, setSetting } = useApp();
  const [w, setW] = useState<Where>(() => initialOf(route));
  const { tree, cur } = w;
  const [engineOn, setEngineOn] = useState(true);
  const [numbers, setNumbers] = useState(false);
  const [panel, setPanel] = useState<'none' | 'new' | 'save' | 'repertoire'>('none');
  const [savedId, setSavedId] = useState<number | undefined>(route.id);
  const [name, setName] = useState('');
  /** The name as it was when the save dialog opened: what Cancel goes back to. */
  const [nameAtOpen, setNameAtOpen] = useState('');
  const [note, setNote] = useState<string | undefined>();
  const [newText, setNewText] = useState('');
  const [newError, setNewError] = useState<string | undefined>();
  const [target, setTarget] = useState<string>('');
  const [added, setAdded] = useState<{ id: number; name: string; count: number } | undefined>();
  // the side the board is seen from: an opening that is gone to brings its own
  const [side, setSide] = useState<Color>(route.review ?? 'white');
  const flip = useFlip(side);
  /** An opening chosen while there are moves: asked about before they are replaced. */
  const [pending, setPending] = useState<CatalogGroup | undefined>();
  /** An opening has taken the place of the game that was reviewed. */
  const [replaced, setReplaced] = useState(false);
  const reviewSide = replaced ? undefined : route.review;
  const three = useThreeColumns();
  const colRef = useRef<HTMLDivElement>(null);
  const boardH = useBoardHeight(colRef);

  // a saved analysis is opened from the list
  useEffect(() => {
    if (route.id === undefined) return;
    void repos.analyses.get(route.id).then((a) => {
      const tr = a ? treeFromPgn(a.pgn) : undefined;
      if (a && tr) {
        setW({ tree: tr, cur: 0 });
        setName(a.name);
      }
    });
  }, [route.id, repos]);

  const node = tree.nodes[cur]!;
  const fen = node.fen;
  // no legal move: mate or stalemate, nothing to move and nothing to analyse
  const over = useMemo(() => destsCount(fen) === 0, [fen]);
  const [progress, setProgress] = useState<[number, number] | undefined>();
  // while the game is being reviewed the engine is the review's alone
  const live = useLiveAnalysis(fen, engineOn && !over && !progress);
  const best = live.lines[0];
  const share = best ? whiteShare(whiteScore(fen, best.score)) : undefined;
  // the line pointed at (hover, focus, or a finger resting on it): its arrow stands out
  const [focusRank, setFocusRank] = useState<number>();
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; long: boolean }>({ long: false });
  const release = () => {
    clearTimeout(press.current.timer);
    setFocusRank(undefined);
  };
  useEffect(() => () => clearTimeout(press.current.timer), []);
  useEffect(() => setFocusRank(undefined), [fen]);
  const arrows = useMemo(
    () => (engineOn ? engineArrows(live.lines.flatMap((l) => (l.move.length >= 4 ? [{ orig: l.move.slice(0, 2), dest: l.move.slice(2, 4) }] : [])), settings.engineArrows, focusRank) : []),
    [live.lines, engineOn, settings.engineArrows, focusRank],
  );

  // ---------------------------------------------------------------- review of a game
  const [review, setReview] = useState<ReviewEntry[] | undefined>();
  const reviewed = useRef(false);
  useEffect(() => {
    if (!reviewSide || reviewed.current) return;
    reviewed.current = true;
    const signal = { aborted: false };
    const line = mainLineFrom(tree, 0).slice(1);
    const moves = line.map((id) => ({ san: tree.nodes[id]!.san, uci: tree.nodes[id]!.uci, fen: tree.nodes[id]!.fen, by: turnOf(tree.nodes[tree.nodes[id]!.parent!]!.fen) }));
    setProgress([0, moves.length + 1]);
    void reviewGame(engine, tree.startFen, moves, { onProgress: (a, b) => !signal.aborted && setProgress([a, b]), signal }).then((r) => {
      if (signal.aborted) return;
      if (r) {
        setReview(r);
        // start where the first of the user's slips was made, with what was played and what was better on the board
        const first = r.find((e) => e.kind !== 'good' && e.by === reviewSide);
        if (first) setW((cur) => ({ ...cur, cur: tree.nodes[line[first.index]!]!.parent! }));
      }
      setProgress(undefined);
    });
    return () => {
      signal.aborted = true;
      reviewed.current = false; // a second mount (strict mode) starts again
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewSide]);
  const mainIds = useMemo(() => mainLineFrom(tree, 0).slice(1), [tree]);
  const entryOf = (id: number): ReviewEntry | undefined => {
    const i = mainIds.indexOf(id);
    return i >= 0 ? review?.[i] : undefined;
  };
  // standing before a flagged move of the main line: show what was played and what was better
  const nextMain = node.children[0] !== undefined && isMainLine(tree, cur) ? node.children[0] : undefined;
  const flagged = nextMain !== undefined ? entryOf(nextMain) : undefined;
  const reviewShapes = flagged && flagged.kind !== 'good' && flagged.bestUci
    ? [
        { orig: tree.nodes[nextMain!]!.uci.slice(0, 2), dest: tree.nodes[nextMain!]!.uci.slice(2, 4), role: 'played' as const },
        { orig: flagged.bestUci.slice(0, 2), dest: flagged.bestUci.slice(2, 4), role: 'main' as const },
      ]
    : undefined;
  const mine = (e: ReviewEntry) => !reviewSide || e.by === reviewSide;
  const issues = (review ?? []).filter((e) => e.kind !== 'good' && mine(e));
  const count = (k: MoveKind) => issues.filter((e) => e.kind === k).length;

  // ---------------------------------------------------------------- moves
  const go1 = (next: Where) => setW(next);
  const withCur = (r: { tree: AnalysisTree; id: number }): Where => ({ tree: r.tree, cur: r.id });
  const playedMove = (orig: string, dest: string) => {
    const r = addBoardMove(tree, cur, orig, dest);
    if (!r) return;
    (sansTo(r.tree, r.id).at(-1)!.includes('x') ? sounds.capture : sounds.move)();
    go1({ tree: r.tree, cur: r.id });
  };
  const goTo = (id: number) => setW({ tree, cur: id });
  const parentId = node.parent ?? 0;
  useKeys(
    {
      ArrowLeft: () => goTo(parentId),
      ArrowRight: () => node.children[0] !== undefined && goTo(node.children[0]),
      Home: () => goTo(0),
      End: () => goTo(mainLineFrom(tree, cur).at(-1)!),
      Delete: () => cur !== 0 && go1(withCur(deleteNode(tree, cur))),
    },
    [tree, cur],
  );
  const playLine = (pv: string[]) => {
    const r = addLine(tree, cur, pv.slice(0, LINE_PLIES));
    const first = r.tree.nodes[cur]!.children.find((c) => r.tree.nodes[c]!.uci === pv[0]);
    go1({ tree: r.tree, cur: first ?? cur });
  };

  // ---------------------------------------------------------------- openings
  function showOpening(group: CatalogGroup) {
    const r = addLine(newTree(), 0, openingUcis(group.opening));
    setW({ tree: r.tree, cur: r.id });
    setSide(suggestColor(group.opening));
    flip.reset();
    setReplaced(true);
    setReview(undefined);
    setProgress(undefined);
    setSavedId(undefined);
    setName('');
    setAdded(undefined);
    setPending(undefined);
  }
  const pickOpening = (group: CatalogGroup) => (tree.nodes.length > 1 ? setPending(group) : showOpening(group));

  // ---------------------------------------------------------------- list of moves
  // The main line gives one row per move; the other moves from the same position are shown in the same cell, in brackets.
  const moveButton = (id: number): ReactNode => {
    const n = tree.nodes[id]!;
    const e = entryOf(id);
    return (
      <button
        key={id}
        className={`mv ${id === cur ? 'on' : ''} ${e && e.kind !== 'good' && mine(e) ? `kind-${e.kind}` : ''}`}
        onClick={() => goTo(id)}
        data-testid="an-move"
        data-node={id}
        data-kind={e?.kind ?? ''}
        data-current={id === cur ? 'true' : undefined}
      >
        <SanText san={n.san} notation={settings.moveNotation} />
        {e && mine(e) && MARK[e.kind] && <span className="mark">{MARK[e.kind]}</span>}
      </button>
    );
  };
  /** The move number before a move, when it is shown: always before White's moves, and before a variation's first move. */
  const numberOf = (id: number, first: boolean): ReactNode => {
    const parent = tree.nodes[tree.nodes[id]!.parent!]!;
    const white = turnOf(parent.fen) === 'white';
    if (!white && !first) return null;
    const no = parent.fen.split(' ')[5] ?? '1';
    return <span className="move-no">{white ? `${no}.` : `${no}...`}</span>;
  };
  /** The other moves from the same position as `id` (not `id` itself). */
  const alternatives = (id: number): number[] => {
    const p = tree.nodes[id]!.parent;
    return p === null ? [] : tree.nodes[p]!.children.filter((c) => c !== id);
  };
  /** A variation written out from its first move on, with the variations of its own moves. The first move is shown by its caller. */
  const lineInline = (start: number): ReactNode[] => {
    const out: ReactNode[] = [];
    let c: number | undefined = start;
    for (let first = true; c !== undefined; first = false) {
      out.push(<span key={`n${c}`}>{numberOf(c, first)}</span>, <span key={`m${c}`}>{moveButton(c)}</span>, ' ');
      if (!first) out.push(...alternativesInline(c));
      c = tree.nodes[c]!.children[0];
    }
    return out;
  };
  const alternativesInline = (id: number): ReactNode[] =>
    alternatives(id).map((a) => (
      <span className="variation" key={`v${a}`}>
        ({lineInline(a)}){' '}
      </span>
    ));
  /** The cell of one main-line move: the move and the variations from the same position. */
  // the row already carries the move number, so the cell only shows the move
  const cellOf = (id: number): ReactNode => (
    <span key={id}>
      {moveButton(id)}
      {alternatives(id).length > 0 && ' '}
      {alternativesInline(id)}
    </span>
  );
  const mainLine: number[] = [];
  for (let c = tree.nodes[0]!.children[0]; c !== undefined; c = tree.nodes[c]!.children[0]) mainLine.push(c);
  const moveRows = pairMoves(
    mainLine.map((id) => cellOf(id)),
    tree.startFen,
  );

  // ---------------------------------------------------------------- actions
  const flash = (m: string) => {
    setNote(m);
    setTimeout(() => setNote((n) => (n === m ? undefined : n)), 2500);
  };
  async function copy(text: string, key: Key) {
    flash((await copyText(text)) ? t(key) : t('copyFailed'));
  }
  function loadNew() {
    const text = newText.trim();
    const f = validateFen(text);
    if (f.ok) {
      go1({ tree: newTree(f.fen), cur: 0 });
    } else if (/^[^\s/]+(\/[^\s/]+){7}(\s|$)/.test(text)) {
      return setNewError(t(f.reason === 'illegal' ? 'newFenIllegal' : 'newFenSyntax'));
    } else {
      const tr = treeFromPgn(text);
      if (!tr) return setNewError(t('newUnreadable'));
      go1({ tree: tr, cur: 0 });
    }
    setNewError(undefined);
    setNewText('');
    setPanel('none');
    setSavedId(undefined);
  }
  const closeNew = () => {
    setPanel('none');
    setNewText('');
    setNewError(undefined);
  };
  async function save() {
    const label = name.trim() || t('analysisDefaultName');
    const id = await repos.analyses.save(label, treeToPgn(tree), Date.now(), savedId);
    setSavedId(id);
    setName(label);
    setPanel('none');
    bump();
    flash(t('analysisSaved', { name: label }));
  }
  const openings = useAsync(async () => (await repos.openings.list()).filter((r) => r.sourceKind !== 'group'), [version]);
  async function addToExisting() {
    const id = Number(target);
    const row = openings.data?.find((o) => o.id === id);
    const opTree = row ? await repos.openings.getTree(id, row.color) : undefined;
    if (!row || !opTree) return;
    if (opTree.startFen !== tree.startFen) return flash(t('repOtherStart'));
    const merged = mergeLine(opTree, ucisTo(tree, cur));
    if (!merged) return;
    if (merged.added.length) await repos.openings.appendNodes(id, merged.added);
    bump();
    setAdded({ id, name: row.name, count: merged.added.length });
  }

  const saved = useAsync(() => repos.analyses.list(), [version]);
  const ucis = ucisTo(tree, cur);
  const desc = best ? describeEval(fen, best.score) : undefined;
  const checkNow = useMemo(() => {
    try {
      return /\+|#/.test(node.san);
    } catch {
      return false;
    }
  }, [node.san]);

  // what is known about the position: beside the board, or in a column of its own on a wide window
  const position = (
    <>
      <ExplorerSection fen={fen} />
      <AboutPosition fen={fen} />
    </>
  );

  return (
    <Page title={t('analysisTitle')} subtitle={t('analysisSub')}>
      <div className={`two-col analysis${three ? ' three' : ''}`}>
        <div className="col-board" ref={colRef}>
          {reviewSide ? <BoardBar color={reviewSide} flip={flip.button} /> : <div className="board-bar">{flip.button}</div>}
          <div className="board-with-eval">
            {engineOn ? <EvalBarView share={share} orientation={flip.orientation} label={desc ? evalSentence(desc, t) : undefined} /> : <div className="eval-bar pending" aria-hidden />}
            <Board
              fen={fen}
              orientation={flip.orientation}
              lastMove={node.uci ? [node.uci.slice(0, 2), node.uci.slice(2, 4)] : undefined}
              shapes={reviewShapes}
              engine={reviewShapes ? undefined : arrows}
              interactive={over ? null : { color: 'both', onMove: playedMove }}
              check={checkNow}
              testId="analysis-board"
            />
          </div>
          <YouAreIn fens={fensTo(tree, cur)} />
          {!three && position}
        </div>
        <div className="col-side">
          <section className="engine-panel" aria-labelledby="eng-h" data-testid="engine-panel">
            <div className="row-between">
              <h2 id="eng-h">{t('bestMoves')}</h2>
              <label className="switch">
                <input type="checkbox" checked={engineOn} onChange={(e) => setEngineOn(e.target.checked)} data-testid="engine-toggle" />
                <span>{engineOn ? t('switchOn') : t('switchOff')}</span>
              </label>
            </div>
            {!engineOn && <p className="muted">{t('engineOffHint')}</p>}
            {engineOn && (
              <>
                {desc && (
                  <p className="eval-sentence" data-testid="eval-sentence" data-word={desc.word} data-side={desc.side ?? ''}>
                    {evalSentence(desc, t)}
                  </p>
                )}
                {over && <p className="muted">{t('gameOverHere')}</p>}
                {live.status === 'error' && <p className="error-text" role="alert" data-testid="engine-error">{t('engineFailed')}</p>}
                {!over && !progress && live.status === 'off' && <p className="muted" data-testid="engine-paused">{t('analysisPaused')}</p>}
                {!over && live.lines.length === 0 && !progress && live.status !== 'off' && <p className="muted" data-testid="engine-thinking"><span className="spinner" aria-hidden /> {t('thinking')}</p>}
                <ol className="engine-lines" data-testid="engine-lines">
                  {live.lines.map((l, rank) => {
                    const d = describeEval(fen, l.score);
                    const sans = playLineSans(fen, l.pv.slice(0, 6));
                    return (
                      <li key={l.rank}>
                        <button
                          className={`engine-line ${focusRank === rank ? 'focused' : ''}`}
                          onClick={() => {
                            // a finger that rested on the line only asked which arrow it is
                            if (press.current.long) press.current.long = false;
                            else playLine(l.pv);
                          }}
                          onPointerEnter={(e) => e.pointerType === 'mouse' && setFocusRank(rank)}
                          onPointerLeave={release}
                          onPointerDown={(e) => {
                            press.current.long = false;
                            if (e.pointerType === 'mouse') return;
                            press.current.timer = setTimeout(() => {
                              press.current.long = true;
                              setFocusRank(rank);
                            }, LONG_PRESS_MS);
                          }}
                          onPointerUp={(e) => e.pointerType !== 'mouse' && release()}
                          onPointerCancel={release}
                          onFocus={(e) => e.currentTarget.matches(':focus-visible') && setFocusRank(rank)}
                          onBlur={release}
                          onContextMenu={(e) => e.preventDefault()}
                          data-testid="engine-line"
                          data-move={l.move}
                          {...tip(t('playLineHint'))}
                        >
                          <span className="line-eval">
                            {(settings.engineArrows === 'all' || (settings.engineArrows === 'best' && rank === 0)) && <span className={`line-mark rank-${rank + 1}`} data-testid="line-mark" aria-hidden />}
                            {numbers ? scoreNumber(fen, l.score) : evalShort(d, t)}
                          </span>
                          <span className="line-moves">
                            <b>
                              <Move san={sans[0] ?? ''} />
                            </b>{' '}
                            <Moves text={sans.slice(1).join(' ')} />
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
                {live.depth > 0 && (
                  <p className="muted small" data-testid="engine-depth">
                    {t('depthReached', { n: live.depth })}
                  </p>
                )}
              </>
            )}
            <details className="advanced">
              <summary>{t('advanced')}</summary>
              <label className="check">
                <input type="checkbox" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} data-testid="show-numbers" /> {t('showNumbers')}
              </label>
              <label className="check">
                {t('arrows')}{' '}
                <select value={settings.engineArrows} onChange={(e) => void setSetting('engineArrows', e.target.value as ArrowMode)} data-testid="arrow-mode">
                  <option value="all">{t('arrowsAll')}</option>
                  <option value="best">{t('arrowsBest')}</option>
                  <option value="none">{t('arrowsNone')}</option>
                </select>
              </label>
            </details>
          </section>

          {reviewSide && (
            <section className="review" data-testid="review" aria-labelledby="rv-h">
              <h2 id="rv-h">{t('reviewTitle')}</h2>
              {progress && (
                <p className="muted" data-testid="review-progress">
                  <span className="spinner" aria-hidden /> {t('reviewing', { a: progress[0], b: progress[1] })}
                </p>
              )}
              {review && (
                <>
                  <p data-testid="review-summary">
                    {issues.length === 0 ? t('reviewClean') : t('reviewSummary', { i: count('inaccuracy'), m: count('mistake'), b: count('blunder') })}
                  </p>
                  <ul className="issues">
                    {issues.map((e) => (
                      <li key={e.index}>
                        <button className="link-button" onClick={() => goTo(tree.nodes[mainIds[e.index]!]!.parent!)} data-testid="issue" data-kind={e.kind}>
                          {Math.floor(e.index / 2) + 1}
                          {e.by === 'white' ? '.' : '...'} <Move san={e.san} />
                          {MARK[e.kind]} — {t(KIND_KEY[e.kind])}
                          {e.best && (
                            <>
                              {' · '}
                              {withMoves(t, 'betterWas', { move: <Move san={e.best} /> })}
                            </>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <OpeningCheckPanel userColor={reviewSide} moves={mainIds.map((id) => ({ san: tree.nodes[id]!.san, uci: tree.nodes[id]!.uci }))} />
                </>
              )}
            </section>
          )}

          <section aria-labelledby="mv-h">
            <h2 id="mv-h">{t('moves')}</h2>
            <OpeningSearch clearOnPick testId="an-opening" listTestId="an-opening-results" itemTestId="an-opening-pick" placeholder={t('goToOpening')} onPick={pickOpening} />
            {pending && (
              <Dialog
                testId="replace-analysis"
                title={t('replaceAnalysis')}
                onClose={() => setPending(undefined)}
                cancel={{ testId: 'replace-cancel' }}
                actions={
                  <>
                    <button type="button" className="btn" onClick={() => void save().then(() => showOpening(pending))} data-testid="replace-save">
                      {t('saveAndReplace')}
                    </button>
                    <button type="button" className="btn primary" onClick={() => showOpening(pending)} data-testid="replace-confirm">
                      {t('replace')}
                    </button>
                  </>
                }
              >
                <p>{pending.title}</p>
              </Dialog>
            )}
            <MoveList testId="move-list" label={t('moves')} height={three && boardH !== undefined ? Math.min(boardH, 420) : boardH} rows={moveRows} empty={<span className="muted">{t('noMovesYet')}</span>} />
            <div className="row-actions">
              <button className="btn ghost small" onClick={() => go({ name: 'masters', fen: node.fen })} data-testid="an-masters">
                {t('mastersHere')}
              </button>
              <button className="btn ghost small" onClick={() => goTo(parentId)} data-testid="an-back" aria-label={t('back')} {...tipOff(cur === 0, t('tipAtStart'), `${t('tipMoveBack')} (←)`)}>
                ← <kbd>←</kbd>
              </button>
              <button className="btn ghost small" onClick={() => node.children[0] !== undefined && goTo(node.children[0])} data-testid="an-forward" aria-label={t('forward')} {...tipOff(!node.children.length, t('tipNoNext'), `${t('tipMoveForward')} (→)`)}>
                → <kbd>→</kbd>
              </button>
              <button className="btn ghost small" onClick={() => go1(withCur(deleteNode(tree, cur)))} data-testid="delete-move" aria-label={t('deleteMove')} {...tipOff(cur === 0, t('tipPickMove'), `${t('tipDeleteMove')} (Delete)`)}>
                <TrashIcon />
              </button>
              <button className="btn ghost small" onClick={() => go1({ tree: promoteToMain(tree, cur), cur })} data-testid="make-main" {...tipOff(cur === 0 || isMainLine(tree, cur), cur === 0 ? t('tipPickMove') : t('tipIsMain'), t('tipMakeMain'))}>
                {t('makeMain')}
              </button>
            </div>
          </section>

          {!three && <OwnGamesHere fen={fen} />}

          <section className="an-actions" aria-label={t('analysisActions')}>
            <div className="row-actions">
              <button className="btn ghost" onClick={() => setPanel('new')} data-testid="new-position">
                {t('newPosition')}
              </button>
              <button className="btn ghost" onClick={() => void copy(fen, 'copiedFen')} data-testid="copy-fen" {...tip(t('tipCopyFen'))}>
                {t('copyFen')}
              </button>
              <button className="btn ghost" onClick={() => void copy(treeToPgn(tree), 'copiedPgn')} data-testid="copy-pgn">
                {t('copyPgn')}
              </button>
              <button className="btn ghost" onClick={() => { setNameAtOpen(name); setPanel('save'); }} data-testid="save-analysis">
                {t('saveAnalysis')}
              </button>
              <button className="btn ghost" onClick={() => { setPanel('repertoire'); setAdded(undefined); setTarget(''); }} data-testid="to-repertoire">
                {t('addToRepertoire')}
              </button>
              {tree.startFen === START_FEN && (
                <button
                  className="btn ghost"
                  onClick={() => go({ name: 'build', ucis: ucis.slice(), color: flip.orientation })}
                  data-testid="build-from-here"
                  {...tipOff(cur === 0, t('tipBuildNeedsMove'), t('buildFromHereHint'))}>
                  {t('buildFromHere')}
                </button>
              )}
            </div>
            {note && (
              <p className="muted" role="status" data-testid="an-note">
                {note}
              </p>
            )}
            {panel === 'new' && (
              <Dialog
                testId="new-panel"
                title={t('newPosition')}
                dirty={newText.trim() !== ''}
                onClose={closeNew}
                actions={
                  <>
                    <button type="button" className="btn" onClick={() => { go1({ tree: newTree(), cur: 0 }); setSavedId(undefined); closeNew(); }} data-testid="new-start">{t('newStart')}</button>
                    <button type="button" className="btn primary" onClick={loadNew} data-testid="new-load" {...tipOff(!newText.trim(), t('tipPasteFirst'))}>{t('newLoad')}</button>
                  </>
                }
              >
                <label htmlFor="new-input">{t('newPrompt')}</label>
                <textarea id="new-input" rows={5} value={newText} onChange={(e) => setNewText(e.target.value)} data-testid="new-input" spellCheck={false} />
                {newError && <p className="error-text" role="alert" data-testid="new-error">{newError}</p>}
              </Dialog>
            )}
            {panel === 'save' && (
              <Dialog
                testId="save-panel"
                title={t('saveAnalysis')}
                dirty={name !== nameAtOpen}
                onClose={() => { setName(nameAtOpen); setPanel('none'); }}
                onSubmit={() => void save()}
                actions={<button type="submit" className="btn primary" data-testid="save-confirm">{t('save')}</button>}
              >
                <label htmlFor="save-name">{t('saveName')}</label>
                <input id="save-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('analysisDefaultName')} data-testid="save-name" />
              </Dialog>
            )}
            {panel === 'repertoire' && (
              <Dialog
                testId="rep-panel"
                title={t('addToRepertoire')}
                onClose={() => setPanel('none')}
                actions={
                  (openings.data?.length ?? 0) > 0 && (
                    <button type="button" className="btn primary" onClick={() => void addToExisting()} data-testid="rep-add" {...tipOff(!target || ucis.length === 0, !target ? t('tipPickOpening') : t('tipBuildNeedsMove'))}>
                      {t('repAddButton')}
                    </button>
                  )
                }
              >
                <p>{t('repNew')}</p>
                <button type="button" className="btn" onClick={() => go({ name: 'add', prefill: treeToPgn(tree) })} data-testid="rep-new">
                  {t('repNewButton')}
                </button>
                {(openings.data?.length ?? 0) > 0 && (
                  <>
                    <p>{t('repExisting', { n: ucis.length })}</p>
                    <select value={target} onChange={(e) => setTarget(e.target.value)} data-testid="rep-existing" aria-label={t('repExistingLabel')}>
                      <option value="">{t('chooseOpening')}</option>
                      {openings.data!.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} · {t(o.color)}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {added && (
                  <p role="status" data-testid="rep-added">
                    {added.count > 0 ? t('repAdded', { n: added.count, name: added.name }) : t('repAlready', { name: added.name })}{' '}
                    <button type="button" className="link-button" onClick={() => go({ name: 'learn', id: added.id })} data-testid="rep-learn">{t('learnNow')}</button>
                  </p>
                )}
              </Dialog>
            )}
          </section>

          <PositionActions fen={fen} ucis={ucis} startFen={tree.startFen} />

          <section aria-labelledby="my-an-h">
            <h2 id="my-an-h">{t('myAnalyses')}</h2>
            {(saved.data?.length ?? 0) === 0 ? (
              <p className="muted">{t('noAnalyses')}</p>
            ) : (
              <ul className="saved-list" data-testid="saved-list">
                {saved.data!.map((a) => (
                  <li key={a.id}>
                    <button className="link-button" onClick={() => go({ name: 'analysis', id: a.id })} data-testid="saved-open">
                      {a.name}
                    </button>
                    <span className="muted small"> {new Date(a.updatedAt).toLocaleDateString()}</span>{' '}
                    <button className="link-button danger" onClick={() => void repos.analyses.remove(a.id).then(bump)} aria-label={t('deleteNamed', { name: a.name })} data-testid="saved-delete" {...tip(t('deleteNamed', { name: a.name }))}>
                      <TrashIcon />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        {three && (
          <div className="col-extra">
            {position}
            <OwnGamesHere fen={fen} />
          </div>
        )}
      </div>
    </Page>
  );
}

function destsCount(fen: string): number {
  let n = 0;
  for (const v of destsOf(fen).values()) n += v.length;
  return n;
}

function playLineSans(fen: string, ucis: string[]): string[] {
  const out: string[] = [];
  let cur = fen;
  for (const u of ucis) {
    const p = playUci(cur, u);
    if (!p) break;
    out.push(p.san);
    cur = p.fen;
  }
  return out;
}

type T = (key: Key, vars?: Record<string, string | number>) => string;
export function evalSentence(d: ReturnType<typeof describeEval>, t: T): string {
  return t(d.key, { n: d.mateIn ?? 0 });
}
function evalShort(d: ReturnType<typeof describeEval>, t: T): string {
  return evalSentence(d, t);
}

export type { Color };

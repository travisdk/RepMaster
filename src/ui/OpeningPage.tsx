import { useState, useRef } from 'react';
import type { Key } from '../i18n';
import { pathOf } from '../core/catalog';
import { matchByMoves } from '../core/matching';
import { otherColor } from '../core/colors';
import { hasPuzzles } from '../data/puzzleStore';
import { buildLines, fensAlong, pathTo } from '../core/tree';
import { trainableNodeIds } from '../core/repertoireChoice';
import { lineText } from '../core/extend';
import { isParkedNode, linesThrough, parkedTops, subtreeIds } from '../core/branches';
import { defaultSelection, linesPassing, moveMark, nodesOf } from '../core/treeView';
import { planDrill } from '../core/drill';
import type { DrillCard, DrillOpening } from '../core/drill';
import { useApp } from './app';
import { Board } from './Board';
import { NameNotice } from './nameNotice';
import { ExternalLink, Page, ProgressBar, YouAreIn } from './components';
import { useAsync, useThreeColumns } from './hooks';
import { authorUrl } from '../core/lichess';
import { GapsSection } from './Gaps';
import { NotationTree, TreeFoldButtons, moveLabel } from './MoveTree';
import { BoardBar, useFlip } from './color';
import { CoverageSection } from './extendUi';
import { OpeningConflicts } from './CleanUp';
import { modelLineOf } from '../core/modelGames';
import { ModelGamesPanel } from './ModelGames';
import { OwnGamesHere, useHasCollection } from './OwnGames';
import { TreeMenu } from './TreeMenu';
import type { MenuItem } from './TreeMenu';
import { RemoveOpening } from './RemoveOpening';
import { Moves, withMoves } from './SanText';
import { tip, tipOff } from './tip';

/** One opening with its three phases: Learn, Drill, Play (later). */
export function OpeningPage({ id, switchColor }: { id: number; switchColor?: boolean }) {
  const { repos, catalog, t, go, bump, version, settings } = useApp();
  const [switching, setSwitching] = useState(switchColor ?? false);
  const [duplicate, setDuplicate] = useState(false);
  // the move the tree has selected (and the board shows); none = the default, the end of the main line
  const [selected, setSelected] = useState<number | undefined>();
  // the branches the tree opens: the alternatives not in this set are folded
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  // the selected branch's deletion waits for the user's confirmation
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [masters, setMasters] = useState(false);
  const [ownGames, setOwnGames] = useState(false);
  /** The menu of the selected move, open at the move in the tree or at the button above it. */
  const [menu, setMenu] = useState<'move' | 'bar'>();
  const three = useThreeColumns();
  const treeRef = useRef<HTMLElement>(null);
  const hasCollection = useHasCollection();
  /** A count with its word: "1 move", "3 moves". */
  const plural = (n: number, many: Key, one: Key) => (n === 1 ? t(one) : t(many, { n }));
  const { data } = useAsync(async () => {
    const row = await repos.openings.get(id);
    if (!row) return undefined;
    const tree = await repos.openings.getTree(id, row.color);
    const stats = (await repos.openings.stats(Date.now())).get(id);
    const newToday = await repos.cards.newStartedToday(Date.now());
    const [drillOpening] = tree ? await repos.cards.loadAll([row], new Map([[id, tree]])) : [];
    const learned = await repos.openings.learnedLines(id);
    return { row, tree, stats, newToday, drillOpening, learned };
  }, [id, version]);

  const flip = useFlip(data?.row.color ?? 'white');
  if (!data) return <main className="page" />;
  const { row, tree, stats } = data;
  if (!tree) return <Page title={t('notFound')}>{null}</Page>;

  const cards: ReadonlyMap<number, DrillCard> = data.drillOpening?.cards ?? new Map();
  const sel = selected !== undefined && tree.nodes[selected] ? selected : defaultSelection(tree);
  const shownIds = pathTo(tree, sel);
  const fens = fensAlong(tree, shownIds);
  const lastNode = shownIds.at(-1);
  const catalogOpening = (row.catalogOpeningId ? catalog.byId.get(row.catalogOpeningId) : undefined) ?? matchByMoves(catalog, tree);
  const family = catalogOpening ? pathOf(catalogOpening)[0] : undefined;
  const newColor = otherColor(row.color);
  const colorWord = (c: 'white' | 'black') => t(c === 'white' ? 'whiteLc' : 'blackLc');
  const trainable = (stats?.dueToday ?? 0) + Math.min(stats?.newCards ?? 0, Math.max(0, settings.newPerDay - data.newToday));
  const lines = buildLines(tree, trainableNodeIds(tree));
  const counts = linesThrough(tree);
  const tops = parkedTops(tree);
  // the lines through the selected move: what "Train this branch" asks
  const branch = linesPassing(lines, sel);
  const branchNodes = nodesOf(branch);
  const branchDue =
    sel === 0 || branch.length === 0
      ? 0
      : (() => {
          const plan = planDrill([data.drillOpening as DrillOpening], { now: Date.now(), newPerDay: settings.newPerDay, newDoneToday: data.newToday, onlyNodes: new Map([[id, branchNodes]]) });
          return plan.totalReviews + plan.totalNew;
        })();
  const own = sel !== 0 && tree.nodes[sel]!.parked === true;
  // a move under a set-aside branch has nothing to set aside: only the branch above it can be taken back
  const underParked = sel !== 0 && !own && isParkedNode(tree, sel);

  /** Parks (sets aside) or takes back the branch at a move. Nothing is deleted; the views follow the new tree. */
  async function park(nodeId: number, parked: boolean) {
    await repos.openings.setParked(id, nodeId, parked);
    bump();
  }

  /** Deletes the branch at a move for good. Ids are renumbered, so what the page remembers about the tree is cleared. */
  async function remove(nodeId: number) {
    await repos.openings.deleteBranch(id, nodeId);
    setSelected(undefined);
    setOpen(new Set());
    setConfirmDelete(false);
    bump();
  }

  /** Selects a move: the board shows it. The way to it is open in the tree; the branches the reader opened stay open. */
  const select = (nodeId: number) => {
    setSelected(nodeId);
    setConfirmDelete(false);
    setMasters(false);
    setOwnGames(false);
    setMenu(undefined);
  };

  function toggle(nodeId: number) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  }

  const selectedMove = () => treeRef.current?.querySelector<HTMLElement>('.notation-tree [aria-selected="true"]') ?? null;
  const focusMove = () => requestAnimationFrame(() => selectedMove()?.focus({ preventScroll: true }));
  const train = () => go({ name: 'drill', ids: [id], practice: branchDue === 0, onlyNodes: [...branchNodes] });
  const cannotTrain = branch.length === 0 || (branchDue === 0 && !stats?.learned);
  const from = { fen: tree.startFen, ucis: shownIds.map((i) => tree.nodes[i]!.uci) };

  /** An item of the menu: the menu closes first, then it happens. */
  const item = (testId: string, label: string, run: () => void, more: Partial<MenuItem> = {}): MenuItem => ({
    testId,
    label,
    run: () => {
      setMenu(undefined);
      run();
    },
    ...more,
  });
  const menuItems: MenuItem[] = [
    item('menu-learn', t('treeLearnFrom'), () => go({ name: 'learn', id, focusNode: sel === 0 ? undefined : sel })),
    ...(sel === 0 ? [] : [item('menu-train', t('treeTrainBranch'), train, { disabled: cannotTrain })]),
    ...(sel === 0 || underParked
      ? []
      : [
          item(own ? 'menu-restore' : 'menu-park', own ? t('treeRestore') : t('treePark'), () => {
            void park(sel, !own);
            focusMove();
          }),
        ]),
    ...(sel === 0
      ? []
      : [item('menu-delete', t('treeDelete'), () => setConfirmDelete(true), { danger: true }), item('tree-masters', t('treeMasters'), () => setMasters(true), { separated: true })]),
    ...(sel !== 0 && hasCollection ? [item('own-games-open', t('ownGamesTitle'), () => setOwnGames(true))] : []),
    item('analyse-position', t('analysePosition'), () => go({ name: 'analysis', ...from }), { separated: sel === 0 }),
    item('play-from-here', t('playFromHere'), () => go({ name: 'play', ...from })),
  ];

  const extras = (
    <>
          {tops.length > 0 && (
            <details className="parked-section" data-testid="parked-section">
              <summary>{t('parkedHeading', { n: tops.length })}</summary>
              <p className="muted small">{t('parkedIntro')}</p>
              <ul className="parked-list">
                {tops.map((nid) => (
                  <li key={nid} data-testid="parked-item">
                    <span className="line-moves">
                      <Moves text={lineText(tree, nid)} />
                    </span>
                    <span className="muted small">{counts[nid] === 1 ? t('linesCountOne') : t('linesCount', { n: counts[nid] ?? 0 })}</span>
                    <button className="btn ghost small" onClick={() => void park(nid, false)} data-testid="parked-take" {...tip(t('tipRestore'))}>
                      {t('parkedTake')}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <CoverageSection row={row} tree={tree} />
          <OpeningConflicts id={row.id} tree={tree} />
          <GapsSection row={row} tree={tree} />
          {row.sourceKind === 'built' && (
            <p className="muted" data-testid="built-badge">
              {t('builtBadge')}
            </p>
          )}
          {row.sourceKind !== 'built' && (
          <section data-testid="colour-section">
            <p className="muted">
              <span className={`dot ${row.color}`} aria-hidden /> {row.color === 'white' ? t('asWhite') : t('asBlack')}
            </p>
            {!switching ? (
              <button className="btn ghost" onClick={() => { setSwitching(true); setDuplicate(false); }} data-testid="switch-colour" {...tip(t('tipSwitch'))}>
                {t('switchColor')}
              </button>
            ) : (
              <div className="confirm" data-testid="switch-confirm">
                <span>{t('switchColorWarn', { color: colorWord(newColor) })}</span>
                <button
                  className="btn danger"
                  onClick={async () => {
                    const res = await repos.openings.switchColor(id, newColor);
                    if (res === 'duplicate') {
                      setDuplicate(true);
                      setSwitching(false);
                      return;
                    }
                    setSwitching(false);
                    bump();
                  }}
                  data-testid="confirm-switch"
                >
                  {t('switchColorYes', { color: colorWord(newColor) })}
                </button>
                <button className="btn ghost" onClick={() => setSwitching(false)}>
                  {t('cancel')}
                </button>
              </div>
            )}
            {duplicate && (
              <p className="muted" role="status" data-testid="switch-duplicate">
                {t('switchColorDuplicate', { color: colorWord(newColor) })}
              </p>
            )}
          </section>
          )}
          <div className="remove-opening-row">
            <RemoveOpening id={id} onRemoved={() => go({ name: 'home' })} />
          </div>
    </>
  );

  return (
    <Page
      title={row.name}
      subtitle={
        <>
          {row.author && (
            <>
              {t('by', { author: '' })}
              <ExternalLink href={authorUrl(row.author)}>{row.author}</ExternalLink>
              {' · '}
            </>
          )}
          {row.sourceUrl && <ExternalLink href={row.sourceUrl}>{t('viewOnLichess')}</ExternalLink>}
        </>
      }
    >
      <NameNotice
        row={row}
        tree={tree}
        onChanged={() => {
          // the ids of the moves change with a split
          setSelected(undefined);
          setOpen(new Set());
        }}
      />
      <div className={`two-col${three ? ' three' : ''}`}>
        <div className="col-board">
          <BoardBar color={row.color} onChangeSide={row.sourceKind === 'built' ? undefined : () => { setSwitching(true); setDuplicate(false); document.querySelector('[data-testid="colour-section"]')?.scrollIntoView?.({ block: 'center' }); }} flip={flip.button} />
          <Board fen={fens.at(-1)!} orientation={flip.orientation} animate={false} testId="opening-board" lastMove={lastNode ? [tree.nodes[lastNode]!.uci.slice(0, 2), tree.nodes[lastNode]!.uci.slice(2, 4)] : undefined} />
          <YouAreIn fens={fens} />
        </div>
        <div className="col-side">
          <div className="phase-row" data-testid="phases">
            <button className="btn primary" onClick={() => go({ name: 'learn', id })} data-testid="phase-learn" {...tip(t('phaseLearnHint'))}>
              {t('phaseLearn')}
            </button>
            <button
              className="btn primary"
              onClick={() => go({ name: 'drill', ids: [id], practice: trainable === 0 })}
              data-testid="phase-drill"
              {...tipOff(lines.length === 0 || (trainable === 0 && !stats?.learned), lines.length === 0 ? t('tipAllAside') : t('tipLearnFirstTrain'), trainable > 0 ? t('dueCount', { n: trainable }) : t('practiseAnytime'))}>
              {t('phaseDrill')}
              {trainable > 0 && <span className="phase-count">{trainable}</span>}
            </button>
            {family && hasPuzzles(family) && (
              <button className="btn" onClick={() => go({ name: 'tactics', openingId: id })} data-testid="phase-tactics" {...tip(t('tacticsFromOpening'))}>
                {t('tactics')}
              </button>
            )}
            <button className="btn" onClick={() => go({ name: 'play', openingId: id })} data-testid="phase-play" {...tip(t('tipPhasePlay'))}>
              {t('phasePlay')}
            </button>
          </div>
          <div className="opening-progress">
            <ProgressBar value={stats && stats.totalMoves ? stats.memorised / stats.totalMoves : 0} label={t('progress')} />
            <p className="muted small">
              {t('movesLearned', { a: stats?.learned ?? 0, b: stats?.totalMoves ?? 0 })} · {t('memorised', { n: stats?.memorised ?? 0 })}
            </p>
          </div>

          <section aria-labelledby="tree-h" className="tree-section" data-testid="opening-tree" ref={treeRef}>
            <div className="tree-head">
              <h3 id="tree-h">{t('treeTitle')}</h3>
              <TreeFoldButtons tree={tree} onChange={setOpen} />
            </div>
            {/* the actions for the selected move and everything below it; the ones that do not apply are not shown */}
            <div className="tree-bar" data-testid="tree-bar">
              <p className="tree-bar-name" data-testid="tree-name">
                {sel === 0 ? t('treeStart') : <Moves text={lineText(tree, sel)} />}
              </p>
              <div className="tree-bar-actions">
                <button className="btn primary small" onClick={() => go({ name: 'learn', id, focusNode: sel === 0 ? undefined : sel })} data-testid="tree-learn" {...tip(t('tipTreeLearn'))}>
                  {t('treeLearnFrom')}
                </button>
                {sel !== 0 && (
                  <button className="btn primary small" onClick={train} data-testid="tree-train" {...tipOff(cannotTrain, branch.length === 0 ? t('tipBranchAside') : t('tipLearnFirstBranch'), t('tipTrainBranch'))}>
                    {t('treeTrainBranch')}
                  </button>
                )}
                {sel !== 0 && !underParked && (
                  <button className="btn ghost small" onClick={() => void park(sel, !own)} data-testid={own ? 'tree-restore' : 'tree-park'} {...tip(own ? t('tipRestore') : t('tipPark'))}>
                    {own ? t('treeRestore') : t('treePark')}
                  </button>
                )}
                {sel !== 0 && (
                  <button className="btn ghost small danger" onClick={() => setConfirmDelete(true)} data-testid="tree-delete" {...tip(t('tipDeleteBranch'))}>
                    {t('treeDelete')}
                  </button>
                )}
                <button className="btn ghost small" onClick={() => setMenu((m) => (m === 'bar' ? undefined : 'bar'))} aria-haspopup="menu" aria-expanded={menu === 'bar'} data-menu-trigger data-testid="tree-more" {...tip(t('tipTreeMore'))}>
                  {t('treeMore')} ▾
                </button>
              </div>
              {confirmDelete && sel !== 0 && (
                <div
                  className="tree-delete-ask"
                  role="alertdialog"
                  aria-labelledby="tree-delete-q"
                  data-testid="tree-delete-ask"
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') return;
                    setConfirmDelete(false);
                    focusMove();
                  }}
                >
                  <span id="tree-delete-q">
                    {withMoves(
                      t,
                      'treeDeleteAsk',
                      { move: <Moves text={moveLabel(tree.nodes[sel]!)} /> },
                      {
                        moves: plural(subtreeIds(tree, sel).length, 'movesCount', 'movesCountOne'),
                        lines: plural(counts[sel] ?? 0, 'linesCount', 'linesCountOne'),
                      },
                    )}
                  </span>
                  <button className="btn danger small" onClick={() => void remove(sel)} data-testid="tree-delete-yes">
                    {t('treeDeleteYes')}
                  </button>
                  {/* the safe answer has the focus, so a second key press deletes nothing */}
                  <button
                    className="btn ghost small"
                    autoFocus
                    onClick={() => {
                      setConfirmDelete(false);
                      focusMove();
                    }}
                    data-testid="tree-delete-no"
                  >
                    {t('treeDeleteNo')}
                  </button>
                </div>
              )}
            </div>
            {lines.length === 0 && tops.length > 0 && <p className="muted">{t('allParked')}</p>}
            <NotationTree
              tree={tree}
              selected={sel}
              onSelect={select}
              open={open}
              onToggle={toggle}
              mark={(nid) => moveMark(tree, nid, cards)}
              label={t('treeTitle')}
              menu={{ label: t('treeActions'), openFor: menu === 'move' ? sel : undefined, onOpen: () => setMenu('move') }}
              onDelete={() => setConfirmDelete(true)}
            />
            <p className="muted small">{t('treeHint')}</p>
            <ul className="tree-legend" aria-label={t('treeLegend')}>
              <li>
                <span className="nt-dot s-new" aria-hidden /> {t('treeNew')}
              </li>
              <li>
                <span className="nt-dot s-learning" aria-hidden /> {t('treeLearning')}
              </li>
              <li>
                <span className="nt-dot s-stuck" aria-hidden /> {t('treeStuck')}
              </li>
              <li>
                <span className="nt-dot s-known" aria-hidden /> {t('treeKnown')}
              </li>
              <li>
                <span className="nt-dot s-parked" aria-hidden /> {t('treeParked')}
              </li>
              <li className="muted">{t('treeLegendOpp')}</li>
            </ul>
            {ownGames && sel !== 0 && <OwnGamesHere fen={fens.at(-1)!} always />}
            {masters && sel !== 0 && <ModelGamesPanel line={modelLineOf(tree, shownIds)} color={row.color} />}
            {menu && (
              <TreeMenu
                label={t('treeActions')}
                items={menuItems}
                anchor={() => (menu === 'bar' ? (treeRef.current?.querySelector('[data-testid="tree-more"]') ?? null) : selectedMove())}
                onClose={(refocus) => {
                  setMenu(undefined);
                  if (refocus) focusMove();
                }}
              />
            )}
          </section>

          {!three && extras}
        </div>
        {three && <div className="col-extra">{extras}</div>}
      </div>
    </Page>
  );
}

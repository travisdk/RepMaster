import { useState, useRef } from 'react';
import type { Key } from '../i18n';
import { pathOf } from '../core/catalog';
import { matchByMoves } from '../core/matching';
import { otherColor } from '../core/colors';
import { hasPuzzles } from '../data/puzzleStore';
import { buildLines, fensAlong, pathTo } from '../core/tree';
import { isSetAside, positionKey, trainableNodeIds } from '../core/repertoireChoice';
import { childrenOf, familyIds, sumStats } from '../core/family';
import { chooseMoveIn } from '../data/builtRepertoire';
import { catalogNameAt, moveBranchToSub } from '../data/subOpenings';
import { familyLearn, FamilyTabs, GroupOpening, OpeningPlace } from './FamilyUi';
import { plyMove } from './sameOpeningUi';
import { FindingCard, useTrainPositions } from './Mistakes';
import { MET_GAMES } from '../core/mistakes';
import type { Finding } from '../core/mistakes';
import type { OpeningFindings } from '../data/mistakes';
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
  /** "Move this branch to a sub-opening" is asking for the name. */
  const [subName, setSubName] = useState<string>();
  /** "Fix it in my repertoire" is open for what the user's games say about the selected move. */
  const [fixing, setFixing] = useState(false);
  const three = useThreeColumns();
  const treeRef = useRef<HTMLElement>(null);
  const hasCollection = useHasCollection();
  /** A count with its word: "1 move", "3 moves". */
  const plural = (n: number, many: Key, one: Key) => (n === 1 ? t(one) : t(many, { n }));
  const { data } = useAsync(async () => {
    const row = await repos.openings.get(id);
    if (!row) return undefined;
    const tree = await repos.openings.getTree(id, row.color);
    const allStats = await repos.openings.stats(Date.now());
    const stats = allStats.get(id);
    const rows = await repos.openings.list();
    const newToday = await repos.cards.newStartedToday(Date.now());
    const [drillOpening] = tree ? await repos.cards.loadAll([row], new Map([[id, tree]])) : [];
    const learned = await repos.openings.learnedLines(id);
    const games = await repos.mistakes.report<OpeningFindings>(id);
    return { row, tree, stats, allStats, rows, newToday, drillOpening, learned, games };
  }, [id, version]);

  const flip = useFlip(data?.row.color ?? 'white');
  const trainFindings = useTrainPositions(data?.row.color ?? 'white');
  if (!data) return <main className="page" />;
  const { row, tree, stats, rows, allStats } = data;
  if (!tree) return <Page title={t('notFound')}>{null}</Page>;
  if (row.sourceKind === 'group' && tree.nodes.length === 1) return <GroupOpening row={row} rows={rows} stats={allStats} />;
  // the opening and its sub-openings: what "All" means here
  const ids = familyIds(rows, id);
  const subs = childrenOf(rows, id).length;
  const whole = sumStats(allStats, ids);

  const cards: ReadonlyMap<number, DrillCard> = data.drillOpening?.cards ?? new Map();
  const sel = selected !== undefined && tree.nodes[selected] ? selected : defaultSelection(tree);
  const shownIds = pathTo(tree, sel);
  const fens = fensAlong(tree, shownIds);
  const lastNode = shownIds.at(-1);
  const catalogOpening = (row.catalogOpeningId ? catalog.byId.get(row.catalogOpeningId) : undefined) ?? matchByMoves(catalog, tree);
  const family = catalogOpening ? pathOf(catalogOpening)[0] : undefined;
  const newColor = otherColor(row.color);
  const colorWord = (c: 'white' | 'black') => t(c === 'white' ? 'whiteLc' : 'blackLc');
  const trainable = whole.dueToday + Math.min(whole.newCards, Math.max(0, settings.newPerDay - data.newToday));
  const learnAll = subs ? familyLearn(ids, allStats, id) : undefined;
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
  // moves set aside because the user plays another move there (and not only because something above them is)
  const trained = trainableNodeIds(tree);
  const others = tree.nodes.filter((n) => isSetAside(n) && trained.has(n.parent!));
  /** "Set aside because you play 2…Nc6 here." for such a move. */
  const why = (nid: number) => {
    const n = tree.nodes[nid]!;
    if (!others.includes(n)) return undefined;
    const key = positionKey(n.fenBefore);
    const mine = tree.nodes.find((m) => m.isUserMove && m.parent !== null && m.main !== false && positionKey(m.fenBefore) === key);
    return mine ? t('asideBecause', { move: plyMove(mine.ply, mine.san) }) : undefined;
  };
  const otherMove = sel !== 0 && why(sel) !== undefined;
  // what the last analysis of the user's games says about a move of the tree
  const found = data.games?.findings ?? [];
  const flagged = new Map<number, Finding[]>();
  if (found.length) {
    for (const n of tree.nodes) {
      if (n.parent === null) continue;
      const before = positionKey(n.fenBefore);
      const after = positionKey(n.fen);
      const here = found.filter((f) =>
        f.kind === 'forgot' || f.kind === 'weak' ? f.key === before && f.expected?.uci === n.uci : f.kind === 'gap' ? f.key === after : f.kind === 'short' && f.nodeId === n.id && f.openingId === id,
      );
      if (here.length) flagged.set(n.id, here);
    }
  }
  const FLAG: Partial<Record<Finding['kind'], Key>> = { forgot: 'flagForgot', weak: 'flagWeak', gap: 'flagGap', short: 'flagShort' };
  const flag = (nid: number) => flagged.get(nid)?.map((f) => t(FLAG[f.kind]!)).join(' · ');
  const selFindings = flagged.get(sel) ?? [];
  const met = sel === 0 ? undefined : data.games?.stats[positionKey(tree.nodes[sel]!.fen)];

  async function playInstead(nodeId: number) {
    const n = tree!.nodes[nodeId]!;
    await chooseMoveIn(repos, id, tree!, positionKey(n.fenBefore), n.uci, Date.now());
    bump();
  }
  const askSub = (nodeId: number) => {
    setConfirmDelete(false);
    setSubName(catalogNameAt(catalog, tree, nodeId)?.title ?? `${row.name} (${plyMove(tree.nodes[nodeId]!.ply, tree.nodes[nodeId]!.san)})`);
  };
  async function moveToSub(nodeId: number) {
    const made = await moveBranchToSub(repos, catalog, id, nodeId, subName!.trim(), Date.now());
    setSubName(undefined);
    setSelected(undefined);
    setOpen(new Set());
    bump();
    if (made) go({ name: 'opening', id: made.id });
  }
  /** Shows the moves that are set aside for another: the first one is selected, the way to every one is opened. */
  function showOthers() {
    select(others[0]!.id);
    setOpen((prev) => new Set([...prev, ...others.flatMap((n) => pathTo(tree!, n.id))]));
    treeRef.current?.scrollIntoView?.({ block: 'nearest' });
  }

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
    setSubName(undefined);
    setFixing(false);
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
  const learnOpening = () => go(learnAll ?? { name: 'learn', id });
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
    ...selFindings.map((f) =>
      f.kind === 'forgot'
        ? item('menu-mistake-train', t('mistakesTrain'), () => void trainFindings([f]))
        : f.kind === 'weak'
          ? item('menu-mistake-fix', t('mistakesFix'), () => setFixing(true))
          : f.kind === 'gap'
            ? item('menu-mistake-build', t('mistakesBuild'), () => go({ name: 'build', color: row.color, ucis: [...f.ucis, f.opponent!.uci] }))
            : item('menu-mistake-extend', t('mistakesExtend'), () => go({ name: 'extend', id, node: f.nodeId! })),
    ),
    ...(otherMove
      ? [item('menu-play-instead', t('playInstead'), () => void playInstead(sel)), item('menu-move-sub', t('moveToSub'), () => askSub(sel))]
      : []),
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
          <p className="row-actions">
            <button type="button" className="btn small" onClick={() => go({ name: 'mistakes', openingId: id })} data-testid="find-mistakes">
              {t('mistakesFind')}
            </button>
          </p>
          <OpeningPlace row={row} rows={rows} />
          <div className="remove-opening-row">
            <RemoveOpening id={id} subs={subs} onRemoved={() => go({ name: 'home' })} />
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
      <FamilyTabs rows={rows} id={id} />
      {others.length > 0 && (
        <p className="others-note" role="status" data-testid="others-note">
          {t('othersOff', { n: others.length })}{' '}
          <button type="button" className="link-button" onClick={showOthers} data-testid="others-show">
            {t('othersShow')}
          </button>
        </p>
      )}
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
            <button className="btn primary" onClick={learnOpening} data-testid="phase-learn" {...tip(t('phaseLearnHint'))}>
              {t('phaseLearn')}
            </button>
            <button
              className="btn primary"
              onClick={() => go({ name: 'drill', ids, practice: trainable === 0 })}
              data-testid="phase-drill"
              {...tipOff((lines.length === 0 && !subs) || (trainable === 0 && !whole.learned), lines.length === 0 && !subs ? t('tipAllAside') : t('tipLearnFirstTrain'), trainable > 0 ? t('dueCount', { n: trainable }) : t('practiseAnytime'))}>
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
                {otherMove && (
                  <>
                    <button className="btn small" onClick={() => void playInstead(sel)} data-testid="tree-play-instead" {...tip(why(sel)!)}>
                      {t('playInstead')}
                    </button>
                    <button className="btn ghost small" onClick={() => askSub(sel)} data-testid="tree-move-sub" {...tip(why(sel)!)}>
                      {t('moveToSub')}
                    </button>
                  </>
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
              {met && met.games >= MET_GAMES && (
                <p className="muted small met-line" data-testid="met-line">
                  {t('metLine', { n: met.games, s: met.scored ? Math.round((met.points / met.scored) * 100) : 0, m: met.left })}
                </p>
              )}
              {selFindings.length > 0 && (
                <ul className="finding-list in-tree" data-testid="tree-findings">
                  {selFindings.map((f) => (
                    <FindingCard key={f.kind + f.key + (f.opponent?.uci ?? '')} f={f} color={row.color} onTrain={() => void trainFindings([f])} fix={[fixing, setFixing]} />
                  ))}
                </ul>
              )}
              {otherMove && (
                <p className="muted small aside-why" data-testid="aside-why">
                  {why(sel)}
                </p>
              )}
              {subName !== undefined && otherMove && (
                <form
                  className="tree-delete-ask"
                  data-testid="move-sub-ask"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (subName.trim()) void moveToSub(sel);
                  }}
                >
                  <label className="field">
                    <span>{t('conflictSubName')}</span>
                    <input value={subName} onChange={(e) => setSubName(e.target.value)} data-testid="move-sub-name" autoFocus />
                  </label>
                  <button type="submit" className="btn primary small" data-testid="move-sub-yes" {...tipOff(!subName.trim(), t('tipGroupName'))}>
                    {t('moveToSubYes')}
                  </button>
                  <button type="button" className="btn ghost small" onClick={() => setSubName(undefined)}>
                    {t('cancel')}
                  </button>
                </form>
              )}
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
              hint={why}
              flag={flag}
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

import { useEffect, useMemo, useRef, useState } from 'react';
import { getGroup, groupOfOpening, pathOf, recognizeAlong, suggestColor } from '../core/catalog';
import type { CatalogGroup } from '../core/catalog';
import { Cancelled } from '../core/explorer';
import { COVERAGES, DEFAULT_SPEEDS, LEVELS, levelOf } from '../core/levels';
import type { CoverageId, LevelId } from '../core/levels';
import { isAuthRequired } from '../core/lichess';
import { buildTree, parseChapters } from '../core/pgn';
import { RepertoireBuilder, countUserMoves, preparedness, removeBranch, toOpeningTree } from '../core/repertoireBuilder';
import type { BuildParams, BuiltNode, BuiltTree, Candidate } from '../core/repertoireBuilder';
import { searchCatalog } from '../core/search';
import type { Color, OpeningTree } from '../core/types';
import { lookupWiki } from '../core/wikibooks';
import { saveBuilt } from '../data/builtRepertoire';
import type { BuildChoices } from '../data/builtRepertoire';
import { factsOf, findTwin, mergeIntoOpening, namesIn } from '../data/existingOpenings';
import type { MergeResult, StoredOpening } from '../data/existingOpenings';
import type { Kinship } from '../core/sameOpening';
import { twinOf } from '../data/importer';
import type { ClashChoice, Resolution, Twin } from '../data/importer';
import { saveAsSub } from '../data/subOpenings';
import type { NewSub } from '../data/subOpenings';
import { divideIncoming } from '../core/mergeConflicts';
import { treePositionKeys, uniqueOpeningName } from '../core/sameOpening';
import { DuplicateChoice, MergeReceipt } from './sameOpeningUi';
import { loadWikiIndex } from '../data/wikibooks';
import type { Key } from '../i18n';
import { useApp } from './app';
import { useClosePage } from './keepAlive';
import { Page, ProgressBar, TrashIcon } from './components';
import { OwnStart, suggestedName } from './OwnStart';
import { ownLine, ownLineText } from '../core/ownLine';
import { MoveTree } from './MoveTree';
import { StartStep } from './StartStep';
import type { Base } from './StartStep';
import { ColorPicker } from './color';
import { NameWarning } from './nameNotice';
import { LEVEL_KEY } from './levelText';
import { SOURCE_KEY } from './sourceText';
import { Moves, withMoves } from './SanText';
import { tip, tipOff } from './tip';

const STEPS = 4;
export const COVERAGE_KEY: Record<CoverageId, { name: Key; hint: Key }> = {
  light: { name: 'coverageLight', hint: 'coverageLightHint' },
  normal: { name: 'coverageNormal', hint: 'coverageNormalHint' },
  thorough: { name: 'coverageThorough', hint: 'coverageThoroughHint' },
};
const SPEED_KEY: Record<string, Key> = { blitz: 'speedBlitz', rapid: 'speedRapid', classical: 'speedClassical' };

type Phase = 'steps' | 'running' | 'preview' | 'cancelled' | 'empty' | 'error' | 'duplicate' | 'merged';

/** An opening the user already has that this build is the same as, and what the user chose for it. */
interface Clash {
  twin: StoredOpening;
  kinship: Kinship;
  canMerge: boolean;
  incoming: OpeningTree;
  /** The name a separate opening would get. */
  name: string;
  choice?: ClashChoice;
  resolution?: Resolution;
  about: Twin;
}

/** What a build starts from: an opening of the catalog, or the first moves the user played themselves. */
interface Start {
  title: string;
  fen: string;
  /** SAN moves from the standard start position. */
  moves: string[];
  catalogId: string | null;
  /** Catalog path (for the studies of that opening and for gaps later). */
  path: string[];
}

export function BuildPage({ path: initialPath, color: initialColor, ucis: initialUcis }: { path?: string[]; color?: Color; ucis?: string[] }) {
  const { catalog, repos, settings, setSetting, t, go, bump, engine, makeExplorer, auth, authState } = useApp();
  const closePage = useClosePage();
  const [path, setPath] = useState<string[] | undefined>(initialPath);
  const group: CatalogGroup | undefined = path ? getGroup(catalog, path) : undefined;
  const [color, setColor] = useState<Color>(initialColor ?? (group ? suggestColor(group.opening) : 'white'));
  const [step, setStep] = useState(1);
  const [coverage, setCoverage] = useState<CoverageId>(settings.buildCoverage);
  /** "Play the first moves yourself": the moves played on the board, and the name when the user has changed it. */
  const [ownMode, setOwnMode] = useState(!!initialUcis?.length);
  const [ownUcis, setOwnUcis] = useState<string[]>(initialUcis ?? []);
  const [ownName, setOwnName] = useState<string | undefined>();
  /** Cover the opponent's other replies along the user's own first moves. */
  const [deviations, setDeviations] = useState(true);
  /** Black only: also answer White's other first moves, which are openings of their own. */
  const [otherFirst, setOtherFirst] = useState(false);
  const [speeds, setSpeeds] = useState<string[]>(DEFAULT_SPEEDS);
  const [base, setBase] = useState<Base | undefined>();
  /** A chapter is open beside the list: the step takes the window's width. */
  const [looking, setLooking] = useState(false);
  const [phase, setPhase] = useState<Phase>('steps');
  const [progress, setProgress] = useState({ done: 0, pending: 0 });
  const [waiting, setWaiting] = useState(false);
  const [tree, setTree] = useState<BuiltTree | undefined>();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const signal = useRef({ aborted: false });
  const paramsRef = useRef<BuildParams | undefined>(undefined);
  const builderRef = useRef<RepertoireBuilder | undefined>(undefined);
  /** Counts the runs: the results of a run that was dropped for another opening are not shown. */
  const runNo = useRef(0);
  const [clash, setClash] = useState<Clash | undefined>();
  const [merged, setMerged] = useState<{ result?: MergeResult; name: string; sub?: NewSub; next: number } | undefined>();
  /** Another opening was asked for while this build is under way: the user is asked which to continue. */
  const [ask, setAsk] = useState<{ path?: string[]; ucis?: string[]; color: Color } | undefined>();
  const own = useMemo(() => ownLine(ownUcis), [ownUcis]);
  const ownFound = useMemo(() => recognizeAlong(catalog, own.fens), [catalog, own]);
  const start: Start | undefined = ownMode
    ? own.sans.length > 0
      ? {
          title: (ownName ?? suggestedName(catalog, own)).trim() || ownLineText(own),
          fen: own.fens.at(-1)!,
          moves: own.sans,
          catalogId: ownFound?.id ?? null,
          path: ownFound ? (groupOfOpening(catalog, ownFound)?.path ?? []) : [],
        }
      : undefined
    : group
      ? { title: group.title, fen: group.opening.fen, moves: group.opening.moves, catalogId: group.opening.id, path: group.path }
      : undefined;
  const level = levelOf(settings.playerLevel);
  const signedIn = authState.phase === 'in';

  const [query, setQuery] = useState('');
  const hits = useMemo(() => searchCatalog(catalog, query, 6), [catalog, query]);

  /** A request for an opening or colour while this guide is under way: nothing is lost before the user says so. */
  const requestKey = initialUcis?.length ? JSON.stringify(['own', initialUcis, initialColor ?? null]) : initialPath ? JSON.stringify([initialPath, initialColor ?? null]) : '';
  useEffect(() => {
    if (initialUcis?.length) {
      // the first moves come from the analysis board: the guide opens on them, or asks first when it is under way
      const same = ownMode && ownUcis.join(' ') === initialUcis.join(' ') && (initialColor === undefined || initialColor === color);
      if (same) return;
      if (!start && phase === 'steps' && step === 1) {
        setOwnMode(true);
        setOwnUcis(initialUcis);
        setOwnName(undefined);
        if (initialColor) setColor(initialColor);
      } else setAsk({ ucis: initialUcis, color: initialColor ?? color });
      return;
    }
    if (!initialPath) return; // "Build my repertoire" without an opening: the guide that is under way
    const target = getGroup(catalog, initialPath);
    if (!target) return;
    const targetColor = initialColor ?? suggestColor(target.opening);
    const sameNow = !ownMode && !!group && group.path.join('|') === initialPath.join('|') && (initialColor === undefined || initialColor === color);
    if (sameNow) return;
    if (!group && !start) {
      setPath(initialPath);
      setColor(targetColor);
      return;
    }
    setAsk({ path: initialPath, color: targetColor });
    // only a new request starts this: the guide's own state is the one that counts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  /** Starts again with another opening: the build under way is stopped, the user has been asked. */
  function startOver(target: { path?: string[]; ucis?: string[]; color: Color }) {
    signal.current.aborted = true;
    runNo.current++;
    setAsk(undefined);
    setPath(target.path);
    setOwnMode(!!target.ucis);
    setOwnUcis(target.ucis ?? []);
    setOwnName(undefined);
    setColor(target.color);
    setStep(1);
    setBase(undefined);
    setTree(undefined);
    setName('');
    setBusy(false);
    setWaiting(false);
    setProgress({ done: 0, pending: 0 });
    setQuery('');
    setPhase('steps');
    builderRef.current = undefined;
    paramsRef.current = undefined;
  }

  async function run() {
    if (!start) return;
    const mine = ++runNo.current;
    const live = () => mine === runNo.current;
    signal.current = { aborted: false };
    setPhase('running');
    setProgress({ done: 0, pending: 1 });
    setWaiting(false);
    try {
      const wiki = await loadWikiIndex();
      let baseTree: OpeningTree | undefined;
      if (base?.kind === 'chapter') {
        const game = parseChapters(base.chapter.pgn)[0]?.game;
        baseTree = game ? buildTree(game, color) : undefined;
      } else if (base?.kind === 'opening') {
        baseTree = await repos.openings.getTree(base.row.id, color);
      }
      const explorer = makeExplorer({ signal: signal.current, onWait: (ms) => live() && setWaiting(ms > 0) });
      const builder = new RepertoireBuilder({
        explorer,
        engine,
        wiki: (fen) => lookupWiki(wiki, fen)?.text,
        signal: signal.current,
        onProgress: (p) => live() && setProgress(p),
      });
      const params: BuildParams = {
        color,
        startFen: start.fen,
        prefix: start.moves,
        prefixDeviations: ownMode && deviations,
        otherFirstMoves: otherFirst,
        coverage: COVERAGES.find((c) => c.id === coverage)!.share,
        ratings: level.ratings,
        speeds,
        base: baseTree,
      };
      const built = await builder.build(params);
      if (!live()) return;
      builderRef.current = builder;
      paramsRef.current = params;
      if (built.nodes.length <= start.moves.length + 1) {
        setPhase('empty');
        return;
      }
      setTree(built);
      setName(start.title);
      setPhase('preview');
    } catch (e) {
      if (!live()) return;
      if (e instanceof Cancelled) setPhase('cancelled');
      else if (isAuthRequired(e)) setPhase('steps');
      else setPhase('error');
    }
  }

  async function swap(nodeId: number, cand: Candidate) {
    if (!tree || !builderRef.current || !paramsRef.current) return;
    setBusy(true);
    try {
      setTree(await builderRef.current.switchMove(tree, nodeId, cand, paramsRef.current));
    } catch {
      /* keep the tree as it was */
    } finally {
      setBusy(false);
    }
  }

  /** Before saving: is the user's opening of this colour already the same one? Then the user chooses. */
  async function save() {
    if (!tree || !start) return;
    const incoming = toOpeningTree(tree);
    const title = name.trim() || start.title;
    const found = await findTwin(repos, catalog, factsOf(catalog, tree.color, start.catalogId, incoming.startFen, treePositionKeys(incoming.nodes)));
    if (found) {
      const twin = found.opening;
      const about = await twinOf(repos, catalog, found, incoming, title);
      setClash({ twin, kinship: found.kinship, canMerge: about.canMerge, about, incoming, name: title });
      setPhase('duplicate');
      return;
    }
    await saveSeparate(title);
  }

  /** The choices the repertoire was built with. */
  function buildChoices(): BuildChoices {
    if (!start) throw new Error('nothing is being built');
    return {
      path: start.path,
      coverage: COVERAGES.find((c) => c.id === coverage)!.share,
      ratings: level.ratings,
      speeds,
      base: base?.kind === 'chapter' ? { kind: 'chapter', id: base.chapter.id, name: base.chapter.name } : base?.kind === 'opening' ? { kind: 'opening', id: String(base.row.id), name: base.row.name } : undefined,
    };
  }

  /** Saves the build as an opening of its own; its name is unique among the openings of that colour. */
  async function saveSeparate(title: string) {
    if (!tree || !start) return;
    const unique = uniqueOpeningName(title, await namesIn(repos, tree.color));
    const id = await saveBuilt(repos, tree, { name: unique, catalogOpeningId: start.catalogId, choices: buildChoices() }, Date.now());
    bump();
    closePage();
    go({ name: 'learn', id });
  }

  /** The new lines go into the opening the user already has, into a sub-opening of it, or both. */
  async function mergeNow(c: Clash) {
    const under = c.choice === 'sub';
    const { sub, rest } = under ? { sub: c.incoming, rest: undefined } : divideIncoming(c.incoming, c.about.conflicts, c.resolution?.conflicts ?? {});
    const switched = c.about.conflicts.filter((x) => c.resolution?.conflicts[x.key] === 'switch');
    const result = rest ? await mergeIntoOpening(repos, c.twin.row.id, rest, Date.now(), switched) : undefined;
    if (rest && !result) {
      setPhase('preview');
      return;
    }
    const made = sub
      ? await saveAsSub(
          repos,
          catalog,
          {
            beside: c.twin.row,
            under,
            tree: sub,
            opening: { name: under ? c.name : c.resolution?.subName.trim() || c.about.subName, sourceKind: 'built', catalogOpeningId: start?.catalogId ?? null, buildOpts: JSON.stringify(buildChoices()) },
          },
          Date.now(),
        )
      : undefined;
    bump();
    setMerged({ result, name: c.twin.row.name, sub: made, next: made?.id ?? c.twin.row.id });
    setPhase('merged');
  }

  useEffect(() => () => void (signal.current.aborted = true), []);

  // ------------------------------------------------------------ another opening asked for while this one is under way
  if (ask) {
    const current = start ? `${start.title} (${t(color === 'white' ? 'whiteLc' : 'blackLc')})` : '';
    const nextName = ask.ucis ? ownLineText(ownLine(ask.ucis)) : ask.path ? (getGroup(catalog, ask.path)?.title ?? ask.path.join(' · ')) : '';
    const next = `${nextName} (${t(ask.color === 'white' ? 'whiteLc' : 'blackLc')})`;
    return (
      <Page title={t('buildAskTitle')}>
        <div className="panel narrow" data-testid="build-ask">
          <p className="lead" data-testid="build-ask-text">
            {t('buildAskQuestion', { name: current, next })}
          </p>
          <p className="actions">
            <button className="btn primary huge" onClick={() => setAsk(undefined)} data-testid="build-ask-keep">
              {t('buildAskKeep', { name: current })}
            </button>
            <button className="btn huge" onClick={() => startOver(ask)} data-testid="build-ask-restart">
              {t('buildAskRestart', { next })}
            </button>
          </p>
        </div>
      </Page>
    );
  }

  // ------------------------------------------------------------ the same opening is already here
  if (phase === 'duplicate' && clash && tree) {
    return (
      <Page title={t('dupTitle')}>
        <DuplicateChoice
          items={[{ index: 0, name: clash.twin.row.name, next: clash.name, color: tree.color, canMerge: clash.canMerge, kinship: clash.kinship, conflicts: clash.about.conflicts, subName: clash.about.subName, parentName: clash.about.parentName }]}
          choices={{ 0: clash.choice }}
          resolutions={{ 0: clash.resolution }}
          onChoose={(_, choice) => setClash((c) => c && { ...c, choice })}
          onResolve={(_, resolution) => setClash((c) => c && { ...c, resolution })}
          onConfirm={() => void (clash.choice === 'separate' ? saveSeparate(clash.name) : mergeNow(clash))}
          onCancel={() => setPhase('preview')}
        />
      </Page>
    );
  }

  if (phase === 'merged' && merged) {
    return (
      <Page title={t('mergeReceiptTitle')}>
        <MergeReceipt
          results={merged.result ? [{ name: merged.name, result: merged.result }] : []}
          subs={merged.sub ? [merged.sub] : []}
          onContinue={() => {
            closePage();
            go({ name: 'learn', id: merged.next });
          }}
        />
      </Page>
    );
  }

  // ------------------------------------------------------------ running
  if (phase === 'running') {
    return (
      <Page title={t('buildTitle')}>
        <div className="panel narrow" data-testid="build-running">
          <p className="lead" role="status">
            <span className="spinner" aria-hidden /> <span data-testid="build-progress">{t('buildProgress', { a: progress.done, b: progress.done + progress.pending })}</span>
          </p>
          <ProgressBar value={progress.done / Math.max(1, progress.done + progress.pending)} />
          {waiting && (
            <p className="muted" role="status" data-testid="build-waiting">
              {t('buildWaiting')}
            </p>
          )}
          <button className="btn" onClick={() => void (signal.current.aborted = true)} data-testid="build-cancel">
            {t('cancel')}
          </button>
        </div>
      </Page>
    );
  }

  // ------------------------------------------------------------ outcomes without a result
  if (phase === 'cancelled' || phase === 'empty' || phase === 'error') {
    return (
      <Page title={t('buildTitle')}>
        <div className="panel narrow" data-testid={`build-${phase}`}>
          <p className="lead">{t(phase === 'cancelled' ? 'buildCancelled' : phase === 'empty' ? 'buildEmpty' : 'buildFailed')}</p>
          <button className="btn primary" onClick={() => setPhase('steps')} data-testid="build-again">
            {t('buildBack')}
          </button>
        </div>
      </Page>
    );
  }

  // ------------------------------------------------------------ preview
  if (phase === 'preview' && tree && start) {
    const moves = countUserMoves(tree);
    const pct = Math.round(preparedness(tree) * 100);
    // with the opponent's other replies covered along the user's own first moves, those moves are part of the tree shown
    const startId = paramsRef.current?.prefixDeviations ? 0 : ([...tree.nodes].reverse().find((n) => n.source === 'opening')?.id ?? 0);
    return (
      <Page title={t('previewTitle')} subtitle={start.title}>
        <div className="panel" data-testid="build-preview">
          <p className="lead" data-testid="preview-summary">
            {t('previewSummary', { n: moves, pct })}
          </p>
          <p className="muted">{t('previewHint')}</p>
          <label className="field-row">
            <span>{t('previewName')}</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} data-testid="build-name" />
          </label>
          <NameWarning tree={tree} name={name} onUse={setName} />
          <div className="preview-bar" role="group" aria-label={t('previewBar')} data-testid="build-bar">
            <button className="btn primary huge" onClick={() => void save()} data-testid="build-save" {...tipOff(busy || moves === 0, busy ? t('tipWait') : t('tipNothingToSave'))}>
              {t('previewSave')}
            </button>
            <button className="btn ghost" onClick={() => setPhase('steps')} data-testid="build-back-preview">
              {t('buildBack')}
            </button>
          </div>
          {tree.nodes[startId]!.children.length === 0 ? (
            <p className="muted">{t('previewEmptyTree')}</p>
          ) : (
            <BuildTreeView tree={tree} id={startId} busy={busy} onRemove={(id) => setTree(removeBranch(tree, id))} onSwap={(id, c) => void swap(id, c)} />
          )}
          {busy && (
            <p className="muted" role="status">
              <span className="spinner" aria-hidden /> {t('previewRebuilding')}
            </p>
          )}
        </div>
      </Page>
    );
  }

  // ------------------------------------------------------------ steps
  const levelStep = (
    <>
      <h2>{t('buildStepLevel')}</h2>
      <p className="muted">{t('buildLevelHint')}</p>
      <div className="choice-list" role="radiogroup" aria-label={t('buildStepLevel')}>
        {LEVELS.map((l) => (
          <label key={l.id} className={`choice ${settings.playerLevel === l.id ? 'on' : ''}`}>
            <input type="radio" name="level" checked={settings.playerLevel === l.id} onChange={() => void setSetting('playerLevel', l.id as LevelId)} data-testid={`level-${l.id}`} />
            <span>
              <strong>{t(LEVEL_KEY[l.id])}</strong> <span className="muted">({l.range})</span>
            </span>
          </label>
        ))}
      </div>
      <h3>{t('buildSpeeds')}</h3>
      <div className="choice-row">
        {DEFAULT_SPEEDS.map((s) => (
          <label key={s} className="check">
            <input
              type="checkbox"
              checked={speeds.includes(s)}
              onChange={(e) => setSpeeds((cur) => (e.target.checked ? [...cur, s] : cur.length > 1 ? cur.filter((x) => x !== s) : cur))}
              data-testid={`speed-${s}`}
            />{' '}
            {t(SPEED_KEY[s]!)}
          </label>
        ))}
      </div>
    </>
  );

  const coverageStep = (
    <>
      <h2>{t('buildStepCoverage')}</h2>
      <div className="choice-list" role="radiogroup" aria-label={t('buildStepCoverage')}>
        {COVERAGES.map((c) => (
          <label key={c.id} className={`choice ${coverage === c.id ? 'on' : ''}`}>
            <input type="radio" name="coverage" checked={coverage === c.id} onChange={() => setCoverage(c.id)} data-testid={`coverage-${c.id}`} />
            <span>
              <strong>{t(COVERAGE_KEY[c.id].name)}</strong> <span className="muted">({Math.round(c.share * 100)} %)</span>
              <small className="muted block">{t(COVERAGE_KEY[c.id].hint)}</small>
            </span>
          </label>
        ))}
      </div>
      {ownMode && (
        <label className="check deviations" data-testid="deviations-choice">
          <input type="checkbox" checked={deviations} onChange={(e) => setDeviations(e.target.checked)} data-testid="deviations" /> <strong>{t('buildDeviations')}</strong>
          <small className="muted block">{t('buildDeviationsHint')}</small>
        </label>
      )}
      {ownMode && deviations && color === 'black' && own.sans.length > 0 && (
        <label className="check deviations">
          <input type="checkbox" checked={otherFirst} onChange={(e) => setOtherFirst(e.target.checked)} data-testid="other-first" />{' '}
          <strong>{withMoves(t, 'buildOtherFirst', { move: <Moves text={`1.${own.sans[0]!}`} /> })}</strong>
          <small className="muted block">{t('buildOtherFirstHint')}</small>
        </label>
      )}
    </>
  );

  return (
    <Page title={t('buildTitle')} subtitle={t('buildStep', { a: step, b: STEPS })}>
      <div className={`panel build-step ${(step === 1 && ownMode) || (step === STEPS && looking) ? 'wide' : 'narrow'}`} data-testid="build-guide" data-step={step}>
        <div className="preview-bar step-bar" data-testid="build-actions">
          {step > 1 && (
            <button className="btn" onClick={() => setStep(step - 1)} data-testid="build-prev">
              {t('buildBack')}
            </button>
          )}
          {step < STEPS ? (
            <button className="btn primary" onClick={() => setStep(step + 1)} data-testid="build-next" {...tipOff(step === 1 && !start, t('tipPickOpening'))}>
              {t('buildNext')}
            </button>
          ) : (
            <button className="btn primary huge" onClick={() => void run()} data-testid="build-go" {...tipOff(!signedIn || !start, !start ? t('tipPickOpening') : t('tipSignIn'))}>
              {t('buildGo')}
            </button>
          )}
        </div>
        {step === 1 && ownMode && (
          <>
            <OwnStart ucis={ownUcis} onUcis={setOwnUcis} color={color} onColor={setColor} name={ownName} onName={setOwnName} />
            {!initialUcis?.length && (
              <p>
                <button className="link-button" onClick={() => setOwnMode(false)} data-testid="build-own-off">
                  {t('buildOwnBack')}
                </button>
              </p>
            )}
          </>
        )}
        {step === 1 && !ownMode && (
          <>
            <p className="lead">{t('buildIntro')}</p>
            <h2>{t('buildStepOpening')}</h2>
            {group ? (
              <p data-testid="build-opening">
                <span className="muted">{t('buildChosenOpening')}: </span>
                <strong>{group.title}</strong>{' '}
                {!initialPath && (
                  <button className="link-button" onClick={() => setPath(undefined)} aria-label={t('tipOtherOpening')} {...tip(t('tipOtherOpening'))}>
                    ×
                  </button>
                )}
              </p>
            ) : (
              <div>
                <input type="search" value={query} placeholder={t('buildSearchOpening')} onChange={(e) => setQuery(e.target.value)} data-testid="build-search" />
                <ul className="pick-list">
                  {hits.map((h) => (
                    <li key={h.group.key}>
                      <button
                        className="link-button"
                        onClick={() => {
                          setPath(h.group.path);
                          setColor(suggestColor(h.group.opening));
                        }}
                        data-testid="build-pick"
                      >
                        {h.group.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="own-choice">
              <p className="muted">{t('buildOwnHint')}</p>
              <button className="btn" onClick={() => setOwnMode(true)} data-testid="build-own" {...tip(t('tipBuildOwn'))}>
                {t('buildOwn')}
              </button>
            </div>
            <ColorPicker value={color} onChange={setColor} suggested={group ? suggestColor(group.opening) : undefined} name={group ? pathOf(group.opening)[0] : undefined} />
          </>
        )}
        {step === 2 && levelStep}
        {step === 3 && coverageStep}
        {step === 4 && start && <StartStep start={{ fen: start.fen, moves: start.moves, path: start.path, own: ownMode }} color={color} base={base} onChange={setBase} onPreview={setLooking} />}

        {!signedIn && step === STEPS && (
          <div className="login-card" data-testid="build-login">
            <p>{t('buildNeedLogin')}</p>
            {authState.phase === 'signing-in' ? (
              <p className="muted small">{t('loginWaiting')}</p>
            ) : (
              <button className="btn primary" onClick={() => void auth.login()} data-testid="build-login-btn">
                {t('loginButton')}
              </button>
            )}
          </div>
        )}

      </div>
    </Page>
  );
}

// ---------------------------------------------------------------- preview tree

/** The build preview's tree: the same tree component as the opening page, with the builder's controls after each move. */
export function BuildTreeView({ tree, id, busy, onRemove, onSwap }: { tree: BuiltTree; id: number; busy: boolean; onRemove: (id: number) => void; onSwap: (id: number, c: Candidate) => void }) {
  const { t } = useApp();
  return (
    <MoveTree
      tree={tree}
      id={id}
      label={t('previewTitle')}
      renderRow={(c) => <BuildRow c={c} busy={busy} onRemove={onRemove} onSwap={onSwap} />}
    />
  );
}

function BuildRow({ c, busy, onRemove, onSwap }: { c: BuiltNode; busy: boolean; onRemove: (id: number) => void; onSwap: (id: number, c: Candidate) => void }) {
  const { t } = useApp();
  if (c.source === 'opening') return null; // the user's own first moves (and the opponent's moves between them) are fixed
  if (c.isUserMove) {
    return (
      <>
        {c.source && SOURCE_KEY[c.source] && <span className="muted small">{t(SOURCE_KEY[c.source]!)}</span>}
        {c.alts && c.alts.length > 0 && (
          <select
            aria-label={t('previewOther')}
            value=""
            disabled={busy}
            onChange={(e) => {
              const cand = c.alts!.find((a) => a.san === e.target.value);
              if (cand) onSwap(c.id, cand);
            }}
            data-testid="tree-swap"
          >
            <option value="">{t('previewOther')}…</option>
            {c.alts.map((a) => (
              <option key={a.san} value={a.san}>
                {a.san}
              </option>
            ))}
          </select>
        )}
      </>
    );
  }
  return (
    <>
      <span className="muted small">{t('previewShare', { pct: Math.max(1, Math.round(c.prob * 100)) })}</span>
      <button className="link-button danger" disabled={busy} onClick={() => onRemove(c.id)} aria-label={t('previewRemoveLabel', { move: c.san })} data-testid="tree-remove" {...tip(t('previewRemoveLabel', { move: c.san }))}>
        <TrashIcon />
      </button>
    </>
  );
}

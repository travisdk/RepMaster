/** "My mistakes": choose games and an opening, have them analysed, and act on what is found. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { childrenOf, familyIds, topLevel } from '../core/family';
import { CHESSCOM_SYNC_KEY } from '../core/chessCom';
import { LICHESS_SYNC_KEY } from '../core/lichessGames';
import { DEFAULT_USER_MOVES, missingPositions } from '../core/mistakes';
import type { Finding, FindingKind, MistakeSource } from '../core/mistakes';
import { BLUNDER_CP } from '../core/gameReview';
import { playUci } from '../core/engine';
import { isAndroidApp } from '../data/platform';
import { analyseMistakes, collectGames, fixMove, repertoireFor, trainPosition } from '../data/mistakes';
import type { MistakeChoice, MistakeScope, Progress, StoredReport } from '../data/mistakes';
import type { Color } from '../core/types';
import type { Key } from '../i18n';
import { Dialog } from './Dialog';
import { useApp } from './app';
import { usePageShown } from './keepAlive';
import { Board } from './Board';
import { Page, ProgressBar } from './components';
import { useAsync } from './hooks';
import { useVisible } from './live';
import { plyMove } from './sameOpeningUi';
import { Moves, withMoves } from './SanText';
import { tipOff } from './tip';

const SOURCES: { id: MistakeSource; label: Key }[] = [
  { id: 'lichess', label: 'mistakesLichess' },
  { id: 'chesscom', label: 'mistakesChessCom' },
  { id: 'played', label: 'mistakesPlayed' },
  { id: 'pgn', label: 'mistakesPgn' },
];
/** Roughly how long one position takes, to tell the user before the start. */
const SECONDS = { desktop: 0.3, phone: 1.2 };
/** From this many positions the phone is told to expect it to take power. */
const HEAVY = 100;
const SHOWN_GAMES = 5;
const NAMES_KEY = 'mistake_names';
const SECTIONS: { kind: FindingKind; title: Key }[] = [
  { kind: 'forgot', title: 'secForgot' },
  { kind: 'weak', title: 'secWeak' },
  { kind: 'gap', title: 'secGap' },
  { kind: 'short', title: 'secShort' },
  { kind: 'other', title: 'secOther' },
];

export function MistakesPage({ openingId }: { openingId?: number }) {
  const { repos, catalog, version } = useApp();
  const base = useAsync(async () => {
    const rows = await repos.openings.list();
    const names = (await repos.settings.getRaw(NAMES_KEY)) as string | undefined;
    const states = await Promise.all([LICHESS_SYNC_KEY, CHESSCOM_SYNC_KEY].map((k) => repos.settings.getRaw(k)));
    const accounts = states.map((s) => (s as { username?: string } | undefined)?.username).filter(Boolean);
    return { rows, names: names ?? accounts.join(', '), stored: await repos.mistakes.report<StoredReport>(0) };
  }, [version]);
  if (!base.data) return null;
  return <Mistakes key={openingId ?? 'all'} openingId={openingId} {...base.data} families={[...catalog.groups.values()].filter((g) => g.path.length === 1).map((g) => g.title).sort()} />;
}

type Rows = Awaited<ReturnType<ReturnType<typeof useApp>['repos']['openings']['list']>>;

function Mistakes({ openingId, rows, names: savedNames, stored, families }: { openingId?: number; rows: Rows; names: string; stored?: StoredReport; families: string[] }) {
  const { repos, t, catalog, engine, bump, version } = useApp();
  const from = rows.find((r) => r.id === openingId);
  const [sources, setSources] = useState<MistakeSource[]>(SOURCES.map((s) => s.id));
  const [color, setColor] = useState<Color>(from?.color ?? stored?.choice.color ?? 'white');
  const [what, setWhat] = useState(from ? `o:${from.id}` : 'all');
  const [months, setMonths] = useState<'3' | '12' | 'all'>('12');
  const [moves, setMoves] = useState(DEFAULT_USER_MOVES);
  const [names, setNames] = useState(savedNames);
  const [result, setResult] = useState(stored);
  const [run, setRun] = useState<{ state: 'idle' } | { state: 'running'; progress?: Progress } | { state: 'paused'; progress?: Progress } | { state: 'stopped' } | { state: 'failed' }>({ state: 'idle' });
  const signal = useRef({ aborted: false });
  const visible = useVisible();
  const shown = usePageShown();
  /** Positions analysed before a pause, so the count goes on from there. */
  const earlier = useRef(0);

  const stop = () => {
    signal.current.aborted = true;
    engine.stop();
  };
  // leaving the page stops the work; the app going to the background only pauses it. What is done is kept.
  useEffect(() => () => void (signal.current.aborted = true), []);
  useEffect(() => {
    if (!visible && run.state === 'running') {
      signal.current.aborted = true;
      engine.stop();
      earlier.current = run.progress?.done ?? earlier.current;
      setRun(shown ? { state: 'paused', progress: run.progress } : { state: 'stopped' });
    } else if (visible && run.state === 'paused') void start(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, shown, run.state, engine]);

  const scope = useMemo<MistakeScope>(() => {
    if (what.startsWith('o:')) return { kind: 'openings', ids: familyIds(rows, Number(what.slice(2))) };
    if (what.startsWith('f:')) return { kind: 'family', path: [what.slice(2)] };
    return { kind: 'all' };
  }, [what, rows]);
  const choice: MistakeChoice = {
    sources,
    scope,
    color,
    months: months === 'all' ? undefined : (Number(months) as 3 | 12),
    maxUserMoves: moves,
    names: names.split(',').map((n) => n.trim()).filter(Boolean),
  };
  const choiceKey = JSON.stringify(choice);
  /** How much work the choice is, before it is started. */
  const size = useAsync(async () => {
    const games = await collectGames(repos, catalog, choice, await repertoireFor(repos, color), Date.now());
    const known = await repos.mistakes.evaluations();
    return { key: choiceKey, games: games!.length, positions: missingPositions(games!, moves, (k) => known.get(k)).size };
  }, [choiceKey, version, run.state === 'stopped']);
  const sized = size.data?.key === choiceKey ? size.data : undefined;
  const phone = isAndroidApp();
  const minutes = sized ? Math.max(1, Math.round((sized.positions * (phone ? SECONDS.phone : SECONDS.desktop)) / 60)) : 0;

  async function start(resumed = false) {
    if (!resumed) earlier.current = 0;
    const base = earlier.current;
    const mine = { aborted: false };
    signal.current = mine;
    setRun({ state: 'running', progress: resumed && run.state === 'paused' ? run.progress : undefined });
    await repos.settings.setRaw(NAMES_KEY, names);
    try {
      const report = await analyseMistakes(repos, catalog, engine, choice, Date.now(), mine, (p) => !mine.aborted && setRun({ state: 'running', progress: { done: base + p.done, total: base + p.total } }));
      if (!report) return;
      setResult({ choice, report });
      setRun({ state: 'idle' });
      bump();
    } catch (e) {
      console.warn('The analysis of the games failed', e);
      if (!mine.aborted) setRun({ state: 'failed' });
    }
  }

  const running = run.state === 'running' || run.state === 'paused';
  const progress = run.state === 'running' || run.state === 'paused' ? run.progress : undefined;
  const openings = topLevel(rows).filter((r) => r.color === color);
  return (
    <Page title={t('mistakesTitle')} subtitle={t('mistakesSub')}>
      <form
        className="panel mistakes-form"
        data-testid="mistakes-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!running && sized && sized.games > 0) void start();
        }}
      >
        <fieldset disabled={running}>
          <legend>{t('mistakesGames')}</legend>
          <div className="row-actions">
            {SOURCES.map((s) => (
              <label key={s.id} className="check">
                <input type="checkbox" checked={sources.includes(s.id)} onChange={() => setSources((v) => (v.includes(s.id) ? v.filter((x) => x !== s.id) : [...v, s.id]))} data-testid={`mistakes-source-${s.id}`} />
                <span>{t(s.label)}</span>
              </label>
            ))}
          </div>
          {sources.includes('pgn') && (
            <label className="field">
              <span>{t('mistakesNames')}</span>
              <input value={names} onChange={(e) => setNames(e.target.value)} data-testid="mistakes-names" />
            </label>
          )}
          <div className="mistakes-options">
            <label className="field">
              <span>{t('mistakesColor')}</span>
              <select
                value={color}
                data-testid="mistakes-color"
                onChange={(e) => {
                  setColor(e.target.value as Color);
                  if (what.startsWith('o:')) setWhat('all');
                }}
              >
                <option value="white">{t('white')}</option>
                <option value="black">{t('black')}</option>
              </select>
            </label>
            <label className="field">
              <span>{t('mistakesOpening')}</span>
              <select value={what} onChange={(e) => setWhat(e.target.value)} data-testid="mistakes-opening">
                <option value="all">{t('mistakesAllOpenings')}</option>
                <optgroup label={t('mistakesMine')}>
                  {openings.flatMap((o) => {
                    const subs = childrenOf(rows, o.id);
                    return [
                      <option key={o.id} value={`o:${o.id}`}>
                        {subs.length ? t('mistakesWithSubs', { name: o.name }) : o.name}
                      </option>,
                      ...subs.map((s) => (
                        <option key={s.id} value={`o:${s.id}`}>
                          {`— ${s.name}`}
                        </option>
                      )),
                    ];
                  })}
                </optgroup>
                <optgroup label={t('mistakesFamilies')}>
                  {families.map((f) => (
                    <option key={f} value={`f:${f}`}>
                      {f}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            <label className="field">
              <span>{t('mistakesPeriod')}</span>
              <select value={months} onChange={(e) => setMonths(e.target.value as typeof months)} data-testid="mistakes-period">
                <option value="3">{t('mistakes3')}</option>
                <option value="12">{t('mistakes12')}</option>
                <option value="all">{t('mistakesAllTime')}</option>
              </select>
            </label>
            <label className="field">
              <span>{t('mistakesMoves')}</span>
              <input type="number" min={1} max={60} value={moves} onChange={(e) => setMoves(Math.max(1, Math.min(60, Number(e.target.value) || DEFAULT_USER_MOVES)))} data-testid="mistakes-moves" />
            </label>
          </div>
        </fieldset>
        <p className="muted" data-testid="mistakes-size" role="status">
          {!sized
            ? t('loading')
            : sized.games === 0
              ? t('mistakesNoGames')
              : sized.positions === 0
                ? t('mistakesSizeReady', { n: sized.games })
                : t('mistakesSize', { n: sized.games, p: sized.positions, m: minutes })}
        </p>
        {phone && sized && sized.positions > HEAVY && (
          <p className="notice" data-testid="mistakes-power">
            {t('mistakesPower')}
          </p>
        )}
        {running ? (
          <div data-testid="mistakes-running">
            <ProgressBar value={progress?.total ? progress.done / progress.total : 0} label={t('mistakesWorking')} />
            <p className="muted" role="status">
              {run.state === 'paused' ? t('workPaused') : t('mistakesWorking')} {progress && t('progressOf', { a: progress.done, b: progress.total })}
            </p>
            <button
              type="button"
              className="btn"
              data-testid="mistakes-stop"
              onClick={() => {
                stop();
                setRun({ state: 'stopped' });
              }}
            >
              {t('stop')}
            </button>
          </div>
        ) : (
          <>
            {run.state === 'stopped' && <p data-testid="mistakes-stopped">{t('mistakesStopped')}</p>}
            {run.state === 'failed' && <p className="notice">{t('mistakesFailed')}</p>}
            <button type="submit" className="btn primary" data-testid="mistakes-start" {...tipOff(!sized || sized.games === 0, t('mistakesNoGames'))}>
              {run.state === 'stopped' ? t('mistakesContinue') : t('mistakesStart')}
            </button>
          </>
        )}
      </form>
      {result && !running && <ReportView key={JSON.stringify(result.choice)} {...result} />}
    </Page>
  );
}

/** "Train this position" (or several): the cards are made sure of, and only they are asked. */
export function useTrainPositions(color: Color) {
  const { repos, catalog, go } = useApp();
  return async (list: readonly Finding[]) => {
    const only: [number, number][] = [];
    for (const f of list) {
      const at = await trainPosition(repos, catalog, f, color, Date.now());
      if (at) only.push(at);
    }
    if (only.length) go({ name: 'drill', ids: [...new Set(only.map((o) => o[0]))], only, practice: true });
  };
}

function ReportView({ report, choice }: StoredReport) {
  const { t } = useApp();
  const train = useTrainPositions(choice.color);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set());
  const forgot = report.findings.filter((f) => f.kind === 'forgot');
  const chosen = forgot.filter((f) => !skipped.has(f.key + f.openingId));

  return (
    <div data-testid="mistakes-report">
      <section className="panel" data-testid="mistakes-summary">
        <h2>{t('mistakesSummary')}</h2>
        <p>{t('mistakesCounts', { n: report.games, p: report.positions })}</p>
        <p data-testid="mistakes-outcomes">{t('mistakesOutcomes', { f: report.followed, l: report.left, g: report.gaps })}</p>
        {report.top.length > 0 && (
          <>
            <h3>{t('mistakesTop')}</h3>
            <ol data-testid="mistakes-top">
              {report.top.map((f) => (
                <li key={f.kind + f.key}>
                  <Moves text={plyMove(f.ucis.length + 1, f.played[0]?.san ?? '')} /> · {t('mistakesTimes', { n: f.count })}
                  {f.openingName ? ` · ${f.openingName}` : ''}
                </li>
              ))}
            </ol>
          </>
        )}
        {report.findings.length === 0 && <p data-testid="mistakes-none">{t('mistakesNone')}</p>}
      </section>
      {SECTIONS.map(({ kind, title }) => {
        const list = report.findings.filter((f) => f.kind === kind);
        if (list.length === 0) return null;
        return (
          <section key={kind} className="mistakes-section" data-testid={`sec-${kind}`}>
            <h2>{t(title)}</h2>
            {kind === 'forgot' && list.length > 1 && (
              <p>
                <button className="btn primary" onClick={() => void train(chosen)} data-testid="train-all" {...tipOff(chosen.length === 0, t('mistakesChooseSome'))}>
                  {t('mistakesTrainAll', { n: chosen.length })}
                </button>
              </p>
            )}
            <ul className="finding-list">
              {list.map((f) => (
                <FindingCard
                  key={f.key + (f.opponent?.uci ?? '') + f.openingId}
                  f={f}
                  color={choice.color}
                  onTrain={() => void train([f])}
                  picked={kind === 'forgot' && list.length > 1 ? !skipped.has(f.key + f.openingId) : undefined}
                  onPick={() =>
                    setSkipped((s) => {
                      const next = new Set(s);
                      if (!next.delete(f.key + f.openingId)) next.add(f.key + f.openingId);
                      return next;
                    })
                  }
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

const arrowOf = (uci: string) => ({ orig: uci.slice(0, 2), dest: uci.slice(2, 4) });

export function FindingCard({ f, color, onTrain, picked, onPick, fix }: {
  f: Finding;
  color: Color;
  onTrain: () => void;
  picked?: boolean;
  onPick?: () => void;
  /** Whether "fix it" is open, when the screen around the card opens it too. */
  fix?: [boolean, (v: boolean) => void];
}) {
  const { t, go } = useApp();
  const own = useState(false);
  const [fixing, setFixing] = fix ?? own;
  const ply = f.ucis.length + 1;
  const move = (san: string, at = ply) => <Moves text={plyMove(at, san)} />;
  const each = f.count ? f.loss / f.count : 0;
  // a gap's position is before the opponent's move: its arrow is that move, and the answers come after it
  const played = f.played[0];
  const shapes = [
    ...(f.opponent ? [{ ...arrowOf(f.opponent.uci), role: 'played' as const }] : played ? [{ ...arrowOf(played.uci), role: 'played' as const }] : []),
    ...(f.expected && f.expected.uci !== played?.uci && f.expected.uci !== f.best?.uci ? [{ ...arrowOf(f.expected.uci), role: 'second' as const }] : []),
    ...(f.best && f.best.uci !== played?.uci ? [{ ...arrowOf(f.best.uci), role: 'main' as const }] : []),
  ];
  return (
    <li className="panel finding" data-testid="finding" data-kind={f.kind}>
      <Board fen={f.fen} orientation={color} mini className="mini" shapes={shapes} />
      <div>
        {picked !== undefined && (
          <label className="check">
            <input type="checkbox" checked={picked} onChange={onPick} data-testid="finding-pick" />
            <span>{t('mistakesInTrainAll')}</span>
          </label>
        )}
        {f.opponent && <p>{withMoves(t, 'findingOpponent', { move: move(f.opponent.san) })}</p>}
        <p data-testid="finding-played">
          {t('findingPlayed')}{' '}
          {f.played.length === 0
            ? t('findingNothing')
            : f.played.map((m, i) => (
                <span key={m.uci}>
                  {i > 0 && ', '}
                  {move(m.san, f.opponent ? ply + 1 : ply)} ({t('mistakesTimes', { n: m.count })})
                </span>
              ))}
          {f.score !== undefined && ` · ${t('findingScore', { n: Math.round(f.score * 100) })}`}
        </p>
        {each >= 30 && <p className="muted">{t(each >= BLUNDER_CP ? 'findingBlunder' : 'findingLoss', { n: (each / 100).toFixed(1) })}</p>}
        {f.best && !f.opponent && f.best.uci !== played?.uci && <p data-testid="finding-best">{withMoves(t, 'findingBest', { move: move(f.best.san) })}</p>}
        {f.openingName && (
          <p data-testid="finding-opening">
            {f.expected ? withMoves(t, 'findingRepertoire', { move: move(f.expected.san), name: f.openingName }) : t('findingIn', { name: f.openingName })}
          </p>
        )}
        <p className="finding-games">
          {f.games.slice(0, SHOWN_GAMES).map((g) => (
            <button key={`${g.kind}${g.id}`} type="button" className="link-button" data-testid="finding-game" onClick={() => go(g.kind === 'played' ? { name: 'game', id: g.id } : { name: 'libraryGame', id: g.id, fen: f.fen })}>
              {g.label}
            </button>
          ))}
          {f.games.length > SHOWN_GAMES && <span className="muted">{t('findingMoreGames', { n: f.games.length - SHOWN_GAMES })}</span>}
        </p>
        <FindingActions f={f} color={color} onTrain={onTrain} fixing={fixing} setFixing={setFixing} />
      </div>
    </li>
  );
}

function FindingActions({ f, color, onTrain, fixing, setFixing }: { f: Finding; color: Color; onTrain: () => void; fixing: boolean; setFixing: (v: boolean) => void }) {
  const { t, go } = useApp();
  return (
    <>
      <p className="row-actions">
        {(f.kind === 'forgot' || f.kind === 'other') && (
          <button className="btn small primary" onClick={onTrain} data-testid="finding-train">
            {t('mistakesTrain')}
          </button>
        )}
        {f.kind === 'weak' && (
          <>
            <button className="btn small" onClick={() => go({ name: 'analysis', fen: f.fen })} data-testid="finding-better">
              {t('mistakesBetter')}
            </button>
            <button className="btn small primary" onClick={() => setFixing(!fixing)} aria-expanded={fixing} data-testid="finding-fix">
              {t('mistakesFix')}
            </button>
          </>
        )}
        {f.kind === 'gap' && (
          <button className="btn small primary" onClick={() => go({ name: 'build', color, ucis: [...f.ucis, f.opponent!.uci] })} data-testid="finding-build">
            {t('mistakesBuild')}
          </button>
        )}
        {f.kind === 'short' && f.openingId !== undefined && f.nodeId !== undefined && (
          <button className="btn small primary" onClick={() => go({ name: 'extend', id: f.openingId!, node: f.nodeId! })} data-testid="finding-extend">
            {t('mistakesExtend')}
          </button>
        )}
        {f.kind === 'other' && (
          <button className="btn small ghost" onClick={() => go({ name: 'build', color, ucis: f.ucis })} data-testid="finding-create">
            {t('mistakesCreate')}
          </button>
        )}
      </p>
      {fixing && f.openingId !== undefined && (
        <Dialog testId="fix-dialog" title={t('mistakesFix')} onClose={() => setFixing(false)} cancel={{ label: t('close') }}>
          <FixMove f={f} color={color} openingId={f.openingId} />
        </Dialog>
      )}
    </>
  );
}

/** Another move is chosen for the position, on a board or from the suggestions; the old one is set aside. */
export function FixMove({ f, color, openingId }: { f: Finding; color: Color; openingId: number }) {
  const { repos, t, bump } = useApp();
  const suggestions = [f.best, ...f.played].filter((m, i, all) => m && m.uci !== f.expected?.uci && all.findIndex((x) => x?.uci === m.uci) === i) as { uci: string; san: string }[];
  const [uci, setUci] = useState(suggestions[0]?.uci);
  const [done, setDone] = useState<string>();
  const [nonce, setNonce] = useState(0);
  const chosen = uci ? playUci(f.fen, uci) : undefined;
  if (done)
    return (
      <p role="status" data-testid="fix-done">
        {withMoves(t, 'fixDone', { move: <Moves text={plyMove(f.ucis.length + 1, done)} /> })}
      </p>
    );
  return (
    <div className="fix-move" data-testid="fix-move">
      <p className="muted">{t('fixHint')}</p>
      <Board
        fen={f.fen}
        orientation={color}
        nonce={nonce}
        captured={false}
        testId="fix-board"
        shapes={uci ? [{ ...arrowOf(uci), role: 'main' }] : []}
        interactive={{
          color,
          onMove: (orig, dest) => {
            const next = [orig + dest, `${orig}${dest}q`].find((u) => playUci(f.fen, u));
            if (next) setUci(playUci(f.fen, next)!.uci);
            setNonce((n) => n + 1);
          },
        }}
      />
      <p className="row-actions">
        {suggestions.map((m) => (
          <button key={m.uci} type="button" className={`btn small ${uci === m.uci ? 'on' : 'ghost'}`} aria-pressed={uci === m.uci} onClick={() => setUci(m.uci)} data-testid="fix-suggestion">
            <Moves text={m.san} />
          </button>
        ))}
      </p>
      <button
        type="button"
        className="btn primary small"
        data-testid="fix-apply"
        {...tipOff(!chosen || uci === f.expected?.uci, t('fixChooseOther'))}
        onClick={() => void fixMove(repos, openingId, f.key, uci!, Date.now()).then((node) => node !== undefined && (setDone(chosen!.san), bump()))}
      >
        {chosen ? t('fixApply', { move: chosen.san }) : t('mistakesFix')}
      </button>
    </div>
  );
}

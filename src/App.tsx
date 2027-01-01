import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useLayoutEffect } from 'react';
import { version as packageVersion } from '../package.json';
import { APP_NAME, OFFLINE_RETRY_MS } from './core/config';
import { displayVersion } from './core/version';
import { storedCuratedList } from './core/authors';
import type { Catalog } from './core/catalog';
import { Indexer } from './core/indexer';
import type { IndexProgress } from './core/indexer';
import type { IndexPhase } from './core/priority';
import { LichessApi } from './core/lichess';
import { ExplorerClient } from './core/explorer';
import type { AnalyseOptions, Analysis, Engine } from './core/engine';
import { sharedEngine } from './data/stockfishWorker';
import { createAuth } from './data/authEnv';
import { createHttp } from './data/http';
import { resumableHttp } from './core/resume';
import { useAppLife, useAway } from './ui/appLife';
import { Repos } from './data/repositories';
import type { Settings } from './data/repositories';
import { bundledCurated } from './data/curatedBundled';
import { makeT } from './i18n';
import { useChessComSync } from './ui/chessComSync';
import { GameSyncPrompt, useGameSync } from './ui/gameSync';
import { TopNav } from './ui/TopNav';
import { useLanSync } from './ui/lanSync';
import type { TestLan } from './data/lanSync';
import { ECO_BACKFILL_KEY, backfillEco } from './core/libraryImport';
import { FullscreenButton } from './ui/FullscreenButton';
import { LogoMark } from './ui/LogoMark';
import { Screen } from './ui/pages';
import { PageSlot } from './ui/keepAlive';
import { pageKey, resumeRoute, showPage } from './core/pageHistory';
import type { KeptPage } from './core/pageHistory';
import { AppContext } from './ui/app';
import type { AppCtx } from './ui/app';
import type { Route } from './ui/routes';
import { setSoundEnabled } from './ui/sound';
import { applyAppearance } from './ui/appearance';
import { tip } from './ui/tip';
import { Tooltips } from './ui/Tooltips';
import { handleBack } from './ui/androidBack';

/** Test-only knobs; set by Playwright before the app loads, absent in normal use. */
interface TestConfig {
  startDelayMs?: number;
  indexerDelayMs?: number;
  rateLimitWaitMs?: number;
  explorerDelayMs?: number;
  /** Pretend the browser sign-in succeeded (no real Lichess in tests). */
  fakeLogin?: boolean;
  /** Sync between devices with the other one played by the test (see data/lanSync.ts). */
  lan?: TestLan;
  /** Replace the chess engine with a scripted one (deterministic end-to-end tests). */
  engineMock?: (fen: string, opts?: AnalyseOptions) => Analysis;
}
const testConfig = (): TestConfig | undefined => (window as unknown as { __REPMASTER_TEST__?: TestConfig }).__REPMASTER_TEST__;

export function App({ repos, catalog, initial, restored = false }: { repos: Repos; catalog: Catalog; initial: Settings; restored?: boolean }) {
  /** The receipt of a restore, until it is closed. */
  const [restoreReceipt, setRestoreReceipt] = useState(restored);
  const [settings, setSettings] = useState(initial);
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  const [version, setVersion] = useState(0);
  const [indexing, setIndexing] = useState<IndexProgress | null>(null);
  const [reindexKey, setReindexKey] = useState(0);
  const [indexPhase, setIndexPhase] = useState<IndexPhase>('waiting');
  const focusRef = useRef<string[] | undefined>(undefined);
  const setIndexFocus = useCallback((path: string[] | undefined) => void (focusRef.current = path), []);
  const life = useAppLife();
  const away = useAway(life);
  const http = useMemo(() => resumableHttp(createHttp(), life), [life]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const auth = useMemo(() => createAuth(repos, http, () => settingsRef.current.language, !!testConfig()?.fakeLogin), [repos, http]);
  const authState = useSyncExternalStore(auth.subscribe, () => auth.state);
  useEffect(() => void auth.init(), [auth]);
  // an import the app was closed in is removed completely, so no half collection is ever searched
  useEffect(() => void repos.library.dropUnfinished().catch(() => undefined), [repos]);
  // collections imported before ECO codes existed get theirs from their moves, once, in the background
  useEffect(() => {
    const stop = { aborted: false };
    void (async () => {
      if (await repos.settings.getRaw(ECO_BACKFILL_KEY)) return;
      await backfillEco(repos.library, catalog, { signal: stop });
      if (!stop.aborted) await repos.settings.setRaw(ECO_BACKFILL_KEY, true);
    })().catch(() => undefined);
    return () => {
      stop.aborted = true;
    };
  }, [repos, catalog]);
  const api = useMemo(() => new LichessApi(http, { token: () => auth.token, onUnauthorized: () => void auth.handleUnauthorized() }), [http, auth]);

  const engine = useMemo<Engine>(() => {
    const mock = testConfig()?.engineMock;
    if (mock) {
      return {
        analyse: async (fen, opts) => {
          const a = mock(fen, opts);
          opts?.onInfo?.(a.lines);
          return a;
        },
        stop: () => undefined,
        dispose: () => undefined,
      };
    }
    // started the first time something needs it, so the app opens as fast as before
    return { analyse: (fen, opts) => sharedEngine().analyse(fen, opts), stop: () => sharedEngine().stop(), dispose: () => undefined };
  }, []);
  const makeExplorer = useCallback<AppCtx['makeExplorer']>(
    (opts) => new ExplorerClient(api, repos.explorerCache, { signal: opts?.signal, onWait: opts?.onWait, cacheOnly: opts?.cacheOnly, ...(testConfig()?.explorerDelayMs !== undefined ? { delayMs: testConfig()!.explorerDelayMs, rateLimitWaitMs: testConfig()!.rateLimitWaitMs } : {}) }),
    [api, repos],
  );

  const route = stack.at(-1)!;
  // every page visited stays as it was left, for as long as the app is open
  const [pages, setPages] = useState<KeptPage<Route>[]>(() => showPage<Route>([], { name: 'home' }));
  const currentKey = pageKey(route);
  if (pages.reduce((a, b) => (b.seen > a.seen ? b : a)).key !== currentKey) setPages(showPage(pages, route));
  const scrolls = useRef(new Map<string, number>());
  const shownRef = useRef({ pages, key: currentKey });
  shownRef.current = { pages, key: currentKey };
  const leave = () => void scrolls.current.set(shownRef.current.key, window.scrollY);
  const go = useCallback((r: Route) => {
    leave();
    const next = resumeRoute(shownRef.current.pages, r);
    setStack((s) => (next.name === 'home' ? [next] : [...s, next]));
  }, []);
  const back = useCallback(() => {
    leave();
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  }, []);
  // Android's back button and gesture (see androidBack.ts)
  useEffect(() => {
    window.__repmasterBack = () => handleBack(stack.length > 1, back);
    return () => void delete window.__repmasterBack;
  }, [stack.length, back]);
  const setPageDone = useCallback((key: string, done: boolean) => {
    if (done) scrolls.current.delete(key);
    setPages((all) => all.map((p) => (p.key === key ? { ...p, done } : p)));
  }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const reindex = useCallback(() => setReindexKey((k) => k + 1), []);

  const setSetting = useCallback(
    async <K extends keyof Settings>(key: K, value: Settings[K]) => {
      setSettings((s) => ({ ...s, [key]: value }));
      await repos.settings.set(key, value);
    },
    [repos],
  );

  const t = useMemo(() => makeT(settings.language), [settings.language]);
  useEffect(() => {
    // test-only: open a screen directly (e.g. a long game) without playing it out by hand
    if (testConfig()) (window as unknown as { __repmaster?: unknown }).__repmaster = { repos, bump, go };
  }, [repos, bump, go]);
  setSoundEnabled(settings.sound);
  const { theme, accent, boardColors } = settings;
  useLayoutEffect(() => applyAppearance({ theme, accent, boardColors }), [theme, accent, boardColors]);

  useEffect(() => {
    document.documentElement.lang = settings.language;
    document.title = APP_NAME;
  }, [settings.language]);

  // Background indexing: never blocks, resumes where it left off, stops when the app closes.
  useEffect(() => {
    const signal = { aborted: false };
    let bumpTimer: ReturnType<typeof setTimeout> | undefined;
    // without a connection the work starts again by itself: after a while, or when the app comes to the front.
    // (The web view of the Android app cannot tell whether there is a network, so it is found out by trying.)
    let stopWaiting = () => {};
    const tryAgainLater = () => {
      const again = () => setReindexKey((k) => k + 1);
      const off = life.on((e) => e === 'resume' && again());
      const later = setTimeout(again, OFFLINE_RETRY_MS);
      stopWaiting = () => {
        clearTimeout(later);
        off();
      };
    };
    // New studies show up on the page as they are found, but at most a few times a second
    const bumpSoon = () => {
      if (bumpTimer || signal.aborted) return;
      bumpTimer = setTimeout(() => {
        bumpTimer = undefined;
        if (!signal.aborted) setVersion((v) => v + 1);
      }, 800);
    };
    const before = life.interruptions;
    setIndexPhase('waiting');
    const timer = setTimeout(async () => {
      setIndexPhase('running');
      try {
        // no network here: the list the user has (fetched on request, or the bundled one) is only synced into the database
        const list = await storedCuratedList(repos.settings, bundledCurated);
        await repos.authors.syncCurated(list.authors, Date.now());
        const names = await repos.authors.enabledUsernames(settingsRef.current.indexCurated);
        if (signal.aborted || names.length === 0) return;
        const indexer = new Indexer(api, repos.studies, catalog, {
          signal,
          onProgress: (p) => !signal.aborted && setIndexing(p),
          onStudyDone: bumpSoon,
          focus: () => focusRef.current,
          delayMs: testConfig()?.indexerDelayMs,
          rateLimitWaitMs: testConfig()?.rateLimitWaitMs,
        });
        if ((await indexer.runAll(names)) === 'offline' && !signal.aborted) {
          // cut off by the app being away: go on as soon as it is back; the studies done are not done again
          if (life.interruptions !== before) void life.back(signal).then(() => !signal.aborted && setReindexKey((k) => k + 1));
          else tryAgainLater();
        }
      } catch {
        /* offline: try again next start */
      } finally {
        if (!signal.aborted) {
          setIndexing(null);
          setIndexPhase('settled');
          setVersion((v) => v + 1);
        }
      }
    }, testConfig()?.startDelayMs ?? (reindexKey === 0 ? 3000 : 200));
    return () => {
      signal.aborted = true;
      clearTimeout(timer);
      clearTimeout(bumpTimer);
      stopWaiting();
    };
  }, [api, catalog, repos, life, reindexKey, settings.indexCurated]);

  const gameSync = useGameSync({
    life,
    repos,
    api,
    catalog,
    username: authState.phase === 'in' ? authState.username : undefined,
    enabled: settings.lichessSync === 'on',
    setEnabled: (value) => void setSetting('lichessSync', value),
    bump,
    startDelayMs: testConfig()?.startDelayMs ?? 4000,
    rateWaitMs: testConfig()?.rateLimitWaitMs,
  });

  const chessCom = useChessComSync({
    life,
    repos,
    http,
    catalog,
    auto: settings.chessComAuto,
    bump,
    startDelayMs: testConfig()?.startDelayMs ?? 4000,
    rateWaitMs: testConfig()?.rateLimitWaitMs,
  });

  // a sync may also have brought new training settings
  const synced = useCallback(() => {
    void repos.settings.load().then(setSettings);
    bump();
  }, [repos, bump]);
  const lan = useLanSync({ repos, life, test: testConfig()?.lan, changed: synced });

  const ctx: AppCtx = { away, life, lan, chessCom, gameSync, repos, catalog, settings, setSetting, t, api, http, engine, makeExplorer, auth, authState, route, go, back, version, bump, indexing, indexPhase, setIndexFocus, reindex };
  return (
    <AppContext.Provider value={ctx}>
      <div className={`app pieces-${settings.pieceSet}`}>
        <header className="topbar">
          <button className="brand" onClick={() => go({ name: 'home' })} aria-label={APP_NAME}>
            <LogoMark size={24} />
            <span className="brand-text">
              <span className="brand-name">{APP_NAME}</span>
              <span className="brand-version" data-testid="brand-version">{displayVersion(packageVersion)}</span>
            </span>
          </button>
          <TopNav onBack={stack.length > 1 ? back : undefined} />
          <FullscreenButton />
          <button
            className={`btn ghost icon-btn ${route.name === 'settings' ? 'active' : ''}`}
            onClick={() => go({ name: 'settings' })}
            aria-label={t('navSettings')}
            {...tip(t('navSettings'))}
            aria-current={route.name === 'settings' ? 'page' : undefined}
            data-testid="nav-settings"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </button>
        </header>
        <Tooltips enabled={settings.tooltips} />
        <GameSyncPrompt />
        {restoreReceipt && (
          <div className="panel restored-notice" role="status" data-testid="restored-notice">
            <span>{t('restoreDone')}</span>
            <button className="btn ghost small" onClick={() => setRestoreReceipt(false)}>
              {t('close')}
            </button>
          </div>
        )}
        {pages.map((p) => (
          // each page sees its own address, also while another one is on screen; the page on screen sees the address it was opened at
          <AppContext.Provider key={p.key} value={{ ...ctx, route: p.key === currentKey ? route : p.route }}>
            <PageSlot shown={p.key === currentKey} scroll={scrolls.current.get(p.key) ?? 0} onDone={(done) => setPageDone(p.key, done)}>
              <Screen route={p.key === currentKey ? route : p.route} />
            </PageSlot>
          </AppContext.Provider>
        ))}
        <footer className="statusbar" aria-live="polite">
          {gameSync.running && (
            <span className="indexing" data-testid="syncing">
              <span className="spinner" aria-hidden /> {gameSync.paused || away ? t('workPaused') : t('syncRunning', { n: gameSync.added })}
            </span>
          )}
          {chessCom.running && (
            <span className="indexing" data-testid="syncing-chesscom">
              <span className="spinner" aria-hidden /> {chessCom.paused || away ? t('workPaused') : chessCom.progress ? t('chessComRunning', { m: chessCom.progress.month, total: chessCom.progress.months, n: chessCom.progress.added }) : t('chessComStarting')}
            </span>
          )}
          {indexing && indexing.total > 0 && (
            <span className="indexing" data-testid="indexing">
              <span className="spinner" aria-hidden /> {away ? t('workPaused') : t('indexing', { a: indexing.done, b: indexing.total, author: indexing.author })}
            </span>
          )}
        </footer>
      </div>
    </AppContext.Provider>
  );
}

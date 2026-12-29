import { useCallback, useEffect, useRef, useState } from 'react';
import { version as packageVersion } from '../../package.json';
import type { Catalog } from '../core/catalog';
import { CHESSCOM_SYNC_KEY, ChessComApi, ChessComError, ChessComNotFound, syncChessComGames } from '../core/chessCom';
import type { ChessComProgress, ChessComSyncState } from '../core/chessCom';
import { APP_NAME } from '../core/config';
import type { HttpClient } from '../core/lichess';
import { SyncCollectionRemoved } from '../core/lichessGames';
import type { Repos } from '../data/repositories';
import { resumably } from '../core/resume';
import type { AppLife } from '../core/resume';
import { Dialog } from './Dialog';
import { useApp } from './app';
import { keepScreenOn } from './keepScreenOn';
import { useAsync } from './hooks';

/** Chess.com asks for a way to reach the maker of a program. */
const USER_AGENT = `${APP_NAME}/${packageVersion} (+https://github.com/travisdk/RepMaster)`;

export type ChessComProblem = 'notFound' | 'rateLimit' | 'failed';

interface Status {
  running: boolean;
  /** Cut off by the app being away; goes on when it is back. */
  paused?: boolean;
  progress?: ChessComProgress;
  problem?: ChessComProblem;
}

export interface ChessComSync extends Status {
  /** Fetch what is new for this username (the first time: everything). */
  fetch(username: string): void;
  stop(): void;
  removeGames(): Promise<void>;
}

interface Deps {
  life: AppLife;
  repos: Repos;
  http: HttpClient;
  catalog: Catalog;
  auto: boolean;
  bump(): void;
  startDelayMs: number;
  rateWaitMs?: number;
}

export function useChessComSync(d: Deps): ChessComSync {
  const [status, setStatus] = useState<Status>({ running: false });
  const deps = useRef(d);
  deps.current = d;
  const signal = useRef({ aborted: false });
  /** Runs follow each other, so two never write at the same time. */
  const queue = useRef(Promise.resolve());
  const busy = useRef(false);
  const [api] = useState(() => new ChessComApi(d.http, { userAgent: USER_AGENT, rateWaitMs: d.rateWaitMs }));

  const stop = useCallback(() => {
    signal.current.aborted = true;
  }, []);

  const fetch = useCallback(
    (username: string, asked = true) => {
      stop();
      const mine = { aborted: false };
      signal.current = mine;
      queue.current = queue.current.then(async () => {
        const { life, repos, catalog } = deps.current;
        if (mine.aborted) return;
        busy.current = true;
        setStatus({ running: true });
        let problem: ChessComProblem | undefined;
        let release = asked ? keepScreenOn() : undefined;
        // the months and games of the runs that were cut off, so the count goes on from there
        const earlier = { months: 0, added: 0 };
        let last: ChessComProgress | undefined;
        try {
          await resumably(
            life,
            mine,
            async () => {
              if (last) Object.assign(earlier, { months: last.month - 1, added: last.added });
              await syncChessComGames({
                api,
                store: repos.library,
                catalog,
                username,
                state: (await repos.settings.getRaw(CHESSCOM_SYNC_KEY)) as ChessComSyncState | undefined,
                saveState: (s) => repos.settings.setRaw(CHESSCOM_SYNC_KEY, s),
                signal: mine,
                onProgress: (p) => {
                  last = { month: earlier.months + p.month, months: earlier.months + p.months, added: earlier.added + p.added };
                  setStatus({ running: true, progress: last });
                },
              });
            },
            (paused) => {
              release?.();
              release = asked && !paused ? keepScreenOn() : undefined;
              setStatus({ running: true, progress: last, paused });
            },
          );
        } catch (e) {
          if (e instanceof SyncCollectionRemoved) await repos.settings.deleteRaw(CHESSCOM_SYNC_KEY);
          else {
            // offline or a problem at Chess.com: what is saved stays, and the next run continues from there
            problem = e instanceof ChessComNotFound ? 'notFound' : e instanceof ChessComError && e.status === 429 ? 'rateLimit' : 'failed';
            console.warn('Sync of Chess.com games failed', e);
          }
        }
        release?.();
        busy.current = false;
        setStatus({ running: false, problem });
        deps.current.bump();
      });
    },
    [api, stop],
  );

  useEffect(() => {
    if (!d.auto) return;
    const timer = setTimeout(async () => {
      const { repos } = deps.current;
      const state = (await repos.settings.getRaw(CHESSCOM_SYNC_KEY)) as ChessComSyncState | undefined;
      if (!state || busy.current) return;
      // a collection removed since last time means the user does not want the games any more
      if (!(await repos.library.imports()).some((i) => i.id === state.importId)) await repos.settings.deleteRaw(CHESSCOM_SYNC_KEY);
      else fetch(state.username, false);
    }, d.startDelayMs);
    return () => clearTimeout(timer);
  }, [d.auto, d.startDelayMs, fetch]);

  const removeGames = useCallback(async () => {
    const { repos, bump } = deps.current;
    stop();
    await queue.current;
    const state = (await repos.settings.getRaw(CHESSCOM_SYNC_KEY)) as ChessComSyncState | undefined;
    if (state) await repos.library.removeImport(state.importId);
    await repos.settings.deleteRaw(CHESSCOM_SYNC_KEY);
    setStatus({ running: false });
    bump();
  }, [stop]);

  return { ...status, fetch, stop, removeGames };
}

/** "Fetching month 3 of 14 … 25 new", or a plain line while the months are being looked up. */
export function useChessComRunning(): string {
  const { t, chessCom, away } = useApp();
  const p = chessCom.progress;
  if (chessCom.paused || away) return t('workPaused');
  return p ? t('chessComRunning', { m: p.month, total: p.months, n: p.added }) : t('chessComStarting');
}

/** The part of Settings for Chess.com. */
export function ChessComSettings() {
  const { t, repos, settings, setSetting, chessCom, version } = useApp();
  const state = useAsync(async () => ((await repos.settings.getRaw(CHESSCOM_SYNC_KEY)) as ChessComSyncState | undefined) ?? null, [version, chessCom.running]);
  const running = useChessComRunning();
  const [typed, setTyped] = useState<string>();
  const [askRemove, setAskRemove] = useState(false);
  const [editing, setEditing] = useState(false);
  const name = (typed ?? state.data?.username ?? '').trim();
  const problem = chessCom.problem && !chessCom.running ? chessCom.problem : undefined;
  return (
    <section className="panel" aria-labelledby="chesscom-h" data-testid="chesscom-section">
      <h2 id="chesscom-h">Chess.com</h2>
      <p className="muted small">{t('chessComHint')}</p>
      {state.data?.username && (
        <p data-testid="chesscom-name">
          {t('chessComUser')}: <strong>{state.data.username}</strong>
        </p>
      )}
      <label className="field-row">
        <span>{t('chessComAuto')}</span>
        <input type="checkbox" checked={settings.chessComAuto} onChange={(e) => void setSetting('chessComAuto', e.target.checked)} data-testid="chesscom-auto" />
      </label>
      <div className="row-actions">
        {chessCom.running ? (
          <>
            <span role="status" data-testid="chesscom-running">
              {running}
            </span>
            <button type="button" className="btn ghost small" onClick={chessCom.stop} data-testid="chesscom-stop">
              {t('cancel')}
            </button>
          </>
        ) : (
          <>
            {state.data?.username && (
              <button type="button" className="btn" onClick={() => chessCom.fetch(state.data!.username)} data-testid="chesscom-sync">
                {t('syncNow')}
              </button>
            )}
            <button type="button" className={`btn ${state.data?.username ? 'ghost' : ''}`} onClick={() => setEditing(true)} data-testid="chesscom-edit">
              {t(state.data?.username ? 'chessComChange' : 'chessComAdd')}
            </button>
          </>
        )}
      </div>
      {editing && (
        <Dialog
          testId="chesscom-dialog"
          title={t('chessComUser')}
          dirty={typed !== undefined && typed !== (state.data?.username ?? '')}
          onClose={() => {
            setEditing(false);
            setTyped(undefined);
          }}
          onSubmit={() => {
            if (!name || chessCom.running) return;
            chessCom.fetch(name);
            setEditing(false);
          }}
          actions={
            <button type="submit" className="btn primary" disabled={!name || chessCom.running} data-testid="chesscom-fetch">
              {t('chessComFetch')}
            </button>
          }
        >
          <p className="muted small">{t('chessComHint')}</p>
          <input type="text" value={typed ?? state.data?.username ?? ''} onChange={(e) => setTyped(e.target.value)} aria-label={t('chessComUser')} autoComplete="off" autoCapitalize="none" spellCheck={false} data-testid="chesscom-user" />
        </Dialog>
      )}
      {problem && (
        <p role="alert" data-testid="chesscom-problem">
          {t(problem === 'notFound' ? 'chessComNotFound' : problem === 'rateLimit' ? 'chessComRateLimit' : 'syncFailed')}
        </p>
      )}
      {state.data?.lastSyncAt && (
        <p className="muted small" data-testid="chesscom-last">
          {t('syncLast', { date: new Date(state.data.lastSyncAt).toLocaleString(settings.language === 'da' ? 'da-DK' : 'en-GB') })}
        </p>
      )}
      {state.data && (
        <button className="btn ghost small danger" onClick={() => setAskRemove(true)} data-testid="chesscom-remove">
          {t('syncRemove')}
        </button>
      )}
      {askRemove && (
        <Dialog
          testId="chesscom-remove-ask"
          title={t('syncRemove')}
          onClose={() => setAskRemove(false)}
          actions={
            <button
              type="button"
              className="btn danger"
              onClick={() =>
                void chessCom.removeGames().then(() => {
                setAskRemove(false);
                setTyped(undefined);
              })
              }
              data-testid="chesscom-remove-yes"
            >
              {t('libraryRemoveYes')}
            </button>
          }
        >
          <p>{t('chessComRemoveAsk')}</p>
        </Dialog>
      )}
    </section>
  );
}

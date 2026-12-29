import { Fragment, useState } from 'react';
import { PROBLEM_TEXT } from './loginText';
import { authorUrl } from '../core/lichess';
import { version as packageVersion } from '../../package.json';
import { displayVersion, isPreRelease } from '../core/version';
import { languages } from '../i18n';
import type { Lang } from '../i18n';
import type { Settings } from '../data/repositories';
import { normalisePasses } from '../core/learnFlow';
import { CURATED_AUTHORS_URL } from '../core/config';
import { CURATED_FETCHED_KEY, CURATED_RAW_KEY, checkCuratedAuthors, storedCuratedList } from '../core/authors';
import { bundledCurated } from '../data/curatedBundled';
import { COVERAGES, LEVELS } from '../core/levels';
import { ACCENTS, BOARD_COLORS, THEMES } from '../core/appearance';
import type { MoveNotation } from '../core/figurines';
import { COVERAGE_KEY } from './BuildGuide';
import { LEVEL_KEY } from './levelText';
import { documentDir, homeDir } from '@tauri-apps/api/path';
import { invoke } from '@tauri-apps/api/core';
import { backupPath, backupSize, writeBackup } from '../data/backup';
import { noteRestore, secretVault } from '../data/vault';
import type { BackupInfo } from '../data/backup';
import { ChessComSettings } from './chessComSync';
import { GameSyncSettings } from './gameSync';
import { SyncSettings } from './SyncSettings';
import { Dialog } from './Dialog';
import { useApp } from './app';
import { ExternalLink, Page } from './components';
import { useAsync, useMedia, useThreeColumns } from './hooks';
import { tip } from './tip';
import { isAndroidApp } from '../data/platform';
import { backupToChosenPlace, pickBackup, removeCopy } from '../data/androidFiles';

/** Shown as "1.0 beta 1", from the version in package.json (see core/version.ts). */
const APP_VERSION = displayVersion(packageVersion);

export function SettingsPage() {
  const { settings, setSetting, t, repos, reindex, version, bump, http } = useApp();
  const [newAuthor, setNewAuthor] = useState('');
  const [authorError, setAuthorError] = useState('');
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState('');
  const three = useThreeColumns();
  const two = useMedia('(min-width: 1040px)');
  const { data } = useAsync(async () => {
    const authors = await repos.authors.list();
    const counts = new Map<string, number>();
    for (const a of authors) counts.set(a.username, await repos.studies.authorStudyCount(a.username));
    const fetchedAt = await repos.settings.getRaw(CURATED_FETCHED_KEY);
    return { authors, counts, progress: await repos.studies.progress(), fetchedAt: typeof fetchedAt === 'number' ? fetchedAt : undefined };
  }, [version]);

  /** Fetch the newest author list, only because the user asked for it. Nothing is changed unless the list is valid. */
  async function checkAuthorList() {
    setChecking(true);
    setCheckMessage('');
    const current = await storedCuratedList(repos.settings, bundledCurated);
    const result = await checkCuratedAuthors(http, CURATED_AUTHORS_URL, current);
    const now = Date.now();
    if (result.kind === 'failed') {
      setCheckMessage(t('authorsCheckFailed'));
    } else {
      await repos.settings.setRaw(CURATED_FETCHED_KEY, now);
      if (result.kind === 'updated') {
        await repos.settings.setRaw(CURATED_RAW_KEY, result.raw);
        await repos.authors.syncCurated(result.list.authors, now);
        reindex(); // the authors that are new in the list are indexed
        setCheckMessage(t('authorsUpdated', { n: result.list.authors.length }));
      } else {
        setCheckMessage(t('authorsSame'));
      }
    }
    setChecking(false);
    bump();
  }

  const curated = data?.authors.filter((a) => a.origin === 'curated') ?? [];
  const mine = data?.authors.filter((a) => a.origin === 'user') ?? [];

  const [following, setFollowing] = useState(false);
  const closeFollow = () => {
    setFollowing(false);
    setNewAuthor('');
    setAuthorError('');
  };

  async function addAuthor() {
    const name = newAuthor.trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,28}$/.test(name)) {
      setAuthorError(t('badUsername'));
      return;
    }
    setAuthorError('');
    await repos.authors.follow(name, Date.now());
    closeFollow();
    bump();
    reindex();
  }

  const appearance = (
    <section className="panel">
      <h2>{t('appearance')}</h2>
      <div className="field-row">
        <span>{t('themeSetting')}</span>
        <div className="segmented" role="radiogroup" aria-label={t('themeSetting')}>
          {THEMES.map((v) => (
            <button key={v} type="button" role="radio" aria-checked={settings.theme === v} className={settings.theme === v ? 'on' : ''} onClick={() => void setSetting('theme', v)} data-testid={`look-${v}`}>
              {t(`look_${v}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="field-row">
        <span>{t('accentSetting')}</span>
        <div className="swatches" role="radiogroup" aria-label={t('accentSetting')}>
          {ACCENTS.map((v) => (
            <button key={v} type="button" role="radio" aria-checked={settings.accent === v} aria-label={t(`color_${v}`)} className={`swatch accent-${v} ${settings.accent === v ? 'on' : ''}`} onClick={() => void setSetting('accent', v)} data-testid={`accent-${v}`} {...tip(t(`color_${v}`))} />
          ))}
        </div>
      </div>
      <div className="field-row">
        <span>{t('boardColorsSetting')}</span>
        <div className="swatches" role="radiogroup" aria-label={t('boardColorsSetting')}>
          {BOARD_COLORS.map((v) => (
            <button key={v} type="button" role="radio" aria-checked={settings.boardColors === v} aria-label={t(`color_${v}`)} className={`swatch board-${v} ${settings.boardColors === v ? 'on' : ''}`} onClick={() => void setSetting('boardColors', v)} data-testid={`board-${v}`} {...tip(t(`color_${v}`))} />
          ))}
        </div>
      </div>
      {!isAndroidApp() && (
        <label className="field-row">
          <span>{t('showTips')}</span>
          <input type="checkbox" checked={settings.tooltips} onChange={(e) => void setSetting('tooltips', e.target.checked)} data-testid="tooltips-setting" />
        </label>
      )}
      <label className="field-row">
        <span>{t('pieceSet')}</span>
        <select value={settings.pieceSet} onChange={(e) => void setSetting('pieceSet', e.target.value as Settings['pieceSet'])}>
          <option value="classic">{t('pieces_classic')}</option>
          <option value="bold">{t('pieces_bold')}</option>
        </select>
      </label>
      <label className="field-row">
        <span>{t('capturedSetting')}</span>
        <input type="checkbox" checked={settings.showCaptured} onChange={(e) => void setSetting('showCaptured', e.target.checked)} data-testid="captured-setting" />
      </label>
      <label className="field-row">
        <span>{t('moveNotation')}</span>
        <select value={settings.moveNotation} onChange={(e) => void setSetting('moveNotation', e.target.value as MoveNotation)} data-testid="move-notation">
          <option value="letters">{t('notation_letters')}</option>
          <option value="symbols">{t('notation_symbols')}</option>
        </select>
      </label>
      <label className="field-row">
        <span>{t('sound')}</span>
        <input type="checkbox" checked={settings.sound} onChange={(e) => void setSetting('sound', e.target.checked)} data-testid="sound-toggle" />
      </label>
      <label className="field-row">
        <span>{t('language')}</span>
        <select value={settings.language} onChange={(e) => void setSetting('language', e.target.value as Lang)} data-testid="language">
          {languages.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
    </section>
  );
  const learning = (
    <section className="panel">
      <h2>{t('learning')}</h2>
      <label className="field-row">
        <span>
          {t('newPerDay')}
          <small className="muted block">{t('newPerDayHint')}</small>
        </span>
        <input
          type="number"
          min={0}
          max={200}
          value={settings.newPerDay}
          onChange={(e) => void setSetting('newPerDay', Math.max(0, Math.min(200, Number(e.target.value) || 0)))}
          data-testid="new-per-day"
        />
      </label>
      <label className="field-row">
        <span>
          {t('tacticsPerDay')}
          <small className="muted block">{t('tacticsPerDayHint')}</small>
        </span>
        <input
          type="number"
          min={0}
          max={50}
          value={settings.tacticsPerDay}
          onChange={(e) => void setSetting('tacticsPerDay', Math.max(0, Math.min(50, Number(e.target.value) || 0)))}
          data-testid="tactics-per-day"
        />
      </label>
      <label className="field-row">
        <span>
          {t('levelSetting')}
          <small className="muted block">{t('levelSettingHint')}</small>
        </span>
        <select value={settings.playerLevel} onChange={(e) => void setSetting('playerLevel', e.target.value as typeof settings.playerLevel)} data-testid="player-level">
          {LEVELS.map((l) => (
            <option key={l.id} value={l.id}>
              {t(LEVEL_KEY[l.id])} ({l.range})
            </option>
          ))}
        </select>
      </label>
      <label className="field-row">
        <span>
          {t('roundsSetting')}
          <small className="muted block">{t('roundsHint')}</small>
        </span>
        <select value={settings.learnPasses} onChange={(e) => void setSetting('learnPasses', normalisePasses(Number(e.target.value)))} data-testid="learn-passes">
          <option value={3}>{t('roundsOption3')}</option>
          <option value={2}>{t('roundsOption2')}</option>
          <option value={1}>{t('roundsOption1')}</option>
        </select>
      </label>
      <label className="field-row">
        <span>
          {t('coverageSetting')}
          <small className="muted block">{t('coverageSettingHint')}</small>
        </span>
        <select value={settings.buildCoverage} onChange={(e) => void setSetting('buildCoverage', e.target.value as typeof settings.buildCoverage)} data-testid="build-coverage">
          {COVERAGES.map((c) => (
            <option key={c.id} value={c.id}>
              {t(COVERAGE_KEY[c.id].name)} ({Math.round(c.share * 100)} %)
            </option>
          ))}
        </select>
      </label>
      <label className="field-row">
        <span>
          {t('evalBarSetting')}
          <small className="muted block">{t('evalBarHint')}</small>
        </span>
        <input type="checkbox" checked={settings.showEvalBar} onChange={(e) => void setSetting('showEvalBar', e.target.checked)} data-testid="eval-bar-setting" />
      </label>
      <label className="field-row">
        <span>
          {t('retention')}: <strong>{Math.round(settings.retention * 100)}%</strong>
          <small className="muted block">{t('retentionHint')}</small>
        </span>
        <input
          type="range"
          min={0.7}
          max={0.97}
          step={0.01}
          value={settings.retention}
          onChange={(e) => void setSetting('retention', Number(e.target.value))}
          data-testid="retention"
        />
      </label>
    </section>
  );
  const authorsSection = (
    <section className="panel" data-testid="authors">
      <h2>{t('authors')}</h2>
      <p className="muted">{t('authorsHint')}</p>
      <label className="field-row">
        <span>{t('indexCurated')}</span>
        <input type="checkbox" checked={settings.indexCurated} onChange={(e) => void setSetting('indexCurated', e.target.checked)} />
      </label>
      {data && data.progress.total > 0 && (
        <p className="muted small">{t('indexedStatus', { a: data.progress.ready, b: data.progress.total })}</p>
      )}
      <div className="curated-update">
        <p className="muted small" data-testid="authors-fetched">
          {data?.fetchedAt === undefined
            ? t('authorsNeverFetched')
            : t('authorsFetchedAt', { date: new Date(data.fetchedAt).toLocaleDateString(settings.language === 'da' ? 'da-DK' : 'en-GB') })}
        </p>
        <button className="btn" onClick={() => void checkAuthorList()} disabled={checking} data-testid="check-authors">
          {checking ? t('checkingAuthors') : t('checkAuthors')}
        </button>
        {checkMessage && (
          <p className="muted small" role="status" data-testid="check-authors-result">
            {checkMessage}
          </p>
        )}
      </div>

      <h3>{t('followedByYou')}</h3>
      {mine.length === 0 && <p className="muted">{t('noFollowed')}</p>}
      <ul className="author-list">
        {mine.map((a) => (
          <li key={a.username}>
            <span>
              <ExternalLink href={authorUrl(a.username)}>{a.username}</ExternalLink>{' '}
              <span className="muted small">{t('studiesCount', { n: data?.counts.get(a.username) ?? 0 })}</span>
            </span>
            <button
              className="btn ghost"
              onClick={async () => {
                await repos.authors.remove(a.username);
                await repos.studies.removeAuthorStudies(a.username);
                bump();
              }}
            >
              {t('unfollow')}
            </button>
          </li>
        ))}
      </ul>
      <p>
        <button type="button" className="btn" onClick={() => setFollowing(true)} data-testid="follow-open">
          {t('followAuthor')}
        </button>
      </p>
      {following && (
        <Dialog
          testId="follow-dialog"
          title={t('followAuthor')}
          dirty={newAuthor.trim() !== ''}
          onClose={closeFollow}
          onSubmit={() => void addAuthor()}
          actions={
            <button type="submit" className="btn primary" data-testid="follow-add">
              {t('follow')}
            </button>
          }
        >
          <input value={newAuthor} onChange={(e) => setNewAuthor(e.target.value)} placeholder={t('usernamePlaceholder')} aria-label={t('usernamePlaceholder')} autoCapitalize="none" spellCheck={false} data-testid="follow-input" />
          {authorError && <p className="error">{authorError}</p>}
        </Dialog>
      )}

      <h3>{t('suggestedAuthors')}</h3>
      <ul className="author-list suggested">
        {curated.map((a) => (
          <li key={a.username}>
            <label className="check">
              <input
                type="checkbox"
                checked={a.enabled}
                onChange={async (e) => {
                  await repos.authors.setEnabled(a.username, e.target.checked);
                  bump();
                  if (e.target.checked) reindex();
                }}
              />
              <span>
                <ExternalLink href={authorUrl(a.username)}>{a.username}</ExternalLink>{' '}
                <span className="muted small">{t('studiesCount', { n: data?.counts.get(a.username) ?? 0 })}</span>
                {a.reason && <small className="muted block">{a.reason}</small>}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
  const about = (
    <section className="panel about">
      <h2>{t('about')}</h2>
      <p data-testid="about-version">
        <strong>RepMaster {APP_VERSION}</strong>
        {isPreRelease(packageVersion) && <span className="beta-badge">{t('betaBadge')}</span>} · {t('aboutWorkInProgress')}
      </p>
      <p>{t('aboutLicense')}</p>
      <p data-testid="about-author">
        © 2026 Henrik Juhl · GitHub:{' '}
        <ExternalLink href="https://github.com/travisdk">travisdk</ExternalLink>
      </p>
      <p>
        {t('creditOpenings')}{' '}
        <ExternalLink href="https://github.com/lichess-org/chess-openings">lichess-org/chess-openings</ExternalLink> (CC0-1.0).
      </p>
      <p>{t('creditStudies')}</p>
      <p data-testid="credit-wikibooks">
        {t('creditWikibooks')}{' '}
        <ExternalLink href="https://en.wikibooks.org/wiki/Chess_Opening_Theory">en.wikibooks.org/wiki/Chess_Opening_Theory</ExternalLink>
        {' · '}
        <ExternalLink href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</ExternalLink>
      </p>
      <p data-testid="credit-stockfish">
        {t('creditStockfish')} <ExternalLink href="https://stockfishchess.org">stockfishchess.org</ExternalLink>
        {' · '}
        <ExternalLink href="https://github.com/nmrugg/stockfish.js">stockfish.js</ExternalLink>
        {' · '}
        <ExternalLink href="https://www.gnu.org/licenses/gpl-3.0.html">GPL-3.0</ExternalLink>
      </p>
      <p data-testid="credit-puzzles">
        {t('creditPuzzles')} <ExternalLink href="https://database.lichess.org/#puzzles">lichess.org</ExternalLink>
      </p>
    </section>
  );

  // Real columns, not CSS `columns`: WebKit moves the margin and shadow of a column's last section to the top of the next.
  // A section that does not exist on this platform renders nothing, so it takes no room.
  const sync = <SyncSettings key="sync" />;
  const games = [<LichessSection key="lichess" />, <GameSyncSettings key="games" />, <ChessComSettings key="chesscom" />];
  const backup = inTauri() && <BackupSection key="backup" />;
  const top = [<Fragment key="appearance">{appearance}</Fragment>, <Fragment key="learning">{learning}</Fragment>, sync];
  const authorsItem = <Fragment key="authors">{authorsSection}</Fragment>;
  const aboutItem = <Fragment key="about">{about}</Fragment>;
  // shared out so that the columns end at about the same height, with About at the top of its column
  const columns = three
    ? [top, [authorsItem], [aboutItem, ...games, backup]]
    : two
      ? [[...top, ...games], [aboutItem, authorsItem, backup]]
      : [[...top, ...games, authorsItem, backup, aboutItem]];

  return (
    <Page title={t('settingsTitle')}>
      <div className="settings">
        {columns.map((column, i) => (
          <div className="settings-col" key={i}>
            {column}
          </div>
        ))}
      </div>
    </Page>
  );
}

/** True inside the desktop app (not in the browser test build). */
function inTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** The folder the backups are kept in: Documents, or the home folder on a system without one. */
const backupFolder = () => documentDir().catch(() => homeDir());

/**
 * A copy of everything the app has saved, put in the user's Documents folder as one file, and the way back: choose one
 * of those files and RepMaster restarts with its content. What is there now is first saved as a backup of its own.
 */
function BackupSection() {
  const { t, repos, settings } = useApp();
  const android = isAndroidApp();
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'busy' } | { kind: 'done'; path: string } | { kind: 'failed' }>({ kind: 'idle' });
  const [list, setList] = useState<BackupInfo[] | undefined>();
  const [choice, setChoice] = useState<string | undefined>();
  const [restore, setRestore] = useState<'idle' | 'busy' | 'failed'>('idle');
  async function backup() {
    setState({ kind: 'busy' });
    try {
      if (android) {
        setState((await backupToChosenPlace(repos.db, await backupFolder(), secretVault(repos))) ? { kind: 'done', path: '' } : { kind: 'idle' });
        return;
      }
      const path = backupPath(await backupFolder(), new Date());
      await writeBackup(repos.db, path, secretVault(repos));
      setState({ kind: 'done', path });
    } catch (e) {
      console.error('Backup failed', e);
      setState({ kind: 'failed' });
    }
  }
  /** Android: one file chosen in the system's dialog, in place of the list of the Documents folder. */
  async function pick() {
    setRestore('idle');
    try {
      setChoice(await pickBackup(await backupFolder()));
    } catch (e) {
      console.error('Could not read the chosen backup', e);
      setState({ kind: 'failed' });
    }
  }
  async function showList() {
    setList(await invoke<BackupInfo[]>('list_backups'));
    setChoice(undefined);
    setRestore('idle');
  }
  const closeRestore = () => {
    setList(undefined);
    setChoice(undefined);
    setRestore('idle');
  };
  async function restoreNow(name: string) {
    setRestore('busy');
    try {
      // what is here now is kept as a backup first, so a wrong choice can be undone
      // (not on Android, where the app's own folder is closed to the user: the question says to make a backup first)
      if (!android) await writeBackup(repos.db, backupPath(await backupFolder(), new Date(), 'before-restore'), secretVault(repos));
      await invoke('stage_restore', { name });
      // the next start forgets sign-ins and pairings (see data/vault.ts)
      await noteRestore(repos.db, secretVault(repos));
      if (!android) return void (await invoke('restart_app'));
      // an Android app cannot start itself again: the data is closed, replaced, and the page loaded anew
      await repos.db.close?.();
      await invoke('apply_restore');
      await removeCopy(`${await backupFolder()}/${name}`);
      location.reload();
    } catch (e) {
      console.error('Restore failed', e);
      setRestore('failed');
    }
  }
  return (
    <section className="panel" aria-labelledby="backup-h" data-testid="backup-section">
      <h2 id="backup-h">{t('backupTitle')}</h2>
      <p className="muted small">{t(android ? 'backupHintAndroid' : 'backupHint')}</p>
      <div className="row-actions">
        <button className="btn" onClick={() => void backup()} disabled={state.kind === 'busy'} data-testid="backup-now">
          {state.kind === 'busy' ? t('backupBusy') : t('backupNow')}
        </button>
        <button className="btn ghost" onClick={() => void (android ? pick() : showList())} data-testid="restore-open">
          {t('restoreOpen')}
        </button>
      </div>
      {state.kind === 'done' && (
        <p role="status" data-testid="backup-done">
          {android ? t('backupSaved') : t('backupDone', { path: state.path })}
        </p>
      )}
      {state.kind === 'failed' && (
        <p role="alert" data-testid="backup-failed">
          {t('backupFailed')}
        </p>
      )}
      {(list || choice) && (
        <Dialog
          testId={choice ? 'restore-confirm' : 'restore-dialog'}
          title={t('restoreTitle')}
          locked={restore === 'busy'}
          onClose={closeRestore}
          cancel={{ testId: 'restore-cancel' }}
          actions={
            choice && (
              <button type="button" className="btn primary" onClick={() => void restoreNow(choice)} disabled={restore === 'busy'} data-testid="restore-go">
                {restore === 'busy' ? t('restoreBusy') : t('restoreGo')}
              </button>
            )
          }
        >
          {choice ? (
            <p>{android ? t('restoreConfirmAndroid') : t('restoreConfirm', { name: choice })}</p>
          ) : list!.length === 0 ? (
            <p className="muted" data-testid="restore-none">
              {t('restoreNone')}
            </p>
          ) : (
            <ul className="backup-list" data-testid="restore-list">
              {list!.map((b) => (
                <li key={b.name} className="row-between">
                  <span>
                    {new Date(b.modified * 1000).toLocaleString(settings.language)} <span className="muted small">· {backupSize(b.size)} · {b.name}</span>
                  </span>
                  <button type="button" className="btn ghost small" onClick={() => setChoice(b.name)} data-testid="restore-choose">
                    {t('restoreThis')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {restore === 'failed' && (
            <p role="alert" data-testid="restore-failed">
              {t('restoreFailed')}
            </p>
          )}
        </Dialog>
      )}
    </section>
  );
}

function LichessSection() {
  const { t, auth, authState } = useApp();
  const [token, setToken] = useState('');
  const [entering, setEntering] = useState(false);
  const closeToken = () => {
    setEntering(false);
    setToken('');
  };
  const waiting = authState.phase === 'signing-in';
  const signedIn = authState.phase === 'in';
  return (
    <section className="panel" data-testid="lichess-section">
      <h2>{t('lichess')}</h2>
      {signedIn ? (
        <p data-testid="login-status">
          {authState.username ? t('signedInAs', { name: authState.username }) : t('signedIn')}{' '}
          <button className="btn" onClick={() => void auth.logout()} data-testid="logout">
            {t('logout')}
          </button>
        </p>
      ) : (
        <p>
          {waiting ? (
            <>
              <span className="muted" data-testid="login-waiting">
                {t('loginWaiting')}
              </span>{' '}
              <button className="btn ghost" onClick={() => void auth.cancelLogin()}>
                {t('cancel')}
              </button>
            </>
          ) : (
            <button className="btn primary" onClick={() => void auth.login()} data-testid="login">
              {t('loginButton')}
            </button>
          )}
        </p>
      )}
      {authState.problem && (
        <p className="muted small" role="status" data-testid="login-problem">
          {t(PROBLEM_TEXT[authState.problem])}
        </p>
      )}
      <p className="muted small">{t('loginBenefits')}</p>
      <p className="muted small">{t('loginPrivacy')}</p>
      {!authState.secure && (
        <p className="muted small" data-testid="keychain-note">
          {t('keychainMissing')}
        </p>
      )}
      <details className="advanced">
        <summary>{t('advanced')}</summary>
        <p>
          <button type="button" className="btn ghost" onClick={() => setEntering(true)} data-testid="token-open">
            {t('tokenEnter')}
          </button>
        </p>
        {entering && (
          <Dialog
            testId="token-dialog"
            title={t('token')}
            dirty={token.trim() !== ''}
            onClose={closeToken}
            onSubmit={() => token.trim() && void auth.setManualToken(token).then(closeToken)}
            actions={
              <button type="submit" className="btn primary" disabled={!token.trim()} data-testid="token-save">
                {t('save')}
              </button>
            }
          >
            <p className="muted small">{t('tokenHint')}</p>
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="lip_…" aria-label={t('token')} autoComplete="off" spellCheck={false} data-testid="token" />
          </Dialog>
        )}
        <ExternalLink href="https://lichess.org/account/oauth/token">{t('tokenCreate')}</ExternalLink>
      </details>
    </section>
  );
}

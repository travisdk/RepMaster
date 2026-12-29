import { useEffect, useRef, useState, useLayoutEffect } from 'react';
import { pairMoves } from '../core/moveRows';
import { SanText, Move } from './SanText';
import { START_FEN } from '../core/chessutil';
import { MoveList, useBoardHeight } from './MoveList';
import { getGroup, isUnder, pathOf, suggestColor } from '../core/catalog';
import { PROBLEM_TEXT } from './loginText';
import { compactCount, showsShare } from '../core/outcomeBar';
import { OFFLINE_RETRY_MS } from '../core/config';
import { isAuthRequired, isOffline, outcomeShares, studySearchUrl, authorUrl } from '../core/lichess';
import { isStillSearching } from '../core/priority';
import type { ExplorerResult } from '../core/lichess';
import { parseChapters } from '../core/pgn';
import { commitImport, planImport, prepareCandidates } from '../data/importer';
import type { ClashChoice, Resolution, ImportResult, PlannedOpening } from '../data/importer';
import { DuplicateChoice, MergeReceipt } from './sameOpeningUi';
import type { ClashItem } from './sameOpeningUi';
import type { StoredChapter } from '../data/repositories';
import { Dialog } from './Dialog';
import { useApp } from './app';
import { usePageShown } from './keepAlive';
import { ExternalLink, MiniBoard, Page, YouAreIn } from './components';
import { Board } from './Board';
import { useAsync } from './hooks';
import { openExternal } from '../data/http';
import { chapterFit, orderChaptersByColor } from '../core/colors';
import { forceColor } from '../data/importer';
import { hasPuzzles } from '../data/puzzleStore';
import type { Color } from '../core/types';
import { AboutPosition } from './AboutPosition';
import { PositionActions } from './PositionActions';
import { openingUcis } from '../core/catalog';
import { ColorPicker, useColorChoice, useFlip } from './color';
import { ImportNotice } from './ImportNotice';

const CHILD_LIMIT = 24;

export function GroupPage({ path }: { path: string[] }) {
  const { catalog, t, go, setIndexFocus, settings } = useApp();
  const group = getGroup(catalog, path);
  const colRef = useRef<HTMLDivElement>(null);
  const boardH = useBoardHeight(colRef);
  const [showAll, setShowAll] = useState(false);
  // The indexer does this opening's studies first while the page is open.
  const shown = usePageShown();
  useEffect(() => {
    if (!shown) return;
    setIndexFocus(path);
    return () => setIndexFocus(undefined);
  }, [path.join('|'), setIndexFocus, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const [color, setColor] = useColorChoice(path[0]!, group ? suggestColor(group.opening) : 'white');
  const flip = useFlip(color);
  if (!group) return <Page title={t('notFound')}>{null}</Page>;

  const kids = showAll ? group.children : group.children.slice(0, CHILD_LIMIT);

  return (
    <Page
      title={group.title}
      subtitle={
        <nav className="crumbs" aria-label="breadcrumb">
          <button className="link-button" onClick={() => go({ name: 'home' })}>
            {t('home')}
          </button>
          {group.path.slice(0, -1).map((_, i) => (
            <span key={i}>
              {' › '}
              <button className="link-button" onClick={() => go({ name: 'group', path: group.path.slice(0, i + 1) })}>
                {group.path[i]}
              </button>
            </span>
          ))}
        </nav>
      }
    >
      <div className="two-col">
        <div className="col-board" ref={colRef}>
          <div className="board-bar">{flip.button}</div>
          <Board fen={group.opening.fen} orientation={flip.orientation} animate={false} testId="group-board" />
          <PositionActions fen={group.opening.fen} startFen={START_FEN} ucis={openingUcis(group.opening)} />
          <YouAreIn opening={group.opening} />
          <MoveList
            testId="group-moves"
            label={t('moves')}
            height={boardH}
            rows={pairMoves(
              // the line as written in the catalogue: "1. e4 e5 2. Nf3", numbers and results left out
              group.opening.pgn.split(/\s+/).filter((w) => w && !/^\d+\.+$/.test(w) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(w)).map((san, i) => (
                <span key={i} className="san">
                  <SanText san={san} notation={settings.moveNotation} />
                </span>
              )),
              START_FEN, // catalogue lines are written from the usual start position
            )}
          />
        </div>
        <div className="col-side">
          <ColorPicker value={color} onChange={setColor} suggested={group ? suggestColor(group.opening) : undefined} name={path[0]} />
          {hasPuzzles(group.path[0]!) && (
            <p className="actions tight">
              <button className="btn" onClick={() => go({ name: 'tactics', path: group.path, color })} data-testid="tactics-btn">
                {t('tactics')}
              </button>
            </p>
          )}
          <p className="actions tight">
            <button className="btn" onClick={() => go({ name: 'build', path: group.path, color })} data-testid="build-btn">
              {t('buildRepertoire')}
            </button>
          </p>
          <AboutPosition fen={group.opening.fen} />
          <ChaptersSection path={group.path} title={group.title} color={color} />
          <ExplorerSection fen={group.opening.fen} />
        </div>
      </div>

      {group.children.length > 0 && (
        <section aria-labelledby="variants-h">
          <h2 id="variants-h">{t('variants')}</h2>
          <div className="card-grid variants" data-testid="variants">
            {kids.map((k) => (
              <button key={k.key} className="card family-card" onClick={() => go({ name: 'group', path: k.path })}>
                <MiniBoard fen={k.opening.fen} orientation={color} />
                <div className="card-body">
                  <div className="card-title">{k.path.at(-1)}</div>
                  <div className="card-sub">{k.opening.eco}</div>
                </div>
              </button>
            ))}
          </div>
          {!showAll && group.children.length > CHILD_LIMIT && (
            <button className="btn ghost" onClick={() => setShowAll(true)}>
              {t('showAll', { n: group.children.length })}
            </button>
          )}
        </section>
      )}
    </Page>
  );
}

function ChaptersSection({ path, title, color }: { path: string[]; title: string; color: Color }) {
  const { away, catalog, repos, t, go, version, bump, indexing, indexPhase } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  /** After a study is added: how many positions have several moves for the user (the notice is shown first). */
  const [notice, setNotice] = useState<{ next: number; count: number } | undefined>();
  /** The study is the same opening as one the user has: the user chooses before anything is saved. */
  const [clash, setClash] = useState<{ planned: PlannedOpening[]; choices: Record<number, ClashChoice | undefined>; resolutions: Record<number, Resolution | undefined> } | undefined>();
  /** Lines were added to an opening the user has: the receipt comes first. */
  const [merged, setMerged] = useState<{ result: ImportResult; next: number } | undefined>();

  const { data: chapters } = useAsync(async () => {
    const ids = catalog.openings.filter((o) => isUnder(pathOf(o), path)).map((o) => o.id);
    return repos.studies.chaptersForOpenings(ids, 40);
  }, [path.join('|'), version]);
  const { data: progress } = useAsync(() => repos.studies.progress(), [version]);
  const searching = isStillSearching(indexPhase, progress);

  async function learn(ch: StoredChapter) {
    setBusy(ch.id);
    try {
      const parsed = parseChapters(ch.pgn);
      const cands = forceColor(prepareCandidates(catalog, parsed), color);
      const planned = await planImport(repos, catalog, cands, { kind: 'chapter', studyId: ch.studyId, studyTitle: ch.studyTitle, author: ch.author });
      if (planned.some((p) => p.twin)) {
        setClash({ planned, choices: {}, resolutions: {} });
        return;
      }
      await saveImport(planned, []);
    } finally {
      setBusy(null);
    }
  }

  async function saveImport(planned: PlannedOpening[], choices: (ClashChoice | undefined)[], resolutions: (Resolution | undefined)[] = []) {
    const result = await commitImport(repos, planned, choices, Date.now(), { catalog, resolutions });
    bump();
    const next = result.ids[0];
    if (next === undefined) return;
    if (result.merged.length + result.subs.length > 0) setMerged({ result, next });
    else if (result.alternatives > 0) setNotice({ next, count: result.alternatives });
    else go({ name: 'learn', id: next });
  }

  return (
    <section aria-labelledby="studies-h">
      <h2 id="studies-h">{t('studies')}</h2>
      {clash && (
        <Dialog testId="clash-dialog" wide title={t('dupTitle')} cancel={false} onClose={() => setClash(undefined)}>
        <DuplicateChoice
          items={clash.planned.flatMap<ClashItem>((p, index) => (p.twin ? [{ index, name: p.twin.row.name, next: p.name, color: p.color, canMerge: p.twin.canMerge, kinship: p.twin.kinship, conflicts: p.twin.conflicts, subName: p.twin.subName, parentName: p.twin.parentName }] : []))}
          choices={clash.choices}
          resolutions={clash.resolutions}
          onChoose={(index, choice) => setClash((c) => c && { ...c, choices: { ...c.choices, [index]: choice } })}
          onResolve={(index, resolution) => setClash((c) => c && { ...c, resolutions: { ...c.resolutions, [index]: resolution } })}
          onConfirm={() => {
            const c = clash;
            setClash(undefined);
            void saveImport(
              c.planned,
              c.planned.map((_, i) => c.choices[i]),
              c.planned.map((_, i) => c.resolutions[i]),
            );
          }}
          onCancel={() => setClash(undefined)}
        />
        </Dialog>
      )}
      {merged && (
        <Dialog testId="merged-dialog" title={t('mergeReceiptTitle')} cancel={false} onClose={() => setMerged(undefined)}>
        <MergeReceipt
          results={merged.result.merged.map((m) => ({ name: m.name, result: m.result }))}
          subs={merged.result.subs}
          onContinue={() => {
            const m = merged;
            setMerged(undefined);
            if (m.result.alternatives > 0) setNotice({ next: m.next, count: m.result.alternatives });
            else go({ name: 'learn', id: m.next });
          }}
        />
        </Dialog>
      )}
      {notice && (
        <Dialog testId="notice-dialog" title={t('studies')} cancel={false} onClose={() => setNotice(undefined)}>
          <ImportNotice count={notice.count} onContinue={() => go({ name: 'learn', id: notice.next })} onCleanUp={() => go({ name: 'cleanup', id: notice.next })} />
        </Dialog>
      )}
      {searching && (
        <p className="muted small searching" role="status" data-testid="group-indexing">
          <span className="spinner" aria-hidden />{' '}
          {away
            ? t('workPaused')
            : indexing && indexing.total > 0 && indexing.author
            ? t('indexing', { a: indexing.done, b: indexing.total, author: indexing.author })
            : t('stillIndexing')}
        </p>
      )}
      {chapters === undefined ? null : chapters.length === 0 ? (
        !searching && (
          <p className="muted" data-testid="no-studies">
            {t('noStudiesFound')}
          </p>
        )
      ) : (
        <ul className="chapter-list" data-testid="chapters">
          {orderChaptersByColor(chapters, color).map((ch) => (
            <li key={ch.id} className={`chapter ${chapterFit(ch.orientation, color)}`} data-fit={chapterFit(ch.orientation, color)} data-testid="chapter">
              <div className="chapter-info">
                <div className="chapter-title">{ch.name}</div>
                {ch.orientation && chapterFit(ch.orientation, color) === 'match' && (
                  <span className="pill mine">{t('fitsColor', { color: t(color === 'white' ? 'whiteLc' : 'blackLc') })}</span>
                )}
                {ch.orientation && chapterFit(ch.orientation, color) === 'other' && (
                  <div className="muted small" data-testid="other-colour-note">
                    {t('otherColorNote', { color: t(ch.orientation === 'white' ? 'whiteLc' : 'blackLc'), mine: t(color === 'white' ? 'whiteLc' : 'blackLc') })}
                  </div>
                )}
                <div className="muted small">
                  {ch.studyTitle} · <ExternalLink href={authorUrl(ch.author)}>{ch.author}</ExternalLink> ·{' '}
                  <ExternalLink href={ch.sourceUrl}>{t('viewOnLichess')}</ExternalLink>
                </div>
              </div>
              <button className="btn primary" disabled={busy === ch.id} onClick={() => void learn(ch)} data-testid="learn-this">
                {t('learnThis')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="actions">
        <button
          className={`btn ${chapters && chapters.length === 0 && !searching ? 'primary' : 'ghost'}`}
          onClick={() => void openExternal(studySearchUrl(title))}
          data-testid="find-more"
        >
          {t('findMore')}
        </button>
        <button className="btn ghost" onClick={() => go({ name: 'add', kind: 'repertoire' })} data-testid="paste-link">
          {t('pasteStudyLink')}
        </button>
      </p>
    </section>
  );
}

export function ExplorerSection({ fen }: { fen: string }) {
  const { api, t, auth, authState } = useApp();
  // counts up while there is no connection, so that the moves are looked up again by themselves
  const [attempt, setAttempt] = useState(0);
  const { data } = useAsync<{ result?: ExplorerResult; needsLogin?: boolean; offline?: boolean }>(async () => {
    if (!authState.ready) return { result: undefined };
    try {
      return { result: await api.explorer(fen, 6) };
    } catch (e) {
      return { needsLogin: isAuthRequired(e), offline: isOffline(e) };
    }
  }, [fen, authState.ready, authState.rev, attempt]);
  useEffect(() => {
    if (!data?.offline) return;
    const later = setTimeout(() => setAttempt((n) => n + 1), OFFLINE_RETRY_MS);
    return () => clearTimeout(later);
  }, [data]);

  if (!data) return null;
  if (data.offline) {
    return (
      <section data-testid="explorer-offline">
        <h2>{t('whatIsPlayed')}</h2>
        <p className="muted">{t('explorerOffline')}</p>
      </section>
    );
  }
  if (!data.result || data.result.moves.length === 0) {
    if (!data.needsLogin) return null; // hidden quietly when it can't be loaded
    const waiting = authState.phase === 'signing-in';
    return (
      <section data-testid="explorer-hint">
        <p className="muted">{t('explorerNeedsLogin')}</p>
        <p>
          {waiting ? (
            <>
              <span className="muted small">{t('loginWaiting')}</span>{' '}
              <button className="btn ghost" onClick={() => void auth.cancelLogin()}>
                {t('cancel')}
              </button>
            </>
          ) : (
            <button className="btn primary" onClick={() => void auth.login()} data-testid="explorer-login">
              {t('loginButton')}
            </button>
          )}
        </p>
        {authState.problem && authState.problem !== 'invalidToken' && (
          <p className="muted small" role="status">
            {t(PROBLEM_TEXT[authState.problem])}
          </p>
        )}
      </section>
    );
  }
  const { result } = data;
  return (
    <section aria-labelledby="explorer-h" data-testid="explorer">
      <h2 id="explorer-h">{t('whatIsPlayed')}</h2>
      <table className="explorer">
        <tbody>
          {result.moves.map((m) => (
            <MoveRow key={m.uci} move={m} positionTotal={result.total} />
          ))}
        </tbody>
      </table>
      <p className="muted small">{t('explorerSource')}</p>
    </section>
  );
}

/**
 * One move: how often it is played (and in how many games), and how those games ended. The sentence with all of it is the
 * row's tooltip and what a screen reader hears.
 */
function MoveRow({ move, positionTotal }: { move: ExplorerResult['moves'][number]; positionTotal: number }) {
  const { t, settings } = useApp();
  const played = Math.round((move.total / Math.max(1, positionTotal)) * 100);
  const [w, d, b] = outcomeShares(move);
  const sentence = t('outcomeSentence', { move: move.san, p: played, w, d, b });
  return (
    <tr title={`${sentence} ${t('outcomeGames', { n: move.total.toLocaleString(settings.language) })}`}>
      <th scope="row">
        <Move san={move.san} />
      </th>
      <td className="share">
        {played}%<small className="games">{compactCount(move.total, settings.language)}</small>
      </td>
      <td className="bar-cell">
        <OutcomeBar shares={[w, d, b]} />
        <span className="sr-only">{sentence}</span>
      </td>
    </tr>
  );
}

/**
 * White wins / draws / black wins as one bar. Every bar has the full width of the row; a number stands in its segment only
 * when the segment is wide enough for it.
 */
function OutcomeBar({ shares }: { shares: [number, number, number] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="outcome-bar" aria-hidden="true" data-testid="outcome-bar">
      {(['w', 'd', 'b'] as const).map((side, i) => (
        <span key={side} className={`seg ${side}`} style={{ width: `${shares[i]}%` }}>
          {showsShare(shares[i]!, width) ? `${shares[i]}%` : ''}
        </span>
      ))}
    </div>
  );
}

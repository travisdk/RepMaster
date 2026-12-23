import { useEffect, useMemo, useRef, useState } from 'react';
import { byStudy, fittingChapters, startQuery } from '../core/startChapters';
import type { FittingChapter, StartPoint } from '../core/startChapters';
import { studyUrl } from '../core/lichess';
import { fensAlong, pathTo } from '../core/tree';
import type { Color } from '../core/types';
import type { StoredChapter, UserOpeningRow } from '../data/repositories';
import { useApp } from './app';
import { Board } from './Board';
import { ExternalLink } from './components';
import { LinkedText } from './FoldText';
import { useAsync } from './hooks';
import { NotationTree, TreeFoldButtons } from './MoveTree';
import { Moves } from './SanText';

/** What the build starts from besides the games: a study chapter, or an opening the user already has. */
export type Base = { kind: 'chapter'; chapter: StoredChapter } | { kind: 'opening'; row: UserOpeningRow };

type Fit = FittingChapter<StoredChapter>;

/** A study with more chapters than this shows the first ones only, until asked for all. */
const CHAPTERS_SHOWN = 3;
const STUDIES_SHOWN = 10;

/** Step 4 of the build guide: the starting point. */
export function StartStep({ start, color, base, onChange, onPreview }: { start: StartPoint; color: Color; base?: Base; onChange: (b: Base | undefined) => void; onPreview: (open: boolean) => void }) {
  const { catalog, repos, t, version } = useApp();
  const { data } = useAsync(async () => {
    const query = startQuery(catalog, start);
    const found = await repos.studies.chaptersForOpenings(query.candidateIds, 100_000);
    const studies = byStudy(fittingChapters(found, color, query));
    const mine = (await repos.openings.list()).filter((r) => r.color === color && r.sourceKind !== 'built');
    return { studies, mine };
  }, [start.fen, start.path.join('|'), color, version]);
  const [all, setAll] = useState<ReadonlySet<string>>(() => new Set());
  const [studiesShown, setStudiesShown] = useState(STUDIES_SHOWN);
  const [shownId, setShownId] = useState<string | undefined>();
  const shown = data?.studies.flat().find((c) => c.chapter.id === shownId);
  const looking = shown !== undefined;
  useEffect(() => {
    onPreview(looking);
    return () => onPreview(false);
  }, [looking, onPreview]);

  const none = !base;
  const chosen = (id: string) => base?.kind === 'chapter' && base.chapter.id === id;
  return (
    <>
      <h2>{t('buildStepStart')}</h2>
      <p className="muted">{t('buildStartHint')}</p>
      <div className={`start-layout${looking ? ' looking' : ''}`}>
        <div className="choice-list" role="radiogroup" aria-label={t('buildStepStart')}>
          <label className={`choice ${none ? 'on' : ''}`}>
            <input type="radio" name="start" checked={none} onChange={() => onChange(undefined)} data-testid="start-none" />
            <span>{t('buildStartNone')}</span>
          </label>
          {!data && (
            <p className="muted" role="status">
              <span className="spinner" aria-hidden /> {t('buildStartSearching')}
            </p>
          )}
          {data && data.studies.length === 0 && (
            <p className="muted" data-testid="start-no-fit">
              {t('buildStartNoFit')}
            </p>
          )}
          {data && data.studies.length > 0 && <h3>{t('buildStartStudies')}</h3>}
          {data?.studies.slice(0, studiesShown).map((chapters) => {
            const { studyId, studyTitle, author } = chapters[0]!.chapter;
            const open = all.has(studyId);
            return (
              <div key={studyId} className="study-group" data-testid="start-study">
                <h4>
                  {studyTitle} <span className="muted small">· {author}</span>
                </h4>
                {(open ? chapters : chapters.slice(0, CHAPTERS_SHOWN)).map((c) => (
                  <ChapterRow key={c.chapter.id} fit={c} checked={chosen(c.chapter.id)} shown={c.chapter.id === shownId} onChoose={() => onChange({ kind: 'chapter', chapter: c.chapter })} onShow={() => setShownId((id) => (id === c.chapter.id ? undefined : c.chapter.id))} />
                ))}
                {chapters.length > CHAPTERS_SHOWN && (
                  <button
                    type="button"
                    className="link-button"
                    aria-expanded={open}
                    onClick={() =>
                      setAll((prev) => {
                        const next = new Set(prev);
                        if (!next.delete(studyId)) next.add(studyId);
                        return next;
                      })
                    }
                    data-testid="start-show-all"
                  >
                    {open ? t('startShowFewer') : t('startShowAll', { n: chapters.length })}
                  </button>
                )}
              </div>
            );
          })}
          {data && data.studies.length > studiesShown && (
            <button type="button" className="btn ghost" onClick={() => setStudiesShown((n) => n + STUDIES_SHOWN)}>
              {t('startMoreStudies', { n: data.studies.length - studiesShown })}
            </button>
          )}
          {data && data.mine.length > 0 && <h3>{t('buildStartMine')}</h3>}
          {data?.mine.map((r) => (
            <label key={r.id} className={`choice ${base?.kind === 'opening' && base.row.id === r.id ? 'on' : ''}`}>
              <input type="radio" name="start" checked={base?.kind === 'opening' && base.row.id === r.id} onChange={() => onChange({ kind: 'opening', row: r })} data-testid="start-mine" />
              <span>{r.name}</span>
            </label>
          ))}
        </div>
        {shown && <Preview key={shown.chapter.id} fit={shown} color={color} checked={chosen(shown.chapter.id)} onChoose={() => onChange({ kind: 'chapter', chapter: shown.chapter })} onClose={() => setShownId(undefined)} />}
      </div>
    </>
  );
}

function ChapterRow({ fit, checked, shown, onChoose, onShow }: { fit: Fit; checked: boolean; shown: boolean; onChoose: () => void; onShow: () => void }) {
  const { t } = useApp();
  const { chapter, overview } = fit;
  return (
    <div className="start-chapter" data-testid="start-row">
      <label className={`choice ${checked ? 'on' : ''}`}>
        <input type="radio" name="start" checked={checked} onChange={onChoose} data-testid="start-chapter" />
        <span className="start-chapter-text">
          <span className="start-line">
            <strong>{chapter.name}</strong>
            {chapter.orientation && (
              <span className="muted small" data-testid="start-side">
                <span className={`dot ${chapter.orientation}`} aria-hidden /> {t(chapter.orientation === 'white' ? 'startForWhite' : 'startForBlack')}
              </span>
            )}
          </span>
          <span className="start-line small">
            <span className="start-moves" data-testid="start-moves">
              <Moves text={overview.firstMoves} />
            </span>
            <span className="muted" data-testid="start-counts">
              {t('linesCount', { n: overview.lines })} · {t('startOwnMoves', { n: overview.ownMoves })} · {t(overview.commented ? 'startWithNotes' : 'startMovesOnly')}
            </span>
          </span>
        </span>
      </label>
      <button type="button" className="btn ghost small" aria-expanded={shown} aria-label={`${t(shown ? 'startHide' : 'startShow')}: ${chapter.name}`} onClick={onShow} data-testid="start-show">
        {t(shown ? 'startHide' : 'startShow')}
      </button>
    </div>
  );
}

/** One chapter, to click through before it is chosen: a board, the moves as on the opening page, and the comments. */
function Preview({ fit, color, checked, onChoose, onClose }: { fit: Fit; color: Color; checked: boolean; onChoose: () => void; onClose: () => void }) {
  const { t } = useApp();
  const { chapter, overview } = fit;
  const { tree } = overview;
  const [selected, setSelected] = useState(overview.node);
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const ids = useMemo(() => pathTo(tree, selected), [tree, selected]);
  const last = ids.at(-1);
  const lastMove = useMemo<[string, string] | undefined>(() => (last ? [tree.nodes[last]!.uci.slice(0, 2), tree.nodes[last]!.uci.slice(2, 4)] : undefined), [tree, last]);
  const comment = tree.nodes[selected]!.comment;
  const box = useRef<HTMLElement>(null);
  // under the list on a narrow screen: it is brought into view; beside the list it already is
  useEffect(() => {
    box.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  return (
    <section ref={box} className="start-preview" aria-label={t('startPreview', { name: chapter.name })} data-testid="start-preview">
      <h3>{chapter.name}</h3>
      <div className="actions">
        <button type="button" className="btn primary" disabled={checked} onClick={onChoose} data-testid="start-use">
          {t(checked ? 'startUsed' : 'startUse')}
        </button>
        <ExternalLink href={studyUrl(chapter.studyId, chapter.chapterId)}>{t('startOpenLichess')}</ExternalLink>
        <button type="button" className="link-button" onClick={onClose}>
          {t('startHide')}
        </button>
      </div>
      <Board fen={fensAlong(tree, ids).at(-1)!} orientation={color} lastMove={lastMove} animate={false} mini captured testId="start-board" />
      {comment && (
        <p className="comment-text" data-testid="start-comment">
          <LinkedText text={comment} />
        </p>
      )}
      <TreeFoldButtons tree={tree} onChange={setOpen} />
      <NotationTree
        tree={tree}
        selected={selected}
        onSelect={setSelected}
        open={open}
        onToggle={(id) =>
          setOpen((prev) => {
            const next = new Set(prev);
            if (!next.delete(id)) next.add(id);
            return next;
          })
        }
        mark={() => undefined}
        label={t('startPreview', { name: chapter.name })}
        testId="start-tree"
      />
    </section>
  );
}

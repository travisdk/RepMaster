import { useMemo, useState } from 'react';
import { applySideForAll, chapterEndFen, chapterLineCount, commonSide, differsFromAll, includeAll, isMixed, isPlayable } from '../data/importer';
import type { ImportCandidate, SideForAll } from '../data/importer';
import { useApp } from './app';
import { MiniBoard } from './components';
import { tip } from './tip';

/** "Import 12 chapters as Black": what the import button of a study with several chapters says. */
export function useImportLabel(cands: readonly ImportCandidate[]): string {
  const { t } = useApp();
  const n = cands.filter((c) => c.include).length;
  const side = commonSide(cands);
  if (n === 0) return t('importChapters');
  return side ? t('importChaptersAs', { n, side: t(side) }) : t('importChaptersN', { n });
}

/** The chapters of a study: one choice of side for all of them at the top, and a low row for each, to adjust it. */
export function ImportChapters({ candidates, all, onChange }: { candidates: ImportCandidate[]; all: SideForAll | null; onChange: (candidates: ImportCandidate[], all: SideForAll | null) => void }) {
  const { t } = useApp();
  const mixed = isMixed(candidates, all);
  const update = (i: number, patch: Partial<ImportCandidate>) => onChange(candidates.map((c, j) => (j === i ? { ...c, ...patch } : c)), all);
  const choices: [SideForAll, string][] = [
    ['white', t('white')],
    ['black', t('black')],
    ['author', t('sideAsAuthor')],
  ];
  return (
    <>
      <div className="all-sides" data-testid="all-sides" data-choice={mixed ? 'mixed' : (all ?? '')}>
        <h3 id="all-sides-q">{t('sideAllQuestion')}</h3>
        <div className="all-sides-buttons" role="group" aria-labelledby="all-sides-q">
          {choices.map(([value, label]) => (
            <button key={value} type="button" className={`btn ${!mixed && all === value ? 'on' : ''}`} aria-pressed={!mixed && all === value} onClick={() => onChange(applySideForAll(candidates, value), value)} data-testid={`all-${value}`}>
              {value !== 'author' && <span className={`dot ${value}`} aria-hidden />} {label}
            </button>
          ))}
          {mixed && (
            <span className="pill" role="status" data-testid="all-mixed">
              {t('sideMixed')}
            </span>
          )}
        </div>
      </div>
      <div className="chapter-select">
        <button type="button" className="btn ghost small" onClick={() => onChange(includeAll(candidates, true), all)} data-testid="chapters-all">
          {t('selectAll')}
        </button>
        <button type="button" className="btn ghost small" onClick={() => onChange(includeAll(candidates, false), all)} data-testid="chapters-none">
          {t('selectNone')}
        </button>
        <span className="muted small" role="status" data-testid="chapters-count">
          {t('chaptersSelected', { a: candidates.filter((c) => c.include).length, b: candidates.length })}
        </span>
      </div>
      <ul className="chapter-rows">
        {candidates.map((c, i) => (
          <ChapterRow key={i} candidate={c} changed={c.include && differsFromAll(c, all)} onChange={(patch) => update(i, patch)} />
        ))}
      </ul>
    </>
  );
}

function ChapterRow({ candidate: c, changed, onChange }: { candidate: ImportCandidate; changed: boolean; onChange: (patch: Partial<ImportCandidate>) => void }) {
  const { t } = useApp();
  const name = c.chapter.meta.name;
  // the end position: shown while the mouse is over the name, and kept open by a click or a tap
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hover || pinned;
  const close = () => {
    setHover(false);
    setPinned(false);
  };
  const playable = useMemo(() => isPlayable(c), [c]);
  const lines = useMemo(() => chapterLineCount(c), [c]);
  return (
    <li className={`chapter-row ${c.include ? '' : 'off'} ${changed ? 'changed' : ''}`} data-testid="chapter-row" data-changed={changed}>
      <input type="checkbox" checked={c.include} disabled={!playable} onChange={(e) => onChange({ include: e.target.checked })} aria-label={name} />
      <span className="chapter-row-text">
        <span className="peek" onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)} onPointerLeave={() => setHover(false)}>
          <button type="button" className="chapter-peek" aria-expanded={open} onClick={(e) => {
              // WebKit does not focus a button on click, and Escape and leaving it are what close the board
              e.currentTarget.focus();
              setPinned((p) => !p);
            }} onBlur={close} onKeyDown={(e) => e.key === 'Escape' && close()} data-testid="chapter-peek">
            <span className="chapter-title">{name}</span>
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
              <path d="M1 1h14v14H1z" fill="none" stroke="currentColor" />
              <path d="M1 1h7v7H1zM8 8h7v7H8z" fill="currentColor" />
            </svg>
          </button>
          {open && (
            <span className="peek-board" data-testid="chapter-board">
              <MiniBoard fen={chapterEndFen(c)} orientation={c.color ?? c.suggested ?? 'white'} />
            </span>
          )}
        </span>
        <span className="chapter-meta muted small">
          {c.matched && <span>{c.matched.name}</span>}
          {c.chapter.supported && <span data-testid="chapter-lines">{t('linesCount', { n: lines })}</span>}
        </span>
      </span>
      {playable && (
        <button
          type="button"
          className="btn small row-side"
          onClick={() => onChange({ color: c.color === null ? (c.suggested ?? 'white') : c.color === 'white' ? 'black' : 'white' })}
          aria-label={t('rowSideFor', { name, side: c.color ? t(c.color) : t('rowSideChoose') })}
          data-testid="row-side"
          data-color={c.color ?? ''}
          {...tip(changed ? t('rowSideChanged') : t('changeSideHint'))}
        >
          {c.color && <span className={`dot ${c.color}`} aria-hidden />} {c.color ? t(c.color) : t('rowSideChoose')}
        </button>
      )}
    </li>
  );
}

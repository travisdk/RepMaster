/** Openings with sub-openings: the tabs between them, the page of a group, and an opening's name and place. */
import { useState } from 'react';
import { childrenOf, familyIds, headOf, shortName, sumStats } from '../core/family';
import { uniqueOpeningName } from '../core/sameOpening';
import type { OpeningStats, UserOpeningRow } from '../data/repositories';
import { namesIn } from '../data/existingOpenings';
import { useApp } from './app';
import { Page, ProgressBar } from './components';
import { RemoveOpening } from './RemoveOpening';
import { tip, tipOff } from './tip';
import type { Route } from './routes';

/**
 * Where "Learn" starts for a whole family: its first member with something left to learn, else the first with moves.
 * The other members follow from there.
 */
export function familyLearn(ids: readonly number[], stats: ReadonlyMap<number, OpeningStats>, head: number): Route | undefined {
  const playable = ids.filter((i) => (stats.get(i)?.totalMoves ?? 0) > 0);
  const id = playable.find((i) => stats.get(i)!.learned < stats.get(i)!.totalMoves) ?? playable[0];
  return id === undefined ? undefined : { name: 'learn', id, family: head };
}

/** "All" first, then every sub-opening. Nothing for an opening that stands alone. */
export function FamilyTabs({ rows, id }: { rows: readonly UserOpeningRow[]; id: number }) {
  const { t, go } = useApp();
  const head = headOf(rows, id);
  const children = head ? childrenOf(rows, head.id) : [];
  if (!head || (children.length === 0 && head.sourceKind !== 'group')) return null;
  return (
    <nav className="family-tabs" aria-label={t('familyTabs')} data-testid="family-tabs">
      {[{ id: head.id, name: t('familyAll') }, ...children.map((c) => ({ id: c.id, name: shortName(c.name, head.name) }))].map((m) => (
        <button key={m.id} type="button" className={`btn small ${m.id === id ? 'primary' : 'ghost'}`} aria-current={m.id === id ? 'page' : undefined} onClick={() => go({ name: 'opening', id: m.id })} data-testid="family-tab">
          {m.name}
        </button>
      ))}
    </nav>
  );
}

/** Renaming, and moving an opening under another of the same colour or out again. */
export function OpeningPlace({ row, rows }: { row: UserOpeningRow; rows: readonly UserOpeningRow[] }) {
  const { repos, t, bump } = useApp();
  const [name, setName] = useState(row.name);
  const [from, setFrom] = useState(row.name);
  // a name changed elsewhere (the catalog's suggestion, another device) replaces what is in the field
  if (row.name !== from) {
    setFrom(row.name);
    setName(row.name);
  }
  const hasSubs = rows.some((r) => r.parentId === row.id);
  const parents = rows.filter((r) => r.color === row.color && r.id !== row.id && r.parentId === null);
  const rename = async () => {
    const next = name.trim();
    if (!next || next === row.name) return;
    await repos.openings.rename(row.id, uniqueOpeningName(next, await namesIn(repos, row.color)));
    bump();
  };
  return (
    <details className="opening-place" data-testid="opening-place">
      <summary>{t('placeHeading')}</summary>
      <form
        className="row-actions"
        onSubmit={(e) => {
          e.preventDefault();
          void rename();
        }}
      >
        <label className="field">
          <span>{t('renameLabel')}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} data-testid="rename-input" />
        </label>
        <button type="submit" className="btn small" data-testid="rename-save" {...tipOff(!name.trim() || name.trim() === row.name, t('tipRename'))}>
          {t('renameSave')}
        </button>
      </form>
      {!hasSubs && row.sourceKind !== 'group' && (
        <label className="field">
          <span>{t('parentLabel')}</span>
          <select
            value={row.parentId ?? ''}
            data-testid="parent-select"
            onChange={(e) => void repos.openings.setParent(row.id, e.target.value === '' ? null : Number(e.target.value)).then(bump)}
          >
            <option value="">{t('parentNone')}</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </details>
  );
}

/** The page of a group: an opening with no moves of its own that holds sub-openings. */
export function GroupOpening({ row, rows, stats }: { row: UserOpeningRow; rows: readonly UserOpeningRow[]; stats: ReadonlyMap<number, OpeningStats> }) {
  const { t, go, settings } = useApp();
  const children = childrenOf(rows, row.id);
  const ids = familyIds(rows, row.id);
  const sum = sumStats(stats, ids);
  const trainable = sum.dueToday + Math.min(sum.newCards, settings.newPerDay);
  const learn = familyLearn(ids, stats, row.id);
  return (
    <Page title={row.name} subtitle={<><span className={`dot ${row.color}`} aria-hidden /> {row.color === 'white' ? t('asWhite') : t('asBlack')}</>}>
      <FamilyTabs rows={rows} id={row.id} />
      <div className="panel" data-testid="group-opening">
        {children.length === 0 ? (
          <p className="lead" data-testid="group-empty">
            {t('groupEmpty')}
          </p>
        ) : (
          <>
            <div className="phase-row" data-testid="phases">
              <button className="btn primary" onClick={() => learn && go(learn)} data-testid="phase-learn" {...tipOff(!learn, t('tipAllAside'), t('phaseLearnHint'))}>
                {t('phaseLearn')}
              </button>
              <button
                className="btn primary"
                onClick={() => go({ name: 'drill', ids, practice: trainable === 0 })}
                data-testid="phase-drill"
                {...tipOff(trainable === 0 && !sum.learned, t('tipLearnFirstTrain'), trainable > 0 ? t('dueCount', { n: trainable }) : t('practiseAnytime'))}
              >
                {t('phaseDrill')}
                {trainable > 0 && <span className="phase-count">{trainable}</span>}
              </button>
            </div>
            <ProgressBar value={sum.totalMoves ? sum.memorised / sum.totalMoves : 0} label={t('progress')} />
            <p className="muted small">
              {t('movesLearned', { a: sum.learned, b: sum.totalMoves })} · {t('memorised', { n: sum.memorised })}
            </p>
            <ul className="sub-list">
              {children.map((c) => {
                const s = stats.get(c.id);
                return (
                  <li key={c.id} data-testid="sub-row">
                    <button type="button" className="link-button" onClick={() => go({ name: 'opening', id: c.id })}>
                      {shortName(c.name, row.name)}
                    </button>
                    <span className="muted small">{t('movesLearned', { a: s?.learned ?? 0, b: s?.totalMoves ?? 0 })}</span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {children.length > 0 && (
          <p className="row-actions">
            <button type="button" className="btn small" onClick={() => go({ name: 'mistakes', openingId: row.id })} data-testid="find-mistakes">
              {t('mistakesFind')}
            </button>
          </p>
        )}
        <OpeningPlace row={row} rows={rows} />
        <div className="remove-opening-row">
          <RemoveOpening id={row.id} subs={children.length} onRemoved={() => go({ name: 'repertoire' })} />
        </div>
      </div>
    </Page>
  );
}

/** "New group" on the repertoire page: a name and a colour. */
export function NewGroupForm({ onClose }: { onClose: () => void }) {
  const { repos, t, go, bump } = useApp();
  const [name, setName] = useState('');
  const [color, setColor] = useState<'white' | 'black'>('white');
  const create = async () => {
    if (!name.trim()) return;
    const id = await repos.openings.createGroup(uniqueOpeningName(name.trim(), await namesIn(repos, color)), color, Date.now());
    bump();
    onClose();
    go({ name: 'opening', id });
  };
  return (
    <form
      className="panel new-group"
      data-testid="new-group"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <label className="field">
        <span>{t('groupName')}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} data-testid="group-name" autoFocus />
      </label>
      <div className="row-actions" role="radiogroup" aria-label={t('groupColour')}>
        {(['white', 'black'] as const).map((c) => (
          <label key={c} className="check">
            <input type="radio" name="group-colour" checked={color === c} onChange={() => setColor(c)} data-testid={`group-${c}`} />
            <span>{t(c)}</span>
          </label>
        ))}
      </div>
      <p className="row-actions">
        <button type="submit" className="btn primary" data-testid="group-create" {...tipOff(!name.trim(), t('tipGroupName'))}>
          {t('groupCreate')}
        </button>
        <button type="button" className="btn ghost" onClick={onClose} {...tip(t('cancel'))}>
          {t('cancel')}
        </button>
      </p>
    </form>
  );
}

import { useState } from 'react';
import { childrenOf, familyIds, shortName, sumStats, topLevel } from '../core/family';
import type { UserOpeningRow } from '../data/repositories';
import { useApp } from './app';
import { familyLearn, NewGroupForm } from './FamilyUi';
import { Page } from './components';
import { OpeningCard } from './OpeningCard';
import { useCoverageJob } from './extendUi';
import { useAsync } from './hooks';
import type { Color } from '../core/types';

/** Everything the user is learning, always shown in two sections: White and Black. */
export function RepertoirePage() {
  const { repos, settings, t, go, version } = useApp();
  const { data } = useAsync(async () => {
    const now = Date.now();
    const [rows, stats, newToday, coverages] = await Promise.all([repos.openings.list(), repos.openings.stats(now), repos.cards.newStartedToday(now), repos.extend.coverages()]);
    return { rows, stats, newToday, coverages };
  }, [version]);
  useCoverageJob(data?.rows, data?.coverages);
  const [newGroup, setNewGroup] = useState(false);
  /** The openings whose sub-openings are shown. */
  const [unfolded, setUnfolded] = useState<ReadonlySet<number>>(() => new Set());
  if (!data) return <main className="page" />;
  const newAllowance = Math.max(0, settings.newPerDay - data.newToday);
  const card = (o: UserOpeningRow, parent?: string) => {
    const ids = familyIds(data.rows, o.id);
    return (
      <OpeningCard
        key={o.id}
        o={o}
        title={parent === undefined ? o.name : shortName(o.name, parent)}
        ids={ids}
        stats={ids.length > 1 || o.sourceKind === 'group' ? { id: o.id, ...sumStats(data.stats, ids) } : data.stats.get(o.id)}
        learn={ids.length > 1 ? familyLearn(ids, data.stats, o.id) : undefined}
        newAllowance={newAllowance}
        coverage={data.coverages.get(o.id)?.coverage}
        removable
      />
    );
  };

  return (
    <Page
      title={t('repertoireTitle')}
      subtitle={t('repertoireSubtitle')}
      menu={[
        { label: t('cleanupButton'), testId: 'cleanup-from-repertoire', run: () => go({ name: 'cleanup' }) },
        { label: t('buildRepertoire'), testId: 'build-from-repertoire', run: () => go({ name: 'build' }) },
        { label: t('newGroup'), testId: 'new-group-open', run: () => setNewGroup(true) },
      ]}
    >
      {newGroup && <NewGroupForm onClose={() => setNewGroup(false)} />}
      {(['white', 'black'] as Color[]).map((color) => {
        const mine = topLevel(data.rows.filter((r) => r.color === color));
        return (
          <section key={color} aria-labelledby={`rep-${color}`} data-testid={`rep-${color}`}>
            <h2 id={`rep-${color}`} className="rep-heading">
              <span className={`dot ${color}`} aria-hidden /> {t(color)}
            </h2>
            {mine.length === 0 ? (
              <div className="empty-box" data-testid={`rep-${color}-empty`}>
                <p className="lead">{t(color === 'white' ? 'emptyWhite' : 'emptyBlack')}</p>
                <p className="muted">{t('emptyHint')}</p>
                <button className="btn primary" onClick={() => go({ name: 'home', color })} data-testid={`rep-${color}-find`}>
                  {t(color === 'white' ? 'findWhite' : 'findBlack')}
                </button>
              </div>
            ) : (
              <div className="card-grid mine">
                {mine.map((o) => {
                  const subs = childrenOf(data.rows, o.id);
                  if (subs.length === 0) return card(o);
                  const open = unfolded.has(o.id);
                  return (
                    <div key={o.id} className={`family${open ? ' open' : ''}`} data-testid="family">
                      {card(o)}
                      <button
                        type="button"
                        className="link-button sub-toggle"
                        aria-expanded={open}
                        onClick={() => setUnfolded((set) => new Set(open ? [...set].filter((i) => i !== o.id) : [...set, o.id]))}
                        data-testid="sub-toggle"
                      >
                        <span aria-hidden>{open ? '▾' : '▸'}</span> {t('subCount', { n: subs.length })}
                      </button>
                      {open && <div className="sub-cards">{subs.map((c) => card(c, o.name))}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </Page>
  );
}

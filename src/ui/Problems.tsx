import { findProblems } from '../core/drill';
import { useApp } from './app';
import { Board } from './Board';
import { Empty, Page } from './components';
import { FoldText } from './FoldText';
import { useAsync } from './hooks';
import { Move } from './SanText';
import { tip } from './tip';

export function ProblemsPage() {
  const { repos, t, go, bump, version } = useApp();
  const { data } = useAsync(async () => {
    const rows = await repos.openings.list();
    const trees = new Map<number, NonNullable<Awaited<ReturnType<typeof repos.openings.getTree>>>>();
    for (const r of rows) {
      const tree = await repos.openings.getTree(r.id, r.color);
      if (tree) trees.set(r.id, tree);
    }
    const drill = await repos.cards.loadAll(rows, trees);
    return { problems: findProblems(drill), drill };
  }, [version]);

  if (!data) return <main className="page" />;
  return (
    <Page title={t('problemsTitle')} subtitle={t('problemsSubtitle')}>
      {data.problems.length === 0 ? (
        <Empty>{t('noProblems')}</Empty>
      ) : (
        <ul className="problem-list" data-testid="problems">
          {data.problems.map((p) => {
            const o = data.drill.find((d) => d.id === p.openingId)!;
            const n = o.tree.nodes[p.nodeId]!;
            return (
              <li key={`${p.openingId}-${p.nodeId}`} className="problem">
                <Board fen={n.fenBefore} orientation={o.color} mini className="mini" arrow={undefined} />
                <div className="problem-info">
                  <div className="card-title">{p.openingName}</div>
                  <div>
                    <strong>
                      <Move san={n.san} />
                    </strong>{' '}
                    <span className="muted">· {t('failedTimes', { n: p.fails })}</span>
                  </div>
                  {n.comment ? (
                    <FoldText key={`${p.openingId}-${p.nodeId}`} text={n.comment} className="comment-text" testId="problem-comment" toggleId="problem-comment-more" />
                  ) : (
                    <div className="comment-text">
                      <span className="muted">{t('noComment')}</span>
                    </div>
                  )}
                </div>
                <div className="problem-actions">
                  <button className="btn primary" onClick={() => go({ name: 'learn', id: p.openingId, focusNode: p.nodeId })} data-testid="problem-learn">
                    {t('reviewInLearn')}
                  </button>
                  <button
                    className="btn ghost"
                    onClick={async () => {
                      await repos.cards.resetFails(p.openingId, p.nodeId);
                      bump();
                    }}
                    {...tip(t('tipMarkFixed'))}>
                    {t('markFixed')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}

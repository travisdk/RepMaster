/** The messages for an opening whose name does not fit its moves. Nothing changes until the user presses a button. */
import { useMemo, useState } from 'react';
import { nameFit } from '../core/nameFit';
import type { NameFit } from '../core/nameFit';
import { uniqueOpeningName } from '../core/sameOpening';
import type { OpeningTree } from '../core/types';
import { namesIn } from '../data/existingOpenings';
import type { UserOpeningRow } from '../data/repositories';
import { splitOpening } from '../data/splitOpening';
import { useApp } from './app';
import { Moves, withMoves } from './SanText';
import { Fragment } from 'react';
import type { ReactNode } from 'react';

/** What is wrong, in one sentence, and the name to offer when one name would be right. */
function useNameProblem(tree: OpeningTree, name: string): { fit: NameFit; text: ReactNode; rename?: NonNullable<NameFit['foreign'][number]['suggestion']> } | undefined {
  const { catalog, t } = useApp();
  const fit = useMemo(() => nameFit(catalog, tree, name), [catalog, tree, name]);
  if (!fit) return undefined;
  // the other openings by name; a branch without a name is shown by its first move
  const list = (items: string[]) => (
    <>
      {items.map((item, i) => (
        <Fragment key={item}>
          {i > 0 && ', '}
          {item.startsWith('1.') ? <Moves text={item} /> : item}
        </Fragment>
      ))}
    </>
  );
  const other = list([...new Set(fit.foreign.map((b) => b.suggestion?.title ?? `1.${b.san}`))]);
  if (!fit.fitting.length) {
    if (fit.foreign.length > 1) return { fit, text: withMoves(t, 'nameMixedUnnamed', { other }, { name: fit.name }) };
    return { fit, text: withMoves(t, 'nameWrong', { other }, { name: fit.name }), rename: fit.foreign[0]!.suggestion };
  }
  return { fit, text: withMoves(t, 'nameMixed', { moves: list(fit.foreign.map((b) => `1.${b.san}`)), other }, { name: fit.name }) };
}

/** On the page of the opening: rename it, or split it up. */
export function NameNotice({ row, tree, onChanged }: { row: UserOpeningRow; tree: OpeningTree; onChanged(): void }) {
  const { repos, catalog, t, bump } = useApp();
  const [busy, setBusy] = useState(false);
  const problem = useNameProblem(tree, row.name);
  if (!problem) return null;
  const { fit, text, rename } = problem;
  const openings = fit.foreign.length + (fit.fitting.length ? 1 : 0);

  async function act(change: () => Promise<unknown>) {
    setBusy(true);
    try {
      await change();
      onChanged();
      bump();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel name-notice" role="status" data-testid="name-notice">
      <span>{text}</span>
      {rename && (
        <button
          className="btn small"
          disabled={busy}
          onClick={() => void act(async () => repos.openings.rename(row.id, uniqueOpeningName(rename.title, await namesIn(repos, row.color)), rename.catalogId))}
          data-testid="name-rename"
        >
          {t('nameRename', { other: rename.title })}
        </button>
      )}
      {!rename && openings > 1 && (
        <button className="btn small" disabled={busy} onClick={() => void act(() => splitOpening(repos, catalog, row.id, Date.now()))} data-testid="name-split">
          {openings === 2 ? t('nameSplit') : t('nameSplitMore', { n: openings })}
        </button>
      )}
    </div>
  );
}

/** Before a built repertoire is saved: the same check against the name that is typed. */
export function NameWarning({ tree, name, onUse }: { tree: OpeningTree; name: string; onUse(name: string): void }) {
  const { t } = useApp();
  const problem = useNameProblem(tree, name);
  if (!problem) return null;
  const { rename, text } = problem;
  return (
    <div className="name-notice" role="alert" data-testid="name-warning">
      <span>
        {text} {!rename && t('nameSaveMixed')}
      </span>
      {rename && (
        <button type="button" className="btn small" onClick={() => onUse(rename.title)} data-testid="name-use">
          {t('nameUse', { other: rename.title })}
        </button>
      )}
    </div>
  );
}

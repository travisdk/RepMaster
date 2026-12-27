import type { TFunc } from '../i18n';
import type { Color } from '../core/types';
import type { Kinship } from '../core/sameOpening';
import type { ConflictChoice, MergeConflict } from '../core/mergeConflicts';
import type { ClashChoice, Resolution } from '../data/importer';
import type { NewSub } from '../data/subOpenings';
import { Board } from './Board';
import { Moves, withMoves } from './SanText';
import type { MergeResult } from '../data/existingOpenings';
import { useApp } from './app';

/** An opening the user already has, that a new one is the same as or related to. */
export interface ClashItem {
  index: number;
  /** The name of the opening the user has. */
  name: string;
  /** The name of the new opening. */
  next: string;
  color: Color;
  /** The new lines can be added to it (its tree has the start of the new one). */
  canMerge: boolean;
  /** "same": lines can be added (recommended). "related": only the family is the same, a separate opening is recommended. */
  kinship: Kinship;
  /** Positions where the new lines have another move than the user's. */
  conflicts: MergeConflict[];
  subName: string;
  parentName: string;
}

/** A move with its number: "3.Nf3" for White, "2…Nc6" for Black (ply 1 = White's first move). */
export const plyMove = (ply: number, san: string) => (ply % 2 === 1 ? `${(ply + 1) / 2}.${san}` : `${ply / 2}…${san}`);

/** The question before saving: add the new lines to the opening the user has, or save a separate one. */
export function DuplicateChoice({
  items,
  choices,
  resolutions,
  onChoose,
  onResolve,
  onConfirm,
  onCancel,
}: {
  items: ClashItem[];
  choices: Record<number, ClashChoice | undefined>;
  resolutions: Record<number, Resolution | undefined>;
  onChoose(index: number, choice: ClashChoice): void;
  onResolve(index: number, resolution: Resolution): void;
  onConfirm(): void;
  onCancel(): void;
}) {
  const { t } = useApp();
  const complete = items.every((i) => choices[i.index] !== undefined);
  return (
    <div className="panel narrow" data-testid="dup-choice">
      {items.map((item) => {
        const merge = item.canMerge ? (
          <Option
            key="merge"
            name={`dup-${item.index}`}
            checked={choices[item.index] === 'merge'}
            onChoose={() => onChoose(item.index, 'merge')}
            testId="dup-merge"
            title={t('dupMerge', { name: item.name })}
            hint={t('dupMergeHint')}
            recommended={item.kinship === 'same'}
            recommendedLabel={t('dupRecommended')}
          />
        ) : null;
        const separate = (
          <Option
            key="separate"
            name={`dup-${item.index}`}
            checked={choices[item.index] === 'separate'}
            onChoose={() => onChoose(item.index, 'separate')}
            testId="dup-separate"
            title={t('dupSeparate')}
            hint={t('dupSeparateHint')}
            recommended={item.kinship === 'related'}
            recommendedLabel={t('dupRecommended')}
          />
        );
        const sub =
          item.kinship === 'related' ? (
            <Option
              key="sub"
              name={`dup-${item.index}`}
              checked={choices[item.index] === 'sub'}
              onChoose={() => onChoose(item.index, 'sub')}
              testId="dup-sub"
              title={t('dupSub', { name: item.parentName })}
              hint={t('dupSubHint', { name: item.parentName })}
              recommended={false}
              recommendedLabel={t('dupRecommended')}
            />
          ) : null;
        return (
          <section key={item.index} className="dup-item" data-testid="dup-item" data-kinship={item.kinship}>
            <p className="lead" data-testid="dup-lead">
              {item.kinship === 'same'
                ? t('dupLead', { name: item.name, side: t(item.color === 'white' ? 'dupSideWhite' : 'dupSideBlack') })
                : t('dupRelatedLead', { name: item.name, side: t(item.color === 'white' ? 'dupSideWhite' : 'dupSideBlack'), next: item.next })}
            </p>
            <div className="choice-list" role="radiogroup" aria-label={t('dupTitle')}>
              {item.kinship === 'same' ? [merge, separate] : [separate, sub, merge]}
            </div>
            {choices[item.index] === 'merge' && item.conflicts.length > 0 && (
              <Conflicts item={item} resolution={resolutions[item.index] ?? { conflicts: {}, subName: item.subName }} onResolve={(r) => onResolve(item.index, r)} />
            )}
          </section>
        );
      })}
      <p className="actions">
        <button className="btn primary huge" disabled={!complete} onClick={onConfirm} data-testid="dup-confirm">
          {t('dupConfirm')}
        </button>
        <button className="btn ghost" onClick={onCancel} data-testid="dup-cancel">
          {t('dupCancel')}
        </button>
      </p>
    </div>
  );
}

/** Every position with two moves, each with its own answer; "keep mine" unless the user says otherwise. */
function Conflicts({ item, resolution, onResolve }: { item: ClashItem; resolution: Resolution; onResolve(r: Resolution): void }) {
  const { t } = useApp();
  const chosen = (c: MergeConflict): ConflictChoice => resolution.conflicts[c.key] ?? 'keep';
  const set = (keys: string[], choice: ConflictChoice) => onResolve({ ...resolution, conflicts: { ...resolution.conflicts, ...Object.fromEntries(keys.map((k) => [k, choice])) } });
  const all = item.conflicts.map((c) => c.key);
  return (
    <div className="conflicts" data-testid="conflicts">
      <h3>{t('conflictHead', { n: item.conflicts.length })}</h3>
      {item.conflicts.length > 1 && (
        <p className="row-actions">
          <button className="btn small" onClick={() => set(all, 'keep')} data-testid="conflict-keep-all">
            {t('conflictKeepAll')}
          </button>
          <button className="btn small" onClick={() => set(all, 'switch')} data-testid="conflict-switch-all">
            {t('conflictSwitchAll')}
          </button>
          <button className="btn small" onClick={() => set(all, 'sub')} data-testid="conflict-sub-all">
            {t('conflictSub')}
          </button>
        </p>
      )}
      <ul className="conflict-list">
        {item.conflicts.map((c) => {
          const moves = { mine: <Moves text={plyMove(c.ply, c.mine.san)} />, theirs: <Moves text={plyMove(c.ply, c.theirs.san)} /> };
          const arrow = (uci: string) => ({ orig: uci.slice(0, 2), dest: uci.slice(2, 4) });
          return (
            <li key={c.key} className="conflict" data-testid="conflict">
              <Board fen={c.fen} orientation={item.color} mini className="mini" shapes={[{ ...arrow(c.theirs.uci), role: 'second' }, { ...arrow(c.mine.uci), role: 'main' }]} />
              <div role="radiogroup" aria-label={t('conflictHead', { n: 1 })}>
                <p data-testid="conflict-text">{withMoves(t, 'conflictText', moves)}</p>
                {(['keep', 'switch', 'sub'] as const).map((choice) => (
                  <label key={choice} className="check">
                    <input type="radio" name={`conflict-${item.index}-${c.key}`} checked={chosen(c) === choice} onChange={() => set([c.key], choice)} data-testid={`conflict-${choice}`} />
                    <span>{choice === 'keep' ? withMoves(t, 'conflictKeep', moves) : choice === 'switch' ? withMoves(t, 'conflictSwitch', moves) : t('conflictSub')}</span>
                  </label>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {item.conflicts.some((c) => chosen(c) === 'sub') && (
        <label className="field">
          <span>{t('conflictSubName')}</span>
          <input value={resolution.subName} onChange={(e) => onResolve({ ...resolution, subName: e.target.value })} data-testid="conflict-sub-name" />
        </label>
      )}
    </div>
  );
}

function Option({
  name,
  checked,
  onChoose,
  testId,
  title,
  hint,
  recommended,
  recommendedLabel,
}: {
  name: string;
  checked: boolean;
  onChoose(): void;
  testId: string;
  title: string;
  hint: string;
  recommended: boolean;
  recommendedLabel: string;
}) {
  return (
    <label className={`choice ${checked ? 'on' : ''}`}>
      <input type="radio" name={name} checked={checked} onChange={onChoose} data-testid={testId} />
      <span>
        <strong>{title}</strong>
        {recommended && <span className="muted small"> · {recommendedLabel}</span>}
        <small className="muted block">{hint}</small>
      </span>
    </label>
  );
}

/** What a merge did, in one sentence: "12 new moves added to London System, 2 set aside." */
export function mergeText(t: TFunc, name: string, r: MergeResult): string {
  if (r.added === 0 && r.aside === 0) return r.switched.length ? '' : t('mergeNone', { name });
  const head = t(r.added === 1 ? 'mergeNewOne' : 'mergeNew', { n: r.added, name });
  return r.aside > 0 ? `${head}, ${t('mergeAside', { m: r.aside })}` : `${head}.`;
}

/** The receipt after lines were added to an opening the user has, or saved as a sub-opening. Put it on a page of its own. */
export function MergeReceipt({ results, subs = [], onContinue }: { results: { name: string; result: MergeResult }[]; subs?: NewSub[]; onContinue: () => void }) {
  const { t } = useApp();
  return (
    <div className="panel narrow" data-testid="merge-receipt">
      {results.map((r) => (
        <div key={r.name}>
          {mergeText(t, r.name, r.result) && (
            <p className="lead" data-testid="merge-receipt-line">
              {mergeText(t, r.name, r.result)}
            </p>
          )}
          {r.result.switched.map((w) => (
            <p key={`${w.ply}-${w.from}-${w.to}`} className="lead" data-testid="merge-receipt-switched">
              {withMoves(t, 'mergeSwitched', { from: <Moves text={plyMove(w.ply, w.from)} />, to: <Moves text={plyMove(w.ply, w.to)} /> })}
            </p>
          ))}
        </div>
      ))}
      {subs.map((s) => (
        <p key={s.id} className="lead" data-testid="merge-receipt-sub">
          {t('mergeSub', { name: s.name, parent: s.parentName })}
        </p>
      ))}
      <p className="actions">
        <button className="btn primary huge" onClick={onContinue} data-testid="merge-receipt-continue">
          {t('receiptContinue')}
        </button>
      </p>
    </div>
  );
}

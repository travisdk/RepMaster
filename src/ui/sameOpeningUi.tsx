import type { TFunc } from '../i18n';
import type { Color } from '../core/types';
import type { Kinship } from '../core/sameOpening';
import type { ClashChoice } from '../data/importer';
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
}

/** The question before saving: add the new lines to the opening the user has, or save a separate one. */
export function DuplicateChoice({
  items,
  choices,
  onChoose,
  onConfirm,
  onCancel,
}: {
  items: ClashItem[];
  choices: Record<number, ClashChoice | undefined>;
  onChoose(index: number, choice: ClashChoice): void;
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
        return (
          <section key={item.index} className="dup-item" data-testid="dup-item" data-kinship={item.kinship}>
            <p className="lead" data-testid="dup-lead">
              {item.kinship === 'same'
                ? t('dupLead', { name: item.name, side: t(item.color === 'white' ? 'dupSideWhite' : 'dupSideBlack') })
                : t('dupRelatedLead', { name: item.name, side: t(item.color === 'white' ? 'dupSideWhite' : 'dupSideBlack'), next: item.next })}
            </p>
            <div className="choice-list" role="radiogroup" aria-label={t('dupTitle')}>
              {item.kinship === 'same' ? [merge, separate] : [separate, merge]}
            </div>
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
  if (r.added === 0 && r.aside === 0) return t('mergeNone', { name });
  const head = t(r.added === 1 ? 'mergeNewOne' : 'mergeNew', { n: r.added, name });
  return r.aside > 0 ? `${head}, ${t('mergeAside', { m: r.aside })}` : `${head}.`;
}

/** The receipt after lines were added to an opening the user has. Put it on a page of its own. */
export function MergeReceipt({ results, onContinue }: { results: { name: string; result: MergeResult }[]; onContinue: () => void }) {
  const { t } = useApp();
  return (
    <div className="panel narrow" data-testid="merge-receipt">
      {results.map((r) => (
        <p key={r.name} className="lead" data-testid="merge-receipt-line">
          {mergeText(t, r.name, r.result)}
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

import { useState } from 'react';
import { Dialog } from './Dialog';
import { useApp } from './app';
import { TrashIcon } from './components';
import { tip } from './tip';

/**
 * Removes an opening and its progress from the repertoire, after the user has confirmed it. With sub-openings (`subs`),
 * the user says whether they go too or move up to stand on their own.
 */
export function RemoveOpening({ id, subs = 0, onRemoved }: { id: number; subs?: number; onRemoved?: () => void }) {
  const { repos, t, bump } = useApp();
  const [confirming, setConfirming] = useState(false);
  const remove = async (how: 'keep' | 'delete') => {
    await repos.openings.remove(id, how);
    bump();
    onRemoved?.();
  };
  return (
    <>
      <button className="btn ghost danger" onClick={() => setConfirming(true)} data-testid="remove-opening" {...tip(t('remove'))}>
        <TrashIcon />
        {t('delete')}
      </button>
      {confirming && (
        <Dialog
          testId="remove-dialog"
          title={t('remove')}
          onClose={() => setConfirming(false)}
          actions={
            subs ? (
              <>
                <button type="button" className="btn" onClick={() => void remove('keep')} data-testid="remove-keep-subs">
                  {t('removeKeepSubs')}
                </button>
                <button type="button" className="btn danger" onClick={() => void remove('delete')} data-testid="remove-with-subs">
                  {t('removeWithSubs')}
                </button>
              </>
            ) : (
              <button type="button" className="btn danger" onClick={() => void remove('keep')} data-testid="confirm-remove">
                {t('removeYes')}
              </button>
            )
          }
        >
          <p>{subs ? t('removeSubsAsk', { n: subs }) : t('removeConfirm')}</p>
        </Dialog>
      )}
    </>
  );
}

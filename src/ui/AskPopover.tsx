import { useEffect, useRef } from 'react';
import { useApp } from './app';
import { usePageShown } from './keepAlive';
import { TreeMenu } from './TreeMenu';

/** A short "are you sure?" at the button that was pressed: the app's small menu, with the safe answer first. */
export function AskPopover({ anchor, question, testId, yes, yesTestId, onYes, onClose }: { anchor: HTMLElement; question: string; testId: string; yes: string; yesTestId: string; onYes: () => void; onClose: () => void }) {
  const { t } = useApp();
  const shown = usePageShown();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!shown) close.current();
  }, [shown]);
  if (!shown) return null;
  const done = (refocus: boolean) => {
    onClose();
    if (refocus) anchor.focus({ preventScroll: true });
  };
  return (
    <TreeMenu
      anchor={() => anchor}
      label={question}
      heading={question}
      testId={testId}
      onClose={done}
      items={[
        { label: t('cancel'), testId: `${yesTestId}-cancel`, run: () => done(true) },
        {
          label: yes,
          testId: yesTestId,
          danger: true,
          run: () => {
            onClose();
            onYes();
          },
        },
      ]}
    />
  );
}

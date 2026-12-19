import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { splitLinks } from '../core/commentText';
import { useApp } from './app';
import { ExternalLink } from './components';

/** Text with its web addresses as links. Built from React elements only: no HTML is ever inserted. */
export function LinkedText({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((part, i) =>
        part.kind === 'link' ? (
          <ExternalLink key={i} href={part.href}>
            {part.label}
          </ExternalLink>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

/**
 * A text that is shown up to `lines` lines. A longer one gets a "Show more" button that unfolds it, and "Show less" to
 * fold it again. A text that fits has no button. Give it a new `key` to start it folded again (for another move).
 */
export function FoldText({ text, lines = 8, className, testId, toggleId }: { text: string; lines?: number; className?: string; testId?: string; toggleId?: string }) {
  const { t } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  // whether the folded text is cut off; kept while it is unfolded, so "Show less" stays
  const [long, setLong] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, text]);

  const folded = !expanded;
  return (
    <>
      <div
        ref={ref}
        className={`fold-text${folded ? ' clamped' : ''} ${className ?? ''}`.trim()}
        style={folded ? { WebkitLineClamp: lines } : undefined}
        data-testid={testId}
        data-expanded={expanded || !long}
      >
        <LinkedText text={text} />
      </div>
      {long && (
        <button className="link-button fold-toggle" onClick={() => setExpanded((e) => !e)} aria-expanded={expanded} data-testid={toggleId}>
          {expanded ? t('readLess') : t('readMore')}
        </button>
      )}
    </>
  );
}

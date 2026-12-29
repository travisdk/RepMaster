import { useEffect, useId, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { searchCatalog } from '../core/search';
import type { CatalogGroup } from '../core/catalog';
import { useApp } from './app';
import { Moves } from './SanText';

/**
 * The search for an opening by name or ECO code: a field and the hits under it, picked with the mouse or with the
 * arrow keys and Enter. `inline` puts the hits in the page instead of over it.
 */
export function OpeningSearch({
  onPick,
  placeholder,
  testId,
  listTestId,
  itemTestId,
  limit = 10,
  boost,
  accept,
  inline,
  autoFocus,
  clearOnPick,
}: {
  onPick: (group: CatalogGroup) => void;
  placeholder: string;
  testId: string;
  listTestId: string;
  itemTestId?: string;
  limit?: number;
  boost?: ReadonlySet<string>;
  accept?: (group: CatalogGroup) => boolean;
  inline?: boolean;
  autoFocus?: boolean;
  /** Empty the field once a hit is taken, where the search stays on the screen. */
  clearOnPick?: boolean;
}) {
  const { catalog, t } = useApp();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const id = useId();
  const open = query.trim().length >= 2;
  const hits = open ? searchCatalog(catalog, query, limit, boost).filter((h) => !accept || accept(h.group)) : [];

  // the list scrolls: the chosen hit stays in view
  useEffect(() => {
    if (active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, id]);

  const change = (value: string) => {
    setQuery(value);
    setActive(-1);
  };
  const pick = (group: CatalogGroup) => {
    if (clearOnPick) change('');
    onPick(group);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      change('');
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!hits.length) return;
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a < 0 && step < 0 ? hits.length - 1 : (a + step + hits.length) % hits.length));
    } else if (e.key === 'Enter') {
      const hit = hits[Math.max(active, 0)];
      if (!hit) return;
      e.preventDefault();
      pick(hit.group);
    }
  };

  return (
    <div className={`search ${inline ? 'inline' : ''}`}>
      <input
        type="search"
        value={query}
        onChange={(e) => change(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-controls={`${id}-list`}
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        data-testid={testId}
        autoFocus={autoFocus}
      />
      {open && (
        <ul className="search-results" id={`${id}-list`} data-testid={listTestId}>
          {hits.length === 0 && <li className="muted">{t('noResults')}</li>}
          {hits.map((h, i) => (
            <li key={h.group.key}>
              <button type="button" id={`${id}-${i}`} className={`result ${i === active ? 'active' : ''}`} aria-current={i === active || undefined} onClick={() => pick(h.group)} data-testid={itemTestId}>
                <span className="result-name">
                  <span>{h.group.title}</span>
                  <span className="result-moves">
                    <Moves text={h.group.opening.pgn} />
                  </span>
                </span>
                <span className="eco">{h.group.opening.eco}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

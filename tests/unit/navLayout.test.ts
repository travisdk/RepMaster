import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { NAV_DROP_ORDER, NAV_ORDER, fitNav, navFor } from '../../src/core/navLayout';
import type { Route } from '../../src/ui/routes';

const widths = Object.fromEntries(NAV_ORDER.map((n) => [n, 100])) as Record<(typeof NAV_ORDER)[number], number>;
// seven items of 100 and six gaps of 10 = 760; the More button is 80

describe('which items fit in the top bar', () => {
  it('everything stays when there is room, and there is no More menu', () => {
    expect(fitNav(widths, 760, 80, 10)).toEqual({ visible: [...NAV_ORDER], overflow: [], compactBack: false });
    expect(fitNav(widths, 2000, 80, 10).overflow).toEqual([]);
  });

  it('one pixel short: the least used item moves into More, and More takes its own room', () => {
    // problems out: six items 600 + five gaps 50 + More 80 + gap 10 = 740
    expect(fitNav(widths, 759, 80, 10)).toEqual({ visible: ['home', 'repertoire', 'analysis', 'play', 'games', 'add'], overflow: ['problems'], compactBack: false });
    expect(fitNav(widths, 739, 80, 10).overflow).toEqual(['analysis', 'problems']);
  });

  it('items leave in the fixed order, least used first, and the rest keep their order', () => {
    const r = fitNav(widths, 450, 80, 10);
    expect(r.overflow).toEqual(NAV_ORDER.filter((n) => NAV_DROP_ORDER.slice(0, r.overflow.length).includes(n)));
    expect(r.visible).toEqual(NAV_ORDER.filter((n) => !r.overflow.includes(n)));
    expect(r.visible.length * 100 + 80 + r.visible.length * 10).toBeLessThanOrEqual(450 + 10);
    expect(r.visible).toContain('home');
  });

  it('a very narrow window keeps at least the most used item that fits, and the order of dropping is complete', () => {
    expect(new Set(NAV_DROP_ORDER)).toEqual(new Set(NAV_ORDER));
    const r = fitNav(widths, 10, 80, 10);
    expect(r.visible).toEqual([]);
    expect(r.overflow).toEqual([...NAV_ORDER]);
    expect(fitNav(widths, 200, 80, 10).visible).toEqual(['home']);
  });

  it('the visible and hidden items together are always all the items, with no repeats', () => {
    for (let w = 0; w <= 800; w += 13) {
      const r = fitNav(widths, w, 80, 10);
      expect([...r.visible, ...r.overflow].sort()).toEqual([...NAV_ORDER].sort());
    }
  });
});

describe('the Back button', () => {
  // `available` is the room beside the full button; its icon form gives 60 back
  const fit = (available: number, saving = 60) => fitNav(widths, available, 80, 10, NAV_ORDER, saving);

  it('keeps its text while every item fits beside it', () => {
    expect(fit(760)).toEqual({ visible: [...NAV_ORDER], overflow: [], compactBack: false });
  });

  it('becomes an icon before any item moves into More', () => {
    expect(fit(759)).toEqual({ visible: [...NAV_ORDER], overflow: [], compactBack: true });
    expect(fit(700)).toEqual({ visible: [...NAV_ORDER], overflow: [], compactBack: true });
  });

  it('only then do items move, counted with the room the icon gives', () => {
    // 699 + 60 = 759: one item out is enough
    expect(fit(699)).toEqual({ visible: NAV_ORDER.filter((n) => n !== 'problems'), overflow: ['problems'], compactBack: true });
    expect(fit(10, 60).compactBack).toBe(true);
  });

  it('without a Back button there is nothing to shrink', () => {
    expect(fit(759, 0)).toMatchObject({ overflow: ['problems'], compactBack: false });
  });
});

describe('which item is marked on each screen', () => {
  // the screens are read from the routes themselves, so a new one cannot be forgotten
  const screens = [...readFileSync(new URL('../../src/ui/routes.ts', import.meta.url), 'utf8').matchAll(/name: '(\w+)'/g)].map((m) => m[1] as Route['name']);
  const expected: Record<string, Route['name'][]> = {
    home: ['home'],
    repertoire: ['repertoire', 'group', 'opening', 'learn', 'drill', 'tactics', 'build', 'extend', 'cleanup'],
    analysis: ['analysis'],
    play: ['play'],
    games: ['games', 'game', 'masters', 'masterGame', 'libraryGame', 'mistakes'],
    add: ['add'],
    problems: ['problems'],
    settings: ['settings'],
  };

  it('every screen of routes.ts is listed', () => {
    expect([...screens].sort()).toEqual(Object.values(expected).flat().sort());
  });

  it('marks the item the screen belongs to, and the gear for the settings', () => {
    for (const [item, names] of Object.entries(expected)) for (const name of names) expect(navFor(name), name).toBe(item);
  });
});

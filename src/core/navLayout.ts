/**
 * The top bar is one line, always. When the window is too narrow for every item, the "Back" button first becomes an
 * icon alone; only then do the items used least move into a "More" menu, in a fixed order. Pure code: the widths are measured by the screen and handed in.
 */

import type { Route } from '../ui/routes';

/** The items of the bar, in the order they are shown. */
export const NAV_ORDER = ['home', 'repertoire', 'analysis', 'play', 'games', 'add', 'problems'] as const;
export type NavName = (typeof NAV_ORDER)[number];

/** Where each screen belongs in the bar; the settings have the gear instead of an item. */
const SCREEN_ITEM: Record<Route['name'], NavName | 'settings'> = {
  home: 'home',
  repertoire: 'repertoire',
  group: 'repertoire',
  opening: 'repertoire',
  learn: 'repertoire',
  drill: 'repertoire',
  tactics: 'repertoire',
  build: 'repertoire',
  extend: 'repertoire',
  cleanup: 'repertoire',
  analysis: 'analysis',
  play: 'play',
  games: 'games',
  game: 'games',
  masters: 'games',
  masterGame: 'games',
  libraryGame: 'games',
  mistakes: 'games',
  add: 'add',
  problems: 'problems',
  settings: 'settings',
};

/** The control of the top bar that is marked on a screen. */
export const navFor = (screen: Route['name']): NavName | 'settings' => SCREEN_ITEM[screen];

/** Which item goes into "More" first, second, and so on: the least used first. */
export const NAV_DROP_ORDER: readonly NavName[] = ['problems', 'analysis', 'add', 'games', 'play', 'repertoire', 'home'];

export interface NavFit {
  /** The items that stay in the bar, in the order they are shown. */
  visible: NavName[];
  /** The items in the "More" menu, in the order they are shown. */
  overflow: NavName[];
  /** "Back" is shown as an icon alone, because the items did not all fit beside its full form. */
  compactBack: boolean;
}

/**
 * Which items fit in `available` pixels. `widths` are the natural widths of the items, `gap` the space between two
 * items, and `moreWidth` the width of the "More" button, which is only there when something moved into it. `available`
 * is the room beside the full "Back" button, and `backSaving` what its icon form gives back (0 when there is no Back).
 */
export function fitNav(widths: Partial<Record<NavName, number>>, available: number, moreWidth: number, gap: number, order: readonly NavName[] = NAV_ORDER, backSaving = 0): NavFit {
  const width = (names: readonly NavName[], withMore: boolean) => {
    const parts = names.map((n) => widths[n] ?? 0);
    if (withMore) parts.push(moreWidth);
    return parts.reduce((a, b) => a + b, 0) + Math.max(0, parts.length - 1) * gap;
  };
  const dropped = new Set<NavName>();
  const shown = () => order.filter((n) => !dropped.has(n));
  if (width(shown(), false) <= available) return { visible: shown(), overflow: [], compactBack: false };
  const compactBack = backSaving > 0;
  const room = available + Math.max(0, backSaving);
  if (width(shown(), false) <= room) return { visible: shown(), overflow: [], compactBack };
  for (const name of NAV_DROP_ORDER) {
    if (!order.includes(name)) continue;
    dropped.add(name);
    if (width(shown(), true) <= room) break;
  }
  return { visible: shown(), overflow: order.filter((n) => dropped.has(n)), compactBack };
}

/**
 * Which pages are kept running behind the one on screen, so nothing is lost when the user looks somewhere else and comes
 * back. Pure code.
 */

export interface KeptPage<R> {
  key: string;
  route: R;
  /** Higher is shown later. */
  seen: number;
  /** The page has finished what it was for: it is dropped once it is left. */
  done?: boolean;
}

export const MAX_PAGES = 16;

/**
 * The same address gives the same page. The build guide is one page however it is opened: the one in progress keeps
 * its own opening, colour and steps, and a request for another opening is asked about there.
 */
export function pageKey(route: { name: string }): string {
  if (route.name === 'build') return JSON.stringify([['name', 'build']]);
  const fields = route as unknown as Record<string, unknown>;
  return JSON.stringify(Object.keys(fields).sort().filter((k) => fields[k] !== undefined).map((k) => [k, fields[k]]));
}

/** The pages after `route` has been put on screen. Their order in the list never changes, so the screen does not move them. */
export function showPage<R extends { name: string }>(pages: readonly KeptPage<R>[], route: R, max = MAX_PAGES): KeptPage<R>[] {
  const key = pageKey(route);
  const seen = Math.max(0, ...pages.map((p) => p.seen)) + 1;
  let next = pages.filter((p) => p.key === key || !p.done);
  next = next.some((p) => p.key === key) ? next.map((p) => (p.key === key ? { ...p, seen } : p)) : [...next, { key, route: keptAddress(route), seen }];
  while (next.length > max) {
    const oldest = next.reduce((a, b) => (b.seen < a.seen ? b : a));
    next = next.filter((p) => p !== oldest);
  }
  return next;
}

/** The address a page keeps while it is not on screen. The build guide keeps no opening in it: it asks for its own state. */
function keptAddress<R extends { name: string }>(route: R): R {
  return route.name === 'build' ? ({ name: 'build' } as R) : route;
}

/** The sections of the menu that go back to where the user was, also when that started from a position or an opening. */
const RESUMED = new Set(['analysis', 'play', 'add']);

/** The pages on which a game chosen in Games is replayed. A model game opened from a line belongs to that line. */
const isReplay = (route: { name: string; modelLine?: boolean }) => (route.name === 'game' || route.name === 'libraryGame' || route.name === 'masterGame') && !route.modelLine;

/**
 * Coming to Games from elsewhere goes back to the game the user had open there. From the game itself, "Games" is the way
 * to the list.
 */
function resumeGames<R extends { name: string }>(pages: readonly KeptPage<R>[], route: R): R {
  const newest = (list: readonly KeptPage<R>[]) => [...list].sort((a, b) => b.seen - a.seen)[0];
  const current = newest(pages);
  if (current && (current.route.name === 'games' || isReplay(current.route))) return route;
  const last = newest(pages.filter((p) => (p.route.name === 'games' || isReplay(p.route)) && !p.done));
  return last ? last.route : route;
}

/** A plain "go to analysis" means the analysis the user was in last, not a new one. */
export function resumeRoute<R extends { name: string }>(pages: readonly KeptPage<R>[], route: R): R {
  if (Object.keys(route).length > 1) return route;
  if (route.name === 'games') return resumeGames(pages, route);
  if (!RESUMED.has(route.name)) return route;
  const last = pages.filter((p) => p.route.name === route.name && !p.done).sort((a, b) => b.seen - a.seen)[0];
  return last ? last.route : route;
}
